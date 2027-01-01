import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { build } from 'vite';

// Compile only the diagnostics component in memory. No extension bundle,
// permissions, model or real page is required for this fixture.
const bundle = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  build: { write: false, target: 'chrome116',
    lib: { entry: 'extension/audit.js', formats: ['iife'], name: 'Audit' } },
});
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 385, height: 645 } });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.setDefaultTimeout(5000);
  const font = readFileSync('node_modules/@fontsource-variable/albert-sans/files/albert-sans-latin-wght-normal.woff2', 'base64');
  await page.setContent('<style>body{margin:0}@font-face{font-family:Albert;src:url(data:font/woff2;base64,' + font +
    ');font-weight:100 900}</style><div id="tiny"></div>');
  await page.addScriptTag({ content: (Array.isArray(bundle) ? bundle[0] : bundle).output[0].code });
  const css = ['widget/debug.css','extension/panel.css'].map(p => readFileSync(p, 'utf8')).join('\n');
  await page.evaluate(css => {
    const root = document.querySelector('#tiny').attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = css + ':host{font-family:Albert}:host .debug-panel{display:flex;flex-direction:column;min-height:0}';
    const panel = document.createElement('div');
    panel.className = 'debug-panel';
    const container = document.createElement('section');
    panel.append(container);
    root.append(style, panel);
    window.audit = Audit.createAudit(container);
    window.audit.update([],false,false);
  }, css);
  const ui = sel => page.locator('#tiny').locator(sel);
  await ui('.audit-empty').filter({ hasText: 'Prefetch is off' }).waitFor();
  const model = { title: 'Reserve a spot', path: '/events/workshop', status: 'skipped', stage: 'model', action: true,
    reason: 'The closest action example reached the safety threshold.', score: 0.821, example: 'Reserve my spot' };
  const read = { title: 'Version history', path: '/help/history', status: 'read', stage: 'fetch',
    reason: 'Public text was read and indexed on this device.', score: 0.223, example: 'Discard changes' };
  const rows = [
    model, read,
    { title: 'Form submission', path: '', status: 'skipped', stage: 'rules', action: true,
      reason: 'Forms can change data. The form was not submitted.' },
    { title: 'Offline editing and comparing changes', path: '/help/offline', status: 'checking', stage: 'model',
      reason: 'Comparing the label with action examples on this device.' },
    { title: 'Team permissions', path: '/help/permissions', status: 'queued', stage: 'queue', reason: 'Waiting for the local action check.' },
    { title: 'Folders and collections', path: '/help/saved', status: 'cached', stage: 'queue', reason: 'Already indexed for this site.' },
    { title: 'Digital formats', path: '/help/digital', status: 'deferred', stage: 'queue', reason: 'Outside the current batch.' },
    { ...read, title: 'Page layout', path: '/help/layout', score: 0.49999 },
    { title: 'Form submission', path: '', status: 'skipped', stage: 'rules', reason: 'Unconfirmed test' },
    { ...read, title: '<img src=x onerror=alert(1)>', path: '/safe', example: '<svg onload=alert(1)>' },
  ];
  const update = rows => page.evaluate(rows => window.audit.update(rows,true,true), rows);
  await update(rows);
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await ui('.audit-entry').count(), rows.length);
  assert.equal(await ui('.audit img').count(), 0);
  assert.equal(await ui('.audit-entry').nth(7).locator('.audit-score').textContent(), '<0.500');
  const first = ui('.audit-entry').first();
  await first.locator('summary').click();
  assert.match(await first.innerText(), /Reserve my spot/);
  assert.match(await first.innerText(), /0.821 ≥ 0.50/);
  for (const width of [385,300,480]) {
    await page.setViewportSize({ width, height: width === 300 ? 520 : 645 });
    const overflow = await ui('.audit').evaluate(root => root.scrollWidth > root.clientWidth ||
      root.querySelector('.audit-list').scrollWidth > root.querySelector('.audit-list').clientWidth);
    assert.equal(overflow, false);
    if (process.env.AUDIT_SCREENSHOT) await page.screenshot({path: process.env.AUDIT_SCREENSHOT + '-' + width + '.png'});
  }
  await ui('[data-filter=actions]').click();
  assert.equal(await ui('.audit-entry:visible').count(), 2);
  await ui('.audit-filter select').selectOption('model');
  assert.equal(await ui('.audit-entry:visible').count(), 1);
  await ui('.audit-search input').fill('reserve');
  await update([{ ...model, score: .755 }, ...rows.slice(1)]);
  assert.equal(await first.evaluate(e => e.open), true);
  assert.match(await first.innerText(), /0.755 ≥ 0.50/);
  assert.equal(await ui('.audit-search input').inputValue(), 'reserve');
  await ui('.audit-search input').fill('not found');
  assert.equal(await ui('.audit-empty').isVisible(), true);
  await ui('.audit-reset').click();
  assert.equal(await ui('.audit-entry:visible').count(), rows.length);
  await ui('.audit-filter select').selectOption('rules');
  assert.equal(await ui('.audit-entry:visible').count(), 2);
  await ui('.audit-reset').click();
  await ui('.audit-list').evaluate(el => { el.scrollTop = 90; });
  await update(rows);
  assert.equal(await ui('.audit-list').evaluate(el => el.scrollTop), 90);
  await page.evaluate(() => window.audit.update([],true,false));
  assert.equal(await ui('.audit-entry').count(), 0);
  assert.doesNotMatch(await ui('.audit').textContent(), /Reserve my spot/);
  assert.deepEqual(errors, []);
  console.log('Prefetch audit passed at 300, 385 and 480 px. Filters, evidence, updates and opt-out verified.');
} finally {
  await browser.close();
}
