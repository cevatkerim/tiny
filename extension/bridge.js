// Keep the raw URL, node references and capabilities out of model requests.
// Pin every operation to the top-level document that returned its inventory.
function invokePage(request) {
  return globalThis.__tinyGuide?.(request);
}

export async function activeSite() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^https?:\/\//i.test(tab.url)) return;
  const url = new URL(tab.url);
  if (url.username || url.password) return;
  return { tabId: tab.id, windowId: tab.windowId, href: url.href, origin: url.origin, host: url.host };
}

export async function send(page, op, args = {}) {
  const { tabId, documentId, href, token } = page;
  const [result] = await chrome.scripting.executeScript({
    target: { tabId, documentIds: [documentId] },
    func: invokePage, args: [{ op, href, token, ...args }],
  });
  return result?.result;
}

export async function inspect(site) {
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId: site.tabId }, files: ['page.js'],
  });
  if (!frame?.documentId) throw new Error('Missing document');
  const page = { ...site, documentId: frame.documentId, token: crypto.randomUUID() };
  const items = await send(page, 'scan');
  if (!Array.isArray(items)) throw new Error('Page changed');
  return { ...page, items };
}
