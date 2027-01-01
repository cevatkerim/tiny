import test from 'node:test';
import assert from 'node:assert/strict';
import { Endpoint } from '../widget/endpoint.js';

function frames(endpoint, amplitude, count) {
  const samples = new Float32Array(640).fill(amplitude);
  return Array.from({ length: count }, () => endpoint.push(samples));
}

test('silence and clicks alone do not submit a voice turn', () => {
  const endpoint = new Endpoint();
  assert.deepEqual(frames(endpoint, 1, 1)[0], { level: 1, done: false });
  assert.ok(frames(endpoint, 0, 60).every(frame => !frame.done && !frame.level));
});

test('a draft and 920 ms of quiet finish the turn, including over steady room noise', () => {
  const endpoint = new Endpoint();
  frames(endpoint, 0.01, 50);
  endpoint.update('My invoice');
  assert.ok(frames(endpoint, 0.05, 75).every(frame => !frame.done && frame.level > 0));
  assert.ok(frames(endpoint, 0.01, 22).every(frame => !frame.done));
  assert.equal(frames(endpoint, 0.01, 1)[0].done, true);
});

test('resumed speech resets the pause, isolated clicks do not, and late revisions settle', () => {
  const endpoint = new Endpoint();
  endpoint.update('Where');
  frames(endpoint, 0, 20);
  frames(endpoint, 0.02, 4);
  assert.ok(frames(endpoint, 0, 16).every(frame => !frame.done));
  frames(endpoint, 0.1, 1);
  frames(endpoint, 0, 6);
  assert.equal(endpoint.update('Where is billing?'), true);
  assert.ok(frames(endpoint, 0, 4).every(frame => !frame.done));
  assert.equal(endpoint.update('Where is billing?'), false);
  assert.equal(frames(endpoint, 0, 1)[0].done, true);
});
