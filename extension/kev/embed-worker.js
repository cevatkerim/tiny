import { loadEncoder } from './encode.js';
import { env } from '@huggingface/transformers';
import { configurePackagedModel } from './packaged.js';

const model = configurePackagedModel(env, import.meta.env.PACKAGED_MODEL);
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
