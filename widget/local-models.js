import { createElement, ArrowUpRight, Cpu, Download, X } from 'lucide';
import { semanticMatcher } from './semantic.js';
import css from './local-models.css?inline';

const labels = {
  mini: ['MiniLM', 'Search by meaning', '24 MB'],
  kev: ['Kev 0.6B', 'Match intent to controls', '359 MB'],
};
const icon = svg => createElement(svg, { 'aria-hidden': 'true', 'stroke-width': 1.8 });
const cacheName = 'tiny-assistant-models-v1';

// One outstanding request per model. Closing a tab, disabling a model or
// stopping a command can interrupt WASM by terminating its dedicated worker.
function modelClient(kind, url, changed) {
  let worker, pending, sequence = 0, state = 'off';
  function update(next, progress) {
    state = next;
    changed(next, progress);
  }
  function stop(next = 'off') {
    worker?.terminate();
    worker = undefined;
    pending?.reject(new Error('Model unavailable'));
    update(next);
  }
  function request(data, signal) {
    signal?.throwIfAborted();
    if (!worker || pending) throw new Error('Model not ready');
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const abort = () => stop('off');
      let timer;
      function tick() {
        clearTimeout(timer);
        timer = setTimeout(() => stop('failed'), data.kind ? 120000 : 90000);
      }
      tick();
      function finish(callback, result) {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        pending = undefined;
        callback(result);
      }
      signal?.addEventListener('abort', abort, { once: true });
      pending = {
        id, resolve: value => finish(resolve, value), reject: error => finish(reject, error),
        tick,
      };
      worker.postMessage({ ...data, id });
    });
  }
  async function start(cachedOnly = false) {
    if (worker) return;
    update('loading');
    try {
      const current = worker = new Worker(url, { type: 'module' });
      current.onerror = () => { if (worker === current) stop('failed'); };
      current.onmessage = ({ data }) => {
        if (worker !== current) return;
        if (data.progress != null) {
          pending?.tick();
          update('loading', data);
        } else if (pending && data.id === pending.id) {
          if (data.failed) stop(cachedOnly && state === 'loading' ? 'missing' : 'failed');
          else pending.resolve(data);
        }
      };
      await request({ kind, cachedOnly });
      if (worker === current) update('ready');
    } catch { if (!worker && state === 'loading') stop('failed'); }
  }
  return { start, stop, request, get ready() { return state === 'ready'; }, get state() { return state; } };
}

