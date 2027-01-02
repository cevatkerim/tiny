import { OpenJev } from 'open-jev';
import { env } from '@huggingface/transformers';
import { decideTarget } from '../../engine/kev.js';
import { configurePackagedModel } from './packaged.js';
import { decideWebTool } from './tools.js';

const model = configurePackagedModel(env, import.meta.env.PACKAGED_MODEL);
let kev;
self.onmessage = async ({ data }) => {
  try {
    kev ??= await OpenJev.load({ model, dtype: 'q4f16', device: 'wasm' });
    self.postMessage({ ready: true });
    const result = data.kind === 'webmcp'
      ? await decideWebTool(kev, data.text, data.tools)
      : await decideTarget(kev, data.text, data.labels);
    self.postMessage(result);
  } catch {
    self.postMessage({ failed: true });
  }
};
