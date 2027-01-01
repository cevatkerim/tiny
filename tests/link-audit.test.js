import test from 'node:test';
import assert from 'node:assert/strict';
import { actionEvidence, actionExamples, actionThreshold, looksLikeAction } from '../engine/prefetch.js';
import { LinkedQueue, batchSize } from '../extension/linked-queue.js';
import { SiteIndex } from '../extension/search.js';

const vector = x => [x, Math.sqrt(1 - x * x), ...Array(382).fill(0)];
const examples = actionExamples.map(() => vector(0));

test('MiniLM reports the closest action, including when a weaker example already crossed the threshold', () => {
  const values = [...examples];
  values[0] = vector(0.61);
  values[5] = vector(0.84);
  const { score, example } = actionEvidence(vector(1), values);
  assert.equal(example, actionExamples[5]);
  assert.ok(Math.abs(score - 0.84) < 1e-6);
  assert.equal(looksLikeAction(vector(1), values), true);
  values[5] = vector(actionThreshold);
  values[0] = vector(0);
  assert.equal(looksLikeAction(vector(1), values), true);
  values[8] = [NaN];
  assert.equal(actionEvidence(vector(1), values), null);
  assert.equal(looksLikeAction(vector(1), values), true);
});

test('the current page audit explains reads, cache hits, action vetoes, failures and pending batches', async t => {
  const transitions = [], reads = [];
  const index = new SiteIndex('https://news.test', () => {
    const row = index.audit.find(r => r.path === '/guide');
    if (row) transitions.push([row.status, row.stage]);
  });
  const page = { href: index.origin + '/', tabId: 1, documentId: 'one', token: 'initial' };
  const grant = { epoch: 'session', linkId: 'enabled' };
  Object.assign(index, grant, { actions: examples });
  const queue = index.queue = new LinkedQueue(index, page);
  globalThis.document = { hidden: false };
  globalThis.chrome = {
    storage: { session: { get: async key => ({ [key]: grant }) } },
    runtime: { sendMessage: async ({ request }) => {
      reads.push(request.path);
      if (request.path === '/guide') return { ok: true, result: { texts: ['private text'] } };
      if (request.path === '/pause') return { ok: true, result: { limited: true, reason: 'HTTP 429' } };
      return { ok: true, result: { skipped: true, reason: 'The site marked this page private or no-store.' } };
    } },
  };
  t.after(() => {
    queue.stop();
    delete globalThis.document;
    delete globalThis.chrome;
  });
  index.embed = async ([title]) => {
    if (title === 'Offline') throw new Error('sk-or-secret');
    return [title === 'I am in' ? vector(0) : vector(1)];
  };
  index.addLinked = async (_, { path }) => index.records.set(path, { body: true, linked: true });
  index.records.set('/cached', { body: true });
  const links = ['cached', 'guide', 'respond', 'blocked', 'offline', 'pause',
    ...Array.from({ length: batchSize }, (_, i) => 'docs/' + String.fromCharCode(97 + i))]
    .map(name => ({ path: '/' + name, title: name[0].toUpperCase() + name.slice(1), id: name }));
  links[2].title = 'I am in';
  links.at(-1).title = 'Bearer private-credential';
  const excluded = { title: 'Delete', status: 'skipped', stage: 'rules', action: true, path: '', reason: 'Action' };
  queue.update(page, links, true, [excluded]);
  assert.equal(index.audit[0].status, 'cached');
  assert.equal(index.audit[1].status, 'queued');
  assert.equal(index.audit.at(-2).status, 'deferred');
  assert.deepEqual(index.audit.at(-1), excluded);
  for (let i = 0; i < 5; i++) await queue.next();
  assert.deepEqual(reads, ['/guide', '/blocked', '/pause']);
  assert.deepEqual(transitions.slice(0, 3), [['checking','model'], ['checking','fetch'], ['read','fetch']]);
  const [, read, veto, blocked, failed, paused, remaining] = index.audit;
  assert.equal(read.score, 0);
  assert.equal(read.example, actionExamples[0]);
  assert.equal(veto.stage, 'model');
  assert.equal(veto.action, true);
  assert.equal(veto.score, 1);
  assert.equal(blocked.stage, 'fetch');
  assert.match(blocked.reason, /private or no-store/);
  assert.equal(blocked.example, actionExamples[0]);
  assert.equal(failed.status, 'skipped');
  assert.match(failed.reason, /failed/);
  assert.match(paused.reason, /429/);
  assert.equal(remaining.status, 'deferred');
  assert.doesNotMatch(JSON.stringify(index.audit), /private text|private-credential|sk-or-secret/);
  read.reason = 'edited';
  assert.notEqual(index.audit[1].reason, 'edited');
  index.reset();
  assert.deepEqual(index.audit, []);
});
