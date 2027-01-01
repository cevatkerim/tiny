import test from 'node:test';
import assert from 'node:assert/strict';
import { Endpoint, normalizeSilenceMs, silenceDelay } from '../engine/endpoint.js';

function frames(endpoint, amplitude, count) {
  const samples = new Float32Array(640).fill(amplitude);
  return Array.from({ length: count }, () => endpoint.push(samples));
}

test('pause settings accept finite numbers only and round to whole 40 ms frames', () => {
  assert.deepEqual(silenceDelay, { min: 120, max: 2000, step: 40, defaultMs: 920 });
  for (const invalid of [undefined, null, NaN, Infinity, -Infinity, '240', false, {}]) {
    assert.equal(normalizeSilenceMs(invalid), 920);
  }
  assert.equal(new Endpoint().silenceMs, 920);
  assert.equal(new Endpoint(-400).silenceMs, 120);
  assert.equal(new Endpoint(139.9).silenceMs, 120);
  assert.equal(new Endpoint(140).silenceMs, 160);
  assert.equal(new Endpoint(3000).silenceMs, 2000);
});

test('the configured pause applies after the latest sustained speech', () => {
  for (const ms of [120, 280, 2000]) {
    const endpoint = new Endpoint(ms);
    endpoint.update('Billing');
    const almost = ms / 40 - 1;
    for (let i = 0; i < 2; i++) {
      assert.ok(frames(endpoint, 0.05, 5).every(frame => !frame.done));
      assert.ok(frames(endpoint, 0, almost).every(frame => !frame.done));
    }
    assert.equal(frames(endpoint, 0, 1)[0].done, true);
  }
});

test('the shortest pause still requires a nonempty draft stable for 200 ms', () => {
  const endpoint = new Endpoint(120);
  endpoint.update('  ');
  assert.ok(frames(endpoint, 0, 20).every(frame => !frame.done));
  endpoint.update('My');
  assert.ok(frames(endpoint, 0, 3).every(frame => !frame.done));
  endpoint.update('My invoice');
  assert.ok(frames(endpoint, 0, 4).every(frame => !frame.done));
  assert.equal(frames(endpoint, 0, 1)[0].done, true);
});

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

test('speech time stays unknown through leading silence and isolated clicks', () => {
  const endpoint = new Endpoint();
  assert.equal(endpoint.speechEndAt(1000), null);
  endpoint.push(new Float32Array(640), 1040);
  endpoint.push(new Float32Array(640).fill(0.1), 1080);
  endpoint.push(new Float32Array(640), 1120);
  assert.equal(endpoint.speechEndAt(13120), null);
});

test('automatic finish estimates the last speech frame despite queued audio and a later click', () => {
  const endpoint = new Endpoint();
  const quiet = new Float32Array(640);
  const speech = new Float32Array(640).fill(0.05);
  // The first frames were delivered late. The most punctual frame places
  // the start at 1000 ms, so the two speech frames end at 1160 ms.
  endpoint.push(quiet, 1070);
  endpoint.push(quiet, 1080);
  endpoint.push(speech, 1170);
  endpoint.push(speech, 1171);
  endpoint.update('Show billing');
  endpoint.push(quiet, 1200);
  endpoint.push(speech, 1240);
  let result;
  for (let i = 1; i <= 22; i++) result = endpoint.push(quiet, 1240 + i * 40);
  assert.equal(result.done, true);
  assert.equal(endpoint.speechEndAt(2120), 1160);
  assert.equal(endpoint.speechEndAt(14120), 1160); // A later timeout cannot move speech.
});

test('manual stop measures the actual partial frame and never backdates by a fixed pause', () => {
  const endpoint = new Endpoint();
  endpoint.push(new Float32Array(640).fill(0.1), 5040);
  endpoint.push(new Float32Array(640).fill(0.1), 5080);
  assert.equal(endpoint.speechEndAt(5098), 5080);
  // Worklet flush delivers 20 ms more audio after the 5098 ms click.
  endpoint.push(new Float32Array(320).fill(0.1), 5120);
  assert.equal(endpoint.speechEndAt(5098), 5098);
  assert.equal(endpoint.speechEndAt(5120), 5100);
});
