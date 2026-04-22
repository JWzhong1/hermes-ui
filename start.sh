#!/bin/bash
# Hermes Web UI launcher
# Usage: ./start.sh [port]

PORT=${1:-8765}
VENV="/home/dockeruser/.hermes/hermes-agent/venv"
UI_DIR="/home/dockeruser/.hermes/hermes-ui"

cd "$UI_DIR"
"$VENV/bin/python3" server.py --port "$PORT"