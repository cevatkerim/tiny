import test from 'node:test';
import assert from 'node:assert/strict';
import { browsingAction, incompleteSpeech } from '../engine/browsing.js';
import { tabAction } from '../extension/tab-actions.js';

test('only whole browsing commands authorize actions, allowing final speech punctuation', () => {
  for (const [command, action] of [
    ['Click.', 'click'], ['Please, click it…', 'click'], ['Left-click', 'click'],
    ['Right click!', 'context'], ['right-click that', 'context'],
    ['Scroll the page down', 'down'], ['Scroll up, please.', 'up'],
    ['Scroll to top', 'top'], ['scroll to the bottom', 'bottom'],
    ['Back', 'back'], ['Go forward.', 'forward'], ['Please, go back!', 'back'],
    ['Reload', 'reload'], ['Refresh the page', 'reload'], ['Reload this tab.', 'reload'],
    ['Zoom in', 'zoom in'], ['Zoom out, please.', 'zoom out'], ['Reset zoom', 'zoom reset'],
    ['Zoom to 125%', 'zoom 125'], ['Zoom 150 percent.', 'zoom 150'],
    ['Zoom at 150.', 'zoom 150'], ['Please set zoom to 110', 'zoom 110'],
    ['Restore default zoom', 'zoom reset'], ['Zoom back to normal', 'zoom reset'],
    ['Take a screenshot.', 'screenshot'], ['screen shot', 'screenshot'],
  ]) assert.equal(browsingAction(command), action, command);
  for (const text of ['Click Search', 'Click to buy', 'Do not click', 'I said click', 'double click',
    'click and scroll down', 'show me how to take a screenshot', 'screenshot settings',
    'take a screenshot of my inbox', 'do not scroll down', 'down', 'Previous', 'top',
    'Highlight Back', 'Back to checkout', 'Go forward twice', 'Forward my messages', 'Reload settings',
    'Do not refresh', 'Zoom', 'Zoom in on the map', 'zoom 150', 'zoom to 150% and reload', '']) {
    assert.equal(browsingAction(text), null, text);
  }
});

test('hesitations and unfinished voice prompts have no search subject', () => {
  for (const text of ["Ah, let'.", 'Uh…', 'Um, uh, let me…', 'Ah, let’s', 'Hmm. Could you', '…']) {
    assert.equal(incompleteSpeech(text), true, text);
  }
  for (const text of ['Politics.', 'Ah, Politics', 'Um, let me see Politics', 'Let it be', 'US', 'AI', '42',
    'Click it.', 'Uh, show me news', 'Політика', 'Ah, Новости']) {
    assert.equal(incompleteSpeech(text), false, text);
  }
});

test('tab navigation requires the original document, respects rejected requests and never retries', async () => {
  const calls = [];
  const tabs = {
    goBack(id) { calls.push(['back', id]); throw new Error('No history entry'); },
    goForward(id) { calls.push(['forward', id]); },
    reload(id) { calls.push(['reload', id]); },
  };
  for (const action of ['back', 'forward', 'reload']) {
    assert.equal(await tabAction(tabs, 5, action, async () => false), undefined);
    const result = await tabAction(tabs, 5, action, async () => true);
    assert.equal(!!result.acted, action !== 'back');
  }
  assert.deepEqual(calls, [['back', 5], ['forward', 5], ['reload', 5]]);
});

test('zoom respects browser limits, default scale and a changed tab during setup', async () => {
  const changes = [];
  const ready = async () => true;
  let scale = 1.249999;
  const tabs = {
    getZoom: () => scale,
    setZoom(id, factor) { assert.equal(id, 7); changes.push(factor); scale = factor || 1.2; },
    getZoomSettings: () => ({ mode: 'automatic', scope: 'per-origin' }),
    setZoomSettings(id, options) { changes.push(options.scope); },
  };
  const zoom = (amount, perTab = false, check = ready) => tabAction(tabs, 7, 'zoom ' + amount, check, perTab);
  for (const value of ['0','29','501','999']) assert.ok(!(await zoom(value)).acted);
  assert.equal((await zoom('out')).message, 'Zoom 110%.');
  assert.equal((await zoom('reset')).message, 'Zoom 120%.');
  scale = 0.3;
  assert.ok(!(await zoom('out')).acted);
  scale = 5;
  assert.ok(!(await zoom('in')).acted);
  let checks = 0;
  assert.equal(await zoom('100', true, async () => ++checks === 1), undefined);
  tabs.getZoomSettings = () => ({ mode: 'manual' });
  assert.ok(!(await zoom('100', true)).acted);
  assert.deepEqual(changes, [1.1, 0, 'per-tab']);
});
