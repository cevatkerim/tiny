import { storedStories } from '../engine/semantic.js';

const lifetime = 7 * 24 * 60 * 60 * 1000;
const maxSites = 6;

function openCache() {
  // Called in the extension context. The visited site has no access to this DB.
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('tiny-page-cache', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('sites', { keyPath: 'origin' });
      request.result.createObjectStore('stories');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

function validOrigin(value) {
  if (typeof value !== 'string' || !/^https?:\/\//.test(value)) return false;
  try { return new URL(value).origin === value; } catch { return false; }
}

const clean = (records, origin) => [...storedStories(records, origin).values()];

async function access(origin, operation, stories) {
  if (!validOrigin(origin)) throw new TypeError('Expected an HTTP or HTTPS origin');
  const writing = operation === 'enable' || operation === 'save';
  const snapshot = writing ? clean(stories, origin) : [];
  const db = await openCache();
  try {
    // Serialize the opt-in check and write across extension windows. Keep the
    // timestamps separate so eviction never reads other sites' embeddings.
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['sites', 'stories'], 'readwrite');
      const sites = tx.objectStore('sites');
      const pages = tx.objectStore('stories');
      const result = { enabled: false, stories: [], updated: undefined };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('Cache transaction cancelled'));
      const remove = key => {
        sites.delete(key);
        pages.delete(key);
      };
      const request = sites.getAll();
      request.onsuccess = () => {
        const now = Date.now();
        const others = [];
        let current;
        // Expire on any access. Only an explicit write can renew a site.
        for (const site of request.result) {
          if (!validOrigin(site.origin) || !Number.isSafeInteger(site.updated) ||
              site.updated > now || now - site.updated >= lifetime) remove(site.origin);
          else if (site.origin === origin) current = site;
          else others.push(site);
        }
        if (operation === 'disable') return remove(origin);
        if (!current && operation !== 'enable') return;
        result.enabled = true;
        if (!writing) {
          result.updated = current.updated;
          const read = pages.get(origin);
          read.onsuccess = () => { result.stories = clean(read.result, origin); };
          return;
        }
        others.sort((a, b) => b.updated - a.updated);
        for (const site of others.slice(maxSites - 1)) remove(site.origin);
        sites.put({ origin, updated: now });
        pages.put(snapshot, origin);
        result.updated = now;
        result.stories = snapshot;
      };
    });
  } finally { db.close(); }
}

export async function loadCache(origin) {
  return access(origin, 'load');
}

export async function setCache(origin, enabled, stories = []) {
  if (typeof enabled !== 'boolean') throw new TypeError('Expected a cache preference');
  return access(origin, enabled ? 'enable' : 'disable', stories);
}

export async function saveCache(origin, stories) {
  return access(origin, 'save', stories);
}
