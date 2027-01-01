import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseDestination } from '../widget/jev.js';

const params = {
  key: 'test-key', query: 'Where is my receipt?',
  choices: [
    { id: 'download-invoice', label: 'Download invoice', url: '/private' },
    { id: 'update-billing', label: 'Change payment method' },
  ],
};
const result = overrides => Response.json({ answers: { destination: {
  type: 'choice', choice: 'option_1', confidence: 0.98,
  probabilities: { none: 0.01, option_1: 0.98, option_2: 0.01 }, ...overrides,
} } });

test('Jev receives only the query and approved labels, and returns a local destination ID', async () => {
  let request;
  const id = await chooseDestination({ ...params, fetchImpl: async (url, init) => {
    request = { url, ...init };
    return result();
  } });
  assert.equal(id, 'download-invoice');
  assert.equal(request.url, 'https://openrouter.ai/api/v1/decisions');
  assert.equal(request.headers.Authorization, 'Bearer test-key');
  assert.equal(request.redirect, 'error');
  assert.doesNotMatch(request.body, /test-key|download-invoice|private/);
  const body = JSON.parse(request.body);
  assert.equal(body.model, 'typesafe/jev-1.16');
  assert.equal(JSON.parse(body.state).query, params.query);
  assert.equal(body.questions.destination.criteria.option_1, params.choices[0].label);
  assert.ok(body.questions.destination.criteria.none);
});

test('Jev abstains on refusals, uncertainty, close matches or malformed distributions', async () => {
  for (const overrides of [
    { type: 'refusal' }, { choice: 'none' }, { choice: 'download-invoice' },
    { confidence: 0.7 }, { confidence: undefined },
    { probabilities: { none: 0.09, option_1: 0.91, option_2: 0 } },
    { probabilities: { none: 0.01, option_1: 0.99, unexpected: 0 } },
    { probabilities: { none: 0.1, option_1: 1, option_2: 0.1 } },
    { probabilities: { none: 0, option_1: '1', option_2: 0 } },
  ]) {
    assert.equal(await chooseDestination({ ...params, fetchImpl: async () => result(overrides) }), null);
  }
});

test('Jev skips invalid input and fails closed if the provider is unavailable', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; throw new Error('test-key'); };
  for (const invalid of [{ key: '' }, { query: '' }, { choices: [] }, { choices: [...params.choices, params.choices[0]] }]) {
    assert.equal(await chooseDestination({ ...params, ...invalid, fetchImpl }), null);
  }
  assert.equal(calls, 0);
  assert.equal(await chooseDestination({ ...params, fetchImpl }), null);
  assert.equal(calls, 1);
});
