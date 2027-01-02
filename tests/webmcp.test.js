import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverTools, matchTool, readInput, resultText } from '../extension/webmcp.js';
import { registerTools } from '../examples/cinema/webmcp.js';
import { cinemaTools } from '../examples/cinema/program.js';

const source = { location: { origin: 'https://tools.test' } };
const own = { window: source, origin: source.location.origin };
const discover = (...tools) => discoverTools({ getTools: () => tools.map(tool => ({ ...own, ...tool })) }, source);

test('only unique registrations from the current origin and window are offered', async () => {
  const handles = await discover({ name: 'local' }, { name: 'local', window: {} }, { name: 'foreign', origin: 'https://else.test' },
    { name: 'subframe', source: {} }, { name: 'twice' }, { name: 'twice' }, { name: 'twice' }, { name: 'bad\nname' });
  assert.deepEqual(handles.map(t => t.name), ['local']);
  assert.deepEqual(handles[0].inputs, []);
  assert.deepEqual(await discoverTools(undefined, source), []);
});

test('schema-less tools support the newer source and null fields', async () => {
  const [tool] = await discover({ source, window: undefined, name: 'hours', inputSchema: null, annotations: null });
  assert.deepEqual(tool.inputs, []);
  assert.equal(matchTool('Use hours', [tool]).tool, tool);
});

test('generic tool names and editable scalar values work without phrase metadata', async () => {
  const [tool] = await discover({ name: 'find_classes', description: 'Find fitness classes',
    inputSchema: { type: 'object', properties: {
      day: { type: 'string', enum: ['Monday', 'Tuesday'] }, places: { type: 'integer', minimum: 1, maximum: 3 },
      indoors: { type: 'boolean' }, price: { type: 'number' }, query: { type: 'string', maxLength: 10 },
    }, required: ['day'] } });
  assert.equal(matchTool('Use find classes', [tool]).tool, tool);
  assert.equal(matchTool('find_classes', [tool]).tool, tool);
  assert.equal(matchTool('Site tools', []).list, true);
  assert.equal(matchTool('Find a class near me', [tool]), undefined);
  const [day, places, indoors, price, query] = tool.inputs;
  assert.equal(readInput(day, 'Monday'), 'Monday');
  assert.equal(readInput(places, ''), undefined);
  assert.equal(readInput(indoors, 'false'), false);
  assert.equal(readInput(price, '12.5'), 12.5);
  for (const [field, input] of [[day, ''], [day, 'Friday'], [places, '0'], [places, '4'], [places, '1.1'],
    [indoors, 'true!'], [price, 'Infinity'], [query, 'too much text']]) assert.throws(() => readInput(field, input));
});

test('unsupported or sensitive tool fields are never silently dropped', async () => {
  for (const properties of [{ password: { type: 'string' } }, { api_key: { type: 'string' } },
    { details: { type: 'object' } }, { data: { oneOf: [] } }, { private: { type: 'string', writeOnly: true } }]) {
    const [tool] = await discover({ name: 'get_data', inputSchema: { type: 'object', properties } });
    assert.equal(tool.inputs, undefined);
  }
  const [tool] = await discover({ name: 'missing', inputSchema: { type: 'object', required: ['notDeclared'] } });
  assert.equal(tool.inputs, undefined);
});

test('site phrase hints prefill only explicit typed values and enum members', async () => {
  const tools = await discover(...cinemaTools(assert.fail));
  const match = text => matchTool(text, tools);
  for (const input of ['Two seats after 8 PM', 'two tickets after eight p.m.', '2 seats after 20:00']) {
    assert.equal(match(input).tool.name, 'find_screenings');
    assert.deepEqual(match(input).args, { seats: 2, after: '20:00' });
  }
  assert.deepEqual(match('What is Afterglow about?').args, { film: 'Afterglow' });
  for (const input of ['Plan Low Tide at eight fifteen for two', 'Plan Low Tide at 8:15 p.m. for 2']) {
    assert.deepEqual(match(input).args, { film: 'Low Tide', time: '20:15', seats: 2 });
  }
  for (const input of ['Plan New Film at 8 for two', 'Nine seats after 8', 'Two seats after 8:70',
    'Where is my plan?', 'Do not plan Low Tide at eight fifteen for two']) assert.equal(match(input), undefined);
  assert.equal(matchTool('Two seats after 8 PM', [...tools, tools[0]]).list, true);
});

test('tool results are bounded display text, including plain responses and MCP content blocks', () => {
  assert.equal(resultText('text only'), 'text only');
  assert.equal(resultText('{"content":[{"type":"text","text":"Hello!"}]}'), 'Hello!');
  assert.equal(resultText({ count: 2 }), '{\n  "count": 2\n}');
  assert.ok(resultText('x'.repeat(8000)).length < 6100);
});

test('cinema unregisters partial and completed registrations and provides no simulated calls', async () => {
  assert.equal(await registerTools([], { context: null }), false);
  const registry = new Set();
  const context = { registerTool(tool, { signal }) {
    if (!tool.name) throw new Error('Rejected');
    registry.add(tool.name);
    signal.addEventListener('abort', () => registry.delete(tool.name));
  } };
  const ac = new AbortController();
  const options = { context, signal: ac.signal };
  await assert.rejects(registerTools([{ name: 'first' }, {}], options));
  assert.equal(registry.size, 0);
  assert.equal(await registerTools(cinemaTools(assert.fail), options), true);
  assert.equal(registry.size, 3);
  ac.abort();
  assert.equal(registry.size, 0);
});
