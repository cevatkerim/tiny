import { createElement, ArrowUpRight, Cpu, Download, X } from 'lucide';
import { cacheName, modelStore } from './model-cache.js';
import { speechFiles } from './voice.js';
import { models, runtime, sizes } from '../engine/model-manifest.js';
import { semanticMatcher } from './semantic.js';
import css from './local-models.css?inline';

const labels = {
  speech: ['TinyASR', 'English speech'],
  mini: ['MiniLM', 'Search by meaning'],
  kev: ['Kev 0.6B', 'Match intent to controls'],
};
const icon = svg => createElement(svg, { 'aria-hidden': 'true', 'stroke-width': 1.8 });
function filesFor(kind) {
  if (kind === 'speech') return Object.values(speechFiles);
  return [runtime, ...Object.entries(models[kind].files).map(([name, digest]) => ({ digest, size: sizes[kind][name] }))];
}

function sizeOf(files) {
  const bytes = files.reduce((total, file) => total + file.size, 0);
  return bytes < 1000000 ? Math.ceil(bytes / 1000) + ' KB' : Math.round(bytes / 1e6) + ' MB';
}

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
  async function start(allowed = []) {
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
          if (data.failed) stop(!allowed.length && state === 'loading' ? 'missing' : 'failed');
          else pending.resolve(data);
        }
      };
      await request({ kind, allowed });
      if (worker === current) update('ready');
    } catch { if (!worker && state === 'loading') stop('failed'); }
  }
  return { start, stop, request, get ready() { return state === 'ready'; }, get state() { return state; } };
}

