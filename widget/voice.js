import recognizerSource from '../public/recognizer.js?raw';
import captureSource from '../public/capture.js?raw';
import { Capture } from '../src/audio.js';
import { applyEvents, wordsToText } from '../src/transcript.js';

// The standalone widget has no asset server. Pin the same TinyASR v10 files
// as scripts/check-assets.js and restrict the worker to these four GETs.
const fetchAssets = `
const integrity = {
  'tinyasr-relaxed.wasm': 'sha256-AvW2jAaacVloF5kq39/rFlfpebOf25RjxI7L73rPHh0=',
  'tinyasr.wasm': 'sha256-/q9nT4W2b/gCQzl/PBDxA9Xu+S/64ndJBgHqRa8usOc=',
  'models/silero_vad.onnx.gz': 'sha256-T0/QlPfQWoUtA3xcGQyR/SwLhwR/T3iNpjrXMi5/vBM=',
  'models/en-ru-uk.tzf.gz': 'sha256-UhXU5skLnBGfEmeGLYODO6W26pwoxd9Ovv5CZeJvL1M=',
};
const fetch = path => {
  if (!Object.hasOwn(integrity, path)) throw new Error('Unknown TinyASR asset.');
  const file = path.endsWith('.wasm') ? 'web/' + path : path;
  return self.fetch('https://dkaraush.github.io/tinyasr/' + file, {
    integrity: integrity[path], credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
  });
};
`;

const scriptUrl = source => URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));

export function createVoice({ onState, onDraft, onText, onError }) {
  let state = 'idle';
  let worker, workerUrl, workletUrl, turn;
  let destroyed = false;

  function setState(next) {
    state = next;
    onState(next);
  }

  function release() {
    turn?.capture?.close();
    turn = undefined;
    worker?.terminate();
    worker = undefined;
  }

  function cancel(message) {
    release();
    onDraft('');
    setState('idle');
    if (message) onError(message);
  }

  async function requestMic(current) {
    setState('permission');
    try {
      await current.capture.prepare(false, undefined, workletUrl);
      if (turn === current) worker.postMessage({ type: 'start', lang: 'en' });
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
      case 'ready':
        requestMic(turn);
        break;
      case 'started':
        try {
          turn.capture.start();
          setState('listening');
        } catch { cancel('Could not start recording.'); }
        break;
      case 'events':
        applyEvents(turn, data.events);
        onDraft(wordsToText([...turn.words, ...turn.draft]));
        break;
      case 'stopped': {
        const text = wordsToText(turn.words).trim();
        turn = undefined; // Keep the loaded model available for the next tap.
        onDraft('');
        setState('idle');
        if (text) onText(text);
        else onError('No speech detected. Please try again.');
        break;
      }
      case 'error':
        cancel(state === 'loading' ? 'Could not load the speech model. Check your connection and try again.'
          : 'Speech recognition stopped unexpectedly. Please try again.');
    }
  }

  async function start() {
    if (destroyed || turn) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      onError('Voice input requires HTTPS or localhost in a supported browser.');
      return;
    }
    const current = turn = { words: [], draft: [] };
    try {
      workletUrl ??= scriptUrl(captureSource);
      current.capture = new Capture({
        onAudio(samples) {
          if (turn === current) worker.postMessage({ type: 'audio', samples }, [samples.buffer]);
        },
        onError(message) {
          if (turn === current) cancel(message);
        },
      });
      if (worker) return requestMic(current);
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

  async function stop() {
    if (!turn || state === 'finishing') return;
    if (state !== 'listening') return cancel();
    const current = turn;
    setState('finishing');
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

  return { start, stop, destroy };
}
