// Exercise the packaged overlay, controller and broker against both static demos
// at a Pages-style subpath. The fixture simulates MV3 grants and messaging.
// WebMCP registration, discovery and execution are Chromium's own API.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--enable-features=WebMCPTesting'],
});
// Only ordinary page matching can cold-start Kev here. Keep WebMCP
// routing and confirmation assertions on the normal short timeout.
const highlightTimeout = process.env.EXTENSION_DIR?.endsWith('-kev') ? 60000 : 10000;

async function run(native) {
  const { site, panel, siteOrigin, activate, close, host, background } = await fixture(browser);
  try {
    const errors = [];
    for (const view of [site, panel, host, background]) {
      view.setDefaultTimeout(10000);
      view.on('pageerror', e => errors.push(e.message));
    }
    await site.route('**/tiny/**', route => {
      const file = new URL(route.request().url()).pathname.slice('/tiny/'.length) || 'index.html';
      if (file === 'soundroom/') return route.fulfill({ path: resolve('dist/cinema/soundroom/index.html') });
      assert.match(file, /^[\w-]+\.(?:js|html|css|svg)$/);
      return route.fulfill({ path: resolve('dist/cinema', file) });
    });
    if (!native) await site.addInitScript(() => Object.defineProperty(document, 'modelContext', { value: undefined }));
    await site.goto(siteOrigin + '/tiny/');
    const mode = site.locator('.mode', { hasText: native ? '3 tools registered' : 'WebMCP unavailable' });
    await mode.waitFor();
    assert.equal(await site.locator('[data-tiny-assistant], #tiny-guide').count(), 0);
    assert.equal(await site.locator('.poster img').evaluateAll(imgs => imgs.filter(i => i.naturalWidth).length), 3);
    const { bar, type, reveal, status } = assistantUI(panel, site);
    await activate(true);
    await reveal();
    if (!native) {
      assert.equal(await bar('.webmcp').isVisible(), false);
      await type('Site tools');
      await status(/WebMCP is unavailable/);
      await type('Find Night Train at 9:30 PM');
      await status(/Highlighted.*Night Train/, highlightTimeout);
      assert.deepEqual(errors, []);
      console.log('CMC without WebMCP preserves ordinary Tiny navigation.');
      return;
    }
    const names = () => site.evaluate(async () => (await document.modelContext.getTools()).map(t => t.name).sort());
    const tools = ['film_details', 'find_screenings', 'prepare_visit'];
    assert.deepEqual(await names(), tools);
    const recordCalls = () => site.evaluate(() => {
      window.calls = [];
      document.modelContext.addEventListener('toolactivated', e => window.calls.push(e.toolName));
    });
    await recordCalls();
    const calls = () => site.evaluate(() => window.calls);
    const run = bar('.run-tool');
    const output = bar('.tool-output');
    const value = key => bar('[aria-label=' + key + ']').inputValue();
    const dismiss = () => bar('.site-tools .close').click();
    const click = name => site.getByRole('button', { name, exact: true }).click();
    await bar('.webmcp').click();
    assert.deepEqual((await bar('.tool-row strong').allTextContents()).sort(), tools);
    await dismiss();
    await type('Two seats after 8 PM');
    await run.waitFor();
    assert.equal(await bar('[aria-label=after]').inputValue(), '20:00');
    assert.equal(await bar('[aria-label=seats]').inputValue(), '2');
    for (const [width, height] of [[1280, 720], [1024, 640], [390, 600], [1280, 900]]) {
      await site.setViewportSize({ width, height });
      const visible = await run.evaluate(el => {
        const { x, y, width, height } = el.getBoundingClientRect();
        const root = el.getRootNode();
        return [y + 3, y + height - 3].every(py => root.elementFromPoint(x + width / 2, py) === el);
      });
      assert.ok(visible, 'Run tool must be reachable at ' + width + '×' + height);
    }
    await run.evaluate(el => el.click());
    assert.deepEqual(await calls(), []);
    assert.ok(await site.locator('#answer').isHidden());
    await run.click();
    await output.filter({ hasText: 'Night Train' }).waitFor();
    assert.deepEqual(await calls(), ['find_screenings']);
    assert.equal(await site.locator('#answer .hit').count(), 2);
    assert.match(await site.locator('#answer').innerText(), /Afterglow.*only 1 seat/);
    await dismiss();
    await site.locator('#inspect').click();
    const [input, result] = (await site.locator('#content > pre').allTextContents()).map(s => JSON.parse(s));
    assert.deepEqual(input, { seats: 2, after: '20:00' });
    assert.deepEqual(result.structuredContent.screenings.map(s => s.film), ['Low Tide', 'Night Train']);
    await click('Close');

    await type('What is Afterglow about?');
    await run.click();
    await output.filter({ hasText: 'Elena Costa' }).waitFor();
    await type('Do not plan Low Tide at 8:15 for two');
    await status(/Cancelled/);
    await type('Plan Low Tide at 8:15 for two');
    await bar('[aria-label=seats]').fill('9');
    await run.click();
    await bar('.tool-note').filter({ hasText: 'Check the value' }).waitFor();
    assert.deepEqual(await calls(), ['find_screenings', 'film_details']);
    await bar('[aria-label=seats]').fill('2');
    await run.click();
    await site.getByText('$24 total').waitFor();
    assert.equal(await site.locator('#count').innerText(), '0');
    await site.locator('#dialog select').selectOption('3');
    await site.getByText('$36 total').waitFor();
    await click('Save to my plan');
    assert.equal(await site.locator('#count').innerText(), '1');
    await click('Remove Low Tide');
    await click('Close');
    assert.equal(await site.locator('#count').innerText(), '0');
    const expected = ['find_screenings', 'film_details', 'prepare_visit'];
    assert.deepEqual(await calls(), expected);

    // A specific request goes straight to review, even with a visible film title.
    await type('I need ticket to low tide after 8pm');
    await run.waitFor();
    assert.equal(await value('film'), 'Low Tide');
    assert.equal(await value('after'), '20:00');
    assert.equal(await value('seats'), '1');
    assert.deepEqual(await calls(), expected);
    await dismiss();
    await type('two seats after 8pm for low tide');
    await run.waitFor();
    assert.equal(await bar('[aria-label=film]').inputValue(), 'Low Tide');
    assert.equal(await bar('[aria-label=after]').inputValue(), '20:00');
    assert.equal(await bar('[aria-label=seats]').inputValue(), '2');
    assert.deepEqual(await calls(), expected);
    await run.click();
    await output.filter({ hasText: 'Low Tide' }).waitFor();
    assert.deepEqual(await site.locator('#answer .hit strong').allTextContents(), ['Low Tide']);
    expected.push('find_screenings');
    assert.deepEqual(await calls(), expected);
    await dismiss();

    // An ambiguous request waits for a trusted decision. Review still requires Run.
    const ambiguous = 'Two seats for Low Tide';
    const review = bar('.site-tools .tool-choice').first();
    const find = bar('.site-tools .page-choice');
    const ring = site.locator('[data-tiny-guide-highlight]');
    await type(ambiguous);
    await review.evaluate(el => el.click());
    await find.evaluate(el => el.click());
    assert.ok(await review.isVisible() && await find.isVisible());
    assert.ok(!await run.count() && !await ring.count());
    assert.deepEqual(await calls(), expected);
    await review.click();
    await run.waitFor();
    assert.equal(await bar('[aria-label=film]').inputValue(), 'Low Tide');
    assert.equal(await bar('[aria-label=seats]').inputValue(), '2');
    assert.deepEqual(await calls(), expected);
    await dismiss();
    await type(ambiguous);
    await review.press('Escape');
    await bar('.site-tools').waitFor({ state: 'hidden' });
    assert.ok(!await ring.count());

    for (const text of [ambiguous, 'Low Tide', 'Highlight Low Tide']) {
      await type(text);
      if (text === ambiguous) await find.click();
      await status(/Highlighted “Low Tide”/, highlightTimeout);
      assert.equal(await ring.count(), 1);
      assert.ok(!await run.count() && !await site.locator('dialog[open]').count());
      await bar('.dismiss').click();
      await ring.waitFor({ state: 'detached' });
    }
    async function resetTools() {
      await site.evaluate(() => document.getElementById('enable').click());
      await bar('.webmcp').waitFor({ state: 'hidden' });
      assert.ok(!await run.count() && !await review.count() && !await find.count());
      assert.deepEqual(await names(), []);
      await site.locator('#enable').check();
      await mode.waitFor();
      await reveal();
      await bar('.webmcp').waitFor();
      assert.deepEqual(await names(), tools);
    }
    await type(ambiguous);
    await review.waitFor();
    await resetTools();
    await type('Site tools');
    await bar('.tool-row').first().waitFor();
    await bar('.tool-row').filter({ hasText: 'prepare_visit' }).click();
    await run.waitFor();
    await resetTools();
    assert.deepEqual(await calls(), expected);

    // A site unfamiliar to Tiny can use standard WebMCP without custom metadata.
    await site.evaluate(async () => {
      await document.modelContext.registerTool({
        name: 'lookup_stock', description: 'Check availability', inputSchema: {
          type: 'object', properties: { product: { type: 'string' } }, required: ['product'],
        },
        execute: ({ product }) => '<b>' + product + '</b>',
      });
    });
    await type('Use lookup stock');
    const field = bar('[aria-label=product]');
    await field.fill('Paper');
    await run.click();
    await output.waitFor();
    assert.equal(await output.textContent(), '<b>Paper</b>');
    assert.equal(await output.locator('b').count(), 0);
    await site.reload();
    await mode.waitFor();
    await reveal();
    await bar('.webmcp').waitFor();
    assert.ok(!await run.count() && !await output.count());
    assert.equal(await site.locator('dialog[open], .match').count(), 0);
    for (const width of [320, 390, 750, 980, 1024, 1376]) {
      await site.setViewportSize({ width, height: 800 });
      assert.ok(await site.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + width);
    }

    // Both Pages demos share a site grant. Follow the published links and
    // check that only the current document's tools are available.
    const question = bar('.tool-question');
    const answer = bar('.tool-reply');
    await site.getByRole('link', { name: /Soundroom/ }).click();
    await site.waitForURL(siteOrigin + '/tiny/soundroom/');
    await site.locator('#status.ready').waitFor();
    assert.deepEqual(await names(), ['add_to_cart', 'search_catalog']);
    await recordCalls();
    await reveal();
    await bar('.webmcp').waitFor();
    await type('I’d like to find headphones.');
    assert.equal(await question.innerText(), 'What brand and maximum price?');
    await answer.fill('Apple headphones below $200');
    await answer.press('Enter');
    assert.equal(await value('query'), 'headphones');
    assert.equal(await value('brand'), 'Apple');
    assert.equal(await value('max_price'), '200');
    assert.deepEqual(await calls(), []);
    assert.equal(await site.locator('#results li').count(), 4);
    await run.click();
    await output.filter({ hasText: 'Apple Drift · $179' }).waitFor();
    assert.deepEqual(await calls(), ['search_catalog']);
    assert.deepEqual(JSON.parse(await site.locator('#args').textContent()), { query: 'headphones', brand: 'Apple', max_price: 200 });
    assert.deepEqual(await site.locator('#results strong').allTextContents(), ['Apple Drift']);
    assert.equal(await site.locator('#results .price').textContent(), '$179');
    await dismiss();

    await type('Add one Apple Drift to my cart');
    await run.waitFor();
    assert.equal(await value('product_id'), 'Apple Drift');
    assert.equal(await value('quantity'), '1');
    assert.deepEqual(await calls(), ['search_catalog']);
    const cart = site.locator('#cart-count');
    assert.equal(await cart.innerText(), '0 items');
    await run.click();
    await output.filter({ hasText: 'Added Apple Drift' }).waitFor();
    assert.deepEqual(await calls(), ['search_catalog', 'add_to_cart']);
    assert.deepEqual(JSON.parse(await site.locator('#args').textContent()), { product_id: 'Apple Drift', quantity: 1 });
    assert.equal(await cart.innerText(), '1 item');
    assert.match(await site.locator('#cart-items').innerText(), /Apple Drift × 1/);
    assert.equal(await site.locator('#results li').count(), 1);
    await dismiss();
    await click('Reset');
    assert.equal(await cart.innerText(), '0 items');
    assert.equal(await site.locator('#cart-items li').count(), 0);
    assert.equal(await site.locator('#results li').count(), 4);
    await site.getByRole('link', { name: /CMC Cinemas/ }).click();
    await site.waitForURL(siteOrigin + '/tiny/');
    await mode.waitFor();
    assert.deepEqual(await names(), tools);

    // A separate shop supplies ordinary schemas, no Tiny phrases. Its own form
    // and button must stay untouched while the visitor reviews tool arguments.
    await site.route('**/shop', route => route.fulfill({ contentType: 'text/html', body:
      '<main><label>Tool arguments JSON<textarea></textarea></label><button>Add to cart</button></main>' }));
    await site.goto(siteOrigin + '/shop');
    await recordCalls();
    await site.evaluate(async () => {
      document.querySelector('button').onclick = () => window.calls.push('button');
      document.querySelector('textarea').oninput = () => window.calls.push('input');
      const register = (name, description, properties) => document.modelContext.registerTool({
        name, description, inputSchema: { type: 'object', properties, required: Object.keys(properties) },
        execute: args => JSON.stringify(args),
      });
      await register('search_products', 'Search products by name and price', {
        query: { type: 'string', maxLength: 120 }, max_price: { type: 'number', minimum: 0, maximum: 10000000 },
      });
      await register('add_to_cart', 'Add a product to the cart', {
        product_id: { type: 'string', enum: ['backpack', 'bottle', 'organizer', 'headphones'] },
        quantity: { type: 'integer', minimum: 1, maximum: 10 },
      });
    });
    await reveal();
    await bar('.webmcp').waitFor();
    await host.evaluate(() => {
      window.micRequests = 0;
      navigator.mediaDevices.getUserMedia = () => { window.micRequests++; throw Error('Unexpected microphone request'); };
    });
    await type('add to cart');
    assert.equal(await value('product_id'), '');
    assert.equal(await value('quantity'), '');
    await dismiss();
    await type('add two backpacks to cart');
    assert.equal(await value('product_id'), 'backpack');
    assert.equal(await value('quantity'), '2');
    assert.equal(await question.count(), 0);
    assert.deepEqual(await calls(), []);
    assert.equal(await site.locator('textarea').inputValue(), '');
    await run.click();
    assert.deepEqual(JSON.parse(await output.textContent()), { product_id: 'backpack', quantity: 2 });
    await dismiss();
    await type('search');
    await find.waitFor();
    await review.click();
    await bar('.tool-heading').filter({ hasText: 'search_products' }).waitFor();
    await dismiss();
    await type('Can you search for some headphones?');
    assert.equal(await value('query'), 'headphones');
    assert.equal(await value('max_price'), '');
    assert.match(await question.innerText(), /maximum price/i);
    await run.click();
    await bar('.tool-note').filter({ hasText: 'Check the value for max_price' }).waitFor();
    assert.deepEqual(await calls(), ['add_to_cart']);
    await dismiss();
    const shopCalls = ['add_to_cart'];
    await type('Can you add the travel organizer to my cart?');
    assert.equal(await value('product_id'), 'organizer');
    assert.equal(await question.innerText(), 'How many?');
    await answer.fill('eleven');
    await answer.press('Enter');
    await bar('.reply-status').filter({ hasText: 'couldn’t match' }).waitFor();
    assert.equal(await value('quantity'), '');
    await answer.fill('one');
    await bar('.apply-reply').click();
    assert.equal(await value('quantity'), '1');
    assert.deepEqual(await calls(), shopCalls);
    await dismiss();
    for (const [command, query] of [['search for backpack under $100', 'backpack'], ['find products under $100', '']]) {
      await type(command);
      assert.equal(await value('query'), query);
      assert.equal(await value('max_price'), '100');
      assert.deepEqual(await calls(), shopCalls);
      await run.click();
      assert.deepEqual(JSON.parse(await output.textContent()), { query, max_price: 100 });
      shopCalls.push('search_products');
      await dismiss();
    }
    assert.deepEqual(await calls(), shopCalls);
    assert.equal(await site.locator('textarea').inputValue(), '');
    // A different catalog requires both filters. No site hints, mic access,
    // model, or tool calls are needed to resolve a typed follow-up.
    await site.reload();
    await recordCalls();
    await site.evaluate(async () => {
      await document.modelContext.registerTool({
        name: 'searchCatalog', description: 'Filter the catalog', inputSchema: {
          type: 'object', required: ['query', 'brand', 'maxPrice'], properties: {
            query: { type: 'string', minLength: 1 }, maxPrice: { type: 'number', minimum: 1 },
            brand: { type: 'string', enum: ['Sony', 'Apple'] }, color: { type: 'string' },
          },
        },
        execute: args => JSON.stringify(args),
      });
    });
    await reveal();
    await bar('.webmcp').waitFor();
    await type('I’d like to find headphones');
    assert.equal(await question.innerText(), 'What brand and maximum price?');
    await answer.fill('Apple headphones below $200');
    await answer.press('Enter');
    assert.equal(await value('query'), 'headphones');
    assert.equal(await value('brand'), 'Apple');
    assert.equal(await value('maxPrice'), '200');
    assert.equal(await value('color'), '');
    assert.equal(await question.count(), 0);
    assert.deepEqual(await calls(), []);
    await run.click();
    assert.deepEqual(JSON.parse(await output.textContent()), { query: 'headphones', brand: 'Apple', maxPrice: 200 });
    await dismiss();
    await type('I’d like to find headphones');
    await answer.waitFor();
    await bar('[aria-label=brand]').press('ArrowDown');
    assert.equal(await question.count(), 0);
    assert.equal(await value('brand'), 'Sony');
    await dismiss();
    assert.deepEqual(await calls(), ['searchCatalog']);
    assert.equal(await host.evaluate(() => window.micRequests), 0);
    assert.deepEqual(errors, []);
    console.log('Native WebMCP with simulated grants passed for CMC, Soundroom and unhinted shop tools.');
  } finally { await close(); }
}

try {
  await run(false);
  await run(true);
} finally { await browser.close(); }
