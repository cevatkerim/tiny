import test from 'node:test';
import assert from 'node:assert/strict';
import { createLedger, summarizeCommand } from '../engine/ledger.js';

const key = { path: '/api/v1/key' };
const jev = { path: '/api/v1/decisions', body: '{ "model": "typesafe/jev-1.16", "state": "{}" }' };
const chat = { path: '/api/v1/chat/completions', body: '{"model":"mistralai/mistral-5-nano"}' };
const empty = { calls: 0, pending: 0, total: 0, unpriced: 0, input: 0, output: 0 };

test('reports pending and completed calls synchronously, newest request first', t => {
  const events = [];
  const ledger = createLedger(s => events.push(s), () => time);
  let time = 1700000000000;
  t.mock.method(Date, 'now', () => time);
  assert.deepEqual(ledger.snapshot(), { ...empty, entries: [] });
  const first = ledger.start(jev);
  time += 5;
  const second = ledger.start(chat);
  assert.equal(events.length, 2);
  assert.deepEqual(events[1].entries.map(x => x.model), ['mistralai/mistral-5-nano', 'typesafe/jev-1.16']);
  assert.equal(events[1].pending, 2);
  time += 10;
  second({ status: 200, usage: { prompt_tokens: 17, completion_tokens: 3, cost: 0.125 }, choice: 'option_2' });
  assert.equal(events[2].entries[0].duration, 10);
  assert.equal(events[2].pending, 1);
  first({ status: 200, usage: { input_tokens: 13, output_tokens: 4, cost: 0.25 }, choice: 'none', confidence: 0.4 });
  first({ status: 500, usage: { cost: 100 } });
  assert.equal(events.length, 4);
  const { entries, ...totals } = ledger.snapshot();
  assert.deepEqual(totals, { ...empty, calls: 2, total: 0.375, input: 30, output: 7 });
  assert.equal(entries[0].choice, 'option_2');
  assert.deepEqual(entries[1], {
    ...jev, id: 1, model: 'typesafe/jev-1.16', time: time - 15, duration: 15,
    status: 200, state: 'ok', input: 13, output: 4, cost: 0.25, choice: 'none', confidence: 0.4,
  });
  assert.equal(events[0].entries[0].state, 'pending');
  entries[0].body = 'edited';
  assert.equal(ledger.snapshot().entries[0].body, chat.body);
});

test('key checks do not contribute to any totals or store sensitive fields', () => {
  const ledger = createLedger();
  const finish = ledger.start({ ...key, body: 'private', headers: { Authorization: 'Bearer private' } });
  const { entries, ...pending } = ledger.snapshot();
  assert.deepEqual(pending, empty);
  assert.equal(entries[0].body, '');
  finish({ status: 401, error: 'private', usage: { prompt_tokens: 8, cost: 2 }, data: 'private' });
  const { entries: [entry], ...totals } = ledger.snapshot();
  assert.deepEqual(totals, empty);
  assert.equal(entry.state, 'failed');
  assert.equal(entry.cost, null);
  assert.equal(entry.input, null);
  assert.doesNotMatch(JSON.stringify(entry), /private/);
});

test('cost zero is priced, invalid costs stay unpriced, and only valid fields count', () => {
  const ledger = createLedger();
  for (const cost of [-1, null, NaN, Infinity, '0', undefined]) {
    ledger.start(chat)({
      status: '200', failed: true, usage: { cost, prompt_tokens: 1.5, completion_tokens: -1 },
      choice: 'provider message', confidence: 1.2,
    });
  }
  ledger.start(jev)({ usage: null, cancelled: true, failed: true, choice: [], confidence: -0.5 });
  ledger.start(jev)({ status: 200, usage: { input_tokens: 0, output_tokens: 0, cost: 0 }, confidence: 0 });
  const { entries, ...totals } = ledger.snapshot();
  assert.deepEqual(totals, { ...empty, calls: 8, unpriced: 7 });
  assert.equal(entries[0].cost, 0);
  assert.equal(entries[0].input, 0);
  assert.equal(entries[0].confidence, 0);
  assert.equal(entries[1].state, 'cancelled');
  assert.equal(entries[2].state, 'failed');
  for (const entry of entries.slice(1)) {
    for (const key of ['status', 'input', 'output', 'cost', 'choice', 'confidence']) assert.equal(entry[key], null);
  }
});