export function setupLocalModels(root, { scope, signal, options, run, reveal }) {
  const url = new URL(options.worker || '/tiny-models.js', location.href);
  if (url.origin !== location.origin) throw new Error('Host the model worker on the page origin.');
  const style = document.createElement('style');
  style.textContent = css;
  const panel = document.createElement('dialog');
  panel.id = 'local-models';
  panel.setAttribute('aria-labelledby', 'models-title');
  panel.innerHTML = `
    <div class="model-heading"><h2 id="models-title">On-device models</h2>
      <button class="done tool" aria-label="Close models" autofocus></button></div>
    <p>Try either model or use both. Your words and page content stay on this device.</p>
    <div class="options"></div>
    <p class="notice">The first model adds a shared 14 MB runtime. Downloads from Hugging Face and jsDelivr are verified and cached in this browser when possible.</p>
    <button class="clear-models">Clear model downloads</button>
    <span class="storage-result" role="status"></span>`;
  root.append(style, panel);
  const trigger = document.createElement('button');
  trigger.className = 'models tool';
  trigger.setAttribute('aria-label', 'On-device models');
  trigger.title = 'On-device models';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.append(icon(Cpu));
  root.querySelector('.keyboard').after(trigger);
  panel.querySelector('.done').append(icon(X));
  const clear = panel.querySelector('.clear-models');
  const notice = panel.querySelector('.storage-result');
  const clients = {};
  const prefs = 'tiny:models:' + scope + ':';
  let semantic;
  function saved(kind) {
    try { return sessionStorage.getItem(prefs + kind) === 'on'; } catch { return false; }
  }
  function show() {
    reveal?.();
    if (!panel.open) panel.showModal();
  }
  trigger.onclick = show;
  panel.querySelector('.done').onclick = () => panel.close();
  let suspending = false;
  for (const [kind, [name, description, size]] of Object.entries(labels)) {
    const row = document.createElement('div');
    row.dataset.model = kind;
    row.innerHTML = `<div class="model-line"><div><strong></strong><span></span></div>
      <button class="toggle"></button></div>
      <progress hidden max="1"></progress><div class="model-status" role="status"></div>
      <button class="example" hidden></button>`;
    panel.querySelector('.options').append(row);
    row.querySelector('strong').textContent = name;
    row.querySelector('.model-line span').textContent = description;
    const toggle = row.querySelector('.toggle');
    const status = row.querySelector('.model-status');
    const meter = row.querySelector('progress');
    const example = row.querySelector('.example');
    const prompt = options.examples?.[kind];
    if (prompt) {
      example.textContent = 'Try “' + prompt + '”';
      example.append(icon(ArrowUpRight));
      example.onclick = () => {
        panel.close();
        run(prompt, { source: 'shortcut' });
      };
    }
    function render(state, data) {
      const ready = state === 'ready', loading = state === 'loading';
      if (row.dataset.state !== state) {
        const first = !row.dataset.state;
        row.dataset.state = state;
        if (!first && !suspending && !loading) {
          try {
            if (ready) sessionStorage.setItem(prefs + kind, 'on');
            else sessionStorage.removeItem(prefs + kind);
          } catch { /* Optional */ }
        }
        if (!ready && kind === 'mini') semantic = undefined;
        const caption = ready ? 'Turn off' : loading ? 'Cancel' : state === 'failed' ? 'Retry' : size;
        toggle.textContent = caption;
        if (!ready && !loading) toggle.prepend(icon(Download));
        toggle.setAttribute('aria-label', (ready || loading ? caption : 'Enable') + ' ' + name);
        example.hidden = !ready || !prompt;
        meter.hidden = !loading;
        meter.removeAttribute('value');
        meter.setAttribute('aria-label', 'Preparing ' + name);
        trigger.classList.toggle('enabled', !!panel.querySelector('[data-state=ready]'));
        trigger.classList.toggle('loading', !!panel.querySelector('[data-state=loading]'));
      }
      if (data) {
        meter.value = data.progress;
        status.textContent = data.progress >= 1 ? 'Verifying and starting…' :
          'Loading ' + Math.floor(data.loaded / 1e6) + ' of ' + Math.ceil(data.total / 1e6) + ' MB';
      } else {
        status.textContent = {
          ready: 'On · Ready in this tab', off: '', loading: 'Preparing…',
          missing: 'Not in cache. Enable to download again.',
          failed: 'Couldn’t load the model. Check your connection and available memory.',
        }[state];
      }
    }
    const client = clients[kind] = modelClient(kind, url, render);
    render('off');
    toggle.onclick = () => {
      notice.textContent = '';
      if (client.ready || client.state === 'loading') client.stop();
      else client.start();
    };
  }
  function restore() {
    suspending = false;
    for (const [kind, client] of Object.entries(clients)) {
      if (saved(kind)) client.start(true);
    }
  }
  function suspend() {
    suspending = true;
    for (const client of Object.values(clients)) client.stop();
    panel.close();
  }
  clear.onclick = async () => {
    for (const client of Object.values(clients)) client.stop();
    try {
      await caches.delete(cacheName);
      notice.textContent = 'Cleared saved models.';
    } catch { notice.textContent = 'Storage unavailable. Models turned off.'; }
  };
  window.addEventListener('pagehide', suspend, { signal });
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); }, { signal });
  signal.addEventListener('abort', suspend, { once: true });
  restore();

  const { mini, kev } = clients;
  return {
    show, trigger,
    get active() { return mini.ready || kev.ready; },
    get controls() { return kev.ready; },
    async match({ text, entries, ranked, command, signal, onModel }) {
      // Topics belong to MiniLM. A request to operate the interface goes to
      // Kev, which can choose only a live label from our bounded shortlist.
      const controls = entries.filter(i => i.kind !== 'article');
      const intent = /^(?:(?:please )?(?:open|click|navigate|highlight|take me|go to)|i (?:want|need) to)\b|\b(?:button|field|menu|control|look up)\b/i.test(text);
      if (mini.ready && (!kev.ready || !intent || ranked.matches)) {
        onModel('MiniLM');
        semantic ??= semanticMatcher(async (texts, signal) => (await mini.request({ texts }, signal)).vectors);
        const result = await semantic({ text, entries, ranked, command, signal });
        if (result?.item) return { item: result.item, note: 'MiniLM · semantic search' };
        if (result && (ranked.matches || !kev.ready)) return { item: ranked.local, note: 'MiniLM · no close match' };
      }
      if (!kev.ready || ranked.matches?.length) return { item: ranked.local };
      const candidates = ranked.matches ? ranked.ordered : controls;
      const names = new Set();
      const offered = candidates.filter(item => {
        const name = item.label.toLowerCase();
        if (names.has(name)) return false;
        names.add(name);
        return true;
      }).slice(0, 10);
      if (!offered.length) return { item: ranked.local };
      const labels = offered.map(i => i.label);
      const start = performance.now();
      onModel('Kev');
      let result;
      try {
        result = await kev.request({ text, labels }, signal);
        const selected = offered[result.index];
        return selected ? { item: selected, note: 'Kev · intent match' }
          : { item: ranked.local, note: ranked.local ? 'Kev abstained · word match' : 'Kev · no clear match' };
      } finally {
        command?.recordLocal({ labels, duration: performance.now() - start, ...result });
      }
    },
  };
}
