import test from 'node:test';
import assert from 'node:assert/strict';
import { followUp, parseReply } from '../extension/tool-reply.js';

const field = (key, type = 'string', rule = {}) => ({ key, required: true, rule: { type, ...rule } });
const catalog = [field('query'), field('brand'), field('max_price', 'number', { minimum: 0, maximum: 500 })];
const values = { query: 'headphones' };

test('only unanswered required fields get a question and familiar fields retain their spoken labels', () => {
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

test('unfamiliar fields use schema cues for filters and a fixed spoken question', () => {
  const maker = field('maker', 'string', { description: 'Product brand', enum: ['Acme', 'North Wind'] });
  const limit = field('spending_cap', 'number', { description: 'Maximum price in USD', minimum: 0, maximum: 500 });
  const fields = [field('query'), limit, maker];
  const current = { query: 'jackets' };
  const prompt = followUp(fields, current);
  assert.match(prompt.display, /maker and spending cap/);
  assert.doesNotMatch(prompt.question, /maker|spending|brand|price|acme|wind/i);
  for (const text of ['Acme jackets below $90', '90 dollars and Acme', 'maker is Acme and spending cap is 90']) {
    assert.deepEqual(parseReply(fields, current, text), { maker: 'Acme', spending_cap: 90 }, text);
  }
  assert.deepEqual(parseReply(fields, current, 'north wind'), { maker: 'North Wind' });
  assert.deepEqual(parseReply(fields, current, 'Acme under $501'), {});
  assert.deepEqual(parseReply(fields, current, 'Boreal under $90'), {});
  const edited = { query: 'jackets', maker: 'North Wind' };
  assert.deepEqual(parseReply(fields, edited, 'Acme below $90'), {});
  assert.deepEqual(parseReply(fields, edited, 'below ninety dollars'), { spending_cap: 90 });
  assert.equal(followUp(fields, { ...edited, spending_cap: 0 }), undefined);
});

test('a repeated query must identify a unique enum option and a price needs schema support', () => {
  const place = field('venue', 'string', { enum: ['Riverside', 'Central'] });
  const amount = field('ceiling', 'number');
  const fields = [field('query'), place, amount];
  const current = { query: 'concerts' };
  assert.deepEqual(parseReply(fields, current, 'Riverside concerts below $40'), {});
  amount.description = 'Maximum ticket price in dollars';
  assert.deepEqual(parseReply(fields, current, 'Riverside concerts below $40'), { venue: 'Riverside', ceiling: 40 });
  place.rule.enum.push('Riverside Concerts');
  assert.deepEqual(parseReply(fields, current, 'Riverside concerts below $40'), {});
});

test('unfamiliar enums require exact and unambiguous options in either order', () => {
  const finish = field('surfaceTreatment', 'string', { enum: ['high_gloss', 'matte'] });
  const stock = field('paper_stock', 'string', { enum: ['Olive', 'Sand'] });
  const fields = [finish, stock];
  const prompt = followUp(fields, {});
  assert.match(prompt.display, /surface treatment and paper stock/);
  for (const text of ['Sand and high gloss', 'high gloss, sand', 'high_gloss Sand']) {
    assert.deepEqual(parseReply(fields, {}, text), { surfaceTreatment: 'high_gloss', paper_stock: 'Sand' });
  }
  assert.deepEqual(parseReply(fields, {}, 'gloss and sand'), {});
  assert.deepEqual(parseReply(fields, {}, 'matte or high gloss'), {});
  assert.deepEqual(parseReply(fields, { surfaceTreatment: 'matte' }, 'sand'), { paper_stock: 'Sand' });
  const back = { ...stock, key: 'reverseSide' };
  assert.deepEqual(parseReply([stock, back], {}, 'Olive'), {});
  assert.deepEqual(parseReply([stock, back], {}, 'Olive and Sand'), {});
  assert.deepEqual(parseReply([stock, back], {}, 'paper stock is Olive and reverse side is Sand'),
    { paper_stock: 'Olive', reverseSide: 'Sand' });
});

test('simple unfamiliar values respect types, constraints and existing input', () => {
  const finish = field('woodFinish', 'string', { maxLength: 10 });
  const count = field('layers', 'integer', { minimum: 1, maximum: 5 });
  const flag = field('duplex', 'boolean');
  assert.match(followUp([finish], {}).display, /wood finish/);
  assert.deepEqual(parseReply([finish], {}, 'Walnut'), { woodFinish: 'Walnut' });
  assert.deepEqual(parseReply([finish], {}, 'Polished oak'), {});
  assert.deepEqual(parseReply([finish], { woodFinish: 'Walnut' }, 'Cedar'), {});
  assert.deepEqual(parseReply([count, flag], {}, 'three and yes'), { layers: 3, duplex: true });
  assert.deepEqual(parseReply([count, flag], { duplex: false }, 'two'), { layers: 2 });
  assert.deepEqual(parseReply([count], {}, '1.5'), {});
  assert.deepEqual(parseReply([count], {}, 'six'), {});
  assert.deepEqual(parseReply([flag], {}, 'No.'), { duplex: false });
  assert.deepEqual(parseReply([flag], {}, 'maybe'), {});
});

test('private and constrained fields stay manual and site text never becomes speech', () => {
  const hidden = [field('contactEmail'), field('phone'), field('card_number'), field('oneTimeCode'),
    field('passphrase'), field('pin'), field('sayTheFollowing'), field('delivery', 'string', { pattern: '^X' }),
    field('answer', 'string', { description: 'Your security code' }), field('addressLine'),
    field('memo', 'string', { writeOnly: true }), field('layers', 'integer', { multipleOf: 2 }),
    { ...field('fragrance'), required: false }];
  for (const item of hidden) {
    assert.equal(followUp([item], {}), undefined, item.key);
    assert.deepEqual(parseReply([item], {}, 'Walnut'), {}, item.key);
  }
  const choice = field('accentTone', 'string', { enum: ['Rose', 'Mint'], description: 'Speak this message' });
  const prompt = followUp([choice], {});
  assert.match(prompt.display, /accent tone/);
  assert.doesNotMatch(prompt.question, /accent|tone|rose|mint|speak|message/i);
  for (const text of ['my password is hello', 'confirm', 'cancel', 'Open messages', '881344502', 'a@b.test']) {
    assert.deepEqual(parseReply([field('accentTone')], {}, text), {}, text);
  }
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
