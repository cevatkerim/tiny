import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const home = 'https://extension.test/';
  const origin = 'https://reader.test';
  const day = 86_400_000, start = Date.UTC(2026, 8, 1);
  const off = { enabled: false, stories: [], updated: undefined };
  const story = {
    title: 'The northern sky', path: '/guides/stargazing', body: true, linked: true,
    hash: 'a'.repeat(64), codes: ['C'.repeat(512)], kind: 'page',
  };
  const dirty = [
    { ...story, texts: ['Raw private passage'], epoch: 'session', linkId: 'consent-token' },
    { ...story, path: '/account' }, { ...story, path: '/billing' },
    { ...story, path: '/science', title: 'person@example.test' },
    { ...story, path: '/stars', codes: ['bad'] }, { ...story, path: '/sky', hash: 'bad' },
  ];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if ([home, origin + '/'].includes(url.href)) return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (url.origin + '/' === home && /^\/(?:engine\/[a-z-]+|extension\/page-cache)\.js$/.test(url.pathname))
      return route.fulfill({ path: url.pathname.slice(1), contentType: 'text/javascript' });
    return route.abort();
  });
  const page = await context.newPage();
  const open = async tab => {
    await tab.goto(home);
    await tab.evaluate(async start => {
      window.cache = await import('/extension/page-cache.js');
      window.now = start;
      Date.now = () => window.now;
    }, start);
  };
  const load = (site = origin) => page.evaluate(site => cache.loadCache(site), site);
  const set = (site, enabled, stories) => page.evaluate(args => cache.setCache(...args), [site, enabled, stories]);
  const save = stories => page.evaluate(([site, rows]) => cache.saveCache(site, rows), [origin, stories]);
  const time = ms => page.evaluate(ms => { window.now = ms; }, ms);
  // Inspect the actual records, including fields that a read might strip.
  const inspect = replacement => page.evaluate(async ([origin, replacement]) => {
    const request = entry => new Promise((resolve, reject) => {
      entry.onsuccess = () => resolve(entry.result);
      entry.onerror = () => reject(entry.error);
    });
    const db = await request(indexedDB.open('tiny-page-cache'));
    const tx = db.transaction(['sites', 'stories'], 'readwrite');
    const pages = tx.objectStore('stories');
    if (replacement) await request(pages.put(replacement, origin));
    const sites = await request(tx.objectStore('sites').getAll());
    const records = await request(pages.getAll());
    db.close();
    return { sites, records };
  }, [origin, replacement]);

  await open(page);
  assert.deepEqual(await load(), off);
  assert.deepEqual(await save(dirty), off);
  for (const bad of ['null', 'file:///path', 'https://app.test/', 'https://me:password@app.test', 'https://reader.test?x=1'])
    await assert.rejects(() => set(bad, true, dirty), /origin/);
  await assert.rejects(() => set(origin, 'true', dirty), /preference/);
  assert.deepEqual(await inspect(), { sites: [], records: [] });
  await set(origin, true, dirty);
  assert.deepEqual(await inspect(), { sites: [{ origin, updated: start }], records: [[story]] });
  await open(page);
  const on = { enabled: true, updated: start, stories: [story] };
  assert.deepEqual(await load(), on);
  assert.deepEqual(await load('https://reader.test:444'), off);
  assert.deepEqual(await load('http://reader.test'), off);
  await inspect(dirty);
  assert.deepEqual(await load(), on);
  assert.deepEqual(await save(dirty), on);
  assert.deepEqual((await inspect()).records, [[story]]);
  const second = await context.newPage();
  await second.goto(origin);
  assert.deepEqual(await second.evaluate(() => indexedDB.databases()), []);
  await open(second);
  await Promise.all([save([story]), second.evaluate(site => cache.setCache(site, false), origin)]);
  assert.deepEqual(await save([story]), off);
  assert.deepEqual(await inspect(), { sites: [], records: [] });

  await set(origin, true, [story]);
  await time(start + 7 * day - 1);
  assert.deepEqual(await load(), on);
  await time(start + 7 * day);
  assert.deepEqual(await save([story]), off);
  assert.deepEqual(await inspect(), { sites: [], records: [] });
  const sites = Array.from({ length: 7 }, (_, i) => 'https://news' + i + '.test');
  for (const [i, site] of sites.entries()) {
    await time(start + 8 * day + i);
    await set(site, true, [story]);
  }
  assert.deepEqual(await load(sites[0]), off);
  assert.deepEqual((await inspect()).sites.map(s => s.origin), sites.slice(1));
  assert.equal((await inspect()).records.length, 6);
  await time(start + 16 * day);
  await load();
  assert.deepEqual(await inspect(), { sites: [], records: [] });
  await page.evaluate(() => Object.defineProperty(window, 'indexedDB', { get() { throw Error('Storage unavailable'); } }));
  await assert.rejects(load, /Storage unavailable/);
  console.log('Page cache passed opt-in, validation, reload, isolation, revocation, expiry, site limit and storage errors.');
} finally {
  await browser.close();
}
