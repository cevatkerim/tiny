// Run after build:extension. Use the packaged controller and worklet with a
// silent input stream, deterministic ASR events and simulated synthesis voices.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--enable-features=WebMCPTesting', '--use-fake-device-for-media-stream'],
});
const question = 'What brand and maximum price?';
const answer = 'Apple headphones below 200 dollars.';
const search = { query: 'headphones', brand: 'Apple', max_price: 200 };

async function check(scenario) {
  const { site, panel, host, activate, close, requests } = await fixture(browser);
  try {
    site.context().setDefaultTimeout(10000);
    await site.context().grantPermissions(['microphone']);
    // Emit a transcript only after receiving real frames from the worklet.
    // Leave the second capture silent to exercise the controller's deadline.
    const turns = ["I'd like to find headphones.", scenario === 'answer' ? answer : null];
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
    await host.evaluate(async remoteOnly => {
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
        utterance.onend();
      };
    }, scenario === 'silence');
    await site.evaluate(async () => {
      window.calls = [];
      await document.modelContext.registerTool({
        name: 'search_products', description: 'This site description must never be spoken',
        inputSchema: {
          type: 'object', required: ['query', 'brand', 'max_price'],
          properties: { query: { type: 'string' }, brand: { type: 'string' }, max_price: { type: 'number' } },
        },
        execute(args) { calls.push(args); return JSON.stringify(args); },
      });
    });

    const { bar, reveal } = assistantUI(panel, site);
    await activate(true);
    await reveal();
    await bar('.webmcp').waitFor();
    if (scenario === 'off') {
      await bar('.gear').click();
      const setting = bar('.toggle').filter({ hasText: 'Listen for one site tool reply' });
      await setting.click();
      assert.equal(await setting.getAttribute('aria-checked'), 'false');
      await bar('.options .close').click();
    }
    await bar('.talk').click();
    await bar('.tool-question').filter({ hasText: question }).waitFor({ timeout: 30000 });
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
    assert.deepEqual(await site.evaluate(() => window.calls), []);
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
    assert.deepEqual(await site.evaluate(() => window.calls), []);
    await bar('.run-tool').click();
    await bar('.tool-output').waitFor();
    assert.deepEqual(await site.evaluate(() => window.calls), [search]);
    assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1'));
    console.log('Site tool voice review passed:', scenario);
  } finally { await close(); }
}

try {
  for (const scenario of ['answer', 'silence', 'cancel', 'off']) await check(scenario);
} finally { await browser.close(); }
