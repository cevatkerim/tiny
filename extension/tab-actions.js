// Use native browser zoom so page layout, hit testing and the voice bar
// agree. No page CSS, stored zoom profile or access to browsing history.
const levels = [30, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];

export async function tabAction(tabs, tabId, action, ready, perTab) {
  const unavailable = { message: 'This browser could not perform that command.' };
  const done = message => ({ message, acted: true });
  try {
    if (['back', 'forward', 'reload'].includes(action)) {
      if (!await ready()) return;
      if (action === 'reload') {
        await tabs.reload(tabId);
        return done('Reloading…');
      }
      if (action === 'back') await tabs.goBack(tabId);
      else await tabs.goForward(tabId);
      return done('Going ' + action + '…');
    }

    const zoom = /^zoom (in|out|reset|\d{1,3})$/.exec(action)?.[1];
    if (!zoom || !tabs.getZoom || !tabs.setZoom) return unavailable;
    const current = Math.round(await tabs.getZoom(tabId) * 100);
    if (!(current > 0)) return unavailable;
    let percent;
    if (zoom === 'in') percent = levels.find(n => n > current);
    else if (zoom === 'out') percent = levels.findLast(n => n < current);
    else if (zoom === 'reset') percent = 0; // Restore the browser default, which may differ from 100%.
    else {
      percent = Number(zoom);
      if (percent < 30 || percent > 500) return { message: 'Choose a zoom between 30% and 500%.' };
    }
    if (percent === undefined || percent === current) return { message: 'Zoom is already at ' + current + '%.' };

    // Chrome defaults to persistent per-origin zoom. Firefox and Safari
    // control scope themselves. Never override another extension's mode.
    if (perTab) {
      const settings = await tabs.getZoomSettings(tabId);
      if (settings.mode !== 'automatic') return { message: 'Browser zoom is managed for this tab.' };
      if (settings.scope !== 'per-tab') {
        if (!await ready()) return;
        await tabs.setZoomSettings(tabId, { mode: 'automatic', scope: 'per-tab' });
      }
    }
    if (!await ready()) return;
    await tabs.setZoom(tabId, percent / 100);
    const actual = Math.round(await tabs.getZoom(tabId) * 100);
    return actual > 0 ? done('Zoom ' + actual + '%.') : unavailable;
  } catch {
    // A tab may disappear, reach a history boundary or reject the request.
    // Never replay a navigation on a newly active tab.
    return action === 'back' || action === 'forward'
      ? { message: 'Can’t go ' + action + ' in this tab.' } : unavailable;
  }
}
