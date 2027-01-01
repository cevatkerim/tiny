// Run against the built Orbit demo. The fake mic plays the bundled sample.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const url = process.env.WIDGET_URL || 'http://127.0.0.1:4173/widget/';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve('public/sample.wav')],
});

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const ui = selector => page.locator('#tiny-guide').locator(selector);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.context().grantPermissions(['microphone']);
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    const mic = devices.getUserMedia.bind(devices);
    window.tracks = [];
    devices.getUserMedia = async options => {
      const stream = await mic(options);
      window.tracks.push(...stream.getAudioTracks());
      return stream;
    };
  });

  // Serve the pinned upstream bytes with CORS. Chromium still validates
  // fetch integrity and runs the actual decoder, worklet and worker.
  const assets = ['web/tinyasr-relaxed.wasm', 'web/tinyasr.wasm', 'models/en-ru-uk.tzf.gz', 'models/silero_vad.onnx.gz'];
  const requests = [];
  await page.route('https://dkaraush.github.io/tinyasr/**', route => {
    const req = route.request();
    const file = new URL(req.url()).pathname.slice('/tinyasr/'.length);
    if (!assets.includes(file) || req.method() !== 'GET' || req.headers().referer) {
      errors.push('Unexpected request to ' + req.url());
      return route.abort();
    }
    requests.push(file);
    return route.fulfill({
      path: resolve('public', file.replace(/^web\//, '')),
      contentType: file.endsWith('.wasm') ? 'application/wasm' : 'application/gzip',
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });

  async function open() {
    await ui('.dock:visible, .panel:visible').first().waitFor();
    if (!await ui('.panel').isVisible()) await ui('.launch').click();
    await ui('.panel').waitFor();
  }
  async function checkSpot(id) {
    await ui('.spot').waitFor();
    await page.waitForFunction(id => {
      const target = document.querySelector('[data-guide="' + id + '"]').getBoundingClientRect();
      const spot = document.querySelector('#tiny-guide').shadowRoot.querySelector('.spot').getBoundingClientRect();
      return target.width > 0 && target.height > 0 && spot.left <= target.left && spot.right >= target.right &&
        spot.top <= target.top && spot.bottom >= target.bottom && spot.width < target.width + 50;
    }, id);
  }
  async function send(question) {
    await open();
    await ui('input').fill(question);
    await ui('.send').click();
  }
  async function go(destination, id) {
    await Promise.all([
      page.waitForURL(link => link.searchParams.get('page') === destination),
      ui('.go').click(),
    ]);
    await checkSpot(id);
  }

  // Intercept the whole provider origin before loading the demo. No real
  // credentials or paid requests, even for an unexpected provider endpoint.
  const calls = [];
  let payload;
  await page.route('https://openrouter.ai/**', route => {
    const req = route.request();
    const call = req.method() + ' ' + new URL(req.url()).pathname;
    calls.push(call);
    if (call === 'GET /api/v1/key') return route.fulfill({ json: { data: { label: 'Fixture' } } });
    if (call !== 'POST /api/v1/decisions') return route.abort();
    payload = req.postDataJSON();
    return route.fulfill({ json: { answers: { destination: {
      type: 'choice', choice: 'option_1', confidence: 0.99,
      probabilities: { none: 0.01, option_1: 0.99, option_2: 0, option_3: 0 },
    } } } });
  });

  await page.goto(url);
  await open();
  assert.equal(requests.length, 0);
  await ui('.mic').click();
  await ui('.mic').filter({ hasText: /Stop/i }).waitFor({ timeout: 60000 });
  await ui('.tip').filter({ hasText: /early train|to the coast/i }).waitFor();
  assert.equal(await ui('.message.user').count(), 0);
  await ui('.mic').click();
  await ui('.message.user').waitFor();
  assert.match(await ui('.message.user').innerText(), /early train|to the coast/i);
  assert.match(await ui('.tip').innerText(), /Listening to draft .*Stop to reply .* ms/);
  assert.deepEqual(await page.evaluate(() => tracks.map(t => t.readyState)), ['ended']);
  const loads = requests.length;
  assert.ok(loads >= 3);

  await ui('.close').click();
  await ui('.launch').waitFor();
  await page.reload();
  await open();
  assert.equal(await ui('.message.user').count(), 1);
  assert.equal(await page.evaluate(() => tracks.length), 0);
  await ui('.reset').click();
  assert.equal(await ui('.message.user').count(), 0);

  await send('Where is my latest invoice?');
  await go('billing', 'download-invoice');
  const count = await ui('.message').count();
  assert.ok(count >= 2);
  await page.reload();
  await checkSpot('download-invoice');
  assert.equal(await ui('.message').count(), count);
  await send('How do I invite a teammate?');
  await go('team', 'invite-member');
  assert.equal(await page.evaluate(() => tracks.length), 0);
  assert.equal(requests.length, loads);
  assert.deepEqual(calls, []);

  const fakeKey = 'sk-or-v1-' + 'playwright-fixture';
  const question = 'I need a copy for my accountant';
  await open();
  await ui('.settings').click();
  await page.selectOption('#matching select', 'typesafe/jev-1.16');
  await page.fill('#matching input', fakeKey);
  await page.click('#matching [type=submit]');
  await page.locator('#matching').waitFor({ state: 'hidden' });
  await send('Can I export my usage?');
  await ui('.go').filter({ hasText: /Usage/ }).waitFor();
  assert.deepEqual(calls, ['GET /api/v1/key']);
  await send(question);
  await ui('.go').filter({ hasText: /Billing/ }).waitFor();
  assert.equal(payload.model, 'typesafe/jev-1.16');
  assert.deepEqual(JSON.parse(payload.state), { query: question });
  assert.doesNotMatch(JSON.stringify(payload), /sk-or-|How do I invite|Where is my latest|Can I export/);
  assert.ok(!await page.evaluate(key => JSON.stringify([localStorage, sessionStorage]).includes(key), fakeKey));
  await go('billing', 'download-invoice');
  await page.reload();
  await checkSpot('download-invoice');
  await send(question);
  await ui('.choices button').nth(2).waitFor();
  assert.equal(await ui('.choices button').count(), 3);
  assert.deepEqual(calls, ['GET /api/v1/key', 'POST /api/v1/decisions']);
  assert.deepEqual(errors, []);
  console.log('Widget voice, reset, navigation, highlights, reload and simulated AI matching passed');
} finally {
  await browser.close();
}
