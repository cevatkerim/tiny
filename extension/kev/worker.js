import { OpenJev } from 'open-jev';
import { env } from '@huggingface/transformers';
import { decideTarget } from '../../engine/kev.js';
import { configurePackagedModel } from './packaged.js';

const model = configurePackagedModel(env, import.meta.env.PACKAGED_MODEL);
let kev;
self.onmessage = async ({ data }) => {
  try {
    kev ??= await OpenJev.load({ model, dtype: 'q4f16', device: 'wasm' });
    self.postMessage({ ready: true });
    self.postMessage(await decideTarget(kev, data.text, data.labels));
  } catch {
    self.postMessage({ failed: true });
  }
};
