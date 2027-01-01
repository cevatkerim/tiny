// Exercise the packaged Chrome bridge, controller, panel and overlay together.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { fixture } from './extension-fixture.js';
import { assistantUI } from './assistant-ui.js';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const app = await fixture(browser);
const { panel, site, storage, local, requests } = app;
try {
  const { ui, bar, type, status } = assistantUI(panel, site);
  for (const view of [panel, site]) view.setDefaultTimeout(12000);
  await panel.setViewportSize({ width: 385, height: 885 });
  await site.evaluate(() => {
    document.body.innerHTML = `
      <style>nav {display:flex;gap:12px}a,button{padding:10px;font:16px sans-serif}
        aside{position:fixed;right:10px;bottom:10px}</style>
      <nav><a href="/">Home</a><a href="/network">Network</a>
        <a href="/jobs">Jobs</a><span id="label" hidden>Inbox</span>
        <a id="chat" aria-labelledby="label" href="/messaging/?trackingId=opaqueFixtureValueForToolbarOnly">Messaging</a>
        <a id="notice" href="/notifications/" style="display:contents"><span>Notifications</span></a>
        <button>More</button></nav>
      <aside><button>Messages</button></aside>
      <main>
        <button disabled>Export report</button><button data-private>Private sentinel</button>
        <a href="/delete">Delete draft</a><button aria-labelledby="unknown">Missing label</button>
        <button hidden>Hidden sentinel</button><input type="password" value="Value sentinel">
        <a href="https://partner.invalid/">Visit partner</a>
        <div id="actions"></div>
      </main>`;
    document.querySelector('#actions').attachShadow({mode:'open'}).innerHTML =
      '<button aria-label="Saved posts"></button><button title="Shortcuts"></button>';
    document.addEventListener('click', event => {
      if (event.target.closest('button,a')) window.clicked = true;
    }, true);
  });
  const start = site.url();
  await app.activate(true);
  await ui('.site.connected').waitFor();
  await ui('#controls').click();
  const search = ui('#control-search'), list = ui('#control-list');
  const found = text => ui('button.control-row').filter({ hasText: text });
  await found('Messaging').waitFor();
  await found('Saved posts').waitFor();
  await search.fill('inbox');
  assert.equal(await ui('button.control-row').count(), 1);
  assert.match(await list.innerText(), /Messaging/);
  await search.fill('notifications');
  assert.equal(await ui('button.control-row').count(), 1);
  await found('Notifications').click();
  await status(/Highlighted.*Notifications/);
  await bar('.dismiss').click();
  await search.fill('');
  await type('Where can I see my messages?');
  await status(/Highlighted.*Messaging/);
  await ui('button.control-row.active').filter({hasText:'Messaging'}).waitFor();
  assert.ok(await bar('.follow').isHidden());
  await panel.mouse.move(2,2);
  const shot = process.env.CONTROL_SCREENSHOT;
  if (shot) await panel.screenshot({path:shot + '-found.png'});
  await ui('#controls-skipped').click();
  assert.equal(await ui('button.control-row').count(), 0);
  assert.doesNotMatch(await list.textContent(), /sentinel|opaqueFixture/);
  for (const reason of ['private','hidden','disabled','external','action','reference']) {
    assert.match(await list.innerText(), new RegExp(reason, 'i'));
  }
  if (shot) await panel.screenshot({path:shot + '-skipped.png'});
  await search.fill('disabled');
  assert.equal(await ui('.control-row').count(), 1);
  await search.fill('');
  await ui('#controls-found').click();
  await bar('.dismiss').click();
  await site.evaluate(() => {
    document.getElementById('notice').remove();
    document.getElementById('actions').shadowRoot.querySelector('button').setAttribute('aria-label','Bookmarks');
  });
  await found('Bookmarks').waitFor();
  assert.equal(await found('Notifications').count(), 0);
  await type('Notifications.');
  await status(/No matching control.*Controls/);
  assert.equal(await site.locator('[data-tiny-guide-highlight]').count(), 0);
  assert.equal(await site.evaluate(() => !!window.clicked), false);
  assert.equal(site.url(), start);
  assert.doesNotMatch(JSON.stringify({storage,local}), /opaqueFixture|sentinel|Saved posts|Bookmarks|Messaging|Inbox|Shortcuts/);
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1' && !url.includes('kev-worker')));
  console.log('Debug control filters, highlight, destination ranking, automatic refresh and local handling passed.');
} finally {
  await app.close();
  await browser.close();
}
