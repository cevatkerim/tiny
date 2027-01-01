// Run after packaging either edition. Use EXTENSION_DIR=dist/extension-kev
// for the Kev build. All requests stay on the fixture's loopback origins.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const { panel, site, close, activate, requests, storage, otherOrigin } = await fixture(browser);
try {
  const { ui, bar, ask, type, result } = assistantUI(panel, site);
  const home = site.url();
  await panel.setViewportSize({ width: 385, height: 900 });
  await site.evaluate(() => {
    document.body.innerHTML = `
      <header><nav role="navigation" aria-label="Primary">
        <a href="/" aria-current="page">Home</a>
        <a href="/messages" aria-label="Messages, 2 unread">Messages <sup>2</sup></a>
        <a id="alerts" href="/notifications" aria-label="Notifications, 3 unread" style="display:inline-flex">
          <div><span>Notifications</span><span aria-hidden="true">3</span></div>
        </a>
        <a href="https://other.invalid/notifications">Notifications</a>
        <button aria-label="Search"></button>
      </nav></header>
      <aside><button>Notification settings</button><button>Manage alerts</button></aside>
      <main><h1>Latest updates</h1><div role="feed">
        <article><h2><a href="/space">Astronauts finish repairs in orbit</a></h2></article>
        <article><h2><a href="/nature">How birds learn to navigate at night</a></h2></article>
      </div></main>`;
    document.querySelectorAll('article').forEach(article => {
      article.insertAdjacentHTML('beforeend', '<button>More options</button><button>Share</button><button>Save</button>');
    });
    document.addEventListener('click', event => {
      if (event.target.closest('a,button')) sessionStorage.clicked = 'yes';
    }, true);
  });
  await activate(true);
  await ui('.site.connected').waitFor();
  if (await ui('.kev').isVisible()) assert.ok(await ui('.kev input').isChecked());
  await ui('#prefetch').click();
  await ui('#semantic').check();
  await ui('#index-state').filter({ hasText: /^2 indexed/ }).waitFor({ timeout: 35000 });

  async function highlight(text, selector, expected) {
    const previous = site.url();
    const details = await ask(text, /Highlighted|Possible match|No .*match/);
    assert.match(await result.innerText(), expected);
    assert.equal(site.url(), previous);
    const control = site.locator(selector);
    const target = await control.boundingBox();
    const ring = await site.locator('[data-tiny-guide-highlight]').boundingBox({ timeout: 3000 });
    assert.ok(ring && Math.abs(ring.y - target.y + 5) < 1 && Math.abs(ring.x - target.x + 5) < 1 &&
      Math.abs(ring.width - target.width - 10) < 1 && Math.abs(ring.height - target.height - 10) < 1);
    assert.match(await details.locator('.command-note').textContent(), /Matched .*page control|exact page control/i);
    assert.equal(await details.locator('[data-tone=embed],[data-tone=device]').count(), 0);
    assert.equal(await site.evaluate(() => sessionStorage.clicked), undefined);
    if (await control.getAttribute('role') === 'tab') assert.ok(await bar('.follow').isHidden());
    await bar('.dismiss').click();
  }
  await highlight('Notifications.', '#alerts', /Highlighted.*Notifications/);

  // The SPA updates the count and renders a competing story. The exact
  // page label still wins, but an explicit topic request should find the story.
  await site.locator('#alerts').evaluate(el => el.setAttribute('aria-label', 'Notifications'));
  await site.locator('[role=feed]').evaluate(feed => feed.insertAdjacentHTML('afterbegin',
    '<article><h2><a href="/sleep">Why late night notifications disrupt sleep</a></h2></article>'));
  await ui('#prefetch').click();
  await ui('#index-state').filter({ hasText: /^3 indexed/ }).waitFor({ timeout: 35000 });
  await highlight('Notifications.', '#alerts', /Highlighted.*Notifications/);
  const story = await ask('Find an article about notifications and sleep.', /Highlighted.*notifications disrupt sleep/);
  assert.ok(await story.locator('[data-tone=embed]').count());
  assert.equal(site.url(), home);
  await type('Open Notifications.');
  await site.waitForURL(home + 'notifications', { timeout: 10000 });
  assert.equal(await site.evaluate(() => sessionStorage.clicked), undefined);
  assert.equal(await ui('.debug-calls').textContent(), '0');

  // A separate origin starts with an empty index. Its tab changes the
  // application state through JavaScript only, with no safe URL to follow.
  const payments = otherOrigin + '/accounting/payments';
  await site.route(payments, route => route.fulfill({ contentType: 'text/html', body: `
    <!doctype html><title>Accounting</title>
    <main>
      <h1>Accounting</h1>
      <div role="tablist" aria-label="Accounting">
        <button role="tab" aria-selected="true" aria-controls="payments">Payments</button>
        <button role="tab" aria-selected="false" aria-controls="invoices" id="invoice-tab">
          <span>Invoices</span>
        </button>
        <button role="tab" aria-selected="false">Payment methods</button>
      </div>
      <section id="payments" role="tabpanel">
        <h2>Payments</h2><button>Manage auto-debit</button>
        <p>Auto-debit collects outstanding invoices automatically on the payment due date.</p>
        <article><h3><a href="/guides/renewals">How automatic renewals work</a></h3></article>
        <div data-private>Internal reconciliation reference</div>
      </section>
      <section id="invoices" role="tabpanel" hidden><h2>Invoices</h2></section>
    </main>
    <script>
      document.querySelector('#invoice-tab').onclick = () => {
        sessionStorage.clicked = 'yes';
        document.querySelector('#payments').hidden = true;
        document.querySelector('#invoices').hidden = false;
      };
    </script>` }));
  await site.goto(payments);
  await activate(true, 2);
  await ui('.site.connected').filter({ hasText: new URL(otherOrigin).host }).waitFor();
  await ui('#prefetch').click();
  await ui('#semantic').check();
  await ui('#linked').check();
  await ui('#linked-state').filter({ hasText: 'Unavailable on this page' }).waitFor();
  assert.equal(await ui('#index-state').innerText(), '0 indexed');
  await highlight('Where can I find my invoices?', '#invoice-tab', /Highlighted.*Invoices/);
  await highlight('Open Invoices', '#invoice-tab', /Highlighted.*Invoices/);
  assert.ok(await site.locator('#payments').isVisible());
  assert.ok(await site.locator('#invoices').isHidden());
  assert.deepEqual(storage['tiny:content:v2:' + otherOrigin].stories, []);
  assert.doesNotMatch(JSON.stringify(storage), /Internal reconciliation reference|collects outstanding invoices/);
  assert.ok(!requests.includes(otherOrigin + '/guides/renewals'));
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1' && !url.includes('kev-worker')));
  console.log('Navigation and invoice tabs matched locally. Only an explicit safe link changed the page.');
} finally {
  await close();
  await browser.close();
}
