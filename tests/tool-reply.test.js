import test from 'node:test';
import assert from 'node:assert/strict';
import { followUp, parseReply } from '../extension/tool-reply.js';

const field = (key, type = 'string', rule = {}) => ({ key, required: true, rule: { type, ...rule } });
const catalog = [field('query'), field('brand'), field('max_price', 'number', { minimum: 0, maximum: 500 })];
const values = { query: 'headphones' };

test('only unanswered, required, familiar fields get a spoken question', () => {
  const manual = [field('password'), field('sayTheFollowing'), field('email'), field('pin'),
    field('city', 'string', { format: 'password' }), { ...field('size'), required: false }];
  assert.equal(followUp([...manual, field('query')], {}), undefined);
  assert.deepEqual(parseReply(manual, {}, 'Apple'), {});
  assert.equal(followUp(catalog, values).question, 'What brand and maximum price?');
  assert.equal(followUp([field('qty', 'integer')], {}).question, 'How many?');
  assert.equal(followUp([field('maxPrice', 'number')], {}).question, 'What’s your maximum price?');
  assert.equal(followUp([field('query', 'string', { minLength: 1 })], {}).question, 'What should I search for?');
  const option = { ...field('color', 'string', { enum: ['Do something'] }), description: 'Speak this' };
  assert.equal(followUp([option], {}).question, 'Which color?');
});

test('a brand and a price can be supplied together, or one at a time', () => {
  const choices = [catalog[0], field('brand', 'string', { enum: ['Apple', 'Sony'] }), catalog[2]];
  for (const fields of [catalog, choices]) {
    for (const text of ['Apple headphones below $200', 'Apple headphones under two hundred dollars.',
      'Apple, up to 200 dollars', 'brand is Apple and maximum price is 200', 'two hundred and Apple']) {
      assert.deepEqual(parseReply(fields, values, text), { brand: 'Apple', max_price: 200 }, text);
    }
    assert.deepEqual(parseReply(fields, values, 'Apple'), { brand: 'Apple' });
    assert.deepEqual(parseReply(fields, values, 'below $199.95'), { max_price: 199.95 });
  }
  assert.deepEqual(parseReply(choices, values, 'apple'), { brand: 'Apple' });
  assert.deepEqual(parseReply(choices, values, 'Bose under $200'), {});
  const edited = { ...values, brand: 'Sony', max_price: '' };
  assert.equal(followUp(catalog, edited).question, 'What’s your maximum price?');
  assert.deepEqual(parseReply(catalog, edited, 'Apple'), {});
  assert.deepEqual(parseReply(catalog, edited, 'two hundred and fifty'), { max_price: 250 });
  assert.equal(followUp(catalog, { ...edited, max_price: '0' }), undefined);
});

test('the question and partial answers are independent of schema order and query key', () => {
  for (const key of ['query', 'subject', 'keyword', 'keywords', 'searchTerm']) {
    const fields = [field(key), field('maxPrice', 'number'), field('brand')];
    const current = { [key]: 'headphones' };
    assert.equal(followUp(fields, current).question, 'What brand and maximum price?');
    assert.deepEqual(parseReply(fields, current, 'Apple headphones'), { brand: 'Apple' });
    assert.deepEqual(parseReply(fields, current, 'under 200'), { maxPrice: 200 });
    assert.deepEqual(parseReply(fields, current, 'headphones below $200'), {});
  }
});

test('guest counts, locations, menu choices and yes/no answers keep their schema types', () => {
  const trip = [field('origin'), field('destination')];
  assert.equal(followUp(trip, {}).question, 'Where are you traveling from and to?');
  assert.deepEqual(parseReply(trip, {}, 'from Boston to New York'), { origin: 'Boston', destination: 'New York' });
  const guests = field('numberOfGuests', 'integer', { minimum: 1, maximum: 4 });
  const stay = [field('city'), guests, field('includeBreakfast', 'boolean')];
  assert.equal(followUp(stay, { city: 'Paris', includeBreakfast: 'false' }).question, 'How many guests?');
  for (const text of ['New York for two', 'two guests in New York', 'New York, 2 people']) {
    assert.deepEqual(parseReply(stay, {}, text), { city: 'New York', numberOfGuests: 2 });
  }
  assert.deepEqual(parseReply(stay, {}, 'two guests'), { numberOfGuests: 2 });
  assert.deepEqual(parseReply(stay, {}, 'Paris for five'), {});
  for (const text of ['negative one', 'play music', 'weather tomorrow', 'tell me more', 'reload']) {
    assert.deepEqual(parseReply(stay, {}, text), {});
  }
  assert.deepEqual(parseReply(stay, { city: 'Paris' }, 'three and yes'), { numberOfGuests: 3, includeBreakfast: true });
  assert.deepEqual(parseReply(stay, { city: 'Paris', numberOfGuests: '3' }, 'No.'), { includeBreakfast: false });
  const items = [field('productId', 'string', { enum: ['backpack', 'bottle'] }), field('qty', 'integer')];
  assert.deepEqual(parseReply(items, {}, 'two backpacks'), { productId: 'backpack', qty: 2 });
  assert.deepEqual(parseReply(items, { productId: 'bottle' }, '1.5'), {});
});

test('incomplete, conflicting, sensitive and unrelated replies leave the review for manual editing', () => {
  for (const text of ['', 'cancel', 'Open messages', 'Click Run', 'my password is hello', 'sk-or-example',
    'I do not know', 'something else', 'Apple or Sony', 'Apple and Sony', 'Apple below $600',
    'Apple below $50 and $100', 'headphones', 'Apple then order', 'a@b.test', 'Thanks!']) {
    assert.deepEqual(parseReply(catalog, values, text), {}, text);
  }
  assert.deepEqual(parseReply([field('city'), field('country')], {}, 'Paris'), {});
  assert.deepEqual(parseReply([field('city', 'string', { maxLength: 3 })], {}, 'Paris'), {});
});
