import { AutoModel, AutoTokenizer, env, mean_pooling } from '@huggingface/transformers';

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
    loading ??= Promise.all([
      AutoTokenizer.from_pretrained(model),
      AutoModel.from_pretrained(model, { device: 'wasm', dtype: 'q8' }),
    ]);
    const [tokenize, encode] = await loading;
    const inputs = tokenize(texts, { padding: true, truncation: true, max_length: 256 });
    const output = await encode(inputs);
    const vectors = mean_pooling(output.last_hidden_state, inputs.attention_mask).normalize(2, -1).tolist();
    self.postMessage({ id, vectors });
  } catch {
    self.postMessage({ id, failed: true });
  }
};
