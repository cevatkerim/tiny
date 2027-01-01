// Run npm run portable first. Tests never need API keys, a real mic or a network.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { chromium } from 'playwright-core';

const server = createServer((req, res) => {
  const file = resolve('dist', req.url === '/' ? 'index.html' : '.' + req.url);
  if (!file.startsWith(resolve('dist') + '/')) return res.writeHead(404).end();
  const path = req.url === '/portable' ? 'portable/TinyASR.html' : file;
  if (!existsSync(path)) return res.writeHead(404).end();
  const types = {
    '.svg': 'image/svg+xml', '.css': 'text/css', '.js': 'application/javascript',
    '.html': 'text/html', '.wav': 'audio/wav', '.wasm': 'application/wasm',
  };
  res.setHeader('content-type', types[extname(path)] || 'application/octet-stream');
  createReadStream(path).pipe(res);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve('public/sample.wav')],
});
const errors = [];
const requests = [];

async function visit(path = '/') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', req => {
    if (req.url().startsWith('blob:') || req.url().startsWith('data:')) return;
    if (!req.url().startsWith(origin) || req.method() !== 'GET') errors.push(req.url());
    requests.push(req.url());
  });
  const start = performance.now();
  await page.goto(origin + path);
  await page.waitForSelector('#record:enabled');
  console.log(path, 'local startup ms', Math.round(performance.now() - start));
  return page;
}

try {
  const p = await visit();
  await p.context().grantPermissions(['clipboard-write', 'clipboard-read']);
  await p.evaluate(() => {
    const status = document.getElementById('status');
    new MutationObserver(() => {
      if (status.dataset.mode === 'stopping') window.stopTime = performance.now();
      if (status.dataset.mode === 'complete') window.finishedTime = performance.now();
    }).observe(status, { attributes: true });
  });
  await p.click('#sample');
  const start = performance.now();
  await p.waitForSelector('#draft:not(:empty)');
  console.log('First draft ms', Math.round(performance.now() - start), await p.innerText('#draft'));
  await p.waitForSelector('#committed:not(:empty)');
  console.log('First commit ms', Math.round(performance.now() - start), await p.innerText('#committed'));
  await p.waitForSelector('[data-mode="complete"]');
  console.log('Finalization ms', await p.evaluate(() => Math.round(window.finishedTime - window.stopTime)));
  const result = await p.innerText('#result');
  console.log(result);
  assert.match(result, /early train.*red lighthouse.*bay/i);
  assert.equal(await p.innerText('#timer'), '00:00:15');
  assert.equal(await p.innerText('#draft'), '');
  await p.click('#copy');
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), result);
  for (const format of ['txt', 'srt', 'vtt']) {
    await p.click('#export');
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('[data-format=' + format + ']')]);
    assert.ok(download.suggestedFilename().endsWith('.' + format));
    const text = readFileSync(await download.path(), 'utf8');
    assert.match(text, /lighthouse/);
    if (format !== 'txt') assert.match(text, /00:00:0\d[.,]\d{3} --> /);
  }
  await p.click('#history');
  await p.click('#session-list button');
  await p.click('#clear');
  await p.click('#confirm');
  assert.equal(await p.innerText('#count'), '0 words');
  await p.click('#history');
  assert.equal(await p.locator('#session-list button').count(), 0);
  await p.keyboard.press('Escape');
  await p.click('#sample');
  await p.waitForSelector('[data-mode="sample"]');
  await p.click('#pause');
  await p.waitForSelector('[data-mode="paused"]');
  await p.click('#stop');
  await p.waitForSelector('[data-mode="complete"]');
  await p.click('#theme');
  await p.setViewportSize({ width: 360, height: 790 });
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);
  await p.selectOption('#language', 'uk');
  assert.equal(await p.innerText('#language-label'), 'Ukrainian');
  await p.selectOption('#language', 'en');
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'));
  });
  await p.click('#record');
  await p.waitForSelector('#notice:visible');
  assert.match(await p.innerText('#notice'), /denied/);
  assert.equal(await p.isEnabled('#sample'), true);
  await p.close();
  assert.ok(requests.every(path => !path.includes('/api/')));

  // The standalone HTML page must run without loading any other files.
  requests.length = 0;
  const local = await visit('/portable');
  await local.context().grantPermissions(['microphone']);
  await local.click('#record');
  await local.waitForSelector('#draft:not(:empty)');
  await local.click('#pause');
  await local.waitForSelector('[data-mode="paused"]');
  const pausedTime = await local.innerText('#timer');
  await local.waitForTimeout(1200);
  assert.equal(await local.innerText('#timer'), pausedTime);
  await local.click('#pause');
  await local.waitForSelector('[data-mode="recording"]');
  await local.waitForTimeout(2500);
  await local.click('#stop');
  await local.waitForSelector('[data-mode="complete"]');
  console.log('Fake mic with pause:', await local.innerText('#result'));
  assert.ok((await local.innerText('#result')).length > 2);
  assert.deepEqual(requests, [origin + '/portable']);
  await local.close();

  // A mock WebSocket at the browser boundary. No providers contacted.
  const ai = await visit();
  await ai.route('**/api/assistant', route => route.fulfill({ json: { enabled: true, tools: true } }));
  const turns = [];
  await ai.routeWebSocket('**/api/assistant', ws => {
    const send = data => ws.send(JSON.stringify(data));
    ws.onMessage(text => {
      turns.push(text);
      send({ type: 'thinking' });
      send({ type: 'delta', text: 'Example ' });
      send({ type: 'delta', text: 'reply' });
      send({ type: 'done' });
    });
    send({ type: 'ready' });
  });
  await ai.click('#assistant');
  await ai.click('#ai-toggle');
  await ai.click('#sample');
  await ai.waitForSelector('#draft:not(:empty)');
  assert.deepEqual(turns, []);
  await ai.waitForSelector('#reply-list p');
  await ai.click('#stop');
  await ai.waitForSelector('[data-mode="complete"]');
  await ai.waitForFunction(() => document.querySelector('#reply-status').textContent === '');
  assert.equal(turns.join(' '), await ai.innerText('#result'));
  assert.match(await ai.innerText('#reply-list'), /Example reply/);
  console.log('Simulated assistant received only committed text:', turns);
  assert.deepEqual(errors, []);
  console.log('Browser checks passed');
} finally {
  await browser.close();
  server.close();
}
