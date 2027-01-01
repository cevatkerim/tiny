const keyPath = '/api/v1/key';
const decisionsPath = '/api/v1/decisions';
const chatPath = '/api/v1/chat/completions';
const emptyTotals = () => ({ calls: 0, total: 0, unpriced: 0, pending: 0, input: 0, output: 0 });
const nonnegativeInt = n => Number.isSafeInteger(n) && n >= 0 ? n : null;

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

// Model calls for a command are sequential. Aggregate repeated passes on a
// second page, but keep the individual requests available in execution order.
export function summarizeCommand(group) {
  const stages = [];
  const models = new Map();
  let cost = 0, unpriced = 0, pending = 0;
  for (const request of group.requests) {
    if (request.state === 'pending') pending++;
    else if (request.cost === null) unpriced++;
    else cost += request.cost;
    if (!models.has(request.model)) models.set(request.model, {
      kind: 'model', model: request.model, duration: 0, calls: 0,
    });
    const stage = models.get(request.model);
    stage.calls++;
    stage.duration += request.duration;
  }
  if (group.pause !== null) stages.push({ kind: 'pause', duration: group.pause });
  if (group.asr !== null) stages.push({ kind: 'asr', duration: group.asr });
  if (group.search) {
    const { waitMs, duration } = group.search;
    if (waitMs > 1) stages.push({ kind: 'index', duration: waitMs });
    stages.push({ kind: 'embed', duration: duration - (waitMs > 1 ? waitMs : 0) });
  }
  if (group.local) {
    const { loadMs = 0, duration } = group.local;
    if (loadMs > 0) stages.push({ kind: 'warmup', duration: loadMs });
    stages.push({ kind: 'device', duration: Math.max(0, duration - loadMs) });
  }
  stages.push(...models.values());
  if (group.duration !== null) {
    const elapsed = stages.reduce((ms, stage) => ms + stage.duration, 0);
    stages.push({ kind: 'page', duration: Math.max(0, group.duration - elapsed) });
  }
  const calls = group.requests.length;
  return { stages, calls, pending, unpriced, cost: calls && calls === unpriced + pending ? null : cost };
}

