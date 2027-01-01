// TinyASR v10, single-threaded WASM. The worker owns one model for its lifetime
// and creates a fresh session (including all recognition state) on each start.
let wasm, model, initialization, vadBytes, detector, detectorReady, turn;
let generation = 0;
let session = 0;
let decodeMs = 0;
const decoder = new TextDecoder();

async function fetchAsset(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path} (HTTP ${response.status})`);
  return response;
}

async function loadModel(path, trackProgress = false) {
  const response = await fetchAsset(path);
  const length = Number(response.headers.get('Content-Length'));
  let stream = response.body;
  if (trackProgress && length) {
    let received = 0;
    let last = 0;
    stream = stream.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        received += chunk.byteLength;
        // Reserve the last 10% for decompression and WASM initialization.
        const value = Math.min(0.9, 0.9 * received / length);
        if (value - last >= 0.01) {
          postMessage({ type: 'progress', value });
          last = value;
        }
        controller.enqueue(chunk);
      },
    }));
  }

  return unpack(await new Response(stream).blob());
}

async function unpack(blob) {
  // Some servers set Content-Encoding: gzip on .gz files, so the browser
  // may have decompressed the response already.
  const [a, b] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (a !== 0x1f || b !== 0x8b) return new Uint8Array(await blob.arrayBuffer());
  const unpacked = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(unpacked).arrayBuffer());
}

// WASM allocations can grow memory, invalidating earlier views. Recreate
// views on demand and free each temporary input once TinyASR has copied it.
function withBuffer(data, fn) {
  const ptr = wasm.tinyasr_alloc(data.byteLength);
  try {
    new Uint8Array(wasm.memory.buffer, ptr, data.byteLength)
      .set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    return fn(ptr);
  } finally {
    wasm.tinyasr_dealloc(ptr, data.byteLength);
  }
}

function readString(ptr) {
  const bytes = new Uint8Array(wasm.memory.buffer, ptr);
  return decoder.decode(bytes.subarray(0, bytes.indexOf(0)));
}

function checkedHandle(create) {
  const error = new Uint8Array(512);
  return withBuffer(error, ptr => {
    const handle = create(ptr, error.length);
    if (!handle) throw new Error(readString(ptr) || 'TinyASR initialization failed.');
    return handle;
  });
}

async function loadRuntime() {
  // The upstream relaxed SIMD build is faster on recent browsers. No
  // SharedArrayBuffer or cross-origin isolation is needed by either version.
  const fast = await fetchAsset('tinyasr-relaxed.wasm').then(r => r.arrayBuffer()).catch(() => null);
  if (fast && WebAssembly.validate(fast)) return fast;
  return (await fetchAsset('tinyasr.wasm')).arrayBuffer();
}

// The extension passes a verified language pack it downloaded. Otherwise use
// the English, Russian and Ukrainian pack next to this worker.
async function initialize(pack) {
  if (!pack) postMessage({ type: 'progress', value: 0 });
  const [binary, asr, vad] = await Promise.all([
    loadRuntime(),
    pack ? unpack(new Blob([pack])) : loadModel('models/en-ru-uk.tzf.gz', true),
    loadModel('models/silero_vad.onnx.gz'),
  ]);
  const { instance } = await WebAssembly.instantiate(binary, {
    env: { now: () => performance.now() / 1000 },
  });
  wasm = instance.exports;
  if (wasm.tinyasr_version() !== 10) throw new Error('Expected TinyASR version 10.');
  model = withBuffer(asr, a => withBuffer(vad, v => checkedHandle((err, size) =>
    wasm.tinyasr_load(a, asr.length, v, vad.length, err, size))));
  vadBytes = vad;
  postMessage({ type: 'progress', value: 1 });
}

// Only the extension's Auto option loads TinyLID. API 10 uses the same WASM
// and Silero model for language identification and recognition.
const languages = ['en', 'ru', 'uk'];
const candidates = new TextEncoder().encode(languages.join(',') + '\0');
const sampleRate = 16000, checkpoints = [1, 2, 5, 10, 20];
function detectorError() {
  return Object.assign(new Error('Language detection unavailable. Choose a language and try again.'), { detector: true });
}
async function loadDetector() {
  try {
    const bytes = await loadModel('models/tinylid.bin.gz');
    detector = withBuffer(bytes, p => wasm.tinylid_load(p, bytes.length));
    if (!detector || withBuffer(vadBytes, v => wasm.tinylid_set_vad(detector, v, vadBytes.length)) !== 0) {
      throw detectorError();
    }
    vadBytes = null;
  } catch {
    if (detector) wasm.tinylid_free(detector);
    detector = detectorReady = undefined;
    throw detectorError();
  }
}

function openSession(lang) {
  const code = new TextEncoder().encode(lang + '\0');
  // Default beam (4) for final words and cheap greedy partial refreshes.
  session = withBuffer(code, p => checkedHandle((err, size) =>
    wasm.tinyasr_session_new(model, p, wasm.tinyasr_clock(), 0, 1, err, size)));
}

function push(samples) {
  withBuffer(samples, ptr => {
    const start = performance.now();
    const events = wasm.tinyasr_session_push(session, ptr, samples.length);
    decodeMs += performance.now() - start;
    emitEvents(events);
  });
}

// Silero counts speech rather than microphone time. Reuse its scratch
// buffer for TinyLID's 32-byte language code and the probability float.
function detect(samples, minimum) {
  return withBuffer(samples, input => {
    const out = wasm.tinyasr_alloc(samples.byteLength);
    try {
      const speech = Number(wasm.tinylid_speech(detector, input, samples.length, out)) / sampleRate;
      if (speech < 0) throw detectorError();
      if (speech < minimum) return { speech };
      const result = withBuffer(candidates, list =>
        wasm.tinylid_detect(detector, input, samples.length, list, out, 32, out + 32));
      if (result < 0) throw detectorError();
      if (!result) return { speech };
      return { speech, lang: readString(out), p: new DataView(wasm.memory.buffer).getFloat32(out + 32, true) };
    } finally { wasm.tinyasr_dealloc(out, samples.byteLength); }
  });
}

function checkLanguage(final = false) {
  if (!turn.pcm || turn.length < (final ? sampleRate / 2 : turn.next)) return;
  const samples = turn.pcm.subarray(0, turn.length);
  const start = performance.now();
  const { speech, lang, p } = detect(samples, final ? 0.5 : turn.target);
  turn.lidMs += performance.now() - start;
  turn.target = checkpoints.find(s => s > speech) ?? Infinity;
  turn.next = turn.length + Math.max(0.5, turn.target - speech) * sampleRate;
  // A weak final guess can resolve an uncertain turn but must not undo an
  // earlier confident decision. TinyLID always names a candidate for speech.
  const min = final && !turn.detected ? 0.4 : speech < 2 ? 0.85 : speech < 5 ? 0.75 : 0.6;
  if (!languages.includes(lang) || !(p >= min)) return;
  turn.detected = true;
  if (lang === turn.lang) return;
  // The ASR session has a fixed language. Replace all prior events from
  // the fallback session, including already committed words.
  releaseSession();
  openSession(lang);
  turn.lang = lang;
  postMessage({ type: 'language', lang, reset: true });
  push(samples);
}

function recognize(samples) {
  if (!turn.pcm) return push(samples);
  const prefix = samples.subarray(0, turn.pcm.length - turn.length);
  turn.pcm.set(prefix, turn.length);
  turn.length += prefix.length;
  push(prefix);
  const full = turn.length === turn.pcm.length;
  checkLanguage(full);
  if (full) {
    // Lock the language after the first 20 s. Never replay a truncated turn.
    turn.pcm = null;
    if (samples.length > prefix.length) push(samples.subarray(prefix.length));
  }
}

function emitEvents(ptr) {
  // The JSON belongs to the session and expires on the next call.
  const events = JSON.parse(readString(ptr));
  if (events.length) postMessage({ type: 'events', events });
}

function releaseSession() {
  if (session) wasm.tinyasr_session_free(session);
  session = 0;
}

self.onmessage = async ({ data }) => {
  // A stop while the model is loading must not start a late session.
  if (data.type === 'stop') generation++;
  const current = generation;
  try {
    switch (data.type) {
      case 'init':
        initialization ??= initialize(data.pack).catch(error => { initialization = undefined; throw error; });
        await initialization;
        if (data.lang === 'auto') await (detectorReady ??= loadDetector());
        if (current !== generation) return;
        postMessage({ type: 'ready' });
        break;
      case 'start': {
        if (turn) throw new Error('A session is already running.');
        const auto = data.lang === 'auto';
        const lang = auto ? (languages.includes(data.fallback) ? data.fallback : 'en') : data.lang;
        turn = { lang, auto, detected: false, lidMs: 0 };
        decodeMs = 0;
        if (!model) await initialization;
        if (current !== generation) return;
        if (!model) throw new Error('TinyASR is still loading.');
        if (auto) {
          await (detectorReady ??= loadDetector());
          if (current !== generation) return;
          Object.assign(turn, { pcm: new Float32Array(20 * sampleRate), length: 0, next: sampleRate, target: 1 });
        }
        openSession(lang);
        if (auto) postMessage({ type: 'language', lang, reset: false });
        postMessage({ type: 'started' });
        break;
      }
      case 'audio': {
        const { samples } = data;
        if (session && samples.length) recognize(samples);
        break;
      }
      case 'stop':
        if (session) {
          // A confident live decision can finish immediately. Only do a
          // final pass when the voice command is still using its fallback.
          if (turn.auto && !turn.detected) checkLanguage(true);
          const start = performance.now();
          const events = wasm.tinyasr_session_finish(session);
          decodeMs += performance.now() - start;
          emitEvents(events);
        }
        releaseSession();
        postMessage({ type: 'stopped', decodeMs, ...(turn?.auto && {
          lang: turn.lang, auto: true, detected: turn.detected, lidMs: turn.lidMs,
        }) });
        turn = undefined;
        break;
    }
  } catch (error) {
    if (current !== generation) return;
    generation++;
    releaseSession();
    turn = undefined;
    postMessage({ type: 'error', message: error.message, ...(error.detector && { detector: true }) });
  }
};
