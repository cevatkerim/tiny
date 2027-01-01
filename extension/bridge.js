// Offscreen documents can use chrome.runtime only. The service worker
// authenticates the document and pins every operation to a granted tab.
export async function broker(op, args = {}) {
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
export const inactive = () => document.hidden && !globalThis.location?.pathname.endsWith('/controller.html');
export const activeSite = () => broker('active');

export async function send(page, op, args = {}) {
  const { tabId, documentId, href, token } = page;
  return broker('page', { tabId, documentId, request: { op, href, token, ...args } });
}

export async function inspect(site) {
  const documentId = await broker('inject', { tabId: site.tabId, href: site.href });
  if (!documentId) throw new Error('Missing document');
  const page = { ...site, documentId, token: crypto.randomUUID() };
  const items = await send(page, 'scan');
  if (!Array.isArray(items)) throw new Error('Page changed');
  return { ...page, items };
}
