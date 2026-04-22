#!/usr/bin/env python3
"""
Hermes Web UI — Minimalist premium interface for the Hermes AI Agent.
FastAPI backend with WebSocket streaming.
Uses Hermes agent config + auth system for provider credentials,
calls OpenAI-compatible API directly.
"""

import asyncio
import json
import os
import sys
import uuid
import logging
import traceback
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

# Add hermes-agent to path
HERMES_DIR = Path.home() / ".hermes" / "hermes-agent"
if str(HERMES_DIR) not in sys.path:
    sys.path.insert(0, str(HERMES_DIR))

logger = logging.getLogger("hermes_ui")
logging.basicConfig(level=logging.INFO)

app = FastAPI(title="Hermes UI", version="1.0.0")

# ── Static files ──────────────────────────────────────────────────────
UI_DIR = Path(__file__).parent
app.mount("/static", StaticFiles(directory=str(UI_DIR / "static")), name="static")


# ── Hermes config & auth ──────────────────────────────────────────────
def _load_hermes_credentials():
    """Load credentials from Hermes agent config — same as the CLI."""
    try:
        from hermes_cli.config import load_config
        config = load_config()
        model_cfg = config.get("model", {})
        model_name = model_cfg.get("default", "anthropic/claude-sonnet-4")
        provider = model_cfg.get("provider", "auto")
        base_url = model_cfg.get("base_url", "")
        api_key = model_cfg.get("api_key", "")

        # If config has explicit key+url (custom provider), use those directly
        if api_key and base_url:
            return {
                "model": model_name,
                "provider": provider,
                "api_key": api_key,
                "base_url": base_url,
            }

        # Otherwise use Hermes provider router to resolve credentials
        from agent.auxiliary_client import resolve_provider_client
        routed_client, _ = resolve_provider_client(
            provider, model=model_name, raw_codex=True
        )
        if routed_client is not None:
            resolved_key = routed_client.api_key
            resolved_url = str(routed_client.base_url)
            return {
                "model": model_name,
                "provider": provider,
                "api_key": resolved_key,
                "base_url": resolved_url,
            }

        # Fallback: try env vars
        env_key = os.getenv("OPENAI_API_KEY") or os.getenv("OPENROUTER_API_KEY")
        env_url = os.getenv("OPENAI_BASE_URL") or "https://openrouter.ai/api/v1"
        if env_key:
            return {
                "model": model_name,
                "provider": "openrouter",
                "api_key": env_key,
                "base_url": env_url,
            }

        return None
    except Exception as e:
        logger.error(f"Failed to load Hermes credentials: {e}\n{traceback.format_exc()}")
        return None


# Cache credentials at startup — refresh on demand
_credentials_cache = None


def _get_credentials():
    global _credentials_cache
    if _credentials_cache is None:
        _credentials_cache = _load_hermes_credentials()
    return _credentials_cache


def _refresh_credentials():
    global _credentials_cache
    _credentials_cache = _load_hermes_credentials()
    return _credentials_cache


# ── OpenAI-compatible API call ─────────────────────────────────────────
async def _call_llm_streaming(message: str, history: list, creds: dict):
    """Call the OpenAI-compatible API with streaming and yield chunks."""
    try:
        from openai import AsyncOpenAI

        client = AsyncOpenAI(
            api_key=creds["api_key"],
            base_url=creds["base_url"],
        )

        # Build messages list
        messages = [{"role": "system", "content": "You are Hermes, a helpful AI assistant. Respond concisely and clearly."}]
        for h in history:
            role = h.get("role", "user")
            content = h.get("content", "")
            if role in ("user", "assistant") and content:
                messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": message})

        model = creds.get("model", "glm-5.1")

        response = await client.chat.completions.create(
            model=model,
            messages=messages,
            stream=True,
        )

        full_response = ""
        async for chunk in response:
            if chunk.choices and chunk.choices[0].delta.content:
                token = chunk.choices[0].delta.content
                full_response += token
                yield ("token", token)

        yield ("done", full_response)

    except Exception as e:
        logger.error(f"LLM API error: {e}\n{traceback.format_exc()}")
        yield ("error", f"API call failed: {str(e)}")


# ── WebSocket conversation handler ────────────────────────────────────
class ConnectionManager:
    def __init__(self):
        self.active: dict[str, WebSocket] = {}

    async def connect(self, ws: WebSocket, sid: str):
        await ws.accept()
        self.active[sid] = ws

    def disconnect(self, sid: str):
        self.active.pop(sid, None)

    async def send(self, sid: str, data: dict):
        ws = self.active.get(sid)
        if ws:
            await ws.send_json(data)


manager = ConnectionManager()


