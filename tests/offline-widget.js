// Exercise the packaged HTML with a real TinyASR session, no server or API keys.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const file = resolve('portable/Tiny-Assistant-offline.html');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve('public/sample.wav')],
});
try {
  const context = await browser.newContext({ permissions: ['microphone'], serviceWorkers: 'block' });
  let page = await context.newPage();
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));
  context.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  const fallback = 'http://127.0.0.1/Tiny-Assistant-offline.html';
  let allowFallback = false;
  await context.route(/^https?:/, route => {
    if (allowFallback && route.request().url() === fallback && route.request().isNavigationRequest()) {
      allowFallback = false;
      return route.fulfill({ path: file, contentType: 'text/html' });
    }
    errors.push('Unexpected request: ' + route.request().url());
    return route.abort();
  });
  try {
    await page.goto(pathToFileURL(file).href);
  } catch (e) {
    if (!e.message.includes('ERR_BLOCKED_BY_ADMINISTRATOR')) throw e;
    console.warn('Browser policy prevents file://. Testing the same HTML in memory at a loopback origin.');
    await page.close();
    page = await context.newPage();
    allowFallback = true;
    await page.goto(fallback);
  }
  await context.setOffline(true);
  const ui = selector => page.locator('#tiny-guide').locator(selector);
  await ui('.bar[data-state="idle"]').waitFor();
  await ui('.debug-panel').waitFor();
  assert.equal(await ui('.debug-mode').textContent(), 'Local mode');
  assert.equal(await ui('.debug-connect').isVisible(), false);
  assert.equal(await ui('.debug-config').isVisible(), false);
  assert.equal(await ui('.settings').isVisible(), false);
  assert.equal(await ui('#matching').count(), 0);
  assert.match(await page.locator('[http-equiv="Content-Security-Policy"]').getAttribute('content'), /connect-src blob:;/);

  async function send(text) {
    await ui('.keyboard').click();
    await ui('.type input').fill(text);
    await ui('.type input').press('Enter');
    await ui('.spot').waitFor();
  }
  await send('Show the last seven days of workflow activity.');
  assert.equal(await page.locator('.period select').inputValue(), '7');
  assert.match(await ui('.command-outcome').textContent(), /last 7 days/);
  await send('Where is my latest invoice?');
  await page.waitForURL(url => url.hash === '#page=billing');
  const download = page.waitForEvent('download');
  await send('Download my latest invoice.');
  assert.match((await download).suggestedFilename(), /^INV-.*\.html$/);
  await page.goBack();
  assert.equal(await page.locator('.period select').inputValue(), '7');

  await ui('#silence-delay').press('ArrowRight');
  assert.equal(await ui('.debug-silence output').textContent(), '960 ms');
  await ui('.talk').click();
  await ui('.bar[data-state="listening"]').waitFor({ timeout: 30000 });
  await ui('.draft').filter({ hasText: /early train|to the coast/i }).waitFor({ timeout: 15000 });
  await ui('.finish').click();
  await ui('.bar[data-state="idle"]').waitFor();
  const voice = ui('.debug-command').filter({ hasText: /Voice/ }).first();
  await voice.locator('.command-stages [data-tone="asr"]').waitFor();
  await ui('.silence-reset').click();
  assert.equal(await ui('#silence-delay').inputValue(), '920');
  assert.equal(await voice.locator('.command-delay').textContent(), '960 ms delay');
  assert.match(await voice.locator('.command-total').textContent(), /\d+ ms$/);
  assert.equal(await ui('.debug-calls').textContent(), '0');
  assert.equal(await ui('.debug-total').textContent(), '$0.00');
  await ui('.debug-clear').click();
  assert.equal(await ui('.debug-command').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Offline navigation, actions and real speech recognition passed with zero external requests.');
} finally {
  await browser.close();
}
