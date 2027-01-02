// Ask for, download, verify and use a language pack in the packaged extension.
// Run npm run build:extension and npm run test:packs en-es-it-pt first. That
// fetches the real Spanish pack and speech used here. Hugging Face is simulated.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';
import { fixtureMic } from './fixture-mic.js';
import { packFor } from '../engine/languages.js';

const folder = 'portable/language-packs/';
const speech = folder + 'fleurs-es_419/10027710469591428283.wav';
const pack = packFor('es'), bytes = readFileSync(folder + pack.name + '.tzf.gz');
const portable = !!JSON.parse(readFileSync((process.env.EXTENSION_DIR || 'dist/extension') + '/manifest.json')).background.scripts;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required'],
});
const app = await fixture(browser, { debug: !portable });
try {
  const { site, host, siteOrigin } = app;
  const context = site.context(), downloads = [], errors = [];
  context.setDefaultTimeout(15000);
  context.on('console', m => { if (/content security policy/i.test(m.text())) errors.push(m.text()); });
  let response = { status: 503 };
  await context.route('https://huggingface.co/**', route => {
    downloads.push(route.request().url());
    return route.fulfill({ ...response, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await context.route('**/fixture.wav', route => route.fulfill({ path: speech }));
  await site.route(siteOrigin + '/', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html>
    <html lang="es"><title>Noticias</title><nav><a href="/ajustes">Configuración</a></nav><main>
    <article><h2><a href="/articles/2027/01/lluvia-en-la-costa">Lluvia en la costa</a></h2></article>
    <article><h2><a href="/articles/2027/01/aristarco-sistema-solar">Un hombre llamado Aristarco comentó el sistema solar</a></h2></article></main>` }));
  await site.reload();
  await context.grantPermissions(['microphone']);

  const popup = await app.openPopup();
  await popup.locator('#enable:enabled').waitFor();
  if (!await popup.locator('#enable').isChecked()) await popup.locator('#enable').check();
  await popup.locator('#language').selectOption('es');
  await popup.locator('#speech .hint').filter({ hasText: /asks before downloading this language \(32 MB\)/ }).waitFor();
  assert.equal(await popup.locator('#remove-languages').isVisible(), false);
  if (process.env.SHOT) await popup.screenshot({ path: process.env.SHOT + '-popup.png', fullPage: true });
  await popup.close();
  if (portable) await app.openPanel();
  const { ui, bar, reveal, type, status } = assistantUI(app.panel, site);
  await ui('.site.connected').waitFor();

  await type('¿Dónde está la configuración?');
  await status(/Highlighted.*Configuración/);
  assert.equal(site.url(), siteOrigin + '/');

  // One attempt with the chosen button. Returns the page that owns the audio.
  async function speak() {
    await reveal();
    if (!portable) {
      await bar('.talk').click();
      return host;
    }
    const [voice] = await Promise.all([context.waitForEvent('page'), bar('.talk').click()]);
    await voice.locator('#speak:enabled').waitFor();
    await voice.evaluate(fixtureMic, false);
    return voice;
  }
  if (!portable) await host.evaluate(fixtureMic, false);
  const offer = async view => {
    if (portable) await view.locator('#speak').filter({ hasText: 'Download & speak' }).waitFor();
    else await bar('.follow').filter({ hasText: 'Download' }).waitFor();
    if (portable && downloads.length) return; // This window still shows why the last try failed.
    const text = portable ? view.locator('p') : bar('[role=status]');
    await text.filter({ hasText: /Spanish needs a 32 MB download from Hugging Face/ }).waitFor();
  };
  const accept = view => portable ? view.locator('#speak').click() : bar('.follow').click();
  const failed = view => (portable ? view.locator('p') : bar('[role=status]')).filter({ hasText: /Could not load Spanish/ }).waitFor();

  let view = await speak();
  await offer(view);
  assert.deepEqual(downloads, [], 'Nothing downloads before the visitor agrees');
  if (process.env.SHOT) await (portable ? view : site).screenshot({ path: process.env.SHOT + '-offer.png' });
  await accept(view);
  await failed(view);

  // A damaged file must never reach the recognizer or the saved copy.
  const damaged = Buffer.from(bytes);
  damaged[1000000] ^= 1;
  response = { status: 200, body: damaged };
  if (!portable) view = await speak();
  await offer(view);
  await accept(view);
  await failed(view);

  response = { status: 200, body: bytes };
  if (!portable) view = await speak();
  await offer(view);
  await accept(view);
  const heard = n => ui('.debug-command').filter({ hasText: /hombre llamado Aristarco/i }).nth(n).waitFor({ state: 'attached', timeout: 60000 });
  await heard(0);
  await status(/Highlighted.*Aristarco/);
  await ui('#commands').click();
  assert.match(await ui('.debug-command').first().locator('.command-note').textContent(), /Spoken language · Spanish/);
  assert.equal(downloads.length, 3);
  assert.ok(downloads.every(url => url === pack.url));

  // Cancelling frees the worker, so the next command reads the saved copy.
  await site.bringToFront();
  if (!portable) {
    await speak();
    await bar('.bar[data-mode=listening]').waitFor();
    await bar('.cancel').click();
    await bar('.bar[data-mode=idle]').waitFor();
  }
  view = await speak();
  if (portable) await view.locator('#speak').filter({ hasText: 'Start speaking' }).click();
  await heard(1);
  await status(/Highlighted.*Aristarco/);
  assert.equal(downloads.length, 3, 'The saved pack is reused without the network');

  const settings = await app.openPopup();
  await settings.locator('#remove-languages').filter({ hasText: '32 MB' }).click();
  await settings.locator('#remove-languages').waitFor({ state: 'hidden' });
  await settings.close();
  await site.bringToFront();
  view = await speak();
  await offer(view);
  assert.equal(downloads.length, 3);

  // A controller that outlives the deletion must save the next download too.
  if (!portable) {
    await accept(view);
    for (let i = 0; i < 2; i++) {
      await bar('.bar[data-mode=listening]').waitFor({ timeout: 60000 });
      await bar('.cancel').click();
      await bar('.bar[data-mode=idle]').waitFor();
      if (!i) await speak();
    }
    assert.equal(downloads.length, 4);
  }
  assert.deepEqual(errors, []);
  console.log((portable ? 'Voice window' : 'On-page bar') + ': language consent, verification, Spanish speech, reuse and removal passed');
} finally { await app.close(); await browser.close(); }
