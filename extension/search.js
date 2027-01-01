import { maxPassages, maxStories, packVector, readablePath, searchStories, storedStories } from '../engine/semantic.js';
import { send } from './bridge.js';

const prefix = 'tiny:articles:v1:';
const maxSites = 6;
const lock = fn => navigator.locks.request('tiny-article-index', fn);
const store = () => chrome.storage.session;

// Keep articles the user actually opened ahead of feed previews. A large
// feed remains searchable in full until the user moves to another page.
function retained(records) {
  return [...records.values()].filter(r => r.path)
    .sort((a, b) => Number(a.body) - Number(b.body)).slice(-maxStories);
}

async function fingerprint(texts) {
  const data = new TextEncoder().encode(JSON.stringify(texts));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
}

// One session index per opted-in origin. The queue keeps inference off the
// panel thread and finishes already captured articles during same-site visits.
export class ArticleIndex {
  constructor(origin, notify) {
    this.origin = origin;
    this.key = prefix + origin;
    this.notify = notify;
    this.reset();
  }

  reset() {
    this.epoch = null;
    this.visible = new Map();
    this.records = new Map();
    this.pipeline = Promise.resolve();
    this.inference = Promise.resolve();
    this.progress = null;
    this.error = '';
    this.worker?.terminate();
    this.worker = null;
    this.interrupt?.();
  }

  get enabled() { return !!this.epoch; }

  async load() {
    try {
      const current = (await store().get(this.key))[this.key];
      if (current?.epoch) {
        this.records = storedStories(current.stories, this.origin);
        this.epoch = current.epoch;
      }
    } catch { this.error = 'Session storage unavailable'; }
  }

  async enable() {
    this.reset();
    const epoch = this.epoch = crypto.randomUUID();
    try {
      await lock(async () => {
        if (epoch !== this.epoch) return;
        const sites = Object.entries(await store().get(null))
          .filter(([key]) => key.startsWith(prefix) && key !== this.key)
          .sort((a,b) => b[1].updated - a[1].updated);
        if (sites.length >= maxSites) await store().remove(sites.slice(maxSites - 1).map(([key]) => key));
        await store().set({ [this.key]: { epoch, updated: Date.now(), stories: [] } });
      });
    } catch {
      this.reset();
      this.error = 'Could not enable indexing';
    }
    this.notify();
  }

  async clear() {
    this.reset();
    try { await lock(() => store().remove(this.key)); }
    catch { this.error = 'Could not clear index'; }
    this.notify();
  }

  // Never recreate an index after the user cleared it, even from a second
  // window. Merge only the current update, keeping the newest visited paths.
  async save(epoch, updates) {
    await lock(async () => {
      if (epoch !== this.epoch) return;
      const previous = (await store().get(this.key))[this.key];
      if (epoch !== this.epoch) return;
      if (previous?.epoch !== epoch) {
        this.reset();
        this.notify();
        return;
      }
      const stories = storedStories(previous.stories, this.origin);
      for (const record of updates) {
        if (!record.path || (!record.body && stories.get(record.path)?.body)) continue;
        stories.delete(record.path);
        stories.set(record.path, record);
      }
      const data = { epoch, updated: Date.now(), stories: retained(stories) };
      await store().set({ [this.key]: data });
    });
  }

  embed(texts) {
    // A cancelled query can still be running inside WASM when another
    // command starts. Do not overwrite its worker callbacks.
    const { epoch } = this;
    const job = this.inference.then(() => {
      if (!epoch || epoch !== this.epoch) throw new DOMException('Index changed', 'AbortError');
      return this.runWorker(texts);
    });
    this.inference = job.catch(() => {});
    return job;
  }

