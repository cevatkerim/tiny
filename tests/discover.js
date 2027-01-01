// Standalone Chromium checks with an in-memory page. No demo or build required.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const page = await browser.newPage();
  await page.route('https://example.test/**', route => {
    if (route.request().url().endsWith('/article-route.js')) {
      return route.fulfill({ path: 'engine/article-route.js', contentType: 'text/javascript' });
    }
    if (route.request().url().endsWith('/discover.js')) {
      return route.fulfill({ path: 'engine/discover.js', contentType: 'text/javascript' });
    }
    return route.fulfill({ contentType: 'text/html', body: `
      <nav><a href="/home" aria-current="page">Home</a></nav>
      <div role="navigation">
        <a href="?tab=reports"><span>Reports</span></a>
        <a href="/log%2Dout">Exit</a><a href="/?token=abc">Token</a>
        <a href="/destroy">Remove</a><a href="javascript:void(0)">Run</a>
        <a href="https://example.org/">External</a><a href="/bundle" download>Save</a>
        <a href="https://user:pass@example.test/help">Help</a>
      </div>
      <main>
        <h1>Overview</h1><h2 style="opacity:0">Hidden</h2>
        <article><h2>Weekly site traffic</h2><strong>42 visits</strong></article>
        <div role="heading" aria-level="3">Orders</div>
        <a href="/docs">Read docs</a><button>Print</button><button>Print</button>
        <select aria-label="Period"><option>Hidden value</option></select>
        <label>Filter<input value="Hidden input"></label>
        <span id="controls">Settings</span><div role="button" aria-labelledby="controls">Other</div>
        <table><tr><td>Customer</td><td><button aria-label="Save receipt">Save</button></td></tr></table>
        <p>Unrelated prose</p><label>Credentials<input type="password"></label>
        <div class="account"><button>Ada</button></div><dialog open><button>OK</button></dialog>
        <div hidden><button>Hidden</button></div><button disabled>Disabled</button>
        <button data-private>Private</button><button data-guide-ignore>Ignored</button>
        <button>Call 555-123-4567</button><button>someone@example.test</button>
        <h3>Order 7bdd7ef7-0348-4844-8e38-edb302524bc7</h3>
      </main>
      <script type="module">
        import {discover, canFollow} from '/discover.js';
        for (const el of document.querySelectorAll('input,select')) {
          Object.defineProperty(el, 'value', { get() { throw Error('Read a form value'); } });
        }
        window.items = discover();
        window.canFollow = canFollow;
      </script>` });
  });
  await page.goto('https://example.test/home');
  assert.deepEqual(await page.evaluate(() => items.map(i => i.label)), [
    'Navigation · Home', 'Navigation · Reports', 'Heading · Overview', 'Heading · Weekly site traffic', 'Heading · Orders',
    'Link · Read docs', 'Button · Print', 'Button · Print', 'Select · Period', 'Field · Filter',
    'Button · Settings', 'Button · Save receipt',
  ]);
  const ids = await page.evaluate(() => items.map(i => i.id));
  assert.equal(new Set(ids).size, ids.length);
  await page.reload();
  assert.deepEqual(await page.evaluate(() => items.map(i => i.id)), ids);
  assert.deepEqual(await page.evaluate(() => items.filter(canFollow).map(i => i.name)), ['Home', 'Reports']);
  assert.deepEqual(await page.evaluate(() => {
    const item = items[1];
    item.element.hidden = true;
    const hidden = canFollow(item);
    item.element.hidden = false;
    item.element.href = '/changed';
    const changed = canFollow(item);
    item.element.href = item.href;
    item.element.remove();
    return [hidden, changed, canFollow(item)];
  }), [false, false, false]);

  const bar = await page.evaluate(async () => {
    const { discover, canFollow } = await import('/discover.js');
    document.body.innerHTML = `
      <header><nav role="navigation" aria-label="Primary">
        <a id="alerts" href="/notifications/" aria-label="Notifications, 3 unread">
          <div><span>Notifications</span><span aria-hidden="true">3</span></div>
        </a>
        <a href="/news"><div role="presentation"><p>News.</p></div></a>
        <a href="/jobs"><div><span>Jobs</span> <span>(12)</span></div></a>
        <a href="/docs"><div aria-hidden="true">Decorative</div><p>Office 365</p></a>
        <button aria-label="Messages (99+)"><div><span>Messages</span></div></button>
        <div role="link"><div><p>Help</p></div></div>
        <div role="tab"><div>Following</div></div>
        <a role="menuitem" href="/manage"><div>Manage</div></a>
        <a role="button" href="/more"><div>More</div></a>
        <a href="/activity" aria-label="Recent activity"><div>Updates</div></a>
        <a href="/clear" aria-label="Clear all notifications"><div>Notifications</div></a>
        <a href="/reset-badge" aria-label="Notifications"><div>Notifications</div></a>
        <a href="/fake" aria-label="Delete notifications"><div>Notifications</div></a>
        <a href="/hidden" aria-labelledby="unknown"><div>Public</div></a>
        <a href="/secret" aria-label="Password"><div>Public</div></a>
        <a href="/email" aria-label="Public"><div>someone@example.test</div></a>
        <a href="/private"><div data-private>Personal</div></a>
        <a href="https://elsewhere.test/"><div>External</div></a>
      </nav></header>
      <main>
        <article><header><a href="/post"><div><p>Article body</p></div></a></header></article>
        <a href="/other"><div>Unrelated prose</div></a>
      </main>`;
    const menus = discover(document, { includeLinks: true });
    const alerts = menus[0];
    alerts.element.setAttribute('aria-label', 'Notifications, 4 unread');
    const same = discover()[0].id === alerts.id && canFollow(alerts);
    alerts.element.setAttribute('aria-label', 'Clear all Notifications');
    const unsafe = canFollow(alerts);
    return { names: menus.map(i => [i.label, !!i.href]), same, unsafe };
  });
  assert.deepEqual(bar, { names: [
    ['Navigation · Notifications', true], ['Navigation · News', true], ['Navigation · Jobs', true],
    ['Navigation · Office 365', true], ['Button · Messages', false], ['Link · Help', false],
    ['Button · Following', false], ['Button · Manage', false], ['Button · More', false],
    ['Link · Updates', false], ['Link · Clear all notifications', false],
  ], same: true, unsafe: false });

  const badges = await page.evaluate(async () => {
    const { discover, canFollow } = await import('/discover.js');
    document.body.innerHTML = `
      <nav>
        <a href="/news">Notifications <sup>3</sup></a>
        <a href="/updates">Notifications <span class="badge">3</span></a>
        <a href="/more"><span>3 new notifications</span> Notifications</a>
        <a href="/alerts" aria-label="3 unread Notifications"><div>Notifications</div></a>
        <a href="/projects">Project <span>2</span></a>
        <a href="/year">2027 news</a>
        <a href="/days">3 days</a>
        <a href="/clear" aria-label="Notifications">Clear all Notifications <sup>3</sup></a>
        <a href="/second"><span class="badge">3</span> Clear all Notifications</a>
        <a href="/tab" role="tab"><div>My tab</div></a>
      </nav>`;
    return discover(document, { includeLinks: true }).map(i => [i.name, canFollow(i), !!i.href]);
  });
  assert.deepEqual(badges, [
    ...Array.from({ length: 4 }, () => ['Notifications', true, true]),
    ['Project 2', true, true], ['2027 news', true, true], ['3 days', true, true],
    ['Clear all Notifications', false, false], ['Clear all Notifications', false, false],
    ['My tab', false, false],
  ]);

  const tabs = await page.evaluate(async () => {
    const { discover } = await import('/discover.js');
    document.body.innerHTML = `<main>
      <a role="tab" href="#"><div>Invoices</div></a>
      <div role="tab"><div>Prices</div></div>
      <nav><a href="/overview" onclick="return false"><div>Summary</div></a>
        <a href="/delete" onclick="return false"><div>Delete</div></a>
        <a href="javascript:void(0)"><div>Broken</div></a>
      </nav>
    </main>`;
    return discover(document, { includeLinks: true }).map(i => [i.name, !!i.href]);
  });
  assert.deepEqual(tabs, [['Invoices', false], ['Prices', false], ['Summary', false]]);

  const crowd = await page.evaluate(async () => {
    const { discover } = await import('/discover.js');
    document.body.innerHTML = '<main>' + '<button>Comment</button>'.repeat(220) +
      '<article><h2><a href="/story">A headline in the feed</a></h2></article></main>' +
      '<header><div role="navigation"><a href="/alerts"><div>Notifications</div></a></div></header>';
    return discover().map(i => i.label);
  });
  assert.equal(crowd.length, 201);
  assert.equal(crowd.filter(label => label === 'Navigation · Notifications').length, 1);
  assert.equal(crowd.at(-1), 'Article · A headline in the feed');
  console.log('Discovery labels, privacy filters, stable IDs and navigation checks passed');
} finally {
  await browser.close();
}
