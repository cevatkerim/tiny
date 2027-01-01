import test from 'node:test';
import assert from 'node:assert/strict';
import { LinkedQueue, batchSize } from '../extension/linked-queue.js';
import { SiteIndex } from '../extension/search.js';
import { actionExamples, looksLikeAction } from '../engine/prefetch.js';

function vector(i) {
  const v = new Float32Array(384);
  v[i] = 1;
  return v;
}

test('switching tabs during opt-out still revokes that grant and preserves newer grants', async t => {
  const index = new SiteIndex('https://news.test', () => {});
  const previous = { epoch: 'session', linkId: 'original', stories: [] };
  const storage = { [index.key]: previous };
  const locks = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_, fn) => fn() } });
  globalThis.chrome = { storage: { session: {
    get: async () => storage,
    set: async items => Object.assign(storage, items),
  } } };
  t.after(() => {
    if (locks) Object.defineProperty(navigator, 'locks', locks);
    else delete navigator.locks;
    delete globalThis.chrome;
  });
  for (const newer of [false, true]) {
    storage[index.key] = { ...previous };
    await index.load();
    const revoked = index.setLinked(false);
    index.reset();
    if (newer) storage[index.key].linkId = 'new';
    await revoked;
    assert.equal(storage[index.key].linkId, newer ? 'new' : null);
  }
});

test('the safety model vetoes similar labels and invalid or incomplete embeddings', () => {
  const examples = actionExamples.map(() => vector(0));
  assert.equal(looksLikeAction(vector(1), examples), false);
  assert.equal(looksLikeAction(vector(0), examples), true);
  assert.equal(looksLikeAction(vector(1), examples.slice(1)), true);
  assert.equal(looksLikeAction(new Float32Array(384), examples), true);
  examples[0][0] = NaN;
  assert.equal(looksLikeAction(vector(1), examples), true);
});

test('prefetch requires opt-in before inference and after it, and fails closed on model errors', async t => {
  const index = new SiteIndex('https://news.test', () => {});
  const page = { href: index.origin + '/', tabId: 1, documentId: 'one', token: 'initial' };
  const link = { path: '/guide', id: 'help', title: 'Guide' };
  const consent = { epoch: 'session', linkId: null };
  let embeddings = 0, requests = 0;
  globalThis.document = { hidden: false };
  globalThis.chrome = {
    storage: { session: { get: async key => ({ [key]: consent }) } },
    runtime: { sendMessage: async () => { requests++; return { ok: true }; } },
  };
  index.epoch = consent.epoch;
  const queue = index.queue = new LinkedQueue(index, page);
  t.after(() => {
    queue.stop();
    delete globalThis.document;
    delete globalThis.chrome;
  });
  queue.links = [link];
  queue.allowed = true;
  index.embed = async texts => {
    embeddings++;
    return texts.map(text => vector(Number(text === link.title)));
  };
  await queue.next();
  assert.equal(await index.mayRead(queue, link), false);
  queue.linkId = index.linkId = 'on';
  assert.equal(await index.mayRead(queue, link), false);
  consent.linkId = 'on';
  assert.equal(await index.mayRead(queue, { ...link, path: '/order' }), false);
  assert.equal(embeddings, 0);
  assert.equal(await index.mayRead(queue, link), true);
  assert.equal(await index.mayRead(queue, { ...link, title: 'Add to basket' }), false);
  index.embed = async () => { consent.linkId = null; return [vector(1)]; };
  assert.equal(await index.mayRead(queue, link), false);
  consent.linkId = 'on';
  index.embed = async () => { throw new Error('Model unavailable'); };
  await queue.next();
  assert.equal(queue.status.skipped, 1);
  assert.equal(requests, 0);
});

test('a document scan has a finite request budget, skips cached paths and only expands on request', async t => {
  const calls = [];
  globalThis.document = { hidden: false };
  globalThis.chrome = { runtime: { sendMessage: async ({ request }) => {
    calls.push(request.path);
    return { ok: true, result: request.path === '/missing' ? { skipped: true } : { texts: ['Content'] } };
  } } };
  const page = { href: 'https://news.test/', tabId: 1, documentId: 'one', token: 'initial' };
  const records = new Map([['/stored', { body: true }]]);
  const index = {
    records, linkId: 'enabled', notify() {}, async mayRead() { return true; },
    async addLinked(queue, {path}) { records.set(path, { body: true, linked: true }); },
  };
  const queue = new LinkedQueue(index, page);
  t.after(() => {
    queue.stop();
    delete globalThis.document;
    delete globalThis.chrome;
  });
  const links = ['/stored','/missing', ...Array.from({ length: batchSize + 2 }, (_, i) => '/page-' + i)]
    .map(path => ({ path, id: path }));
  queue.update(page, links, true);
  for (let i = 0; i < batchSize; i++) await queue.next();
  queue.update({ ...page, token: 'rescan' }, links, true);
  await queue.next();
  assert.equal(calls.length, batchSize);
  assert.equal(queue.status.available, batchSize);
  assert.equal(queue.status.more, 3);
  assert.equal(queue.status.skipped, 1);
  assert.equal(queue.status.pending, 0);
  assert.equal(calls.includes('/stored'), false);
  queue.more();
  await queue.next();
  assert.equal(queue.status.pending, 2);
  assert.equal(new Set(calls).size, batchSize + 1);
  queue.stop();
  await queue.next();
  assert.equal(calls.length, batchSize + 1);
});
