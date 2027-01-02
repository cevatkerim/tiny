// Fill real DOM fields through the packaged overlay, controller and adapter.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { formWords } from '../engine/form-words.js';
import { fixture } from './extension-fixture.js';
import { assistantUI } from './assistant-ui.js';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
let app;
try {
  app = await fixture(browser);
  const { site } = app;
  site.context().setDefaultTimeout(7500);
  await site.evaluate(() => {
    document.body.innerHTML = `
      <header><form id="find"><label>Search<input id="search"></label></form></header>
      <main><form id="form">
        <label>Text input<input id="text"></label>
        <label>Password<input id="password" type="password" value="already-secret"></label>
        <label>Shown password<input id="revealed" type="text" autocomplete="current-password"></label>
        <label>Dropdown<select id="select"><option>Open this menu</option><option value="1">One</option><option value="2">Two</option></select></label>
        <label>City<input id="city" list="cities" maxlength="10"><datalist id="cities"><option value="New York"></datalist></label>
        <label>Date picker<input id="date"></label>
        <label>Arrival<input id="arrival" type="date"></label>
        <label for="occupation">Occupation</label><input id="occupation">
        <span>Contact</span><input id="contact" value="old@example.com">
        <fieldset><legend>Gender</legend><label><input type="radio" name="g" value="f">Female</label><label><input type="radio" name="g" value="m">Male</label></fieldset>
        <label>Toppings<select id="multi" multiple><option selected>Olives</option><option>Basil</option><option>Onion</option></select></label>
        <label><input id="terms" type="checkbox">I agree to the terms</label>
        <label>Locked<input id="locked" disabled value="x"></label>
        <label>Message<textarea id="message"></textarea></label>
        <div id="editor" contenteditable="true" aria-label="Biography"></div>
        <button>Submit</button>
      </form></main>`;
    window.events = [];
    for (const name of ['input', 'change', 'keyup']) document.addEventListener(name, e => window.events.push(name + ':' + e.target.id));
    for (const form of document.forms) form.onsubmit = () => { window.submitted = true; return false; };
  });
  await app.activate(true);
  const { ui, bar, type, status } = assistantUI(app.panel, site);
  await ui('.site.connected').waitFor();
  const layers = site.locator('[data-tiny-guide-highlight]');
  const value = id => site.locator('#' + id).inputValue();
  const focused = name => bar('.field span').filter({ hasText: name }).waitFor();
  async function say(text, expected) {
    // Consecutive commands can have the same result text.
    if (await bar('.dismiss').isVisible()) await bar('.dismiss').click();
    await bar('.result').waitFor({ state: 'hidden' });
    await type(text);
    await status(expected);
    await bar('.bar[data-mode=idle]').waitFor();
  }

  await say('First field should be Jack', /Filled “Text input”/);
  assert.equal(await value('text'), 'Jack');
  assert.equal(await value('search'), '', 'A header search box is not the first field of the form');
  await focused('Text input');
  assert.equal(await site.evaluate(() => document.activeElement.id), 'text');
  assert.equal(await layers.first().getAttribute('data-state'), 'filled focused');
  assert.equal(await layers.first().evaluate(el => getComputedStyle(el).pointerEvents), 'none');
  assert.deepEqual(await site.evaluate(() => window.events.slice(0, 3)), ['input:text', 'keyup:text', 'change:text']);

  await say('next field should be Ryan123', /“Password” is a password field, so I can’t fill it in/);
  assert.equal(await value('password'), 'already-secret');
  await focused('Password');
  await say('Shown password is hunter2', /is a password field/);
  assert.equal(await value('revealed'), '');

  await say("From the first dropdown, select 'two'", /Filled “Dropdown”/);
  assert.equal(await value('select'), '2');
  await say('Next one is New York', /Filled “City”/);
  assert.equal(await value('city'), 'New York');
  await say('Pick January 31, 2027 from the next date field', /Filled “Date picker”/);
  assert.equal(await value('date'), '01/31/2027');
  await say('Pick January 31, 2027 from the next date field', /Filled “Arrival”/);
  assert.equal(await value('arrival'), '2027-01-31');
  await say('City is Constantinople', /shortened to the site’s limit/);
  assert.equal(await value('city'), 'Constantin');

  await say("Let's fill the form. Text input is Kerim. I'm a male and agree to the terms", /Filled “Text input”, “Gender”/);
  assert.equal(await value('text'), 'Kerim');
  assert.ok(await site.locator('[value=m]').isChecked());
  await say('Check I agree to the terms', /Filled “I agree to the terms”/);
  assert.ok(await site.locator('#terms').isChecked());
  await say('My email is new@example.com', /Filled “Contact”/);
  assert.equal(await value('contact'), 'new@example.com', 'An existing address identifies an unclear label');
  await say('My profession is designer', /Filled “Occupation”/);
  assert.equal(await value('occupation'), 'designer', 'MiniLM matches a different word for the label');
  await say('Toppings are basil and onion', /Filled “Toppings”/);
  assert.deepEqual(await site.locator('#multi').evaluate(el => [...el.selectedOptions].map(o => o.text)), ['Basil', 'Onion']);
  await say('Check first radio button', /Filled “Gender”/);
  assert.ok(await site.locator('[value=f]').isChecked());
  await say('Check next radio button', /There’s no next radio button here|Say which choice/);
  await say('Locked is open', /disabled on this page/);

  await say("Focus on Message field. Dictate 'I don't know'", /Filled “Message”/);
  await say('Dictate never mind', /Filled “Message”/);
  assert.equal(await value('message'), "I don't know never mind");
  await say('Biography is I build things', /Filled “Biography”/);
  assert.equal(await site.locator('#editor').textContent(), 'I build things');

  // The visitor's own click moves the starting point for “this field”.
  await site.locator('#occupation').click();
  await focused('Occupation');
  await say('This field should be Pilot', /Filled “Occupation”/);
  assert.equal(await value('occupation'), 'Pilot');
  await site.locator('legend').click();
  await bar('.field').waitFor({ state: 'hidden' });
  await layers.first().waitFor({ state: 'detached', timeout: 9000 });

  // Ordinary commands keep working on a page with a form.
  await say('Don’t fill in the form', /Cancelled/);
  await say('Highlight submit', /Highlighted “Submit”/);
  assert.ok(!await site.evaluate(() => window.submitted));

  // Debug names the field without the value or the spoken command.
  await ui('#commands').click();
  const log = await ui('.debug-command').allTextContents();
  const text = log.join('\n');
  assert.match(text, /Form command · “Password” \(values hidden\)/);
  for (const secret of ['Ryan123', 'hunter2', 'Kerim', 'new@example.com', 'never mind']) assert.ok(!text.includes(secret), secret);
  assert.ok(!app.requests.some(url => /openrouter|hunter2/.test(url)));

  // The same commands in the chosen language, on a page in that language.
  const spoken = {
    de: { labels: ['Vorname', 'Stadt', 'Geburtsdatum', 'Nachricht', 'Kennwort'], choices: ['Rot', 'Blau'], color: 'Farbe', say: [
      ['Vorname ist Jörg', 0, 'Jörg'], ['Das nächste Feld ist Köln', 1, 'Köln'], ['Wähle im ersten Dropdown Blau', 'color', 'b'],
      ['Wähle den 31. Januar 2027 im nächsten Datumsfeld', 2, '2027-01-31'], ["Gehe zum Feld Nachricht. Diktiere 'Guten Morgen'", 3, 'Guten Morgen'],
    ], secret: 'Kennwort ist Geheim1' },
    tr: { labels: ['Ad', 'Şehir', 'Doğum tarihi', 'Mesaj', 'Şifre'], choices: ['Kırmızı', 'Mavi'], color: 'Renk', say: [
      ['Ad Ayşe olsun', 0, 'Ayşe'], ['Sonraki alan İzmir olsun', 1, 'İzmir'], ['İlk açılır menüden Mavi seç', 'color', 'b'],
      ['Sonraki tarih alanında 31 Ocak 2027 seç', 2, '2027-01-31'], ["Mesaj alanına odaklan. Dikte et 'Günaydın'", 3, 'Günaydın'],
    ], secret: 'Şifre Gizli1 olsun' },
    ja: { labels: ['名前', '市区町村', '生年月日', 'メッセージ', 'パスワード'], choices: ['赤', '青'], color: '色', say: [
      ['名前は太郎です', 0, '太郎'], ['次のフィールドは京都です', 1, '京都'], ['最初のドロップダウンから青を選択して', 'color', 'b'],
      ['次の日付フィールドで2027年1月31日を選択して', 2, '2027-01-31'], ['メッセージ欄にフォーカスして。口述「おはよう」', 3, 'おはよう'],
    ], secret: 'パスワードはひみつです' },
  };
  for (const [language, { labels, choices, color, say: lines, secret }] of Object.entries(spoken)) {
    const popup = await app.openPopup();
    await popup.locator('#language').selectOption(language);
    await popup.close();
    await site.bringToFront();
    await site.evaluate(({ language, labels, choices, color }) => {
      document.documentElement.lang = language;
      document.body.innerHTML = '<main><form></form></main>';
      const form = document.querySelector('form');
      const add = (label, html) => form.insertAdjacentHTML('beforeend', `<p><label>${label} ${html}</label></p>`);
      add(labels[0], '<input id="f0">');
      add(labels[1], '<input id="f1">');
      add(color, `<select id="color"><option></option><option value="a">${choices[0]}</option><option value="b">${choices[1]}</option></select>`);
      add(labels[2], '<input id="f2" type="date">');
      add(labels[3], '<textarea id="f3"></textarea>');
      add(labels[4], '<input id="f4" type="text">');
    }, { language, labels, choices, color });
    for (const [text, field, expected] of lines) {
      const id = field === 'color' ? 'color' : 'f' + field;
      await say(text, /Filled/);
      assert.equal(await value(id), expected, language + ': ' + text);
    }
    await say(secret, /password/i);
    assert.equal(await value('f4'), '', language + ': a shown password stays empty');
  }
  // The browser must know the month names this relies on.
  const months = await site.evaluate(codes => codes.filter(code => !Intl.DateTimeFormat.supportedLocalesOf(code).length), Object.keys(formWords));
  console.log('Languages without month names in this browser:', months.join(' ') || 'none');
  console.log('Forms: labels, positions, dictation, password refusal, glow and private logs verified.');
} finally {
  await app?.close();
  await browser.close();
}
