// Exercise the packaged overlay, controller and broker against the static demo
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
      await status(/Highlighted.*Night Train/);
      assert.deepEqual(errors, []);
      console.log('CMC without WebMCP preserves ordinary Tiny navigation.');
      return;
    }
    const names = () => site.evaluate(async () => (await document.modelContext.getTools()).map(t => t.name).sort());
    const tools = ['film_details', 'find_screenings', 'prepare_visit'];
    assert.deepEqual(await names(), tools);
    await site.evaluate(() => {
      window.calls = [];
      document.modelContext.addEventListener('toolactivated', e => window.calls.push(e.toolName));
    });
    const calls = () => site.evaluate(() => window.calls);
    const run = bar('.run-tool');
    const output = bar('.tool-output');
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
    assert.deepEqual(await calls(), ['find_screenings', 'film_details', 'prepare_visit']);

    await type('Site tools');
    await bar('.tool-row').first().waitFor();
    await bar('.tool-row').filter({ hasText: 'prepare_visit' }).click();
    await run.waitFor();
    await site.evaluate(() => document.getElementById('enable').click());
    await bar('.webmcp').waitFor({ state: 'hidden' });
    assert.ok(!await run.count());
    assert.deepEqual(await names(), []);
    await site.locator('#enable').check();
    await mode.waitFor();
    await reveal();
    await bar('.webmcp').waitFor();
    assert.deepEqual(await names(), tools);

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
    assert.deepEqual(errors, []);
    console.log('Native WebMCP with simulated grants passed for all three CMC tools and an unrelated tool.');
  } finally { await close(); }
}

try {
  await run(false);
  await run(true);
} finally { await browser.close(); }
