import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { fixture } from './extension-fixture.js';
import demo from '../examples/reading-room.mjs';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const app = await fixture(browser, { debug: false });
const { site, host, storage, otherOrigin } = app;
const errors = [], reads = [];
function watch(view) {
  view.setDefaultTimeout(16000);
  view.on('pageerror', err => { errors.push(err); console.error(err); });
}
async function shot(view, name) {
  const prefix = process.env.ASSISTANT_SCREENSHOT;
  if (prefix) await view.screenshot({path: prefix + '-' + name + '.png'});
}
try {
  for (const p of [site, host, app.background]) watch(p);
  const home = site.url(), origin = new URL(home).origin, key = 'tiny:content:v2:' + origin;
  const dock = site.locator('[data-tiny-assistant]');
  const bar = sel => dock.locator(sel);
  await site.setViewportSize({width: 1140, height: 800});
  await site.route(home + '**', async route => {
    const req = route.request();
    if (req.resourceType() === 'fetch') reads.push(new URL(req.url()).pathname);
    const response = demo.fetch(new Request(req.url()));
    const html = await response.text();
    await route.fulfill({ contentType: 'text/html;charset=UTF-8', body: html });
  });
  await site.goto(home + 'checks');
  const popup = await app.openPopup();
  watch(popup);
  const menu = sel => popup.locator('#tiny').locator(sel);
  await menu('#enable:enabled').waitFor();
  assert.ok(!app.panel);
  assert.equal(host.url(), 'about:blank');
  assert.equal(await dock.count(), 0);
  await menu('#remember').uncheck();
  await menu('#enable').check();
  await bar('.talk:enabled').waitFor();
  await menu('#reveal').selectOption('always');
  await menu('#suggestions').uncheck();
  await bar('.hints').waitFor({state:'hidden'});
  await menu('#suggestions').check();
  await bar('.hints').waitFor();
  await menu('#semantic').check();
  await menu('#cache:enabled').waitFor();
  await menu('#cache').check();
  await menu('#linked').check();
  await popup.setViewportSize({ width:328, height:540 });
  await menu('#linked:checked:enabled').waitFor();
  await popup.evaluate(() => document.fonts.ready);
  await shot(popup,'popup');
  await popup.close();
  assert.ok(!app.panel);
  await site.mouse.move(570,776);
  assert.doesNotMatch(await bar('.hints').innerText(), /Take my money|Count me in|Delete|Order now/i);
  await shot(site,'bar');
  await bar('.suggest').first().click();
  await bar('[role=status]').filter({hasText:'Highlighted'}).waitFor();
  assert.equal(await site.locator('[data-tiny-guide-highlight]').count(),1);
  await bar('.dismiss').click();
  await bar('.gear').click();
  await bar('.debug').click();
  const panel = await app.openPanel();
  watch(panel);
  const ui = sel => panel.locator('#tiny').locator(sel);
  await panel.setViewportSize({width:390,height:900});
  await ui('.site.connected').waitFor();
  await ui('#linked-state').filter({ hasText:'9 ready' }).waitFor({ timeout: 60000 });
  assert.equal(await ui('.talk').count(),0);
  assert.equal(await ui('.audit-entry[data-status=read]').count(),9);
  assert.equal(await ui('.audit-entry[data-stage=rules][data-action=true]').count(), 3);
  assert.equal(await ui('.audit-entry[data-stage=model][data-action=true]').count(),2);
  assert.doesNotMatch(await ui('#audit').textContent(), /preview=example/);
  assert.equal(reads.length,9);
  assert.ok(!reads.some(path => ['/garden','/reference','/courses','/delete','/guide'].includes(path)));
  await ui('[data-filter=actions]').click();
  const model = ui('.audit-entry[data-stage=model]').first();
  await model.locator('summary').click();
  assert.ok(Number(await model.locator('.audit-score').textContent()) >= 0.50);
  await shot(panel, 'actions');
  await ui('#commands').click();
  await ui('.debug-command').first().waitFor();
  await shot(panel, 'commands');
  await panel.close();
  await bar('.keyboard').click();
  await bar('.typing input').fill('How do I recover a deleted file?');
  await bar('.typing input').press('Enter');
  await bar('[role=status]').filter({hasText:'Version history'}).waitFor();
  await shot(site, 'match');

  // Lose the session grant and all session memory. The opt-in IndexedDB
  // snapshot should still answer a query on the next explicit activation.
  await site.goto(otherOrigin);
  await app.grant(2);
  const other = await app.openPopup();
  await other.locator('#enable:enabled').waitFor();
  assert.ok(!await other.locator('#enable').isChecked());
  await other.close();
  assert.equal(await dock.count(),0);
  for (const k of Object.keys(storage)) delete storage[k];
  await site.goto(home + 'checks');
  const again = await app.openPopup();
  await again.locator('#remember:enabled').uncheck();
  await again.locator('#enable:enabled').check();
  await again.locator('#cache:checked').waitFor();
  assert.equal(await again.locator('#linked').isChecked(),false);
  assert.ok(!storage[key].linkId);
  assert.ok(storage[key].stories.some(row => row.path === '/help/library/history' && row.body));
  await bar('.keyboard').click();
  await bar('.typing input').fill('How do I recover a deleted file?');
  await bar('.typing input').press('Enter');
  await bar('[role=status]').filter({hasText:'Version history'}).waitFor();
  assert.equal(reads.length,9);
  await again.locator('#cache:enabled').uncheck();
  await host.waitForFunction(async origin => {
    const db = await new Promise(resolve => {
      const req = indexedDB.open('tiny-page-cache');
      req.onsuccess = () => resolve(req.result);
    });
    const check = db.transaction('sites').objectStore('sites').get(origin);
    db.close();
    return new Promise(resolve => { check.onsuccess = () => resolve(!check.result); });
  }, origin);
  await again.locator('#enable').uncheck();
  await dock.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('Cold activation, independent bar, audit evidence, cache restore without prefetch, wipe and disable passed.');
} finally {
  await app.close();
  await browser.close();
}
