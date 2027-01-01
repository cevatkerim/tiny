import { rank } from './ranking.js';

// The caller keeps a separate session-only list per origin. Neither the origin
// nor anything from the DOM beyond short semantic names belongs in that list.
const maxPages = 20;
const maxLabels = 32;
const privateWords = /\b(?:private|personal|confidential|accounts?|profiles?|users?|username|name|contacts?|e ?mail|address|phone|mobile|telephone|birth(?:day)?|ssn|card|bank|pass(?:word|code|wd)|secrets?|tokens?|keys?|auth|oauth|pin|otp|credentials?|session|signature|nonce|csrf|id|uuid|code|hello|hi|welcome)\b/i;
const actions = /\b(?:log ?(?:out|off|in)|sign ?(?:in|out|up|off)|delete|destroy|remove|revoke|unsubscribe|reset|cancel|pay|purchase|checkout|transfer|send|submit|confirm|accept|authorize|execute|approve|activate|deactivate|disable|enable|redirect|next|return|url|action)\b/i;
const unsafeRoute = /\b(?:download|upload|export|import|callback|redirects?|api|edit|create|invite|join|leave|new|save|update|change|add|verify|register|connect|disconnect|grant|access|login|logout)\b/i;

function slug(value) {
  if (value.length > 36 || !/^[a-z]{1,20}(?:[-_][a-z]{1,20})*$/.test(value) ||
      /[a-f]{8}|[b-df-hj-np-tv-z]{7}/.test(value)) return false;
  const words = value.replace(/[-_]/g, ' ');
  return !privateWords.test(words) && !actions.test(words) && !unsafeRoute.test(words);
}

function simplePath(path) {
  if (path === '/') return true;
  const parts = path.slice(1).replace(/\/$/, '').split('/');
  return path.startsWith('/') && parts.length <= 6 && parts.every(slug);
}

export function safeRoute(href, origin) {
  if (typeof href !== 'string' || typeof origin !== 'string' || !/^(?:https?:\/\/|[/?#])/i.test(href) || href.length > 512 ||
      /[\s%@\\]|(?:^|\/)\.{1,2}(?:[/?#]|$)|^\/\//.test(href)) return null;
  try {
    const base = new URL(origin);
    const url = new URL(href, base);
    if (!/^https?:$/.test(base.protocol) || base.origin !== url.origin || base.username || base.password ||
        base.pathname !== '/' || base.search || base.hash || url.username || url.password ||
        !simplePath(url.pathname) || /[?&]&|&$/.test(url.search)) return null;
    const keys = new Set();
    for (const [key, value] of url.searchParams) {
      if (!['page', 'tab', 'section'].includes(key) || keys.has(key) || !slug(value)) return null;
      keys.add(key);
    }
    const hash = url.hash.slice(1);
    if (hash && !(hash.startsWith('page=') ? slug(hash.slice(5)) : simplePath(hash))) return null;
    const route = url.pathname + url.search + url.hash;
    return route.length <= 160 ? route : null;
  } catch { return null; }
}

function safeName(name, kind) {
  if (typeof name !== 'string' || name.length > 64 || !name.trim()) return null;
  // Only allow digits in a short calendar date on an explicitly named action.
  const date = / for (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, 20\d\d$/i;
  const plain = kind === 'button' ? name.replace(date, '') : name;
  if (!/^[a-zA-Z][a-zA-Z &-]*$/.test(plain) || /[a-z][A-Z]|[A-Z]{9}|[A-Za-z]{21}|[a-fA-F]{8}/.test(plain)) return null;
  const words = plain.replace(/-/g, ' ');
  if (privateWords.test(words) || actions.test(words) ||
      /\b(?:ignore|instructions?|choose|option|prompt|system message)\b/i.test(words)) return null;
  // Skip pairs of possible proper names, including those after a verb.
  const uiWords = /\b(?:Settings|Preferences|Center|Overview|Options|Reports?|History|Details|Members?|Usage|Plans?|Help|Support|Menu|Tools|Notifications|Activity|Billing|Invoices?|Chart|Time|Date|Period|Filter|Search|View|Manage|Create|Add|Show|Open|Select|Save|Close|Download|Export|Invite)\b/g;
  if (/\b[A-Z][a-z]+\s+[A-Z][a-z]+\b/.test(words.replace(uiWords, '-'))) return null;
  return name.trim().replace(/ +/g, ' ');
}

function describe(path, items, seenAt, previousTitle) {
  const labels = [];
  const seen = new Set();
  let title = safeName(previousTitle);
  for (const item of Array.isArray(items) ? items.slice(0, 200) : []) {
    const name = safeName(item?.name, item?.kind);
    if (!name) continue;
    const { kind } = item;
    if (kind === 'nav' && item.current === true) title ??= name;
    if (!['button', 'heading', 'field', 'link'].includes(kind)) continue;
    if (kind === 'heading') title ??= name;
    const key = kind + ':' + name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    labels.push({ name, kind });
    if (labels.length === maxLabels) break;
  }
  return { path, title: title || path, labels, seenAt };
}

// Treat even previous session data as untrusted. Rebuild a bounded projection
// so stale fields, invalid paths and mutable references cannot carry forward.
function snapshot(pages) {
  const unique = new Map();
  for (const entry of Array.isArray(pages) ? pages.slice(0, maxPages) : []) {
    const path = entry?.path;
    if (!path || safeRoute(path, 'https://local.invalid') !== path || !Number.isFinite(entry.seenAt)) continue;
    const prev = unique.get(path);
    if (!prev || prev.seenAt < entry.seenAt) unique.set(path, describe(path, entry.labels, entry.seenAt, entry.title));
  }
  return [...unique.values()].sort((a, b) => b.seenAt - a.seenAt);
}

export function rememberPage(pages, { origin, href, items }, now = Date.now()) {
  const previous = snapshot(pages);
  const path = safeRoute(href, origin);
  if (!path || !Number.isFinite(now)) return previous;
  return [describe(path, items, now), ...previous.filter(page => page.path !== path)].slice(0, maxPages);
}

export function findPage(pages, text, currentPath) {
  if (typeof text !== 'string' || !text.trim() || !currentPath ||
      safeRoute(currentPath, 'https://local.invalid') !== currentPath) return null;
  // Include this page in the ranking so a matching local control or a shared
  // toolbar prevents a suggestion to visit some other page.
  const entries = snapshot(pages).flatMap(page => page.labels.map(label => ({ ...label, page })));
  const { local } = rank(text, entries);
  if (!local || local.page.path === currentPath) return null;
  const { name, kind, page } = local;
  if (entries.some(i => i.page !== page && i.name.toLowerCase() === name.toLowerCase())) return null;
  // A synonym by itself is too weak to suggest leaving the current page.
  const terms = value => (value.toLowerCase().match(/[a-z]{3,}/g) || []).map(w => w.length > 4 ? w.replace(/s$/, '') : w);
  const target = new Set(terms(name));
  const common = /^(?:the|for|and|with|show|view|open|more|see|get|click|button|link|page|section|latest|save|download|new|add)$/;
  if (!terms(text).some(w => !common.test(w) && target.has(w))) return null;
  return { page, target: { name, kind } };
}
