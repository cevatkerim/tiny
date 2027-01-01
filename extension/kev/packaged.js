// chrome-extension: responses can omit Content-Length. Transformers uses
// it to allocate the weights once, otherwise it repeatedly copies the whole
// buffer. Supply only sizes checked against the files in this extension.
export function packagedFetch(prefix, sizes, fetchFile = fetch) {
  const files = new Map(Object.entries(sizes).map(([name, size]) => [prefix + name, size]));
  return async (path, options) => {
    const size = files.get(path);
    if (!size) return new Response(null, { status: 404 }); // optional file probe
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
