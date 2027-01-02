import { maxPassages, maxStories, packVector, readablePath, searchStories, storedStories } from '../engine/semantic.js';
import { send, session } from './bridge.js';
import { LinkedQueue } from './linked-queue.js';
import { loadCache, saveCache, setCache } from './page-cache.js';
import { eligiblePath } from '../engine/page-links.js';
import { actionExamples, actionEvidence, actionThreshold } from '../engine/prefetch.js';

const prefix = 'tiny:content:v2:';
const maxSites = 6;
const lock = fn => navigator.locks.request('tiny-content-index', fn);

// Keep articles the user actually opened ahead of feed previews. A large
// feed remains searchable in full until the user moves to another page.
function retained(records) {
  const priority = r => r.linked ? 1 : r.body ? 2 : 0;
  return [...records.values()].filter(r => r.path)
    .sort((a, b) => priority(a) - priority(b)).slice(-maxStories);
}

function validTexts(texts) {
  return Array.isArray(texts) && texts.length > 0 && texts.length <= maxPassages &&
    texts.every(t => typeof t === 'string' && t.length > 0 && t.length <= 860);
}

async function fingerprint(texts) {
  const data = new TextEncoder().encode(JSON.stringify(texts));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
}

// One session index per opted-in origin. The queue keeps inference off the
// extension thread and finishes already captured articles during same-site visits.
export class SiteIndex {
  constructor(origin, notify, incognito = false) {
    this.origin = origin;
    this.persistent = !incognito && typeof indexedDB !== 'undefined';
    this.key = prefix + origin;
    this.notify = notify;
    this.reset();
  }

  reset() {
    this.stopQueue();
    this.linkId = null;
    this.page = null;
    this.cached = false;
    this.cacheError = '';
    this.epoch = null;
    this.visible = new Map();
    this.records = new Map();
    this.pipeline = Promise.resolve();
    this.inference = Promise.resolve();
    this.actions = null;
    this.labels = null;
    this.progress = null;
    this.error = '';
    this.worker?.terminate();
    this.worker = null;
    this.interrupt?.();
  }

  get enabled() { return !!this.epoch; }
  get audit() { return this.linkId && this.queue ? this.queue.audit : []; }

  stopQueue() {
    this.queue?.stop();
    this.queue = null;
  }

  async load() {
    try {
      const current = (await session().get(this.key))[this.key];
      let saved;
      if (this.persistent) {
        try { saved = await loadCache(this.origin); }
        catch { this.cacheError = 'Could not load the saved index.'; }
      }
      if (current?.epoch) {
        this.records = storedStories(current.stories, this.origin);
        this.epoch = current.epoch;
        this.linkId = current.linkId || null;
        this.cached = !!saved?.enabled;
      } else if (saved?.enabled) {
        // Restore searchable embeddings, never the prefetch grant.
        await this.enable(saved.stories);
      }
    } catch { this.error = 'Session storage unavailable'; }
  }

  async enable(restored) {
    this.reset();
    this.cached = !!restored;
    if (restored) this.records = storedStories(restored, this.origin);
    const epoch = this.epoch = crypto.randomUUID();
    try {
      await lock(async () => {
        if (epoch !== this.epoch) return;
        const sites = Object.entries(await session().get(null))
          .filter(([key]) => key.startsWith(prefix) && key !== this.key)
          .sort((a,b) => b[1].updated - a[1].updated);
        if (sites.length >= maxSites) await session().remove(sites.slice(maxSites - 1).map(([key]) => key));
        await session().set({ [this.key]: { epoch, updated: Date.now(), stories: retained(this.records) } });
      });
    } catch {
      this.reset();
      this.error = 'Could not enable indexing';
    }
    this.notify();
  }

  async clear() {
    this.reset();
    try { await lock(async () => {
      await session().remove(this.key);
      if (this.persistent) await setCache(this.origin, false);
    }); }
    catch { this.error = 'Could not clear index'; }
    this.notify();
  }

