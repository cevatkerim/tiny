// Optional after npm run build:extension. CHROME_BIN must point to a full
// Chromium with Extensions.triggerAction support, not chrome-headless-shell.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import demo from '../examples/reading-room.mjs';
import { enable, launchNative, typeCommand, until } from './native-toolbar.js';

const context = await launchNative();
try {
  const page = context.pages()[0];
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).hostname;
  const url = 'https://app.test/';
  const details = url + 'details';
  await context.route(/^https?:/, route => [url, details].includes(route.request().url()) ? route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html>
      <style>body { margin: 0; height: 300vh; background: linear-gradient(white 100vh, #1869b6 100vh) }</style>
      <main><button type="button"><app-label>View details</app-label></button></main>
      <script>
        window.clicks = window.menus = 0;
        const button = document.querySelector('button');
        button.onclick = () => clicks++;
        button.oncontextmenu = event => { event.preventDefault(); if (event.button === 2) menus++; };
      </script>`,
  }) : route.abort());
  await page.goto(url);
  await enable(page, id);

  const type = command => typeCommand(page, worker, command);

  // Traverse two SPA entries without replacing the document. Reload must
  // create a fresh document at the same URL with the temporary grant intact.
  await page.evaluate(href => {
    window.originalDocument = true;
    history.pushState({}, '', href);
  }, details);
  await type('Back');
  await page.waitForURL(url);
  assert.ok(await page.evaluate(() => window.originalDocument));
  await type('Forward');
  await page.waitForURL(details);
  assert.ok(await page.evaluate(() => window.originalDocument));
  await Promise.all([page.waitForEvent('load'), type('Reload')]);
  assert.equal(page.url(), details);
  assert.equal(await page.evaluate(() => window.originalDocument), undefined);
  assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'reload');

  // Read the browser's own zoom factor, independent of page styles or feedback.
  const tabId = await worker.evaluate(async () =>
    (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
  const zoom = () => worker.evaluate(id => chrome.tabs.getZoom(id), tabId);
  const initial = await zoom();
  for (const [command, expected] of [
    ['Zoom to 150%', factor => Math.round(factor * 100) === 150],
    ['Zoom in', factor => factor > initial],
    ['Zoom out', factor => factor < initial],
  ]) {
    await type(command);
    await until(async () => expected(await zoom()), command + ' did not set the requested tab zoom');
    const settings = await worker.evaluate(id => chrome.tabs.getZoomSettings(id), tabId);
    assert.equal(settings.scope, 'per-tab', 'Zoom must not change the default for the whole site');
    await type('Reset zoom');
    await until(async () => await zoom() === initial, 'Reset zoom did not restore the browser default');
  }
  console.log('Native Chrome Back, Forward, Reload and zoom controls passed.');

  const ring = page.locator('[data-tiny-guide-highlight]');
  await type('View details');
  await ring.waitFor();
  assert.equal(await page.evaluate(() => clicks), 0);
  await type('click');
  await page.waitForFunction(() => clicks === 1);
  await ring.waitFor({ state: 'detached' });
  await type('View details');
  await ring.waitFor();
  assert.equal(await page.evaluate(() => menus), 0);
  await type('right click');
  await page.waitForFunction(() => menus === 1);
  await type('scroll down');
  await page.waitForFunction(() => scrollY > innerHeight / 2);
  assert.deepEqual(await page.evaluate(() => [clicks, menus]), [1, 1]);

  const [preview] = await Promise.all([context.waitForEvent('page'), type('take a screenshot')]);
  await preview.waitForURL('chrome-extension://' + id + '/screenshot.html');
  const canvas = preview.locator('canvas');
  await canvas.waitFor();
  // The colored section starts below the fold. A blank canvas or capture
  // of the unscrolled page must fail even if the preview itself opened.
  assert.deepEqual(await canvas.evaluate(el =>
    [...el.getContext('2d').getImageData(el.width / 2, el.height / 2, 1, 1).data]), [24, 105, 182, 255]);
  // The dock normally occupies the bottom center of the viewport.
  assert.deepEqual(await canvas.evaluate(el =>
    [...el.getContext('2d').getImageData(el.width / 2, el.height - 44, 1, 1).data]), [24, 105, 182, 255]);
  const save = preview.getByRole('link', { name: 'Save PNG' });
  await save.waitFor();
  assert.match(await save.getAttribute('download'), /\.png$/i);
  assert.match(await save.getAttribute('href'), /^blob:/);
  const [download] = await Promise.all([preview.waitForEvent('download'), save.click()]);
  assert.equal(download.suggestedFilename(), 'Tiny-screenshot.png');
  const png = await readFile(await download.path());
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  await download.delete();
  await preview.reload();
  await preview.locator('#status').filter({ hasText: 'unavailable' }).waitFor();
  assert.ok(await canvas.isHidden());
  console.log('Native Chrome popup, explicit click, context menu, scroll and local screenshot preview passed.');

  // A news section and an article can have the same topic. The bare label
  // should pick the visible menu link and still wait for an explicit click.
  await preview.close();
  await page.bringToFront();
  const politics = url + 'politics';
  await page.route(politics, route => route.fulfill({ contentType: 'text/html', body: '<h1>Politics</h1>' }));
  await page.evaluate(() => {
    scrollTo(0, 0);
    document.body.innerHTML = `
      <header><nav><a href="/politics" data-zjs="click" data-zjs-action=""
        data-zjs-nav_link_text="Politics" data-zjs-component_type="link">Politics</a></nav></header>
      <main><h2>Politics</h2><article><h3>
        <a href="/politics/what-the-new-council-proposed">The council presents its plans</a>
      </h3></article></main>`;
  });
  await type('Politics.');
  await ring.waitFor();
  const section = await page.locator('header a').boundingBox();
  const outline = await ring.boundingBox();
  assert.ok(Math.abs(outline.x - section.x + 5) < 1 && Math.abs(outline.y - section.y + 5) < 1);
  assert.equal(page.url(), details);
  await type('Click it');
  await page.waitForURL(politics);
  console.log('The visible section link won over the story and opened on a separate command.');

  if (await worker.evaluate(() => chrome.runtime.getManifest().name.endsWith(' · Kev'))) {
    // Load the same local sample and paraphrase as the Safari acceptance test.
    // The model must leave Search closed until a separate click command.
    const body = await demo.fetch(new Request(url)).text();
    await page.route(url, route => route.fulfill({ contentType: 'text/html;charset=UTF-8', body }));
    await page.goto(url);
    await type('I want to look up keywords');
    await ring.waitFor({ timeout: 95000 });
    const target = await page.getByRole('button', { name: 'Search' }).boundingBox();
    const highlight = await ring.boundingBox();
    assert.ok(Math.abs(highlight.x - target.x + 5) < 1 && Math.abs(highlight.y - target.y + 5) < 1);
    const topics = page.locator('#topics');
    assert.ok(await topics.isHidden());
    await type('Click it');
    await topics.waitFor();
    console.log('Native Chrome Kev highlighted Search and waited for an explicit click.');
  }
} finally { await context.close(); }
