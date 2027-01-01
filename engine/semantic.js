import { isArticleRoute } from './article-route.js';
import { staticContentPath } from './content-path.js';
import { safeRoute } from './site-map.js';

// Only a confirmed click in the extension may revisit a saved path. Check
// again at both ends of the bridge, including for previously stored entries.
export function readablePath(path, origin) {
  return typeof path === 'string' && /^\/(?!\/)/.test(path) && !/[?#]/.test(path) &&
    !/\b(?:inbox|messages?|chats?|private|accounts?|orders?|patients?|billing|payments?|admin|checkout|cart|users?|profiles?|settings)\b/i.test(path) &&
    (isArticleRoute(path, origin) || safeRoute(path, origin) === path ||
      (staticContentPath(path) && safeRoute('/', origin) === '/'));
}

// Convert normalized float vectors to 384 bytes each. A per-vector scale
// preserves small components. Cosine similarity cancels out this scale.
const dimensions = 384;
export function packVector(vector) {
  const max = Math.max(...vector.map(Math.abs));
  if (vector.length !== dimensions || !Number.isFinite(max) || max <= 0) throw new Error('Invalid embedding');
  return btoa(String.fromCharCode(...vector.map(n => 128 + Math.round(127 * n / max))));
}

export function similarity(query, code) {
  const bytes = atob(code);
  if (query.length !== dimensions || bytes.length !== dimensions) return -1;
  let dot = 0, norm = 0;
  for (let i = 0; i < dimensions; i++) {
    const n = bytes.charCodeAt(i) - 128;
    dot += query[i] * n;
    norm += n * n;
  }
  // The model supplies unit-length query vectors.
  return norm ? Math.min(1, dot / Math.sqrt(norm)) : -1;
}

export const maxStories = 160;
export const maxPassages = 8;

export function storedStories(records, origin) {
  const result = new Map();
  if (!Array.isArray(records)) return result;
  for (const record of records.slice(-maxStories)) {
    if (!readablePath(record?.path, origin)) continue;
    const { path, title, body, hash, codes } = record;
    if (typeof title !== 'string' || !title.trim() || title.length > 200 ||
        /[<>@\x00-\x1f]|:\/\/|\bsk-[\w-]{8,}/i.test(title) ||
        typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash) ||
        !Array.isArray(codes) || !codes.length || codes.length > maxPassages ||
        !codes.every(code => typeof code === 'string' && /^[a-zA-Z0-9+/]{512}$/.test(code))) continue;
    const row = { path, title, body: body === true, hash, codes: [...codes] };
    if (record.kind === 'page') row.kind = 'page';
    if (record.linked === true && row.body) row.linked = true;
    result.set(path, row);
  }
  return result;
}

// Prefer named controls for action commands, and search page bodies for
// questions even if a single word overlaps a control on the current page.
export function contentQuery(text, ranked, indexTab) {
  const explicit = /\b(?:articles?|headlines?|story|stories|posts?|news|something about|read about|pages? (?:about|on|with)|guide to)\b/i.test(text);
  const question = /^(?:how (?:do|can|to|would|should)|what |when |why |which |where can|can i )/i.test(text);
  // A single overlapping word in a longer topic is weak evidence that
  // the user meant a control. The open debug tab never changes intent.
  const terms = text.toLowerCase().match(/[a-z]{3,}/g) || [];
  const label = new Set(ranked.local?.name?.toLowerCase().match(/[a-z]{3,}/g));
  const detailed = terms.length >= 4 && terms.filter(term => label.has(term)).length < 2;
  if (!indexTab && !explicit && !ranked.matches && (
      /\b(?:button|field|menu|input|navigation|control)\b/i.test(text) ||
      /^(?:please )?(?:open|go to|click|highlight|navigate|scroll|download|login|sign in)\b/i.test(text) ||
      (!question && !detailed && ranked.local))) return '';
  const subject = text.match(/\b(?:about|regarding|related to|dealing with|on the subject of)\s+(.+)/i)?.[1] ||
    text.replace(/^(?:(?:can|could|would) you |please |i (?:want|need) (?:to )?|show |help |me |find |look for |search for |read |the |an? |some |article |story |stories |posts? |news |on )+/i, '');
  return subject.trim().replace(/[.?!]+$/, '').replace(/\b(?:space[ -]walks?|extravehicular activity)\b/gi, 'spacewalk').slice(0, 360);
}

// Score each story by its best matching passage, never by the number of
// passages in it. A small lexical bonus breaks close ties in favor of exact
// matches. The cutoff controls suggestions, never automatic navigation.
export function searchStories(query, stories, lexical = []) {
  const exact = new Set(lexical.map(item => item.id));
  const scores = stories.map(story => {
    const cosine = Math.max(...story.codes.map(code => similarity(query, code)));
    const bonus = exact.has(story.item.id) ? 0.06 : 0;
    return { item: story.item, cosine, score: cosine + bonus };
  }).sort((a, b) => b.score - a.score);
  const cutoff = Math.max(0.30, (scores[0]?.score || 0) - 0.14);
  const matches = scores.filter(r => r.score >= cutoff).slice(0, 8).map((hit, i) => {
    const uncertain = hit.cosine < 0.38 || (i === 0 && hit.score - scores[1]?.score < 0.05);
    return uncertain && !exact.has(hit.item.id) ? { ...hit.item, possible: true } : hit.item;
  });
  for (const item of lexical) if (!matches.some(match => match.id === item.id)) matches.push(item);
  return { matches, similarity: scores[0]?.cosine };
}
