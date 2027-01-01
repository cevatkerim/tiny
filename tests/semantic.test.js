import test from 'node:test';
import assert from 'node:assert/strict';
import { contentQuery, maxStories, packVector, readablePath, searchStories, similarity, storedStories } from '../engine/semantic.js';
import { pickTarget } from '../engine/selection.js';
import { createLedger, summarizeCommand } from '../engine/ledger.js';

// Unit vectors in one plane give us known cosine scores against the first axis.
const vector = x => [x, Math.sqrt(1 - x * x), ...Array(382).fill(0)];
const query = vector(1);
const story = (id, ...scores) => ({ item: { id }, codes: scores.map(x => packVector(vector(x))) });
const origin = 'https://news.test';
const record = {
  path: '/orbit', title: 'Two spacewalks', hash: 'ab'.repeat(32), body: true, codes: [packVector(query)],
};

test('packed vectors retain signed cosine scores and reject malformed embeddings', () => {
  for (const x of [-1, -0.5, 0, 0.35, 1]) {
    const code = packVector(vector(x));
    assert.equal(atob(code).length, 384);
    assert.ok(Math.abs(similarity(query, code) - x) < 0.005);
  }
  for (const invalid of [query.slice(1), Array(384).fill(0), vector(NaN), vector(Infinity)]) {
    assert.throws(() => packVector(invalid), /Invalid embedding/);
  }
  assert.equal(similarity(query, btoa('short')), -1);
  assert.equal(similarity(query.slice(1), record.codes[0]), -1);
});

test('readable paths exclude personal pages, tracking links and other origins', () => {
  for (const path of ['/orbit', '/space/2026/05/astronauts-repair-the-station/']) {
    assert.equal(readablePath(path, origin), true, path);
  }
  for (const path of ['/inbox', '/messages/latest', '/orders/history', '/patients/notes', '/users/ada',
    '/settings', '/private/2026/05/notes-from-the-station', '/billing', '/account/profile',
    '/orbit?email=ada@example.org', '/orbit#comments', '//outside.test/orbit', origin + '/orbit',
    '/outside/../orbit', '/users%2fprofile', 'https://outside.test/orbit']) {
    assert.equal(readablePath(path, origin), false, path);
  }
});

test('stored stories discard invalid rows and copy only allowed fields and codes', () => {
  const valid = { ...record, body: 'private text', codes: [...record.codes], prose: 'secret' };
  const broken = [
    { path: '/inbox' }, { title: '' }, { title: 'x'.repeat(201) }, { title: 'ada@example.org' },
    { title: '<script>' }, { title: 'sk-or-v1-unwanted' }, { hash: 'ab' }, { codes: [] },
    { codes: ['x'.repeat(511)] }, { codes: ['!'.repeat(512)] }, { codes: Array(9).fill(valid.codes[0]) },
  ].map(change => ({ ...record, ...change }));
  const saved = storedStories([null, valid, ...broken], origin);
  valid.codes[0] = 'edited';
  assert.deepEqual([...saved.values()], [{ ...record, body: false }]);
  assert.equal(storedStories('corrupt', origin).size, 0);
});

test('stored stories keep the most recent records up to the per-site limit', () => {
  const rows = Array.from({ length: maxStories + 1 }, (_, i) => ({
    ...record, path: `/science/${2000 + Math.floor(i / 12)}/${String(i % 12 + 1).padStart(2, '0')}/satellite-in-orbit`,
  }));
  const saved = storedStories(rows, origin);
  assert.equal(saved.size, maxStories);
  assert.equal(saved.has(rows[0].path), false);
  assert.deepEqual(saved.get(rows.at(-1).path), rows.at(-1));
});

test('article ranking uses the strongest passage and flags weak or closely tied suggestions', () => {
  const best = story('repair', 0, 0.87, -0.1);
  const close = story('walk', 0.85);
  const distant = story('forest', 0.5);
  const ranked = searchStories(query, [close, distant, best]);
  assert.deepEqual(ranked.matches, [{ id: 'repair', possible: true }, close.item]);
  assert.ok(Math.abs(ranked.similarity - 0.87) < 0.005);
  assert.equal(best.item.possible, undefined);
  assert.deepEqual(searchStories(query, [story('weak', 0.34)]).matches, [{ id: 'weak', possible: true }]);
  assert.deepEqual(searchStories(query, [story('unrelated', 0.12)]).matches, []);
});

test('literal matches can win close rankings and remain available outside the semantic cutoff', () => {
  const exact = story('literal', 0.81);
  const near = story('paraphrase', 0.84);
  const other = { id: 'lexical-only' };
  const ranked = searchStories(query, [near, exact], [exact.item, other]);
  assert.deepEqual(ranked.matches, [exact.item, near.item, other]);
  assert.deepEqual(searchStories(query, [], [other]).matches, [other]);
});

test('a topic request cannot select Search when there are no headlines', async () => {
  const search = { id: 'search', name: 'Search', label: 'Button · Search', kind: 'button' };
  let called = false;
  const { item } = await pickTarget('Show me something about spacewalks', [search], {
    resolve() { called = true; return search.id; },
  });
  assert.equal(item, null);
  assert.equal(called, false);
  assert.equal(contentQuery('Show me something about space walks?', {}, false), 'spacewalk');
  assert.equal(contentQuery('Click Search', { local: search }, false), '');
  assert.equal(contentQuery('How do I recover a deleted file?', { local: search }, false), 'How do I recover a deleted file');
  const topic = 'review deadlines in different time zones';
  assert.equal(contentQuery(topic, { local: {name: 'Review rounds'} }, false), topic);
});

test('local search timing separates index waits from embedding work without charging twice', () => {
  const ledger = createLedger(undefined, () => 0);
  const command = ledger.beginCommand({ text: 'Spacewalks', source: 'typed' });
  command.recordSearch({ duration: 140, waitMs: 120, count: 8, matches: 2, similarity: 0.71, texts: ['private'] });
  command.end('Found', 'result', 151);
  command.recordSearch({ duration: 999, waitMs: 0 });
  const [row] = ledger.snapshot().entries;
  assert.deepEqual(row.search, { duration: 140, waitMs: 120, count: 8, matches: 2, similarity: 0.71, failed: false });
  const { stages, calls, cost } = summarizeCommand(row);
  assert.equal(calls, 0);
  assert.equal(cost, 0);
  assert.deepEqual(stages, [
    { kind: 'index', duration: 120 }, { kind: 'embed', duration: 20 }, { kind: 'page', duration: 11 },
  ]);

  const warm = ledger.beginCommand({ text: 'Orbit', source: 'typed' });
  warm.recordSearch({ duration: 19, waitMs: 0.5 });
  warm.end('Found', 'result', 20);
  assert.deepEqual(summarizeCommand(ledger.snapshot().entries[0]).stages, [
    { kind: 'embed', duration: 19 }, { kind: 'page', duration: 1 },
  ]);
});
