// Run against the built widget demo. The fake mic plays the bundled sample.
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

  // Serve the pinned upstream bytes with CORS. The worker still verifies
  // model integrity and runs the actual decoder and worklet.
  const assets = ['web/tinyasr-relaxed.wasm', 'web/tinyasr.wasm', 'models/en-ru-uk.tzf.gz', 'models/silero_vad.onnx.gz'];
  const requests = [];
  // Hold the first download so cancellation doesn't race the local fixture.
  const download = Promise.withResolvers();
  await page.route('https://dkaraush.github.io/tinyasr/**', async route => {
    const req = route.request();
    const file = new URL(req.url()).pathname.slice('/tinyasr/'.length);
    if (!assets.includes(file) || req.method() !== 'GET' || req.headers().referer) {
      errors.push('Unexpected request to ' + req.url());
      return route.abort();
    }
    requests.push(file);
    if (file === 'models/en-ru-uk.tzf.gz') await download.promise;
    return route.fulfill({
      path: resolve('public', file.replace(/^web\//, '')),
      contentType: file.endsWith('.wasm') ? 'application/wasm' : 'application/gzip',
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });

  async function checkChoices() {
    await ui('.choices button').nth(3).waitFor();
    assert.ok(await ui('.choices button').count() >= 4);
  }
  const targets = {
    'workflow-activity': '.chart h2',
    'invite-member': '#workspace > .actions > button',
    'download-invoice': 'tbody tr:first-child .download',
    'export-usage': '#workspace > .actions > button',
  };
  async function checkSpot(id) {
    await page.locator(targets[id]).waitFor();
    await ui('.spot').waitFor();
    await page.waitForFunction(selector => {
      const target = document.querySelector(selector).getBoundingClientRect();
      const spot = document.querySelector('#tiny-guide').shadowRoot.querySelector('.spot').getBoundingClientRect();
      return target.width > 0 && target.height > 0 && spot.left <= target.left && spot.right >= target.right &&
        spot.top <= target.top && spot.bottom >= target.bottom && spot.width < target.width + 50;
    }, targets[id]);
  }
  async function send(question) {
    await ui('.keyboard').click();
    await ui('.bar[data-state="typing"]').waitFor();
    await ui('.type input').fill(question);
    await ui('.type input').press('Enter');
  }
  async function checkPage(destination, id) {
    await page.waitForURL(link => link.searchParams.get('page') === destination);
    await checkSpot(id);
  }

  // Intercept the whole provider origin before loading the demo. No real
  // credentials or paid requests, even for an unexpected provider endpoint.
  const calls = [];
  const payloads = [];
  await page.route('https://openrouter.ai/**', route => {
    const req = route.request();
    const call = req.method() + ' ' + new URL(req.url()).pathname;
    calls.push(call);
    if (call === 'GET /api/v1/key') return route.fulfill({ json: { data: { label: 'Fixture' } } });
    const payload = req.postDataJSON();
    payloads.push(payload);
    if (call === 'POST /api/v1/chat/completions') {
      const { options } = JSON.parse(payload.messages[1].content);
      const destination = Object.keys(options).find(token => options[token].includes('Download latest invoice'));
      return route.fulfill({ json: { choices: [{
        finish_reason: 'tool_calls', message: { tool_calls: [{ type: 'function', function: {
          name: 'select_destination', arguments: JSON.stringify({destination}),
        } }] },
      }] } });
    }
    if (call !== 'POST /api/v1/decisions') return route.abort();
    const options = payload.questions.destination.criteria;
    const tokens = Object.keys(options);
    const choice = tokens.find(token => options[token] === 'Navigation · Billing') || 'none';
    const probabilities = Object.fromEntries(tokens.map(k => [k, k === choice ? 1 : 0]));
    return route.fulfill({ json: { answers: { destination: {
      type: 'choice', choice, confidence: 1, probabilities,
    } } } });
  });

  await page.goto(url);
  await ui('.bar[data-state="idle"]').waitFor();
  assert.equal(requests.length, 0);
  await ui('.talk').click();
  const speech = ui('[data-model=speech]');
  await speech.waitFor();
  assert.match(await speech.textContent(), /36 MB download/);
  assert.equal(requests.length, 0);
  await speech.locator('.toggle').click();
  await ui('.bar[data-state="loading"]').waitFor();
  await ui('[role=progressbar]').waitFor();
  await ui('.cancel').click();
  await ui('.bar[data-state="idle"]').waitFor();
  download.resolve();
  assert.equal(await page.evaluate(() => tracks.length), 0);

  // Each recording uses the delay selected before the mic was opened.
  await ui('.debug-toggle').click();
  const slider = ui('#silence-delay');
  await slider.press('End');
  await ui('.talk').click();
  await speech.locator('.toggle').click();
  await ui('.bar[data-state="listening"]').waitFor({ timeout: 60000 });
  await ui('#silence-hint').waitFor();
  await slider.press('Home');
  await ui('.debug-close').click();
  await ui('.draft').filter({ hasText: /early train|to the coast/i }).waitFor();
  await ui('.finish').click();
  await checkChoices();
  const recent = ui('.debug-command').first();
  assert.equal(await slider.inputValue(), '120');
  assert.equal(await recent.locator('.command-delay').textContent(), '2,000 ms delay');
  assert.match(await recent.locator('[data-tone="pause"]').last().textContent(), /manual stop/);
  assert.match(await recent.locator('.command-meta').textContent(), /Voice.*Local/);
  assert.equal(await recent.locator('.command-label').textContent(), 'Speech end → result');
  assert.match(await recent.locator('.command-total').textContent(), /^≈[\d,]+ ms$/);
  assert.match(await recent.locator('.command-note').textContent(), /TinyASR ran for [\d,]+ ms/);
  assert.deepEqual(await recent.locator('.command-stages div').evaluateAll(rows => rows.map(row => row.dataset.tone)),
    ['pause', 'asr', 'page']);
  assert.equal(await recent.locator('.command-cost').textContent(), '$0.00');
  assert.deepEqual(await page.evaluate(() => tracks.map(t => t.readyState)), ['ended']);
  const loads = requests.length;
  assert.ok(loads >= 3);

  // TinyASR sometimes separates compound words in spoken commands.
  await send('Show the last seven days of work flow activity.');
  await checkSpot('workflow-activity');
  assert.equal(await page.locator('.period select').inputValue(), '7');
  await page.reload();
  await checkSpot('workflow-activity');
  await ui('.models').click();
  await ui('[data-model=speech][data-cached=true][data-state=ready]').waitFor();
  await speech.locator('.toggle').click();
  await ui('[data-model=speech][data-cached=true][data-state=off]').waitFor();
  assert.match(await speech.textContent(), /Use & talk/);
  await ui('#local-models .done').click();
  assert.equal(await page.locator('.period select').inputValue(), '7');
  const downloads = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await send('Where is my latest invoice?');
  await checkPage('billing', 'download-invoice');
  assert.deepEqual(downloads, []);
  await send('Do not download the invoice.');
  assert.match(await ui('.status').textContent(), /Cancelled/);
  const downloaded = page.waitForEvent('download');
  await send('Download my latest invoice.');
  await downloaded;
  assert.equal(downloads.length, 1);
  await page.reload();
  await checkSpot('download-invoice');
  assert.equal(downloads.length, 1);
  assert.equal(await page.evaluate(() => tracks.length), 0);
  await send('How do I invite a teammate?');
  await checkPage('team', 'invite-member');
  assert.equal(await page.locator('#workspace dialog').isVisible(), false);
  await send('Invite a team mate.');
  await page.locator('#workspace dialog').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => tracks.length), 0);
  assert.equal(requests.length, loads);
  assert.deepEqual(calls, []);

  await send('Can I export my usage?');
  await checkPage('usage', 'export-usage');
  assert.equal(downloads.length, 1);
  const fakeKey = 'sk-or-v1-' + 'playwright-fixture';
  const question = 'I need a copy for my accountant';
  await ui('.settings').click();
  await page.selectOption('#matching select', 'cascade');
  await page.fill('#matching input', fakeKey);
  await page.click('#matching [type=submit]');
  await page.locator('#matching').waitFor({ state: 'hidden' });
  assert.deepEqual(calls, ['GET /api/v1/key']);
  await send(question);
  await checkPage('billing', 'download-invoice');
  assert.deepEqual(payloads.map(p => p.model), ['typesafe/jev-1.16', 'typesafe/jev-1.16', 'mistralai/mistral-5-nano']);
  assert.equal(await recent.locator('.command-text').textContent(), question);
  assert.equal(await recent.locator('.debug-entry').count(), 3);
  assert.match(await recent.locator('.command-stages').textContent(), /Jev 1\.16 × 2.*Mistral 5 Nano/s);
  assert.equal(await recent.locator('.command-label').textContent(), 'Submit → action');
  assert.equal(await recent.locator('.command-cost').textContent(), 'Not reported');
  assert.deepEqual(JSON.parse(payloads[0].state), { query: question });
  assert.doesNotMatch(JSON.stringify(payloads), /sk-or-|How do I invite|Where is my latest|Can I export|page=|Atlas Studio|Alex Morgan|\$96/);
  assert.equal(downloads.length, 1);
  assert.ok(!await page.evaluate(key => JSON.stringify([localStorage, sessionStorage]).includes(key), fakeKey));
  await page.reload();
  await checkSpot('download-invoice');
  assert.equal(await ui('.debug-command').count(), 0);
  await send(question);
  await checkChoices();
  assert.deepEqual(calls, ['GET /api/v1/key', 'POST /api/v1/decisions', 'POST /api/v1/decisions', 'POST /api/v1/chat/completions']);

  // Even a full set of keys must pass integrity checks before opening the
  // microphone. A repair download requires a separate click.
  await ui('.talk').click();
  await ui('[data-model=speech][data-cached=true][data-state=off]').waitFor();
  await page.evaluate(async () => {
    const cache = await caches.open('tiny-assistant-models-v1');
    const [key] = await cache.keys();
    await cache.put(key, new Response('damaged'));
  });
  await speech.locator('.toggle').click();
  await ui('.status').filter({ hasText: 'Speech files unavailable' }).waitFor();
  await ui('.talk').click();
  await ui('[data-model=speech][data-cached=false][data-state=failed]').waitFor();
  assert.match(await speech.textContent(), /Download & talk/);
  assert.equal(requests.length, loads);
  assert.equal(await page.evaluate(() => tracks.length), 0);

  await page.addInitScript(() => Object.defineProperty(window, 'caches', {
    get() { throw new DOMException('Denied', 'SecurityError'); },
  }));
  await page.reload();
  await ui('.talk').click();
  await ui('.storage-result').filter({ hasText: 'Storage unavailable' }).waitFor();
  assert.equal(requests.length, loads);
  await ui('#local-models .done').click();
  await send('Where is my latest invoice?');
  await checkSpot('download-invoice');
  assert.deepEqual(errors, []);
  console.log('Voice bar cancellation, transcription, navigation, highlights, reload and simulated AI matching passed');
} finally {
  await browser.close();
}
