// Run npm run build:extension first. Chrome's permissions and tab events
// are simulated. The packaged panel, page adapter, CSP and TinyASR are real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const manifest = JSON.parse(readFileSync('dist/extension/manifest.json'));
assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'offscreen', 'scripting', 'sidePanel', 'storage']);
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.host_permissions, undefined);
assert.deepEqual(manifest.optional_host_permissions, ['https://*/*', 'http://*/*']);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve('public/sample.wav')],
});
const { panel, site, host, close, activate, openPopup, storage, requests, otherOrigin } = await fixture(browser);
try {
  const { ui, dock, bar, reveal, type, status } = assistantUI(panel, site);
  const errors = [];
  for (const p of [site, panel, host]) {
    p.setDefaultTimeout(7500);
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (/content security policy/i.test(m.text())) errors.push(m.text()); });
  }
  await panel.setViewportSize({ width: 360, height: 780 });
  const button = name => ui('.row').filter({ hasText: name });
  const mapSize = n => ui('#map span').filter({ hasText: new RegExp('^' + n + '$') }).waitFor({ state: 'attached' });
  const overlay = site.locator('[data-tiny-guide-highlight]');
  // A toolbar click grants activeTab. Only the explicit switch enables Tiny.
  const popup = await openPopup();
  await popup.locator('#enable:enabled').waitFor();
  assert.ok(!await popup.locator('#enable').isChecked());
  assert.equal(await popup.locator('#host').innerText(), new URL(site.url()).host);
  assert.equal(await dock.count(), 0);
  assert.equal(await site.evaluate(() => typeof globalThis.__tinyGuide), 'undefined');
  await popup.locator('#remember').uncheck();
  await popup.locator('#enable').check();
  await popup.locator('#options').waitFor();
  await ui('.site.connected').waitFor();
  await ui('#now').click();
  await reveal();
  assert.equal(await popup.locator('#reveal').inputValue(), 'hover');
  await popup.locator('#suggestions').uncheck();
  await bar('.hints').waitFor({ state: 'hidden' });
  await bar('.gear').click();
  await bar('.toggle').filter({ hasText: 'Show suggestions' }).click();
  await popup.locator('#suggestions:checked').waitFor();
  await bar('.modes button').filter({ hasText: 'Manually' }).click();
  await popup.waitForFunction(() => document.querySelector('#tiny').shadowRoot.querySelector('#reveal').value === 'manual');
  await bar('.options .close').click();
  await bar('.minimize').click();
  const { width, height } = site.viewportSize();
  await site.mouse.move(0, 0);
  await site.mouse.move(width / 2, height - 2);
  assert.ok(await bar('.handle').isVisible());
  await reveal();
  await popup.locator('#reveal').selectOption('hover');
  await bar('.modes [aria-pressed=true]').filter({ hasText: 'On hover' }).waitFor({ state: 'attached' });
  await bar('.minimize').click();
  await site.mouse.move(0, 0);
  await site.mouse.move(width / 2, height - 2);
  await bar('.talk').waitFor();
  await popup.close();

  // Synthetic clicks from the host page must not start recording.
  const sent = await bar('.talk:enabled').evaluate(el => {
    const send = chrome.runtime.sendMessage;
    const actions = [];
    chrome.runtime.sendMessage = async message => actions.push(message.action);
    try { el.click(); } finally { chrome.runtime.sendMessage = send; }
    return actions;
  });
  assert.deepEqual(sent, []);
  await button('Search catalog').waitFor();
  await mapSize(1);
  assert.equal(await ui('.row').count(), 5);
  assert.doesNotMatch(await ui('.list').textContent(), /Ada|email|password|hidden|disabled|sign out|partner/i);
  await bar('.suggest').filter({ hasText: 'Products' }).click();
  await status(/Highlighted.*Products/);
  assert.equal(new URL(site.url()).pathname, '/');
  await bar('.dismiss').click();
  await overlay.waitFor({ state: 'detached' });
  await type('Highlight search catalog');
  await status(/Highlighted.*Search catalog/);
  await overlay.waitFor();
  assert.equal(await site.evaluate(() => window.clicked), undefined);
  const a = await site.locator('main button').first().boundingBox(), b = await overlay.boundingBox();
  assert.equal(b.width, a.width + 10);
  await bar('.dismiss').click();
  await overlay.waitFor({ state: 'detached' });
  await button('Products').click();
  await status(/Highlighted.*Products/);
  assert.equal(new URL(site.url()).pathname, '/');
  await bar('.follow').click();
  await button('Compare prices').waitFor();
  await mapSize(2);
  assert.equal(new URL(site.url()).pathname, '/products');
  await type('Go to Home.');
  await button('Search catalog').waitFor();
  await type('Where is compare prices?');
  await status(/Compare prices.*Products/);
  assert.equal(new URL(site.url()).pathname, '/');
  await bar('.follow').click();
  await status(/Highlighted.*Compare prices/);
  await overlay.waitFor();
  assert.equal(await site.evaluate(() => window.clicked), undefined);

  await ui('#map').click();
  await button('Home').waitFor();
  await button('Home').click();
  await button('Here · / ·').waitFor();
  await ui('#remember').uncheck();
  await ui('#forget').click();
  await mapSize(0);
  await ui('#now').click();
  await type('Open Help');
  await button('Browse tutorials').waitFor();
  await mapSize(0);
  await ui('#map').click();
  await ui('#remember').check();
  await mapSize(1);
  await ui('#now').click();
  assert.doesNotMatch(JSON.stringify(storage), /Compare prices|ada|private-password|@example|sign out|partner|sk-or/i);

  // The target removed after a scan cannot be replaced under the same ID.
  await site.locator('main button').first().evaluate(el => el.replaceWith(el.cloneNode(true)));
  await button('Browse tutorials').click();
  await status(/page changed/i);
  assert.equal(await overlay.count(), 0);
  assert.equal(await site.evaluate(() => window.clicked), undefined);
  await site.goto(otherOrigin + '/products');
  await ui('.site.connected').waitFor({ state: 'hidden' });
  assert.equal(await dock.count(), 0);
  await activate(true, 2);
  await ui('.site.connected').waitFor();
  await ui('#now').click();
  await button('Compare prices').waitFor();
  await mapSize(1);
  assert.equal(Object.keys(storage).filter(k => k.startsWith('tiny:map:')).length, 2);
  await panel.reload();
  await ui('.site.connected').waitFor();
  await ui('#now').click();
  await button('Compare prices').waitFor();
  await mapSize(1);

  await site.locator('main').evaluate(el => {
    const node = document.createElement('button');
    node.textContent = 'Early train';
    el.append(node);
  });
  await panel.context().grantPermissions(['microphone']);
  await ui('#commands').click();
  await ui('#silence-delay').press('End');
  await reveal();
  await bar('.talk').click();
  await bar('.bar[data-mode=listening]').waitFor({ timeout: 60000 });
  await status(/early train/i);
  await bar('.talk').click();
  await status(/Highlighted.*Early train/);
  await overlay.waitFor();
  await ui('.debug-command').first().locator('.command-delay').filter({ hasText: /^2,000 ms delay$/ }).waitFor();
  const latestNote = ui('.debug-command').first().locator('.command-note');
  assert.match(await latestNote.textContent(), /Spoken language · English/);
  const detectorRequests = () => requests.filter(url => url.endsWith('/tinylid.bin.gz'));
  assert.equal(detectorRequests().length, 0);

  // Change to Auto on the warm worker. Both settings views must agree, and
  // the English recording should override the Russian fallback on this turn.
  const settings = await openPopup();
  await settings.locator('#language').waitFor();
  assert.equal(await settings.locator('#language').inputValue(), 'en');
  await settings.locator('#language').selectOption('ru');
  await reveal();
  await bar('.gear').click();
  await bar('#language').press('End');
  await settings.locator('#fallback').waitFor();
  assert.equal(await settings.locator('#fallback').inputValue(), 'ru');
  await bar('.options .close').click();
  await bar('.talk').click();
  await bar('.bar[data-mode=listening]').waitFor({ timeout: 60000 });
  await settings.locator('#language:disabled').waitFor();
  await bar('.call').filter({ hasText: /Finish · EN/ }).waitFor({ timeout: 30000 });
  await bar('.talk').click();
  await latestNote.filter({ hasText: /TinyLID detected English/ }).waitFor({ state: 'attached', timeout: 15000 });
  await status(/Highlighted.*Early train/);
  assert.equal(detectorRequests().length, 1);
  await settings.locator('#language:enabled').waitFor();
  await settings.close();
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1'));

  // Only an explicit opt-in permits a provider request. No real network calls.
  const calls = [];
  await panel.context().route('https://openrouter.ai/**', route => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    if (path === '/api/v1/key') return route.fulfill({ json: { data: {} } });
    assert.equal(path, '/api/v1/decisions');
    const body = route.request().postDataJSON();
    assert.doesNotMatch(JSON.stringify(body), /private-password|Browse tutorials|home\.invalid|sk-or|127\.0\.0\.1|\/products|Ada Lovelace|Search catalog/i);
    const options = body.questions.destination.criteria;
    const choice = Object.keys(options).find(token => options[token] === 'Navigation · Help');
    const probabilities = Object.fromEntries(Object.keys(options).map(k => [k, Number(k === choice)]));
    return route.fulfill({ json: { answers: { destination: { type: 'choice', choice, probabilities, confidence: 1 } },
      usage: { cost: 0.000002, input_tokens: 80, output_tokens: 4 } } });
  });
  await ui('.settings').click();
  await ui('#matching select').selectOption('typesafe/jev-1.16');
  await ui('#matching input').fill('sk-or-v1-fixture-only');
  await ui('#matching [type=submit]').click();
  await ui('#matching').waitFor({ state: 'hidden' });
  await type('Where are the instructions?');
  await status(/Highlighted.*Help/);
  assert.equal(new URL(site.url()).pathname, '/products');
  await ui('.debug-total').filter({ hasText: /^\$0\.000002$/ }).waitFor();
  assert.deepEqual(calls, ['/api/v1/key', '/api/v1/decisions']);
  assert.doesNotMatch(JSON.stringify(storage), /sk-or|instructions|Early train.*Early train/i);
  await activate(false, 3);
  await ui('.site.connected').waitFor({ state: 'hidden' });
  assert.equal(await ui('.model').textContent(), 'Local mode');
  assert.equal(await ui('.debug-command').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Extension fixture passed: grants, navigation, highlights, maps, real ASR and mocked Jev.');
} finally {
  await close();
  await browser.close();
}
