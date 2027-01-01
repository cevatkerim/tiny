import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { fixture } from './extension-fixture.js';
import demo from '../examples/reading-room.mjs';

// Exercise the same static HTML as the public demo, with local-only requests
// and real MiniLM inference in the compiled extension worker.
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const { panel, site, close, activate, storage, requests, otherOrigin } = await fixture(browser);
try {
  const ui = sel => panel.locator('#tiny').locator(sel);
  const errors = [];
  const home = site.url();
  const key = 'tiny:articles:v1:' + new URL(home).origin;
  panel.on('pageerror', err => { errors.push(err); console.error(err); });
  await panel.setViewportSize({ width: 385, height: 900 });
  panel.setDefaultTimeout(10000);
  await site.route(home + '**', async route => {
    const response = demo.fetch(new Request(route.request().url()));
    await route.fulfill({ contentType: 'text/html;charset=UTF-8', body: await response.text() });
  });
  const result = ui('[role=status]');
  async function ask(text, expected) {
    await ui('.type input').fill(text);
    await ui('.type input').press('Enter');
    await ui('.bar[data-state=idle]').waitFor({ timeout: 35000 });
    const details = ui('.debug-command').first();
    console.log(text, await result.textContent(), await details.locator('.command-note').textContent());
    assert.match(await result.textContent(), expected);
    assert.doesNotMatch(await result.textContent(), /Highlighted.*Search/);
    assert.equal(await ui('.debug-calls').textContent(), '0');
    return details;
  }
  async function waitCount(n) {
    await ui('#index-state').filter({ hasText: new RegExp('^' + n + ' indexed') }).waitFor({ timeout: 35000 });
  }
  await site.reload();
  await activate(true);
  await ui('.site.connected').waitFor();
  assert.equal(await ui('#semantic').isChecked(), false);
  await ask('Show me something about spacewalks', /Highlighted.*Two spacewalks/);
  assert.equal(storage[key], undefined);
  assert.ok(requests.every(url => !url.includes('embed-worker')));
  await ui('#semantic').check();
  await waitCount(5);
  assert.equal(storage[key].stories.length, 5);
  await ask('Find the article on dental insurance.', /Highlighted.*What dental insurance really covers/);
  await ask('paying for teeth treatment', /Highlighted.*What dental insurance really covers/);
  const instruction = 'Show me something about spacewalks';
  await ask(instruction, /Highlighted.*Two spacewalks/);
  const details = await ask('astronauts fixing a cooling failure', /Highlighted.*Two spacewalks/);
  assert.equal(await details.locator('[data-tone=embed]').count(), 2);
  assert.equal(await details.locator('.command-cost').textContent(), '$0.00');
  assert.equal(await ui('.follow').innerText(), 'Open article');
  if (process.env.SEARCH_SCREENSHOT) {
    await ui('#articles').click();
    await panel.screenshot({path: process.env.SEARCH_SCREENSHOT + '-stories.png'});
    await ui('.debug-toggle').click();
    await panel.screenshot({path: process.env.SEARCH_SCREENSHOT + '-debug.png'});
    await ui('.debug-close').click();
    await ui('#now').click();
  }
  await ask('Find an article about torn gloves', /No close article/);
  assert.equal(await ui('.follow').isHidden(), true);
  assert.equal(await site.locator('[data-tiny-guide-highlight]').count(), 0);
  await ask('astronauts fixing a cooling failure', /Two spacewalks/);
  await ui('.follow').click();
  await site.waitForURL(home + 'orbit');
  await ui('.row').filter({ hasText: 'Two spacewalks' }).waitFor();
  await ui('#articles').click();
  await ui('.row').filter({ hasText: 'Article text' }).waitFor();
  await waitCount(5);
  assert.equal(storage[key].stories.find(s => s.path === '/orbit').body, true);
  assert.doesNotMatch(JSON.stringify(storage), /punctured|glove|coolant|handrail|laboratory|training pool/i);
  await site.goto(home + 'forest');
  await ui('.row').filter({ hasText: 'seedlings' }).filter({ hasText: 'Article text' }).waitFor();
  await waitCount(5);
  await panel.reload();
  await ui('.site.connected').waitFor();
  assert.equal(await ui('#semantic').isChecked(), true);
  await ask('Find the story about torn gloves', /Two spacewalks/);
  assert.equal(site.url(), home + 'forest');
  if (process.env.SEARCH_SCREENSHOT) await panel.screenshot({ path: process.env.SEARCH_SCREENSHOT + '-saved.png' });
  await ui('.follow').click();
  await site.waitForURL(home + 'orbit');
  await ui('.row').filter({ hasText: 'Two spacewalks' }).waitFor();
  await site.goto(otherOrigin);
  await activate(true, 2);
  await ui('.site.connected').waitFor();
  assert.equal(await ui('#semantic').isChecked(), false);
  assert.doesNotMatch(await ui('.browse').textContent(), /spacewalks/);
  await ask(instruction, /No matching headline/);

  // Simulate an infinite feed appending a CNN-style card with separate
  // image/text anchors, a nested headline span and a date before the section.
  await site.exposeFunction('notifyPanel', async message => {
    const documentId = await site.evaluate(() => window.fixtureDocument);
    await panel.evaluate(([msg, documentId]) => window.fixtureEvent('message', msg, { tab: { id: 2 }, documentId }),
      [message, documentId]);
  });
  await site.evaluate(() => { window.chrome.runtime = { sendMessage: window.notifyPanel }; });
  await ui('#semantic').check();
  await waitCount(0);
  await site.waitForTimeout(100);
  const dental = '/2026/12/29/health/dental-insurance-missing-tooth-clause';
  const title = 'Should you get dental insurance? A dentist explains why coverage may not save you from a hefty bill';
  await site.locator('main').evaluate((main, html) => main.insertAdjacentHTML('beforeend', html), `
    <ul><li class="card">
      <a href="${dental}"><img alt="Photo of dentist"></a>
      <a href="${dental}" data-link-type="article">
        <div><div><span data-editable="headline">${title}</span></div><div>Dec 29, 2026</div></div>
      </a></li></ul>`);
  await waitCount(1);
  await ask('Find the article on dental insurance.', /Highlighted.*Should you get dental insurance/);
  await ask('paying for teeth treatment', /Highlighted.*Should you get dental insurance/);
  const bound = await site.locator('span[data-editable=headline]').boundingBox();
  const ring = await site.locator('[data-tiny-guide-highlight]').boundingBox();
  assert.ok(Math.abs(ring.y - bound.y + 5) < 1);
  await site.route(otherOrigin + dental, route => route.fulfill({ contentType: 'text/html',
    body: `<header><h1>${title}</h1></header>
      <article><main><p>Annual limits can affect the price of getting a tooth repaired after a cycling accident.</p></main></article>` }));
  await ui('.follow').click();
  await site.waitForURL(otherOrigin + dental);
  await ui('#articles').click();
  await ui('.row').filter({ hasText: 'Article text' }).waitFor({ timeout: 15000 });
  assert.equal(storage['tiny:articles:v1:' + otherOrigin].stories[0].body, true);
  assert.doesNotMatch(JSON.stringify(storage), /cycling accident|Annual limits|Dec 29/);
  await site.goto(home);
  await activate(true, 3);
  await waitCount(5);
  await ui('#articles').click();
  await ui('#clear-index').click();
  await ui('#semantic:not(:checked)').waitFor();
  assert.equal(storage[key], undefined);
  await panel.reload();
  await ui('.site.connected').waitFor();
  assert.equal(await ui('#semantic').isChecked(), false);
  assert.equal(storage[key], undefined);
  assert.deepEqual(errors, []);
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1' && !url.includes('kev-worker')));
  console.log('Semantic search, article text, reload, confirmation, origin isolation and clearing passed.');
} finally {
  await close();
  await browser.close();
}
