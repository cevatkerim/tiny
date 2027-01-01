// Language packs are data for the packaged recognizer, never code. Download
// one only after the visitor asks for it, check it against the pinned digest
// and keep it in the extension's own Cache Storage.
import { modelStore } from '../widget/model-cache.js';
import { isBundled, packFor, speechPacks } from '../engine/languages.js';

const cacheName = 'tiny-language-packs-v1';
// Cache keys need an HTTP address, unlike the extension's own. This reserved
// name is never requested.
const openStore = () => modelStore(cacheName, 'https://tiny-assistant.invalid');
const { keys: packKeys } = openStore();

async function savedKeys() {
  try {
    if (!await caches.has(cacheName)) return new Set();
    return new Set((await (await caches.open(cacheName)).keys()).map(request => request.url));
  } catch { return new Set(); }
}
const complete = (pack, keys) => packKeys(pack).every(key => keys.has(key));

// The pack a visitor still has to download for this language, if any.
export async function missingPack(language) {
  if (isBundled(language)) return null;
  const pack = packFor(language);
  return complete(pack, await savedKeys()) ? null : pack;
}

// Without permission this reads the saved copy only, and never the network.
export function loadPack(pack, { download, signal, onProgress }) {
  let loaded = 0;
  // The popup can delete the cache while this page stays open. A store keeps
  // its first cache handle, so use a new one for each load.
  return openStore().verified(pack.url, pack, download ? [pack.digest] : [], bytes => {
    loaded += bytes;
    onProgress(loaded / pack.size);
  }, 'follow', signal);
}

export async function savedSize() {
  const keys = await savedKeys();
  return Object.values(speechPacks).filter(pack => complete(pack, keys)).reduce((sum, pack) => sum + pack.size, 0);
}
export const removePacks = () => caches.delete(cacheName);
