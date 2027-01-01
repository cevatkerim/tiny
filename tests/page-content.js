import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const network = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const home = 'https://reader.test/';
  let markup;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.href === home) return route.fulfill({ contentType: 'text/html', body: markup });
    if (url.origin === new URL(home).origin && /^\/engine\/[a-z-]+\.js$/.test(url.pathname)) {
      return route.fulfill({ path: url.pathname.slice(1), contentType: 'text/javascript' });
    }
    network.push(url.href);
    return route.abort();
  });

  async function load(body) {
    markup = '<!doctype html><meta charset="utf-8">' + body;
    await page.goto(home);
    await page.evaluate(async () => {
      const { pagePassages } = await import('/engine/page-content.js');
      window.read = pagePassages;
      for (const element of document.querySelectorAll('input,textarea,select')) {
        Object.defineProperty(element, 'value', { get() { throw Error('Read a form value'); } });
      }
    });
  }

  const title = 'Choosing the right hiking equipment';
  const detached = (html, name = title) => page.evaluate(([html, name]) => window.read(html, name), [html, name]);
  const live = () => page.evaluate(name => window.read(document, name), title);
  const matter = `
    <style>.concealed { display:none } #masked { visibility:hidden }</style>
    <header><div>SKIP header navigation text</div></header>
    <main>
      <h1>${title}</h1>
      <nav><a href="/">SKIP all products</a></nav>
      <h2>Winter layers</h2>
      <p>Pack a <strong>lightweight</strong> jacket over moisture wicking layers.</p>
      <section><h2>Trail equipment</h2><ul><li>Foldable walking poles</li><li>Insulated water bottle</li></ul></section>
      <div itemprop="description">A waterproof shell keeps the inner fabric dry.</div>
      <dl><dt>Volume</dt><dd>Two liters</dd></dl>
      <div role="paragraph">Look for a wide opening so the reservoir can be cleaned.</div>
      <form><textarea>SKIP text area</textarea><input value="SKIP input"><p>SKIP form instructions</p></form>
      <button>SKIP add to cart</button><select><option>SKIP choices</option></select>
      <section data-nosnippet><p>SKIP restricted material</p></section>
      <p hidden>SKIP hidden</p><p inert>SKIP inert</p><p id="masked">SKIP CSS</p>
      <section style="display:none!important"><p>SKIP inline display</p></section>
      <span class="concealed">SKIP hidden styling</span>
      <p>Weather <span aria-hidden="true">SKIP aria</span> protection.</p>
      <p style="opacity:0">SKIP opacity</p>
      <p contenteditable>SKIP editable text</p>
      <div data-private>SKIP private notes</div><div class="profile">SKIP profile</div>
      <aside><p>SKIP sidebar</p></aside><p class="byline">SKIP named writer</p>
      <p>SKIP person@example.test</p><p>SKIP +1 (555) 456-1234.</p>
      <p>SKIP API key 123456</p><p>SKIP https://reader.test/hidden</p>
      <p>SKIP token for a protected endpoint</p>
      <div class="action-bar"><a href="/app">SKIP download app</a></div>
      <div class="related-content"><a href="/see">SKIP other pages</a></div>
      <h2 id="comments">Discussion</h2><p>SKIP unmarked comment</p>
      <div class="reader-comments"><p>SKIP user content</p></div>
      <div data-user-generated>SKIP ratings</div><div role="navigation">SKIP more links</div>
      <footer><p>SKIP terms</p></footer>
      <h2>Customer reviews</h2><p>SKIP this entire section</p><h3>Not useful</h3><p>SKIP nested review</p>
      <h2>Care instructions</h2><p>Wash by hand and leave in the shade.</p>
    </main>
    <p>SKIP arbitrary outside copy</p>`;
  await load(matter);
  for (const chunks of [await detached(markup), await live()]) {
    const text = chunks.join('\n');
    assert.ok(chunks.length > 0);
    assert.ok(chunks.every(p => p.startsWith(title + '\n') && p.length <= 860));
    assert.doesNotMatch(text, /SKIP|Not useful|Customer reviews|https:|<[^>]+>/);
    for (const phrase of ['Winter layers', 'lightweight jacket', 'Foldable walking poles', 'Insulated water bottle',
      'waterproof shell', 'Two liters', 'wide opening', 'Weather protection', 'Wash by hand']) {
      assert.ok(text.includes(phrase), phrase);
    }
  }

  await page.evaluate(() => {
    const el = document.createElement('p');
    el.textContent = 'SKIP computed live style';
    el.className = 'runtime';
    document.querySelector('main').append(el);
    document.querySelector('style').sheet.insertRule('main .runtime { display: none; }');
  });
  assert.doesNotMatch((await live()).join(' '), /SKIP/);

  const copy = '<article><h2>Solar cells</h2><p>Panels generate electricity from sunlight in the daytime.</p></article>';
  assert.match((await detached(copy)).join(' '), /sunlight/);
  const category = '<section><h2>Animals</h2><ul><li><a href="/finch">House finches</a></li><li><a href="/duck">Mallard ducks</a></li><li>Otters</li></ul></section>';
  assert.match((await detached(category)).join(' '), /Mallard ducks/);
  const guide = '<div role="main"><div>Press and hold both buttons until the indicator starts blinking.</div></div>';
  assert.match((await detached(guide)).join(' '), /indicator starts blinking/);
  const support = '<main><h1>Review rounds</h1><p>Collaborators can compare edits on a published draft.</p></main>';
  assert.match((await detached(support, 'Review rounds')).join(' '), /compare edits/);

  for (const directive of ['noindex, follow', 'INDEX, NOSNIPPET', 'noarchive', 'none', 'max-snippet:0']) {
    await load('<meta name="robots" content="' + directive + '">' + copy);
    assert.deepEqual(await live(), []);
    assert.deepEqual(await detached(markup), []);
  }
  for (const source of [null, '', '<script>SKIP</script>', '<main><h1>Short title</h1></main>',
    '<div class="dashboard">' + copy + '</div>', '<body data-private>' + copy + '</body>',
    '<meta http-equiv="refresh" content="0;url=https://trap.test/">' + copy,
    '<meta http-equiv="X-Robots-Tag" content="noarchive">' + copy, 'a'.repeat(8 * 1024 * 1024 + 1)]) {
    assert.deepEqual(await detached(source), [], String(source).slice(0, 100));
  }
  assert.deepEqual(await detached(copy, 'someone@example.test'), []);
  const big = '<meta name="googlebot" content="noindex"><meta name="bingbot" content="noarchive">' +
    '<style>.123, ##, #, 4x, .a..b {display:none}</style><script>' + 'a'.repeat(5_000_000) + '</script>' + copy;
  assert.match((await detached(big)).join(' '), /sunlight/);

  const long = Array.from({ length: 180 }, (_, i) =>
    '<p>Part ' + i + ' covers equipment setup for a different climate and recommends appropriate materials and supplies.</p>').join('');
  const chunks = await detached('<main>' + long + '</main>');
  assert.equal(chunks.length, 8);
  assert.ok(chunks.every(p => p.length <= 860 && p.startsWith(title + '\n') && p.trim() !== title));
  assert.match(chunks[0], /Part 0 covers/);
  assert.match(chunks.at(-1), /Part 179 covers/);

  await load('<main><h1>Unchanged live page</h1></main>');
  await page.evaluate(() => {
    window.effects = 0;
    customElements.define('test-effect', class extends HTMLElement { constructor() { super(); ++window.effects; } });
    new MutationObserver(() => ++window.effects).observe(document, { subtree: true, childList: true, attributes: true });
  });
  const hostile = `<html><head><base href="https://trap.test/">
    <link rel="stylesheet" href="/styles.css"><link rel="preload" href="/font" as="font">
    <style>@import url("https://trap.test/import"); p {background:url(https://trap.test/image)}</style>
    <script>window.effects++</script><script src="https://trap.test/script.js"></script></head><body>
    <test-effect></test-effect><img src="https://trap.test/img" onerror="window.effects++">
    <iframe src="https://trap.test/frame"></iframe><object data="https://trap.test/embed"></object>
    <video src="https://trap.test/vid" autoplay></video><svg onload="window.effects++"></svg>
    <template><p>SKIP embedded template</p></template>${copy}</body></html>`;
  assert.match((await detached(hostile)).join(' '), /sunlight/);
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.effects), 0);
  assert.equal(page.url(), home);
  assert.deepEqual(network, []);
  assert.deepEqual(errors, []);
  console.log('Page passages passed for live and detached content, visibility, privacy, robots, limits and inert parsing.');
} finally {
  await browser.close();
}
