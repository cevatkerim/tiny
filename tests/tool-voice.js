// Run after build:extension. Use the packaged controller and worklet with a
// silent input stream, deterministic ASR events and simulated synthesis voices.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { cinemaTools } from '../examples/cinema/program.js';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--enable-features=WebMCPTesting', '--use-fake-device-for-media-stream'],
});
const find = "I'd like to find headphones.";
const answer = 'Apple headphones below 200 dollars.';
const search = { query: 'headphones', brand: 'Apple', max_price: 200 };
const catalog = {
  name: 'search_products', description: 'This site description must never be spoken',
  annotations: { readOnlyHint: true },
  inputSchema: {
    type: 'object', required: ['query', 'brand', 'max_price'],
    properties: {
      query: { type: 'string' }, brand: { type: 'string' }, max_price: { type: 'number' },
    },
  },
};
const cart = {
  name: 'add_to_cart', description: 'Add a product to the cart',
  inputSchema: {
    type: 'object', required: ['product_id', 'quantity'],
    properties: {
      product_id: { type: 'string', enum: ['organizer', 'backpack'] },
      quantity: { type: 'integer', minimum: 1, maximum: 10 },
    },
  },
};

async function exercise({ turns, tools, remoteOnly = false, holdQuestions = false }, check) {
  const app = await fixture(browser);
  const { site, panel, host, activate, close, requests } = app;
  try {
    site.context().setDefaultTimeout(10000);
    await site.context().grantPermissions(['microphone']);
    // Emit a transcript only after receiving real frames from the worklet.
    // A null turn leaves the capture silent to exercise the controller's deadline.
    await site.context().route('**/recognizer.js', async route => route.fulfill({
      // Retain the packaged worker's isolation headers in the Kev edition.
      response: await route.fetch(),
      contentType: 'text/javascript', body: `
        const turns = ${JSON.stringify(turns)};
        let text;
        onmessage = ({ data: { type } }) => {
          if (type === 'init') postMessage({ type: 'ready' });
          if (type === 'start') {
            text = turns.shift();
            postMessage({ type: 'started' });
          }
          if (type === 'audio' && text) {
            postMessage({ type: 'events', events: [{ type: 'commit', words: [{ text }] }] });
            text = '';
          }
          if (type === 'stop') postMessage({ type: 'stopped', decodeMs: 1 });
        };`,
    }));
    await host.evaluate(async ({ remoteOnly, holdQuestions }) => {
      const audio = new AudioContext();
      await audio.resume();
      const quiet = audio.createConstantSource();
      quiet.offset.value = 0;
      quiet.start();
      window.streams = [];
      navigator.mediaDevices.getUserMedia = async () => {
        const { stream } = quiet.connect(audio.createMediaStreamDestination());
        streams.push(stream);
        return stream;
      };
      window.spoken = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      speechSynthesis.getVoices = () => (remoteOnly ? [false] : [false, true])
        .map(localService => ({ localService, lang: 'en-US' }));
      speechSynthesis.speak = utterance => {
        spoken.push([utterance.text, utterance.voice.localService]);
        if (holdQuestions) window.finishQuestion = () => utterance.onend();
        else utterance.onend();
      };
    }, { remoteOnly, holdQuestions });
    await site.evaluate(async tools => {
      window.calls = [];
      for (const tool of tools) await document.modelContext.registerTool({
        ...tool, execute(args) { calls.push([tool.name, args]); return JSON.stringify(args); },
      });
    }, tools);

    const ui = assistantUI(panel, site);
    await activate(true);
    await ui.reveal();
    await ui.bar('.webmcp').waitFor();
    await check({ ...ui, app, host, site, calls: () => site.evaluate(() => window.calls) });
    assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1'));
  } finally { await close(); }
}

