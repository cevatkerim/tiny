// Exercise the packaged overlay and controller through a same-document
// route change. Only the fixture's loopback servers can receive requests.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

async function check(browser, debug) {
  const { panel, site, host, background, close, activate, requests } = await fixture(browser, { debug });
  const { ui, dock, bar, result, type, status } = assistantUI(panel, site);
  const home = site.url();
  const mode = debug ? 'labelled radios' : 'custom filters';
  site.setDefaultTimeout(10000);
  try {
    const original = await site.evaluate(radios => {
      document.body.innerHTML = `
        <style>
          main { margin: 150px 48px 0 }
          .filters { display: flex; gap: 8px }
          .filters label, .filters div { cursor: pointer; border: 1px solid; border-radius: 20px; padding: 6px 12px }
        </style>
        <nav><a href="/">Home</a> <a id="bell" href="/notifications/">Notifications</a></nav>
        <main><h1>Latest updates</h1><button>Start a post</button></main>`;
      window.filterClicks = 0;
      document.querySelector('#bell').addEventListener('click', event => {
        event.preventDefault();
        history.pushState({}, '', '/notifications/');
        document.querySelector('main').innerHTML = `
          <h1>Notifications</h1>
          <div class="filters"></div>
          <div role="feed">${'<article><button>More options</button><button>View update</button></article>'.repeat(16)}</div>`;
        const group = document.querySelector('.filters');
        group.innerHTML = ['All', 'Jobs', 'My posts', 'Mentions'].map((name, i) => radios
          ? `<input type="radio" name="scope" id="scope-${i}" hidden><label for="scope-${i}">${name}</label>`
          : `<div><span>${name}</span></div>`).join('');
        group.addEventListener('click', () => window.filterClicks++);
      });
      return window.fixtureDocument;
    }, debug);
    await activate(true);
    if (debug) {
      await ui('.site.connected').waitFor();
      await ui('#prefetch').click();
      await ui('#semantic').check();
      await ui('#semantic:enabled:checked').waitFor();
    }

    async function find(text, label, target) {
      await type(text);
      await status(new RegExp('Highlighted.*' + label + '|No .*match|Try again|page changed', 'i'));
      const message = await result.innerText();
      console.log(mode, text, message);
      assert.match(message, new RegExp('Highlighted.*' + label, 'i'));
      await bar('.bar[data-mode=idle]').waitFor();
      const box = await target.boundingBox();
      const ring = await site.locator('[data-tiny-guide-highlight]').boundingBox();
      assert.ok(ring && Math.abs(ring.x + ring.width / 2 - box.x - box.width / 2) < 2 &&
        Math.abs(ring.y + ring.height / 2 - box.y - box.height / 2) < 2, 'Wrong highlight for ' + text);
      assert.equal(await site.evaluate(() => window.fixtureDocument), original);
      assert.equal(await site.evaluate(() => window.filterClicks), 0);
    }
    const bell = site.locator('#bell');
    await find('Notifications', 'Notifications', bell);
    assert.equal(site.url(), home);
    await bell.click(); // The visitor uses the app's own client-side router.
    await site.waitForURL(home + 'notifications/');
    const filter = name => site.locator('.filters > :is(label,div)').filter({ hasText: name });
    await filter('My posts').waitFor();
    // Collapsing the bar may hide the old status without actually clearing it.
    await result.filter({ hasText: /Highlighted.*Notifications/ }).waitFor({ state: 'detached', timeout: 5000 });
    await site.locator('[data-tiny-guide-highlight]').waitFor({ state: 'detached', timeout: 5000 });
    if (!debug) {
      // The service can restart independently of the already-mounted site UI.
      await dock.waitFor({ state: 'attached' });
      await host.reload();
      assert.equal(await dock.count(), 1);
    }
    await find('my posts', 'My posts', filter('My posts'));
    assert.ok(await bar('.follow').isHidden());
    if (debug) {
      await ui('#commands').click();
      const latest = ui('.debug-command').first();
      await latest.locator('.command-text').filter({ hasText: 'my posts' }).waitFor({ state: 'attached' });
      assert.match(await latest.locator('.command-note').textContent(), /local control/i);
      assert.equal(await latest.locator('[data-tone=embed],[data-tone=device]').count(), 0);
      assert.equal(await ui('.debug-calls').textContent(), '0');
      await ui('#controls').click();
      await ui('button.control-row.active').filter({ hasText: 'My posts' }).waitFor();

      // Simulate a delayed action across a route with no tabs.onUpdated.
      // The old action must be invalidated before the next request runs.
      await background.evaluate(() => {
        const emit = window.fixtureEvent;
        window.fixtureEvent = (name, ...args) => name === 'updated' ? undefined : emit(name, ...args);
      });
      await site.evaluate(() => {
        const original = window.__tinyGuide;
        window.__tinyGuide = request => {
          if (request.op !== 'highlight') return original(request);
          window.__tinyGuide = original;
          return new Promise(resolve => { window.finishOld = () => resolve(original(request)); });
        };
      });
      await type('Mentions');
      await site.waitForFunction(() => !!window.finishOld);
      await bar('.bar[data-mode=looking]').waitFor();
      await site.evaluate(() => history.replaceState({}, '', '?scope=mine'));
      await bar('.bar[data-mode=idle]').waitFor();
      await site.evaluate(() => window.finishOld());
      assert.equal(await site.locator('[data-tiny-guide-highlight]').count(), 0);
      await find('Where can I see my posts?', 'My posts', filter('My posts'));
    } else {
      // Some app shells replace the overlay host when rendering a subroute.
      await dock.evaluate(host => {
        host.remove();
        history.pushState({}, '', '/notifications/list/');
      });
      await find('Mentions', 'Mentions', filter('Mentions'));
      assert.equal(await dock.count(), 1);
      for (let i = 0; i < 2; i++) {
        await dock.evaluate(host => host.remove());
        await dock.waitFor({ state: 'attached' });
      }
      await find('My posts filter', 'My posts', filter('My posts'));
      assert.equal(await dock.count(), 1);
    }
    assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1' && !url.includes('kev-worker')));
  } finally { await close(); }
}

