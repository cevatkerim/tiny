// Real local decisions in Chromium or WebKit, with simulated extension APIs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright-core';
import demo from '../examples/reading-room.mjs';
import { assistantUI } from './assistant-ui.js';
import { fixture } from './extension-fixture.js';

const engine = process.argv[2] ?? 'chromium';
assert.ok(['chromium', 'webkit'].includes(engine), 'Use chromium or webkit');
const safari = engine === 'webkit';
const dist = safari ? 'dist/extension-safari-kev' : 'dist/extension-kev';
if (safari) {
  const manifest = JSON.parse(readFileSync(dist + '/manifest.json', 'utf8'));
  assert.deepEqual(manifest.background, { scripts: ['background.js'], persistent: false, preferred_environment: ['document'] });
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.side_panel, undefined);
  assert.equal(manifest.cross_origin_opener_policy, undefined);
  assert.equal(manifest.cross_origin_embedder_policy, undefined);
}
const browser = safari
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
let app;
try {
  app = await fixture(browser, { dist, debug: !safari, granted: !safari, omitModelLengths: true });
  async function debugWindow(enable = false) {
    const popup = await app.openPopup();
    if (enable) await popup.locator('#enable:enabled').check();
    await Promise.all([popup.waitForEvent('close'), popup.locator('#debug').click()]);
    return app.panel;
  }
  if (safari) {
    // Use the same page and prompts as the Mac acceptance check, on loopback.
    await app.site.route(app.siteOrigin + '/**', async route => {
      const response = demo.fetch(new Request(route.request().url()));
      await route.fulfill({ contentType: 'text/html;charset=UTF-8', body: await response.text() });
    });
    await app.site.reload();
    await debugWindow(true);
  }
  const { panel, site, host, requests, modelWarnings } = app;
  if (safari) {
    assert.equal(host, app.background);
    assert.equal(await host.evaluate(() => !!self.crossOriginIsolated), false);
  }
  const { ui, ask, bar } = assistantUI(panel, site);
  await panel.setViewportSize({ width: 385, height: 900 });
  panel.on('pageerror', e => console.error(e.message));
  panel.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0, 250)); });
  await ui('.site.connected').waitFor();
  assert.equal(await ui('.kev input').isChecked(), true);
  const weightLoads = () => requests.filter(url => url.endsWith('/model_q4f16.onnx_data')).length;
  async function decide(query, expected) {
    const details = await ask(query, expected, 95000);
    console.log(await details.innerText());
    assert.match(await details.locator('.command-note').textContent(), /Kev evaluated 3 labels/);
    assert.equal(await details.locator('.command-cost').textContent(), '$0.00');
    assert.equal(await details.locator('.debug-labels li').count(), 3);
  }
  if (safari) {
    await ask('Search', /Highlighted.*Search/);
    assert.ok(!requests.some(url => url.endsWith('/kev-worker.js')));
    assert.equal(weightLoads(), 0);
    for (const phase of ['cold', 'warm']) {
      await bar('.dismiss').click();
      await decide('I want to look up keywords', /Highlighted.*Search/);
      assert.equal(weightLoads(), 1, phase + ' command should share one read of the weights');
      assert.ok(await site.locator('#topics').isHidden(), 'A model result must not click Search');
    }
    // TinyASR can finalize a short command with an ellipsis.
    await bar('.dismiss').click();
    await decide('I want to look up keywords...', /Highlighted.*Search/);
    assert.ok(await site.locator('#topics').isHidden());
    const click = await ask('Click it.', /Clicked the highlighted control/);
    assert.doesNotMatch(await click.innerText(), /Kev evaluated/);
    assert.ok(await site.locator('#topics').isVisible(), 'A separate user command opens the popover');
    await site.evaluate(() => document.querySelector('#topics').hidePopover());
  }
  await site.evaluate(() => {
    document.body.innerHTML = '<main><button>Compare prices</button><button>Search catalog</button><button>Help</button></main>';
  });
  await decide('where can I compare costs', /Highlighted.*Compare prices/);
  const shortlist = ui('.debug-command').first().locator('.debug-labels');
  await shortlist.locator('summary').click();
  assert.match(await shortlist.locator('.chosen').innerText(), /Compare prices/);
  await shortlist.locator('summary').click();
  assert.equal(await ui('.command-stages [data-tone=warmup]').count(), 1);
  if (process.env.KEV_SCREENSHOT) await panel.screenshot({path: process.env.KEV_SCREENSHOT});
  await decide('show me my invoices', /No clear match/);
  assert.equal(await shortlist.locator('.chosen').count(), 0);
  assert.equal(await ui('.command-stages [data-tone=warmup]').count(), 1);
  await ui('.kev input').uncheck();
  await ui('.model').filter({hasText:'Local mode'}).waitFor();
  assert.ok(requests.some(url => url.endsWith('/kev-worker.js')));
  assert.equal(weightLoads(), 1, 'Only inference should read the weights, never a metadata probe');
  if (safari) {
    // Safari can discard its nonpersistent event page between commands.
    await panel.close();
    await host.reload();
    const reopened = await debugWindow();
    const next = assistantUI(reopened, site);
    await next.ui('.site.connected').waitFor();
    const toggle = next.ui('.kev input');
    assert.equal(await toggle.isChecked(), false);
    await toggle.check();
    await next.ui('.model').filter({ hasText: 'Kev' }).waitFor();
    await reopened.close();
    await host.reload();
    const previous = weightLoads();
    await next.type('where can I compare costs');
    await next.status(/Highlighted.*Compare prices/, 95000);
    assert.equal(weightLoads(), previous + 1, 'A restarted event page should reload the weights once');
    const target = await site.getByRole('button', { name: 'Compare prices' }).boundingBox();
    const ring = await site.locator('[data-tiny-guide-highlight]').boundingBox();
    assert.ok(ring && target && Math.abs(ring.x - target.x + 5) < 1 && Math.abs(ring.y - target.y + 5) < 1);
    console.log('WebKit restored the Kev preference and ran cold inference with Debug closed.');
  }
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1'));
  assert.deepEqual(modelWarnings, []);
  console.log(engine, 'Kev matched and abstained in the packaged worker with no external requests.');
} finally {
  await app?.close();
  await browser.close();
}
