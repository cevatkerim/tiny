import test from 'node:test';
import assert from 'node:assert/strict';
import { cinemaTools } from '../examples/cinema/program.js';

const tools = Object.fromEntries(cinemaTools(() => {}).map(tool => [tool.name, tool]));
const visit = { film: 'Low Tide', time: '20:15', seats: 2 };

test('screenings combine availability, time, price and captions in chronological order', async () => {
  const find = tools.find_screenings.execute;
  const { screenings, limited } = await find({ seats: 2, after: '20:00' });
  assert.deepEqual(screenings.map(s => s.time), ['20:15', '21:30']);
  assert.deepEqual(limited, [{ film: 'Afterglow', time: '20:30', seats: 1 }]);
  const standard = await find({ captions: false });
  assert.deepEqual(standard.screenings.map(s => s.time), ['17:45', '20:30', '21:30']);
  const filtered = await find({ seats: 4, captions: true, maxPrice: 12, after: '18:15' });
  assert.deepEqual(filtered.screenings.map(s => s.film), ['Low Tide']);
  assert.deepEqual(await find({ film: 'Night Train', maxPrice: 14 }), { screenings: [], limited: [] });
});

test('details expose the requested film and a synopsis without a visit', async () => {
  const result = await tools.film_details.execute({ film: 'Afterglow' });
  assert.equal(result.film, 'Afterglow');
  assert.equal(result.minutes, 103);
  assert.ok(result.story && result.director);
});

test('only an available visit reaches review with the group total', async () => {
  const reviews = [];
  const prepare = cinemaTools(draft => reviews.push(draft)).find(t => t.name === 'prepare_visit');
  for (const change of [{ seats: 5 }, { time: '20:00' }]) {
    assert.equal((await prepare.execute({ ...visit, ...change })).available, false);
  }
  await assert.rejects(prepare.execute(visit, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(reviews.length, 0);
  const result = await prepare.execute(visit);
  assert.equal(result.status, 'awaiting review');
  assert.deepEqual(reviews, [{ ...visit, total: 24 }]);
});

test('direct calls enforce required fields, types and bounds even without browser validation', async () => {
  const { prepare_visit, find_screenings, film_details } = tools;
  assert.equal(prepare_visit.inputSchema.additionalProperties, false);
  assert.deepEqual(new Set(prepare_visit.inputSchema.required), new Set(Object.keys(visit)));
  for (const field of prepare_visit.inputSchema.required) {
    const args = { ...visit };
    delete args[field];
    await assert.rejects(prepare_visit.execute(args));
  }
  for (const time of ['24:00', '18:60', '8:15 PM']) await assert.rejects(prepare_visit.execute({ ...visit, time }));
  for (const args of [null, [], { seats: 0 }, { seats: 9 }, { seats: 1.5 }, { seats: '2' },
    { captions: 'false' }, { maxPrice: -1 }, { extra: true }]) await assert.rejects(find_screenings.execute(args));
  await assert.rejects(film_details.execute({ film: 'Unknown' }));
});