function review(scenario) {
  const turns = [find, scenario === 'answer' ? answer : null];
  return exercise({ turns, tools: [catalog], remoteOnly: scenario === 'silence' }, async ({ bar, host, calls }) => {
    if (scenario === 'off') {
      await bar('.gear').click();
      const setting = bar('.toggle').filter({ hasText: 'Listen for site tool replies' });
      await setting.click();
      assert.equal(await setting.getAttribute('aria-checked'), 'false');
      await bar('.options .close').click();
    }
    await bar('.talk').click();
    const question = await bar('.tool-question').innerText({ timeout: 30000 });
    assert.match(question, /brand.*price/i);
    const status = bar('.reply-status');
    if (scenario !== 'off') {
      await status.filter({ hasText: 'Listening' }).waitFor();
      const start = Date.now();
      if (scenario === 'cancel') await bar('.cancel').click();
      if (scenario === 'answer') await bar('.tool-question').waitFor({ state: 'hidden' });
      else {
        const timeout = scenario === 'cancel' ? 2000 : 6000;
        await status.filter({ hasText: 'Mic off' }).waitFor({ timeout });
        if (scenario === 'silence') assert.ok(Date.now() - start > 2000, 'Reply window closed too soon');
      }
    } else assert.equal(await status.textContent(), '');

    await bar('.bar[data-mode=idle]').waitFor();
    assert.deepEqual(await calls(), []);
    const expected = scenario === 'answer' ? search : { query: 'headphones', brand: '', max_price: '' };
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(await bar('[aria-label=' + key + ']').inputValue(), String(value));
    }
    assert.deepEqual(await host.evaluate(() => streams.map(s => s.active)), scenario === 'off' ? [false] : [false, false]);
    const local = scenario === 'answer' || scenario === 'cancel';
    assert.deepEqual(await host.evaluate(() => spoken), local ? [[question, true]] : []);
    if (scenario !== 'answer') {
      await bar('.tool-reply').fill(answer);
      await bar('.apply-reply').click();
    }
    assert.deepEqual(await calls(), []);
    await bar('.run-tool').click();
    await bar('.tool-output').waitFor();
    assert.deepEqual(await calls(), [[catalog.name, search]]);
    console.log('Site tool voice review passed:', scenario);
  });
}

const handsFreeSetting = bar => bar('.toggle').filter({ hasText: 'Hands-free site tools' });
const complete = 'Search for Apple headphones below 200 dollars.';
const add = 'Add two backpacks to my cart';
const added = [cart.name, { product_id: 'backpack', quantity: 2 }];

async function enableHandsFree(bar) {
  await bar('.gear').click();
  const setting = handsFreeSetting(bar);
  assert.equal(await setting.getAttribute('aria-checked'), 'false');
  await setting.click();
  assert.equal(await setting.getAttribute('aria-checked'), 'true');
  await bar('.options .close').click();
}

function handsFree(name, tools, turns, expected) {
  return exercise({ turns, tools, holdQuestions: true }, async ({ app, host, bar, type, calls }) => {
    await enableHandsFree(bar);

    if (turns[0] === complete) {
      // Typing the same complete request must still require manual review.
      await type(complete);
      await bar('.run-tool').waitFor();
      assert.deepEqual(await calls(), []);
      await bar('.site-tools .close').click();
    }
    await bar('.talk').click();
    for (let i = 1; i < turns.length; i++) {
      // Hold the local voice until we've verified the prompt. No request may
      // run while the visitor is still hearing a question or confirmation.
      await host.waitForFunction(() => !!window.finishQuestion);
      const question = await bar('.tool-question').innerText();
      if (tools[0].name === cart.name && i === turns.length - 1) assert.match(question, /confirm/i);
      else assert.doesNotMatch(question, /confirm/i);
      assert.deepEqual(await calls(), []);
      await host.evaluate(() => {
        window.finishQuestion();
        window.finishQuestion = null;
      });
      await bar('.bar[data-mode=listening]').waitFor();
    }
    if (expected) await bar('.tool-output').waitFor();
    else {
      // The microphone closes before the review processes the reply.
      await bar('.tool-question').waitFor({ state: 'hidden' });
      if (turns.at(-1) === 'No.') await bar('.site-tools').waitFor({ state: 'hidden' });
      else await bar('.run-tool').waitFor();
    }
    await bar('.bar[data-mode=idle]').waitFor();
    assert.deepEqual(await calls(), expected ? [expected] : []);
    assert.deepEqual(await host.evaluate(() => streams.map(s => s.active)), turns.map(() => false));
    assert.equal(await bar('.tool-output').count(), expected ? 1 : 0);

    if (turns[0] === complete) {
      // Same hostname, different port. The other origin needs its own opt-in.
      const other = await app.openSite(app.otherOrigin);
      await app.activate(true);
      const ui = assistantUI(app.panel, other);
      await ui.reveal();
      await ui.bar('.gear').click();
      assert.equal(await handsFreeSetting(ui.bar).getAttribute('aria-checked'), 'false');
    }
    console.log('Hands-free site tools passed:', name);
  });
}