// The permission to use speech and the presence of files are independent.
// Start directly from the click so Web Audio retains the user's gesture.
export function setupLocalModels(root, { scope, signal, options, run, reveal, listen, releaseVoice }) {
  const url = options && new URL(options.worker || '/tiny-models.js', location.href);
  if (url && url.origin !== location.origin) throw new Error('Host the model worker on the page origin.');
  const style = document.createElement('style');
  style.textContent = css;
  const panel = document.createElement('dialog');
  panel.id = 'local-models';
  panel.setAttribute('aria-labelledby', 'models-title');
  panel.innerHTML = `
    <div class="model-heading"><h2 id="models-title"></h2>
      <button class="done tool" aria-label="Close models" autofocus></button></div>
    <p>Models run on your device. Choosing to talk opens the microphone after setup. You can type without downloading anything.</p>
    <div class="options"></div>
    <p class="notice"></p>
    <button class="clear-models">Clear model downloads</button>
    <span class="storage-result" role="status"></span>`;
  root.append(style, panel);
  panel.querySelector('h2').textContent = options ? 'On-device models' : 'Set up voice';
  panel.querySelector('.notice').textContent =
    'Files are verified before use and saved for this site when possible. Speech comes from GitHub Pages.' +
    (options ? ' Sizes include the shared 14 MB runtime when needed. Models come from Hugging Face and jsDelivr.' : '');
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
  const clients = {}, rows = {};
  const prefs = 'tiny:models:' + scope + ':';
  const store = modelStore(cacheName, location.origin);
  let semantic, suspending = false, clearing = false, version = 0, present = new Set();
  function saved(kind) {
    try { return sessionStorage.getItem(prefs + kind) === 'on'; } catch { return false; }
  }
  function show() {
    if (root.querySelector('.bar').dataset.state !== 'idle') return;
    reveal?.();
    if (!panel.open) panel.showModal();
    inspect();
  }
  function syncTrigger() {
    trigger.hidden = root.querySelector('.bar').dataset.state !== 'idle' ||
      (!options && !present.size && !clients.speech?.ready);
    trigger.classList.toggle('enabled', !!panel.querySelector('[data-state=ready]'));
    trigger.classList.toggle('loading', !!panel.querySelector('[data-state=loading]'));
  }
  trigger.onclick = show;
  panel.querySelector('.done').onclick = () => panel.close();

  const speech = clients.speech = {
    state: 'off',
    get ready() { return this.state === 'ready'; },
    set(next) {
      this.state = next;
      change('speech', next);
    },
    start(allowed) {
      panel.close();
      listen(allowed);
    },
    stop(next = 'off') {
      releaseVoice();
      this.set(next);
    },
  };

  function render(kind) {
    const { row, toggle, files, status, meter, example } = rows[kind];
    const { state } = clients[kind];
    const ready = state === 'ready', loading = state === 'loading';
    const missing = files.filter(file => !store.keys(file).every(key => present.has(key)));
    const cached = !missing.length;
    const voice = kind === 'speech';
    const label = ready ? 'Turn off' : loading ? 'Cancel' : voice ?
      (cached ? 'Use & talk' : 'Download & talk') : (cached ? 'Turn on' : 'Download');
    row.dataset.state = state;
    row.dataset.cached = String(cached);
    toggle.disabled = clearing;
    toggle.textContent = label;
    if (!ready && !loading && !cached) toggle.prepend(icon(Download));
    toggle.setAttribute('aria-label', label + ' ' + labels[kind][0] + (ready || loading || cached ? '' : ' · ' + sizeOf(missing)));
    example.hidden = !ready || !options?.examples?.[kind];
    meter.hidden = !loading;
    if (!loading) meter.removeAttribute('value');
    const storage = cached ? 'Saved in this browser' : ready ? 'Only in this tab' : sizeOf(missing) + ' download';
    status.textContent = ready ? 'On · ' + storage : loading ? 'Preparing…' :
      state === 'missing' ? 'Saved files incomplete · ' + storage :
      state === 'failed' ? 'Couldn’t load. Try again · ' + storage : storage;
    toggle.onclick = () => {
      if (clearing) return;
      notice.textContent = '';
      if (ready || loading) clients[kind].stop();
      else clients[kind].start(missing.map(file => file.digest));
    };
  }

  function change(kind, next, data) {
    if (data) {
      const { meter, status } = rows[kind];
      meter.value = data.progress;
      status.textContent = data.progress >= 1 ? 'Verifying and starting…' :
        'Loading ' + Math.floor(data.loaded / 1e6) + ' of ' + Math.ceil(data.total / 1e6) + ' MB';
      return;
    }
    if (!suspending && next !== 'loading') {
      try {
        if (next === 'ready') sessionStorage.setItem(prefs + kind, 'on');
        else sessionStorage.removeItem(prefs + kind);
      } catch { /* Optional */ }
    }
    if (kind === 'mini' && next !== 'ready') semantic = undefined;
    render(kind);
    syncTrigger();
    if (next !== 'loading' && !suspending && !clearing) inspect();
  }

  for (const [kind, [name, description]] of Object.entries(labels)) {
    if (!options && kind !== 'speech') continue;
    const row = document.createElement('div');
    row.dataset.model = kind;
    row.innerHTML = `<div class="model-line"><div><strong></strong><span></span></div>
      <button class="toggle"></button></div>
      <progress hidden max="1"></progress><div class="model-status" role="status"></div>
      <button class="example" hidden></button>`;
    panel.querySelector('.options').append(row);
    row.querySelector('strong').textContent = name;
    row.querySelector('.model-line span').textContent = description;
    const meter = row.querySelector('progress'), example = row.querySelector('.example');
    meter.setAttribute('aria-label', 'Preparing ' + name);
    const prompt = options?.examples?.[kind];
    if (prompt) {
      example.textContent = 'Try “' + prompt + '”';
      example.append(icon(ArrowUpRight));
      example.onclick = () => {
        panel.close();
        run(prompt, { source: 'shortcut' });
      };
    }
    rows[kind] = { row, meter, example, files: filesFor(kind),
      toggle: row.querySelector('.toggle'), status: row.querySelector('.model-status') };
    if (kind !== 'speech') clients[kind] = modelClient(kind, url, (next, data) => change(kind, next, data));
    render(kind);
  }

  let restoring = true;
  async function inspect() {
    if (clearing || suspending) return;
    const current = ++version;
    let keys;
    try {
      keys = await caches.has(cacheName) ? await (await caches.open(cacheName)).keys() : [];
    } catch { keys = null; }
    if (current !== version || clearing || suspending) return;
    present = new Set(keys?.map(req => req.url));
    if (!keys) notice.textContent = 'Storage unavailable. Models can run in this tab only.';
    for (const kind of Object.keys(rows)) render(kind);
    syncTrigger();
    if (!restoring) return;
    restoring = false;
    for (const [kind, client] of Object.entries(clients)) {
      if (!saved(kind) || client.state !== 'off') continue;
      if (rows[kind].row.dataset.cached !== 'true') client.stop('missing');
      else if (kind === 'speech') speech.set('ready');
      else client.start();
    }
  }

  function suspend() {
    suspending = true;
    version++;
    for (const client of Object.values(clients)) client.stop();
    panel.close();
  }
  clear.onclick = async () => {
    clearing = clear.disabled = true;
    version++;
    for (const client of Object.values(clients)) client.stop();
    try {
      await caches.delete(cacheName);
      notice.textContent = 'Cleared saved models.';
    } catch { notice.textContent = 'Storage unavailable. Models turned off.'; }
    present.clear();
    clearing = clear.disabled = false;
    for (const kind of Object.keys(rows)) render(kind);
    syncTrigger();
  };
  window.addEventListener('pagehide', suspend, { signal });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    restoring = true;
    suspending = false;
    inspect();
  }, { signal });
  signal.addEventListener('abort', suspend, { once: true });
  inspect();

  const { mini, kev } = clients;
  return {
    show, trigger, syncTrigger,
    startVoice() {
      if (!speech.ready) return show();
      listen([]);
    },
    voiceState(next) {
      if (next === 'loading') speech.set('loading');
      if (next === 'permission') speech.set('ready');
    },
    voiceError() {
      if (speech.state !== 'loading') return false;
      speech.set('failed');
      return true;
    },
    cancelVoice() {
      if (speech.state === 'loading' || rows.speech.row.dataset.cached !== 'true') speech.stop();
    },
    get active() { return mini?.ready || kev?.ready; },
    get controls() { return kev?.ready; },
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
