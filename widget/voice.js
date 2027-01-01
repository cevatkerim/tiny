import recognizerSource from '../public/recognizer.js?raw';
import captureSource from '../public/capture.js?raw';
import { createVoice as createEngine } from '../engine/voice.js';
import { cacheName, modelStore } from './model-cache.js';

// Probe i32x4.relaxed_trunc_f32x4_s before quoting a download, so a browser
// without relaxed SIMD only needs the baseline runtime.
function speechAssets() {
  const relaxed = globalThis.WebAssembly?.validate?.(new Uint8Array([
    0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,11,1,9,0,65,0,253,15,253,129,2,11,
  ]));
  return {
    ...(relaxed ? {
      'tinyasr-relaxed.wasm': { size: 881201, digest: '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d' },
    } : {
      'tinyasr.wasm': { size: 885977, digest: 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7' },
    }),
    'models/silero_vad.onnx.gz': { size: 1936861, digest: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13' },
    'models/en-ru-uk.tzf.gz': { size: 33400935, digest: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53' },
  };
}

export const speechFiles = import.meta.env.WIDGET_OFFLINE ? {} : speechAssets();

function fetchAssets(allowed) {
  if (import.meta.env.WIDGET_OFFLINE) {
    return 'const files = ' + JSON.stringify(window.tinyAssets) + '; const fetch = path => self.fetch(files[path]);\n';
  }
  return `
const files = ${JSON.stringify(speechFiles)};
const store = (${modelStore})(${JSON.stringify(cacheName)}, ${JSON.stringify(location.origin)});
const allowed = ${JSON.stringify(allowed)};
const total = Object.values(files).reduce((sum, file) => sum + file.size, 0);
let loaded = 0, last = 0;
const fetch = async path => {
  if (!Object.hasOwn(files, path)) throw new Error('Unsupported speech file');
  const file = path.endsWith('.wasm') ? 'web/' + path : path;
  const bytes = await store.verified('https://dkaraush.github.io/tinyasr/' + file, files[path], allowed, n => {
    loaded += n;
    const value = 0.9 * loaded / total;
    if (value - last >= 0.01 || loaded === total) {
      postMessage({ type: 'progress', value });
      last = value;
    }
  }, 'error');
  return new Response(bytes);
};
`;
}

const scriptUrl = source => URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));

export function createVoice(callbacks, allowed = []) {
  let workerUrl, workletUrl;
  const engine = createEngine(callbacks, {
    get workerUrl() {
      if (workerUrl) URL.revokeObjectURL(workerUrl);
      workerUrl = scriptUrl(fetchAssets(allowed) + recognizerSource);
      allowed = []; // A retry after an engine or microphone error is cache-only.
      return workerUrl;
    },
    get workletUrl() { return workletUrl ??= scriptUrl(captureSource); },
  });

  function destroy() {
    engine.destroy();
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    if (workletUrl) URL.revokeObjectURL(workletUrl);
    workerUrl = workletUrl = undefined;
  }

  return { start: engine.start, stop: engine.stop, destroy };
}
