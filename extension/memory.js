import { session } from './bridge.js';
import { rememberPage, safeRoute } from '../engine/site-map.js';

const prefix = 'tiny:map:';
// Session storage is extension-only and cleared when Chrome exits. Each
// origin has its own record. Serialize operations from this panel so a
// delayed scan cannot undo a later "Forget" or pause.
let pending = Promise.resolve();
export function updateMap(site, operation = 'scan') {
  const update = async () => {
    const key = prefix + site.origin;
    const store = session();
    const previous = (await store.get(key))[key];
    const enabled = operation === 'resume' || (operation !== 'pause' && previous?.enabled !== false);
    const path = safeRoute(site.href, site.origin);
    const pages = operation === 'forget' ? []
      : rememberPage(previous?.pages, enabled && path
        ? { ...site, items: site.items.filter(item => !item.caption) } : { origin: site.origin });
    const data = { pages, enabled, touched: Date.now() };
    if (!previous && pages.length) {
      const maps = Object.entries(await store.get(null)).filter(([k, v]) => k.startsWith(prefix) && v.pages?.length)
        .sort((a,b) => b[1].touched - a[1].touched);
      if (maps.length >= 24) await store.remove(maps.slice(23).map(([k]) => k));
    }
    if (enabled && !pages.length) await store.remove(key);
    else await store.set({ [key]: data });
    return { pages, enabled, path };
  };
  pending = pending.then(update, update).catch(() => ({ pages: [], enabled: false, unavailable: true }));
  return pending;
}
