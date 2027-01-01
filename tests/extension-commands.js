// Type browsing commands in other languages into the packaged extension.
// Run npm run build:extension first.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const app = await fixture(browser, { debug: true });
try {
  const { site, siteOrigin, background } = app;
  site.context().setDefaultTimeout(10000);
  await site.route(siteOrigin + '/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html>
    <title>Feed</title><nav><a href="/feed">Home</a><a href="/network">My Network</a><a href="/messaging">Messaging</a><a href="/settings">Settings</a></nav>
    <main style="height:5000px"><button id="details">Details</button><form><label>Message <input name="message"></label><label>City <input name="city"></label></form></main>
    <script>window.clicked = 0; document.querySelector('#details').onclick = () => window.clicked++;</script>` }));
  await site.reload();
  await app.activate(true);
  await background.evaluate(() => {
    window.operations = [];
    for (const name of ['goBack', 'reload']) chrome.tabs[name] = async () => { window.operations.push(name); };
  });
  const { ui, ask, type } = assistantUI(app.panel, site);
  const speak = async language => {
    const popup = await app.openPopup();
    await popup.locator('#language').selectOption(language);
    await popup.close();
    await site.bringToFront();
    await ui('.site.connected').waitFor();
  };
  const top = () => site.evaluate(() => scrollY);
  const moved = async check => { await site.waitForFunction(check); return top(); };

  for (const [language, { down, up, click, it, back, reload }] of Object.entries({
    tr: { down: 'Sayfayi asagi kaydirir misin', up: 'Sayfayi yukari kaydirir misin', click: 'Details e tikla', it: 'tıkla', back: 'geri dön', reload: 'sayfayı yenile' },
    de: { down: 'Kannst du bitte nach unten scrollen?', up: 'Scrolle nach oben', click: 'Klicke auf Details', it: 'Klick', back: 'Geh zurück', reload: 'Lade die Seite neu' },
    fr: { down: 'Fais défiler la page vers le bas', up: 'Remonte un peu', click: 'Clique sur Details', it: 'Clique dessus', back: 'Retour', reload: 'Recharge la page' },
    es: { down: 'Desplázate hacia abajo', up: '¿Puedes subir la página?', click: 'Haz clic en Details', it: 'Haz clic', back: 'Vuelve atrás', reload: 'Recarga la página' },
    it: { down: 'Scorri verso il basso', up: 'Scorri verso l’alto', click: 'Clicca su Details', it: 'Clicca', back: 'Torna indietro', reload: 'Ricarica la pagina' },
  })) {
    await speak(language);
    await ask(down, /Scrolled down/);
    await moved(() => scrollY > 0);
    await ask(up, /Scrolled up/);
    await moved(() => scrollY === 0);
    const before = await site.evaluate(() => window.clicked);
    await ask(click, /Highlighted “Details”/);
    assert.equal(await site.evaluate(() => window.clicked), before, 'Naming a control only highlights it');
    await ask(it, /Clicked/);
    assert.equal(await site.evaluate(() => window.clicked), before + 1, language);
    await ask(back, /Going back/);
    await ask(reload, /Reloading/);
  }
  assert.equal((await background.evaluate(() => window.operations)).length, 10);

  await speak('tr');
  await ask('Messaging e tikla', /Highlighted “Messaging”/);
  await ask("Mesai'ye tıkla.", /Possible match · “Messaging”/);
  assert.equal(site.url(), siteOrigin + '/');
  await Promise.all([site.waitForURL('**/messaging'), type("Messaging'i aç")]);
  console.log('Browsing commands passed in Turkish, German, French, Spanish and Italian');
} finally {
  await app.close();
  await browser.close();
}
