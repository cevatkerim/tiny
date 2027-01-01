import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEvents, clock, exportText, wordsToText } from '../src/transcript.js';

const word = (text, start, end, join = false) => ({ text, start, end, join });
const first = word('Try', 0.1, 0.4);
const second = word('this.', 0.45, 0.8);
const end = word('Thanks!', 1.6, 2.45);

test('interim words are revisable. Only new final words reach the assistant', () => {
  const state = { words: [], draft: [] };
  const sent = [];
  applyEvents(state, [
    { type: 'partial', open: [first], tail: [word('the', 0.45, 0.7)] },
    { type: 'partial', open: [first], tail: [second] },
    { type: 'eou', p: 0.97 },
    { type: 'commit', words: [first, second] },
    { type: 'partial', open: [], tail: [end] },
  ], text => sent.push(text));
  assert.equal(wordsToText(state.words), 'Try this.');
  assert.equal(wordsToText(state.draft, true), ' Thanks!');
  assert.deepEqual(sent, ['Try this.']);
  applyEvents(state, [
    { type: 'commit', words: [end] }, { type: 'replace', words: [first, second, end] },
  ], text => sent.push(text));
  assert.deepEqual(sent, ['Try this.', 'Thanks!']);
  assert.deepEqual(state.draft, []);
  assert.equal(exportText(state.words, 'txt'), 'Try this. Thanks!');
});

test('punctuation and newline spacing follow the word join flag', () => {
  assert.equal(wordsToText([first, word('!', 0, 0, true), word('\n', 0, 0), end]), 'Try!\nThanks!');
});

test('exports retain ASR times and conform to the subtitle clock and index formats', () => {
  const words = [first, second, end];
  assert.equal(clock(3664), '01:01:04');
  assert.equal(exportText(words, 'srt'), '1\n00:00:00,100 --> 00:00:00,800\nTry this.\n\n2\n00:00:01,600 --> 00:00:02,450\nThanks!\n');
  assert.equal(exportText(words, 'vtt'), 'WEBVTT\n\n00:00:00.100 --> 00:00:00.800\nTry this.\n\n00:00:01.600 --> 00:00:02.450\nThanks!\n');
});
