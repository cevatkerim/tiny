import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchWithAI } from '../widget/site/match.js';

const jev = 'typesafe/jev-1.16';
const models = [jev, 'mistralai/mistral-5-nano', 'openai/gpt-4.1-mini'];
const input = {
  key: 'demo-secret', query: 'Can I get a receipt?',
  choices: [
    { id: 'download-invoice', label: 'Download latest invoice', href: '?page=private', intro: 'sensitive' },
    { id: 'invite-member', label: 'Invite a teammate' },
  ],
};

function answer(model, token) {
  if (model === jev) {
    return Response.json({ answers: { destination: {
      type: 'choice', choice: token, confidence: 0.99,
      probabilities: { none: 0.01, option_1: 0.98, option_2: 0.01 },
    } } });
  }
  return Response.json({ choices: [{
    finish_reason: 'tool_calls', message: { tool_calls: [{
      type: 'function', function: { name: 'select_destination', arguments: JSON.stringify({ destination: token }) },
    }] },
  }] });
}

test('all demo models receive public labels and the current question only', async () => {
  for (const model of models) {
    const requests = [];
    const id = await matchWithAI({ ...input, model, fetchImpl: async (url, init) => {
      requests.push({ url, ...init });
      return answer(model, 'option_1');
    } });
    assert.equal(id, 'download-invoice');
    assert.equal(requests.length, 1);
    const [req] = requests;
    assert.equal(req.url, 'https://openrouter.ai/api/v1/' + (model === jev ? 'decisions' : 'chat/completions'));
    assert.equal(req.method, 'POST');
    assert.equal(req.headers.Authorization, 'Bearer demo-secret');
    assert.equal(req.credentials, 'omit');
    assert.equal(req.cache, 'no-store');
    assert.equal(req.referrerPolicy, 'no-referrer');
    assert.equal(req.redirect, 'error');
    assert.match(req.body, /Download latest invoice/);
    assert.match(req.body, /Can I get a receipt/);
    assert.doesNotMatch(req.body, /demo-secret|download-invoice|private|sensitive/);
    const body = JSON.parse(req.body);
    assert.equal(body.model, model);
    if (model === jev) continue;
    assert.equal(body.messages.length, 2);
    assert.equal(body.tool_choice.function.name, 'select_destination');
    assert.equal(body.tools[0].function.strict, true);
    assert.deepEqual(body.tools[0].function.parameters.properties.destination.enum, ['none', 'option_1', 'option_2']);
  }
});

test('abstains on an ambiguous answer, direct ID, URL or unapproved option', async () => {
  for (const model of models) {
    for (const token of ['none', 'download-invoice', 'https://example.com', '__proto__', 'option_3']) {
      const fetchImpl = async () => answer(model, token);
      assert.equal(await matchWithAI({ ...input, model, fetchImpl }), null);
    }
  }
  const fetchImpl = async () => Response.json({
    choices: [{ finish_reason: 'stop', message: { content: 'option_1' } }],
  });
  assert.equal(await matchWithAI({ ...input, model: models[1], fetchImpl }), null);
});

test('network and provider errors are safe to display, including after cancellation', async () => {
  const friendly = e => /OpenRouter/.test(e.message) && !e.message.includes('demo-secret');
  for (const model of models) {
    for (const fetchImpl of [
      async () => { throw new Error('demo-secret'); },
      async () => new Response('demo-secret', { status: 401 }),
      async () => Response.json({ error: { message: 'demo-secret' } }),
    ]) await assert.rejects(matchWithAI({ ...input, model, fetchImpl }), friendly);
    const controller = new AbortController();
    const fetchImpl = async () => {
      controller.abort('demo-secret');
      return answer(model, 'option_1');
    };
    await assert.rejects(matchWithAI({ ...input, model, fetchImpl, signal: controller.signal }), friendly);
  }
});

test('missing keys and unsupported models issue no requests', async () => {
  let count = 0;
  const fetchImpl = () => { count++; };
  for (const model of models) {
    assert.equal(await matchWithAI({ ...input, model, key: '', fetchImpl }), null);
  }
  assert.equal(await matchWithAI({ ...input, model: 'unlisted', fetchImpl }), null);
  assert.equal(count, 0);
});