test('redacts accidental credentials in nested request JSON and ignores provider payloads', () => {
  const ledger = createLedger();
  const body = JSON.stringify({
    model: 'sk-or-v1-secret.key', state: JSON.stringify({ query: 'Bearer private-token and SK-OR-another_secret' }),
    example: 'bearer abc123=/+', count: 3,
  });
  const finish = ledger.start({ ...jev, body, headers: { Authorization: 'Bearer confidential' } });
  finish({ choice: 'option_1 private', status: 200, usage: { raw: 'private' }, response: { body: 'secret' } });
  const [entry] = ledger.snapshot().entries;
  assert.doesNotMatch(JSON.stringify(entry), /secret|private|confidential|abc123/i);
  const sent = JSON.parse(entry.body);
  assert.equal(JSON.parse(sent.state).query, 'Bearer [redacted] and [redacted]');
  assert.equal(sent.count, 3);
  assert.equal(entry.model, '[redacted]');
  assert.equal(entry.choice, null);
});

test('an evicted request can finish once, and clear discards stale completions without reusing IDs', () => {
  const events = [];
  const ledger = createLedger(s => events.push(s));
  const oldest = ledger.start(jev);
  for (let i = 0; i < 50; i++) ledger.start(chat)({ usage: { cost: 0.25, prompt_tokens: 10 } });
  oldest({ status: 200, usage: { cost: 0.5, input_tokens: 2 }, confidence: 0.2 });
  oldest({});
  const { entries, ...totals } = ledger.snapshot();
  assert.equal(entries.length, 50);
  assert.equal(entries[0].id, 51);
  assert.equal(entries.at(-1).id, 2);
  assert.deepEqual(totals, { ...empty, calls: 51, total: 13, input: 502 });
  const stale = ledger.start(jev);
  ledger.clear();
  assert.deepEqual(events.at(-1), { ...empty, entries: [] });
  ledger.start(chat);
  const before = events.length;
  stale({ usage: { cost: 100 } });
  assert.equal(events.length, before);
  assert.equal(ledger.snapshot().entries[0].id, 53);
  assert.equal(ledger.snapshot().pending, 1);
  assert.equal(ledger.snapshot().total, 0);
});

test('one spoken command includes silence, finalization, two Jev passes, fallback and page work', () => {
  let time = 2000;
  const ledger = createLedger(undefined, () => time);
  const timing = { speechEndAt: 1000, stoppedAt: 1920, finalAt: 2000, decodeMs: 480 };
  const command = ledger.beginCommand({ source: 'voice', text: 'Find my invoice', timing });
  const first = command.start(jev);
  const snapshot = ledger.snapshot();
  time += 150;
  first({ status: 200, usage: { cost: 0.125 } });
  time += 30; // routing
  const second = command.start(jev);
  time += 100;
  second({ status: 200, usage: { cost: 0.125 } });
  const third = command.start(chat);
  time += 440;
  third({ status: 200, usage: { cost: 0.5 } });
  time += 10;
  command.end('Highlighted Download');
  command.end('Ignored');
  command.start(chat)({ usage: { cost: 9 } });

  assert.equal(snapshot.entries[0].requests.length, 1);
  assert.equal(snapshot.entries[0].requests[0].state, 'pending');
  const { entries, total, calls } = ledger.snapshot();
  assert.equal(calls, 3);
  assert.equal(total, 0.75);
  assert.equal(entries.length, 1);
  const [group] = entries;
  assert.equal(group.duration, 1730);
  assert.equal(group.decodeMs, 480); // overlapping work, not an extra delay
  assert.equal(group.outcome, 'Highlighted Download');
  assert.deepEqual(group.requests.map(r => r.duration), [150, 100, 440]);
  assert.deepEqual(summarizeCommand(group), {
    calls: 3, cost: 0.75, unpriced: 0, pending: 0, stages: [
      { kind: 'pause', duration: 920 }, { kind: 'asr', duration: 80 },
      { kind: 'model', model: 'typesafe/jev-1.16', calls: 2, duration: 250 },
      { kind: 'model', model: 'mistralai/mistral-5-nano', calls: 1, duration: 440 },
      { kind: 'page', duration: 40 },
    ],
  });
});

test('local, partially priced and cancelled commands remain distinct, even with identical text', () => {
  let time = 50;
  const ledger = createLedger(undefined, () => time);
  const turn = { source: 'typed', text: 'Find sk-or-v1-local-secret' };
  const local = ledger.beginCommand(turn);
  time += 30;
  local.end('Highlighted');
  const partial = ledger.beginCommand(turn);
  partial.start(jev)({ status: 200, usage: { cost: 0.25 } });
  partial.start(chat)({ status: 200 });
  partial.end('Unknown', 'result');
  const cancelled = ledger.beginCommand(turn);
  const late = cancelled.start(chat);
  time += 80;
  cancelled.end('Cancelled', 'cancelled');
  time += 20;
  late({ cancelled: true });
  const { entries, total, unpriced } = ledger.snapshot();
  assert.equal(entries.length, 3);
  assert.equal(total, 0.25);
  assert.equal(unpriced, 2);
  assert.doesNotMatch(JSON.stringify(entries), /secret/);
  const [aborted, subtotal, free] = entries.map(summarizeCommand);
  assert.equal(aborted.cost, null);
  assert.equal(aborted.stages[0].duration, 80);
  assert.equal(aborted.stages[1].duration, 0);
  assert.equal(subtotal.cost, 0.25);
  assert.equal(subtotal.unpriced, 1);
  assert.equal(free.cost, 0);
  assert.deepEqual(free.stages, [{ kind: 'page', duration: 30 }]);
});

