// A separate site with no predefined routes, action adapter, selectors, data
// attributes, app scripts or provider account. Only the module import is shared.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
const url = process.env.WIDGET_URL;
const moduleUrl = url ? new URL('tiny-guide.js', url).href : 'https://widget.test/tiny-guide.js';
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 750 } });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (!url) await page.route(moduleUrl, route => route.fulfill({
    path: 'dist/widget/tiny-guide.js', contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' },
  }));
  await page.route('https://catalog.test/**', route => {
    const shelf = route.request().url().endsWith('/shelves');
    return route.fulfill({ contentType: 'text/html', body: `
      <!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <nav><a href="/">Catalogue</a><a href="/shelves">Shelves</a><a href="/logout">Sign out</a></nav>
      <main>
        ${shelf ? '<h1>Shelves</h1><h2>Fiction</h2><button onclick="window.changed=true">Reorder books</button>'
          : '<h1>Catalogue</h1><button>Search titles</button>'}
      </main>
      <script type="module">import { mountGuide } from '${moduleUrl}'; mountGuide({name:'Librarian'});</script>` });
  });
  const ui = sel => page.locator('#tiny-guide').locator(sel);
  async function ask(text) {
    await ui('.keyboard').click();
    await ui('.type input').fill(text);
    await ui('.type input').press('Enter');
  }
  async function check(selector) {
    await ui('.spot').waitFor();
    await page.waitForFunction(selector => {
      const expected = document.querySelector(selector)?.getBoundingClientRect();
      const ring = document.querySelector('#tiny-guide').shadowRoot.querySelector('.spot').getBoundingClientRect();
      return expected && Math.abs(ring.width - expected.width - 12) < 1 && Math.abs(ring.y - expected.y + 6) < 1;
    }, selector);
  }
  await page.goto('https://catalog.test/');
  await ask('Where is search titles?');
  await check('button');
  await ask('Go to shelves');
  await page.waitForURL('https://catalog.test/shelves');
  await check('h1');
  await ask('Reorder books');
  await check('button');
  await page.reload();
  await check('button');
  assert.equal(await page.evaluate(() => window.changed), undefined);
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.textContent = 'Browse authors';
    document.querySelector('main').append(button);
  });
  await ask('Find browse authors');
  await check('button:last-child');
  await page.evaluate(() => {
    document.querySelector('main').insertAdjacentHTML('beforeend',
      '<article><h2><a href="/news/2026/12/work-outside-the-station-in-orbit/">A day of spacewalks</a></h2></article>');
  });
  await ask('Show the story about space walks');
  await check('article a');
  assert.equal(new URL(page.url()).pathname, '/shelves');
  assert.deepEqual(errors, []);
  console.log('Independent embed, native navigation, refresh and dynamic controls passed');
} finally { await browser.close(); }
