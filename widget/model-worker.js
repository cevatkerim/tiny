// One dedicated worker per enabled model. The only allowed downloads are
// immutable public dependencies. Neither the query nor page data enters a URL.
import { env } from '@huggingface/transformers';
import { OpenJev } from 'open-jev';
import { loadEncoder } from '../extension/kev/encode.js';
import { decideTarget } from '../engine/kev.js';

import { models, runtime, sizes } from '../engine/model-manifest.js';
import { cacheName, modelStore } from './model-cache.js';

let infer;

// Two simultaneous approvals can share the runtime. In restricted storage
// contexts Web Locks can fail before the handler even runs. Never retry a
// download when the handler itself has failed.
async function sharedRuntime(load) {
  let started = false;
  try {
    if (navigator.locks) return await navigator.locks.request('tiny-assistant-runtime', () => {
      started = true;
      return load();
    });
  } catch (error) {
    if (started) throw error;
  }
  return load();
}

async function start(kind, allowed) {
  if (!['mini', 'kev'].includes(kind)) throw new Error('Invalid model');
  const { model, revision, files } = models[kind];
  const store = modelStore(cacheName, self.location.origin);
  const total = Object.values(sizes[kind]).reduce((sum, n) => sum + n, runtime.size);
  let loaded = 0, last = 0;
  function progress(n) {
    loaded += n;
    if (loaded === total || performance.now() - last >= 100) {
      self.postMessage({ progress: loaded / total, loaded, total });
      last = performance.now();
    }
  }
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/models/';
  env.useBrowserCache = env.useWasmCache = false;
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.wasmPaths = new URL('./', self.location.href).href;
  const load = () => store.verified('https://cdn.jsdelivr.net/npm/onnxruntime-web@' +
    runtime.version + '/dist/ort-wasm-simd-threaded.wasm', runtime, allowed, progress);
  env.backends.onnx.wasm.wasmBinary = await sharedRuntime(load);
  // Verify the allowlist up front so an evicted file fails promptly. The
  // library can probe and read the same weights more than once.
  const assets = new Map();
  await Promise.all(Object.entries(files).map(async ([name, digest]) => {
    const url = 'https://huggingface.co/' + model + '/resolve/' + revision + '/' + name;
    assets.set(name, await store.verified(url, { size: sizes[kind][name], digest }, allowed, progress));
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
  const { id, kind, allowed = [] } = data;
  try {
    const result = kind ? await start(kind, allowed) : await infer(data);
    self.postMessage({ id, ...result });
  } catch {
    self.postMessage({ id, failed: true });
  }
};
