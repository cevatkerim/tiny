// Run after building Meridian and the Kev extension. Use a disposable profile
// per browser so real Cache Storage, workers and local speech can be exercised.
// The only substitutions are CDN origins (loopback) and the mic's input stream.
import assert from 'node:assert/strict';
import { fixtureMic } from './fixture-mic.js';
import { once } from 'node:events';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { firefox, webkit } from 'playwright-core';
import worker from '../dist/meridian-widget.mjs';
import { models, runtime } from '../engine/model-manifest.js';

const files = new Map([
  ['/fixture.wav', 'public/sample.wav'],
  ['/cdn/onnxruntime-web@' + runtime.version + '/dist/ort-wasm-simd-threaded.wasm',
    'dist/extension-kev/ort-wasm-simd-threaded.wasm'],
]);
for (const path of ['web/tinyasr.wasm', 'web/tinyasr-relaxed.wasm', 'models/en-ru-uk.tzf.gz', 'models/silero_vad.onnx.gz']) {
  files.set('/speech/' + path, 'public/' + path.replace(/^web\//, ''));
}
for (const [kind, { model, revision, files: hashes }] of Object.entries(models)) {
  const folder = kind === 'kev' ? 'models' : 'embeddings';
  for (const name of Object.keys(hashes)) {
    files.set('/hf/' + model + '/resolve/' + revision + '/' + name, 'dist/extension-kev/' + folder + '/' + model + '/' + name);
  }
}
for (const file of files.values()) statSync(file);
const downloads = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  const local = files.get(url.pathname);
  if (local) {
    if (url.pathname !== '/fixture.wav') downloads.push(url.pathname);
    res.writeHead(200, { 'Content-Length': statSync(local).size, 'Cache-Control': 'no-store' });
    return createReadStream(local).pipe(res);
  }
  const response = await worker.fetch(new Request(url));
  const headers = Object.fromEntries(response.headers);
  headers['content-security-policy'] = headers['content-security-policy'].replace(/connect-src [^;]+/, "connect-src 'self'");
  res.writeHead(response.status, headers);
  const content = await response.text();
  res.end(content.replaceAll('https://cdn.jsdelivr.net/npm/', origin + '/cdn/')
    .replaceAll('https://huggingface.co/', origin + '/hf/')
    .replaceAll('https://dkaraush.github.io/tinyasr/', origin + '/speech/'));
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;

async function check(engine) {
  downloads.length = 0;
  const context = await engine.launchPersistentContext('', {
    headless: true, executablePath: engine.executablePath(),
    ...(engine === firefox && { firefoxUserPrefs: { 'media.autoplay.default': 0 } }),
    viewport: { width: 1240, height: 820 },
  });
  const errors = [];
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.bringToFront();
    page.setDefaultTimeout(12000);
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', message => { if (message.type() === 'error') console.error(message.text().slice(0, 250)); });
    page.on('request', request => {
      if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) errors.push('Unexpected request');
    });
    const ui = selector => page.locator('#tiny-guide').locator(selector);
    await page.addInitScript(fixtureMic, engine === webkit);
    await page.goto(origin);
    await ui('.talk').waitFor();
    await ui('.keyboard').click();
    await ui('.type input').fill('Find dental insurance');
    await ui('.type input').press('Enter');
    await ui('.spot').waitFor();
    assert.match(await ui('.status').textContent(), /dental/i);
    await page.evaluate(() => window.scrollTo(0, 0));
    await ui('.handle').click();
    await ui('.talk').waitFor();
    assert.equal(downloads.length, 0);
    console.log(engine.name(), 'typing, highlighting and minimizing passed');
    await ui('.talk').click();
    await ui('#local-models').waitFor();
    assert.equal(downloads.length, 0);
    await ui('[data-model=speech] .toggle').click();
    await ui('.bar[data-state=listening]').waitFor({ timeout: 60000 }).catch(async error => {
      console.error(await ui('.bar').getAttribute('data-state'), await ui('.status').textContent(), downloads, errors);
      throw error;
    });
    await ui('.draft').filter({ hasText: /early train|to the coast/i }).waitFor({ timeout: 60000 });
    await ui('.cancel').click();
    assert.ok(downloads.some(p => p.endsWith('.tzf.gz')));
    console.log(engine.name(), 'speech consent and transcription passed');
    for (const kind of ['mini', 'kev']) {
      const row = ui('[data-model=' + kind + ']');
      await ui('.models').click();
      await row.locator('.toggle').click();
      await ui('[data-model=' + kind + ']:is([data-state=ready],[data-state=failed])').waitFor({ timeout: 180000 });
      assert.equal(await row.getAttribute('data-state'), 'ready', await row.textContent());
      await row.locator('.example').click();
      await ui('.bar[data-state=idle]').waitFor({ timeout: 100000 });
      console.log(engine.name(), kind, await ui('.status').textContent());
      assert.match(await ui('.status').textContent(), kind === 'mini' ? /dental insurance/ : /Search/);
      assert.match(await ui('.match-source').textContent(), kind === 'mini' ? /MiniLM/ : /Kev/);
    }
    assert.equal(new Set(downloads).size, downloads.length);
    downloads.length = 0;
    await page.reload();
    await ui('.models').click();
    for (const kind of ['mini', 'kev']) {
      await ui('[data-model=' + kind + '][data-state=ready]').waitFor({ timeout: 130000 });
    }
    assert.deepEqual(downloads, []);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'reload from cache passed');
  } finally { await context.close(); }
}

try {
  for (const engine of [firefox, webkit]) {
    if (process.argv[2] && process.argv[2] !== engine.name()) continue;
    try { await check(engine); }
    catch (error) {
      console.error(engine.name(), error);
      process.exitCode = 1;
    }
  }
} finally { server.close(); }
