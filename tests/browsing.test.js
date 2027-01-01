import test from 'node:test';
import assert from 'node:assert/strict';
import { browsingAction } from '../engine/browsing.js';

test('only whole browsing commands authorize actions, allowing final speech punctuation', () => {
  for (const [command, action] of [
    ['Click.', 'click'], ['Please, click it…', 'click'], ['Left-click', 'click'],
    ['Right click!', 'context'], ['right-click that', 'context'],
    ['Scroll the page down', 'down'], ['Scroll up, please.', 'up'],
    ['Scroll to top', 'top'], ['scroll to the bottom', 'bottom'],
    ['Take a screenshot.', 'screenshot'], ['screen shot', 'screenshot'],
  ]) assert.equal(browsingAction(command), action, command);
  for (const text of ['Click Search', 'Click to buy', 'Do not click', 'I said click', 'double click',
    'click and scroll down', 'show me how to take a screenshot', 'screenshot settings',
    'take a screenshot of my inbox', 'do not scroll down', 'down', 'Previous', 'top', '']) {
    assert.equal(browsingAction(text), null, text);
  }
});
