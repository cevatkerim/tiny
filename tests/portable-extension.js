// Real Firefox/WebKit engines, packaged extension code, workers and CSP.
// The WebExtension API boundary and microphone input are simulated.
import assert from 'node:assert/strict';
import { fixtureMic } from './fixture-mic.js';
import { readFileSync } from 'node:fs';
import { firefox, webkit } from 'playwright-core';
import demo from '../examples/reading-room.mjs';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

async function check(engine, target) {
  const dist = 'dist/extension-' + target;
  const manifest = JSON.parse(readFileSync(dist + '/manifest.json'));
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.optional_host_permissions, ['https://*/*', 'http://*/*']);
  assert.equal(manifest.background.persistent, target === 'firefox' ? undefined : false);
  assert.deepEqual(manifest.background.scripts, ['background.js']);
  assert.equal(manifest.side_panel, undefined);
  if (target === 'firefox') {
    assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions.required, ['none']);
    for (const file of ['manifest.json', 'panel.js', 'background.js']) {
      assert.doesNotMatch(readFileSync(dist + '/' + file, 'utf8'), /openrouter\.ai/i);
    }
  } else assert.deepEqual(manifest.background.preferred_environment, ['document']);

  const browser = await engine.launch({
    executablePath: engine.executablePath(),
    ...(engine === firefox && { firefoxUserPrefs: { 'media.autoplay.default': 0 } }),
  });
  let app;
  try {
    app = await fixture(browser, { dist, debug: false });
    const { site, background, siteOrigin } = app;
    const errors = [];
    site.context().setDefaultTimeout(14000);
    site.context().on('weberror', err => { errors.push(err.error().message); console.error(err.error().message); });
    await site.route(siteOrigin + '/**', async route => {
      const response = demo.fetch(new Request(route.request().url()));
      await route.fulfill({ contentType: 'text/html;charset=UTF-8', body: await response.text() });
    });
    await site.reload();
    const popup = await app.openPopup();
    await popup.locator('#enable:enabled').waitFor();
    assert.equal(await site.locator('[data-tiny-assistant]').count(), 0);
    await popup.locator('#enable').check();
    await popup.locator('#reveal').selectOption('always');
    await popup.locator('#language').selectOption('uk');
    await popup.waitForFunction(() => document.querySelector('#tiny').shadowRoot.querySelector('#language').value === 'uk');
    await popup.locator('#language').selectOption('auto');
    await popup.locator('#fallback').waitFor();
    assert.equal(await popup.locator('#fallback').inputValue(), 'uk');
    assert.equal(app.prompts.length, 1);
    await Promise.all([popup.waitForEvent('close'), popup.locator('#debug').click()]);
    const panel = app.panel;
    const { ui, bar, ask, reveal, type, status } = assistantUI(panel, site);
    await ui('.site.connected').waitFor();
    assert.equal(await ui('.settings').isVisible(), target !== 'firefox');
    await ask('Find dental insurance', /Highlighted.*dental/i);
    await ui('#prefetch').click();
    await ui('#semantic').check();
    await ui('#index-state').filter({ hasText: '5 indexed' }).waitFor({ timeout: 60000 });
    await ask('astronauts fixing a cooling failure', /Two spacewalks/);
    console.log(engine.name(), 'activation, detached Debug, typing and local MiniLM passed');

    await reveal();
    const [voice] = await Promise.all([site.context().waitForEvent('page'), bar('.talk').click()]);
    await voice.locator('#speak:enabled').waitFor();
    assert.equal(await voice.locator('#language').textContent(), 'Auto-detect · Ukrainian');
    await voice.route('**/fixture.wav', route => route.fulfill({ path: 'public/sample.wav' }));
    await voice.evaluate(fixtureMic, engine === webkit);
    await voice.locator('#speak').click();
    await voice.locator('#language').filter({ hasText: /Auto-detect · English/ }).waitFor({ timeout: 60000 })
      .catch(async err => { console.error(await voice.locator('p').textContent()); throw err; });
    if (await voice.locator('#speak').isEnabled()) await voice.locator('#speak').click();
    await ui('.debug-command').first().filter({ hasText: /early train|to the coast/i }).waitFor();
    assert.match(await ui('.debug-command').first().locator('.command-note').textContent(), /TinyLID detected English/);
    assert.ok(app.requests.some(url => url.endsWith('/tinylid.bin.gz')));
    await bar('.bar[data-mode=idle]').waitFor();
    if (!voice.isClosed()) await voice.waitForEvent('close');
    assert.ok(app.requests.every(url => new URL(url).hostname === '127.0.0.1'));
    console.log(engine.name(), 'voice window, local TinyASR transcription and dispatch passed');

    await panel.close();
    await background.reload(); // simulate event-page eviction, preserving the site and grant
    await reveal();
    await bar('.keyboard').click();
    await bar('.typing input').fill('Find dental insurance');
    await bar('.typing input').press('Enter');
    await bar('[role=status]').filter({ hasText: /Highlighted.*dental/i }).waitFor();

    // Keep the content script alive while the site changes views with Debug closed.
    await site.evaluate(() => {
      const nav = document.createElement('nav');
      nav.innerHTML = '<a href="/messaging/">Messaging</a>';
      nav.querySelector('a').onclick = event => {
        event.preventDefault();
        history.pushState({}, '', '/messaging/');
        nav.innerHTML = '<button>My posts</button>';
        history.replaceState({}, '', '/messaging/thread/');
      };
      document.body.prepend(nav);
    });
    await type('Messages');
    await status(/Highlighted.*Messaging/);
    await site.getByRole('link', { name: 'Messaging', exact: true }).click();
    await site.waitForURL(siteOrigin + '/messaging/thread/');
    await type('My posts');
    await status(/Highlighted.*My posts/);
    console.log(engine.name(), 'commands after in-app navigation with Debug closed passed');

    await background.reload();
    await app.revoke([...app.permissions]);
    await site.locator('[data-tiny-assistant]').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'event-page restart and revocation passed');
  } finally { await app?.close(); await browser.close(); }
}

for (const [engine, target] of [[firefox, 'firefox'], [webkit, 'safari']]) {
  if (!process.argv[2] || process.argv[2] === engine.name()) await check(engine, target);
}
