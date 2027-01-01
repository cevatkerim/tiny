import { preferences } from './preferences.js';

// Chrome match patterns apply to all ports. Use a second, exact-origin
// check before doing anything with that permission, even on localhost.
const prefix = 'tiny:site:';
const savedKey = origin => prefix + origin;
const tabKey = 'tiny:temporary';
export const displayKey = origin => 'tiny:display:' + origin;

// Keep even the in-memory maps, display settings and prefetch consent
// separate when the user explicitly allows the extension in Incognito.
export function sessionStorageFor({ storage, extension }) {
  const session = storage.session;
  if (!extension?.inIncognitoContext) return session;
  const scope = 'private:';
  const keys = names => [names].flat().map(name => scope + name);
  return {
    async get(names) {
      const all = await session.get(names == null ? null : keys(names));
      return Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith(scope))
        .map(([key, data]) => [key.slice(scope.length), data]));
    },
    set: data => session.set(Object.fromEntries(Object.entries(data).map(([key, value]) => [scope + key, value]))),
    remove: names => session.remove(keys(names)),
  };
}

export function hostPattern(origin) {
  try {
    const url = new URL(origin);
    if (!/^https?:$/.test(url.protocol) || url.origin !== origin || url.hostname.includes('*')) return;
    return url.protocol + '//' + url.hostname + '/*';
  } catch { return; }
}

export function siteAccess({ storage, permissions, extension }) {
  const local = storage.local;
  const session = sessionStorageFor({ storage, extension });
  const privateWindow = !!extension?.inIncognitoContext;
  const allowed = pattern => permissions.contains({ origins: [pattern] });
  const temporary = async () => (await session.get(tabKey))[tabKey] ?? {};
  const savedOrigins = async () => Object.keys(await local.get(null))
    .filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));

  // Content scripts never need the list of sites. Incognito runs a split
  // worker but shares chrome.storage.local with the regular profile.
  if (!privateWindow) local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });

  async function resolve(tab) {
    if (!tab?.url || !/^https?:\/\//i.test(tab.url)) return;
    const { origin, host, username, password } = new URL(tab.url);
    if (username || password) return;
    const pattern = hostPattern(origin);
    if (!pattern) return;
    const incognito = privateWindow || !!tab.incognito;
    const key = savedKey(origin);
    const saved = !incognito && (await local.get(key))[key];
    const remembered = !!saved && await allowed(pattern);
    const enabled = remembered || (await temporary())[tab.id] === origin;
    return {
      tabId: tab.id, windowId: tab.windowId, href: tab.url, origin, host, incognito,
      enabled, remembered, savedPrefs: remembered ? preferences(saved) : undefined,
    };
  }

  async function configure(site, enabled, remember) {
    const { origin, incognito, tabId } = site;
    const pattern = hostPattern(origin);
    const key = savedKey(origin);
    // Only the toolbar popup may initiate the host grant. Check the actual
    // grant here as well, using the active tab's origin, never a supplied URL.
    const save = enabled && remember && !incognito && await allowed(pattern);
    // Replace every earlier temporary grant for this exact site on a
    // promotion or disable. No tab should spring back after revocation.
    const tabs = await temporary();
    if (enabled && !save) tabs[tabId] = origin;
    else for (const id of Object.keys(tabs)) if (tabs[id] === origin) delete tabs[id];
    await session.set({ [tabKey]: tabs });
    if (save) {
      const display = displayKey(origin);
      const current = (await session.get(display))[display];
      await local.set({ [key]: preferences(current ?? site.savedPrefs) });
      return;
    }
    if (!site.remembered) return;
    await local.remove(key);
    // Other saved origins may still need this browser permission.
    if (!(await savedOrigins()).some(other => hostPattern(other) === pattern)) {
      await permissions.remove({ origins: [pattern] });
    }
  }

  async function display(site, prefs) {
    const clean = preferences(prefs);
    await session.set({ [displayKey(site.origin)]: clean });
    if (site.remembered) await local.set({ [savedKey(site.origin)]: clean });
  }

  async function revoked() {
    if (privateWindow) return [];
    const removed = [];
    for (const origin of await savedOrigins()) {
      const pattern = hostPattern(origin);
      if (pattern && await allowed(pattern)) continue;
      await local.remove(savedKey(origin));
      removed.push(origin);
    }
    return removed;
  }

  async function navigated(id, url) {
    const tabs = await temporary();
    if (!tabs[id] || url && new URL(url).origin === tabs[id]) return;
    delete tabs[id];
    await session.set({ [tabKey]: tabs });
  }

  return { resolve, configure, display, revoked, navigated };
}
