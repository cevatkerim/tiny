// Exercise the debug panel against the built demo with a fully mocked provider.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const url = new URL(process.env.WIDGET_URL || 'http://127.0.0.1:4173/widget/');
url.searchParams.set('debug', '1');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
  const ui = selector => page.locator('#tiny-guide').locator(selector);
  const panel = ui('.debug-panel');
  const entries = ui('.debug-list .debug-entry');
  const groups = ui('.debug-command');
  const total = async () => Number((await ui('.debug-total').textContent()).match(/\$\s*([\d.]+)/)?.[1]);
  const errors = [], calls = [], payloads = [];
  page.on('pageerror', error => errors.push(error.message));

  // Never connect to a real provider, including for unexpected endpoints.
  await page.route('https://openrouter.ai/**', route => {
    const req = route.request();
    const call = req.method() + ' ' + new URL(req.url()).pathname;
    calls.push(call);
    const reply = json => route.fulfill({ json: { ...json, privateMetadata: 'provider-only-marker' } });
    if (call === 'GET /api/v1/key') return reply({ data: { label: 'provider-only-marker' } });
    if (!['POST /api/v1/decisions', 'POST /api/v1/chat/completions'].includes(call)) return route.abort();
    const body = req.postDataJSON();
    payloads.push(body);
    const options = body.questions?.destination.criteria ?? JSON.parse(body.messages[1].content).options;
    const target = Object.keys(options).find(token => options[token] === 'Heading · Time saved');
    if (!target) return route.abort();
    if (body.questions) {
      // First abstain to exercise the cascade. Next answer without a price.
      const choice = payloads.length === 1 ? 'none' : target;
      const probabilities = Object.fromEntries(Object.keys(options).map(k => [k, Number(k === choice)]));
      return reply({
        answers: { destination: { type: 'choice', choice, probabilities, confidence: 1 } },
        usage: { input_tokens: 213, output_tokens: 37, cost: choice === 'none' ? 0.000002 : undefined },
      });
    }
    return reply({
      choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ type: 'function', function: {
        name: 'select_destination', arguments: JSON.stringify({ destination: target }),
      } }] } }],
      usage: { prompt_tokens: 437, completion_tokens: 29, cost: 0.000004 },
    });
  });

  async function send(text) {
    await ui('.keyboard').click();
    await ui('.type input').fill(text);
    await ui('.type input').press('Enter');
    await ui('.bar[data-state="idle"]').waitFor();
    await ui('.spot').waitFor();
  }

  await page.goto(url.href);
  await panel.waitFor();
  const slider = panel.getByRole('slider', { name: 'Silence delay' });
  const reset = panel.getByRole('button', { name: 'Reset silence delay' });
  assert.equal(await slider.inputValue(), '920');
  assert.equal(await reset.isDisabled(), true);
  await slider.press('End');
  assert.equal(await slider.inputValue(), '2000');
  assert.equal(await slider.getAttribute('aria-valuetext'), '2,000 ms');
  await slider.press('Home');
  assert.equal(await slider.inputValue(), '120');
  await slider.press('ArrowRight');
  assert.equal(await ui('.debug-silence output').textContent(), '160 ms');
  await page.reload();
  assert.equal(await slider.inputValue(), '160');
  await reset.click();
  await page.reload();
  assert.equal(await slider.inputValue(), '920');
  await slider.press('ArrowLeft');
  await ui('.debug-close').click();
  await panel.waitFor({ state: 'hidden' });
  await ui('.debug-toggle').click();
  await panel.waitFor();
  assert.equal(await slider.inputValue(), '880');
  await ui('.settings').click();
  await ui('#matching select').selectOption('cascade');
  await ui('#matching input').fill('sk-or-v1-' + 'debug-fixture-only');
  await ui('#matching [type=submit]').click();
  await ui('#matching').waitFor({ state: 'hidden' });
  assert.equal(await entries.count(), 1);
  await send('How many hours have I saved?');
  assert.equal(await entries.count(), 3);
  assert.equal(await total(), 0.000006);
  assert.equal(await groups.count(), 1);
  assert.equal(await groups.locator('.command-delay').count(), 0);
  assert.equal(await groups.first().locator('.command-cost').textContent(), '$0.000006');
  assert.equal(await groups.first().locator('.debug-entry').count(), 2);
  assert.deepEqual(await groups.first().locator('.command-stages div').evaluateAll(rows => rows.map(row => row.dataset.tone)),
    ['model', 'mistral', 'page']);
  assert.match(await groups.first().locator('.command-outcome').textContent(), /Time saved/);
  assert.deepEqual(payloads.map(p => p.model), ['typesafe/jev-1.16', 'mistralai/mistral-5-nano']);
  const shown = (await entries.locator('pre').allTextContents()).filter(text => text.includes('"model"')).map(JSON.parse);
  assert.equal(shown.length, 2);
  for (const body of payloads) assert.deepEqual(shown.find(p => p.model === body.model), body);

  await send('Find the time savings metric.');
  assert.equal(await entries.count(), 4);
  assert.equal(await groups.count(), 2);
  assert.equal(await groups.first().locator('.debug-entry').count(), 1);
  assert.equal(await groups.first().locator('.command-cost').textContent(), 'Not reported');
  assert.equal(await groups.last().locator('.command-cost').textContent(), '$0.000006');
  assert.equal(await total(), 0.000006);
  assert.match(await ui('.debug-note').textContent(), /unpriced|not reported/i);
  const sensitive = /authorization|bearer |sk-or-|debug-fixture-only|provider-only-marker/i;
  assert.doesNotMatch(await panel.textContent(), sensitive);
  const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  assert.doesNotMatch(storage, sensitive);
  assert.doesNotMatch(storage, /select_destination|chat\/completions|typesafe\/jev|mistralai\/mistral|tool_choice/);
  await ui('.debug-clear').click();
  assert.equal(await entries.count(), 0);
  assert.equal(await groups.count(), 0);
  assert.equal(await slider.inputValue(), '880');
  assert.equal(await total(), 0);
  assert.deepEqual(calls, ['GET /api/v1/key', 'POST /api/v1/decisions', 'POST /api/v1/chat/completions', 'POST /api/v1/decisions']);
  assert.deepEqual(errors, []);
  console.log('Grouped command timings, request bodies, costs, privacy and reset passed');
} finally {
  await browser.close();
}
