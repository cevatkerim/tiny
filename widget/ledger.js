const keyPath = '/api/v1/key';
const decisionsPath = '/api/v1/decisions';
const chatPath = '/api/v1/chat/completions';
const emptyTotals = () => ({ calls: 0, total: 0, unpriced: 0, pending: 0, input: 0, output: 0 });
const tokens = n => Number.isSafeInteger(n) && n >= 0 ? n : null;

// Redact credentials even when a user accidentally speaks or pastes one into
// a query. Preserve the request's original JSON formatting everywhere else.
function redact(value) {
  return value.replace(/(\bbearer(?:\s|\\[nrt])+)[a-z0-9._~+/=-]+|sk-or-[a-z0-9._-]+/gi,
    (_, prefix) => (prefix || '') + '[redacted]');
}

function modelName(body) {
  try {
    const model = JSON.parse(body)?.model;
    return typeof model === 'string' ? redact(model) : '';
  } catch {
    return '';
  }
}

export function createLedger(onChange = () => {}) {
  const entries = [];
  let totals = emptyTotals();
  let nextId = 1;

  function snapshot() {
    return { ...totals, entries: entries.map(entry => ({ ...entry })) };
  }

  function clear() {
    entries.length = 0;
    totals = emptyTotals();
    onChange(snapshot());
  }

  function start({ path, body }) {
    const billable = path === decisionsPath || path === chatPath;
    if (!billable && path !== keyPath) return () => {};
    const request = billable && typeof body === 'string' ? redact(body) : '';
    const entry = {
      id: nextId++, path, body: request, model: modelName(request),
      state: 'pending', status: null, cost: null, input: null, output: null,
      duration: 0, time: Date.now(), choice: null, confidence: null,
    };
    entries.unshift(entry);
    if (entries.length > 50) entries.pop();
    const session = totals;
    if (billable) {
      totals.calls++;
      totals.pending++;
    }
    onChange(snapshot());

    // Evicted requests still count. Requests from before a clear never do.
    return function finish({ status, usage, failed, cancelled, choice, confidence } = {}) {
      if (session !== totals || entry.state !== 'pending') return;
      entry.duration = Math.max(0, Date.now() - entry.time);
      entry.status = Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
      entry.state = cancelled ? 'cancelled' : failed || entry.status >= 400 ? 'failed' : 'ok';
      if (billable) {
        totals.pending--;
        if (typeof choice === 'string' && /^(?:none|option_[1-9]\d*)$/.test(choice)) entry.choice = choice;
        if (Number.isFinite(confidence) && confidence >= 0 && confidence <= 1) entry.confidence = confidence;
        entry.input = tokens(path === decisionsPath ? usage?.input_tokens : usage?.prompt_tokens);
        entry.output = tokens(path === decisionsPath ? usage?.output_tokens : usage?.completion_tokens);
        totals.input += entry.input ?? 0;
        totals.output += entry.output ?? 0;
        if (Number.isFinite(usage?.cost) && usage.cost >= 0) {
          entry.cost = usage.cost;
          totals.total += entry.cost;
        } else {
          totals.unpriced++;
        }
      }
      onChange(snapshot());
    };
  }

  return { start, clear, snapshot };
}