async def _stream_conversation(sid: str, message: str, history: list):
    """Run LLM conversation and stream tokens back via WebSocket."""
    creds = _get_credentials()
    if not creds:
        await manager.send(sid, {
            "type": "error",
            "content": "No API credentials configured. Please set up your provider in Settings or ~/.hermes/config.yaml"
        })
        return

    try:
        full_response = ""
        async for event_type, content in _call_llm_streaming(message, history, creds):
            if event_type == "token":
                await manager.send(sid, {"type": "token", "content": content})
            elif event_type == "done":
                full_response = content
            elif event_type == "error":
                await manager.send(sid, {"type": "error", "content": content})
                return

        # Send done signal with full response
        await manager.send(sid, {
            "type": "done",
            "content": full_response,
        })

    except Exception as e:
        logger.error(f"Stream error: {e}")
        await manager.send(sid, {"type": "error", "content": str(e)})


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    sid = str(uuid.uuid4())
    await manager.connect(ws, sid)
    conversation_history = []

    creds = _get_credentials()
    if creds:
        model_info = f"{creds.get('model', '?')} via {creds.get('provider', '?')}"
        await manager.send(sid, {
            "type": "system",
            "content": f"Hermes is ready. Model: {model_info}"
        })
    else:
        await manager.send(sid, {
            "type": "system",
            "content": "Hermes is ready (no credentials — configure API key in Settings or ~/.hermes/config.yaml)"
        })

    try:
        while True:
            data = await ws.receive_json()
            user_msg = data.get("message", "")

            if not user_msg.strip():
                continue

            # Echo user message
            await manager.send(sid, {"type": "user", "content": user_msg})

            # Process with LLM
            await _stream_conversation(sid, user_msg, conversation_history)

            # Update history: add user msg + last assistant response
            conversation_history.append({"role": "user", "content": user_msg})
            # The last "done" event content is the assistant response —
            # we'll receive it from the stream and add it after
            # For now we need to track it from the stream
            # Let's refactor to track the response

    except WebSocketDisconnect:
        manager.disconnect(sid)


# ── REST endpoints ────────────────────────────────────────────────────
@app.get("/", response_class=HTMLResponse)
async def index():
    html_path = UI_DIR / "static" / "index.html"
    return HTMLResponse(content=html_path.read_text())


@app.get("/health")
async def health():
    creds = _get_credentials()
    return JSONResponse({
        "status": "ok",
        "credentials_loaded": creds is not None,
        "model": creds.get("model", "") if creds else "",
        "provider": creds.get("provider", "") if creds else "",
        "base_url": creds.get("base_url", "") if creds else "",
    })


@app.get("/api/config")
async def get_config():
    """Return current Hermes config info (redacted) for the Settings page."""
    creds = _get_credentials()
    try:
        from hermes_cli.config import load_config
        config = load_config()
        model_cfg = config.get("model", {})
    except Exception:
        model_cfg = {}

    return JSONResponse({
        "model": model_cfg.get("default", ""),
        "provider": model_cfg.get("provider", ""),
        "base_url": model_cfg.get("base_url", ""),
        "api_key_set": creds is not None and bool(creds.get("api_key")),
        "api_key_masked": (creds.get("api_key", "")[:6] + "..." + creds.get("api_key", "")[-4:]) if creds and creds.get("api_key") else "",
    })


@app.post("/api/config")
async def update_config(request_body: dict):
    """Update Hermes config (model/provider/api_key/base_url)."""
    try:
        from hermes_cli.config import load_config, save_config

        config = load_config()
        model_cfg = config.setdefault("model", {})

        if "model" in request_body:
            model_cfg["default"] = request_body["model"]
        if "provider" in request_body:
            model_cfg["provider"] = request_body["provider"]
        if "base_url" in request_body:
            model_cfg["base_url"] = request_body["base_url"]
        if "api_key" in request_body:
            model_cfg["api_key"] = request_body["api_key"]

        save_config(config)

        # Refresh cached credentials
        _refresh_credentials()

        creds = _get_credentials()
        return JSONResponse({
            "success": True,
            "model": model_cfg.get("default", ""),
            "provider": model_cfg.get("provider", ""),
            "base_url": model_cfg.get("base_url", ""),
            "api_key_set": bool(model_cfg.get("api_key")),
            "api_key_masked": (model_cfg["api_key"][:6] + "..." + model_cfg["api_key"][-4:]) if model_cfg.get("api_key") else "",
            "credentials_valid": creds is not None,
        })
    except Exception as e:
        logger.error(f"Config update error: {e}")
        return JSONResponse({"success": False, "error": str(e)}, status_code=400)


@app.post("/api/test-connection")
async def test_connection():
    """Test if the current credentials can make a successful API call."""
    creds = _get_credentials()
    if not creds:
        return JSONResponse({"success": False, "error": "No credentials configured"})

    try:
        from openai import AsyncOpenAI

        client = AsyncOpenAI(
            api_key=creds["api_key"],
            base_url=creds["base_url"],
        )

        response = await client.chat.completions.create(
            model=creds.get("model", "glm-5.1"),
            messages=[{"role": "user", "content": "Hi"}],
            max_tokens=10,
        )

        return JSONResponse({
            "success": True,
            "model": creds.get("model", ""),
            "provider": creds.get("provider", ""),
            "response_preview": response.choices[0].message.content[:50] if response.choices else "",
        })
    except Exception as e:
        return JSONResponse({"success": False, "error": str(e)}, status_code=400)


# ── Run ───────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import argparse
    import uvicorn

    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--host", type=str, default="0.0.0.0")
    args = parser.parse_args()

    # Pre-load credentials at startup
    _get_credentials()
    creds = _credentials_cache
    if creds:
        logger.info(f"Credentials loaded: {creds.get('model')} via {creds.get('provider')} at {creds.get('base_url')}")
    else:
        logger.warning("No credentials found — configure in ~/.hermes/config.yaml or Settings page")

    uvicorn.run(app, host=args.host, port=args.port)