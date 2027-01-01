// One dedicated worker per enabled model. The only allowed downloads are
// immutable public dependencies. Neither the query nor page data enters a URL.
import { env } from '@huggingface/transformers';
import { OpenJev } from 'open-jev';
import { loadEncoder } from '../extension/kev/encode.js';
import { decideTarget } from '../engine/kev.js';

const manifest = import.meta.env.MODEL_MANIFEST;
const sizes = {
  mini: {
    'config.json': 650, 'tokenizer.json': 711661, 'tokenizer_config.json': 366,
    'onnx/model_quantized.onnx': 22972370,
  },
  kev: {
    'config.json': 3244, 'tokenizer.json': 11422650, 'tokenizer_config.json': 697,
    'onnx/model_q4f16.onnx': 877323, 'onnx/model_q4f16.onnx_data': 346769408,
  },
};
let infer, cache, loaded = 0, total, last = 0;
// Large single responses can exceed a browser's per-entry limit even when
// the origin still has plenty of quota. Only reuse complete sets of parts.
const partSize = 32 * 1024 * 1024;

async function verified(url, size, digest, cachedOnly) {
  const key = new URL('/.tiny-models/' + digest, self.location.origin).href;
  const keys = Array.from({ length: Math.ceil(size / partSize) }, (_, i) => key + '/' + i);
  const parts = cache && await Promise.all(keys.map(k => cache.match(k).catch(() => null)));
  const cached = parts?.every(response => response?.ok);
  if (!cached && cachedOnly) throw new Error('Cache unavailable');
  const responses = cached ? parts : [await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })];
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const response of responses) {
    if (!response.ok) throw new Error('File unavailable');
    const reader = response.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > size) throw new Error('Unexpected file size');
      bytes.set(value, offset);
      offset += value.byteLength;
      loaded += value.byteLength;
      if (loaded === total || performance.now() - last >= 100) {
        self.postMessage({ progress: loaded / total, loaded, total });
        last = performance.now();
      }
    }
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (offset !== size || Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== digest) {
    if (cached) await Promise.all(keys.map(k => cache.delete(k).catch(() => {})));
    throw new Error('Verification failed');
  }
  if (!cached && cache) {
    for (const [i, k] of keys.entries()) {
      const chunk = bytes.subarray(i * partSize, (i + 1) * partSize);
      try { await cache.put(k, new Response(chunk)); } catch { break; }
    }
  }
  return bytes;
}

async function start(kind, cachedOnly) {
  if (!['mini', 'kev'].includes(kind)) throw new Error('Invalid model');
  const { model, revision, files } = manifest[kind];
  const wasm = manifest.wasm;
  total = Object.values(sizes[kind]).reduce((sum, n) => sum + n, wasm.size);
  try { cache = await caches.open('tiny-assistant-models-v1'); } catch { /* Optional, e.g. private browsing */ }
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/models/';
  env.useBrowserCache = env.useWasmCache = false;
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.wasmPaths = new URL('./', self.location.href).href;
  const runtime = () => verified(wasm.url, wasm.size, wasm.digest, cachedOnly);
  env.backends.onnx.wasm.wasmBinary = navigator.locks && cache
    ? await navigator.locks.request('tiny-assistant-runtime', runtime) : await runtime();
  // Verify the allowlist up front so an evicted file fails promptly. The
  // library can probe and read the same weights more than once.
  const assets = new Map();
  await Promise.all(Object.entries(files).map(async ([name, digest]) => {
    const url = 'https://huggingface.co/' + model + '/resolve/' + revision + '/' + name;
    assets.set(name, await verified(url, sizes[kind][name], digest, cachedOnly));
  }));
  env.fetch = async path => {
    const prefix = '/models/' + model + '/';
    const name = path.startsWith(prefix) ? path.slice(prefix.length) : '';
    const bytes = assets.get(name);
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
  };
  if (kind === 'mini') {
    const encode = await loadEncoder(model);
    infer = async ({ texts }) => {
      if (!Array.isArray(texts) || !texts.length || texts.length > 8) throw new Error('Invalid batch');
      return { vectors: await encode(texts) };
    };
  } else {
    const kev = await OpenJev.load({ model, dtype: 'q4f16', device: 'wasm' });
    infer = ({ text, labels }) => decideTarget(kev, text, labels);
  }
  assets.clear();
  return { ready: true };
}

self.onmessage = async ({ data }) => {
  const { id, kind, cachedOnly } = data;
  try {
    const result = kind ? await start(kind, cachedOnly) : await infer(data);
    self.postMessage({ id, ...result });
  } catch {
    self.postMessage({ id, failed: true });
  }
};
