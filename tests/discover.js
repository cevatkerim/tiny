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
  console.log('Discovery labels, privacy filters, stable IDs and navigation checks passed');
} finally {
  await browser.close();
}
