// Only the Firefox/Safari event page binds the broker in-process.
// Chrome's offscreen controller uses runtime messaging exclusively.
let local;
export function bindBroker(dispatch) { local = dispatch; }
export async function broker(op, args = {}) {
  if (local) return local({ op, ...args });
  const reply = await chrome.runtime.sendMessage({ to: 'broker', op, ...args });
  if (!reply?.ok) throw new Error('Extension operation unavailable');
  return reply.result;
}

const remote = {
  get: key => broker('get', { key }),
  set: data => broker('set', { data }),
  remove: key => broker('remove', { key }),
};
export const session = () => chrome.storage?.session || remote;
// An offscreen document is always hidden. Its lifetime follows the active
// authorized tab, whose visibility is also checked in the page reader.
export const inactive = () => !local && document.hidden && !globalThis.location?.pathname.endsWith('/controller.html');
export const activeSite = () => broker('active');
export const overlayKey = 'tiny:overlay';

export async function send(page, op, args = {}) {
  const { tabId, documentId, href, token } = page;
  return broker('page', { tabId, documentId, request: { op, href, token, ...args } });
}

// A background scan can finish after a newer command's scan. Order them
// at issue time. A restarted controller gets an independent sequence.
let scanner, scanId = 0;
export async function inspect(site, names = []) {
  scanner ??= crypto.randomUUID();
  const issued = ++scanId;
  const documentId = await broker('inject', { tabId: site.tabId, href: site.href });
  if (!documentId || issued !== scanId) throw new Error('Missing or superseded document');
  const page = { ...site, documentId, token: crypto.randomUUID() };
  const { items, controls, webmcp } = await send(page, 'scan', { names, controlReport: true, scanner, scanId: issued }) || {};
  if (!Array.isArray(items) || issued !== scanId) throw new Error('Page changed');
  if (local) await session().set({ [overlayKey]: { tabId: page.tabId, documentId, token: page.token } });
  return { ...page, items, controls, webmcp };
}