function manualLookup({ name, description, inputSchema }) {
  // Use the identical complete request and schema, omitting readOnlyHint.
  const tools = [{ name, description, inputSchema }];
  return exercise({ turns: [complete], tools }, async ({ host, bar, calls }) => {
    await enableHandsFree(bar);
    await bar('.talk').click();
    await bar('.run-tool').waitFor();
    await bar('.bar[data-mode=idle]').waitFor();
    for (const [key, value] of Object.entries(search)) {
      assert.equal(await bar('[aria-label=' + key + ']').inputValue(), String(value));
    }
    assert.deepEqual(await calls(), []);
    assert.deepEqual(await host.evaluate(() => streams.map(s => s.active)), [false]);
    console.log('Unmarked spoken lookup stayed in manual review.');
  });
}

function predictedLookup(tool) {
  // Even a unanimous high score for a complete read-only request must
  // never turn a prediction into hands-free authorization.
  return exercise({ turns: ['Any Apple headphones below $200?'], tools: [tool] }, async ({ host, bar, calls, site }) => {
    await site.context().route('**/kev-worker.js', async route => route.fulfill({
      response: await route.fetch(), contentType: 'text/javascript',
      body: 'onmessage = ({ data }) => { if (data.kind === "webmcp") postMessage(' +
        JSON.stringify({ index: 0, confidence: 1, args: search, uncertain: false }) + '); };',
    }));
    await enableHandsFree(bar);
    await bar('.talk').click();
    await bar('.run-tool').waitFor();
    await bar('.bar[data-mode=idle]').waitFor();
    assert.match(await bar('.site-tools').innerText(), /Suggested by Kev/);
    for (const [key, value] of Object.entries(search)) {
      assert.equal(await bar('[aria-label=' + key + ']').inputValue(), String(value));
    }
    assert.deepEqual(await calls(), []);
    assert.deepEqual(await host.evaluate(() => streams.map(s => s.active)), [false]);
    console.log('Predicted read-only lookup stayed in manual review.');
  });
}

function editDuringConfirmation() {
  return exercise({ turns: [add, null], tools: [cart] }, async ({ host, bar, calls }) => {
    await enableHandsFree(bar);
    await bar('.talk').click();
    await bar('.tool-question').filter({ hasText: /confirm/i }).waitFor();
    await bar('.bar[data-mode=listening]').waitFor();
    const quantity = bar('[aria-label=quantity]');
    assert.equal(await quantity.inputValue(), '2');
    await quantity.press('Control+a');
    await quantity.press('3');
    // The edit must stop capture before the three-second silence deadline.
    await bar('.bar[data-mode=idle]').waitFor({ timeout: 2000 });
    await bar('.tool-question').waitFor({ state: 'hidden' });
    await bar('.run-tool').waitFor();
    assert.equal(await quantity.inputValue(), '3');
    assert.deepEqual(await host.evaluate(() => streams.map(s => s.active)), [false, false]);
    assert.deepEqual(await calls(), []);
    console.log('Editing quantity stopped voice confirmation without calling the cart.');
  });
}

try {
  for (const scenario of ['answer', 'silence', 'cancel', 'off']) await review(scenario);
  // Only an enumerated brand can be separated from free text in a single request.
  const brands = structuredClone(catalog);
  brands.inputSchema.properties.brand.enum = ['Sony', 'Apple'];
  await handsFree('complete search', [brands], [complete], [catalog.name, search]);
  await manualLookup(brands);
  if (process.env.EXTENSION_DIR?.endsWith('-kev')) await predictedLookup(brands);
  await handsFree('search with a reply', [catalog], [find, answer], [catalog.name, search]);
  const cinema = cinemaTools().map(({ execute, ...tool }) => tool);
  await handsFree('Low Tide', cinema, ['I need ticket to low tide after 8pm'],
    ['find_screenings', { film: 'Low Tide', after: '20:00', seats: 1 }]);
  await handsFree('confirm cart', [cart], [add, 'Confirm.'], added);
  await editDuringConfirmation();
  await handsFree('quantity then confirm', [cart], ['Add backpacks to my cart', 'Two.', 'Confirm.'], added);
  await handsFree('decline mislabeled cart', [{ ...cart, annotations: { readOnlyHint: true } }], [add, 'No.']);
  await handsFree('silent', [cart], [add, null]);
  await handsFree('unrelated reply', [cart], [add, 'Show me the weather.']);
} finally { await browser.close(); }
