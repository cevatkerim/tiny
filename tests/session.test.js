import assert from 'node:assert/strict';
import test from 'node:test';
import { createSession, matchDestination } from '../widget/session.js';

const invoice = { id: 'download-invoice', terms: ['invoice', 'download receipt'] };
const card = { id: 'edit-card', terms: ['card'] };
const destinations = [invoice, card];
const empty = { open: false, messages: [], current: '', highlight: '', arrived: false };

function storage(t, denied = false) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const items = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    get() {
      if (denied) throw new Error('Storage disabled');
      return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value),
        removeItem: key => items.delete(key) };
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else delete globalThis.sessionStorage;
  });
  return items;
}

test('a session survives navigation within its scope and clearing it leaves other scopes alone', t => {
  storage(t);
  const a = createSession('a', destinations);
  const b = createSession('b', destinations);
  const state = { ...empty, open: true, current: invoice.id, highlight: card.id, arrived: true };
  assert.equal(a.save(state), true);
  assert.deepEqual(createSession('a', destinations).read(), state);
  assert.deepEqual(b.read(), empty);
  b.save({ ...empty, current: card.id });
  assert.deepEqual(a.clear(), empty);
  assert.deepEqual(a.read(), empty);
  assert.equal(b.read().current, card.id);
});

test('storage keeps the last 16 messages and expires exactly 30 minutes after saving', t => {
  const items = storage(t);
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const session = createSession('a', destinations);
  const messages = Array.from({ length: 20 }, (_, i) => ({ role: 'user', text: String(i) }));
  session.save({ ...empty, messages });
  assert.deepEqual(JSON.parse([...items.values()][0]).messages, messages.slice(4));
  now += 30 * 60 * 1000 - 1;
  assert.deepEqual(session.read().messages, messages.slice(4));
  now++;
  assert.deepEqual(session.read(), empty);
  assert.equal(items.size, 0);
});

test('corrupt data is ignored and restored messages and destinations are validated', t => {
  const items = storage(t);
  const session = createSession('a', destinations);
  session.save({ ...empty });
  const [key] = items.keys();
  items.set(key, '{');
  assert.deepEqual(session.read(), empty);
  items.set(key, JSON.stringify({
    expires: Date.now() + 60000, current: 'unknown', highlight: 'unknown', open: 'true',
    messages: [null, { role: 'guide', text: 'Ready', extra: 'discard' },
      { role: 'admin', text: 'discard' }, { role: 'user', text: 'x'.repeat(501) }],
  }));
  assert.deepEqual(session.read(), { ...empty, messages: [{ role: 'guide', text: 'Ready' }] });
});

test('denied storage leaves the guide usable without persistence', t => {
  storage(t, true);
  const session = createSession('a', destinations);
  assert.deepEqual(session.read(), empty);
  assert.equal(session.save({ ...empty, open: true }), false);
  assert.deepEqual(session.clear(), empty);
});

test('matches whole phrases and contextual follow-ups, abstaining on conflicts or missing context', () => {
  assert.equal(matchDestination('DOWNLOAD-receipt, please!', destinations), invoice);
  assert.equal(matchDestination('Yes, please!', destinations, card.id), card);
  assert.equal(matchDestination('Show me again', destinations), null);
  assert.equal(matchDestination('Postcard', destinations), null);
  assert.equal(matchDestination('Invoice and card', destinations, invoice.id), null);
});
