// Exercises real local decisions through the packaged Kev edition. No provider.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { assistantUI } from './assistant-ui.js';
process.env.EXTENSION_DIR = 'dist/extension-kev';
const { fixture } = await import('./extension-fixture.js');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const { panel, site, close, requests, modelWarnings } = await fixture(browser, { granted: true, omitModelLengths: true });
try {
  const { ui, ask } = assistantUI(panel, site);
  await panel.setViewportSize({ width: 385, height: 900 });
  panel.on('pageerror', e => console.error(e.message));
  panel.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0, 250)); });
  await ui('.site.connected').waitFor();
  await site.locator('nav').evaluate(el => el.remove());
  await site.locator('main').evaluate(el => {
    el.innerHTML = '<button>Compare prices</button><button>Search catalog</button><button>Help</button>';
  });
  assert.equal(await ui('.kev input').isChecked(), true);
  async function decide(query, expected) {
    const details = await ask(query, expected, 95000);
    console.log(await details.innerText());
    assert.match(await details.locator('.command-note').textContent(), /Kev evaluated 3 labels/);
    assert.equal(await details.locator('.command-cost').textContent(), '$0.00');
    assert.equal(await details.locator('.debug-labels li').count(), 3);
  }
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
  assert.ok(requests.every(url => new URL(url).hostname === '127.0.0.1'));
  assert.deepEqual(modelWarnings, []);
  console.log('Kev ran in the packaged worker under the extension CSP, with no external requests.');
} finally {
  await close();
  await browser.close();
}
