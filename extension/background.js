import { displayKey, siteAccess, sessionStorageFor } from './site-access.js';
import { speechSettings } from '../engine/languages.js';
import { bindBroker } from './bridge.js';
import { captureTab, takePreview } from './capture-tab.js';
import { tabAction } from './tab-actions.js';

// No blanket site access. A temporary grant or a saved site plus Chrome's
// matching optional host permission is required for the active document.
const url = name => chrome.runtime.getURL(name);
const store = sessionStorageFor(chrome);
const access = siteAccess(chrome);
let localController, opening;
export function bindController(dispatch) {
  bindBroker(fromController);
  localController = dispatch;
}
const toController = (op, data = {}) => localController
  ? localController({ op, ...data }) : chrome.runtime.sendMessage({ to: 'controller', op, ...data });

// Firefox/Safari use a detached extension window for Debug or microphone
// capture. Keep it attached to the originating browser window, even when
// the event page sleeps. Do not query URLs in unrelated tabs.
const toolKey = id => 'tiny:window:' + id;
async function toolWindow(windowId) {
  if (opening) await opening;
  const key = toolKey(windowId);
  return (await store.get(key))[key];
}
async function openTool(name, site, documentId, voiceKey) {
  if (!site || opening) return;
  opening = (async () => {
    const popup = await chrome.windows.create({ type: 'popup', url: url(name),
      width: 430, height: documentId ? 440 : 760 });
    const tool = { windowId: site.windowId };
    if (documentId) Object.assign(tool, { tabId: site.tabId, documentId, voiceKey, until: Date.now() + 180000 });
    await store.set({ [toolKey(popup.id)]: tool });
  })();
  try { await opening; } finally { opening = null; }
}

