import { rank } from './ranking.js';
import { foldLabel, withoutAccents } from './fold.js';

// Match only the whole spoken label. A longer question or "an article about
// notifications" must still reach content search. This step may highlight a
// control, but only requestedLink below can authorize direct navigation.
const polite = /^(?:(?:can|could|would) you )?(?:please,? )?(?:tell me |show me )?/;
const locationQuestion = /^(?:where (?:can i|do i|could i|would i|i can)|how (?:can i|do i|i can)) (?:find|locate|see|view|access|open|check|review|get to|go to|manage|download) /;
const commandPrefix = /^(?:show|find|highlight|locate|where(?: is| are|'s)|open|go to|navigate to|take me to|visit|click(?: on)?|filter by) /;
const controlWord = / (button|link|tab|menu|field|icon|page|section|option|filter|chip|pill)$/;
const nameKey = text => foldLabel(text).replace(/\s+/g, ' ').trim().replace(/[.!?…؟。！？।۔።]+$/, '').trim();

// A singular “Message” button often starts a conversation with a person.
// Recognize the spoken noun without treating that action as an inbox.
const destinations = [
  { noun: /^(?:messages?|messaging|inbox)$/, names: ['messages', 'messaging', 'inbox'] },
  { noun: /^(?:notifications?|alerts?)$/, names: ['notifications', 'alerts'] },
];
const action = /\b(?:manage|download|click|send|compose|write|delete|remove|clear|dismiss|mute|disable|enable|mark|archive)\b/;

function controlRequest(text) {
  const phrase = nameKey(text);
  const prompt = phrase.replace(polite, '').replace(/,? please$/, '');
  const target = prompt.replace(locationQuestion, '').replace(commandPrefix, '');
  const label = target.replace(controlWord, '');
  const qualifier = target.match(controlWord)?.[1];
  // In a personal filter, “My” is part of the name. Dropping it would
  // select a generic Posts tab or even the singular Post action.
  const personal = /^(?:the )?(?:my|our) (?:posts|stories|articles|headlines|guides)$/.test(label);
  const subject = personal ? label.replace(/^the /, '') : label.replace(/^(?:the|my|our) /, '');
  const keys = new Set([target, label, subject]);
  const family = destinations.find(group => group.noun.test(subject));
  const aliases = family && qualifier !== 'field' && !action.test(prompt) ? family.names : [];
  // Singular/plural variants are useful for "where is my invoice?" on an
  // Invoices tab. Never use these variants to open a destination directly.
  if (!family && !personal && target !== phrase && /^[a-z ]{4,}$/.test(subject) && !/ss$/.test(subject)) {
    keys.add(subject.endsWith('s') ? subject.slice(0, -1) : subject + 's');
  }
  const destination = aliases.length && !qualifier && (locationQuestion.test(prompt) || /^where\b/.test(prompt));
  return { phrase, target, qualifier, subject, keys, aliases, destination, personal };
}

// Only compact, whole names are suitable for a second look at a toolbar.
// Longer topics and actions must not leak a keyword into control selection.
export function controlNames(text) {
  const { phrase, subject, keys, aliases, personal } = controlRequest(text);
  if (action.test(phrase)) return [];
  if (!personal && /\b(?:articles?|headlines?|stories|story|posts?|about|regarding|guides?|where|how|what|why|search for|read)\b/.test(subject)) return [];
  return [...new Set([...keys, ...aliases])].filter(key =>
    key.length <= 48 && /^[\p{L}\p{M}\p{N}'-]+(?: [\p{L}\p{M}\p{N}'-]+){0,2}$/u.test(key));
}

// A known destination with no usable target should get a control-specific
// diagnostic instead of silently turning into a full-text search.
export function destinationRequest(text) {
  const { aliases, qualifier, personal, phrase } = controlRequest(text);
  return (aliases.length > 0 && !qualifier) || (personal && !action.test(phrase));
}

export function matchControls(text, entries) {
  const controls = entries.filter(i => ['nav', 'button', 'field', 'link'].includes(i.kind));
  const { phrase, target, qualifier, keys, aliases, destination, personal } = controlRequest(text);
  const count = controls.length;
  const category = !personal && phrase === target &&
    entries.some(i => i.kind === 'article' && i.section && nameKey(i.section) === phrase);
  const kind = qualifier === 'field' ? 'field' :
    ['button', 'filter', 'chip', 'pill'].includes(qualifier) || personal && !qualifier ? 'button' : 'nav';
  function prefer(matches) {
    const visible = matches.filter(i => !i.offscreen);
    if (visible.length) matches = visible;
    const preferred = matches.filter(i => i.kind === kind);
    const options = preferred.length ? preferred : matches;
    const bar = options.filter(i => i.toolbar);
    return { count, matches: bar.length ? bar : options };
  }
  // Compare aliases together inside a verified toolbar. A dock's exact
  // “Messages” must not preempt the primary “Messaging” destination.
  if (aliases.length && !qualifier && !category) {
    const primary = controls.filter(i => i.toolbar && !i.offscreen && i.kind !== 'field' &&
      [i.name, ...(i.aliases || [])].some(name => aliases.includes(nameKey(name))));
    if (primary.length) {
      const exact = primary.filter(i => keys.has(nameKey(i.name)));
      return prefer(exact.length ? exact : primary);
    }
  }
  for (const key of new Set([phrase, ...keys])) {
    if (!key) continue;
    // A textbox or a person's “Message” button isn't where messages live.
    // A literal “Message button” request still highlights that button.
    const matches = controls.filter(i => nameKey(i.name) === key &&
      !(destination && (i.kind === 'field' || (i.kind === 'button' && key === 'message'))));
    if (!matches.length) continue;
    // A bare section can mean a topic. Prefer a single visible, verified
    // navigation destination when present. This only selects the highlight.
    if (category && matches.every(i => i.kind === 'nav')) {
      const visible = matches.filter(i => i.toolbar && !i.offscreen);
      if (visible.length === 1 && visible[0].canOpen && !visible[0].current) return { count, matches: visible };
      break;
    }
    // A shared toolbar can coexist with many identically named feed buttons.
    // Preserve ties within the same group for the highlight pager.
    return prefer(matches);
  }
  // “Ozellikler” typed without Turkish letters still names “Özellikler”.
  const loose = new Set([phrase, ...keys].filter(Boolean).map(withoutAccents));
  const unaccented = category ? [] : controls.filter(i => loose.has(withoutAccents(nameKey(i.name))) &&
    !(destination && i.kind !== 'nav' && i.kind !== 'link'));
  if (unaccented.length) return prefer(unaccented);
  if (!category && controlNames(text).length) {
    const alternate = controls.filter(i => i.aliases?.some(name => keys.has(nameKey(name))));
    if (alternate.length) return prefer(alternate);
  }
  if (aliases.length && !category) {
    return prefer(controls.filter(i => i.kind !== 'field' && aliases.includes(nameKey(i.name))));
  }
  return { count, matches: [] };
}

// A recognizer set to one language often misspells names in another: TinyASR
// writes “Messaging” as “Mesaiing” in Turkish. When the visitor asked for a
// control and no label is exact, offer the only one that is close. The result
// is a highlight marked as a possible match. It never opens or clicks anything.
const sound = name => withoutAccents(nameKey(name)).replace(/(.)\1+/gu, '$1');
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let corner = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(above + 1, row[j - 1] + 1, corner + (a[i - 1] !== b[j - 1]));
      corner = above;
    }
  }
  return row[b.length];
}
export function nearControl(names, entries) {
  const spoken = names.map(sound).filter(name => name.length >= 4 && name.length <= 48);
  let near = [];
  for (const item of entries) {
    if (!['nav', 'button', 'link'].includes(item.kind) || item.name.length > 48) continue;
    const label = sound(item.name);
    if (label.length < 4) continue;
    const score = Math.min(...spoken.filter(name => name[0] === label[0])
      .map(name => distance(name, label) / Math.max(name.length, label.length)));
    if (score <= 0.4) near.push({ item, label, score });
  }
  if (near.some(row => !row.item.offscreen)) near = near.filter(row => !row.item.offscreen);
  const best = Math.min(...near.map(row => row.score));
  near = near.filter(row => row.score <= best + 0.15);
  for (const rows of [near, near.filter(row => row.item.toolbar)]) {
    if (new Set(rows.map(row => row.label)).size === 1) return { ...rows[0].item, possible: true };
  }
  return null;
}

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
  return uniqueLink([match[1]], entries);
}

// The same rule for “Messaging'i aç” or “Öffne Messaging”. Names come from the
// visitor's words, and only one link on the page may fit any of them.
export function uniqueLink(names, entries) {
  const find = key => {
    const spoken = new Set(names.map(key));
    return entries.filter(i => i.kind === 'nav' && spoken.has(key(i.name)));
  };
  const exact = find(foldLabel);
  const links = exact.length ? exact : find(name => withoutAccents(foldLabel(name)));
  return links.length === 1 && links[0].canOpen && !links[0].current ? links[0] : null;
}
