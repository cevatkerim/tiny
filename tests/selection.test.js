import test from 'node:test';
import assert from 'node:assert/strict';
import { decideTarget } from '../engine/kev.js';
import { matchControls, requestedLink, pickTarget } from '../engine/selection.js';

const link = { id: 'products', name: 'Products', label: 'Navigation · Products', kind: 'nav', canOpen: true };

test('only explicit, unique and eligible navigation names directly open', () => {
  for (const command of ['Go to products', 'Please open Products.', 'Navigate to Products', 'Take me to products']) {
    assert.equal(requestedLink(command, [link]), link);
  }
  for (const command of ['Can I open products?', 'Avoid products', 'Open products and help', 'Highlight products']) {
    assert.equal(requestedLink(command, [link]), null);
  }
  assert.equal(requestedLink('Open products', [link, link]), null);
  assert.equal(requestedLink('Open products', [link, { ...link, canOpen: false }]), null);
  assert.equal(requestedLink('Open products', [{ ...link, current: true }]), null);
  assert.equal(requestedLink('Open products', [{ ...link, canOpen: false }]), null);
  assert.equal(requestedLink('Open products', [{ ...link, kind: 'button' }]), null);
});

test('page controls match a whole spoken name without turning a topic into navigation', () => {
  const nav = { ...link, name: 'Notifications' };
  const button = { name: 'Notifications', kind: 'button' };
  const entries = [{ kind: 'article', name: 'How to manage notifications' },
    { name: 'Notifications', kind: 'heading' }, { name: 'Notification settings', kind: 'button' }, button, nav];
  for (const phrase of ['Notifications.', 'Notifications…', 'NOTIFICATIONS!', 'Where are my notifications?',
    'Please show me the Notifications tab.', 'Highlight notifications', 'Notifications, please.']) {
    assert.deepEqual(matchControls(phrase, entries), { count: 3, matches: [nav] }, phrase);
    assert.equal(requestedLink(phrase, entries), null);
  }
  assert.deepEqual(matchControls('Find the Notifications button.', entries).matches, [button]);
  assert.deepEqual(matchControls('Notifications.', [nav, nav]).matches, [nav, nav]);
  for (const phrase of ['articles about notifications', 'how do I silence notifications?', 'disable notifications',
    'what about notifications', 'search for notifications', 'my notifications history']) {
    assert.deepEqual(matchControls(phrase, entries).matches, [], phrase);
  }
  assert.equal(requestedLink('Open Notifications.', entries), nav);
});

test('location questions match visible tabs without treating billing actions as destinations', () => {
  const invoices = { name: 'Invoices', kind: 'button' };
  const entries = [invoices, { name: 'Pay invoice', kind: 'button' }, { name: 'Payments', kind: 'nav' }];
  for (const phrase of ['Where can I find my invoices?', 'Please show me my invoices.',
    'How do I view the invoices tab?', 'Where is my invoice?', 'Can you tell me where I can find my invoices?']) {
    assert.deepEqual(matchControls(phrase, entries).matches, [invoices], phrase);
    assert.equal(requestedLink(phrase, entries), null);
  }
  for (const phrase of ['How do I dispute an invoice?', 'Find a guide to invoices', 'What is on my invoice?']) {
    assert.deepEqual(matchControls(phrase, entries).matches, [], phrase);
  }
});

test('a bare news category may still describe a topic, explicit control requests select its tab', () => {
  const category = { ...link, name: 'Cars' };
  const cards = [category, { name: 'A new electric car', kind: 'article', section: 'cars' }];
  assert.deepEqual(matchControls('Cars.', cards).matches, []);
  assert.deepEqual(matchControls('Where is the Cars tab?', cards).matches, [category]);
});

test('both adapters use a bounded, label-only menu and reject foreign decisions', async () => {
  const links = Array.from({ length: 60 }, (_, i) => ({ ...link, id: String(i), label: 'Navigation · Link' + i, href: 'private' }));
  const result = await pickTarget('unknown', [link, link, ...links], {
    resolve(text, { choices }) {
      assert.equal(choices.length, 32);
      assert.doesNotMatch(JSON.stringify(choices), /private|Products/);
      return '59';
    },
  });
  assert.equal(result.item, null);
});

test('Kev maps unique label choices only, retaining the role for ambiguous names', async () => {
  const fake = (choice, confidence) => ({ decide: async (text, menu) => {
    assert.equal(text, 'Compare costs');
    assert.deepEqual(menu.destination.options, ['Button · Prices', 'Link · Prices', 'none']);
    return { destination: { choice, confidence } };
  } });
  const labels = ['Button · Prices', 'Link · Prices'];
  for (const [choice, confidence, index] of [['Link · Prices', 0.8, 1], ['none', 0.9, -1],
    ['Button · Prices', 0.4, -1], ['anything else', 1, -1]]) {
    assert.deepEqual(await decideTarget(fake(choice, confidence), 'Compare costs', labels), { index, confidence });
  }
});
