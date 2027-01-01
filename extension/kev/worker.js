import { OpenJev } from 'open-jev';
import { env } from '@huggingface/transformers';
import { decideTarget } from '../../engine/kev.js';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
env.useBrowserCache = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('./', self.location.href).href;
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 1, 4) : 1;

let kev;
self.onmessage = async ({ data }) => {
  try {
    kev ??= await OpenJev.load({
      model: import.meta.env.KEV_MODEL, dtype: import.meta.env.KEV_DTYPE, device: 'wasm',
    });
    self.postMessage({ ready: true });
    self.postMessage(await decideTarget(kev, data.text, data.labels));
  } catch {
    self.postMessage({ failed: true });
  }
};
