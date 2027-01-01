// Run node tests/screenshots.js after build:extension and build:meridian.
// The example URLs resolve to local copies. No external requests or model keys.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import meridian from '../examples/reading-room.mjs';
import embedded from '../dist/meridian-widget.mjs';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const news = 'https://tiny-guide-reading-room.k-324.workers.dev';
const widgetOrigin = 'https://widget.test';
await mkdir('docs/images', { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });

async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready);
  const path = 'docs/images/' + name + '.png';
  await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
  console.log(path);
}

async function extension() {
  const app = await fixture({ newContext: options => browser.newContext({ ...options, deviceScaleFactor: 2 }) });
  const { site, panel } = app;
  const { ui, bar, type, status } = assistantUI(panel, site);
  try {
    await site.route(news + '/**', async route => {
      const response = meridian.fetch(new Request(route.request().url()));
      await route.fulfill({ contentType: 'text/html;charset=UTF-8', body: await response.text(), status: response.status });
    });
    await site.setViewportSize({ width: 1060, height: 800 });
    await panel.setViewportSize({ width: 454, height: 954 });
    await site.goto(news);
    const popup = await app.openPopup();
    const menu = selector => popup.locator('#tiny').locator(selector);
    await popup.setViewportSize({ width: 328, height: 600 });
    await menu('#enable:enabled').check();
    await menu('#scope').filter({ hasText: 'after browser restarts' }).waitFor();
    await menu('#remember:checked').waitFor();
    await menu('#language').selectOption('auto');
    await menu('#fallback').waitFor();
    await popup.mouse.move(0, 0);
    await popup.setViewportSize({ width: 328, height: await menu('.popup').evaluate(el => el.offsetHeight) });
    await capture(popup, 'spoken-language');
    await menu('#language').selectOption('en');
    await menu('#fallback').waitFor({ state: 'hidden' });
    await bar('.suggest').first().waitFor();
    await site.mouse.move(530, 770);
    await capture(site, 'voice-bar');

    await menu('#semantic').check();
    await menu('#cache:enabled').check();
    await ui('#index-state').filter({ hasText: '5 indexed' }).waitFor({ timeout: 35000 });
    await ui('#index').click();
    await ui('#cache:checked').waitFor();
    await ui('#prefetch').click();
    await popup.mouse.move(0, 0);
    const height = await menu('.popup').evaluate(el => el.offsetHeight);
    await popup.setViewportSize({ width: 328, height });
    await capture(popup, 'remember-site');
    await popup.close();
    if (process.argv.includes('--settings')) return;

    await site.goto(news + '/checks');
    await bar('.talk:enabled').waitFor();
    await ui('#semantic').check();
    await ui('#linked:enabled').check();
    await ui('#linked-state').filter({ hasText: '9 ready' }).waitFor({ timeout: 60000 });
    await ui('[data-filter=actions]').click();
    const example = ui('.audit-entry[data-stage=model]').filter({ hasText: 'Take my money' });
    await example.locator('summary').click();
    await example.locator('.audit-example').waitFor();
    await panel.mouse.move(0, 0);
    await capture(panel, 'prefetch-actions');

    await site.setViewportSize({ width: 1060, height: 856 });
    await site.goto(news + '/help');
    await bar('.talk:enabled').waitFor();
    await type('How do I recover a deleted file?');
    await status(/Highlighted.*Version history/, 35000);
    await site.locator('[data-tiny-guide-highlight]').waitFor();
    await site.mouse.move(60, 200);
    await site.mouse.wheel(0, -800);
    await site.waitForFunction(() => window.scrollY === 0);
    await site.mouse.move(530, 826);
    await capture(site, 'search-result');
    assert.ok(app.requests.every(url => [news, app.siteOrigin, new URL(panel.url()).origin].includes(new URL(url).origin)));
  } finally {
    await app.close();
  }
}

async function magazine() {
  const page = await browser.newPage({ viewport: { width: 1060, height: 800 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== widgetOrigin) return route.abort();
    const response = await embedded.fetch(new Request(url));
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.goto(widgetOrigin);
  await page.locator('#tiny-guide .prompts').waitFor();
  await capture(page, 'meridian-widget');
  await page.close();
}

async function widget() {
  const page = await browser.newPage({ viewport: { width: 1170, height: 830 }, deviceScaleFactor: 1.5, serviceWorkers: 'block' });
  const ui = selector => page.locator('#tiny-guide').locator(selector);
  await page.route('**/*', route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== widgetOrigin || !['/', '/site.css', '/site.js', '/guide.js', '/tiny-guide.js'].includes(pathname)) return route.abort();
    return route.fulfill({ path: 'dist/widget' + (pathname === '/' ? '/index.html' : pathname) });
  });
  await page.goto(widgetOrigin);
  await ui('.talk').waitFor();
  await capture(page, 'widget');
  await page.close();
}

try {
  if (process.argv.includes('--settings')) await extension();
  else if (process.argv.includes('--meridian')) await magazine();
  else {
    await magazine();
    await widget();
    await extension();
  }
} finally {
  await browser.close();
}
