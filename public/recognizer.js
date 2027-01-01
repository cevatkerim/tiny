// TinyASR v10, single-threaded WASM. The worker owns one model for its lifetime
// and creates a fresh session (including all recognition state) on each start.
let wasm, model, initialization;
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

  // Some servers set Content-Encoding: gzip on .gz files, so the browser
  // may have decompressed the response already.
  const blob = await new Response(stream).blob();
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

async function initialize() {
  postMessage({ type: 'progress', value: 0 });
  const [binary, asr, vad] = await Promise.all([
    loadRuntime(),
    loadModel('models/en-ru-uk.tzf.gz', true),
    loadModel('models/silero_vad.onnx.gz'),
  ]);
  const { instance } = await WebAssembly.instantiate(binary, {
    env: { now: () => performance.now() / 1000 },
  });
  wasm = instance.exports;
  if (wasm.tinyasr_version() !== 10) throw new Error('Expected TinyASR version 10.');
  model = withBuffer(asr, a => withBuffer(vad, v => checkedHandle((err, size) =>
    wasm.tinyasr_load(a, asr.length, v, vad.length, err, size))));
  postMessage({ type: 'progress', value: 1 });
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
  try {
    switch (data.type) {
      case 'init':
        initialization ??= initialize();
        await initialization;
        postMessage({ type: 'ready' });
        break;
      case 'start': {
        if (!model) throw new Error('TinyASR is still loading.');
        if (session) throw new Error('A session is already running.');
        const code = new TextEncoder().encode(data.lang + '\0');
        // Keep the default beam (4) for final words and use cheap greedy
        // refreshes mid-sentence to help slower devices keep up.
        const beam = 0;
        const lowCpu = 1;
        decodeMs = 0;
        session = withBuffer(code, lang => checkedHandle((err, size) =>
          wasm.tinyasr_session_new(model, lang, wasm.tinyasr_clock(), beam, lowCpu, err, size)));
        postMessage({ type: 'started' });
        break;
      }
      case 'audio': {
        const { samples } = data;
        if (session && samples.length) {
          withBuffer(samples, ptr => {
            const start = performance.now();
            const events = wasm.tinyasr_session_push(session, ptr, samples.length);
            decodeMs += performance.now() - start;
            emitEvents(events);
          });
        }
        break;
      }
      case 'stop':
        if (session) {
          const start = performance.now();
          const events = wasm.tinyasr_session_finish(session);
          decodeMs += performance.now() - start;
          emitEvents(events);
        }
        releaseSession();
        postMessage({ type: 'stopped', decodeMs });
        break;
    }
  } catch (error) {
    if (data.type === 'init') initialization = undefined;
    releaseSession();
    postMessage({ type: 'error', message: error.message });
  }
};
