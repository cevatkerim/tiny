import { loadEncoder } from './encode.js';
import { env } from '@huggingface/transformers';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/embeddings/';
env.useBrowserCache = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('./', self.location.href).href;
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 1, 4) : 1;

const model = import.meta.env.EMBED_MODEL;
let loading;

self.onmessage = async ({ data }) => {
  const { id, texts } = data ?? {};
  try {
    if (!Array.isArray(texts) || !texts.length || texts.length > 8 ||
        texts.some(text => typeof text !== 'string')) throw new Error('Invalid batch');
    loading ??= loadEncoder(model);
    const encode = await loading;
    const vectors = await encode(texts);
    self.postMessage({ id, vectors });
  } catch {
    self.postMessage({ id, failed: true });
  }
};