  async keep(on) {
    if (!this.persistent || !this.enabled) return;
    const { epoch } = this;
    this.cacheError = '';
    try {
      await lock(async () => {
        if (on && this.epoch !== epoch) return;
        const current = (await session().get(this.key))[this.key];
        if (current?.epoch !== epoch) return;
        const saved = await setCache(this.origin, on, current.stories);
        if (this.epoch === epoch) this.cached = saved.enabled;
      });
    } catch { this.cacheError = 'Could not change saved index. Try again.'; }
    this.notify();
  }

  async persist(stories) {
    try { this.cached = (await saveCache(this.origin, stories)).enabled; }
    catch { this.cacheError = 'Could not update saved index. Turn off and clear to retry.'; }
  }

  // Session-specific consent. A fresh token on every opt-in prevents a
  // delayed response from an earlier run being saved after opt-out.
  async setLinked(on) {
    const { epoch, linkId, cached } = this;
    if (!epoch) return;
    this.stopQueue();
    const token = on ? crypto.randomUUID() : null;
    this.error = '';
    this.linkId = token;
    if (!on) for (const [key, r] of this.records) if (r.linked) this.records.delete(key);
    try {
      await lock(async () => {
        const previous = (await session().get(this.key))[this.key];
        // A tab switch may reset this instance while storage is busy. Still
        // finish a revocation, but only for the exact consent it revoked.
        if (on && epoch !== this.epoch) return;
        if (epoch !== previous?.epoch || (!on && previous.linkId !== linkId)) {
          if (epoch === this.epoch) this.reset();
          return;
        }
        const stories = [...storedStories(previous.stories, this.origin).values()].filter(r => on || !r.linked);
        await session().set({ [this.key]: { epoch, linkId: token, updated: Date.now(), stories } });
        if (!on && cached) await this.persist(stories);
      });
    } catch {
      this.linkId = null;
      this.error = 'Could not save your preference. Clear this index to retry.';
    }
    this.notify();
  }

  // Never recreate an index after the user cleared it, even from a second
  // window. Merge only the current update, keeping the newest visited paths.
  async save(epoch, updates, queue = null) {
    return lock(async () => {
      if (epoch !== this.epoch) return;
      const previous = (await session().get(this.key))[this.key];
      if (epoch !== this.epoch) return;
      if (previous?.epoch !== epoch) {
        this.reset();
        this.notify();
        return;
      }
      if (queue && (queue !== this.queue || !this.linkId || this.linkId !== previous.linkId)) return;
      const stories = storedStories(previous.stories, this.origin);
      for (const record of updates) {
        if (!record.path || ((!record.body || record.linked) && stories.get(record.path)?.body)) continue;
        stories.delete(record.path);
        stories.set(record.path, record);
      }
      const data = { epoch, linkId: previous.linkId || null, updated: Date.now(), stories: retained(stories) };
      await session().set({ [this.key]: data });
      if (this.cached) await this.persist(data.stories);
      return true;
    });
  }

  // Only after the site opt-in and hard URL/DOM exclusions. MiniLM is a
  // local veto, never an authority to open a URL. Check consent again
  // after inference in case another panel just disabled it.
  async mayRead(queue, { title, path }, report = () => {}) {
    const active = () => this.enabled && this.queue === queue && queue.allowed &&
      !!this.linkId && this.linkId === queue.linkId;
    const optedIn = async () => {
      const current = (await session().get(this.key))[this.key];
      return active() && current?.epoch === this.epoch && current.linkId === this.linkId;
    };
    if (!active() || !eligiblePath(path, this.origin) || !await optedIn()) return false;
    if (!this.actions) {
      const examples = [];
      for (let i = 0; i < actionExamples.length; i += 8) {
        examples.push(...await this.embed(actionExamples.slice(i, i + 8)));
        if (!active()) return false;
      }
      this.actions = examples;
    }
    const [label] = await this.embed([title]);
    if (!active()) return false;
    const evidence = actionEvidence(label, this.actions);
    report(evidence);
    if (!evidence || evidence.score >= actionThreshold) return false;
    return optedIn();
  }