async function active(includeDisabled = false) {
  let [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (import.meta.env.EVENT_PAGE && tab) {
    const tool = await toolWindow(tab.windowId);
    if (tool) [tab] = await chrome.tabs.query({ active: true, windowId: tool.windowId });
    if (tab?.incognito) return;
  }
  const site = await access.resolve(tab);
  if (site?.enabled || includeDisabled) return site;
}

let starting;
async function controller(create) {
  if (import.meta.env.EVENT_PAGE) return true;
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
if (import.meta.env.EVENT_PAGE) chrome.windows.onRemoved.addListener(id => {
  store.remove(toolKey(id)).catch(() => {});
});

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
function topFrame(tabId, message) {
  return chrome.tabs.sendMessage(tabId, { to: 'overlay', ...message }, { frameId: 0 });
}
function draw(tabId, documentId, update) {
  if (import.meta.env.EVENT_PAGE) return topFrame(tabId, { documentId, ...update });
  return chrome.tabs.sendMessage(tabId, { to: 'overlay', ...update }, { documentId });
}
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
    case 'microphone':
      if (!import.meta.env.EVENT_PAGE) await chrome.tabs.create({ url: url('microphone.html') });
      return;
    case 'draw': return draw(tabId, documentId, msg.update);
  }
  if (msg.op === 'page' && request.op === 'release') {
    // A site may have just lost its host grant. Tell our existing isolated
    // script to tear down without requiring permission for a fresh injection.
    return draw(tabId, documentId, { release: true, token: request.token });
  }
  if (msg.op === 'page' && ['cancelRead','pauseIndex','clear','unmask'].includes(request.op)) {
    // Cleanup must work even after the tab is no longer active.
  } else {
    const site = await active();
    if (!site || site.tabId !== tabId || site.href !== (request?.href ?? msg.href)) return;
    if (msg.windowId !== undefined && msg.windowId !== site.windowId) return;
    if (msg.op === 'tabAction') {
      const { token, href, windowId, action } = msg;
      return tabAction(chrome.tabs, tabId, action, () => fromController({ op: 'page', tabId, documentId, windowId,
        request: { op: 'tabReady', token, href } }).catch(() => false), !import.meta.env.EVENT_PAGE);
    }
    if (msg.op === 'capture') {
      const { token, href, key, windowId } = msg;
      return captureTab(site, () => fromController({ op: 'page', tabId, documentId, windowId,
        request: { op: 'captureReady', token, href, key } }).catch(() => false));
    }
  }
  if (msg.op === 'inject') {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId }, files: ['page.js'], ...(!import.meta.env.EVENT_PAGE && { world: 'ISOLATED' }),
    });
    if (import.meta.env.EVENT_PAGE) return topFrame(tabId, { identify: true });
    return frame?.documentId;
  }
  if (msg.op === 'page') {
    if (import.meta.env.EVENT_PAGE) return topFrame(tabId, { documentId, request });
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId, documentIds: [documentId] }, world: 'ISOLATED', func: invokePage, args: [request],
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
  if (msg.op === 'preview') return takePreview(sender, msg.key);
  if (!import.meta.env.EVENT_PAGE && sender.url === url('controller.html')) return fromController(msg);
  if (import.meta.env.EVENT_PAGE && sender.url === url('voice.html') && sender.tab) {
    const tool = await toolWindow(sender.tab.windowId);
    const site = await active();
    if (!tool?.documentId || !tool.voiceKey || tool.until < Date.now() || tool.tabId !== site?.tabId ||
        tool.documentId !== await topFrame(tool.tabId, { identify: true, voiceKey: tool.voiceKey })) return;
    if (msg.op === 'voice') {
      await pending;
      const key = displayKey(site.origin);
      const saved = await store.get(['tiny:delay', key]);
      return { host: site.host, silenceMs: saved['tiny:delay'], ...speechSettings(saved[key] ?? site.savedPrefs) };
    }
    if (msg.op !== 'speech' || typeof msg.text !== 'string') return;
    const timing = { ...msg.timing };
    const offset = msg.timeOrigin - performance.timeOrigin;
    if (timing.speechEndAt != null) timing.speechEndAt += offset;
    timing.stoppedAt += offset;
    timing.finalAt += offset;
    return toController('overlay', { tabId: tool.tabId, documentId: tool.documentId,
      action: 'speech', value: { text: msg.text, timing } });
  }
  if ([url('popup.html'), url('panel.html')].includes(sender.url)) {
    if (import.meta.env.EVENT_PAGE && msg.op === 'debug') return openTool('panel.html', await active());
    if (['init','enable'].includes(msg.op)) return configure(msg, sender.url === url('panel.html'));
    return;
  }
  if (!sender.tab?.active || sender.frameId !== 0 ||
      sender.documentLifecycle && sender.documentLifecycle !== 'active') return false;
  if (!import.meta.env.EVENT_PAGE && !sender.documentId) return false;
  // sidePanel.open needs the original user gesture, before any async work.
  if (!import.meta.env.EVENT_PAGE && msg.op === 'debug') return chrome.sidePanel.open({ windowId: sender.tab.windowId });
  const site = await active();
  // sender.url can stay at the isolated world's initial URL across
  // pushState and replaceState. Check its origin, then require the live
  // location to agree with the independently authorized active tab.
  if (!site || sender.tab.id !== site.tabId || msg.href !== site.href ||
      !sender.url || new URL(sender.url).origin !== site.origin ||
      (sender.origin !== undefined && sender.origin !== site.origin)) return false;
  const documentId = import.meta.env.EVENT_PAGE ? msg.documentId : sender.documentId;
  if (import.meta.env.EVENT_PAGE) {
    if (!documentId || documentId !== await topFrame(site.tabId, { identify: true })) return;
    if (msg.op === 'debug') return openTool('panel.html', site);
    if (msg.op === 'overlay' && msg.action === 'talk') {
      await openTool('voice.html', site, documentId, msg.value);
      return true;
    }
    if (msg.action === 'speech') return;
  }
  // Only confirm active-site access to the authorized top-frame script.
  // Kev proposals pass through the broker, but site handles, the final
  // reviewed invocation and its result stay with the document.
  if (msg.op === 'authorizeTool') return true;
  if (msg.op === 'disable') return configure({ ...site, op: 'enable', enabled: false });
  if (msg.op === 'overlay') {
    if (!await controller(true)) return;
    return toController('overlay', { tabId: site.tabId, documentId, href: site.href,
      action: msg.action, value: msg.value });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.to !== 'broker') return;
  route(msg, sender).then(result => reply({ ok: true, result }), () => reply({ ok: false }));
  return true;
});
