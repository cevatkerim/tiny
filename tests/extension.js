// Run npm run build:extension first. Chrome's permissions and tab events
// are simulated. The packaged panel, page adapter, CSP and TinyASR are real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { fixture } from './extension-fixture.js';

const manifest = JSON.parse(readFileSync('dist/extension/manifest.json'));
assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'scripting', 'sidePanel', 'storage']);
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.host_permissions, undefined);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve('public/sample.wav')],
});
const { panel, site, close, activate, storage, requests, otherOrigin } = await fixture(browser);
try {
  const ui = sel => panel.locator('#tiny').locator(sel);
  const errors = [];
  for (const p of [site, panel]) {
    p.setDefaultTimeout(7500);
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (/content security policy/i.test(m.text())) errors.push(m.text()); });
  }
  await panel.setViewportSize({ width: 360, height: 780 });
  const button = name => ui('.row').filter({ hasText: name });
  const status = expected => ui('[role=status]').filter({ hasText: expected }).waitFor();
  const mapSize = n => ui('#map span').filter({ hasText: new RegExp('^' + n + '$') }).waitFor();
  const overlay = site.locator('[data-tiny-guide-highlight]');
  async function ask(text) {
    await ui('.type input').fill(text);
    await ui('.type input').press('Enter');
    await ui('.bar[data-state=idle]').waitFor();
  }
  await ui('.empty').waitFor();
  assert.ok(await ui('.talk').isDisabled());
  assert.equal(await site.evaluate(() => typeof globalThis.__tinyGuide), 'undefined');
  await activate(true);
  await button('Search catalog').waitFor();
  await mapSize(1);
  assert.equal(await ui('.row').count(), 5);
  assert.doesNotMatch(await ui('.browse').textContent(), /Ada|email|password|hidden|disabled|sign out|partner/i);
  await ask('Highlight search catalog');
  await status(/Highlighted.*Search catalog/);
  await overlay.waitFor();
  assert.equal(await site.evaluate(() => window.clicked), undefined);
  const a = await site.locator('main button').first().boundingBox(), b = await overlay.boundingBox();
  assert.equal(b.width, a.width + 10);
  await ui('.dismiss').click();
  await overlay.waitFor({ state: 'detached' });
  await button('Products').click();
  await status(/Highlighted.*Products/);
  assert.equal(new URL(site.url()).pathname, '/');
  await ui('.follow').click();
  await button('Compare prices').waitFor();
  await mapSize(2);
  assert.equal(new URL(site.url()).pathname, '/products');
  await ask('Go to Home.');
  await button('Search catalog').waitFor();
  await ask('Where is compare prices?');
  await status(/Compare prices.*Products/);
  assert.equal(new URL(site.url()).pathname, '/');
  await ui('.follow').click();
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
  await ask('Open Help');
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
  await ui('.empty').waitFor();
  assert.ok(await ui('.talk').isDisabled());
  await activate(true, 2);
  await button('Compare prices').waitFor();
  await mapSize(1);
  assert.equal(Object.keys(storage).length, 2);
  await panel.reload();
  await button('Compare prices').waitFor();
  await mapSize(1);

  await site.locator('main').evaluate(el => {
    const node = document.createElement('button');
    node.textContent = 'Early train';
    el.append(node);
  });
  await panel.context().grantPermissions(['microphone']);
  await ui('.debug-toggle').click();
  await ui('#silence-delay').press('End');
  await ui('.talk').click();
  await ui('.bar[data-state=listening]').waitFor({ timeout: 60000 });
  await status(/early train/i);
  await ui('.talk').click();
  await status(/Highlighted.*Early train/);
  await overlay.waitFor();
  assert.equal(await ui('.debug-command').first().locator('.command-delay').textContent(), '2,000 ms delay');
  await ui('.debug-close').click();
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1'));

  // Only an explicit opt-in permits a provider request. No real network calls.
  const calls = [];
  await panel.route('https://openrouter.ai/**', route => {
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
  await ask('Where are the instructions?');
  await status(/Highlighted.*Help/);
  assert.equal(new URL(site.url()).pathname, '/products');
  assert.equal(await ui('.debug-total').textContent(), '$0.000002');
  assert.deepEqual(calls, ['/api/v1/key', '/api/v1/decisions']);
  assert.doesNotMatch(JSON.stringify(storage), /sk-or|instructions|Early train.*Early train/i);
  await activate(false, 3);
  assert.equal(await ui('.model').textContent(), 'Local mode');
  assert.equal(await ui('.debug-command').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Extension fixture passed: grants, navigation, highlights, maps, real ASR and mocked Jev.');
} finally {
  await close();
  await browser.close();
}