test('unknown speech end falls back to mic stop, and clearing drops pending groups', () => {
  const ledger = createLedger(undefined, () => 1200);
  const timing = { speechEndAt: null, stoppedAt: 1100, finalAt: 1190 };
  const voice = { source: 'voice', text: 'Usage', timing };
  ledger.beginCommand(voice).end('Found');
  const [group] = ledger.snapshot().entries;
  assert.equal(group.duration, 100);
  assert.deepEqual(summarizeCommand(group).stages, [
    { kind: 'asr', duration: 90 }, { kind: 'page', duration: 10 },
  ]);
  const command = ledger.beginCommand(voice);
  const finish = command.start(jev);
  ledger.clear();
  finish({ usage: { cost: 1 } });
  command.start(chat)({ usage: { cost: 1 } });
  command.end('Found');
  assert.deepEqual(ledger.snapshot(), { ...empty, entries: [] });
});

test('local inference separates model load from the decision without a provider charge', () => {
  const ledger = createLedger(undefined, () => 0);
  const command = ledger.beginCommand({ text: 'Show prices', source: 'typed' });
  command.recordLocal({ duration: 4080, loadMs: 3000, confidence: 0.73, matched: true, count: 6 });
  command.end('Highlighted prices', 'action', 4100);
  const report = summarizeCommand(ledger.snapshot().entries[0]);
  assert.equal(report.cost, 0);
  assert.equal(report.calls, 0);
  assert.deepEqual(report.stages, [
    { kind: 'warmup', duration: 3000 }, { kind: 'device', duration: 1080 }, { kind: 'page', duration: 20 },
  ]);
});

test('Kev keeps a bounded, redacted copy of its shortlist with the selected position', () => {
  const ledger = createLedger();
  const command = ledger.beginCommand({ text: 'Show prices', source: 'typed' });
  const labels = ['Bearer private-token', 'Button · Prices', 'sk-or-v1-secret', 'a'.repeat(500),
    { secret: true }, ...Array(5).fill('Other'), 'not shortlisted'];
  command.recordLocal({ labels, index: 1, duration: 12, confidence: 0.94, details: 'private' });
  labels[1] = 'edited';
  command.end('Found');
  command.recordLocal({ labels: ['late'], index: 0 });
  const { local } = ledger.snapshot().entries[0];
  assert.equal(local.count, 10);
  assert.equal(local.index, 1);
  assert.equal(local.matched, true);
  assert.equal(local.labels[local.index], 'Button · Prices');
  assert.equal(local.labels[3].length, 120);
  assert.doesNotMatch(JSON.stringify(local), /private|secret|not shortlisted/);
  assert.ok(Object.isFrozen(local.labels));

  const next = ledger.beginCommand({ text: 'Other', source: 'typed' });
  next.recordLocal({ labels: ['Only option'], index: 5, confidence: 0.4 });
  const unmatched = ledger.snapshot().entries[0].local;
  assert.equal(unmatched.index, -1);
  assert.equal(unmatched.matched, false);
});

test('headline lookups store only valid totals and cannot change completed commands', () => {
  const ledger = createLedger();
  const command = ledger.beginCommand({ text: 'Find articles', source: 'typed' });
  for (const [count, matches] of [[-1, 0], [1, 2], [1, -1], [1, 0.5], ['10', 2], [1, ['secret']]]) {
    command.recordArticles({ count, matches });
    assert.equal(ledger.snapshot().entries[0].articles, undefined);
  }
  command.recordArticles({ count: 38, matches: 2, headlines: ['private'] });
  command.end('Found');
  command.recordArticles({ count: 1, matches: 0 });
  const { entries, ...totals } = ledger.snapshot();
  assert.deepEqual(totals, empty);
  assert.deepEqual(entries[0].articles, { count: 38, matches: 2 });
  assert.doesNotMatch(JSON.stringify(entries), /secret|private/);
  const next = ledger.beginCommand({ text: 'Find news', source: 'typed' });
  next.recordArticles({ count: 0, matches: 0 });
  assert.deepEqual(ledger.snapshot().entries[0].articles, { count: 0, matches: 0 });
  ledger.clear();
  next.recordArticles({ count: 1, matches: 0 });
  assert.deepEqual(ledger.snapshot(), { ...empty, entries: [] });
});
