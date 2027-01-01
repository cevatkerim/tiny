// One inference at a time. Terminating a worker interrupts an outstanding
// WASM pass even while its event loop is busy.
let worker;
export function unload() {
  worker?.terminate();
  worker = null;
}

export async function matchLocally(text, { choices, signal, command, onModel }) {
  signal.throwIfAborted();
  const shortlist = choices.slice(0, 10);
  const labels = shortlist.map(item => item.label);
  const start = performance.now();
  let confidence, index = -1, loadMs, timer, fail;
  const cold = !worker;
  try {
    onModel(worker ? 'Kev' : 'Loading Kev');
    worker ??= new Worker(chrome.runtime.getURL('kev-worker.js'), { type: 'module' });
    const answer = await new Promise((resolve, reject) => {
      const current = worker;
      fail = () => reject(new Error('Local inference interrupted'));
      timer = setTimeout(fail, 90000);
      signal.addEventListener('abort', fail, { once: true });
      current.onmessage = ({ data }) => {
        if (data.ready) {
          if (cold) loadMs = performance.now() - start;
          onModel('Kev');
        } else if (data.failed) fail();
        else resolve(data);
      };
      current.onerror = fail;
      current.onmessageerror = fail;
      current.postMessage({ text, labels });
    });
    signal.throwIfAborted();
    ({ index, confidence } = answer);
    return shortlist[index]?.id || null;
  } catch (error) {
    unload();
    throw error;
  } finally {
    clearTimeout(timer);
    if (fail) signal.removeEventListener('abort', fail);
    if (worker) worker.onmessage = worker.onerror = worker.onmessageerror = null;
    command.recordLocal({
      duration: performance.now() - start, loadMs,
      confidence, labels, index, count: labels.length, matched: index >= 0,
    });
  }
}
