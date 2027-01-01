import markup from './settings.html?raw';
import { matchWithAI } from '../engine/match.js';

// Opt-in personal-key demo. Use an authenticated backend for shared keys.
export function setupMatching(root, setResolver, signal, ledger) {
  const template = document.createElement('template');
  template.innerHTML = markup;
  const dialog = template.content.firstElementChild;
  root.append(dialog);
  const form = dialog.querySelector('form');
  const model = form.querySelector('select');
  const input = form.querySelector('input');
  const submit = form.querySelector('[type=submit]');
  const error = form.querySelector('[role=alert]');
  const disable = form.querySelector('.disable');
  let connection, checking;

  function reset() {
    checking?.abort();
    checking = undefined;
    input.value = '';
    input.disabled = model.disabled = submit.disabled = false;
    error.hidden = true;
  }

  function openSettings() {
    reset();
    if (connection) model.value = connection.model;
    input.placeholder = connection ? 'Connected · enter a new key to replace' : 'sk-or-v1-…';
    disable.hidden = !connection;
    submit.textContent = connection ? 'Save changes' : 'Enable AI matching';
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  function disconnect() {
    connection = undefined;
    setResolver(null);
    reset();
    dialog.close();
  }
  disable.onclick = disconnect;
  form.querySelector('.back').onclick = () => dialog.close();
  dialog.onclose = reset;
  window.addEventListener('pagehide', disconnect, { signal });

  form.onsubmit = async event => {
    event.preventDefault();
    if (checking) return;
    const key = input.value.trim() || connection?.key;
    function showError(text) {
      error.textContent = text;
      error.hidden = false;
      input.focus();
    }
    if (!key || !/^sk-or-[A-Za-z0-9_.-]{8,512}$/.test(key)) return showError('Enter your OpenRouter key beginning with sk-or-.');
    if (key !== connection?.key) {
      const controller = checking = new AbortController();
      input.disabled = model.disabled = submit.disabled = true;
      submit.textContent = 'Checking key…';
      error.hidden = true;
      let ok = false;
      const finish = ledger?.start({ path: '/api/v1/key' });
      let status;
      try {
        const result = await fetch('https://openrouter.ai/api/v1/key', {
          headers: { Authorization: 'Bearer ' + key },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
          credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        });
        status = result.status;
        ok = result.ok;
      } catch { /* Do not display untrusted provider errors. */ }
      finish?.({ status, failed: !ok, cancelled: controller.signal.aborted });
      if (checking !== controller || !dialog.open) return;
      reset();
      submit.textContent = connection ? 'Save changes' : 'Enable AI matching';
      if (!ok) return showError('OpenRouter could not verify this key. Check your key and connection.');
    }
    connection = { key, model: model.value };
    setResolver((query, { signal, choices, onModel, command }) => matchWithAI({
      ...connection, query, signal, choices, onModel, ledger: command,
    }), model.selectedOptions[0].textContent, connection);
    input.value = '';
    dialog.close();
  };
  signal.addEventListener('abort', disconnect, { once: true });
  openSettings.disconnect = disconnect;
  return openSettings;
}