// A feed can trigger indexing again while the visitor considers Open link.
// A replacement with the same label and URL is still a different target.
async function checkFeed(browser) {
  const { panel, site, close, activate } = await fixture(browser);
  const { ui, bar, ask, status } = assistantUI(panel, site);
  const home = site.url();
  try {
    await site.evaluate(() => {
      document.body.innerHTML = '<nav><a href="/about">About</a></nav><main><h1>Latest updates</h1></main>';
    });
    await activate(true);
    await ui('.site.connected').waitFor();
    await ui('#prefetch').click();
    await ui('#semantic').check();
    await ui('#semantic:enabled:checked').waitFor();
    async function appendStory(path, title, count) {
      await site.evaluate(({ path, title }) => {
        document.querySelector('main').insertAdjacentHTML('beforeend',
          '<article><h2><a href="' + path + '">' + title + '</a></h2></article>');
      }, { path, title });
      await ui('#prefetch').click();
      await ui('#index-state').filter({ hasText: count + ' indexed' }).waitFor();
    }
    await ask('About', /Highlighted.*About/);
    await site.locator('nav a').evaluate(link => link.replaceWith(link.cloneNode(true)));
    await appendStory('/birds', 'How birds navigate at night', 1);
    await bar('.follow').click();
    await status(/Rescan/);
    assert.equal(site.url(), home);
    await ask('About', /Highlighted.*About/);
    await appendStory('/space', 'Astronauts finish repairs in orbit', 2);
    await bar('.follow').click();
    await site.waitForURL(home + 'about', { timeout: 5000 });
    console.log('After a feed rescan only the original highlighted link could be opened.');
  } finally { await close(); }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  await checkFeed(browser);
  await check(browser, true);
  await check(browser, false);
} finally { await browser.close(); }
