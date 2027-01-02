// One inference at a time. Terminating a worker interrupts an outstanding
// WASM pass even while its event loop is busy.
let worker;
export function unload() {
  worker?.terminate();
  worker = null;
}

async function infer(request, { signal, onModel }) {
  signal.throwIfAborted();
  let timer, fail, current;
  const cold = !worker;
  try {
    onModel(worker ? 'Kev' : 'Loading Kev');
    worker ??= new Worker(chrome.runtime.getURL('kev-worker.js'), { type: 'module' });
    current = worker;
    const answer = await new Promise((resolve, reject) => {
      fail = () => reject(new Error('Local inference interrupted'));
      timer = setTimeout(fail, 90000);
      signal.addEventListener('abort', fail, { once: true });
      current.onmessage = ({ data }) => {
        if (data.ready) {
          onModel('Kev', cold);
        } else if (data.failed) fail();
        else resolve(data);
      };
      current.onerror = fail;
      current.onmessageerror = fail;
      current.postMessage(request);
    });
    signal.throwIfAborted();
    return answer;
  } catch (error) {
    if (worker === current) unload();
    throw error;
  } finally {
    clearTimeout(timer);
    if (fail) signal.removeEventListener('abort', fail);
    if (current) current.onmessage = current.onerror = current.onmessageerror = null;
  }
}

// Keep site schemas, input values and the user's tool request out of the
// page-label resolver, its provider and its debug ledger.
export function interpretTools(text, tools, options) {
  return infer({ kind: 'webmcp', text, tools }, options);
}

export async function matchLocally(text, { choices, signal, command, onModel }) {
  const shortlist = choices.slice(0, 10);
  const labels = shortlist.map(item => item.label);
  const start = performance.now();
  let confidence, index = -1, loadMs;
  try {
    const answer = await infer({ text, labels }, { signal, onModel(name, loaded) {
      if (loaded) loadMs = performance.now() - start;
      onModel(name);
    } });
    ({ index, confidence } = answer);
    return shortlist[index]?.id || null;
  } finally {
    command.recordLocal({
      duration: performance.now() - start, loadMs,
      confidence, labels, index, count: labels.length, matched: index >= 0,
    });
  }
}
