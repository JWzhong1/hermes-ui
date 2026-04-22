/* ── Hermes Web UI — Application Logic ──────────────────────────────── */

const SKILLS_DATA = [
  { category: "autonomous-ai-agents", skills: [
    { name: "Claude Code", desc: "Delegate coding tasks to Claude Code CLI agent" },
    { name: "Codex", desc: "Delegate coding tasks to OpenAI Codex CLI agent" },
    { name: "OpenCode", desc: "Delegate coding tasks to OpenCode CLI agent" },
  ]},
  { category: "creative", skills: [
    { name: "Architecture Diagram", desc: "Generate dark-themed SVG diagrams of software systems" },
    { name: "ASCII Art", desc: "Generate ASCII art using pyfiglet (571 fonts)" },
    { name: "Excalidraw", desc: "Create hand-drawn style diagrams" },
    { name: "Infographic", desc: "Generate professional infographics with 21 layout types" },
    { name: "Manim Video", desc: "Production pipeline for mathematical animations" },
    { name: "Pixel Art", desc: "Convert images into retro pixel art" },
    { name: "Songwriting & AI Music", desc: "Songwriting craft and AI music generation" },
  ]},
  { category: "data-science", skills: [
    { name: "Jupyter Live Kernel", desc: "Use a live Jupyter kernel for interactive data analysis" },
  ]},
  { category: "github", skills: [
    { name: "Code Review", desc: "Review code changes by analyzing git diffs" },
    { name: "PR Workflow", desc: "Full pull request lifecycle management" },
    { name: "Issues", desc: "Create, manage, triage GitHub issues" },
    { name: "Repo Management", desc: "Clone, create, fork, and manage repositories" },
  ]},
  { category: "mlops", skills: [
    { name: "Hugging Face Hub", desc: "Search, download, upload ML models and datasets" },
    { name: "llama.cpp", desc: "Local GGUF inference with hardware acceleration" },
    { name: "vLLM Serving", desc: "High-throughput LLM serving with PagedAttention" },
    { name: "Axolotl", desc: "Expert fine-tuning with YAML config workflows" },
    { name: "Unsloth", desc: "Fast 2-5x fine-tuning for LLMs" },
    { name: "TRL Fine-tuning", desc: "Fine-tune LLMs with reinforcement learning" },
    { name: "Outlines", desc: "Guarantee valid JSON/XML structure during generation" },
    { name: "Weights & Biases", desc: "Track ML experiments with automatic logging" },
  ]},
  { category: "media", skills: [
    { name: "YouTube Content", desc: "Fetch transcripts and transform into summaries" },
    { name: "GIF Search", desc: "Search and download GIFs from Tenor" },
    { name: "SongSee", desc: "Generate spectrograms and audio visualizations" },
  ]},
  { category: "productivity", skills: [
    { name: "Google Workspace", desc: "Gmail, Calendar, Drive, Sheets integrations" },
    { name: "Notion", desc: "Create and manage pages, databases, and content" },
    { name: "PowerPoint", desc: "Create and edit PowerPoint presentations" },
    { name: "Linear", desc: "Manage issues, projects, and teams via GraphQL API" },
    { name: "Nano PDF", desc: "Edit PDFs with natural-language instructions" },
  ]},
  { category: "research", skills: [
    { name: "arXiv", desc: "Search and retrieve academic papers from arXiv" },
    { name: "Polymarket", desc: "Query prediction market data and probabilities" },
    { name: "BlogWatcher", desc: "Monitor blogs and RSS feeds for updates" },
    { name: "LLM Wiki", desc: "Karpathy's LLM Wiki — build persistent knowledge" },
  ]},
  { category: "smart-home", skills: [
    { name: "OpenHue", desc: "Control Philips Hue lights, rooms, and scenes" },
  ]},
  { category: "software-development", skills: [
    { name: "Plan", desc: "Inspect context and write structured implementation plans" },
    { name: "Systematic Debugging", desc: "Structured debugging workflow for bugs and failures" },
    { name: "Test-driven Development", desc: "Implement features with TDD before writing code" },
    { name: "Writing Plans", desc: "Multi-step implementation plans from specs" },
    { name: "Code Review Pipeline", desc: "Pre-commit verification with security scanning" },
  ]},
  { category: "terminal", skills: [
    { name: "Shell Commands", desc: "Execute shell commands, builds, installs, git" },
    { name: "File Operations", desc: "Read, write, search, patch files" },
    { name: "Web Browser", desc: "Navigate, click, type, screenshot web pages" },
    { name: "Code Execution", desc: "Run Python scripts programmatically" },
    { name: "Cron Jobs", desc: "Schedule recurring tasks and automation" },
  ]},
];

