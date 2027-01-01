// Run directly with Node. Chromium reads the source modules and fixture only.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { eligiblePath, eligibleSource } from '../engine/page-links.js';
import { readablePath } from '../engine/semantic.js';

const origin = 'https://news.test';
const article = '/2026/12/29/health/what-a-dental-plan-actually-covers';
assert.equal(eligibleSource(origin), true);
for (const path of ['/', '/help', '/help/library/history', '/docs/getting-started/',
  '/docs/v2/', '/docs/v2.1/guide.html', '/about.htm', article]) {
  assert.equal(eligiblePath(path, origin), true, path);
  assert.equal(eligibleSource(origin + path), true, path);
}
for (const path of ['/dashboard', '/billing', '/my/orders', '/workspace', '/subscribe', '/login', '/sign-out',
  '/private/stories', '/settings', '/messages/latest', '/preferences', '/profile', '/cart', '/vote',
  '/help?tab=overview', '/news#section', '/help?', '/help#', '/search/123', '/stories/deadbeef', '/download',
  '/docs/../help', '/docs/%2e%2e/help', '/docs/v2/123', '/docs/v123456789/', '/docs/v1/save',
  '/addtocart', '/items/deleteitem', '/placeorder.html', '/orders/new', '/paynow',
  '/completecheckout', '/clearbasket', '/basket', '/trigger', '/operations/publish', '/ops/removeall',
  '/docs/login.html', '/users/ada.htm', '/delete-item.html', '/log_out.html', '/docs/redirect.html',
  '/docs/profile_settings.html', '/docs/deadbeef.html', '/docs/a.js', '/docs/v2/data.json']) {
  assert.equal(eligiblePath(path, origin), false, path);
  assert.equal(eligibleSource(origin + path), false, path);
}
for (const href of [null, '/help', '//news.test/help', 'file:///help', 'https://user@news.test/help']) {
  assert.equal(eligibleSource(href), false, String(href));
}
for (const path of [null, '//other.test/docs', origin + '/docs', '/docs/./guide.html']) {
  assert.equal(eligiblePath(path, origin), false, String(path));
}
assert.equal(readablePath('/docs/v2/intro.html', 'file:///'), false);

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const page = await browser.newPage();
  const body = `<!doctype html>
    <nav>
      <a href="/">Home</a><a href="/news" aria-current="page">Current</a>
      <a href="/orbit">Teaser</a><a href="/docs/">Documentation</a>
      <a href="/docs">Repeated directory</a>
    </nav>
    <main>
      <article class="card"><a href="${article}"><h2>Should you get dental insurance?</h2></a></article>
      <article><h2><a href="/orbit">A walk in orbit</a></h2></article>
      <a href="/help/library/history">Version history</a>
      <a id="studio" href="/help/studio/offline">Offline editing</a>
      <a href="/help/publishing/proofs">Print proofs</a>
      <a href="docs/v2/quick-start.html">Getting started</a>
      <a href="https://news.test/about.html">About this site</a>
      <a rel="noopener NOFOLLOW" href="/no">Ignored</a>
      <a href="/account">My account</a><a href="/preferences">Preferences</a>
      <a href="/docs/intro?" >Query</a><a href="/docs/intro#">Fragment</a>
      <a href="/docs/%2E%2E/news">Ambiguous</a><a href="/stories/deadbeef">Identifier</a>
      <a href="https://other.test/latest">External</a>
      <a href="/news" onclick="return false">Scripted</a><a href="/file" download>File</a>
      <div class="comments"><a href="/discussion-link">From a reader</a></div>
      <a href="/post" data-method="post">Write</a><a role="button" href="/click">More</a>
      <a hidden href="/hidden">Hidden</a><a data-private href="/blocked">Private area</a>
      <form><a href="/forms">Form help</a></form>
    </main>`;
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (/^\/engine\/[a-z-]+\.js$/.test(pathname)) {
      return route.fulfill({ path: pathname.slice(1), contentType: 'text/javascript' });
    }
    if (route.request().isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body });
    return route.abort();
  });
  await page.goto(origin);
  const links = await page.evaluate(async () => {
    const { discover } = await import('/engine/discover.js');
    window.links = await import('/engine/page-links.js');
    window.items = discover(document, { includeLinks: true });
    const pages = links.linkedPages(items);
    for (const { id, title, path, kind } of pages) {
      const item = items.find(row => row.id === id);
      if (!item || item.name !== title || !links.validLink(item, path)) throw Error('Unbound link');
      if ((item.kind === 'article') !== (kind === 'article')) throw Error('Link kind changed');
    }
    return pages;
  });
  assert.deepEqual(links.map(p => [p.kind, p.title, p.path]), [
    ['article', 'Should you get dental insurance?', article],
    ['article', 'A walk in orbit', '/orbit'],
    ['page', 'Documentation', '/docs/'],
    ['page', 'Version history', '/help/library/history'],
    ['page', 'Offline editing', '/help/studio/offline'],
    ['page', 'Print proofs', '/help/publishing/proofs'],
    ['page', 'Getting started', '/docs/v2/quick-start.html'],
    ['page', 'About this site', '/about.html'],
  ]);
  assert.deepEqual(Object.keys(links[0]).sort(), ['id', 'kind', 'path', 'title']);
  const checks = await page.evaluate(() => {
    const element = document.querySelector('#studio');
    const item = items.find(row => row.element === element);
    const path = '/help/studio/offline';
    const valid = () => links.validLink(item, path);
    const result = [valid(), links.validLink(item, '/help/other')];
    for (const [name, value] of [['rel', 'nofollow'], ['hidden', ''], ['aria-current', 'page'], ['download', '']]) {
      element.setAttribute(name, value);
      result.push(valid());
      element.removeAttribute(name);
    }
    element.href = '/other';
    result.push(valid(), links.validLink(item, '/other'));
    element.href = path;
    element.textContent = 'New purpose';
    result.push(valid());
    element.textContent = item.name;
    result.push(valid());
    element.remove();
    result.push(valid());
    history.pushState(null, '', '/inbox');
    result.push(links.linkedPages(items).length);
    return result;
  });
  assert.deepEqual(checks, [true, false, false, false, false, false, false, false, false, true, false, 0]);

  // Use innocuous destinations and even headline markup so none of these
  // checks can pass merely because discovery filtered an obvious action URL.
  await page.goto(origin);
  const cases = await page.evaluate(async () => {
    const { discover } = await import('/engine/discover.js');
    const { actionLink, validLink, linkedPages } = await import('/engine/page-links.js');
    const container = document.querySelector('main');
    const scan = () => discover(container, { includeLinks: true });
    const blocked = [
      '<a href="/detail">Add item</a>',
      '<a href="/detail">Click here to place your order</a>',
      '<a href="/detail">Ａd\u200bd to basket</a>',
      '<a href="/detail">addtocart</a>',
      '<a href="/detail">D e l e t e item</a>',
      '<a href="/detail">Plans — start free trial</a>',
      '<a href="/detail" aria-label="Learn more">Order now</a>',
      '<a href="/detail" title="Proceed to checkout">Details</a>',
      '<a href="/detail" class="js-deleteItem">Details</a>',
      '<a href="/detail" data-testid="placeOrder">Details</a>',
      '<a href="/detail" data-add-to-cart="true">Details</a>',
      '<a href="/detail" data-intent="clearbasket">Details</a>',
      '<a href="/detail" class="btn-primary">Details</a>',
      '<a href="/detail"><img alt="Delete draft">Details</a>',
      '<a href="/detail"><svg><use href="#trash"></use></svg>Details</a>',
      '<a href="/detail">Details<span role="button">More</span></a>',
      '<a href="/detail"><input type="submit">Details</a>',
      '<form><a href="/detail">Details</a></form>',
      '<div role="button"><a href="/detail">Details</a></div>',
      '<div data-method="POST"><a href="/detail">Details</a></div>',
      '<div onclick="void 0"><a href="/detail">Details</a></div>',
      '<a href="/detail" commandfor="target">Details</a>',
      '<a href="/detail" hx-trigger="load">Details</a>',
      '<a href="/detail" x-on:click="go()">Details</a>',
      '<article><a href="/detail"><h2>Add to cart</h2></a></article>',
      '<article><a href="/detail" aria-label="Remove"><h2>How to add a heading</h2></a></article>',
      '<article data-action="run"><h2><a href="/detail">How to add a heading</a></h2></article>',
      '<article><h2><a href="/addtocart">How to add a heading</a></h2></article>',
    ];
    const missed = blocked.filter(html => {
      container.innerHTML = html;
      const items = scan();
      const item = items.find(row => row.href);
      return !item || !actionLink(item) || validLink(item, new URL(item.href).pathname) || linkedPages(items).length;
    });
    container.innerHTML = `
      <a href="/layout">How to add a heading</a>
      <a href="/guide">How to place an order safely</a>
      <article class="card order-1"><a href="/feature"><h2>Scientists add new features to a telescope</h2></a></article>`;
    const items = scan();
    const allowed = linkedPages(items).map(link => link.path);
    const item = items.find(row => row.href.endsWith('/feature'));
    const anchor = item.element.closest('a');
    anchor.parentElement.onclick = () => {};
    const lateHandler = actionLink(item) && !validLink(item, '/feature');
    anchor.parentElement.onclick = null;
    anchor.insertAdjacentHTML('beforeend', '<img alt="Buy now">');
    const lateIcon = actionLink(item) && !validLink(item, '/feature');
    return { missed, allowed, lateHandler, lateIcon };
  });
  assert.deepEqual(cases, { missed: [], allowed: ['/feature', '/layout', '/guide'], lateHandler: true, lateIcon: true });
  console.log('Public article and guide links, deduplication, source restrictions and live revalidation passed');
} finally {
  await browser.close();
}
