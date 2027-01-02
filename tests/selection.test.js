import test from 'node:test';
import assert from 'node:assert/strict';
import { decideTarget } from '../engine/kev.js';
import { controlNames, destinationRequest, matchControls, requestedLink, pickTarget } from '../engine/selection.js';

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

test('personal filters retain the complete label without turning a topic into a control', () => {
  const filter = { name: 'My posts', kind: 'button', caption: true };
  const accessible = { ...filter, name: 'Posts by you', aliases: ['My posts'] };
  const decoys = [{ ...link, name: 'Posts' }, { kind: 'button', name: 'Post' },
    { kind: 'article', section: 'My posts', name: 'Understanding my posts' }];
  for (const phrase of ['my posts', 'Where can I see my posts?', 'My posts.', 'Show me the My posts filter',
    'Filter by my posts', 'Open my posts']) {
    assert.ok(controlNames(phrase).includes('my posts'), phrase);
    assert.ok(!controlNames(phrase).includes('posts'));
    assert.ok(destinationRequest(phrase));
    for (const row of [filter, accessible]) {
      assert.deepEqual(matchControls(phrase, [...decoys, row]).matches, [row]);
      assert.equal(requestedLink(phrase, [...decoys, row]), null);
    }
    assert.deepEqual(matchControls(phrase, decoys).matches, []);
  }
  for (const phrase of ['Find my posts about rockets', 'Show me posts about alerts',
    'What about my posts?', 'Read my posts', 'Delete my posts', 'Find an article about my posts']) {
    assert.deepEqual(controlNames(phrase), [], phrase);
    assert.equal(destinationRequest(phrase), false);
    assert.deepEqual(matchControls(phrase, [...decoys, filter]).matches, []);
  }
});

test('a bare news category may still describe a topic, explicit control requests select its tab', () => {
  const category = { ...link, name: 'Cars' };
  const cards = [category, { name: 'A new electric car', kind: 'article', section: 'cars' }];
  assert.deepEqual(matchControls('Cars.', cards).matches, []);
  assert.deepEqual(matchControls('Where is the Cars tab?', cards).matches, [category]);
});

test('one visible, verified section link wins over a story on the same topic', () => {
  const section = { ...link, name: 'Politics', toolbar: true, offscreen: false };
  const story = { name: 'A new proposal', kind: 'article', section: 'politics' };
  const other = { ...section, offscreen: true };
  for (const command of ['Politics', 'Politics.', 'Politics…', 'Highlight the Politics link']) {
    assert.deepEqual(matchControls(command, [story, other, section]).matches, [section], command);
    assert.equal(requestedLink(command, [story, other, section]), null);
  }
  for (const command of ['Find an article about politics', 'Politics news', 'Read about politics']) {
    assert.deepEqual(matchControls(command, [section, story]).matches, [], command);
  }
  for (const candidate of [other, { ...section, current: true }, { ...section, canOpen: false }]) {
    assert.deepEqual(matchControls('Politics', [story, candidate]).matches, []);
  }
  assert.deepEqual(matchControls('Politics', [story, section, { ...section, id: 'another' }]).matches, []);
});

test('location questions prefer a navigation landmark to a floating chat panel or story', () => {
  const messaging = { ...link, name: 'Messaging', canOpen: false };
  const notifications = { ...link, name: 'Notifications' };
  const panel = { kind: 'button', name: 'Messaging' };
  const entries = [
    { kind: 'article', name: 'Why messages and notifications keep you awake' },
    { kind: 'button', name: 'Message' }, { kind: 'field', name: 'Inbox' }, panel, messaging, notifications,
  ];
  for (const [phrase, expected] of [
    ['Where can I see my notifications?', notifications],
    ['Where can I see my messages?', messaging],
    ['Where is my message?', messaging],
    ['How can I check my inbox?', messaging],
    ['Please show me my alerts.', notifications],
    ['Messages.', messaging],
    ['Open alerts!', notifications],
  ]) {
    assert.ok(controlNames(phrase).includes(expected.name.toLowerCase()), phrase);
    assert.equal(requestedLink(phrase, entries), null);
    assert.deepEqual(matchControls(phrase, entries), { count: 5, matches: [expected] }, phrase);
  }
  assert.deepEqual(matchControls('Where is the Messaging button?', entries).matches, [panel]);
  assert.deepEqual(matchControls('Where is the Message button?', entries).matches, [entries[1]]);
  assert.deepEqual(matchControls('Where is the Inbox field?', entries).matches, [entries[2]]);
});

