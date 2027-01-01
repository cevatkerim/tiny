import assert from 'node:assert/strict';
import test from 'node:test';
import { duration, TranscriptTiming } from '../src/timing.js';

test('draft timing excludes setup, initial silence and suspended audio', () => {
  const timing = new TranscriptTiming();
  timing.audio(640, 5040); // First 40 ms of PCM started at 5000.
  timing.draft([], 5200);
  timing.pause(true, 5500);
  timing.pause(false, 7500);
  timing.draft([{ text: 'Hello', start: 0.4 }], 8012);
  timing.draft([{ text: 'Hello,', start: 0.38 }], 8700);
  assert.equal(timing.draftMs, 612);
  assert.equal(duration(timing.draftMs, true), '≈ 600 ms');
});

test('a queued draft during pause uses the active audio clock', () => {
  const timing = new TranscriptTiming();
  timing.audio(320, 620);
  timing.pause(true, 1400);
  timing.draft([{ text: 'Hi', start: 0.2 }], 2200);
  assert.equal(timing.draftMs, 600);
});

test('finalization is wall time after stop, including when paused or silent', () => {
  const timing = new TranscriptTiming();
  timing.pause(true, 600);
  timing.stop(1000);
  timing.finish(2238);
  assert.equal(timing.finalMs, 1238);
  assert.equal(duration(timing.finalMs), '1.2 s');
  assert.equal(duration(timing.draftMs, true), '—');
  assert.equal(duration(6), '<10 ms');
  assert.equal(duration(new TranscriptTiming().finalMs), '—');
});
