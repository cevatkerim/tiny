// Exercise the packaged Kev controller and overlay with Chromium's WebMCP.
// Run scripted proposals and real local inference in separate contexts.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--enable-features=WebMCPTesting'],
});
async function check(test) {
  const app = await fixture(browser, { dist: process.env.EXTENSION_DIR || 'dist/extension-kev' });
  try {
    app.site.context().setDefaultTimeout(15000);
    await test(app);
    assert.ok(app.requests.every(url => new URL(url).hostname === '127.0.0.1'));
  } finally { await app.close(); }
}

async function scripted({ site, host, panel, activate }) {
  const { bar, type, status, reveal } = assistantUI(panel, site);
  // Hold each proposal until the test has inspected the worker request.
  await site.context().route('**/kev-worker.js', async route => route.fulfill({
    response: await route.fetch(), // Preserve the packaged worker's isolation headers.
    contentType: 'text/javascript', body: `
      const test = new BroadcastChannel('kev-test');
      self.onmessage = ({ data }) => {
        self.postMessage({ ready: true });
        if (data.kind === 'webmcp') test.postMessage(data);
        else self.postMessage({ index: -1, confidence: 0 });
      };
      test.onmessage = ({ data }) => self.postMessage(data);
    `,
  }));
  await host.evaluate(() => {
    window.queries = [];
    window.channel = new BroadcastChannel('kev-test');
    channel.onmessage = ({ data }) => queries.push(data);
  });

  const description = 'Find products by brand and price. '.repeat(5);
  const limit = 'Maximum price in dollars. '.repeat(5);
  await site.evaluate(async ({ description, limit }) => {
    window.calls = [];
    const navigation = document.createElement('button');
    navigation.textContent = 'Check existing projects';
    document.querySelector('main').append(navigation);
    await document.modelContext.registerTool({
      name: 'browse_inventory', description, annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object', required: ['query', 'maker', 'spending_cap'],
        properties: {
          query: { type: 'string', minLength: 1 },
          maker: { type: 'string', enum: ['Acme', 'Orbit'], default: 'Orbit', description: 'Brand' },
          spending_cap: { type: 'number', minimum: 0, maximum: 500, description: limit },
        },
        'x-tiny-commands': ['inventory by {maker}'],
      },
      execute(args) { calls.push(args); return JSON.stringify(args); },
    });
    await document.modelContext.registerTool({
      name: 'unsupported', description: 'Nested fields must stay out of the model request.',
      inputSchema: { type: 'object', properties: { details: { type: 'object' } } },
      execute() { calls.push('unsupported'); return 'Unexpected call'; },
    });
  }, { description, limit });
  await activate(true);
  await reveal();
  await bar('.webmcp').waitFor();
  const run = bar('.run-tool');
  const idle = bar('.bar[data-mode=idle]');
  const calls = () => site.evaluate(() => window.calls);
  const text = 'Any Acme jackets below $90?';
  const args = { query: 'jackets', maker: 'Acme', spending_cap: 90 };
  const propose = args => host.evaluate(args => channel.postMessage({ index: 0, confidence: 0.94, args }), args);

  await type(text);
  await host.waitForFunction(() => queries.length === 1);
  // Compare the entire serialized message, including both description limits.
  // No handles, defaults, phrase hints, page fields or unsupported tools.
  assert.deepEqual(await host.evaluate(() => JSON.parse(JSON.stringify(queries[0]))), {
    kind: 'webmcp', text, tools: [{
      name: 'browse_inventory', description: description.slice(0, 120), inputs: [
        { key: 'query', required: true, description: '', rule: { type: 'string', minLength: 1 } },
        { key: 'maker', required: true, description: 'Brand', rule: { type: 'string', enum: ['Acme', 'Orbit'] } },
        { key: 'spending_cap', required: true, description: limit.slice(0, 100), rule: { type: 'number', minimum: 0, maximum: 500 } },
      ],
    }],
  });
  assert.deepEqual(await calls(), []);
  await propose(args);
  await run.waitFor();
  for (const [key, value] of Object.entries(args)) {
    assert.equal(await bar('[aria-label=' + key + ']').inputValue(), String(value));
  }
  await run.evaluate(button => button.click());
  assert.deepEqual(await calls(), []);
  await run.click();
  await bar('.tool-output').waitFor();
  assert.deepEqual(await calls(), [args]);
  await bar('.site-tools .close').click();

  // An invented option and a real option absent from the request both fail.
  for (const [i, maker] of ['Imaginary', 'Orbit'].entries()) {
    await type(text);
    await host.waitForFunction(n => queries.length === n, i + 2);
    await propose({ ...args, maker });
    await idle.waitFor();
    assert.equal(await run.count(), 0);
    assert.deepEqual(await calls(), [args]);
  }

  await type('Highlight Search catalog');
  await status(/Highlighted.*Search catalog/i);
  assert.equal(await host.evaluate(() => queries.length), 3);
  assert.ok(!await site.evaluate(() => window.clicked));
  await bar('.dismiss').click();

  await type('Check existing projects');
  await status(/Highlighted.*Check existing projects/i);
  assert.equal(await host.evaluate(() => queries.length), 3);
  await bar('.dismiss').click();

  await type(text);
  await host.waitForFunction(() => queries.length === 4);
  await host.evaluate(args => channel.postMessage({ index: 0, confidence: 0.94, uncertain: true, args }), args);
  await bar('.page-choice').waitFor();
  await bar('.tool-choice').click();
  assert.match(await bar('.site-tools').innerText(), /Suggested by Kev/);
  assert.equal(await bar('[aria-label=maker]').inputValue(), 'Acme');
  assert.deepEqual(await calls(), [args]);
  await bar('.site-tools .close').click();

  await type(text);
  await host.waitForFunction(() => queries.length === 5);
  await bar('.cancel').click();
  await idle.waitFor();
  await propose(args);
  assert.equal(await run.count(), 0);
  assert.deepEqual(await calls(), [args]);
  console.log('Kev tool review passed for explicit values, invalid proposals, page commands and cancellation.');
}

