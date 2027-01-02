// After npm run package:kev, opt in with WEBMCP_LIVE=1 node tests/webmcp-live.js
// Public demo registrations and one fixed, read-only lookup in an offline
// context. Close every demo page before inference. Never execute a prediction.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { canInterpret, catalogForKev, checkedSuggestion } from '../extension/tool-candidates.js';
import { discoverTools, matchTool } from '../extension/webmcp.js';
import { fixture } from './extension-fixture.js';

const commerce = 'https://trywebmcp.com/playground/ecommerce';
const examples = [
  {
    url: commerce,
    text: 'Put two backpacks in my shopping basket',
    tool: 'add_to_cart', args: { product_id: 'backpack', quantity: 2 },
  },
  {
    url: 'https://googlechromelabs.github.io/webmcp-tools/demos/pizza-maker/',
    text: 'Can you make my pizza large?',
    tool: 'set_pizza_size', args: { size: 'Large' },
  },
  {
    url: 'https://trywebmcp.com/playground/customer-support',
    text: 'What happened to my order ORD-1042?',
    tool: 'lookup_order', args: { order_id: 'ORD-1042' },
  },
  {
    url: 'https://trywebmcp.com/playground/travel',
    text: 'Where can I stay in Tokyo for less than $200 a night?',
    tool: 'search_stays', args: { city: 'Tokyo', max_nightly: 200 },
  },
  {
    url: 'https://googlechromelabs.github.io/webmcp-tools/demos/react-flightsearch/',
    text: 'Fly me from SFO to JFK on 2028-07-14 for two passengers one-way',
    tool: 'searchFlights',
    args: { origin: 'SFO', destination: 'JFK', outboundDate: '2028-07-14', passengers: 2, tripType: 'one-way' },
  },
];

async function checkDemoState(page) {
  await page.context().setOffline(true);
  const state = await page.evaluate(async () => {
    const context = document.modelContext;
    const tool = (await context.getTools()).find(t => t.name === 'get_demo_state');
    if (!tool || (tool.source ?? tool.window) !== window || tool.origin !== location.origin ||
        tool.annotations?.readOnlyHint !== true || tool.annotations.consequentialHint ||
        Object.keys(tool.inputSchema?.properties ?? {}).length) throw new Error('Expected a read-only demo lookup');
    const result = await context.executeTool(tool, {});
    return typeof result === 'string' ? JSON.parse(result) : result;
  });
  assert.equal(state.ok, true);
  assert.equal(state.industry, 'ecommerce');
  assert.deepEqual(state.cart, {});
  console.log('Offline get_demo_state returned an empty demo cart.');
}

async function registrations(browser, { url, tool }) {
  const { origin } = new URL(url);
  const page = await browser.newPage({ serviceWorkers: 'block' });
  try {
    await page.route('**/*', route => {
      const request = route.request();
      return request.method() === 'GET' && new URL(request.url()).origin === origin
        ? route.continue() : route.abort();
    });
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
    assert.ok(response.ok(), url + ' returned HTTP ' + response.status());
    // Frameworks can register tools one at a time after the page loads.
    const handles = await page.evaluate(async expected => {
      if (!document.modelContext?.getTools) throw new Error('Chromium needs WebMCPTesting');
      let count = 0;
      for (let i = 0; i < 80; i++) {
        const tools = (await document.modelContext.getTools()).filter(t => (t.source ?? t.window) === window);
        if (tools.length === count && tools.some(t => t.name === expected)) {
          return tools.map(({ name, description, origin, inputSchema, annotations, title }) =>
            ({ name, description, origin, inputSchema, annotations, title }));
        }
        count = tools.length;
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      throw new Error('Missing live registration for ' + expected + ' on ' + location.origin);
    }, tool);
    assert.equal(page.url(), url);
    if (url === commerce) await checkDemoState(page);
    // The Window identity check must happen on the page before serialization.
    const source = { location: { origin } };
    return await discoverTools({ getTools: () => handles.map(t => ({ ...t, source })) }, source);
  } finally {
    await page.context().close();
  }
}

// Run in the fixture's extension host. Reuse the weights across commands,
// discarding a failed worker so a late reply cannot reach the next test.
function infer(message) {
  return new Promise((resolve, reject) => {
    const worker = window.kev ??= new Worker(chrome.runtime.getURL('kev-worker.js'), { type: 'module' });
    const timer = setTimeout(() => fail('Kev timed out'), 120000);
    function fail(reason) {
      clearTimeout(timer);
      worker.terminate();
      window.kev = null;
      reject(new Error(reason));
    }
    worker.onerror = e => fail(e.message);
    worker.onmessage = ({ data }) => {
      if (data.ready) return;
      if (data.failed) return fail('Packaged Kev inference failed');
      clearTimeout(timer);
      resolve(data);
    };
    worker.postMessage(message);
  });
}

test('packaged Kev chooses tools and inputs from live WebMCP registrations', {
  skip: process.env.WEBMCP_LIVE !== '1' && 'Set WEBMCP_LIVE=1 to contact public demo sites',
}, async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
    args: ['--enable-features=WebMCPTesting'] });
  let app;
  try {
    const menus = await Promise.allSettled(examples.map(example => registrations(browser, example)));
    app = await fixture(browser, { dist: process.env.EXTENSION_DIR || 'dist/extension-kev' });
    for (const [i, { url, text, tool, args }] of examples.entries()) await t.test(url, async () => {
      if (menus[i].status === 'rejected') throw menus[i].reason;
      const menu = menus[i].value;
      const tools = catalogForKev(menu);
      assert.ok(canInterpret(text, matchTool(text, menu)), 'Expected a Kev fallback for ' + text);
      assert.ok(tools.some(t => t.name === tool), 'Unsupported live schema on ' + url);
      const result = await app.host.evaluate(infer, { kind: 'webmcp', text, tools });
      console.log(url, tools.length, 'tools', text, tools[result.index]?.name ?? 'no suggestion', result.args, result.confidence);
      const suggestion = checkedSuggestion(text, menu.filter(t => t.inputs), result);
      assert.equal(suggestion?.tool.name, tool, text);
      assert.deepEqual(suggestion.args, args, text);
    });
    assert.ok(app.requests.every(url => new URL(url).hostname === '127.0.0.1'));
  } finally {
    await app?.close();
    await browser.close();
  }
});
