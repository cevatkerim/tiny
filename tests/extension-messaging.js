// Chromium can preserve the isolated world's original sender URL while an
// app changes routes. All interactions after activation use the on-page bar.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve('public/sample.wav')],
});
const app = await fixture(browser, { debug: false, storage: { 'tiny:delay': 2000 } });
try {
  const { site, siteOrigin, local, storage, requests } = app;
  const { bar, type, status, result } = assistantUI(app.panel, site);
  site.setDefaultTimeout(7500);
  const documentId = await site.evaluate(() => {
    document.body.innerHTML = `
      <nav><a href="/messaging/">Messaging</a></nav>
      <main><button>Start a post</button></main>`;
    document.querySelector('nav a').onclick = event => {
      event.preventDefault();
      history.pushState({}, '', '/messaging/');
      document.querySelector('main').innerHTML = '<button>Inbox tools</button><button>Early train</button><textarea data-private></textarea>';
      document.addEventListener('focusin', e => {
        if (e.target.matches('[data-tiny-assistant]')) document.querySelector('textarea').focus();
      }, true);
      history.replaceState({}, '', '/messaging/thread/');
    };
    return window.fixtureDocument;
  });
  const popup = await app.openPopup();
  await popup.locator('#enable:enabled').check();
  await bar('.talk:enabled').waitFor();
  await popup.close();
  await type('Messages');
  await status(/Highlighted.*Messaging/);
  assert.equal(site.url(), siteOrigin + '/');
  await site.locator('nav a').click();
  await site.waitForURL(siteOrigin + '/messaging/thread/');
  await result.filter({ hasText: /Highlighted.*Messaging/ }).waitFor({ state: 'hidden' });

  // Lose one presentation update while keeping the command connection.
  await site.evaluate(() => {
    const emit = window.fixtureEvent;
    window.fixtureEvent = (event, ...args) => {
      const state = args[0]?.state;
      if (event === 'message' && state?.mode === 'idle' && /Highlighted.*Inbox tools/.test(state.message)) {
        window.fixtureEvent = emit;
        window.dropped = true;
        return false;
      }
      return emit(event, ...args);
    };
  });
  await type('Inbox tools');
  await status(/Highlighted.*Inbox tools/, 5000);
  assert.equal(await site.evaluate(() => window.dropped), true);
  assert.equal(await site.locator('textarea').inputValue(), '');
  await bar('.gear').click();
  const toggle = bar('.toggle').filter({ hasText: 'Show suggestions' });
  await toggle.click();
  await bar('.toggle[aria-checked=false]').filter({ hasText: 'Show suggestions' }).waitFor();
  const saved = 'tiny:site:' + siteOrigin, session = 'tiny:display:' + siteOrigin;
  for (let i = 0; i < 100 && local[saved]?.suggestions !== false; i++) await delay(25);
  assert.equal(local[saved]?.suggestions, false);
  assert.equal(storage[session]?.suggestions, false);
  await bar('.options .close').click();

  await site.context().grantPermissions(['microphone']);
  await bar('.talk').click();
  await bar('.bar[data-mode=listening]').waitFor({ timeout: 60000 });
  await status(/early train/i, 15000);
  await bar('.talk').click();
  await status(/Highlighted.*Early train/, 15000);
  assert.equal(await site.evaluate(() => window.fixtureDocument), documentId);
  assert.equal(site.url(), siteOrigin + '/messaging/thread/');
  assert.ok(!app.panel);
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1'));
  // The initial URL path may differ. The sender origin, active tab,
  // document identity, main frame and independently read live URL may not.
  const refusals = await app.background.evaluate(async ({ documentId, origin, other }) => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const sender = { id: chrome.runtime.id, tab, documentId, origin, url: origin + '/', frameId: 0 };
    const msg = { to: 'broker', op: 'overlay', href: tab.url, action: 'preferences', value: { dim: false } };
    const bad = [
      { url: other + '/' }, { origin: other }, { frameId: 1 }, { tab: { ...tab, id: tab.id + 1 } },
      { tab: { ...tab, active: false } }, { documentLifecycle: 'cached' }, { documentId: 'stale' },
    ];
    const results = [];
    for (const change of bad) results.push(await window.fixtureEvent('message', msg, { ...sender, ...change }));
    results.push(await window.fixtureEvent('message', { ...msg, href: origin + '/' }, sender));
    return results;
  }, { documentId, origin: siteOrigin, other: app.otherOrigin });
  assert.ok(refusals.every(reply => reply.ok && reply.result === false));
  assert.equal(local[saved].dim, true);

  // A dropped request must not look like a frozen mic or replay itself.
  await site.evaluate(() => {
    const send = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = message => {
      if (message.action !== 'type') return send(message);
      chrome.runtime.sendMessage = send;
      return Promise.resolve({ ok: false });
    };
  });
  await type('Inbox tools');
  await status(/couldn’t confirm the command/);
  await bar('.dismiss').click();
  await type('Inbox tools');
  await status(/Highlighted.*Inbox tools/);
  console.log('Messaging navigation preserved typing, saved settings and local speech in one document.');
} finally {
  await app.close();
  await browser.close();
}
