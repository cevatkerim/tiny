import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { fixture } from './extension-fixture.js';
import demo from '../examples/reading-room.mjs';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const dock = page => page.locator('[data-tiny-assistant]');
const ready = page => dock(page).locator('.talk:enabled').waitFor({ state: 'attached' });
const active = app => app.host.evaluate(async () =>
  (await chrome.runtime.sendMessage({ to: 'broker', op: 'active' })).result);
async function popup(app) {
  const page = await app.openPopup();
  await page.locator('#enable:enabled').waitFor();
  return page;
}
async function until(check, description) {
  const deadline = Date.now() + 35000;
  while (!check()) {
    if (Date.now() > deadline) assert.fail(description);
    await delay(50);
  }
}

async function remembered(app) {
  const { site, storage, local, siteOrigin, otherOrigin, permissions, prompts } = app;
  const pattern = 'http://' + new URL(siteOrigin).hostname + '/*';
  const key = 'tiny:site:' + siteOrigin, index = 'tiny:content:v2:' + siteOrigin;
  const article = siteOrigin + '/orbit';
  await site.route(article, async route => route.fulfill({
    contentType: 'text/html;charset=UTF-8', body: await demo.fetch(new Request(article)).text(),
  }));
  await site.goto(article);
  const first = await popup(app);
  assert.ok(await first.locator('#remember').isChecked());
  assert.deepEqual(prompts, []);
  await first.locator('#enable').check();
  await ready(site);
  assert.deepEqual(prompts, [[pattern]]);
  assert.ok(permissions.has(pattern) && local[key]);
  await first.locator('#reveal').selectOption('always');
  assert.ok(await first.locator('#voiceFollowUp').isChecked());
  await first.locator('#voiceFollowUp').uncheck();
  await until(() => local[key].voiceFollowUp === false, 'Follow-up setting was not saved');
  assert.equal(await first.locator('#handsFreeTools').isChecked(), false);
  await first.locator('#handsFreeTools').check();
  await until(() => local[key].handsFreeTools === true, 'Hands-free setting was not saved');
  await first.locator('#language').selectOption('uk');
  await until(() => local[key].language === 'uk', 'Spoken language was not saved');
  await first.locator('#language').selectOption('auto');
  await first.locator('#fallback').waitFor();
  assert.equal(await first.locator('#fallback').inputValue(), 'uk');
  await first.locator('#semantic').check();
  await until(() => storage[index]?.stories.some(r => r.path === '/orbit' && r.body), 'Article was not indexed');
  await first.locator('#cache:enabled').check();
  await first.locator('#linked:enabled').check();
  await until(() => storage[index]?.linkId, 'Prefetch was not enabled');
  assert.deepEqual(local[key], { reveal: 'always', dim: true, suggestions: true, language: 'uk', autoDetect: true, voiceFollowUp: false, handsFreeTools: true });
  await first.close();
  // The article must be absent at restart, so an ordinary page rescan
  // cannot make the saved search appear to work.
  await site.goto(siteOrigin + '/help');
  await ready(site);

  // Chrome grants a hostname across ports. Only this exact origin was enabled.
  const other = await app.openSite(otherOrigin);
  assert.ok(!await active(app));
  await dock(site).waitFor({ state: 'detached' });
  assert.equal(await other.evaluate(() => typeof globalThis.__tinyGuide), 'undefined');
  assert.equal(local['tiny:site:' + otherOrigin], undefined);
  await app.selectSite(site);
  await ready(site);

  const epoch = storage[index].epoch;
  await app.restart();
  await ready(site);
  assert.ok(local[key] && permissions.has(pattern));
  assert.equal((await active(app)).savedPrefs.reveal, 'always');
  assert.equal((await active(app)).savedPrefs.voiceFollowUp, false);
  assert.equal((await active(app)).savedPrefs.handsFreeTools, true);
  assert.equal((await active(app)).savedPrefs.language, 'uk');
  assert.equal((await active(app)).savedPrefs.autoDetect, true);
  assert.notEqual(storage[index].epoch, epoch);
  assert.ok(storage[index].stories.some(r => r.path === '/orbit' && r.body));
  assert.ok(!storage[index].linkId);
  assert.ok(!app.panel);

  // The new tab has no temporary grant and no article. Search must use
  // the saved index. A remembered grant must never resume prefetch.
  const reads = [];
  site.context().on('request', request => {
    if (request.resourceType() === 'fetch' && new URL(request.url()).origin === siteOrigin) reads.push(request.url());
  });
  const second = await app.openSite(siteOrigin + '/products');
  await ready(second);
  const bar = dock(second);
  await bar.locator('.keyboard').click();
  await bar.locator('input').fill('Find the story about torn gloves');
  await bar.locator('input').press('Enter');
  await bar.locator('[role=status]').filter({ hasText: /Two spacewalks/ }).waitFor();
  assert.equal(second.url(), siteOrigin + '/products');
  assert.deepEqual(prompts, [[pattern]]);
  assert.ok(!storage[index].linkId);
  assert.deepEqual(reads, []);

  // Chrome's own site-access UI can revoke a permission without opening
  // the popup. This tab has no activeTab fallback.
  await app.revoke(pattern);
  await bar.waitFor({ state: 'detached' });
  await until(() => !local[key], 'Revocation left a remembered record');
  assert.ok(!await active(app));
  await second.reload();
  assert.equal(await dock(second).count(), 0);

  const menu = await popup(app);
  assert.ok(!await menu.locator('#enable').isChecked());
  await menu.locator('#enable').check();
  await menu.locator('#options').waitFor();
  await menu.locator('#remember').uncheck();
  await until(() => !local[key] && !permissions.size, 'Remember stayed enabled');
  assert.ok(await menu.locator('#enable').isChecked());
  await menu.locator('#remember:enabled').check();
  await until(() => local[key] && permissions.size, 'Remember was not restored');
  await menu.locator('#enable:enabled').uncheck();
  await bar.waitFor({ state: 'detached' });
  await until(() => !local[key] && !permissions.size, 'Switching off retained host access');
  await menu.close();
  await app.restart();
  assert.equal(await bar.count(), 0);
  assert.equal(app.host.url(), 'about:blank');

  // Refusal only allows a temporary invocation on the current tab.
  app.denyNext();
  const denied = await popup(app);
  await denied.locator('#enable').check();
  await denied.locator('#options').waitFor();
  await denied.locator('#notice').filter({ hasText: /this tab only/i }).waitFor();
  assert.ok(!await denied.locator('#remember').isChecked());
  assert.ok(!local[key] && !permissions.size);
  await ready(second);
  await denied.close();
  await second.goto(otherOrigin);
  await second.goto(siteOrigin + '/products');
  assert.ok(!await active(app));
  assert.equal(await bar.count(), 0);
  await app.selectSite(site);
  assert.ok(!await active(app));
  assert.equal(await dock(site).count(), 0);
}

async function incognito(app) {
  const menu = await popup(app);
  assert.ok(await menu.locator('#remember').isDisabled());
  assert.ok(!await menu.locator('#remember').isChecked());
  await menu.locator('#enable').check();
  await ready(app.site);
  assert.deepEqual(app.prompts, []);
  assert.deepEqual(app.local, {});
}

try {
  for (const test of [remembered, incognito]) {
    const app = await fixture(browser, { debug: false, incognito: test === incognito });
    const errors = [];
    app.site.context().on('weberror', err => errors.push(err.error()));
    try {
      await test(app);
      assert.deepEqual(errors, []);
    } finally { await app.close(); }
  }
  console.log('Remembered access, restart, cached lookup, origin isolation, revocation, denial and incognito passed.');
} finally { await browser.close(); }