test('aliases work in either direction, never grant direct navigation, and lose to exact names', () => {
  const inbox = { ...link, name: 'Inbox' };
  const messages = { kind: 'button', name: 'Messages' };
  const alerts = { ...link, name: 'Alerts' };
  assert.deepEqual(matchControls('Where can I see my messages?', [inbox, messages]).matches, [messages]);
  assert.deepEqual(matchControls('Where is Messaging?', [inbox]).matches, [inbox]);
  assert.deepEqual(matchControls('Open messages.', [inbox]).matches, [inbox]);
  assert.equal(requestedLink('Open messages.', [inbox]), null);
  assert.deepEqual(matchControls('Where are my notifications?', [alerts]).matches, [alerts]);
  assert.deepEqual(matchControls('Where are my messages?', [{ kind: 'button', name: 'Message' }]).matches, []);
});

test('do not use toolbar aliases for articles, questions about messages, or actions', () => {
  const entries = [{ ...link, name: 'Messaging' }, { ...link, name: 'Notifications' },
    { kind: 'button', name: 'Send message' }, { kind: 'button', name: 'Clear all notifications' }];
  for (const phrase of ['Find an article about messages', 'Show me posts about alerts', 'Read my messages',
    'How do I delete messages?', 'Where can I download my messages?', 'How do I manage alerts?',
    'Send a message', 'Mute alerts', 'Search for messages', 'What are notifications?']) {
    assert.deepEqual(matchControls(phrase, entries).matches, [], phrase);
    assert.deepEqual(controlNames(phrase), [], phrase);
  }
  assert.deepEqual(matchControls('Messages', [...entries, { kind: 'article', section: 'Messages' }]).matches, []);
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

test('Kev ignores final transcription dots while preserving internal punctuation and labels', async () => {
  const model = { async decide(text, menu) {
    assert.equal(text, 'Find version 2.1');
    assert.deepEqual(menu.destination.options, ['Release 2.1…', 'none']);
    return { destination: { choice: 'Release 2.1…', confidence: 0.9 } };
  } };
  for (const ending of ['', '.', '...', ' …']) {
    const result = await decideTarget(model, 'Find version 2.1' + ending, ['Button · Release 2.1…']);
    assert.equal(result.index, 0);
  }
});

test('verified toolbar destinations outrank an exact dock label and cannot open through aliases', () => {
  const toolbar = { ...link, name: 'Messaging', toolbar: true, aliases: ['Direct messages'] };
  const dock = { kind: 'button', name: 'Messages' };
  const list = [dock, toolbar];
  for (const phrase of ['Messages.', 'Where can I see my messages?', 'Open Messages']) {
    assert.equal(destinationRequest(phrase), true);
    assert.deepEqual(matchControls(phrase, list).matches, [toolbar]);
    assert.equal(requestedLink(phrase, list), null);
  }
  assert.deepEqual(matchControls('Messages button', list).matches, [dock]);
  assert.deepEqual(matchControls('Where are my direct messages?', list).matches, [toolbar]);
  assert.deepEqual(matchControls('Messages.', [dock, { ...toolbar, offscreen: true }]).matches, [dock]);
  assert.equal(destinationRequest('Find a story about messages'), false);
  assert.equal(destinationRequest('Clear all notifications'), false);
});
