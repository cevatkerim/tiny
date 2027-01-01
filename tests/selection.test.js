import test from 'node:test';
import assert from 'node:assert/strict';
import { decideTarget } from '../engine/kev.js';
import { requestedLink, pickTarget } from '../engine/selection.js';

const link = { id: 'products', name: 'Products', label: 'Navigation · Products', kind: 'nav', canOpen: true };

test('only explicit, unique and eligible navigation names directly open', () => {
  for (const command of ['Go to products', 'Please open Products.', 'Navigate to Products', 'Take me to products']) {
    assert.equal(requestedLink(command, [link]), link);
  }
  for (const command of ['Can I open products?', 'Avoid products', 'Open products and help', 'Highlight products']) {
    assert.equal(requestedLink(command, [link]), null);
  }
  assert.equal(requestedLink('Open products', [link, link]), null);
  assert.equal(requestedLink('Open products', [{ ...link, canOpen: false }]), null);
  assert.equal(requestedLink('Open products', [{ ...link, kind: 'button' }]), null);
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
