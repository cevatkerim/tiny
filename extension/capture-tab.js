// Only an extension-owned preview tab gets the pixels, once. Never put
// them in storage, a tab URL, the command ledger or a page message.
const previews = new Map();
const previewURL = chrome.runtime.getURL('screenshot.html');

export async function takePreview(sender, key) {
  const entry = previews.get(key);
  if (!entry || !sender.tab || sender.url?.split('#')[0] !== previewURL ||
      sender.tab.id !== (await entry.opening).id || previews.get(key) !== entry) return;
  previews.delete(key);
  clearTimeout(entry.timer);
  return entry.png;
}

export async function captureTab({ tabId, windowId }, ready) {
  const tabs = chrome.tabs;
  if (typeof tabs.captureVisibleTab !== 'function') return 'unavailable';
  // captureVisibleTab accepts a window, not a document. Also catch switching
  // away and back between the two checks of the authorized live document.
  let changed = false;
  const activated = info => { if (info.windowId === windowId) changed = true; };
  const updated = (id, info) => {
    if (id === tabId && (info.url || info.status === 'loading')) changed = true;
  };
  tabs.onActivated.addListener(activated);
  tabs.onUpdated.addListener(updated);
  try {
    if (!await ready() || changed) return;
    const png = await tabs.captureVisibleTab(windowId, { format: 'png' }).catch(() => null);
    if (!png?.startsWith('data:image/png;base64,')) return 'denied';
    if (!await ready() || changed) return;
    const key = crypto.randomUUID();
    const opening = tabs.create({ windowId, url: previewURL + '#' + key });
    const timer = setTimeout(() => previews.delete(key), 30000);
    previews.set(key, { opening, png, timer });
    try { await opening; }
    catch {
      clearTimeout(timer);
      previews.delete(key);
      return 'unavailable';
    }
    return 'preview';
  } finally {
    tabs.onActivated.removeListener(activated);
    tabs.onUpdated.removeListener(updated);
  }
}
