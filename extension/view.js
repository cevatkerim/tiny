import { broker } from './bridge.js';

// Only extension pages subscribe. The content script has a separate,
// much smaller protocol and cannot read debug data or provider settings.
export async function connect(update, debug = false) {
  let site = await broker('init');
  const id = (await chrome.windows.getCurrent()).id;
  let current, port;
  function subscribe() {
    if (port) return;
    port = chrome.runtime.connect({ name: 'tiny-view' });
    port.onMessage.addListener(state => {
      current = state;
      update(state, site);
    });
    port.onDisconnect.addListener(() => {
      port = null;
      current = null;
      update({ active: false, error: 'Reopen Tiny Assistant to reconnect.' }, site);
    });
    port.postMessage({ action: 'subscribe', value: id });
  }
  if (debug || site?.enabled) subscribe();
  if (!debug) update({ active: false }, site);
  return {
    site,
    send(action, value) {
      if (!current?.active || !port) return;
      const { tabId, origin, token } = current;
      port.postMessage({ action, value, tabId, origin, token });
    },
    async enable(enabled) {
      site = await broker('enable', { tabId: site.tabId, origin: site.origin, enabled });
      if (site?.enabled) subscribe();
      else update({ active: false }, site);
    },
  };
}
