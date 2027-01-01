import { description, publicText } from '../engine/article-content.js';
import { safeHref } from '../engine/discover.js';
import { eligibleSource } from '../engine/page-links.js';
import { contentQuery, packVector, searchStories } from '../engine/semantic.js';

function publicPage() {
  const href = location.search === '?debug=1' && !location.hash
    ? location.href.slice(0, -location.search.length) : location.href;
  return eligibleSource(href) && ![...document.querySelectorAll('meta[name="robots" i],meta[http-equiv="X-Robots-Tag" i]')]
    .some(meta => /\b(?:noindex|nosnippet|noarchive|none|max-snippet\s*:\s*0)\b/i.test(meta.content));
}

// Keep discovery's live identity. Only the visible title and a vetted excerpt
// in the same card may reach the local encoder. Never follow the link.
function passage(item) {
  const { kind, name, element } = item;
  if (!['article', 'heading', 'link'].includes(kind) || item.current ||
      !document.contains(element) || publicText(element) !== name) return;
  const anchor = element.closest('a[href]');
  if (anchor) {
    const href = safeHref(anchor, name, kind === 'article');
    if (!eligibleSource(href) || (item.href !== undefined && href !== item.href)) return;
  } else if (kind === 'link' || item.href) return;
  const excerpt = anchor && kind !== 'heading' && description(item);
  return excerpt ? (name + '\n' + excerpt).slice(0, 480) : name;
}

export function semanticMatcher(encode) {
  // Only keep the last scan's distinct passages. Query text, DOM nodes and
  // matches never enter the cache. A re-render can reuse unchanged vectors.
  let cache = new Map();
  return async ({ text, entries, ranked, signal, command }) => {
    signal?.throwIfAborted();
    const query = contentQuery(text, ranked, false);
    if (!query) return null;
    const start = performance.now();
    if (!publicPage()) {
      cache.clear();
      return null;
    }
    const page = location.href;
    const codes = new Map();
    const documents = [];
    for (const item of entries) {
      const source = passage(item);
      if (!source) continue;
      documents.push({ item, source });
      codes.set(source, cache.get(source));
    }
    cache = codes;
    const count = documents.length;
    if (!count) return null;
    const missing = [...codes.keys()].filter(source => !codes.get(source));
    let waitMs = 0, result;
    try {
      for (let i = 0; i < missing.length; i += 8) {
        const batch = missing.slice(i, i + 8);
        const vectors = await encode(batch, signal);
        signal?.throwIfAborted();
        if (vectors?.length !== batch.length) throw new Error('Missing page embeddings');
        batch.forEach((source, j) => codes.set(source, packVector(vectors[j])));
      }
      if (missing.length) waitMs = performance.now() - start;
      const [vector] = await encode([query], signal);
      signal?.throwIfAborted();
      if (vector?.length !== 384 || !vector.every(Number.isFinite)) throw new Error('Invalid query embedding');
      const stories = documents.map(({ item, source }) => ({ item, codes: [codes.get(source)] }));
      const snapshots = new Map(documents.map(({ item, source }) => [item.id, source]));
      const lexical = ranked.matches?.filter(item => snapshots.has(item.id));
      result = searchStories(vector, stories, lexical);
      // An excerpt can change without changing the label, ID or DOM node.
      result.matches = page === location.href && publicPage()
        ? result.matches.filter(item => passage(item) === snapshots.get(item.id)) : [];
      return { item: result.matches[0] ?? null, count, ...result };
    } finally {
      command?.recordSearch?.({
        duration: performance.now() - start, waitMs, count, unit: 'item', failed: !result,
        matches: result?.matches.length ?? 0, similarity: result?.similarity,
      });
    }
  };
}
