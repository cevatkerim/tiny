import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const pending = Promise.withResolvers();
  await page.route('https://dkaraush.github.io/tinyasr/**', async route => {
    await pending.promise;
    await route.abort().catch(() => {});
  });
  await page.route('https://reader.test/**', route => {
    if (route.request().url().endsWith('/tiny-guide.js')) return route.fulfill({
      path: 'dist/widget/tiny-guide.js', contentType: 'text/javascript',
    });
    return route.fulfill({ contentType: 'text/html', body: `
      <!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>body{height:4000px}header{position:fixed;top:10px}main{padding-top:1800px}</style>
      <header><button>Search</button><input aria-label="Filter"></header>
      <main><article><h2><a href="/stories/station">Two spacewalks at the station</a></h2></article></main>
      <script type="module">
        import { mountGuide } from '/tiny-guide.js';
        window.mount = options => mountGuide({name:'Tiny', debug:true, personalKey:true,
          theme:'gold', prompts:['Find spacewalks'], ...options});
        window.guide = mount();
      </script>` });
  });
  const ui = sel => page.locator('#tiny-guide').locator(sel);
  const bar = ui('.bar'), handle = ui('.handle'), field = page.locator('header input');
  async function minimized() {
    await handle.waitFor();
    await bar.waitFor({ state: 'hidden' });
    assert.ok(await ui('.feedback').isHidden());
    assert.ok(await bar.evaluate(node => node.inert));
  }
  async function visible() {
    await bar.waitFor();
    assert.ok(await handle.isHidden());
    assert.ok(!await bar.evaluate(node => node.inert));
  }

  await page.goto('https://reader.test/');
  const prompt = ui('.prompts .choices button');
  await prompt.waitFor();
  await page.mouse.wheel(0, 300);
  await minimized();
  await page.mouse.move(640, 797);
  await visible();
  await prompt.waitFor();

  // Page controls keep their normal focus and input while the bar retreats.
  await field.focus();
  await minimized();
  await page.mouse.move(630, 792);
  await visible();
  await page.keyboard.type('x');
  await minimized();
  assert.equal(await field.inputValue(), 'x');
  await page.keyboard.press('Alt+Shift+s');
  await visible();
  assert.ok(await ui('.talk').evaluate(el => el.matches(':focus')));
  await page.locator('header button').click();
  await minimized();
  await handle.focus();
  await visible();

  // Typing, settings and a highlighted article survive unrelated scrolling.
  await ui('.keyboard').click();
  await ui('.type input').fill('Find spacewalks');
  await page.locator('header button').click();
  await ui('.bar[data-state=typing]').waitFor();
  await ui('.type input').press('Enter');
  await ui('.spot').waitFor();
  await ui('.read-story').waitFor();
  assert.ok(await page.evaluate(() => scrollY > 1000));
  await visible();
  await ui('.debug-toggle').click();
  await ui('.debug-panel').waitFor();
  await ui('#silence-delay').press('End');
  await visible();
  await page.mouse.move(30, 200);
  await page.mouse.wheel(0, 60);
  await minimized();
  await ui('.debug-panel').waitFor();
  await ui('.spot').waitFor();
  await handle.tap();
  await visible();
  await ui('.read-story').waitFor();
  await ui('.debug-close').click();
  await ui('.settings').click();
  await ui('#matching').waitFor();
  await page.mouse.wheel(0, 70);
  await page.keyboard.press('Escape');
  await ui('#matching').waitFor({ state: 'hidden' });
  await visible();

  // Hold a resolver without a network request. Only an explicit cancel
  // should take the widget out of this state.
  await page.evaluate(() => guide.setResolver((text, { signal }) => new Promise(resolve => {
    signal.addEventListener('abort', () => resolve(null), { once: true });
  })));
  await ui('.keyboard').click();
  await ui('.type input').fill('Locate the nearest option');
  await ui('.type input').press('Enter');
  await ui('.bar[data-state=resolving]').waitFor();
  await page.locator('header button').click();
  await visible();
  await ui('.cancel').click();
  await ui('.bar[data-state=idle]').waitFor();

  // An external launcher must wake a minimized widget. Keep speech assets
  // pending so a page gesture cannot race the loading-state check.
  await page.locator('header button').click();
  await minimized();
  await page.evaluate(() => guide.open());
  await ui('[data-model=speech] .toggle').click();
  await ui('.bar[data-state=loading]').waitFor();
  await page.locator('header button').click();
  await visible();
  await ui('.cancel').click();
  pending.resolve();
  await ui('.bar[data-state=idle]').waitFor();

  await page.setViewportSize({ width: 390, height: 740 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await field.tap();
  await minimized();
  assert.equal(await handle.evaluate(el => el.getAnimations().length), 0);
  await handle.tap();
  await visible();
  await page.evaluate(() => {
    guide.destroy();
    window.guide = mount({ autoHide: false });
  });
  await field.click();
  await page.keyboard.press('Alt+Shift+s');
  assert.ok(await field.evaluate(el => el.matches(':focus')));
  assert.equal(await handle.count(), 0);
  await bar.waitFor();
  assert.deepEqual(errors, []);
  console.log('Widget minimizing, prompts, highlights, keyboard, touch, reduced motion and opt-out passed.');
} finally { await browser.close(); }
