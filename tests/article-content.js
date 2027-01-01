import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const page = await browser.newPage();
  let body;
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (/^\/engine\/[a-z-]+\.js$/.test(pathname)) {
      return route.fulfill({ path: pathname.slice(1), contentType: 'text/javascript' });
    }
    return route.fulfill({ contentType: 'text/html', body });
  });

  async function extract(path, html) {
    body = '<!doctype html><meta charset="utf-8">' + html;
    await page.goto('https://news.test' + path);
    return page.evaluate(async () => {
      const { discover } = await import('/engine/discover.js');
      const { articleContent } = await import('/engine/article-content.js');
      for (const node of document.querySelectorAll('input,textarea,select')) {
        Object.defineProperty(node, 'value', { get() { throw new Error('Read a form value'); } });
      }
      window.items = discover(document, { includeLinks: true });
      window.extract = () => articleContent(window.items);
      const docs = window.extract();
      if (docs.some(doc => !items.some(i => i.id === doc.id && i.name === doc.title))) throw new Error('Unbound document');
      return docs;
    });
  }

  const cars = '/cars/2026/12/the-best-cars-ars-technica-drove-in-2026/';
  const space = '/space/2026/12/nasa-schedules-emergency-spacewalks-for-space-station-due-to-thermal-issue/';
  const title = 'The machines we enjoyed driving';
  const description = 'A closer look at electric cars and family sedans.';
  const privateContent = `
    <p class="byline">Ada Lovelace and Albert Smith</p><p>By Charles Babbage</p>
    <p hidden>Do not index this hidden paragraph.</p>
    <aside><p>Do not index recommendations from the sidebar.</p></aside>
    <section aria-hidden="true"><p>Do not index this screen reader exclusion.</p></section>
    <section class="reader-comments"><p>Do not index this reply.</p></section>
    <section data-private><p>Do not index this personal section.</p></section>
    <p data-nosnippet>Do not index this text.</p>
    <div contenteditable><p>Do not index this editable text.</p></div>
    <form><input value="Do not index"><p>Do not index this form.</p></form>
    <p>Call +1 555 123 4567 for an appointment.</p>
    <p>Ask personal@example.test for more details.</p>
    <p>Go to https://secret.example.test/visit for the details.</p>
    <p>See www.example.test for the details.</p>
    <p>Full address and street number are on the second line.</p>
    <p>Here is a credential sk-or-v1-mock-only-never-read</p>
    <p>Your password is really not safe here.</p>`;
  const listing = `<main><h1>Today's headlines</h1>
    <article><h2><a id="feature" href="${cars}">${title}</a></h2>
      ${privateContent}<p>A closer <em>look</em> at <span style="display:none">HIDDEN</span> electric cars and family sedans.</p>
      <p>Another paragraph is not a summary.</p></article>
    <article><a href="${space}"><h2>Maintenance of the orbital laboratory</h2>
      <p>Thermal equipment needs two spacewalks.</p></a></article>
    <article><h3><a href="/news/updates">A quick update from researchers</a></h3></article>
    <article><h3 itemprop="headline">A visible unlinked story</h3></article>
    <article><h2><a href="${cars}">${title}</a></h2></article>
    <article class="comments"><h2><a href="/reply">Do not index this reply</a></h2></article>
    <article><h2><a href="/private/data">Do not index private topics</a></h2></article>
    <article><h2><a href="/post/123456">Do not index a raw identifier</a></h2></article>
    <article><h2><a href="/reader?view=mine">Do not index a query</a></h2></article>
    <article><h2><a href="https://other.test/library">External article title</a></h2></article>
    <nav><a href="${cars}">Navigation link to a story</a></nav>
    <p>Unrelated prose about holiday destinations.</p></main>`;
  const cards = await extract('/', listing);
  assert.deepEqual(cards.map(d => d.path), [cars, space, '/news/updates', null]);
  assert.deepEqual(cards[0].texts, [title + '\n' + description]);
  assert.deepEqual(cards[1].texts, ['Maintenance of the orbital laboratory\nThermal equipment needs two spacewalks.']);
  assert.deepEqual(cards[2].texts, ['A quick update from researchers']);
  assert.ok(cards.every(d => !d.body));
  assert.doesNotMatch(JSON.stringify(cards), /http|secret|Do not index|Ada|Charles|HIDDEN|holiday|Another/);
  const stale = await page.evaluate(() => {
    document.querySelector('#feature').href = '/changed';
    document.querySelectorAll('article')[1].hidden = true;
    document.querySelectorAll('article')[2].remove();
    document.querySelector('[itemprop=headline]').textContent = 'New story';
    return window.extract();
  });
  assert.deepEqual(stale, []);

  const [present, absent] = await extract('/science', `
    <article><div class="overflow-hidden order-2 sm:order-1">
      <h2><a href="${space}">Space station maintenance</a></h2>
      <p>Engineers are moving quickly to address issues with the cooling system.</p>
      <div><span>Private Author</span><time>Yesterday</time><a href="#comments">17 comments</a></div>
    </div></article>
    <article><h2><a href="${cars}">${title}</a></h2>
      <p>Personal address information should not be indexed.</p>
      <p>Anonymous Contributor</p>
      <p>Anonymous Contributor <time>Two hours ago</time></p>
    </article>`);
  assert.deepEqual(present.texts, ['Space station maintenance\nEngineers are moving quickly to address issues with the cooling system.']);
  assert.deepEqual(absent.texts, [title]);

  const paragraph = 'Scientists examined a new system that protects orbital equipment from extreme temperatures.';
  const bodyPage = `<main><article><header><h1>Maintaining the orbital laboratory</h1></header>
    ${privateContent}<p>${paragraph}</p><p>Two astronauts conducted a spacewalk to replace a faulty pump.</p>
    <p style="opacity:0">Hidden text about the spacecraft.</p>
    <p>Research <span data-private>Ada Lovelace</span> continues aboard the station.</p>
    <article><p>Nested stories do not belong to this passage.</p></article>
    </article></main>`;
  const docs = await extract(space, bodyPage);
  assert.equal(docs.length, 1);
  assert.equal(docs[0].path, space);
  assert.equal(docs[0].body, true);
  assert.equal(docs[0].texts[0], 'Maintaining the orbital laboratory\n' + paragraph +
    ' Two astronauts conducted a spacewalk to replace a faulty pump. Research continues aboard the station.');

  const general = `<main><h1>Protecting equipment in orbit</h1><p>${paragraph}</p>
    <p>Astronauts described what they saw on the spacewalk.</p></main>`;
  const story = await extract('/science/story', general);
  assert.equal(story[0].body, true);
  assert.equal(story[0].path, '/science/story');
  const [semantic] = await extract('/science/story', '<article><h2>Orbital equipment</h2><p>' + paragraph + '</p></article>');
  assert.equal(semantic.body, true);
  assert.equal(semantic.title, 'Orbital equipment');
  for (const path of ['/dashboard', '/settings', '/messages', '/profile', '/comments', '/login', '/users/1234',
    '/article?token=sample', '/story#author', '/billing', '/account']) {
    assert.deepEqual(await extract(path, general + listing), [], path);
  }
  assert.deepEqual(await extract('/', '<main class="dashboard"><h1>Weekly results</h1><p>' + paragraph.repeat(3) + '</p></main>'), []);
  assert.deepEqual(await extract('/', '<main><h1>Usage</h1><p>Last week in numbers.</p><button>Print</button></main>'), []);

  const long = await extract('/science', '<main><h1>Deep space report</h1><p>' + (paragraph + ' ').repeat(30) + '</p></main>');
  assert.ok(long[0].texts.length >= 3 && long[0].texts.length <= 8);
  assert.ok(long[0].texts.every(s => s.length <= 860 && s.startsWith('Deep space report\n')));
  const many = await extract('/', Array.from({ length: 330 }, (_, i) =>
    '<article><h2 itemprop="headline">Interesting story ' + i + '</h2><p>' + (paragraph + ' ').repeat(10) + '</p></article>').join(''));
  assert.equal(many.length, 320);
  assert.ok(many.every(d => d.texts.length === 1 && d.texts[0].length <= 480));
  console.log('Article cards, full stories, stale snapshots, privacy guards and size limits passed.');
} finally {
  await browser.close();
}
