// Fill real DOM fields through the packaged overlay, controller and adapter.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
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
  console.log('Forms: labels, positions, dictation, password refusal, glow and private logs verified.');
} finally {
  await app?.close();
  await browser.close();
}
