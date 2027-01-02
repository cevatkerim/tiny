// Run packaged code and real DOM events with simulated extension permissions.
// The separate native Chromium test exercises the actual capture API.
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright-core';
import { fixture } from './extension-fixture.js';
import { assistantUI } from './assistant-ui.js';

const engine = process.argv[2] || 'chromium';
const target = { chromium, firefox, webkit }[engine];
const portable = target !== chromium;
const dist = { firefox: 'dist/extension-firefox', webkit: 'dist/extension-safari-kev' }[engine];
const browser = await target.launch({ executablePath: portable ? target.executablePath() :
  process.env.CHROME_BIN || '/usr/bin/chromium' });
let app;
try {
  app = await fixture(browser, { dist, debug: !portable });
  const { site, background } = app;
  site.context().setDefaultTimeout(7500);
  await site.evaluate(() => {
    document.body.innerHTML = `
      <nav><a href="/products">Products</a></nav>
      <button id="info">Details</button><button>News</button><button>News</button>
      <button>Delete project</button><button>Buy now</button><button data-method="post">Preferences</button>
      <form id="form"><button>Continue</button></form>
      <button form="form">Finish</button><button>Take a screenshot</button>
      <div id="feed" style="height:120px;overflow:auto"><button>Topics</button><div style="height:1000px"></div></div>
      <div style="height:300vh"></div>`;
    window.clicked = [];
    document.body.addEventListener('click', event => {
      if (event.target.matches('button')) window.clicked.push(event.target.textContent);
    });
    document.querySelectorAll('button')[2].onclick = () => window.second = true;
    document.querySelector('#info').oncontextmenu = event => {
      event.preventDefault();
      window.menu = [event.button, event.clientX, event.clientY];
    };
    document.querySelector('form').onsubmit = () => { window.submitted = true; return false; };
  });
  await app.activate(true);
  if (portable) {
    const popup = await app.openPopup();
    await Promise.all([popup.waitForEvent('close'), popup.locator('#debug').click()]);
  }
  const { ui, bar, ask, type, status } = assistantUI(app.panel, site);
  await ui('.site.connected').waitFor();
  const ring = site.locator('[data-tiny-guide-highlight]');
  const clicks = () => site.evaluate(() => window.clicked);
  const highlight = label => ask(label, /Highlighted/);
  const stale = /highlight expired or changed/i;
  // The Debug and voice windows on portable builds have their own tab ID.
  // Commands must target the authorized site and bypass model inference.
  await background.evaluate(portable => {
    const tabs = (window.browser ?? chrome).tabs;
    window.operations = [];
    let scale = 1;
    for (const name of ['goBack', 'goForward', 'reload']) {
      tabs[name] = async id => { window.operations.push([name, id]); };
    }
    tabs.getZoom = async () => scale;
    tabs.getZoomSettings = async () => ({ mode: 'automatic', scope: 'per-tab' });
    tabs.setZoom = async (id, value) => {
      window.operations.push(['zoom', id, value]);
      scale = value || 1;
    };
    if (portable) tabs.getZoomSettings = () => { throw new Error('Unsupported per-tab scope'); };
  }, portable);
  await highlight('Details');
  await ask('Go back.', /Going back/);
  assert.ok(await ring.isHidden());
  await ask('Forward', /Going forward/);
  await ask('Refresh this page', /Reloading/);
  await ask('Zoom in', /Zoom 110%/);
  await ask('Zoom out', /Zoom 100%/);
  await ask('Zoom to 150 percent', /Zoom 150%/);
  await ask('Reset zoom', /Zoom 100%/);
  assert.deepEqual(await background.evaluate(() => window.operations), [
    ['goBack', 1], ['goForward', 1], ['reload', 1],
    ['zoom', 1, 1.1], ['zoom', 1, 1], ['zoom', 1, 1.5], ['zoom', 1, 0],
  ]);
  await ask('click', /Highlight a link or button first/);
  await highlight('Details');
  assert.deepEqual(await clicks(), []);
  await ask('Click it.', /Clicked/);
  assert.deepEqual(await clicks(), ['Details']);
  await ask('click', /Highlight a link or button first/);
  await highlight('Details');
  await ask('Right-click!', /Sent a right-click/);
  const [button, x, y] = await site.evaluate(() => window.menu);
  assert.ok(button === 2 && x > 0 && y > 0);
  await highlight('News');
  await bar('.next').click();
  await bar('.pager').filter({ hasText: '2 of 2' }).waitFor();
  await ask('Click', /Clicked/);
  assert.ok(await site.evaluate(() => window.second));

  for (const [label, expected] of [
    ['Continue', /form/i], ['Finish', /form/i], ['Delete project', /change data/i],
    ['Buy now', /change data/i], ['Preferences', /change data/i],
  ]) {
    await highlight(label);
    await ask('click', expected);
  }
  assert.ok(!await site.evaluate(() => window.submitted));
  await highlight('Details');
  await site.locator('#info').evaluate(el => el.disabled = true);
  await ask('click', stale);
  await site.locator('#info').evaluate(el => el.disabled = false);
  await highlight('Details');
  await site.locator('#info').evaluate(el => el.replaceWith(el.cloneNode(true)));
  await ask('click', stale);
  await highlight('Details');
  await site.evaluate(() => {
    const cover = document.createElement('div');
    cover.id = 'cover';
    cover.style = 'position:fixed;inset:0;z-index:10;background:white';
    document.body.append(cover);
  });
  await ask('click', stale);
  await site.locator('#cover').evaluate(el => el.remove());
  await highlight('Details');
  await site.locator('#info').evaluate(el => el.style.transform = 'translateY(45px)');
  await ask('click', stale);
  await site.locator('#info').evaluate(el => el.style.transform = '');
  await highlight('Details');
  await ring.evaluate(el => el.remove());
  await ask('click', stale);
  await highlight('Details');
  await bar('.dismiss').click();
  await ring.waitFor({ state: 'detached' });
  await ask('click', /Highlight a link or button first/);
  await highlight('Details');
  await type("Don't click");
  await status(/Cancelled/);
  await ask('click', /Highlight a link or button first/);
  assert.deepEqual(await clicks(), ['Details', 'News']);

  if (portable) {
    // A voice popup from a previous highlight must never click the next one.
    await highlight('Details');
    const [voice] = await Promise.all([site.context().waitForEvent('page'), bar('.talk').click()]);
    await voice.locator('#speak:enabled').waitFor();
    await highlight('News');
    const reply = await voice.evaluate(() => window.browser.runtime.sendMessage({
      to: 'broker', op: 'speech', text: 'Click.', timing: {}, timeOrigin: performance.timeOrigin,
    }));
    assert.ok(!reply?.result);
    await voice.close();
    assert.deepEqual(await clicks(), ['Details', 'News']);

    // A clipped transcript can overlap one word in an unrelated headline.
    // It must neither choose that story nor leave the previous click armed.
    await site.evaluate(() => document.body.insertAdjacentHTML('beforeend',
      '<article><h2><a href="/news/let-the-voters-decide">Let the voters decide</a></h2></article>'));
    await highlight('Products');
    const [retry] = await Promise.all([site.context().waitForEvent('page'), bar('.talk').click()]);
    await retry.locator('#speak:enabled').waitFor();
    await retry.evaluate(() => window.browser.runtime.sendMessage({
      to: 'broker', op: 'speech', text: "Ah, let'.", timing: {}, timeOrigin: performance.timeOrigin,
    }));
    await retry.close();
    await status(/say the label again/i);
    await ring.waitFor({ state: 'detached' });
    await ask('Click it', /Highlight a link or button first/);
    assert.equal(site.url(), app.siteOrigin + '/');
  }

  await highlight('Topics');
  await ask('Scroll down', /Scrolled down/);
  assert.ok(await site.locator('#feed').evaluate(el => el.scrollTop > 0));
  assert.equal(await site.evaluate(() => scrollY), 0);
  await ask('Scroll to the bottom', /Scrolled to the bottom/);
  assert.ok(await site.evaluate(() => scrollY >= innerHeight * 2));
  await ask('Scroll up.', /Scrolled up/);
  await ask('Scroll to top', /Scrolled to the top/);
  assert.equal(await site.evaluate(() => scrollY), 0);
  await ask('Scroll up', /No further/);

  await ask('take a screenshot', /unavailable/);
  await background.evaluate(() => {
    const api = window.browser ?? chrome;
    window.shots = [];
    api.tabs.captureVisibleTab = async (windowId, options) => {
      window.shots.push([windowId, options.format]);
      if (window.shots.length === 1) throw new Error('No activeTab grant');
      if (window.shots.length === 2) {
        window.fixtureEvent('activated', { windowId, tabId: 99 });
        window.fixtureEvent('activated', { windowId, tabId: 1 });
      }
      const canvas = document.createElement('canvas');
      canvas.width = 3;
      canvas.height = 2;
      return canvas.toDataURL();
    };
  });
  // A page label with an entire command as its name is only a target.
  await ui('#controls').click();
  await ui('button.control-row').filter({ hasText: 'Take a screenshot' }).click();
  await status(/Highlighted.*Take a screenshot/);
  assert.deepEqual(await background.evaluate(() => window.shots), []);
  await ask('Take a screenshot', /Click Tiny in the toolbar/);
  await type('Take a screenshot');
  await status(/Screenshot discarded|page changed/i);
  assert.equal(site.context().pages().some(page => page.url().includes('screenshot.html')), false);
  await bar('.bar[data-mode=idle]').waitFor();
  const [preview] = await Promise.all([site.context().waitForEvent('page'), type('Take a screenshot')]);
  await preview.locator('#save:visible').waitFor();
  assert.ok(preview.url().endsWith('/screenshot.html'));
  assert.deepEqual(await preview.locator('canvas').evaluate(c => [c.width,c.height]), [3,2]);
  assert.deepEqual(await background.evaluate(() => window.shots), Array(3).fill([1,'png']));
  assert.doesNotMatch(JSON.stringify([app.storage, app.local]), /data:image/);
  assert.doesNotMatch(await app.panel.locator('body').innerText(), /data:image/);
  await preview.reload();
  await preview.locator('#status').filter({ hasText: 'unavailable' }).waitFor();
  assert.ok(await preview.locator('#save').isHidden());
  await preview.close();

  // Custom elements can carry the only visible label of an ordinary native
  // control. Keep these out of direct navigation and require a second command.
  await site.evaluate(() => {
    document.querySelector('nav').insertAdjacentHTML('beforeend', `
      <a id="library" href="/library"><nav-label>Library</nav-label></a>
      <button id="browse"><nav-label>Browse</nav-label></button>
      <button title="Open viewer">Viewer</button>
      <button aria-pressed="false">Mentions</button>
      <a href="/news" target="_blank"><nav-label>Breaking news</nav-label></a>
      <span style="cursor:pointer">Archives</span>`);
  });
  await highlight('Browse');
  assert.deepEqual(await clicks(), ['Details', 'News']);
  await ask('Click it.', /Clicked/);
  assert.deepEqual(await clicks(), ['Details', 'News', 'Browse']);
  await highlight('Browse');
  await site.locator('#browse').evaluate(el => el.setAttribute('data-method', 'post'));
  await ask('Click it', /change data|changed/i);
  await highlight('Viewer');
  await ask('Click it', /labels/i);
  await highlight('Mentions');
  await ask('Click it', /filter|toggle/i);
  await highlight('Breaking news');
  await ask('Click it', /link/i);
  await highlight('Archives');
  await ask('Click it', /caption|text/i);
  assert.deepEqual(await clicks(), ['Details', 'News', 'Browse']);
  await highlight('Open Library');
  assert.ok(await bar('.follow').isHidden());
  await site.locator('#library').evaluate(el => el.href = '/elsewhere');
  await ask('Click it', stale);
  await ask('Click it', /Highlight a link or button first/);
  assert.equal(site.url(), app.siteOrigin + '/');
  await site.locator('#library').evaluate(el => el.href = '/library');
  await highlight('Library');
  await type('Click it');
  await site.waitForURL(app.siteOrigin + '/library');
  await site.goBack();
  await site.waitForURL(app.siteOrigin + '/');
  await highlight('Products');
  await type('click');
  await site.waitForURL(app.siteOrigin + '/products');
  assert.ok(app.requests.every(url => new URL(url).hostname === '127.0.0.1'));
  assert.ok(!app.requests.some(url => url.endsWith('/kev-worker.js')));
  console.log('Explicit clicks, stale targets, scrolling, screenshot permission, discard and private preview passed.');
} finally {
  await app?.close();
  await browser.close();
}
