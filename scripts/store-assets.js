// After npm run package:extension, run node scripts/store-assets.js.
// The extension fixture serves the Standard build and simulates Chrome grants.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { assistantUI } from '../tests/assistant-ui.js';
import { fixture } from '../tests/extension-fixture.js';
import meridian from '../examples/reading-room.mjs';

const dist = 'dist/extension/';
const out = 'docs/store/assets/';
const home = 'https://tiny-guide-reading-room.k-324.workers.dev';
const viewport = { width: 1280, height: 800 };
const manifest = JSON.parse(await readFile(dist + 'manifest.json'));
assert.equal(manifest.name, 'Tiny Assistant');
assert.equal(manifest.version, JSON.parse(await readFile('extension/manifest.json')).version, 'Rebuild Standard first');
assert.ok(!process.env.EXTENSION_DIR || process.env.EXTENSION_DIR === 'dist/extension', 'Use the Standard build');
await mkdir(out, { recursive: true });

async function check(file, { width, height }) {
  const png = await readFile(out + file);
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), width);
  assert.equal(png.readUInt32BE(20), height);
  if (width > 128) assert.equal(png[25], 2, 'Expected opaque RGB artwork');
  console.log(file, width, '×', height);
}

async function capture(page, file) {
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ animations: 'disabled', caret: 'hide', path: file && out + file });
  if (file) await check(file, page.viewportSize());
  return 'data:image/png;base64,' + png.toString('base64');
}

async function artwork(page) {
  // The original squarish artwork occupies 124 units of its 128-unit SVG.
  // Center it with the store's recommended 16px of transparent padding.
  const svg = await readFile('extension/icon.svg', 'utf8');
  const logo = Buffer.from(svg.replace('viewBox="0 0 128 128"', 'viewBox="2 2 124 124"')).toString('base64');
  const size = { width: 128, height: 128 };
  await page.setViewportSize(size);
  await page.setContent(`<!doctype html><body style="margin:0;display:grid;place-items:center;height:128px">
    <img width="96" height="96" src="data:image/svg+xml;base64,${logo}">`);
  await page.screenshot({ path: out + 'icon-128.png', omitBackground: true });
  await check('icon-128.png', { width: 128, height: 128 });
  const lines = Array.from({ length: 14 }, (_, i) =>
    `<path d="M-35 ${106 + 6*i} C37 ${340 - i*21}, 58 ${-75 + i*14}, 129 ${112 + i*6} C147 ${159 + i*4},177 130,220 140"/>`).join('');
  await page.setViewportSize({ width: 440, height: 280 });
  await page.setContent(`<!doctype html><style>
    body { margin:0; display:grid; place-items:center; height:280px;
      background:radial-gradient(ellipse at 50% 48%,#674919,#251f1b 48%,#151518 82%) }
    svg { position:absolute; inset:0 }
    img { position:relative; width:152px; filter:drop-shadow(0 6px 15px #2719009c) }
  </style>
  <svg width="440" height="280" fill="none" stroke="#ffc23d" stroke-width="1.3" stroke-opacity=".64">
    <g id="wave">${lines}</g><use href="#wave" transform="translate(440 280) scale(-1 -1)"/>
  </svg>
  <img src="data:image/svg+xml;base64,${logo}">`);
  await capture(page, 'promo-440x280.png');
}

async function screenshots(browser, layout) {
  const app = await fixture(browser);
  const { site, panel } = app;
  const { ui, bar, type, status } = assistantUI(panel, site);
  try {
    await site.route(home + '/**', async route => {
      const response = meridian.fetch(new Request(route.request().url()));
      await route.fulfill({ contentType: 'text/html;charset=UTF-8', body: await response.text(), status: response.status });
    });
    await site.setViewportSize(viewport);
    await site.goto(home);
    const popup = await app.openPopup();
    await popup.locator('#remember:enabled').uncheck();
    await popup.locator('#enable:enabled').check();
    await bar('.suggest').nth(2).waitFor();
    await popup.close();
    await site.mouse.move(640, 760);
    await capture(site, '01-voice-bar.png');

    // The test browser renders the page and side panel as separate windows.
    // Put the unscaled captures side by side at their actual CSS widths.
    await site.setViewportSize({ width: 826, height: 800 });
    await panel.setViewportSize({ width: 454, height: 800 });
    await site.goto(home + '/checks');
    await bar('.talk:enabled').waitFor();
    await ui('#semantic').check();
    await ui('#linked:enabled').check();
    await ui('#linked-state').filter({ hasText: '9 ready' }).waitFor({ timeout: 60000 });
    await ui('[data-filter=actions]').click();
    const example = ui('.audit-entry[data-stage=model]').filter({ hasText: 'Take my money' });
    await example.locator('summary').click({ timeout: 60000 });
    await example.locator('.audit-example').waitFor();
    await panel.mouse.move(0, 0);
    await site.mouse.move(426, 776);
    await bar('.minimize').click();
    await bar('.handle').waitFor();
    await layout.setViewportSize(viewport);
    await layout.setContent(`<!doctype html><body style="display:flex;margin:0">
      <img src="${await capture(site)}"><img src="${await capture(panel)}">`);
    await capture(layout, '03-link-checks.png');

    await site.setViewportSize(viewport);
    await site.goto(home + '/help');
    await bar('.talk:enabled').waitFor();
    await type('How do I recover a deleted file?');
    await status(/Highlighted.*Version history/, 35000);
    await site.locator('[data-tiny-guide-highlight]').waitFor();
    await site.mouse.move(64, 200);
    await site.mouse.wheel(0, -800);
    await site.waitForFunction(() => window.scrollY === 0);
    await site.mouse.move(640, 760);
    await capture(site, '02-search-result.png');
    const allowed = [home, app.siteOrigin, new URL(panel.url()).origin];
    assert.ok(app.requests.every(url => allowed.includes(new URL(url).origin)));
  } finally {
    await app.close();
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const layout = await browser.newPage({ serviceWorkers: 'block' });
  await layout.route(/^https?:/, route => route.abort());
  await artwork(layout);
  await screenshots(browser, layout);
} finally {
  await browser.close();
}
