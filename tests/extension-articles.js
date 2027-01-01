// Run this in both builds. A large page menu, repeated cards and an About
// destination used to leave the model without even one relevant headline.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const { panel, site, close, activate, storage, requests } = await fixture(browser);
try {
  const { ui, bar, status, ask } = assistantUI(panel, site);
  const overlay = site.locator('[data-tiny-guide-highlight]');
  const start = site.url();
  const cars = '/cars/2026/12/the-best-cars-ars-technica-drove-in-2026/';
  const space = '/space/2026/12/nasa-schedules-emergency-spacewalks-for-space-station-due-to-thermal-issue/';
  const feature = '<h2><a href="' + cars + '">The best <em>cars</em> Ars Technica drove in 2026</a></h2>';
  panel.setDefaultTimeout(7500);
  await panel.setViewportSize({ width: 350, height: 760 });
  await site.locator('main').evaluate((main, html) => { main.innerHTML = html; }, `
    <nav><a href="/about">About</a><a href="/cars">Cars</a></nav>
    ${Array.from({ length: 205 }, (_, i) => '<button>Menu ' + i + '</button>').join('')}
    <article><a href="${cars}"><img alt="Promotional picture"></a>${feature}
      <p>Unrelated prose about astronauts.</p><span>Private Author</span></article>
    <article>${feature}</article>
    <article><a href="/reviews/the-new-electric-truck-on-the-road/">
      <h3>A new electric truck</h3><p>Unrelated description</p></a></article>
    <article data-private><h2><a href="/secret">Private cars</a></h2></article>
    <article hidden><h3>Hidden cars</h3></article>
    <article><h2><a href="https://other.invalid/story">External cars</a></h2></article>
    <article><h2><a href="/news/2026/12/12345678-1234-1234-1234-123456789bbb/">Opaque cars</a></h2></article>
    <article><h2><a href="/space/2026/12/researchers-call-for-rapid-action/">Research needs action</a></h2></article>
    <article><h2><a id="nasa" href="${space}">NASA schedules emergency spacewalks for space station due to thermal issue</a></h2></article>
    <article><h2><a href="/science/2026/12/early-missions-to-study-the-solar-system/">
      Early missions to study the solar system reveal how two distant planets came to share an unexpected feature in their atmospheres</a></h2></article>
  `);
  await activate(true);
  await ui('.site.connected').waitFor();
  await ui('#now').click();
  assert.equal(await ui('.row[data-kind=article]').count(), 5);
  assert.doesNotMatch(await ui('.list').textContent(), /Private|Hidden|External|Opaque|Unrelated|Promotional/);
  async function lookup(query, expected) {
    await ask(query, expected);
    assert.equal(site.url(), start);
    assert.equal(await ui('.command-stages [data-tone=device]').count(), 0);
  }
  async function outlined(selector) {
    const target = await site.locator(selector).first().boundingBox();
    const ring = await overlay.boundingBox();
    assert.ok(ring && Math.abs(ring.y - target.y + 5) < 1 && Math.abs(ring.width - target.width - 10) < 1);
  }
  await lookup('Find a story about cars', /Highlighted.*The best cars/);
  await outlined('article h2 a');
  assert.match(await ui('.command-note').first().textContent(), /Matched 2 of 5 headlines locally/);
  assert.equal(await bar('.pager span').textContent(), '1 of 2');
  await bar('.next').click();
  await status('electric truck');
  assert.equal(await bar('.pager span').textContent(), '2 of 2');
  await outlined('article a h3');
  await lookup('previous article', /The best cars/);
  await lookup('find atmospheres', /two distant planets/);
  await lookup('Research needs action', /Highlighted.*Research/);
  assert.ok(await bar('.follow').isHidden());
  await lookup('Show me the space walks article', /NASA schedules emergency spacewalks/);
  await outlined('#nasa');
  assert.ok(await bar('.pager').isHidden());
  assert.equal(await bar('.follow').innerText(), 'Open article');
  await site.locator('#nasa').evaluate(el => { el.href = '/elsewhere'; });
  await bar('.follow').click();
  await status(/Rescan/);
  assert.equal(site.url(), start);
  await site.locator('#nasa').evaluate((el, href) => { el.href = href; }, space);
  await lookup('spacewalks', /NASA/);
  await bar('.follow').click();
  await site.waitForURL(new URL(space, start).href);
  assert.doesNotMatch(JSON.stringify(storage), /Ars Technica|NASA|truck|planets|Unrelated|2026\/12/);
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1' && !url.includes('kev-worker')));
  console.log('Article discovery, local topic search, paging and confirmed opening passed.');
} finally {
  await close();
  await browser.close();
}
