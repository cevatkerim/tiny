import { siteAccess, sessionStorageFor } from './site-access.js';

// No blanket site access. A temporary grant or a saved site plus Chrome's
// matching optional host permission is required for the active document.
const url = name => chrome.runtime.getURL(name);
const store = sessionStorageFor(chrome);
const access = siteAccess(chrome);
const toController = (op, data = {}) => chrome.runtime.sendMessage({ to: 'controller', op, ...data });

async function active(includeDisabled = false) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const site = await access.resolve(tab);
  if (site?.enabled || includeDisabled) return site;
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
  if (change.status !== 'complete' && !change.url) return;
  changeAccess(() => access.navigated(id, tab.url));
  if (tab.active) changed();
});
chrome.tabs.onRemoved.addListener(id => { changeAccess(() => access.navigated(id)); changed(); });
chrome.windows.onFocusChanged.addListener(changed);

// Serialize writes so an old display change cannot restore a disabled site.
let pending = Promise.resolve();
function changeAccess(fn) {
  const result = pending.then(fn);
  pending = result.catch(() => {});
  return result;
}
async function disable(origin) {
  if (await controller(false)) await toController('disable', { origin });
}
function reconcile() {
  changeAccess(async () => {
    for (const origin of await access.revoked()) await disable(origin);
  }).then(changed, changed);
}
chrome.permissions.onRemoved.addListener(reconcile);
chrome.runtime.onStartup.addListener(reconcile);
chrome.runtime.onInstalled.addListener(reconcile);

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
    case 'display': return changeAccess(async () => {
      const site = await active();
      if (site && site.tabId === tabId && site.origin === msg.origin) await access.display(site, msg.prefs);
    });
    case 'microphone': await chrome.tabs.create({ url: url('microphone.html') }); return;
    case 'draw':
      return chrome.tabs.sendMessage(tabId, { to: 'overlay', ...msg.update }, { documentId });
  }
  if (msg.op === 'page' && request.op === 'release') {
    // A site may have just lost its host grant. Tell our existing isolated
    // script to tear down without requiring permission for a fresh injection.
    return chrome.tabs.sendMessage(tabId, { to: 'overlay', release: true, token: request.token }, { documentId });
  }
  if (msg.op === 'page' && ['cancelRead','pauseIndex','clear'].includes(request.op)) {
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
  let site;
  if (msg.op === 'enable') {
    site = await changeAccess(async () => {
      const target = await active(true);
      if (!target || target.tabId !== msg.tabId || target.origin !== msg.origin) return null;
      await access.configure(target, msg.enabled === true, !debug && msg.remember === true);
      if (!msg.enabled) await disable(target.origin);
      return active(true);
    });
  } else site = await active(true);
  if (!site) return null;
  await refresh(msg.op === 'enable' && msg.enabled);
  const { tabId, windowId, origin, host, enabled, remembered, incognito } = site;
  return { tabId, windowId, origin, host, enabled, remembered, incognito };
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
