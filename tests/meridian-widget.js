// Exercise the embedded bar without installing the extension or using a provider.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const home = new URL(process.env.MERIDIAN_URL || 'http://127.0.0.1:4175/');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve('public/sample.wav')],
});

try {
  const page = await browser.newPage({ permissions: ['microphone'], serviceWorkers: 'block' });
  const ui = selector => page.locator('#tiny-guide').locator(selector);
  const errors = [], downloads = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('websocket', () => errors.push('Unexpected WebSocket'));
  const upstream = 'https://dkaraush.github.io/tinyasr/';
  const assets = ['web/tinyasr-relaxed.wasm', 'web/tinyasr.wasm', 'models/en-ru-uk.tzf.gz', 'models/silero_vad.onnx.gz'];
  await page.context().route(/^https?:/, route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === home.origin && req.method() === 'GET' &&
        (req.resourceType() === 'document' || ['/meridian-bar.js', '/tiny-guide.js', '/tiny.svg'].includes(url.pathname))) return route.continue();
    const file = url.href.slice(upstream.length);
    if (!url.href.startsWith(upstream) || !assets.includes(file) || req.method() !== 'GET' || req.headers().referer) {
      errors.push('Unexpected request to ' + url.origin + url.pathname);
      return route.abort();
    }
    downloads.push(file);
    return route.fulfill({
      path: resolve('public', file.replace(/^web\//, '')),
      contentType: file.endsWith('.wasm') ? 'application/wasm' : 'application/gzip',
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });

  async function checkBar() {
    await ui('.bar[data-state=idle]').waitFor();
    assert.equal(await ui('.name').textContent(), 'Talk to Tiny');
  }
  async function ask(command, selector) {
    const before = page.url();
    await ui('.keyboard').click();
    await ui('.type input').fill(command);
    await ui('.type input').press('Enter');
    await ui('.spot').waitFor();
    await page.waitForFunction(selector => {
      const expected = document.querySelector(selector)?.getBoundingClientRect();
      const ring = document.querySelector('#tiny-guide').shadowRoot.querySelector('.spot').getBoundingClientRect();
      return expected?.width && Math.abs(ring.x - expected.x + 6) < 1 && Math.abs(ring.y - expected.y + 6) < 1 &&
        Math.abs(ring.width - expected.width - 12) < 1 && Math.abs(ring.height - expected.height - 12) < 1;
    }, selector);
    assert.equal(page.url(), before);
  }

  await page.goto(home.href);
  await checkBar();
  await ui('.prompts .choices button').filter({ hasText: 'search button' }).click();
  await ui('.status').filter({ hasText: /Highlighted “Search”/ }).waitFor();
  assert.equal(await ui('.read-story').isVisible(), false);
  await ask('Show me something about spacewalks', 'article a[href="/orbit"]');
  await ask('Find dental insurance', 'article [data-editable="headline"]');
  // A re-render between the highlight and confirmation must invalidate the link.
  await page.locator('article a:has([data-editable="headline"])').evaluate(a => a.href = '/roads');
  await ui('.read-story').click();
  await ui('.status').filter({ hasText: 'The page changed' }).waitFor();
  assert.equal(page.url(), home.href);
  await page.reload();
  await checkBar();
  const cars = 'article a[href="/roads"]';
  await ask('Find an article about cars', cars);
  await ui('.read-story').click();
  await page.waitForURL(new URL('/roads', home).href);
  await page.locator('article h1').filter({ hasText: 'Small electric cars' }).waitFor();
  await checkBar();
  await page.locator('article a[href="/"]').click();
  await page.waitForURL(new URL('/', home).href);
  await checkBar();
  await page.locator('footer a[href="/help"]').click();
  await page.waitForURL(new URL('/help', home).href);
  await ask('Version history', 'main a[href="/help/library/history"]');
  assert.deepEqual(downloads, []);
  assert.deepEqual(errors, []);

  // The actual worker checks the pinned bytes and decodes the fake mic.
  await ui('.talk').click();
  await ui('#local-models').waitFor();
  assert.deepEqual(downloads, []);
  await ui('[data-model=speech] .toggle').click();
  await ui('.bar[data-state=listening]').waitFor({ timeout: 60000 });
  await ui('.draft').filter({ hasText: /early train|to the coast/i }).waitFor({ timeout: 15000 });
  await ui('.cancel').click();
  await checkBar();
  assert.ok(downloads.some(file => file.endsWith('.wasm')));
  assert.ok(downloads.includes('models/en-ru-uk.tzf.gz') && downloads.includes('models/silero_vad.onnx.gz'));
  const count = downloads.length;
  await page.locator('.tiny-badge').click();
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  await page.waitForURL(new URL('/privacy', home).href);
  await page.getByRole('heading', { name: 'Tiny Assistant privacy policy' }).waitFor();
  assert.equal(await page.locator('script, #tiny-guide').count(), 0);
  assert.equal(downloads.length, count);
  for (const width of [320, 390, 1220]) {
    await page.setViewportSize({ width, height: 750 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  assert.deepEqual(errors, []);
  console.log('Meridian highlights, navigation, local speech and script-free privacy page passed.');
} finally {
  await browser.close();
}
