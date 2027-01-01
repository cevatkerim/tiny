// Optional, after npm run package:kev and npm run build:meridian.
// Chromium loads the real worker, verifies the pinned files and runs both models.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import meridian from '../dist/meridian-widget.mjs';

const origin = 'https://meridian.test';
const home = origin + '/?debug=1';
const files = new Map();
const wasm = 'ort-wasm-simd-threaded.wasm';
const ort = '1.31.0-dev.20260914-8d85527a0';
files.set(`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort}/dist/${wasm}`, wasm);
function model(folder, name, revision, weights) {
  for (const file of ['config.json', 'tokenizer.json', 'tokenizer_config.json', ...weights]) {
    files.set(`https://huggingface.co/${name}/resolve/${revision}/${file}`, `${folder}/${name}/${file}`);
  }
}
model('embeddings', 'Xenova/all-MiniLM-L6-v2', '751bff37182d3f1213fa05d7196b954e230abad9',
  ['onnx/model_quantized.onnx']);
model('models', 'arbazsiddiqui/kev-0.6b-browser-use-ONNX', 'e5a27a360cc42c8bebce3bfd62a8c15edf48c324',
  ['onnx/model_q4f16.onnx', 'onnx/model_q4f16.onnx_data']);

// Stream the weights instead of sending a 462 MB base64 string over DevTools.
const paths = new Map([...files.values()].map(file => ['/' + file, 'dist/extension-kev/' + file]));
for (const path of paths.values()) statSync(path);
const cors = { 'Access-Control-Allow-Origin': '*' };
const server = createServer((req, res) => {
  const file = paths.get(req.url);
  if (!file || req.method !== 'GET') return res.writeHead(404).end();
  res.writeHead(200, { ...cors, 'Content-Length': statSync(file).size });
  createReadStream(file).pipe(res);
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const local = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await context.grantPermissions(['local-network-access'], { origin });
  const errors = [], downloads = [], navigations = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('framenavigated', frame => navigations.push(frame.url()));
  await context.routeWebSocket('**/*', socket => { errors.push(socket.url()); return socket.close(); });
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (req.method() === 'GET') {
      if (url.origin === origin) {
        const response = await meridian.fetch(new Request(url));
        const headers = Object.fromEntries(response.headers);
        // Only the test worker may follow the local fixture redirects.
        if (url.pathname === '/tiny-models.js') {
          headers['content-security-policy'] = headers['content-security-policy'].replace('connect-src ', 'connect-src ' + local + ' ');
        }
        return route.fulfill({ status: response.status, headers, body: await response.text() });
      }
      const file = files.get(url.href);
      if (file && !req.headers().referer && !req.headers().authorization) {
        downloads.push(url.href);
        return route.fulfill({ status: 302, headers: { ...cors, Location: local + '/' + file } });
      }
    }
    errors.push(req.method() + ' ' + url.href);
    return route.abort();
  });

  const ui = selector => page.locator('#tiny-guide').locator(selector);
  const dialog = ui('#local-models');
  await page.goto(home);
  await ui('.models').click();
  await dialog.waitFor();
  assert.match(await dialog.locator('[data-model=speech]').textContent(), /36 MB download/);
  assert.match(await dialog.locator('[data-model=mini]').textContent(), /38 MB download/);
  assert.equal(downloads.length, 0);
  // Cancel in the same task so the worker cannot start any network requests.
  const mini = dialog.locator('[data-model=mini]');
  await mini.locator('.toggle').evaluate(button => { button.click(); button.click(); });
  assert.equal(await mini.getAttribute('data-state'), 'off');
  await dialog.evaluate(dialog => {
    window.progress = [];
    new MutationObserver(records => {
      for (const { target } of records) {
        const value = target.getAttribute('value');
        if (value) window.progress.push(Number(value));
      }
    }).observe(dialog, { attributes: true, attributeFilter: ['value'], subtree: true });
  });
  for (const kind of ['mini', 'kev']) {
    const row = dialog.locator('[data-model=' + kind + ']');
    assert.equal(await row.getAttribute('data-state'), 'off');
    await row.locator('.toggle').click();
    await dialog.locator('[data-model=' + kind + ']:is([data-state=ready],[data-state=failed])')
      .waitFor({ timeout: 150000 });
    assert.equal(await row.getAttribute('data-state'), 'ready', JSON.stringify(errors));
  }
  assert.deepEqual(downloads.sort(), [...files.keys()].sort());
  const progress = await page.evaluate(() => window.progress);
  assert.ok(progress.includes(1) && progress.every(value => value >= 0 && value <= 1));
  await dialog.locator('.done').click();
  await page.evaluate(() => {
    window.pageClicks = 0;
    document.addEventListener('click', event => {
      if (event.target.closest('article a,header button')) window.pageClicks++;
    }, true);
  });

  async function ask(text, selector, tone, expected) {
    await ui('.keyboard').click();
    await ui('.type input').fill(text);
    await ui('.type input').press('Enter');
    await ui('.bar[data-state=idle]').waitFor({ timeout: 95000 });
    const recent = ui('.debug-command').first();
    assert.equal(await recent.locator('.command-text').textContent(), text);
    const note = await recent.locator('.command-note').textContent();
    console.log(text, note);
    assert.match(note, expected);
    assert.ok(await recent.locator('.command-stages [data-tone=' + tone + ']').count());
    assert.equal(await ui('.debug-calls').textContent(), '0');
    await ui('.spot').waitFor();
    const ring = await ui('.spot').boundingBox();
    const target = await page.locator(selector).boundingBox();
    assert.ok(target && Math.abs(target.x - 6 - ring.x) < 1 && Math.abs(target.y - 6 - ring.y) < 1 &&
      Math.abs(target.width + 12 - ring.width) < 1 && Math.abs(target.height + 12 - ring.height) < 1);
    assert.equal(await page.evaluate(() => window.pageClicks), 0);
    assert.deepEqual(navigations, [home]);
  }
  await ask('Paying for teeth treatment', 'article [data-editable=headline]', 'embed', /cosine similarity/i);
  await ask('I want to look up keywords', 'header button[popovertarget=topics]', 'device', /Kev evaluated 3 labels.*Selected target/);
  assert.ok(await page.locator('#topics').isHidden());

  downloads.length = 0;
  // A new visit can use stored files but doesn't inherit model choices.
  const visit = await context.newPage();
  await visit.goto(home);
  await visit.locator('#tiny-guide .models').click();
  for (const kind of ['mini', 'kev']) {
    const row = visit.locator('#tiny-guide [data-model=' + kind + '][data-cached=true][data-state=off]');
    await row.waitFor();
    assert.match(await row.innerText(), /Turn on\s+Saved in this browser/);
  }
  await visit.close();
  await page.reload();
  await ui('.models').click();
  for (const kind of ['mini', 'kev']) {
    const row = dialog.locator('[data-model=' + kind + ']');
    await dialog.locator('[data-model=' + kind + ']:is([data-state=ready],[data-state=failed],[data-state=missing])').waitFor({ timeout: 95000 });
    assert.equal(await row.getAttribute('data-state'), 'ready', await row.textContent());
    await row.locator('.example').waitFor();
  }
  assert.equal(downloads.length, 0);
  console.log('Both models restored after reload without another download.');
  if (process.argv.includes('--screenshot')) {
    await dialog.screenshot({ path: 'docs/images/meridian-models.png' });
  }
  const help = origin + '/help';
  await page.goto(help);
  for (const [kind, expected] of [['mini', /Offline editing/], ['kev', /Roles and permissions/]]) {
    await ui('.models').click();
    const example = dialog.locator('[data-model=' + kind + '] .example');
    await example.click({ timeout: 95000 });
    await ui('.bar[data-state=idle]').waitFor({ timeout: 95000 });
    assert.match(await ui('.status').textContent(), expected);
    assert.match(await ui('.match-source').textContent(), kind === 'mini' ? /MiniLM/ : /Kev/);
    assert.equal(page.url(), help);
  }
  assert.equal(downloads.length, 0);
  console.log('Both examples worked on Studio Help using the cached models.');
  assert.ok(await page.evaluate(() => caches.has('tiny-assistant-models-v1')));
  // Evict one part of the large weights file. An incomplete cache should
  // never trigger a background download or prevent MiniLM from loading.
  assert.ok(await page.evaluate(async () => {
    const cache = await caches.open('tiny-assistant-models-v1');
    return cache.delete((await cache.keys()).find(req => req.url.endsWith('/1')));
  }));
  await page.reload();
  await ui('.models').click();
  await dialog.locator('[data-model=kev][data-state=missing]').waitFor();
  await dialog.locator('[data-model=mini][data-state=ready]').waitFor();
  assert.equal(downloads.length, 0);
  await dialog.locator('.clear-models').click();
  await dialog.locator('.storage-result').filter({ hasText: 'Cleared saved models' }).waitFor();
  assert.equal(await dialog.locator('[data-model][data-state=off]').count(), 3);
  assert.equal(await page.evaluate(() => caches.has('tiny-assistant-models-v1')), false);
  assert.deepEqual(errors, []);
  console.log('MiniLM and Kev highlighted the intended targets locally. Model cache cleared.');
} finally {
  await browser?.close();
  server.close();
}
