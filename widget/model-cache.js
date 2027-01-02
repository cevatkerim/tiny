// Cache names are scoped by the browser to the embedding site's origin.
// Read only the key list in the picker. Every worker re-hashes the actual
// bytes before use, even for complete-looking files in a shared origin.
export const cacheName = 'tiny-assistant-models-v1';

// Also embedded as source in the standalone speech worker. Keep this function
// self-contained and use only web platform APIs available in dedicated workers.
export function modelStore(name, origin) {
  // A single Kev object exceeds the per-entry limit in some browsers.
  const partSize = 32 * 1024 * 1024;
  function keys({ digest, size }) {
    return Array.from({ length: Math.ceil(size / partSize) },
      (_, i) => origin + '/.tiny-models/' + digest + '/' + i);
  }

  let storage;
  async function open() {
    try { return await (storage ??= self.caches.open(name)); }
    catch { return null; }
  }

  async function verified(url, file, allowed, advance, redirect = 'follow', signal) {
    const cache = await open();
    const parts = keys(file);
    const cached = cache && await Promise.all(parts.map(key => cache.match(key).catch(() => null)));
    const fromCache = cached?.every(part => part?.ok);
    // The click authorizes exactly the missing files quoted in the picker.
    // A concurrent eviction or a corrupt cached part needs a fresh decision.
    if (!fromCache && !allowed.includes(file.digest)) {
      // Remove invalid or unreadable entries so the next inspection can
      // quote a repair download, even if a key was present but unusable.
      if (cached) await Promise.all(parts.map((key, i) => cached[i]?.ok || cache.delete(key).catch(() => {})));
      throw new Error('Cache unavailable');
    }
    const responses = fromCache ? cached : [await self.fetch(url, {
      credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect, signal,
    })];
    const bytes = new Uint8Array(file.size);
    let offset = 0;
    try {
      for (const response of responses) {
        if (!response.ok || !response.body) throw new Error('File unavailable');
        const reader = response.body.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (offset + value.byteLength > bytes.length) {
            await reader.cancel();
            throw new Error('Unexpected file size');
          }
          bytes.set(value, offset);
          offset += value.byteLength;
          advance(value.byteLength);
        }
      }
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      if (offset !== bytes.length || Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== file.digest) {
        throw new Error('Verification failed');
      }
    } catch (error) {
      if (fromCache) await Promise.all(parts.map(key => cache.delete(key).catch(() => {})));
      throw error;
    }
    if (cache && !fromCache) {
      for (const [i, key] of parts.entries()) {
        const chunk = bytes.subarray(i * partSize, (i + 1) * partSize);
        try { await cache.put(key, new Response(chunk)); } catch { break; }
      }
    }
    return bytes;
  }
  return { keys, verified };
}
