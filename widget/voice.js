import recognizerSource from '../public/recognizer.js?raw';
import captureSource from '../public/capture.js?raw';
import { createVoice as createEngine } from '../engine/voice.js';

// The standalone widget has no asset server. Pin the same TinyASR v10 files
// as scripts/check-assets.js and restrict the worker to these four GETs.
const fetchAssets = import.meta.env.WIDGET_OFFLINE
  ? 'const files = ' + JSON.stringify(window.tinyAssets) + '; const fetch = path => self.fetch(files[path]);\n'
  : `
const integrity = {
  'tinyasr-relaxed.wasm': 'sha256-AvW2jAaacVloF5kq39/rFlfpebOf25RjxI7L73rPHh0=',
  'tinyasr.wasm': 'sha256-/q9nT4W2b/gCQzl/PBDxA9Xu+S/64ndJBgHqRa8usOc=',
  'models/silero_vad.onnx.gz': 'sha256-T0/QlPfQWoUtA3xcGQyR/SwLhwR/T3iNpjrXMi5/vBM=',
  'models/en-ru-uk.tzf.gz': 'sha256-UhXU5skLnBGfEmeGLYODO6W26pwoxd9Ovv5CZeJvL1M=',
};
const fetch = async path => {
  if (!Object.hasOwn(integrity, path)) throw new Error('Unknown TinyASR asset.');
  const file = path.endsWith('.wasm') ? 'web/' + path : path;
  const model = path === 'models/en-ru-uk.tzf.gz';
  const response = await self.fetch('https://dkaraush.github.io/tinyasr/' + file, {
    integrity: model ? '' : integrity[path], credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
  });
  if (!model || !response.ok) return response;

  // Fetch with integrity buffers the entire response. Stream this one large
  // file, then verify the exact same digest before TinyASR sees any bytes.
  const bytes = new Uint8Array(33400935);
  const reader = response.body.getReader();
  let received = 0, last = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes.set(value, received);
    received += value.byteLength;
    const progress = 0.9 * received / bytes.length;
    if (progress - last >= 0.01 || received === bytes.length) {
      postMessage({ type: 'progress', value: progress });
      last = progress;
    }
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (received !== bytes.length || 'sha256-' + btoa(String.fromCharCode(...hash)) !== integrity[path]) {
    throw new Error('Invalid speech model.');
  }
  postMessage({ type: 'progress', value: 0.95 });
  // No Content-Length, so the shared worker skips its own download meter.
  return new Response(bytes);
};
`;

const scriptUrl = source => URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));

export function createVoice(callbacks) {
  let workerUrl, workletUrl;
  const engine = createEngine(callbacks, {
    get workerUrl() { return workerUrl ??= scriptUrl(fetchAssets + recognizerSource); },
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
