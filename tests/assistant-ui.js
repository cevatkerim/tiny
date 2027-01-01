import assert from 'node:assert/strict';

// Only the fixture opens the on-page shadow root. Keyboard and pointer input
// still go through the packaged overlay's trusted browser event handlers.
export function assistantUI(panel, site) {
  const ui = selector => panel.locator('#tiny').locator(selector);
  const dock = site.locator('[data-tiny-assistant]');
  const bar = selector => dock.locator(selector);
  const result = bar('[role=status]');
  const status = (expected, timeout = 10000) => result.filter({ hasText: expected }).waitFor({ timeout });
  async function reveal() {
    await dock.waitFor({ state: 'attached' });
    await site.keyboard.press('Alt+Shift+s');
    await bar('.bar').waitFor();
  }
  async function type(text) {
    await reveal();
    await bar('.keyboard').click();
    const input = bar('.typing input');
    await input.fill(text);
    await input.press('Enter');
  }
  // Wait for both documents. The extension sends the command log and the
  // result to different views, and either one can arrive first.
  async function ask(text, expected, timeout = 35000) {
    await type(text);
    await status(expected, timeout);
    await bar('.bar[data-mode=idle]').waitFor({ timeout });
    await ui('#commands').click();
    const details = ui('.debug-command').first();
    await details.locator('.command-text').filter({ hasText: text }).waitFor({ state: 'attached' });
    await details.locator('.command-outcome').filter({ hasText: expected }).waitFor({ state: 'attached' });
    assert.equal(await details.locator('.command-text').textContent(), text);
    assert.equal(await ui('.debug-calls').textContent(), '0');
    console.log(text, await result.textContent(), await details.locator('.command-note').textContent());
    return details;
  }
  return { ui, dock, bar, result, status, reveal, type, ask };
}