  async addLinked(queue, { title, path, kind }, texts) {
    const current = () => this.queue === queue && queue.allowed && this.linkId && !this.records.get(path)?.body;
    if (!current() || !validTexts(texts) || !eligiblePath(path, this.origin)) return;
    const hash = await fingerprint(texts);
    if (!current()) return;
    const codes = [];
    // Let interactive queries cut in between small background batches.
    for (let i = 0; i < texts.length; i += 2) {
      const vectors = await this.embed(texts.slice(i, i + 2));
      if (!current()) return;
      codes.push(...vectors.map(packVector));
    }
    const preview = this.records.get(path);
    if (preview && codes.length < maxPassages) codes.push(preview.codes[0]);
    const record = { title, path, kind, body: true, linked: true, hash, codes };
    if (await this.save(this.epoch, [record], queue) && current()) this.records.set(path, record);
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

  // Compare short labels with the same local model, without an index and
  // without storing either side. Callers pass at most one query and its labels.
  async meanings(texts) {
    this.labels ??= new Map();
    const fresh = [...new Set(texts)].filter(text => !this.labels.has(text));
    for (let i = 0; i < fresh.length; i += 8) {
      const batch = fresh.slice(i, i + 8);
      const job = this.inference.then(() => this.runWorker(batch));
      this.inference = job.catch(() => {});
      (await job).forEach((vector, index) => this.labels.set(batch[index], vector));
    }
    const vectors = texts.map(text => this.labels.get(text));
    this.labels.delete(texts[0]); // The spoken phrase isn't worth keeping.
    if (this.labels.size > 400) this.labels.clear();
    return vectors;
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
    if (this.page?.documentId !== page.documentId || this.page?.href !== page.href) {
      this.stopQueue();
      this.visible.clear();
    }
    this.page = page;
    if (this.queue) this.queue.page = page;
    // Capture while this document is current. Do not retain raw excerpts
    // on the page object, in storage, in the debug log or in provider choices.
    const snapshot = send(page, 'content', { linkId: this.linkId }).catch(() => null);
    this.pipeline = this.pipeline.then(async () => {
      const scan = await snapshot;
      if (epoch !== this.epoch) return;
      if (!Array.isArray(scan?.documents) || !Array.isArray(scan.links)) throw new Error('Page scan failed');
      const visible = new Map();
      const fresh = [];
      const items = new Map(page.items.map(item => [item.id, item]));
      for (const { id, title, path, body, texts, kind } of scan.documents) {
        if (!validTexts(texts)) continue;
        const item = items.get(id);
        if (!item || item.name !== title || (path && !readablePath(path, this.origin))) continue;
        const key = path || id;
        if (visible.has(key)) continue;
        visible.set(key, item);
        const old = this.records.get(key);
        if (old?.body && !body) continue; // An open article beats its preview.
        const hash = await fingerprint(texts);
        if (epoch !== this.epoch) return;
        if (old?.hash === hash && !old.linked) continue;
        fresh.push({ key, texts, record: { title, path, body, hash, kind: kind || 'article' } });
      }
      const links = scan.links.filter(link => items.get(link.id)?.name === link.title && eligiblePath(link.path, this.origin));
      for (const link of links) if (!visible.has(link.path)) visible.set(link.path, items.get(link.id));
      if (this.page === page) this.visible = visible;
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
          if (!record.body && this.records.get(key)?.body) continue;
          this.records.delete(key);
          this.records.set(key, record);
        }
        await this.save(epoch, batch.map(job => job.record));
        if (epoch !== this.epoch) return;
      }
      const kept = new Set(retained(this.records).map(r => r.path));
      for (const key of this.records.keys()) if (!visible.has(key) && !kept.has(key)) this.records.delete(key);
      this.progress = null;
      if (this.page === page && this.linkId) {
        this.queue ??= new LinkedQueue(this, page);
        this.queue.update(page, links, scan.allowed, scan.audit);
      }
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
    for (const [key, { path, title, codes, body, kind, linked }] of this.records) {
      const live = this.visible.get(key);
      if (!live && !path) continue;
      const item = live ? { ...live, indexed: true } : { kind: kind || 'article', name: title, savedPath: path };
      rows.push({ item, codes, body, linked, kind });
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
