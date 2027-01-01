// Exercise a real Chromium isolated world against a synthetic app. Only the
// extension messaging API is stubbed here. No installed debugger permission.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const page = await browser.newPage();
  await page.route('https://app.test/**', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><nav><a href="/messaging/">Messaging</a></nav><main>Feed</main>' }));
  await page.goto('https://app.test/');
  await page.evaluate(() => {
    window.__tinyGuide = () => { window.intercepted = true; };
    window.chrome.runtime = { sendMessage: () => { window.intercepted = true; } };
  });
  const session = await page.context().newCDPSession(page);
  const { frameTree } = await session.send('Page.getFrameTree');
  const { executionContextId } = await session.send('Page.createIsolatedWorld', {
    frameId: frameTree.frame.id, worldName: 'tiny-fixture',
  });
  async function isolated(expression) {
    const { result, exceptionDetails } = await session.send('Runtime.evaluate',
      { contextId: executionContextId, expression, awaitPromise: true, returnByValue: true });
    assert.ok(!exceptionDetails, exceptionDetails?.exception?.description);
    return result.value;
  }
  await isolated(`
    window.actions = [];
    window.chrome.runtime = {
      id: 'tiny-test',
      onMessage: { addListener(fn) { window.receive = fn; } },
      async sendMessage(msg) { actions.push(msg.action); return { ok: true, result: true }; }
    };
    window.draw = (token, sequence, mode) => new Promise(resolve => {
      receive({ to: 'overlay', token, sequence, prefs: {},
        state: { mode, ready: true, host: location.host, suggestions: [] } }, { id: 'tiny-test' }, resolve);
    });
    undefined;
  `);
  const source = readFileSync(resolve(process.env.EXTENSION_DIR || 'dist/extension', 'page.js'), 'utf8');
  await isolated(source + '\n;undefined;');
  await isolated(`__tinyGuide({ op: 'scan', href: location.href, token: 'feed' })`);
  assert.ok(await isolated(`draw('feed', 1, 'idle')`));
  assert.equal(await page.evaluate(() => document.querySelector('[data-tiny-assistant]').shadowRoot), null);
  await page.evaluate(() => {
    history.pushState({}, '', '/messaging/');
    history.replaceState({}, '', '/messaging/thread/');
    document.querySelector('main').innerHTML = '<button>Unread</button>';
    window.__tinyGuide = null;
    window.chrome.runtime = null;
    window.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'KeyS' }));
    document.querySelector('[data-tiny-assistant]').click();
  });
  const rows = await isolated(`__tinyGuide({ op: 'scan', href: location.href, token: 'inbox', scanner: 'test', scanId: 2 })`);
  assert.ok(rows.some(row => row.name === 'Unread'));
  assert.equal(await isolated(`__tinyGuide({ op: 'scan', href: location.href, token: 'old', scanner: 'test', scanId: 1 })`), null);
  assert.ok(await isolated(`draw('inbox', 3, 'idle')`));
  assert.equal(await isolated(`draw('feed', 4, 'looking')`), false);
  // Even within the current scan, a delayed busy frame must lose to idle.
  await isolated(`draw('inbox', 2, 'looking')`);
  assert.deepEqual(await isolated('actions'), []);
  await page.keyboard.press('Alt+Shift+s');
  await page.keyboard.press('Enter');
  assert.deepEqual(await isolated('actions'), ['talk']);
  assert.equal(await page.evaluate(() => !!window.intercepted), false);
  console.log('The real Chromium isolated world kept its script, closed shadow and trusted controls across routes.');
} finally { await browser.close(); }