// ── State ─────────────────────────────────────────────────────────────
let ws = null;
let isThinking = false;
let currentAssistantMsg = null;
let streamingText = '';

// ── WebSocket ──────────────────────────────────────────────────────────
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);

  ws.onopen = () => {
    updateStatus('connected', 'Connected');
  };

  ws.onclose = () => {
    updateStatus('disconnected', 'Disconnected');
    setTimeout(connectWS, 3000);
  };

  ws.onerror = () => {
    updateStatus('error', 'Connection error');
  };

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    handleMessage(data);
  };
}

function updateStatus(state, text) {
  const dot = document.getElementById('status-dot');
  const label = document.getElementById('status-text');
  dot.className = `status-dot ${state}`;
  label.textContent = text;
}

function handleMessage(data) {
  switch (data.type) {
    case 'system':
      addSystemMessage(data.content);
      break;

    case 'user':
      addUserMessage(data.content);
      break;

    case 'token':
      if (!currentAssistantMsg) {
        currentAssistantMsg = addAssistantMessage('');
        streamingText = '';
      }
      streamingText += data.content;
      updateAssistantMessage(currentAssistantMsg, streamingText);
      break;

    case 'done':
      if (currentAssistantMsg) {
        updateAssistantMessage(currentAssistantMsg, data.content || streamingText);
        currentAssistantMsg = null;
        streamingText = '';
      } else if (data.content) {
        addAssistantMessage(data.content);
      }
      removeThinking();
      isThinking = false;
      enableInput();
      break;

    case 'error':
      addErrorMessage(data.content);
      removeThinking();
      isThinking = false;
      enableInput();
      break;
  }
  scrollToBottom();
}

