// Optional after npm run build:extension. CHROME_BIN must point to a full
// Chromium with Extensions.triggerAction support, not chrome-headless-shell.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const extension = resolve('dist/extension');
const context = await chromium.launchPersistentContext('', {
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  headless: true,
  args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension,
    '--enable-unsafe-extension-debugging'],
});
context.setDefaultTimeout(10000);

async function until(check, message) {
  const end = Date.now() + 10000;
  do {
    const result = await check();
    if (result) return result;
    await delay(25);
  } while (Date.now() < end);
  assert.fail(message);
}

async function enable(page, id) {
  // Trigger Chrome's toolbar action so captureVisibleTab gets a real activeTab
  // grant. The native popup is a browser target outside Playwright's page list.
  const browser = await context.browser().newBrowserCDPSession();
  const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const tab = targetInfos.find(t => t.url === page.url());
  await browser.send('Extensions.triggerAction', { id, targetId: tab.targetId });
  const popup = await until(async () => (await browser.send('Target.getTargets')).targetInfos
    .find(t => t.url === 'chrome-extension://' + id + '/popup.html'), 'Tiny popup did not open');
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId: popup.targetId });
  await browser.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({
    id: 1, method: 'Runtime.evaluate', params: { expression: `(async () => {
      const find = id => document.querySelector('#tiny')?.shadowRoot?.querySelector(id);
      while (!find('#enable:enabled')) await new Promise(requestAnimationFrame);
      if (find('#remember').checked) find('#remember').click();
      find('#enable').click();
    })()` },
  }) });
  const dock = page.locator('[data-tiny-assistant]');
  await dock.waitFor({ state: 'attached' });
  assert.equal(await dock.evaluate(host => host.shadowRoot), null);
  await browser.send('Target.closeTarget', { targetId: popup.targetId });
  await browser.detach();
  await page.bringToFront();
}

try {
  const page = context.pages()[0];
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).hostname;
  const url = 'https://app.test/';
  await context.route(/^https?:/, route => route.request().url() === url ? route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html>
      <style>body { margin: 0; height: 300vh; background: linear-gradient(white 100vh, #1869b6 100vh) }</style>
      <main><button type="button">View details</button></main>
      <script>
        window.clicks = window.menus = 0;
        const button = document.querySelector('button');
        button.onclick = () => clicks++;
        button.oncontextmenu = event => { event.preventDefault(); if (event.button === 2) menus++; };
      </script>`,
  }) : route.abort());
  await page.goto(url);
  await enable(page, id);

  async function type(command) {
    // Read readiness using the extension's isolated world. Only trusted
    // keyboard input can reveal the bar and issue a command.
    await until(() => worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
        const host = document.querySelector('[data-tiny-assistant]');
        return !!host && !!chrome.dom.openOrClosedShadowRoot(host).querySelector('.bar[data-mode=idle]');
      } });
      return frame.result;
    }), 'Tiny never became ready for ' + command);
    await page.keyboard.press('Alt+Shift+s');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.type(command);
    await page.keyboard.press('Enter');
  }

  const ring = page.locator('[data-tiny-guide-highlight]');
  await type('View details');
  await ring.waitFor();
  assert.equal(await page.evaluate(() => clicks), 0);
  await type('click');
  await page.waitForFunction(() => clicks === 1);
  await ring.waitFor({ state: 'detached' });
  await type('View details');
  await ring.waitFor();
  assert.equal(await page.evaluate(() => menus), 0);
  await type('right click');
  await page.waitForFunction(() => menus === 1);
  await type('scroll down');
  await page.waitForFunction(() => scrollY > innerHeight / 2);
  assert.deepEqual(await page.evaluate(() => [clicks, menus]), [1, 1]);

  const [preview] = await Promise.all([context.waitForEvent('page'), type('take a screenshot')]);
  await preview.waitForURL('chrome-extension://' + id + '/screenshot.html');
  const canvas = preview.locator('canvas');
  await canvas.waitFor();
  // The colored section starts below the fold. A blank canvas or capture
  // of the unscrolled page must fail even if the preview itself opened.
  assert.deepEqual(await canvas.evaluate(el =>
    [...el.getContext('2d').getImageData(el.width / 2, el.height / 2, 1, 1).data]), [24, 105, 182, 255]);
  // The dock normally occupies the bottom center of the viewport.
  assert.deepEqual(await canvas.evaluate(el =>
    [...el.getContext('2d').getImageData(el.width / 2, el.height - 44, 1, 1).data]), [24, 105, 182, 255]);
  const save = preview.getByRole('link', { name: 'Save PNG' });
  await save.waitFor();
  assert.match(await save.getAttribute('download'), /\.png$/i);
  assert.match(await save.getAttribute('href'), /^blob:/);
  const [download] = await Promise.all([preview.waitForEvent('download'), save.click()]);
  assert.equal(download.suggestedFilename(), 'Tiny-screenshot.png');
  const png = await readFile(await download.path());
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  await download.delete();
  await preview.reload();
  await preview.locator('#status').filter({ hasText: 'unavailable' }).waitFor();
  assert.ok(await canvas.isHidden());
  console.log('Native Chrome popup, explicit click, context menu, scroll and local screenshot preview passed.');
} finally { await context.close(); }
