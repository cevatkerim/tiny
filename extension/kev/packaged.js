// Transformers.js reads the local file headers to estimate progress, then
// fetches the same file again for inference. Answer the metadata probe from
// the verified manifest. A zero high-water mark prevents speculative pulls.
function lazyWeights(size, open) {
  let reader, cancelled = false;
  const body = new ReadableStream({
    async pull(controller) {
      if (!reader) {
        const response = await open();
        if (cancelled) return response.body?.cancel();
        if (response.status !== 200) throw new Error('Packaged weights unavailable');
        reader = response.body.getReader();
      }
      const { done, value } = await reader.read();
      if (cancelled) return;
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      cancelled = true;
      return reader?.cancel(reason);
    },
  }, { highWaterMark: 0 });
  return new Response(body, { headers: {
    'Content-Length': String(size), 'Content-Type': 'application/octet-stream',
  } });
}

// chrome-extension: responses can omit Content-Length. Transformers uses
// it to allocate the weights once, otherwise it repeatedly copies the whole
// buffer. Supply only sizes checked against the files in this extension.
export function packagedFetch(prefix, sizes, fetchFile = fetch) {
  const files = new Map(Object.entries(sizes).map(([name, size]) => [prefix + name, size]));
  async function open(path, options, size) {
    const response = await fetchFile(path, { ...options, redirect: 'error' });
    if (response.status !== 200) return response;
    const length = response.headers.get('Content-Length');
    if (!response.body || (length !== null && Number(length) !== size)) throw new Error('Invalid model file size');
    if (length !== null) return response;

    // Keep the original stream and its backpressure. In particular, never
    // materialize a second 347 MB Kev buffer to measure a local file.
    const headers = new Headers(response.headers);
    headers.set('Content-Length', String(size));
    let received = 0;
    const body = response.body.pipeThrough(new TransformStream({
      transform(chunk, output) {
        received += chunk.byteLength;
        if (received > size) throw new Error('Oversized model file');
        output.enqueue(chunk);
      },
      flush() {
        if (received !== size) throw new Error('Truncated model file');
      },
    }));
    return new Response(body, { headers });
  }
  return async (path, options) => {
    const size = files.get(path);
    if (!size) return new Response(null, { status: 404 }); // optional file probe
    if (path.endsWith('.onnx_data')) return lazyWeights(size, () => open(path, options, size));
    return open(path, options, size);
  };
}

export function configurePackagedModel(env, { folder, model, sizes }) {
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/' + folder + '/';
  env.fetch = packagedFetch(env.localModelPath + model + '/', sizes);
  env.useBrowserCache = env.useWasmCache = false;
  env.backends.onnx.wasm.wasmPaths = new URL('./', self.location.href).href;
  env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 1, 4) : 1;
  return model;
}
