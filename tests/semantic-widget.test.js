import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright-core';

const executablePath = process.env.CHROME_BIN || '/usr/bin/chromium';

test('widget semantic matching only encodes live public content and reuses unchanged passages',
  { skip: !existsSync(executablePath) }, async t => {
    const browser = await chromium.launch({ executablePath });
    t.after(() => browser.close());
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const requests = [];
    await page.route('**/*', route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: `
        <meta name="googlebot" content="noindex">
        <nav><a href="/help">SKIP navigation</a></nav>
        <main>
          <article><h2><a href="/ocean">Night on the coast</a></h2>
            <p>A microphone records the calls of whales.<span hidden>SKIP hidden</span></p>
          </article>
          <h2>Resources</h2><a href="/guides">Field notes</a>
          ${Array.from({ length: 10 }, (_, i) => '<h3>Chapter ' + i + '</h3>').join('')}
          <form><h3>SKIP form</h3><input value="SKIP input"></form>
          <button>SKIP control</button><h2 data-private>SKIP private</h2>
          <h3 data-nosnippet>SKIP excluded</h3><h3>SKIP person@example.com</h3>
          <a href="/settings">SKIP restricted path</a>
          <a href="/weather?code=secret">SKIP query</a>
        </main>` });
      if (/^\/(engine\/[a-z-]+|widget\/semantic)\.js$/.test(pathname))
        return route.fulfill({ path: pathname.slice(1), contentType: 'text/javascript' });
      requests.push(pathname);
      return route.abort();
    });
    await page.goto('https://reader.test/?debug=1');
    const result = await page.evaluate(async () => {
      const { semanticMatcher } = await import('/widget/semantic.js');
      const { discover } = await import('/engine/discover.js');
      const { rank } = await import('/engine/ranking.js');
      const batches = [], logs = [], controller = new AbortController();
      const search = semanticMatcher(async (texts, signal) => {
        if (signal !== controller.signal) throw new Error('Missing cancellation signal');
        batches.push(texts);
        if (texts.includes('interrupt')) controller.abort();
        return texts.map(text => {
          const vector = Array(384).fill(0);
          vector[/whales|marine mammals/.test(text) ? 0 : 1] = 1;
          return vector;
        });
      });
      function ask(text = 'marine mammals') {
        const entries = discover();
        return search({ text, entries, ranked: rank(text, entries), signal: controller.signal,
          command: { recordSearch: row => logs.push(row) } });
      }
      const control = await ask('Click control');
      history.replaceState(null, '', '?debug=1&token=private');
      const restricted = await ask();
      history.replaceState(null, '', '?debug=1');
      const first = await ask();
      const original = first.item.element;
      original.replaceWith(original.cloneNode(true));
      const refreshed = await ask();
      document.querySelector('article p').textContent = 'A study of ocean tides and currents.';
      const noHit = await ask();
      let interrupted;
      try { await ask('interrupt'); } catch (error) { interrupted = error.name; }
      return { control, restricted, first: first.item.name, count: first.count, batches, logs, interrupted,
        replaced: refreshed.item.element !== original, noHit: noHit.item };
    });
    assert.equal(result.control, null);
    assert.equal(result.restricted, null);
    assert.equal(result.first, 'Night on the coast');
    assert.equal(result.count, 13);
    assert.equal(result.replaced, true);
    assert.equal(result.noHit, null);
    assert.equal(result.interrupted, 'AbortError');
    assert.deepEqual(result.batches.map(batch => batch.length), [8, 5, 1, 1, 1, 1, 1]);
    assert.match(result.batches[4][0], /ocean tides/);
    assert.doesNotMatch(JSON.stringify(result.batches), /SKIP|https?:|@/);
    assert.doesNotMatch(JSON.stringify(result.logs), /whales|marine|tides/);
    assert.deepEqual(requests, []);
  });