async function packaged({ site, panel, activate, requests }) {
  // No phrase hints. The two city names must be assigned to different
  // string fields, and the passenger count must stay out of both.
  await site.evaluate(async () => {
    window.calls = [];
    const register = (name, description, properties) => document.modelContext.registerTool({
      name, description, inputSchema: { type: 'object', properties, required: Object.keys(properties) },
      execute(args) { calls.push([name, args]); return 'Unexpected call'; },
    });
    await register('browse_inventory', 'Filter products by text, maker and maximum price.', {
      query: { type: 'string', description: 'Product keywords' },
      maker: { type: 'string', enum: ['Acme', 'Cascade'] }, spending_cap: { type: 'number' },
    });
    await register('basket_insert', 'Add products to a basket', {
      item: { type: 'string', enum: ['Blue mug', 'Stone plate'] }, units: { type: 'number' },
    });
    await register('lookup_routes', 'Find flights between two cities for a given group size', {
      departure: { type: 'string' }, arrival: { type: 'string' }, travelers: { type: 'number' },
    });
  });
  const { bar, type, reveal } = assistantUI(panel, site);
  await activate(true);
  await reveal();
  await bar('.webmcp').waitFor();
  await type('I am traveling from Lisbon to Faro for two passengers');
  const run = bar('.run-tool');
  const choice = bar('.tool-choice').filter({ hasText: /lookup routes/i });
  await run.or(choice).waitFor({ timeout: 95000 });
  if (await choice.isVisible()) await choice.click();
  await bar('.tool-heading').filter({ hasText: 'lookup_routes' }).waitFor();
  await run.waitFor();
  assert.equal(await bar('[aria-label=departure]').inputValue(), 'Lisbon');
  assert.equal(await bar('[aria-label=arrival]').inputValue(), 'Faro');
  assert.equal(await bar('[aria-label=travelers]').inputValue(), '2');
  assert.ok(requests.some(url => url.endsWith('/kev-worker.js')));
  assert.ok(requests.some(url => url.endsWith('/model_q4f16.onnx_data')));
  await bar('.site-tools .close').click();
  assert.deepEqual(await site.evaluate(() => window.calls), []);
  console.log('Packaged Kev proposed Lisbon to Faro for two travelers and waited for manual review.');
}

try {
  await check(scripted);
  await check(packaged);
} finally { await browser.close(); }
