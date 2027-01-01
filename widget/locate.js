import { discover, canFollow } from './discover.js';
import { rank } from './ranking.js';

// A new document may have to finish a lookup. It can only restore a local
// highlight. No command, provider request or navigation is replayed.
export function pageLocator(scope) {
  const key = 'voice-target:' + scope;
  const items = [];
  function scan() {
    items.splice(0, items.length, ...discover());
    return items;
  }
  function consume() {
    try {
      const data = JSON.parse(sessionStorage.getItem(key));
      sessionStorage.removeItem(key);
      return data?.until > Date.now() && data.url === location.href;
    } catch { return false; }
  }
  function followUp(text) {
    return rank(text, scan().filter(i => i.kind !== 'nav')).local || items.find(i => i.current);
  }
  function suggestions() {
    const entries = scan().filter(item => !item.current);
    const priority = { nav: 0, field: 1, button: 2, heading: 3, link: 4 };
    return entries.sort((a,b) => priority[a.kind] - priority[b.kind]).slice(0, 6);
  }

  async function find({ text, choice, current, resolve, signal, beforeNavigation, onModel }) {
    let failed = false;
    async function pick(afterNavigation) {
      signal.throwIfAborted();
      const entries = scan().filter(item => !afterNavigation || item.kind !== 'nav');
      if (!afterNavigation && choice) return entries.find(i => i.id === choice.id);
      if (!afterNavigation && current && /^(show me again|where is it|again)[.?!]?$/i.test(text)) {
        return entries.find(i => i.id === current);
      }
      const { ordered, local } = rank(text, entries);
      if (choice || !resolve || !entries.length || failed) return local;
      // Avoid asking a model to distinguish identical accessible labels.
      const names = new Map();
      const labelKey = i => i.label.toLowerCase();
      for (const i of ordered) names.set(labelKey(i), (names.get(labelKey(i)) || 0) + 1);
      const offered = ordered.filter(i => names.get(labelKey(i)) === 1).slice(0, 32);
      if (!offered.length) return local;
      let id;
      try {
        id = await resolve(text, { signal, onModel, choices: offered.map(({ id, label }) => ({ id, label })) });
      } catch {
        signal.throwIfAborted();
        failed = true;
      }
      signal.throwIfAborted();
      const selected = offered.find(i => i.id === id) || local;
      if (!selected) return null;
      // Re-rendering a page can change what an ID points at while a model is thinking.
      return scan().find(i => i.id === selected.id && i.element === selected.element && i.label === selected.label);
    }

    let item = await pick(false);
    signal.throwIfAborted();
    if (item?.kind === 'nav' && !item.current) {
      if (!canFollow(item)) return { failed: true };
      beforeNavigation();
      const url = item.href;
      try { sessionStorage.setItem(key, JSON.stringify({ url, until: Date.now() + 30000 })); } catch {}
      const initial = location.href;
      item.element.click();
      // Native navigation restores in the next document. A client-side router
      // can keep both TinyASR and the provider connection in memory.
      const end = performance.now() + 2000;
      while (location.href === initial && performance.now() < end) {
        await new Promise(done => setTimeout(done, 60));
        signal.throwIfAborted();
      }
      consume();
      if (location.href !== url) return { failed: true };
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      item = await pick(true) || items.find(i => i.current);
    }
    signal.throwIfAborted();
    const local = rank(text, items.filter(i => i.kind !== 'nav')).local;
    return { item, failed, direct: !choice && !!item && item === local };
  }
  return { items, scan, suggestions, consume, followUp, find };
}
