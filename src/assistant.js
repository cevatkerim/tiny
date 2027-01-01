const el = id => document.getElementById(id);
let enabled = false;

export function setupAssistant() {
  const button = el('assistant');
  const dialog = el('ai-settings');
  const toggle = el('ai-toggle');
  const portable = Boolean(window.tinyAssets || location.protocol === 'file:');
  button.onclick = async () => {
    dialog.showModal();
    let config;
    if (!portable) {
      try {
        const response = await fetch('/api/assistant', { signal: AbortSignal.timeout(3000) });
        if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
          config = await response.json();
        }
      } catch { /* Static sites only have the local recognizer. */ }
    }
    const available = config?.enabled === true;
    el('openai-state').textContent = available ? 'Configured' : 'Not set up';
    el('mistral-state').textContent = config?.tools ? 'Configured' : 'Optional';
    el('tool-info').hidden = !config?.tools;
    el('ai-info').textContent = available
      ? 'This setting applies to new recordings and samples until you reload this tab. API usage may incur charges.'
      : (portable ? 'This file runs locally. ' : '') +
        'To enable replies, run the project on localhost with OPENAI_API_KEY in .env.local. Add MISTRAL_API_KEY for time and unit conversions. Restart the server after changing keys.';
    toggle.hidden = !available && !enabled;
    toggle.textContent = enabled ? 'Disable assistant' : 'Enable assistant';
  };
  toggle.onclick = () => {
    enabled = !enabled;
    button.setAttribute('aria-pressed', String(enabled));
    el('privacy').textContent = enabled
      ? 'Audio stays on your device. Finalized text goes to the assistant.'
      : 'Audio stays on your device';
    dialog.close();
  };
}

export function showReplies(entry) {
  el('replies').hidden = !entry?.replies;
  el('reply-list').replaceChildren();
  el('reply-status').textContent = entry?.assistantStatus || '';
  for (const reply of entry?.replies || []) {
    const p = document.createElement('p');
    p.textContent = reply;
    el('reply-list').append(p);
  }
}

// One socket per session. The only payload the client sends is committed text.
// Adjacent commits are coalesced, and stop drains the last reply.
export function beginAssistant(entry) {
  if (!enabled) return;
  entry.replies = [];
  let open = false, finished = false, closed = false, pending = 0;
  let buffer = '', timer;
  let socket;
  try {
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') +
      location.host + '/api/assistant');
  } catch {
    entry.assistantStatus = 'Connection blocked. Transcription is still running locally.';
    return;
  }
  const status = text => {
    entry.assistantStatus = text;
    el('reply-status').textContent = text;
  };
  status('Connecting…');
  const watchdog = setTimeout(() => close('Assistant connection timed out.'), 15000);

  function close(message = '') {
    if (closed) return;
    closed = true;
    clearTimeout(watchdog);
    clearTimeout(timer);
    status(message);
    socket.close();
  }
  function drain() {
    if (!open || closed) return;
    if (buffer && socket.readyState === WebSocket.OPEN) {
      socket.send(buffer);
      pending++;
      buffer = '';
    }
    if (finished && !pending) close();
  }
  socket.onclose = () => close('Assistant disconnected.');
  socket.onmessage = ({ data }) => {
    if (closed) return;
    const message = JSON.parse(data);
    switch (message.type) {
      case 'ready':
        clearTimeout(watchdog);
        open = true;
        status('Listening');
        drain();
        break;
      case 'error':
        close(message.message);
        break;
      case 'thinking':
        status('Thinking…');
        entry.replies.push('');
        el('reply-list').append(document.createElement('p'));
        break;
      case 'tool':
        status(message.name + ' · Mistral');
        break;
      case 'delta':
        status('Responding…');
        entry.replies[entry.replies.length - 1] += message.text;
        el('reply-list').lastElementChild.textContent = entry.replies.at(-1);
        break;
      case 'done':
        pending--;
        status('Listening');
        if (finished) drain();
        break;
    }
  };
  return {
    commit(text) {
      if (!text.trim() || closed) return;
      buffer += (buffer ? ' ' : '') + text;
      clearTimeout(timer);
      timer = setTimeout(drain, 450);
    },
    finish() {
      finished = true;
      clearTimeout(timer);
      if (!buffer && !pending) close();
      else drain();
    },
    close,
  };
}
