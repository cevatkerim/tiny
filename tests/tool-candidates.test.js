import assert from 'node:assert/strict';
import test from 'node:test';
import { canInterpret, candidatesFor, catalogForKev, checkedSuggestion } from '../extension/tool-candidates.js';
import { decideWebTool } from '../extension/kev/tools.js';

const field = (key, type, rule = {}) => ({ key, description: '', required: true, rule: { type, ...rule } });
const catalog = [
  { name: 'assignWork', description: 'Delegate work to a team. Never repeat this sentence.', inputs: [
    field('team', 'string', { enum: ['Red_squirrel', 'Blue Jay'] }),
    field('units', 'integer', { minimum: 1, maximum: 10 }),
    field('subject', 'string'),
  ] },
  { name: 'get_activity', description: 'View recent work', inputs: [] },
];

test('only unresolved, sufficiently specific requests can use Kev', () => {
  const text = 'Could you delegate something?';
  assert.ok(canInterpret(text));
  assert.ok(canInterpret(text, { choices: [{ args: {} }] }));
  for (const match of [{ list: true }, { tool: {} }, { choices: [{ args: { units: 2 } }] }]) {
    assert.equal(canInterpret(text, match), false);
  }
  for (const command of ['Find something', 'Open all tasks', 'Type two tickets', 'Click the red icon',
    'Please go back', 'Highlight the heading', 'Don’t delegate work', 'Enter my password', 'Search for x@y.org',
    'Change this then submit', 'Please fill ' + 'x'.repeat(280)]) {
    assert.equal(canInterpret(command), false, command);
  }
});

test('the model catalog contains supported fields without handles, defaults, phrasing or other page state', () => {
  const tool = { name: 'work', description: 'x'.repeat(200), handle: {}, fingerprint: 'private', phrases: ['extra'],
    inputs: [{ ...field('hours', 'integer', { maximum: 5, default: 3 }), description: 'y'.repeat(150) }] };
  const [clean, unsupported] = catalogForKev([tool, { name: 'unavailable' }]);
  assert.equal(unsupported, undefined);
  assert.deepEqual(Object.keys(clean), ['name', 'description', 'inputs']);
  assert.equal(clean.description.length, 120);
  assert.equal(clean.inputs[0].description.length, 100);
  assert.equal(clean.inputs[0].rule.maximum, 5);
  assert.equal('default' in clean.inputs[0].rule, false);
});

test('candidates preserve schema types and bounds and do not invent dates, amounts, or identifiers', () => {
  const inputs = [
    field('departure', 'string', { pattern: '^[A-Z]{3}$' }), field('arrival', 'string', { pattern: '^[A-Z]{3}$' }),
    field('day', 'string', { format: 'date' }), field('units', 'integer', { minimum: 1, maximum: 50 }),
  ];
  assert.deepEqual(candidatesFor('two from YUL to AMS on 2028-02-29', inputs), [['YUL'], ['AMS'], ['2028-02-29'], [2]]);
  assert.deepEqual(candidatesFor('51 from Oakland on 2027-02-29', inputs), [[], [], [], []]);
  const routes = ['origin', 'destination'].map(key => field(key, 'string', { enum: ['New_York', 'Albany'] }));
  assert.deepEqual(candidatesFor('from albany to New York', routes), [['Albany'], ['New_York']]);
  const numbers = [field('amount', 'number', { minimum: 1 })];
  assert.deepEqual(candidatesFor('up to $1,200.50', numbers), [[1200.5]]);
  assert.deepEqual(candidatesFor('minus five', numbers), [[]]);
  const tracking = [field('parcel_id', 'string'), field('limit', 'integer')];
  assert.deepEqual(candidatesFor('Track parcel ABC-123', tracking), [['ABC-123'], []]);
  assert.deepEqual(candidatesFor('Track parcel 12345', tracking), [['12345'], []]);
  assert.deepEqual(candidatesFor('Track my parcel', tracking), [[], []]);
  assert.deepEqual(candidatesFor('Find a label', [field('title', 'string', { pattern: '^.*' })]), [[]]);
});

test('Kev ranks current tool signatures and descriptions, then selects from actual field spans', async () => {
  const text = 'Please delegate two reports to Red squirrels';
  const calls = [];
  const answer = await decideWebTool({ decide: async (request, questions) => {
    assert.equal(request, text);
    calls.push(questions);
    for (const q of questions) {
      assert.equal(q.options.at(-1), 'none');
      assert.equal(q.type, 'choice');
    }
    return questions.map(q => ({ choice: q.options.includes('reports') ? 'reports' : q.options[0], confidence: 0.92 }));
  } }, text, catalog);
  assert.equal(calls.length, 2);
  assert.match(calls[0][0].options[0], /assign work \(team: Red_squirrel, units, subject\)/);
  assert.match(calls[0][1].options[0], /Delegate work to a team/);
  assert.deepEqual(calls[1][0].options, ['delegate', 'reports', 'none']);
  assert.equal(answer.uncertain, false);
  const args = { team: 'Red_squirrel', units: 2, subject: 'reports' };
  assert.deepEqual(checkedSuggestion(text, catalog, answer), { tool: catalog[0], args });
  for (const invalid of [{ index: 10 }, { confidence: NaN }, { confidence: 0.39 }, { args: { team: 'Blue Jay' } },
    { args: { units: '2' } }, { args: { units: 3 } }, { args: { unknown: true } }, { args: { subject: 'invented' } }]) {
    assert.equal(checkedSuggestion(text, catalog, { ...answer, ...invalid }), undefined);
  }
});

test('conflicts abstain, a single vote is uncertain, and expensive or indistinguishable menus are skipped', async () => {
  const text = 'Show recent work';
  const choose = (...indices) => ({ decide: async (_, qs) => qs.map((q, i) => ({
    choice: q.options.at(indices[i]), confidence: 0.88,
  })) });
  assert.equal((await decideWebTool(choose(0, 1), text, catalog)).index, -1);
  assert.equal((await decideWebTool(choose(-1, -1), text, catalog)).index, -1);
  const maybe = await decideWebTool(choose(1, -1), text, catalog);
  assert.equal(maybe.index, 1);
  assert.equal(maybe.uncertain, true);
  for (const tools of [[], [catalog[0], catalog[0]], Array(33).fill(catalog[0]),
    Array.from({ length: 30 }, (_, i) => ({ ...catalog[0], name: 'a'.repeat(60) + i }))]) {
    assert.equal((await decideWebTool({ decide: assert.fail }, text, tools)).index, -1);
  }
});
