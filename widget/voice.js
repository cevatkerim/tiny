import recognizerSource from '../public/recognizer.js?raw';
import captureSource from '../public/capture.js?raw';
import { Capture } from '../src/audio.js';
import { applyEvents, wordsToText } from '../src/transcript.js';
import { Endpoint } from './endpoint.js';

// The standalone widget has no asset server. Pin the same TinyASR v10 files
// as scripts/check-assets.js and restrict the worker to these four GETs.
const fetchAssets = import.meta.env.ORBIT_OFFLINE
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

export function createVoice({ onState, onDraft, onText, onError, onProgress, onLevel }) {
  let state = 'idle';
  let worker, workerUrl, workletUrl, turn, timer;
  let destroyed = false;

  function setState(next) {
    state = next;
    onState(next);
  }

  function release() {
    clearTimeout(timer);
    turn?.capture?.close();
    turn = undefined;
    worker?.terminate();
    worker = undefined;
  }

  function cancel(message) {
    release();
    onLevel?.(0);
    onDraft('');
    setState('idle');
    if (message) onError(message);
  }

  // Idle speech (including a stalled mic) should flush any pending words.
  // Stalled loading or finalization instead releases the worker for retry.
  function watch(current, ms = 12000) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (turn !== current) return;
      if (state === 'listening') finish('timeout');
      else cancel('Speech recognition timed out. Please try again.');
    }, ms);
  }

  async function requestMic(current) {
    setState('permission');
    try {
      await current.capture.prepare(false, undefined, workletUrl);
      if (turn !== current) return;
      watch(current);
      worker.postMessage({ type: 'start', lang: 'en' });
    } catch (error) {
      if (turn !== current) return;
      cancel(error.name === 'NotAllowedError'
        ? 'Allow microphone access in your browser and try again.'
        : 'Could not open the microphone. Check your audio input and try again.');
    }
  }

  function receive({ data, target }) {
    if (target !== worker || !turn) return;
    switch (data.type) {
      case 'progress':
        watch(turn, 60000);
        onProgress?.(data.value);
        break;
      case 'ready':
        clearTimeout(timer);
        requestMic(turn);
        break;
      case 'started':
        try {
          turn.capture.start();
          watch(turn);
          setState('listening');
        } catch { cancel('Could not start recording.'); }
        break;
      case 'events': {
        applyEvents(turn, data.events);
        const text = wordsToText([...turn.words, ...turn.draft]);
        if (state === 'listening' && turn.endpoint.update(text)) watch(turn);
        onDraft(text);
        break;
      }
      case 'stopped': {
        clearTimeout(timer);
        const { stoppedAt, stopReason, endpoint } = turn;
        const speechEndAt = endpoint.speechEndAt(stoppedAt);
        const text = wordsToText(turn.words).trim();
        const finalAt = performance.now();
        turn = undefined; // Keep the loaded model available for the next tap.
        onDraft('');
        setState('idle');
        if (text) onText(text, {
          speechEndAt, stoppedAt, finalAt, decodeMs: data.decodeMs, silenceMs: endpoint.silenceMs, stopReason,
        });
        else onError('No speech detected. Please try again.');
        break;
      }
      case 'error':
        cancel(state === 'loading' ? 'Could not load the speech model. Check your connection and try again.'
          : 'Speech recognition stopped unexpectedly. Please try again.');
    }
  }

  async function start(silenceMs) {
    if (destroyed || turn) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      onError('Voice input requires HTTPS or localhost in a supported browser.');
      return;
    }
    const current = turn = { words: [], draft: [], endpoint: new Endpoint(silenceMs) };
    try {
      workletUrl ??= scriptUrl(captureSource);
      current.capture = new Capture({
        onAudio(samples) {
          if (turn !== current) return;
          // Measure the tail flushed by finish() but only trigger one stop.
          const frame = current.endpoint.push(samples);
          worker.postMessage({ type: 'audio', samples }, [samples.buffer]);
          if (state !== 'listening') return;
          onLevel?.(frame.level);
          if (frame.done && turn === current) finish('silence');
        },
        onError(message) {
          if (turn === current) cancel(message);
        },
      });
      if (worker) return requestMic(current);
      watch(current, 60000);
      setState('loading');
      // Unlock Web Audio inside the gesture, but wait for the model before
      // opening the microphone so download time never counts as recording.
      await current.capture.context.resume();
      if (turn !== current) return;
      workerUrl ??= scriptUrl(fetchAssets + recognizerSource);
      worker = new Worker(workerUrl);
      worker.onmessage = receive;
      worker.onerror = event => {
        if (event.target === worker) cancel('Could not start the speech engine.');
      };
      worker.postMessage({ type: 'init' });
    } catch {
      if (turn === current) cancel('Voice input is unavailable in this browser.');
    }
  }

  async function finish(stopReason) {
    if (!turn || state === 'finishing') return;
    if (state !== 'listening') return cancel();
    const current = turn;
    current.stoppedAt = performance.now();
    current.stopReason = stopReason;
    watch(current, 30000);
    setState('finishing');
    onLevel?.(0);
    try {
      await current.capture.finish();
      if (turn === current) worker.postMessage({ type: 'stop' });
    } catch {
      if (turn === current) cancel('Could not finish recording. Please try again.');
    }
  }

  function destroy() {
    destroyed = true;
    release();
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    if (workletUrl) URL.revokeObjectURL(workletUrl);
  }

  return { start, stop: () => finish('manual'), destroy };
}