export function createLedger(onChange = () => {}, now = () => performance.now()) {
  const entries = [];
  let totals = emptyTotals();
  let nextId = 1;

  function snapshot() {
    return { ...totals, entries: entries.map(entry => entry.requests
      ? { ...entry, requests: entry.requests.map(request => ({ ...request })) }
      : { ...entry }) };
  }

  function clear() {
    entries.length = 0;
    totals = emptyTotals();
    onChange(snapshot());
  }

  function add(entry) {
    entries.unshift(entry);
    if (entries.length > 50) entries.pop();
  }

  function beginCommand({ text, source, timing, submittedAt = now() }) {
    const session = totals;
    const startAt = timing?.speechEndAt ?? timing?.stoppedAt ?? submittedAt;
    const group = {
      id: nextId++, kind: 'command', time: Date.now(), source, text: redact(text),
      state: 'pending', revision: 0, requests: [], duration: null, outcome: '',
      pause: timing?.speechEndAt == null ? null : Math.max(0, timing.stoppedAt - startAt),
      silenceMs: timing?.silenceMs ?? null,
      stopReason: timing?.stopReason ?? null,
      asr: timing ? Math.max(0, timing.finalAt - timing.stoppedAt) : null,
      decodeMs: timing?.decodeMs ?? null,
      language: timing?.language, autoDetect: timing?.autoDetect, detected: timing?.detected,
      lidMs: timing?.lidMs,
    };
    add(group);
    onChange(snapshot());
    return {
      recordLocal(details) {
        if (session !== totals || group.state !== 'pending') return;
        const { duration, loadMs, confidence, index } = details;
        // Preserve the model's positions even when a label needs redaction.
        const labels = Array.isArray(details.labels) ? details.labels.slice(0, 10).map(label =>
          typeof label === 'string' ? redact(label.slice(0, 120)).slice(0, 120) : '[redacted]') : [];
        const selected = Number.isInteger(index) && index >= 0 && index < labels.length ? index : -1;
        group.local = Object.freeze({
          duration: Number.isFinite(duration) ? Math.max(0, duration) : 0,
          loadMs: Number.isFinite(loadMs) ? Math.max(0, loadMs) : 0,
          confidence: Number.isFinite(confidence) && confidence >= 0 && confidence <= 1 ? confidence : null,
          count: labels.length || nonnegativeInt(details.count) || 0,
          matched: labels.length ? selected >= 0 : details.matched === true,
          labels: Object.freeze(labels), index: selected,
        });
      },
      recordControls({ count, matches, caption, toolbar }) {
        if (session !== totals || group.state !== 'pending') return;
        if (nonnegativeInt(count) === null || nonnegativeInt(matches) === null || matches > count) return;
        group.controls = Object.freeze({ count, matches, ...(caption && { caption: true, toolbar: !!toolbar }) });
      },
      recordArticles({ count, matches = 0 }) {
        if (session !== totals || group.state !== 'pending') return;
        if (nonnegativeInt(count) === null || nonnegativeInt(matches) === null || matches > count) return;
        group.articles = Object.freeze({ count, matches });
      },
      recordSearch({ duration, waitMs, count, matches, similarity, failed, unit }) {
        if (session !== totals || group.state !== 'pending') return;
        if (!Number.isFinite(duration) || !Number.isFinite(waitMs)) return;
        group.search = Object.freeze({
          ...(unit === 'item' && { unit }),
          duration, waitMs: Math.max(0, Math.min(waitMs, duration)), failed: !!failed,
          count: nonnegativeInt(count) ?? 0, matches: nonnegativeInt(matches) ?? 0,
          similarity: Number.isFinite(similarity) ? similarity : null,
        });
      },
      start(options) {
        if (session !== totals || group.state !== 'pending') return () => {};
        return start(options, group);
      },
      end(outcome, state = 'action', at = now()) {
        if (session !== totals || group.state !== 'pending') return;
        group.outcome = redact(outcome);
        group.duration = Math.max(0, at - startAt);
        group.state = state;
        if (state === 'cancelled') group.cancelledAt = at;
        group.revision++;
        onChange(snapshot());
      },
    };
  }

  function start({ path, body }, group) {
    const billable = path === decisionsPath || path === chatPath;
    if (!billable && path !== keyPath) return () => {};
    const request = billable && typeof body === 'string' ? redact(body) : '';
    const entry = {
      id: nextId++, path, body: request, model: modelName(request),
      state: 'pending', status: null, cost: null, input: null, output: null,
      duration: 0, time: Date.now(), choice: null, confidence: null,
    };
    if (group) {
      group.requests.push(entry);
      group.revision++;
    } else add(entry);
    const session = totals;
    if (billable) {
      totals.calls++;
      totals.pending++;
    }
    onChange(snapshot());
    const sentAt = now();

    // Evicted requests still count. Requests from before a clear never do.
    return function finish({ status, usage, failed, cancelled, choice, confidence } = {}) {
      if (session !== totals || entry.state !== 'pending') return;
      // Aborting a fetch can settle after the command has already stopped.
      const end = group?.state === 'cancelled' ? group.cancelledAt : now();
      entry.duration = Math.max(0, end - sentAt);
      if (group) group.revision++;
      entry.status = Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
      entry.state = cancelled ? 'cancelled' : failed || entry.status >= 400 ? 'failed' : 'ok';
      if (billable) {
        totals.pending--;
        if (typeof choice === 'string' && /^(?:none|option_[1-9]\d*)$/.test(choice)) entry.choice = choice;
        if (Number.isFinite(confidence) && confidence >= 0 && confidence <= 1) entry.confidence = confidence;
        entry.input = nonnegativeInt(path === decisionsPath ? usage?.input_tokens : usage?.prompt_tokens);
        entry.output = nonnegativeInt(path === decisionsPath ? usage?.output_tokens : usage?.completion_tokens);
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

  return { start, beginCommand, clear, snapshot };
}
