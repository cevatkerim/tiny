// Run against the local production preview. Only synthetic browser credentials
// and intercepted OpenRouter requests are used. No billable calls are allowed.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const origin = 'http://127.0.0.1:4173';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve('public/sample.wav')],
});
const key = 'sk-or-v1-local-preview-test';
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [], turns = [];
  let checks = 0;
  page.on('pageerror', e => errors.push(e.message));
  await page.context().grantPermissions(['microphone']);
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) {
      assert.ok(!req.headers().authorization && !req.url().includes(key));
      return route.continue();
    }
    if (url.origin !== 'https://openrouter.ai' || req.headers().authorization !== 'Bearer ' + key) {
      errors.push('Unexpected request');
      return route.abort();
    }
    if (url.pathname === '/api/v1/key') {
      checks++;
      return route.fulfill({ status: checks === 1 ? 401 : 200, json: { data: {} } });
    }
    if (url.pathname !== '/api/v1/chat/completions') return route.abort();
    const body = req.postDataJSON();
    assert.equal(body.model, 'mistralai/mistral-5-nano');
    assert.equal(body.stream, true);
    assert.ok(!JSON.stringify(body).includes(key));
    assert.deepEqual(Object.keys(body.messages.at(-1)), ['role', 'content']);
    turns.push(body.messages.at(-1).content);
    const reply = ['Local ', 'test reply.'].map(content => 'data: ' + JSON.stringify({
      choices: [{ index: 0, delta: { content } }],
    }) + '\n\n').join('') + 'data: [DONE]\n\n';
    await route.fulfill({ contentType: 'text/event-stream', body: reply });
  });
  const shot = async name => {
    if (process.env.SHOTS) await page.screenshot({path: process.env.SHOTS + '/' + name + '.png',fullPage:true});
  };
  await page.goto(origin);
  await page.waitForSelector('#record:enabled');
  await page.click('#assistant');
  await page.waitForSelector('#or-realtime:enabled', { state: 'attached' });
  await shot('openrouter-settings');
  await page.selectOption('#ai-model', 'openai/gpt-realtime-2.1-mini');
  assert.match(await page.innerText('#ai-info'), /alpha access/);
  await page.selectOption('#ai-model', 'mistralai/mistral-5-nano');
  await page.fill('#ai-key', key);
  await page.click('#ai-toggle');
  await page.waitForSelector('#ai-error');
  assert.match(await page.innerText('#ai-error'),/rejected/);
  await page.click('#ai-toggle');
  await page.waitForSelector('#assistant[aria-pressed=true]');
  assert.equal(await page.inputValue('#ai-key'), '');
  assert.equal(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])), '[{},{}]');
  await page.click('#record');
  await page.waitForSelector('#draft:not(:empty)');
  assert.deepEqual(turns, []);
  assert.match(await page.textContent('#draft-time'), /ms| s/);
  await page.waitForSelector('#response-time:not(:empty)');
  assert.ok(turns.length);
  assert.match(await page.innerText('#reply-list'), /Local test reply/);
  await shot('openrouter-recording');
  await page.click('#stop');
  await page.waitForSelector('[data-mode=complete]');
  await page.waitForFunction(() => document.getElementById('reply-status').textContent === '');
  console.log('Fake mic timing:', await page.innerText('#asr-timing'));
  assert.equal(turns.join(' '), await page.textContent('#result'));
  await page.setViewportSize({width: 375, height: 840});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),375);
  await shot('openrouter-mobile');
  await page.click('#assistant');
  await page.click('#ai-disable');
  assert.equal(await page.getAttribute('#assistant','aria-pressed'),'false');
  await page.click('#assistant');
  assert.match(await page.getAttribute('#ai-key', 'placeholder'), /^sk-or/);
  await shot('openrouter-mobile-settings');
  assert.deepEqual(errors, []);
  console.log('OpenRouter browser checks passed with intercepted responses.');
} finally {
  await browser.close();
}
