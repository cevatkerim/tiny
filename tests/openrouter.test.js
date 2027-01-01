import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamReply } from '../src/openrouter.js';

const event = (delta, finish_reason) =>
  'data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\r\n\r\n';
const done = 'data: [DONE]\r\n\r\n';
const reply = event({ content: 'Hi!' }, 'stop') + done;
const tool = (name, args, index = 0) => event({
  tool_calls: [{ index, id: 'tool_1234', type: 'function', function: { name, arguments: args } }],
});

function fixture(chunks, options = {}) {
  const requests = [], text = [], tools = [];
  const params = {
    key: 'secret-key', model: 'mistralai/mistral-5-nano',
    messages: [{ role: 'user', content: 'Hello' }],
    onText: part => text.push(part), onTool: name => tools.push(name),
    fetchImpl: async (url, init) => {
      requests.push({ ...init, url, body: JSON.parse(init.body) });
      const response = chunks.shift();
      if (typeof response === 'string') return new Response(response);
      return response;
    },
    ...options,
  };
  return { requests, text, tools, run: () => streamReply(params) };
}

test('streams content through split UTF-8 bytes, SSE comments, multiline events and usage records', async () => {
  const raw = ': OPENROUTER PROCESSING\r\n\r\n' +
    event({ role: 'assistant', reasoning: 'hidden', reasoning_details: [{ text: 'hidden' }] }) +
    event({ content: 'Hi ' }) +
    'data: {"choices":\ndata: [{"delta":{"content":"世界"}}]}\n\n' +
    event({}, 'stop') + 'data: {"choices": [], "usage": {}}\r\n\r\n' + done;
  const response = new Response(new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(raw)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  }));
  const { run, text, requests } = fixture([response]);
  assert.equal(await run(), 'Hi 世界');
  assert.deepEqual(text, ['Hi ', '世界']);
  const [req] = requests;
  assert.equal(req.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(req.method, 'POST');
  assert.equal(req.headers.Authorization, 'Bearer secret-key');
  assert.equal(req.redirect, 'error');
  assert.equal(req.credentials, 'omit');
  assert.equal(req.cache, 'no-store');
  assert.equal(req.referrerPolicy, 'no-referrer');
  assert.doesNotMatch(JSON.stringify(req.body), /secret-key/);
  assert.equal(req.body.stream, true);
  assert.equal(req.body.messages[0].role, 'system');
  assert.equal(req.body.messages[1].content, 'Hello');
});

test('all presets assemble one fragmented tool call and issue a single follow-up with tools disabled', async () => {
  const first = tool('convert_', '{"from":"miles",') +
    event({ tool_calls: [{ index: 0, function: { name: 'units', arguments: '"to":"kilometers","value":20}' } }] }) +
    event({}, 'tool_calls') + done;
  for (const model of ['mistralai/mistral-5-nano', 'openai/gpt-4.1-mini', 'openai/gpt-5.4-nano']) {
    const messages = [{ role: 'user', content: '20 miles in km?' }];
    const { run, requests, text, tools } = fixture([first, event({ content: '32.2 km' }, 'stop') + done], { model, messages });
    assert.equal(await run(), '32.2 km');
    assert.equal(messages.length, 1);
    assert.deepEqual(text, ['32.2 km']);
    assert.deepEqual(tools, ['Unit conversion']);
    assert.equal(requests.length, 2);
    const [before, after] = requests.map(req => req.body);
    assert.equal(before.model, model);
    assert.equal(before.parallel_tool_calls, false);
    assert.equal(before.tool_choice, 'auto');
    assert.equal(after.tool_choice, 'none');
    assert.equal(after.messages.at(-2).tool_calls[0].function.name, 'convert_units');
    assert.equal(after.messages.at(-1).tool_call_id, 'tool_1234');
    assert.equal(JSON.parse(after.messages.at(-1).content).result, 32.18688);
  }
});

test('never executes unknown, multiple, incomplete or recursive tools', async () => {
  const valid = tool('get_current_time', '{"timeZone":"UTC"}');
  const finish = event({}, 'tool_calls') + done;
  for (const first of [
    tool('run_command', '{}') + finish,
    tool('get_current_time', '{"timeZone":"Invalid/Place"}') + finish,
    valid + tool('get_current_time', '{}', 1) + finish,
    valid + done,
  ]) {
    const { run, tools, requests } = fixture([first, reply]);
    await assert.rejects(run());
    assert.deepEqual(tools, []);
    assert.equal(requests.length, 1);
  }
  const { run, tools, requests } = fixture([valid + finish, valid + finish, reply]);
  await assert.rejects(run(), /unexpected lookup/);
  assert.deepEqual(tools, ['Current time']);
  assert.equal(requests.length, 2);
});

test('does not expose raw API errors, malformed frames, reasoning, or request details', async () => {
  for (const bad of [
    new Response('secret-key', { status: 401 }),
    'data: {"error":{"message":"secret-key"}}\n\n' + done,
    'data: bad secret-key\n\n' + done,
    event({ reasoning: 'secret-key' }) + done,
    event({}, 'stop'),
  ]) {
    const { run, text } = fixture([bad]);
    await assert.rejects(run(), error => !error.message.includes('secret-key'));
    assert.deepEqual(text, []);
  }
  const { run } = fixture([], { fetchImpl: async () => { throw new Error('secret-key'); } });
  await assert.rejects(run(), error => !error.message.includes('secret-key'));
});

test('cancellation stops delivery even when multiple events are buffered', async () => {
  const controller = new AbortController();
  const received = [];
  const { run } = fixture([event({ content: 'First' }) + reply], {
    signal: controller.signal,
    onText: part => { received.push(part); controller.abort('secret-key'); },
  });
  await assert.rejects(run(), { name: 'AbortError' });
  assert.deepEqual(received, ['First']);
});
