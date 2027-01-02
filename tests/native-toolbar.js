// Run against a full Chromium build with Extensions.triggerAction support.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

export async function launchNative(extraArgs = []) {
  const extension = resolve(process.env.EXTENSION_DIR || 'dist/extension');
  const context = await chromium.launchPersistentContext('', {
    executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
    headless: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension,
      '--enable-unsafe-extension-debugging', ...extraArgs],
  });
  context.setDefaultTimeout(10000);
  return context;
}

export async function until(check, message) {
  const end = Date.now() + 10000;
  do {
    const result = await check();
    if (result) return result;
    await delay(25);
  } while (Date.now() < end);
  assert.fail(message);
}

export async function enable(page, id) {
  // Trigger Chrome's toolbar action so captureVisibleTab gets a real activeTab
  // grant. The native popup is a browser target outside Playwright's page list.
  const browser = await page.context().browser().newBrowserCDPSession();
  const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const tab = targetInfos.find(t => t.url === page.url());
  await browser.send('Extensions.triggerAction', { id, targetId: tab.targetId });
  const popup = await until(async () => (await browser.send('Target.getTargets')).targetInfos
    .find(t => t.url === 'chrome-extension://' + id + '/popup.html'), 'Tiny popup did not open');
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId: popup.targetId });
  await browser.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({
    id: 1, method: 'Runtime.evaluate', params: { expression: `(async () => {
      const find = id => document.querySelector('#tiny')?.shadowRoot?.querySelector(id);
      while (!find('#enable:enabled')) await new Promise(requestAnimationFrame);
      if (find('#remember').checked) find('#remember').click();
      find('#enable').click();
    })()` },
  }) });
  const dock = page.locator('[data-tiny-assistant]');
  await dock.waitFor({ state: 'attached' });
  assert.equal(await dock.evaluate(host => host.shadowRoot), null);
  await browser.send('Target.closeTarget', { targetId: popup.targetId });
  await browser.detach();
  await page.bringToFront();
}

export async function typeCommand(page, worker, command) {
  // Read readiness using the extension's isolated world. Only trusted
  // keyboard input can reveal the bar and issue a command.
  await until(() => worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
      const host = document.querySelector('[data-tiny-assistant]');
      return !!host && !!chrome.dom.openOrClosedShadowRoot(host).querySelector('.bar[data-mode=idle] .keyboard:enabled');
    } });
    return frame.result;
  }), 'Tiny never became ready for ' + command);
  await page.keyboard.press('Alt+Shift+s');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}
