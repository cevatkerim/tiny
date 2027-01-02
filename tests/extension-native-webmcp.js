// Optional after npm run build:cinema and npm run build:extension.
// Requires a full Chromium with WebMCP and Extensions.triggerAction support.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { enable, launchNative, typeCommand, until } from './native-toolbar.js';

const context = await launchNative(['--enable-features=WebMCPTesting']);
try {
  const page = context.pages()[0];
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await page.setViewportSize({ width: 1280, height: 960 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const url = 'https://cinema.test/tiny/';
  await context.route(/^https?:/, route => {
    const request = route.request().url();
    const file = request.slice(url.length) || 'index.html';
    return request.startsWith(url) && /^[\w-]+\.(?:html|css|js|svg)$/.test(file)
      ? route.fulfill({ path: resolve('dist/cinema', file) }) : route.abort();
  });
  await page.goto(url);
  await page.locator('.mode').filter({ hasText: '3 tools registered' }).waitFor();
  await page.evaluate(() => {
    window.calls = [];
    document.modelContext.addEventListener('toolactivated', event => window.calls.push(event.toolName));
  });
  await enable(page, new URL(worker.url()).hostname);

  async function confirmation(command) {
    await typeCommand(page, worker, command);
    // Only read the button position from the extension. The click must come
    // from the browser, through the same trusted input path as a user click.
    return until(() => worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
        const host = document.querySelector('[data-tiny-assistant]');
        const root = host && chrome.dom.openOrClosedShadowRoot(host);
        const button = root?.querySelector('.site-tools .run-tool:enabled');
        if (!button?.getClientRects().length || !root.querySelector('.bar[data-mode=idle]')) return null;
        const rect = button.getBoundingClientRect();
        const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
        return button.contains(root.elementFromPoint(x, y)) ? { x, y } : null;
      } });
      return frame.result;
    }), 'No WebMCP confirmation for ' + command);
  }

  const calls = () => page.evaluate(() => window.calls);
  const search = await confirmation('Two seats after 8 PM');
  assert.deepEqual(await calls(), [], 'Typing must not run a site tool');
  assert.ok(await page.locator('#answer').isHidden());
  await page.mouse.click(search.x, search.y);
  const hits = page.locator('#answer .hit');
  await hits.first().waitFor();
  assert.equal(await hits.count(), 2);
  assert.match(await hits.first().textContent(), /Low Tide/);
  assert.match(await hits.last().textContent(), /Night Train/);

  const preview = await confirmation('Plan Low Tide at 8:15 for two');
  const dialog = page.locator('#dialog');
  assert.deepEqual(await calls(), ['find_screenings']);
  assert.ok(await dialog.isHidden());
  await page.mouse.click(preview.x, preview.y);
  await dialog.filter({ hasText: 'Review your visit' }).waitFor();
  assert.deepEqual(await calls(), ['find_screenings', 'prepare_visit']);
  assert.match(await dialog.textContent(), /Low Tide/);
  assert.match(await dialog.textContent(), /8:15 PM/);
  assert.equal(await dialog.locator('select').inputValue(), '2');
  assert.equal(await page.locator('#count').textContent(), '0', 'Review must not save the plan');
  console.log('Native Chrome WebMCP discovery, explicit confirmation and visit review passed.');
} finally { await context.close(); }
