// After building the extension, run node tests/control-index.js. Inject the
// packaged adapter into a synthetic feed without installing an extension.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { matchControls } from '../engine/selection.js';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, serviceWorkers: 'block' });
  const origin = 'https://feed.test';
  const feed = `<!doctype html><style>
    body { padding: 80px 12px }
    .strip { display: flex; position: fixed; top: 0; left: 0; right: 0; height: 60px }
    .strip a { display: flex; padding: 14px; align-items: center }
    .dock { position: fixed; bottom: 8px; right: 8px }
    .blocked { position: relative; display: inline-block }
    .blocked::after { content: ''; position: absolute; inset: 0; background: gray }
  </style>
  <div class="strip">
    <a href="/">Home</a><a href="/network">Network</a>
    <a href="/jobs" style="display:contents"><span id="job-label">Jobs</span></a>
    <a id="chat" href="/messaging/?trackingId=opaqueFixtureValueForToolbarOnly">
      <toolbar-item style="display:contents"><small aria-hidden="true">Messaging</small></toolbar-item>
    </a>
    <a id="alerts" href="/notifications/" aria-label="Notifications, 3 unread">
      <span style="display:contents">Notifications</span><sup aria-hidden="true">3</sup>
    </a>
  </div>
  <button class="dock">Messages</button>
  <main>
    <span id="saved-label" hidden>Saved posts</span>
    <button id="saved" aria-labelledby="saved-label"><svg width="20" height="20"></svg></button>
    <button id="explore"><svg width="20" height="20"><title>Explore</title><circle cx="10" cy="10" r="8"/></svg></button>
    <div class="blocked"><button>Reports</button></div><button id="reports">Reports</button>
    <div role="row"><button>Row sentinel</button></div>
    <div data-private><button>Private sentinel</button></div>
    <span id="sensitive" data-sensitive>Secret sentinel</span>
    <input aria-labelledby="sensitive"><form><button aria-labelledby="sensitive">Go</button></form>
    <button aria-labelledby="sensitive">Help</button>
    <a href="/news"><span data-user-id="123">User sentinel</span></a>
    <div data-user-generated><h2>Personal sentinel</h2></div>
    <button title="Messages">Compose</button>
    <button aria-label="Clear all notifications">Notifications</button>
    <a id="settings" href="/settings" style="display:contents">
      <span style="position:fixed;top:-200px;left:2px">Tools</span><span id="tools-label">Settings</span>
    </a>
    <iframe src="https://other.test/" title="External"></iframe>
    <input aria-label="Filter" value="Value sentinel">
    <feed-tools></feed-tools>
    <iframe src="/frame" title="Reading actions"></iframe>
  </main>`;
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: feed });
    if (url === origin + '/frame') return route.fulfill({ contentType: 'text/html',
      body: '<!doctype html><button id="reminders">Reminders</button>' });
    if (url === 'https://other.test/') return route.fulfill({ contentType: 'text/html',
      body: '<!doctype html><button>Foreign sentinel</button>' });
    return route.abort();
  });
  await page.goto(origin);
  await page.evaluate(() => {
    window.chrome ??= {};
    chrome.runtime = { id: 'fixture', onMessage: { addListener() {} } };
    document.addEventListener('click', () => { window.clicked = true; }, true);
    customElements.define('feed-tools', class extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: 'open' }).innerHTML = '<button id="topics">Topics</button>';
      }
    });
  });
  await page.addScriptTag({ path: resolve(process.env.EXTENSION_DIR || 'dist/extension', 'page.js') });
  const request = (op, options = {}) => page.evaluate(message => window.__tinyGuide(message),
    { href: page.url(), token: 'fixture', op, ...options });
  assert.ok(Array.isArray(await request('scan')));
  const { items, controls } = await request('scan', { controlReport: true });
  assert.ok(controls.shadows >= 1 && controls.frames >= 1);
  assert.ok(Object.hasOwn(controls, 'limited') && !controls.limited);
  assert.ok(Number.isFinite(controls.ms) && controls.ms >= 0);
  assert.ok(controls.rows.some(row => /cross-origin/i.test(row.reason)));
  assert.equal(controls.rows.filter(row => /conflicting action/i.test(row.reason)).length, 2);
  assert.ok(controls.rows.some(row => /covered/i.test(row.reason) && row.name === 'Reports'));
  assert.doesNotMatch(JSON.stringify({ items, controls }), /sentinel|opaqueFixtureValueForToolbarOnly/i);

  async function check(text, locator) {
    const [target] = matchControls(text, items).matches;
    assert.ok(target, 'Missing control for ' + text);
    const row = controls.rows.find(r => r.id === target.id);
    assert.ok(row?.role && row.area && !row.reason, 'Missing report row for ' + text);
    assert.equal(await request('highlight', { id: target.id }), true);
    const box = await locator.boundingBox();
    const ring = await page.locator('[data-tiny-guide-highlight]').boundingBox({ timeout: 3000 });
    assert.ok(ring && Math.abs(ring.x + ring.width / 2 - box.x - box.width / 2) < 2 &&
      Math.abs(ring.y + ring.height / 2 - box.y - box.height / 2) < 2, 'Wrong highlight for ' + text);
    await request('clear');
    return target;
  }
  const chat = await check('Where can I see my messages?', page.locator('#chat'));
  assert.equal(chat.canOpen, false);
  await check('Where can I see my notifications?', page.locator('#alerts'));
  await check('Jobs', page.locator('#job-label'));
  await check('Saved posts', page.locator('#saved'));
  await check('Explore', page.locator('#explore'));
  await check('Tools Settings', page.locator('#tools-label'));
  const old = await check('Reports', page.locator('#reports'));
  await check('Topics', page.locator('#topics'));
  await check('Reminders', page.frameLocator('iframe[title="Reading actions"]').locator('#reminders'));

  // An identical replacement cannot inherit a stale highlight. A subsequent
  // scan must pick up the changed label without duplicating the old target.
  await page.locator('#reports').evaluate(el => el.replaceWith(el.cloneNode(true)));
  assert.ok(!await request('highlight', { id: old.id }));
  await page.locator('#reports').evaluate(el => { el.textContent = 'Insights'; });
  const fresh = await request('scan', { token: 'next', controlReport: true });
  assert.ok(fresh.items.some(item => item.name === 'Insights'));
  assert.ok(!fresh.items.some(item => item.name === 'Reports'));
  assert.equal(await page.evaluate(() => !!window.clicked), false);
  assert.equal(page.url(), origin + '/');
  console.log('Control discovery, matching, privacy, nested highlights and stale targets passed.');
} finally { await browser.close(); }
