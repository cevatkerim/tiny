import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voiceConsent, voicePolicy } from '../extension/tool-policy.js';

test('only recognizable, explicitly read-only lookups get automatic voice execution', () => {
  for (const name of ['find_screenings', 'film_details', 'lookup-stock', 'searchProducts', 'list.destinations', 'check_availability']) {
    assert.deepEqual(voicePolicy({ name, readOnly: true }, {}), { run: true });
    for (const readOnly of [undefined, false, 'true', 1]) {
      assert.equal(voicePolicy({ name, readOnly }, {}), undefined);
    }
  }
  for (const name of ['reserve_rooms', 'prepare_checkout', 'checkout_details', 'send_payment', 'delete_search',
    'getAndDelete', 'search_and_book', 'run_workflow', 'reset_demo', 'add_to_cart']) {
    assert.equal(voicePolicy({ name, readOnly: true }, {}), undefined);
  }
  assert.equal(voicePolicy({ name: 'search', readOnly: true }, { submit: true }), undefined);
});

test('a cart change needs a separate question, even with a contradictory read-only hint', () => {
  for (const [name, readOnly] of [['add_to_cart', true], ['addToBasket', false], ['add_to_wishlist', undefined]]) {
    const policy = voicePolicy({ name, readOnly }, { product_id: 'Do not speak this', quantity: 2 });
    assert.equal(policy.run, undefined);
    assert.match(policy.question, /2 items.*confirm or cancel/);
    assert.doesNotMatch(policy.question, /Do not speak/);
  }
  const tool = { name: 'add_to_cart' };
  for (const args of [{}, { quantity: 2 }, { item: 'organizer', count: 0 }, { item: 'bottle', quantity: 1, checkout: true }]) {
    assert.equal(voicePolicy(tool, args), undefined);
  }
});

test('unknown actions stay manual even if the site claims a preview or a read-only tool', () => {
  for (const name of ['prepare_visit', 'prepareShipment', 'stage_draft']) {
    for (const readOnly of [false, true, undefined]) {
      assert.equal(voicePolicy({ name, readOnly, description: 'Just a preview' }, { quantity: 1 }), undefined);
    }
  }
});

test('only a whole, explicit confirmation counts as consent', () => {
  for (const text of ['Confirm.', 'I confirm!', 'Yes, confirm.', '  CONFIRM  ']) {
    assert.equal(voiceConsent(text), 'confirm');
  }
  for (const text of ['no.', 'cancel', 'Stop!', 'No, cancel.']) assert.equal(voiceConsent(text), 'cancel');
  for (const text of ['', 'confirm?', 'yes', 'okay', 'confirmed', "don't confirm", 'not confirm',
    'confirm or cancel', 'confirm and pay', 'Say confirm', 'confirm. No!', 'Add one to cart and confirm.']) {
    assert.equal(voiceConsent(text), undefined);
  }
});
