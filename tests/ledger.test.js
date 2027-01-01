import test from 'node:test';
import assert from 'node:assert/strict';
import { createLedger } from '../widget/ledger.js';

const key = { path: '/api/v1/key' };
const jev = { path: '/api/v1/decisions', body: '{ "model": "typesafe/jev-1.16", "state": "{}" }' };
const chat = { path: '/api/v1/chat/completions', body: '{"model":"mistralai/mistral-5-nano"}' };
const empty = { calls: 0, pending: 0, total: 0, unpriced: 0, input: 0, output: 0 };

test('reports pending and completed calls synchronously, newest request first', t => {
  const events = [];
  const ledger = createLedger(s => events.push(s));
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
