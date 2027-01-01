import { rank } from './ranking.js';

// The page adapter owns live elements. Resolvers see only a bounded set of
// distinct labels, and can only return one of the proposed IDs.
export async function pickTarget(text, entries, { resolve, signal, onModel, command, ranked } = {}) {
  signal?.throwIfAborted();
  const { ordered, local, matches } = ranked || rank(text, entries);
  if (matches) {
    command?.recordArticles({ count: ordered.length, matches: matches.length });
    if (local) return { item: local, matches };
  }
  if (!resolve || !ordered.length) return { item: local };
  const names = new Map();
  const labelKey = i => i.label.toLowerCase();
  for (const i of ordered) names.set(labelKey(i), (names.get(labelKey(i)) || 0) + 1);
  const offered = ordered.filter(i => names.get(labelKey(i)) === 1).slice(0, 32);
  if (!offered.length) return { item: local };
  try {
    const choices = offered.map(({ id, label }) => ({ id, label }));
    const id = await resolve(text, { signal, onModel, choices, command });
    signal?.throwIfAborted();
    return { item: offered.find(i => i.id === id) || local };
  } catch {
    signal?.throwIfAborted();
    return { item: local, failed: true };
  }
}

// On a third-party site, only an explicit request naming exactly one safe
// navigation link can navigate without clicking a second time in the panel.
export function requestedLink(text, entries) {
  const match = text.trim().match(/^(?:please,? )?(?:go to|navigate to|take me to|open|visit) (.+?)\s*[.!?]*$/i);
  if (!match) return null;
  const name = match[1].toLowerCase();
  const links = entries.filter(i => i.kind === 'nav' && i.canOpen && i.name.toLowerCase() === name);
  return links.length === 1 ? links[0] : null;
}
