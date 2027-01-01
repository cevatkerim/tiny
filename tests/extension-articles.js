// Run this in both builds. A large page menu, repeated cards and an About
// destination used to leave the model without even one relevant headline.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const { panel, site, close, activate, storage, requests } = await fixture(browser);
try {
  const ui = sel => panel.locator('#tiny').locator(sel);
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
  assert.equal(await ui('.row[data-kind=article]').count(), 5);
  assert.doesNotMatch(await ui('.list').textContent(), /Private|Hidden|External|Opaque|Unrelated|Promotional/);
  await ui('.debug-toggle').click();
  async function ask(query, expected) {
    await ui('.type input').fill(query);
    await ui('.type input').press('Enter');
    await ui('.bar[data-state=idle]').waitFor();
    assert.match(await ui('[role=status]').textContent(), expected);
    assert.equal(site.url(), start);
    assert.equal(await ui('.debug-calls').textContent(), '0');
    assert.equal(await ui('.command-stages [data-tone=device]').count(), 0);
  }
  async function outlined(selector) {
    const target = await site.locator(selector).first().boundingBox();
    const ring = await overlay.boundingBox();
    assert.ok(ring && Math.abs(ring.y - target.y + 5) < 1 && Math.abs(ring.width - target.width - 10) < 1);
  }
  await ask('Find a story about cars', /Highlighted.*The best cars/);
  await outlined('article h2 a');
  assert.match(await ui('.command-note').first().textContent(), /Matched 2 of 5 headlines locally/);
  assert.equal(await ui('.pager span').textContent(), '1 of 2');
  await ui('.next').click();
  await ui('[role=status]').filter({ hasText: 'electric truck' }).waitFor();
  assert.equal(await ui('.pager span').textContent(), '2 of 2');
  await outlined('article a h3');
  await ask('previous article', /The best cars/);
  await ask('find atmospheres', /two distant planets/);
  await ask('Research needs action', /Highlighted.*Research/);
  assert.ok(await ui('.follow').isHidden());
  await ask('Show me the space walks article', /NASA schedules emergency spacewalks/);
  await outlined('#nasa');
  assert.ok(await ui('.pager').isHidden());
  assert.equal(await ui('.follow').innerText(), 'Open article');
  await site.locator('#nasa').evaluate(el => { el.href = '/elsewhere'; });
  await ui('.follow').click();
  await ui('[role=status]').filter({ hasText: /Rescan/ }).waitFor();
  assert.equal(site.url(), start);
  await site.locator('#nasa').evaluate((el, href) => { el.href = href; }, space);
  await ask('spacewalks', /NASA/);
  await ui('.follow').click();
  await site.waitForURL(new URL(space, start).href);
  assert.doesNotMatch(JSON.stringify(storage), /Ars Technica|NASA|truck|planets|Unrelated|2026\/12/);
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1' && !url.includes('kev-worker')));
  console.log('Article discovery, local topic search, paging and confirmed opening passed.');
} finally {
  await close();
  await browser.close();
}
