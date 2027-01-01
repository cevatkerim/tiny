// Access stays behind activeTab. No content script, host permission or
// web-accessible extension frame is installed on every site.
const url = name => chrome.runtime.getURL(name);
const key = origin => 'tiny:enabled:' + origin;
const store = chrome.storage.session;
const toController = (op, data = {}) => chrome.runtime.sendMessage({ to: 'controller', op, ...data });

async function active(includeDisabled = false) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.url || !/^https?:\/\//i.test(tab.url)) return;
  const { origin, host, username, password } = new URL(tab.url);
  if (username || password) return;
  const enabled = !!(await store.get(key(origin)))[key(origin)];
  if (enabled || includeDisabled) return { tabId: tab.id, windowId: tab.windowId, href: tab.url, origin, host, enabled, incognito: !!tab.incognito };
}

let starting;
async function controller(create) {
  if (starting) {
    const available = await starting;
    if (available || !create) return available;
  }
  starting = (async () => {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (contexts.length) return true;
    if (!create) return false;
    await chrome.offscreen.createDocument({
      url: 'controller.html', reasons: ['USER_MEDIA', 'WORKERS'],
      justification: 'Run local voice recognition and page search workers while the on-page assistant is enabled.',
    });
    return true;
  })();
  try { return await starting; } finally { starting = null; }
}

async function refresh(reveal = false) {
  const site = await active();
  if (await controller(!!site)) await toController('refresh', { reveal });
}

const changed = () => refresh().catch(() => {});
chrome.tabs.onActivated.addListener(changed);
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (tab.active && (change.status === 'complete' || change.url)) changed();
});
chrome.tabs.onRemoved.addListener(changed);
chrome.windows.onFocusChanged.addListener(changed);

// Injection is pinned to the document that returned the scan. Never accept
// scripting, storage or navigation requests directly from a content script.
function invokePage(request) { return globalThis.__tinyGuide?.(request); }
async function fromController(msg) {
  const { tabId, documentId, request } = msg;
  switch (msg.op) {
    case 'get': return store.get(msg.key);
    case 'set': return store.set(msg.data);
    case 'remove': return store.remove(msg.key);
    case 'active': return active();
    case 'microphone': await chrome.tabs.create({ url: url('microphone.html') }); return;
    case 'draw':
      return chrome.tabs.sendMessage(tabId, { to: 'overlay', ...msg.update }, { documentId });
  }
  if (msg.op === 'page' && ['release','cancelRead','pauseIndex','clear'].includes(request.op)) {
    // Cleanup must work even after the tab is no longer active.
  } else {
    const site = await active();
    if (!site || site.tabId !== tabId || site.href !== (request?.href ?? msg.href)) return;
  }
  if (msg.op === 'inject') {
    const [frame] = await chrome.scripting.executeScript({ target: { tabId }, files: ['page.js'] });
    return frame?.documentId;
  }
  if (msg.op === 'page') {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId, documentIds: [documentId] }, func: invokePage, args: [request],
    });
    return frame?.result;
  }
}

async function configure(msg, debug = false) {
  if (debug) await controller(true);
  const site = await active(true);
  if (!site) return null;
  if (msg.op === 'enable') {
    if (site.tabId !== msg.tabId || site.origin !== msg.origin) return null;
    if (msg.enabled) await store.set({ [key(site.origin)]: true });
    else {
      await store.remove(key(site.origin));
      if (await controller(false)) await toController('disable', { origin: site.origin });
    }
    site.enabled = msg.enabled;
  }
  await refresh(msg.op === 'enable' && msg.enabled);
  const { tabId, windowId, origin, host, enabled } = site;
  return { tabId, windowId, origin, host, enabled };
}

async function route(msg, sender) {
  if (sender.id !== chrome.runtime.id) return;
  if (sender.url === url('controller.html')) return fromController(msg);
  if ([url('popup.html'), url('panel.html')].includes(sender.url)) {
    if (['init','enable'].includes(msg.op)) return configure(msg, sender.url === url('panel.html'));
    return;
  }
  if (!sender.tab?.active || sender.frameId !== 0 || !sender.documentId) return;
  // sidePanel.open needs the original user gesture, before any async work.
  if (msg.op === 'debug') return chrome.sidePanel.open({ windowId: sender.tab.windowId });
  const site = await active();
  if (!site || sender.tab.id !== site.tabId || sender.url !== site.href) return;
  if (msg.op === 'disable') return configure({ ...site, op: 'enable', enabled: false });
  if (msg.op === 'overlay' || msg.type === 'tiny-stories-changed') {
    if (!await controller(true)) return;
    await toController('overlay', { tabId: site.tabId, documentId: sender.documentId,
      action: msg.type === 'tiny-stories-changed' ? 'rescan' : msg.action, value: msg.value });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.to !== 'broker' && msg?.type !== 'tiny-stories-changed') return;
  route(msg, sender).then(result => reply({ ok: true, result }), () => reply({ ok: false }));
  return true;
});