// ── View switching ─────────────────────────────────────────────────────
function switchView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${name}`).classList.add('active');

  document.querySelectorAll('.sidebar-btn').forEach(b => b.classList.remove('active'));
  document.querySelector(`.sidebar-btn[data-view="${name}"]`).classList.add('active');
}

// ── Messages ───────────────────────────────────────────────────────────
function addUserMessage(text) {
  hideWelcome();
  const msg = document.createElement('div');
  msg.className = 'msg msg-user';
  msg.innerHTML = `
    <div class="msg-label">You</div>
    <div class="msg-bubble">${escapeHTML(text)}</div>
  `;
  document.getElementById('messages').appendChild(msg);
  scrollToBottom();
}

function addAssistantMessage(text) {
  hideWelcome();
  const msg = document.createElement('div');
  msg.className = 'msg msg-assistant';
  msg.innerHTML = `
    <div class="msg-label">Hermes</div>
    <div class="msg-bubble">${renderMarkdown(text)}</div>
  `;
  document.getElementById('messages').appendChild(msg);
  return msg;
}

function updateAssistantMessage(msgEl, text) {
  const bubble = msgEl.querySelector('.msg-bubble');
  bubble.innerHTML = renderMarkdown(text);
}

function addSystemMessage(text) {
  const msg = document.createElement('div');
  msg.className = 'msg msg-system';
  msg.innerHTML = `<div class="msg-bubble">${escapeHTML(text)}</div>`;
  document.getElementById('messages').appendChild(msg);
}

function addErrorMessage(text) {
  const msg = document.createElement('div');
  msg.className = 'msg msg-error';
  msg.innerHTML = `<div class="msg-bubble">${escapeHTML(text)}</div>`;
  document.getElementById('messages').appendChild(msg);
}

function showThinking() {
  const el = document.createElement('div');
  el.className = 'thinking-indicator';
  el.id = 'thinking';
  el.innerHTML = `
    <div class="thinking-dots">
      <div class="thinking-dot"></div>
      <div class="thinking-dot"></div>
      <div class="thinking-dot"></div>
    </div>
    <span class="thinking-text">Thinking...</span>
  `;
  document.getElementById('messages').appendChild(el);
  scrollToBottom();
}

function removeThinking() {
  const el = document.getElementById('thinking');
  if (el) el.remove();
}

function hideWelcome() {
  const w = document.querySelector('.welcome-screen');
  if (w) w.style.display = 'none';
}

// ── Input ──────────────────────────────────────────────────────────────
function sendMessage() {
  const input = document.getElementById('input');
  const text = input.value.trim();
  if (!text || isThinking || !ws || ws.readyState !== WebSocket.OPEN) return;

  input.value = '';
  autoResize(input);
  isThinking = true;
  disableInput();
  showThinking();

  ws.send(JSON.stringify({ message: text }));
}

function handleKeyDown(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';

  const btn = document.getElementById('send-btn');
  btn.disabled = !el.value.trim() || isThinking;
}

function disableInput() {
  document.getElementById('input').disabled = true;
  document.getElementById('send-btn').disabled = true;
}

function enableInput() {
  const input = document.getElementById('input');
  input.disabled = false;
  input.focus();
  autoResize(input);
}

function useSuggestion(text) {
  document.getElementById('input').value = text;
  autoResize(document.getElementById('input'));
  sendMessage();
}

// ── Skills ─────────────────────────────────────────────────────────────
function renderSkills() {
  const grid = document.getElementById('skills-grid');
  grid.innerHTML = '';

  SKILLS_DATA.forEach(cat => {
    cat.skills.forEach(skill => {
      const card = document.createElement('div');
      card.className = 'skill-card';
      card.innerHTML = `
        <div class="skill-card-name">${skill.name}</div>
        <div class="skill-card-desc">${skill.desc}</div>
        <div class="skill-card-category">${cat.category}</div>
      `;
      card.onclick = () => {
        switchView('chat');
        document.getElementById('input').value = `Use the ${skill.name} skill to...`;
        autoResize(document.getElementById('input'));
        document.getElementById('input').focus();
      };
      grid.appendChild(card);
    });
  });
}

// ── Settings ───────────────────────────────────────────────────────────
function setTheme(theme) {
  if (theme === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }

  document.querySelectorAll('.toggle-btn').forEach(b => b.classList.remove('active'));
  event.target.classList.add('active');
}

function toggleSwitch(el) {
  el.classList.toggle('active');
}

// ── Settings API ──────────────────────────────────────────────────────
async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    const cfg = await res.json();

    // Provider
    const providerSelect = document.getElementById('setting-provider');
    if (cfg.provider) {
      // Find matching option
      for (const opt of providerSelect.options) {
        if (opt.value === cfg.provider) {
          providerSelect.value = cfg.provider;
          break;
        }
      }
    }

    // Model
    const modelInput = document.getElementById('setting-model');
    if (cfg.model) modelInput.value = cfg.model;

    // Base URL
    const urlInput = document.getElementById('setting-baseurl');
    if (cfg.base_url) urlInput.value = cfg.base_url;

    // API Key — show masked version
    const apiKeyInput = document.getElementById('setting-apikey');
    const apikeyHint = document.getElementById('apikey-hint');
    if (cfg.api_key_set) {
      apiKeyInput.value = '';
      apiKeyInput.placeholder = cfg.api_key_masked || '(configured)';
      apikeyHint.textContent = '✓ Set';
      apikeyHint.style.color = 'var(--accent)';
    } else {
      apiKeyInput.value = '';
      apiKeyInput.placeholder = 'sk-...';
      apikeyHint.textContent = 'Not set';
      apikeyHint.style.color = 'var(--text-muted)';
    }

    // Connection status
    updateConnectionStatus(cfg);
  } catch (e) {
    console.error('Failed to load config:', e);
  }
}

function updateConnectionStatus(cfg) {
  const statusEl = document.getElementById('connection-status');
  const hintEl = document.getElementById('connection-hint');
  const itemEl = document.getElementById('connection-status-item');

  if (cfg.api_key_set) {
    statusEl.innerHTML = `<span style="color:var(--accent)">●</span> Connected — ${cfg.model} via ${cfg.provider}`;
    hintEl.textContent = '';
    itemEl.classList.remove('error');
  } else {
    statusEl.innerHTML = `<span style="color:var(--error)">●</span> No API key configured`;
    hintEl.textContent = 'Set provider + API key below';
    itemEl.classList.add('error');
  }
}

async function saveConfig() {
  const btn = event.target;
  const origText = btn.textContent;
  btn.textContent = 'Saving...';
  btn.disabled = true;

  try {
    const body = {
      provider: document.getElementById('setting-provider').value,
      model: document.getElementById('setting-model').value,
      base_url: document.getElementById('setting-baseurl').value,
    };

    // Only send API key if user entered a new one
    const apiKeyInput = document.getElementById('setting-apikey');
    if (apiKeyInput.value.trim()) {
      body.api_key = apiKeyInput.value.trim();
    }

    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json();

    if (data.success) {
      btn.textContent = '✓ Saved';
      // Update masked key display
      if (data.api_key_masked) {
        apiKeyInput.value = '';
        apiKeyInput.placeholder = data.api_key_masked;
      }
      const apikeyHint = document.getElementById('apikey-hint');
      apikeyHint.textContent = '✓ Set';
      apikeyHint.style.color = 'var(--accent)';

      updateConnectionStatus({
        api_key_set: data.api_key_set,
        model: data.model,
        provider: data.provider,
      });

      setTimeout(() => { btn.textContent = origText; }, 2000);
    } else {
      btn.textContent = '✗ Failed';
      alert('Save failed: ' + (data.error || 'Unknown error'));
      setTimeout(() => { btn.textContent = origText; }, 2000);
    }
  } catch (e) {
    btn.textContent = '✗ Error';
    alert('Save error: ' + e.message);
    setTimeout(() => { btn.textContent = origText; }, 2000);
  } finally {
    btn.disabled = false;
  }
}

async function testConnection() {
  const btn = event.target;
  const origText = btn.textContent;
  btn.textContent = 'Testing...';
  btn.disabled = true;

  try {
    const res = await fetch('/api/test-connection', { method: 'POST' });
    const data = await res.json();

    if (data.success) {
      btn.textContent = '✓ Connected';
      alert(`Connection successful!\nModel: ${data.model}\nProvider: ${data.provider}\nResponse: "${data.response_preview}"`);
    } else {
      btn.textContent = '✗ Failed';
      alert('Connection failed: ' + (data.error || 'Unknown error'));
    }
  } catch (e) {
    btn.textContent = '✗ Error';
    alert('Test error: ' + e.message);
  } finally {
    btn.disabled = false;
    setTimeout(() => { btn.textContent = origText; }, 3000);
  }
}

function toggleApiKeyVisibility() {
  const input = document.getElementById('setting-apikey');
  input.type = input.type === 'password' ? 'text' : 'password';
}

function onProviderChange() {
  const provider = document.getElementById('setting-provider').value;
  const urlInput = document.getElementById('setting-baseurl');

  // Auto-fill common base URLs
  const urls = {
    'openrouter': 'https://openrouter.ai/api/v1',
    'anthropic': 'https://api.anthropic.com/v1',
    'openai': 'https://api.openai.com/v1',
    'gemini': 'https://generativelanguage.googleapis.com/v1beta/openai',
    'zai': 'https://api.z.ai/api/paas/v4',
    'kimi-coding': 'https://api.kimi.com/v1',
    'minimax': 'https://api.minimax.chat/v1',
    'ollama': 'http://localhost:11434/v1',
  };

  if (urls[provider] && !urlInput.value.trim()) {
    urlInput.value = urls[provider];
  }
}

// ── Utilities ──────────────────────────────────────────────────────────
function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function renderMarkdown(text) {
  // Minimal markdown renderer
  let html = escapeHTML(text);

  // Code blocks
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (m, lang, code) => {
    return `<pre><code>${code}</code></pre>`;
  });

  // Inline code
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Bold
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  // Italic
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  // Links
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>');

  // Paragraphs
  html = html.split('\n\n').map(p => `<p>${p}</p>`).join('');

  return html;
}

function scrollToBottom() {
  const el = document.getElementById('messages');
  requestAnimationFrame(() => {
    el.scrollTop = el.scrollHeight;
  });
}

// ── Init ───────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  connectWS();
  renderSkills();
  autoResize(document.getElementById('input'));
  loadConfig();

  // Auto-toggle streaming switch
  const streamingSwitch = document.getElementById('toggle-streaming');
  streamingSwitch.classList.add('active');
});