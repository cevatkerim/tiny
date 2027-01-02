import { Capture } from '../src/audio.js';
import { applyEvents, wordsToText } from '../src/transcript.js';
import { Endpoint } from './endpoint.js';
import { bundledPack, packFor, speechSettings } from './languages.js';

// The calling app owns the worker and worklet URLs. Keep the initialized
// worker between successful turns, but open a fresh microphone each time.
// loadPack supplies any language pack that isn't next to the worker.
export function createVoice({ onState, onDraft, onText, onError, onProgress, onLevel, onLanguage, isLong }, assets) {
  let state = 'idle';
  let worker, workerPack, turn, timer;
  let detectorReady = false;
  let destroyed = false;

  function setState(next) {
    state = next;
    onState(next);
  }

  function release() {
    clearTimeout(timer);
    clearTimeout(turn?.limit);
    turn?.capture?.close();
    turn?.download?.abort();
    turn = undefined;
    stopWorker();
  }

  function stopWorker() {
    worker?.terminate();
    worker = undefined;
    detectorReady = false;
  }

  function cancel(message, name) {
    release();
    onLevel?.(0);
    onDraft('');
    setState('idle');
    if (message && !destroyed) onError(message, name);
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
    if (turn !== current) return;
    try {
      await current.capture.prepare(false, undefined, assets.workletUrl);
      if (turn !== current) return;
      watch(current);
      worker.postMessage({ type: 'start', lang: current.autoDetect ? 'auto' : current.language,
        fallback: current.language });
    } catch (error) {
      if (turn !== current) return;
      cancel(error.name === 'NotAllowedError'
        ? 'Allow microphone access in your browser and try again.'
        : 'Could not open the microphone. Check your audio input and try again.', error.name);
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
        if (turn.autoDetect) detectorReady = true;
        requestMic(turn);
        break;
      case 'started':
        try {
          turn.capture.start();
          watch(turn);
          if (turn.reply) {
            // Give a short follow-up three seconds to START speaking. Speech
            // can precede the first decoded word. Bound the total even in noise.
            const current = turn;
            const stop = () => {
              if (turn === current && state === 'listening') finish('timeout');
            };
            current.limit = setTimeout(() => {
              if (turn !== current || state !== 'listening') return;
              if (current.endpoint.lastSpeech === null && !current.endpoint.text) stop();
              else current.limit = setTimeout(stop, 5000);
            }, 3000);
          }
          setState('listening');
        } catch { cancel('Could not start recording.'); }
        break;
      case 'language':
        // A corrected session replays the original audio. Discard both
        // committed and partial words before consuming its new events.
        if (data.reset) {
          turn.words = [];
          turn.draft = [];
          turn.endpoint.update('');
          onDraft('');
        }
        onLanguage?.(data.lang);
        break;
      case 'events': {
        applyEvents(turn, data.events);
        const text = wordsToText([...turn.words, ...turn.draft]);
        if (isLong?.(text)) turn.endpoint.wait(2400);
        if (state === 'listening' && turn.endpoint.update(text)) watch(turn);
        onDraft(text);
        break;
      }
      case 'stopped': {
        clearTimeout(timer);
        clearTimeout(turn.limit);
        const { stoppedAt, stopReason, endpoint, language, autoDetect } = turn;
        const speechEndAt = endpoint.speechEndAt(stoppedAt);
        const text = wordsToText(turn.words).trim();
        const finalAt = performance.now();
        turn = undefined; // Keep the loaded model available for the next tap.
        onDraft('');
        setState('idle');
        if (destroyed) return;
        if (text) onText(text, {
          speechEndAt, stoppedAt, finalAt, decodeMs: data.decodeMs, silenceMs: endpoint.silenceMs, stopReason,
          language: data.lang || language, autoDetect, detected: data.detected === true, lidMs: data.lidMs,
        });
        else onError('No speech detected. Please try again.');
        break;
      }
      case 'error':
        if (data.detector) return cancel('Language detection unavailable. Choose a spoken language in Tiny settings.');
        cancel(state === 'loading' ? 'Could not load the speech model. Check your connection and try again.'
          : 'Speech recognition stopped unexpectedly. Please try again.');
    }
  }

  async function start(silenceMs, settings, { download = false, reply = false } = {}) {
    if (destroyed || turn) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      onError('Voice input requires HTTPS or localhost in a supported browser.');
      return;
    }
    const current = turn = { ...speechSettings(settings), reply, words: [], draft: [], endpoint: new Endpoint(silenceMs) };
    onLanguage?.(current.language);
    try {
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
      const pack = packFor(current.language);
      // One worker holds one pack. Free it before loading another.
      if (worker && workerPack !== pack.name) stopWorker();
      if (worker && (!current.autoDetect || detectorReady)) return requestMic(current);
      watch(current, 60000);
      setState('loading');
      if (turn !== current) return;
      // Unlock Web Audio inside the gesture, but wait for the model before
      // opening the microphone so download time never counts as recording.
      await current.capture.context.resume();
      if (turn !== current) return;
      if (worker) return worker.postMessage({ type: 'init', lang: 'auto' });
      let bytes;
      if (pack.name !== bundledPack) {
        current.download = new AbortController();
        bytes = await assets.loadPack(pack, { download, signal: current.download.signal, onProgress(value) {
          if (turn !== current) return;
          watch(current, 60000);
          onProgress?.(0.9 * value);
        } }).catch(() => null);
        if (turn !== current) return;
        if (!bytes) return cancel('Could not load ' + pack.languages[current.language] + '. Check your connection and try again.');
        watch(current, 60000);
      }
      worker = new Worker(assets.workerUrl);
      workerPack = pack.name;
      worker.onmessage = receive;
      worker.onerror = event => {
        if (event.target === worker) cancel('Could not start the speech engine.');
      };
      worker.postMessage({ type: 'init', lang: current.autoDetect ? 'auto' : current.language, pack: bytes?.buffer },
        bytes ? [bytes.buffer] : []);
    } catch {
      if (turn === current) cancel('Voice input is unavailable in this browser.');
    }
  }

  async function finish(stopReason) {
    if (!turn || state === 'finishing') return;
    if (state !== 'listening') return cancel();
    const current = turn;
    clearTimeout(current.limit);
    current.stoppedAt = performance.now();
    current.stopReason = stopReason;
    watch(current, 30000);
    setState('finishing');
    if (turn !== current) return;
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
  }

  return { start, stop: () => finish('manual'), destroy };
}
