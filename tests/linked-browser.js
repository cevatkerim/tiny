import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { fixture } from './extension-fixture.js';
import demo from '../examples/reading-room.mjs';

// Real packaged page reader, fetch, MiniLM and panel with simulated Chrome
// permissions. Only requests to local fixture servers are allowed.
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const { panel, site, close, activate, storage, requests, otherOrigin } = await fixture(browser);
try {
  const ui = sel => panel.locator('#tiny').locator(sel);
  const errors = [], reads = [];
  const home = site.url(), origin = new URL(home).origin, key = 'tiny:content:v2:' + origin;
  for (const p of [site, panel]) p.on('pageerror', err => { errors.push(err); console.error(err); });
  await panel.setViewportSize({ width: 385, height: 900 });
  panel.setDefaultTimeout(15000);
  await site.context().addCookies([{ url: home, name: 'testUser', value: 'signed-in' }]);
  await site.route(home + '**', async route => {
    const req = route.request();
    if (req.resourceType() === 'fetch') reads.push({
      path: new URL(req.url()).pathname, headers: await req.allHeaders(), method: req.method(),
    });
    const response = demo.fetch(new Request(req.url()));
    await route.fulfill({ contentType: 'text/html;charset=UTF-8', body: await response.text() });
  });
  const result = ui('[role=status]');
  async function ask(text, expected) {
    await ui('.type input').fill(text);
    await ui('.type input').press('Enter');
    await ui('.bar[data-state=idle]').waitFor({ timeout: 35000 });
    const note = await ui('.debug-command').first().locator('.command-note').textContent();
    console.log(text, await result.textContent(), note);
    assert.match(await result.textContent(), expected);
    assert.equal(await ui('.debug-calls').textContent(), '0');
  }
  async function ready() {
    await ui('#linked-state').filter({ hasText: /\d+ ready/ }).waitFor({timeout: 50000});
    console.log('Read', reads.map(r => r.path), await ui('#linked-state').innerText());
  }
  async function screenshot(name) {
    if (process.env.SEARCH_SCREENSHOT) await panel.screenshot({path: process.env.SEARCH_SCREENSHOT + '-' + name + '.png'});
  }
  await site.reload();
  await activate(true);
  await ui('.site.connected').waitFor();
  await ui('#semantic').check();
  await ui('#index-state').filter({ hasText: '5 indexed' }).waitFor({ timeout: 35000 });
  assert.equal(await ui('#linked').isChecked(), false);
  await ask('Find the story about torn gloves', /No close match/);
  assert.equal(reads.length, 0);
  await ui('#linked').check();
  await ui('#index').click();
  await ui('#linked-progress').waitFor();
  await screenshot('scanning');
  await ask('Find the article on dental insurance', /What dental insurance really covers/);
  await ready();
  assert.ok(reads.some(r => r.path === '/orbit'));
  assert.ok(!reads.some(r => r.path.startsWith('/help/')), 'No recursive crawling');
  assert.equal(new Set(reads.map(r => r.path)).size, reads.length);
  assert.equal(storage[key].stories.find(s => s.path === '/orbit')?.linked, true);
  await ask('Find the story about torn gloves', /Two spacewalks/);
  assert.equal(await ui('.follow').innerText(), 'Open article');
  assert.equal(site.url(), home);
  assert.equal(await site.locator('[data-tiny-guide-highlight]').count(), 1);
  await screenshot('homepage');
  const readCount = reads.length;
  await panel.reload();
  await ui('.site.connected').waitFor();
  await ready();
  assert.equal(await ui('#linked').isChecked(), true);
  assert.equal(reads.length, readCount);
  await ask('torn gloves', /Two spacewalks/);

  // The first origin still has live consent. A different origin, even
  // with an explicit activeTab grant, must start with both switches off.
  await site.goto(otherOrigin);
  await activate(true, 2);
  await ui('.site.connected').filter({ hasText: new URL(otherOrigin).host }).waitFor();
  assert.equal(await ui('#semantic').isChecked(), false);
  assert.equal(await ui('#linked').isChecked(), false);
  assert.ok(storage[key].linkId);
  assert.equal(storage['tiny:content:v2:' + otherOrigin], undefined);
  await site.goto(home + 'help');
  await activate(true, 1);
  await ui('.site.connected').filter({ hasText: new URL(home).host }).waitFor();
  assert.equal(await ui('#linked').isChecked(), true);
  await ui('.row').filter({ hasText: 'Version history' }).first().waitFor();
  await ready();
  await ask('How do I recover a deleted file?', /Version history/);
  assert.equal(site.url(), home + 'help');
  assert.equal(await ui('.follow').innerText(), 'Open page');
  const link = await site.locator('a[href="/help/library/history"]').boundingBox();
  const ring = await site.locator('[data-tiny-guide-highlight]').boundingBox();
  assert.ok(Math.abs(link.y - 5 - ring.y) < 1);
  await ui('#index').click();
  await screenshot('help');
  await ask('How do I stop white borders after trimming?', /Print proofs/);
  await ask('review deadlines in different time zones', /Review rounds/);
  assert.doesNotMatch(JSON.stringify(storage), /punctured|glove|recover a deleted|time zones|training pool/i);
  for (const { method, headers } of reads) {
    assert.equal(method, 'GET');
    assert.equal(headers.cookie, undefined);
    assert.equal(headers.referer, undefined);
  }
  await ui('.follow').click();
  await site.waitForURL(home + 'help/team/reviews');
  await ui('.row').filter({hasText:'Review rounds'}).filter({hasText:'Page text'}).first().waitFor();
  await ui('#now').click();
  await ask('Find the story about torn gloves', /Two spacewalks/);
  assert.equal(site.url(), home + 'help/team/reviews');
  await ui('#linked').uncheck();
  await ui('#linked:not(:checked)').waitFor();
  await ui('#semantic:enabled').waitFor();
  assert.equal(storage[key].linkId, null);
  assert.ok(!storage[key].stories.some(s => s.linked));
  assert.ok(storage[key].stories.some(s => s.path === '/help/team/reviews' && s.body));
  assert.deepEqual(errors, []);
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1' && !url.includes('kev-worker')));
  console.log('Unopened pages, generic guides, live highlights, navigation, cache, privacy and opt-out passed.');
} finally {
  await close();
  await browser.close();
}
