import { streamReply } from './openrouter.js';
import { duration } from './timing.js';

const el = id => document.getElementById(id);
const realtime = 'openai/gpt-realtime-2.1-mini';
let settings; // Never attach a credential to history, a URL, or browser storage.

export function setupAssistant(cancelSession) {
  const button = el('assistant');
  const dialog = el('ai-settings');
  const form = el('ai-form');
  const submit = el('ai-toggle');
  const input = el('ai-key');
  const model = el('ai-model');
  const error = el('ai-error');
  let config = {};
  let validation;

  function updateForm() {
    const server = model.value === 'server';
    el('key-field').hidden = server;
    input.disabled = server;
    input.placeholder = settings?.key ? 'Key connected · enter a new key to replace' : 'sk-or-v1-…';
    el('ai-disable').hidden = !settings;
    submit.textContent = settings ? 'Save changes' : 'Enable assistant';
    error.hidden = true;
    const info = server
      ? 'The server sends finalized text to OpenAI.' + (config.tools ? ' Mistral handles time and unit conversions.' : '')
      : model.value === realtime
        ? 'Requires OpenRouter Realtime alpha access in the Global region. The preview server relays your key and finalized text to OpenRouter, using Mistral 5 Nano for lookups.'
        : 'Your browser sends the key and finalized conversation directly to OpenRouter.';
    el('ai-info').textContent = info + ' Usage charges may apply.';
  }

  function apply(next) {
    reset();
    cancelSession();
    settings = next;
    button.setAttribute('aria-pressed', String(Boolean(settings)));
    el('privacy').textContent = !settings ? 'Audio stays on your device'
      : 'Audio stays on your device. Finalized text goes to ' + (settings.model === 'server' ? 'OpenAI.' : 'OpenRouter.');
    dialog.close();
  }

  button.onclick = async () => {
    model.value = settings?.model || 'mistralai/mistral-5-nano';
    updateForm();
    dialog.showModal();
    if (window.tinyAssets || location.protocol === 'file:') return;
    try {
      const response = await fetch('/api/assistant', { signal: AbortSignal.timeout(3000) });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return;
      config = await response.json();
      const server = el('server-model');
      const alpha = el('or-realtime');
      server.hidden = server.disabled = !config.enabled;
      alpha.hidden = alpha.disabled = !config.openRouterRealtime;
      if (!dialog.open || validation || input.value || settings) return;
      if (config.enabled && model.value === 'mistralai/mistral-5-nano') model.value = 'server';
      updateForm();
    } catch { /* The browser can still use OpenRouter chat on a static site. */ }
  };
  model.onchange = updateForm;
  input.oninput = () => { error.hidden = true; };
  el('ai-disable').onclick = () => apply(undefined);

  function reset() {
    validation?.abort();
    validation = undefined;
    input.value = '';
    input.readOnly = submit.disabled = model.disabled = false;
  }
  dialog.onclose = reset;
  window.addEventListener('pagehide', () => { reset(); settings = undefined; });

  function showError(text) {
    error.textContent = text;
    error.hidden = false;
    input.focus();
  }
  form.onsubmit = async event => {
    event.preventDefault();
    const selected = model.value;
    const name = model.selectedOptions[0].textContent.split(' · ')[0];
    if (selected === 'server') return apply({ model: selected, name });
    const key = input.value.trim() || settings?.key;
    if (!key || !/^sk-or-[A-Za-z0-9_.-]{8,512}$/.test(key)) {
      return showError('Enter an OpenRouter key beginning with sk-or-.');
    }
    if (key !== settings?.key) {
      // Check credentials without a billable generation or any transcript.
      const controller = new AbortController();
      validation = controller;
      submit.disabled = model.disabled = input.readOnly = true;
      submit.textContent = 'Checking key…';
      error.hidden = true;
      let problem;
      try {
        const response = await fetch('https://openrouter.ai/api/v1/key', {
          headers: { Authorization: 'Bearer ' + key },
          credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (response.status === 401 || response.status === 403) problem = 'OpenRouter rejected that key. Check it and try again.';
        else if (!response.ok) problem = 'OpenRouter could not verify the key. Try again shortly.';
      } catch {
        problem = 'Could not reach OpenRouter. Check your connection and try again.';
      }
      if (controller.signal.aborted || !dialog.open) return;
      validation = undefined;
      submit.disabled = model.disabled = input.readOnly = false;
      updateForm();
      if (problem) return showError(problem);
    }
    apply({ model: selected, key, name });
  };
}

function showMetrics(entry) {
  el('reply-model').textContent = entry?.modelName || '';
  el('response-time').textContent = entry?.responseMs == null ? '' : 'First text ' + duration(entry.responseMs);
}

export function showReplies(entry) {
  el('replies').hidden = !entry?.replies;
  el('reply-list').replaceChildren();
  el('reply-status').textContent = entry?.assistantStatus || '';
  el('reply-hint').hidden = Boolean(entry?.replies?.length);
  showMetrics(entry);
  for (const reply of entry?.replies || []) {
    const p = document.createElement('p');
    p.textContent = reply;
    el('reply-list').append(p);
  }
}

// A socket per recording for Realtime, or one streamed HTTP request per text
// turn with bounded conversational history. Only commits enter the queue.
export function beginAssistant(entry) {
  if (!settings) return;
  const { model, name } = settings;
  const socketMode = model === 'server' || model === realtime;
  const turns = [], history = [];
  const controller = new AbortController();
  let open = !socketMode, finished = false, closed = false, busy = false;
  let buffer = '', timer, watchdog, socket, sentAt;
  entry.replies = [];
  entry.modelName = name;

  function status(text) {
    entry.assistantStatus = text;
    el('reply-status').textContent = text;
  }
  function close(message = '') {
    if (closed) return;
    closed = true;
    clearTimeout(watchdog);
    clearTimeout(timer);
    controller.abort();
    socket?.close();
    status(message);
    if (message) el('reply-hint').hidden = true;
  }
  function receive(message) {
    if (closed) return;
    switch (message.type) {
      case 'ready':
        clearTimeout(watchdog);
        open = true;
        status('Listening');
        pump();
        break;
      case 'error':
        close(message.message);
        break;
      case 'thinking':
        status('Thinking…');
        entry.replies.push('');
        el('reply-hint').hidden = true;
        el('reply-list').append(document.createElement('p'));
        break;
      case 'tool':
        status(message.name);
        break;
      case 'delta': {
        if (!message.text || !busy) return;
        if (sentAt != null) {
          entry.responseMs = performance.now() - sentAt;
          showMetrics(entry);
          sentAt = undefined;
        }
        status('Responding…');
        const list = el('reply-list');
        entry.replies[entry.replies.length - 1] += message.text;
        list.lastElementChild.textContent = entry.replies.at(-1);
        list.scrollTop = list.scrollHeight;
        break;
      }
      case 'done':
        busy = false;
        status('Listening');
        pump();
        break;
    }
  }

  async function pump() {
    if (closed || busy || !open) return;
    if (!turns.length) {
      if (finished) close();
      return;
    }
    busy = true;
    const text = turns.shift();
    sentAt = performance.now();
    entry.responseMs = undefined;
    showMetrics(entry);
    if (socketMode) {
      if (socket.readyState !== WebSocket.OPEN) return close('Assistant disconnected.');
      socket.send(text);
      return;
    }
    receive({ type: 'thinking' });
    history.push({ role: 'user', content: text });
    const timeout = setTimeout(() => close('OpenRouter timed out. Try a shorter question.'), 45000);
    try {
      const content = await streamReply({
        key: settings.key, model, messages: history, signal: controller.signal,
        onText: text => receive({ type: 'delta', text }),
        onTool: name => receive({ type: 'tool', name }),
      });
      history.push({ role: 'assistant', content });
      if (history.length > 10) history.splice(0, 2);
      receive({ type: 'done' });
    } catch (error) {
      if (!closed) close(error.message);
    } finally { clearTimeout(timeout); }
  }
  function drain() {
    if (closed) return;
    if (buffer) {
      if (turns.length >= 5 || buffer.length > 4000) return close('Too much speech queued. Try shorter turns.');
      turns.push(buffer);
      buffer = '';
    }
    pump();
  }

  if (socketMode) {
    status('Connecting…');
    watchdog = setTimeout(() => close('Assistant connection timed out.'), 15000);
    try {
      const route = model === realtime ? '/api/assistant/openrouter' : '/api/assistant';
      socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + route);
      if (model === realtime) socket.onopen = () => { if (!closed) socket.send(settings.key); };
      socket.onclose = () => close('Realtime disconnected. Try a streaming chat model.');
      socket.onmessage = ({ data }) => receive(JSON.parse(data));
    } catch { close('Connection blocked. Transcription is still running locally.'); }
  } else {
    status('Listening');
  }
  return {
    commit(text) {
      if (!text.trim() || closed) return;
      buffer += (buffer ? ' ' : '') + text;
      clearTimeout(timer);
      timer = setTimeout(drain, 200);
    },
    finish() {
      finished = true;
      clearTimeout(timer);
      if (!buffer && !turns.length && !busy) close();
      else drain();
    },
    close,
  };
}
