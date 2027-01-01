import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';
import demo from '../examples/reading-room.mjs';

// Exercise the same static HTML as the public demo, with local-only requests
// and real MiniLM inference in the compiled extension worker.
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const { panel, site, close, activate, storage, requests, otherOrigin, modelWarnings } =
  await fixture(browser, { omitModelLengths: true });
try {
  const { ui, bar, result, ask } = assistantUI(panel, site);
  const errors = [];
  const home = site.url();
  const key = 'tiny:content:v2:' + new URL(home).origin;
  panel.on('pageerror', err => { errors.push(err); console.error(err); });
  await panel.setViewportSize({ width: 385, height: 900 });
  panel.setDefaultTimeout(10000);
  await site.route(home + '**', async route => {
    const response = demo.fetch(new Request(route.request().url()));
    await route.fulfill({ contentType: 'text/html;charset=UTF-8', body: await response.text() });
  });
  async function search(text, expected) {
    const details = await ask(text, expected);
    assert.doesNotMatch(await result.textContent(), /Highlighted.*Search/);
    return details;
  }
  async function waitCount(n) {
    await ui('#prefetch').click();
    await ui('#index-state').filter({ hasText: new RegExp('^' + n + ' indexed') }).waitFor({ timeout: 35000 });
  }
  await site.reload();
  await activate(true);
  await ui('.site.connected').waitFor();
  assert.equal(await ui('#semantic').isChecked(), false);
  await search('Show me something about spacewalks', /Highlighted.*Two spacewalks/);
  assert.equal(storage[key], undefined);
  assert.ok(requests.every(url => !url.includes('embed-worker')));
  await ui('#prefetch').click();
  await ui('#semantic').check();
  await waitCount(5);
  assert.equal(storage[key].stories.length, 5);
  await search('Find the article on dental insurance.', /Highlighted.*What dental insurance really covers/);
  await search('paying for teeth treatment', /Highlighted.*What dental insurance really covers/);
  const instruction = 'Show me something about spacewalks';
  await search(instruction, /Highlighted.*Two spacewalks/);
  const details = await search('astronauts fixing a cooling failure', /Highlighted.*Two spacewalks/);
  assert.equal(await details.locator('[data-tone=embed]').count(), 2);
  assert.equal(await details.locator('.command-cost').textContent(), '$0.00');
  assert.equal(await bar('.follow').innerText(), 'Open article');
  if (process.env.SEARCH_SCREENSHOT) {
    await ui('#index').click();
    await panel.screenshot({path: process.env.SEARCH_SCREENSHOT + '-stories.png'});
    await ui('#commands').click();
    await panel.screenshot({path: process.env.SEARCH_SCREENSHOT + '-debug.png'});
    await ui('#now').click();
  }
  await search('Find an article about torn gloves', /No close match/);
  assert.equal(await bar('.follow').isHidden(), true);
  assert.equal(await site.locator('[data-tiny-guide-highlight]').count(), 0);
  await search('astronauts fixing a cooling failure', /Two spacewalks/);
  await bar('.follow').click();
  await site.waitForURL(home + 'orbit');
  await ui('#now').click();
  await ui('.row').filter({ hasText: 'Two spacewalks' }).waitFor();
  await ui('#index').click();
  await ui('.row').filter({ hasText: 'Article text' }).waitFor();
  await waitCount(5);
  assert.equal(storage[key].stories.find(s => s.path === '/orbit').body, true);
  assert.doesNotMatch(JSON.stringify(storage), /punctured|glove|coolant|handrail|laboratory|training pool/i);
  await site.goto(home + 'forest');
  await ui('#index').click();
  await ui('.row').filter({ hasText: 'seedlings' }).filter({ hasText: 'Article text' }).waitFor();
  await waitCount(5);
  await panel.reload();
  await ui('.site.connected').waitFor();
  assert.equal(await ui('#semantic').isChecked(), true);
  await search('Find the story about torn gloves', /Two spacewalks/);
  assert.equal(site.url(), home + 'forest');
  if (process.env.SEARCH_SCREENSHOT) await panel.screenshot({ path: process.env.SEARCH_SCREENSHOT + '-saved.png' });
  await bar('.follow').click();
  await site.waitForURL(home + 'orbit');
  await ui('#now').click();
  await ui('.row').filter({ hasText: 'Two spacewalks' }).waitFor();
  await site.goto(otherOrigin);
  await activate(true, 2);
  await ui('.site.connected').waitFor();
  assert.equal(await ui('#semantic').isChecked(), false);
  await ui('#index').click();
  assert.doesNotMatch(await ui('.list').textContent(), /spacewalks/);
  await search(instruction, /No matching headline/);

  // Simulate an infinite feed appending a CNN-style card with separate
  // image/text anchors, a nested headline span and a date before the section.
  await ui('#prefetch').click();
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
  await search('Find the article on dental insurance.', /Highlighted.*Should you get dental insurance/);
  await search('paying for teeth treatment', /Highlighted.*Should you get dental insurance/);
  const bound = await site.locator('span[data-editable=headline]').boundingBox();
  const ring = await site.locator('[data-tiny-guide-highlight]').boundingBox();
  assert.ok(Math.abs(ring.y - bound.y + 5) < 1);
  await site.route(otherOrigin + dental, route => route.fulfill({ contentType: 'text/html',
    body: `<header><h1>${title}</h1></header>
      <article><main><p>Annual limits can affect the price of getting a tooth repaired after a cycling accident.</p></main></article>` }));
  await bar('.follow').click();
  await site.waitForURL(otherOrigin + dental);
  await ui('#index').click();
  await ui('.row').filter({ hasText: 'Article text' }).waitFor({ timeout: 15000 });
  assert.equal(storage['tiny:content:v2:' + otherOrigin].stories[0].body, true);
  assert.doesNotMatch(JSON.stringify(storage), /cycling accident|Annual limits|Dec 29/);
  await site.goto(home);
  await activate(true, 3);
  await waitCount(5);
  await ui('#index').click();
  await ui('#clear-index').click();
  await ui('#prefetch').click();
  await ui('#semantic:not(:checked)').waitFor();
  assert.equal(storage[key], undefined);
  await panel.reload();
  await ui('.site.connected').waitFor();
  assert.equal(await ui('#semantic').isChecked(), false);
  assert.equal(storage[key], undefined);
  assert.deepEqual(errors, []);
  assert.deepEqual(modelWarnings, []);
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1' && !url.includes('kev-worker')));
  console.log('Semantic search, article text, reload, confirmation, origin isolation and clearing passed.');
} finally {
  await close();
  await browser.close();
}
