import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const { panel, site, close, activate, storage, requests } = await fixture(browser);
try {
  const ui = sel => panel.locator('#tiny').locator(sel);
  const home = site.url(), key = 'tiny:content:v2:' + new URL(home).origin;
  const reads = [], errors = [];
  panel.setDefaultTimeout(20000);
  panel.on('pageerror', err => errors.push(err));
  const html = '<main><p>Our accordion instrument guide has helpful tips for advanced players.</p></main>';
  let resume;
  const waiting = new Promise(resolve => { resume = resolve; });
  let blocked;
  const started = new Promise(resolve => { blocked = resolve; });
  const targets = ['private', 'locked', 'blocked', 'large', 'wrong', 'jump', 'slow', 'guide', 'limit', 'after'];
  await site.route(home + '**', async route => {
    const target = new URL(route.request().url()).pathname.slice(1);
    if (!target) {
      return route.fulfill({ contentType: 'text/html', body: '<main>' +
        '<a href="/reference">Add to cart</a><a href="/library">Delete</a>' +
        '<a href="/offers">Order now</a><a data-action="buy" href="/plans">Explore plans</a>' +
        '<a href="/courses">Count me in</a><a href="/garden">Take my money</a>' +
        '<a href="/catalog">Details</a><a href="/catalog">Order now</a>' +
        targets.map((path, i) => '<a href="/' + path + '">Guide ' + i + '</a>').join(' ') +
        '<a href="/guide">Another label</a><a href="/delete">Delete</a>' +
        '<a href="/login">Sign in</a><a href="/order?item=abc">Order</a></main>' });
    }
    reads.push(target);
    const headers = { 'content-type': 'text/html' };
    if (target === 'blocked') headers['x-robots-tag'] = 'noindex';
    if (target === 'large') headers['content-length'] = String(10 * 1024 * 1024);
    if (target === 'wrong') headers['content-type'] = 'application/json';
    if (target === 'locked') headers['cache-control'] = 'private';
    if (target === 'jump') return route.fulfill({status: 302, headers: { location: home + 'unexpected' }});
    if (target === 'limit') return route.fulfill({status: 429});
    if (target === 'slow' && reads.filter(path => path === 'slow').length === 1) {
      blocked();
      await waiting;
    }
    await route.fulfill({ headers, body: html });
  });
  await site.reload();
  await activate(true);
  await ui('.site.connected').waitFor();
  await ui('#prefetch').click();
  await ui('#semantic').check();
  await ui('#linked:enabled').waitFor();
  assert.equal(await ui('#linked').isChecked(), false);
  assert.deepEqual(reads, []);
  const slowRequest = site.waitForRequest(home + 'slow', { timeout: 20000 });
  await ui('#linked').check();
  await Promise.all([started, slowRequest]);
  assert.ok(!storage[key].stories.length);
  assert.deepEqual(reads, ['locked','blocked','large','wrong','jump','slow']);
  const cancelled = site.waitForEvent('requestfailed', { predicate: r => r.url() === home + 'slow', timeout: 8000 });
  await ui('#linked').uncheck();
  await cancelled;
  resume();
  await ui('#linked:enabled').waitFor();
  assert.equal(storage[key].linkId, null);
  assert.equal(storage[key].stories.length, 0);
  assert.ok(!reads.includes('guide'));

  await ui('#linked').check();
  await ui('#linked-state').filter({ hasText: 'Paused by site' }).waitFor({ timeout: 35000 });
  assert.deepEqual(storage[key].stories.map(r => r.path), ['/slow','/guide']);
  assert.ok(!reads.includes('after'));
  assert.ok(!reads.includes('unexpected'));
  assert.equal(reads.filter(r => r === 'guide').length, 1);
  assert.doesNotMatch(JSON.stringify(storage), /accordion|advanced players/);
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1'));
  await ui('#index').click();
  await ui('#clear-index').click();
  await ui('#prefetch').click();
  await ui('#semantic:enabled').waitFor();
  assert.equal(storage[key], undefined);
  assert.deepEqual(errors, []);
  console.log('Same-site filtering, responses, cancellation, limits, session clearing passed.');
} finally {
  await close();
  await browser.close();
}