  runWorker(texts) {
    const worker = this.worker ??= new Worker(chrome.runtime.getURL('embed-worker.js'), { type: 'module' });
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const fail = () => finish();
      const timer = setTimeout(fail, 60000);
      const finish = vectors => {
        clearTimeout(timer);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        this.interrupt = null;
        if (Array.isArray(vectors) && vectors.length === texts.length) return resolve(vectors);
        worker.terminate();
        if (this.worker === worker) this.worker = null;
        reject(new Error('MiniLM failed'));
      };
      this.interrupt = fail;
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }) => { if (data.id === id) finish(data.vectors); };
      worker.postMessage({ id, texts });
    });
  }

  capture(page) {
    if (!this.enabled || this.origin !== page.origin) return;
    const { epoch } = this;
    // Capture while this document is current. Do not retain raw excerpts
    // on the page object, in storage, in the debug log or in provider choices.
    const snapshot = send(page, 'content').catch(() => null);
    this.pipeline = this.pipeline.then(async () => {
      const documents = await snapshot;
      if (epoch !== this.epoch) return;
      if (!Array.isArray(documents)) throw new Error('Article scan failed');
      const visible = new Map();
      const fresh = [];
      const items = new Map(page.items.map(item => [item.id, item]));
      for (const { id, title, path, body, texts } of documents) {
        if (!Array.isArray(texts) || !texts.length || texts.length > maxPassages ||
            texts.some(t => typeof t !== 'string' || t.length > 860)) continue;
        const item = items.get(id);
        if (!item || item.name !== title || (path && !readablePath(path, this.origin))) continue;
        const key = path || id;
        if (visible.has(key)) continue;
        visible.set(key, item);
        const old = this.records.get(key);
        if (old?.body && !body) continue; // An open article beats its preview.
        const hash = await fingerprint(texts);
        if (epoch !== this.epoch) return;
        if (old?.hash === hash) continue;
        fresh.push({ key, texts, record: { title, path, body, hash } });
      }
      this.visible = visible;
      this.error = '';
      for (let i = 0; i < fresh.length;) {
        const batch = [], texts = [];
        while (i < fresh.length && texts.length + fresh[i].texts.length <= 8) {
          texts.push(...fresh[i].texts);
          batch.push(fresh[i++]);
        }
        this.progress = { done: i - batch.length, total: fresh.length };
        this.notify();
        const vectors = await this.embed(texts);
        if (epoch !== this.epoch) return;
        for (const { record, key, texts } of batch) {
          record.codes = vectors.splice(0, texts.length).map(packVector);
          this.records.delete(key);
          this.records.set(key, record);
        }
        await this.save(epoch, batch.map(job => job.record));
        if (epoch !== this.epoch) return;
      }
      const kept = new Set(retained(this.records).map(r => r.path));
      for (const key of this.records.keys()) if (!visible.has(key) && !kept.has(key)) this.records.delete(key);
      this.progress = null;
      this.notify();
    }).catch(() => {
      if (epoch !== this.epoch) return;
      this.progress = null;
      this.error = 'Index incomplete. Rescan to retry.';
      this.notify();
    });
  }

  get stories() {
    const rows = [];
    for (const [key, { path, title, codes, body }] of this.records) {
      const live = this.visible.get(key);
      if (!live && !path) continue;
      const item = live || { kind: 'article', name: title, savedPath: path };
      rows.push({ item, codes, body });
    }
    return rows;
  }

  async search(query, lexical, command, signal) {
    const { epoch } = this;
    const start = performance.now();
    let waitMs = 0, count = 0, best, failed = false;
    try {
      await this.pipeline;
      signal.throwIfAborted();
      if (epoch !== this.epoch) return [];
      waitMs = performance.now() - start;
      const stories = this.stories;
      count = stories.length;
      if (!count) return lexical;
      const [vector] = await this.embed([query]);
      signal.throwIfAborted();
      if (epoch !== this.epoch) return [];
      best = searchStories(vector, stories, lexical);
      return best.matches;
    } catch {
      signal.throwIfAborted();
      failed = true;
      return lexical;
    } finally {
      command.recordSearch({
        waitMs, duration: performance.now() - start, count, failed: failed || !!this.error,
        similarity: best?.similarity, matches: best?.matches.length ?? 0,
      });
    }
  }
}
