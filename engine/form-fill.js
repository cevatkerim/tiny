// Understand spoken form commands. Only the visitor's own words are parsed.
// Labels from the page can select a field, never add a command or a value.
import { coerce, plain, matchOption, tidy } from './form-values.js';
import { fieldNames, knowsForms, localAge, localContinues, localMayBeForm, localOptions, localValue, parseLocalForm } from './form-languages.js';

const families = [
  ['first name', 'given name', 'forename'], ['last name', 'surname', 'family name', 'second name'],
  ['full name', 'name', 'your name'], ['email address', 'email', 'e mail', 'e mail address', 'mail'],
  ['phone number', 'phone', 'telephone', 'telephone number', 'mobile', 'mobile number', 'mobile phone', 'cell', 'cell phone', 'cell number', 'tel', 'contact number'],
  ['date of birth', 'birthday', 'birth date', 'birthdate', 'dob'],
  ['zip postal code', 'zip', 'zip code', 'postal code', 'postcode', 'post code'], ['city', 'town'],
  ['state province', 'state', 'province', 'county', 'region'], ['street address', 'address', 'address line 1', 'street', 'home address'],
  ['address line 2', 'apartment suite etc', 'apartment', 'suite', 'flat', 'unit'], ['country', 'country region'],
  ['company', 'company name', 'organization', 'organisation', 'employer'], ['job title', 'position', 'occupation', 'job'],
  ['website', 'url', 'web site', 'homepage', 'web address'], ['gender', 'sex'],
  ['message', 'comment', 'comments', 'your message', 'note', 'notes'], ['username', 'user name', 'login name'],
  ['card number', 'credit card number', 'credit card'], ['cvc', 'cvv', 'security code', 'card code'],
  ['expiry mm yy', 'expiry', 'expiration date', 'expiry date', 'expiration'],
];
// Speech in another language can still meet an English label, and the reverse.
const translated = new Map();
function familiesFor(language) {
  const names = language && fieldNames(language);
  if (!names) return families;
  if (!translated.has(names)) {
    const groups = families.map(group => [...group]);
    for (const [topic, own] of names) {
      const group = groups.find(g => g.includes(topic));
      if (group) group.push(...own);
      else groups.push([topic, ...own]);
    }
    translated.set(names, groups);
  }
  return translated.get(names);
}
const autocomplete = { 'given-name': 0, 'family-name': 1, name: 2, email: 3, tel: 4, 'tel-national': 4, bday: 5, 'postal-code': 6,
  'address-level2': 7, 'address-level1': 8, 'street-address': 9, 'address-line1': 9, 'address-line2': 10, country: 11, 'country-name': 11,
  organization: 12, 'organization-title': 13, url: 14, sex: 15, username: 17, 'cc-number': 18, 'cc-csc': 19, 'cc-exp': 20 };

const nouns = [
  [/^(?:date|date field|date picker|date input|date box|calendar)$/, f => ['date', 'datedText', 'datetime', 'month'].includes(f.kind)],
  [/^(?:time|time field|time picker)$/, f => ['time', 'datetime'].includes(f.kind)],
  [/^(?:drop ?down|drop ?down (?:menu|list|field|box)|select|select (?:menu|box|field)|menu|combo ?box|list)$/, f => ['select', 'list'].includes(f.kind)],
  [/^(?:check ?box|tick ?box)$/, f => ['checkbox', 'checks'].includes(f.kind)],
  [/^(?:radio|radio (?:button|group|field)s?)$/, f => f.kind === 'radio'],
  [/^(?:text ?area|text area field|large text (?:field|box))$/, f => f.multiline],
  [/^(?:text|text field|text ?box|text input)$/, f => ['text', 'email', 'url', 'tel', 'list', 'datedText'].includes(f.kind)],
  [/^(?:number|number field)$/, f => f.kind === 'number'], [/^email (?:field|box)$/, f => f.kind === 'email'],
  [/^(?:colou?r|colou?r (?:picker|field))$/, f => f.kind === 'color'], [/^(?:slider|range)$/, f => f.kind === 'range'],
  [/^password (?:field|box)$/, f => f.locked === 'password'],
  [/^(?:field|one|input|input field|box|form field|question|item|entry)?$/, () => true],
];
const suffix = / (?:field|box|input|input field|form field|text ?box|drop ?down|menu|picker|check ?box|radio button|area|section|question)$/;
const position = /^(?:the |my )?(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|last|final|next|following|previous|this|that|current|same|focused|it)\b ?(.*)$/;

// Text that is already there can show what an unclear field is for.
function guess(field) {
  const value = field.value || '';
  if (!value || field.multiline || field.options) return [];
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return families[3];
  if (/^(?:https?:\/\/|www\.)\S+$/i.test(value)) return families[14];
  if (/^\d{1,4}([-/.])\d{1,2}\1\d{2,4}$/.test(value)) return ['date'];
  if (/^\+?[\d\s()./-]+$/.test(value) && /^\+|[\s()-]/.test(value) && value.replace(/\D/g, '').length >= 7 &&
      value.replace(/\D/g, '').length <= 15) return families[4];
  return [];
}
const describe = field => field.value && !field.options ? field.label + ' ' + field.value.slice(0, 60) : field.label;

const names = new WeakMap();
function labels(field, groups = families) {
  if (!names.has(groups)) names.set(groups, new WeakMap());
  let result = names.get(groups).get(field);
  if (result) return result;
  const bare = field.label.replace(/\(.*?\)|\*|\b(?:optional|required)\b/gi, ' ');
  const exact = new Set([plain(field.label), plain(bare)]);
  const known = groups[autocomplete[field.autocomplete]] || groups.find(group => [...exact].some(name => group.includes(name)));
  const close = new Set([...known || [], ...(field.aliases || []).map(plain)]);
  if (field.group) for (const name of exact) close.add(plain(field.group) + ' ' + name);
  for (const set of [exact, close]) set.delete('');
  for (const name of exact) close.delete(name);
  // A clear label wins. “Work contact: a@b.c” can still answer to “email”.
  const hinted = new Set(guess(field));
  // “Change Jack to John” names the field by its content.
  if (field.value) hinted.add(plain(field.value));
  hinted.delete('');
  names.get(groups).set(field, result = { exact, close, hinted });
  return result;
}
const squash = text => text.replace(/ /g, '');
const strip = text => plain(text).replace(/^(?:(?:the|my|a|an|for|in|on|to|into) )+/, '').replace(/^field (?:called|named|labell?ed) /, '');

function prefer(matches, fields, cursor) {
  if (matches.length < 2) return matches[0];
  const group = fields[cursor]?.group;
  return matches.find(f => group && f.group === group) || matches[0];
}

// Exact labels beat common equivalents, which beat a unique partial match.
export function findField(phrase, fields, cursor = -1, partial = true, groups = families) {
  const base = strip(phrase), short = base.replace(suffix, '');
  const wanted = new Set([base, short].filter(Boolean));
  if (!wanted.size) return;
  for (const level of partial ? ['exact', 'close', 'hinted'] : ['exact', 'close']) {
    for (const want of wanted) {
      const hits = fields.filter(f => [...labels(f, groups)[level]].some(name => squash(name) === squash(want)));
      if (hits.length) return prefer(hits, fields, cursor);
    }
  }
  if (!partial || short.length < 3) return;
  const words = short.split(' ');
  const hits = fields.filter(f => [...labels(f, groups).exact].some(name => {
    const own = name.split(' ');
    return words.every(w => own.includes(w)) || name.length > 2 && own.every(w => words.includes(w));
  }));
  return hits.length === 1 ? hits[0] : undefined;
}

function place(phrase) {
  const match = plain(phrase).match(position);
  if (!match) return;
  const [, order, rest] = match;
  if (!rest && !/^(?:next|following|previous|this|that|it|current)$/.test(order)) return;
  const noun = nouns.find(([test]) => test.test(rest));
  return noun && { order, test: noun[1], noun: rest };
}

const kindTest = noun => nouns.find(([test]) => test.test(noun))[1];
const rank = order => ['first', 'second', 'third', 'fourth', 'fifth'].findIndex((w, i) => w === order || order[0] === String(i + 1));
function byPosition({ order, test }, fields, cursor) {
  if (/^(?:this|that|current|same|focused|it)$/.test(order)) return cursor >= 0 && test(fields[cursor]) ? fields[cursor] : undefined;
  const usable = fields.filter(f => test(f) && !['disabled', 'readonly'].includes(f.locked));
  if (/^(?:next|following)$/.test(order)) return usable.find(f => fields.indexOf(f) > cursor);
  // “The date field”, without saying which: the only one, or the next.
  if (order === 'only') return usable.length < 2 ? usable[0] : usable.includes(fields[cursor]) ? fields[cursor]
    : usable.find(f => fields.indexOf(f) > cursor) || usable[0];
  if (order === 'previous') return cursor < 0 ? undefined : usable.findLast(f => fields.indexOf(f) < cursor);
  if (/^(?:last|final)$/.test(order)) return usable.at(-1);
  return usable[rank(order)];
}

const polite = /^[\s,.]*(?:(?:ok(?:ay)?|so|now|then|and|hey|tiny|please|(?:can|could|would|will) you|let['’]?s|let us|i(?:['’]d like| want| would like) to|help me(?: to)?)\b[\s,.]*)+/i;
const fillForm = /^(?:start |begin )?(?:fill(?:ing)?|complet(?:e|ing))(?:[ -](?:in|out|up))? (?:(?:the|this|that|my|a) )?(?:\w+ )?form\b(?: for me)?(?: with)?[\s,.:…-]*/i;
const negative = /^[\s,.]*(?:please[\s,]+)?(?:do not|don['’]?t|never|cancel|stop)\b/i;
const verbs = 'dictate|select|pick|choose|set|change|focus|check|tick|uncheck|untick|type|enter|put|write|clear|agree to|accept the|(?:from|in) the .*?\\b(?:select|pick|choose)';
const joint = new RegExp('[.!?;…]+(?=\\s|$)|,?\\s+(?:and then|then)\\s+|(?:,|,?\\s+and)\\s+(?=(?:' + verbs + ')\\b)', 'gi');
const connector = /^[\s,]*(?:(?:should|shall|must|will|needs to|has to) be\b|(?:is|are|equals)\b(?!\s+not\b)|[:=])[\s,:]*/i;
const question = /^(?:where|what|who|how|when|why|which|show|find|open|go|there|article|stor(?:y|ies)|news|search|highlight|read)\b/i;
const statement = /^(?:i am|i['’]?m|i was born(?: on)?|i live in|i work (?:at|for))\b\s*/i;

// An utterance that may continue after a pause. Used by the voice endpoint.
export function continuesSpeaking(text, language) {
  return localContinues(text, language) || fillForm.test(text.replace(polite, '')) || /\bfocus|^\W*\w*(?:[ck]us|gust) on\b|\s(?:field|box)\W*$/i.test(text) || /(?:^|[.,!?…]\s*|\b(?:and|then|field|box)\s+)dictat(?:e|es|ed|ing)\b/i.test(text);
}

// A quick check before looking for fields, so other commands skip this path.
export function mayBeForm(text, language) {
  return localMayBeForm(text, language) || !negative.test(text) && (!question.test(text.replace(polite, '')) || /\S\s+(?:is|are|should be)\s+\S|[:=]/i.test(text)) &&
    (fillForm.test(text.replace(polite, '')) || new RegExp('\\b(?:' + verbs + "|should be|must be|is|are|equals|insert|add|make|update|empty|erase|agree to|accept|i am|i['’]?m|i live|i work|i was|my|field|box|fill|next|previous)\\b|[:=]", 'i').test(text));
}

function command(text) {
  let m;
  const verb = '(?:select|pick|choose|set|type|enter|put|write|insert|add|input|fill in|fill)';
  if ((m = text.match(/^(?:focus|put the (?:cursor|focus))(?: on| in| to)?\s+(.+)$/i))) return { op: 'focus', target: m[1] };
  if ((m = text.match(/^(?:(?:go|move|jump|skip) (?:to|on to) )?(.+)$/i)) &&
      (/^(?:the )?(?:next|previous) [a-z ]*(?:field|input|box|drop ?down|check ?box|date)$/i.test(tidy(m[1])) ||
       m[1] !== text && / (?:field|input|box|drop ?down)$/i.test(tidy(m[1])))) return { op: 'focus', target: m[1] };
  if ((m = text.match(new RegExp('^(?:from|in|into|for|on|under) (.+?)[,:.…]* ' + verb + '\\s+(?:it to |in )?(.+)$', 'i')))) return { op: 'set', target: m[1], raw: m[2] };
  if ((m = text.match(/^(?:set|change|make|update|fill(?: (?:in|out))?)\s+(.+?)\s+(?:to be|to|as|with|equal to|=)\s+(.+)$/i))) return { op: 'set', target: m[1], raw: m[2] };
  if ((m = text.match(new RegExp('^' + verb + '\\s+(.+)\\s+(?:from|in|into|in to|on|for|as|under)\\s+(.+?)$', 'i')))) return { op: 'set', raw: m[1], target: m[2], verb: true };
  if ((m = text.match(/^(?:clear|empty|erase)(?: out)?\s+(.+)$/i))) return { op: 'clear', target: m[1] };
  if ((m = text.match(/^(un(?:check|tick|select)|check|tick|agree to|accept)\s+(?:the )?(.+)$/i))) return { op: 'check', checked: !/^un/i.test(m[1]), target: m[2] };
  if ((m = text.match(/^(?:select|pick|choose)\s+(.+)$/i))) return { op: 'choose', raw: m[1] };
  if ((m = text.match(/^(?:type|enter|write)(?: in)?\s+(.+)$/i))) return { op: 'set', raw: m[1], target: 'this field' };
}

// Speech recognition often gets the short first word wrong: “Run the first
// drop-down, select two” or “Like January 31 from the next date field”. The
// rest must still name a field on this page by position or exact label.
function misheard(text, fields) {
  const real = target => place(target) || findField(target, fields, -1, false);
  let m = text.match(/^[\p{L}'’]+\s+([^,:]+?)[,:.…]*\s+(?:select|pick|choose)\s+(.+)$/iu);
  if (m && real(m[1])) return { op: 'set', target: m[1], raw: m[2] };
  m = text.match(/^[\p{L}'’]+\s+(.+?),?\s+(?:from|in|into)\s+(.+\s(?:field|box|drop[ -]?down|list|menu))\W*$/iu);
  if (m && real(m[2])) return { op: 'set', target: m[2], raw: m[1] };
  m = text.match(/^[\p{L}'’]+\s+on\s+(.+\s(?:field|box|drop[ -]?down))\W*$/iu);
  if (m && real(m[1])) return { op: 'focus', target: m[1] };
}

// TinyASR can drop the first consonant of a command. “Next field” arrives as
// “Ext field” or “Tax field”. Leave any phrase that is a real label alone.
function soundsLike(text, fields) {
  return text.replace(/(^|[.!?…]\s+|\b(?:and|then)\s+)(?:the )?(n?ext|text?|tax|nex|necks?)[ -]?(field|one|box)\b/gi, (all, edge, word, noun) =>
    findField(word + ' ' + noun, fields, -1, false) ? all : edge + 'next ' + noun)
    .replace(/\b(field|box|area)([.,!?…]*)\s+(?:dick ?\w+|dict\w*|dic tate)\b[.,]?/i, '$1. Dictate');
}

// Find labels spoken in a run such as “first name is Kerim last name is Ryan
// my phone number 456 55 00 and I'm a male”. A label without “is” only counts
// after a pause, “and” or “my”, so a value may still contain label words.
function runs(text, fields, filling) {
  const tokens = [...text.matchAll(/[\p{L}\p{N}]+(?:['’]\p{L}+)?/gu)].map(m => ({ word: plain(m[0]), at: m.index, end: m.index + m[0].length }));
  const found = [];
  for (let i = 0; i < tokens.length; i++) {
    let first = i;
    while (first && /^(?:the|my|a)$/.test(tokens[first - 1].word)) first--;
    const edge = !first || first < i && tokens[i - 1].word === 'my' || /[,.;:!?…\n]/.test(text.slice(tokens[first - 1].end, tokens[first].at)) ||
      /^(?:and|then|also|plus|with)$/.test(tokens[first - 1].word);
    const rest = text.slice(tokens[i].at);
    const self = edge && rest.match(statement);
    if (self) {
      found.push({ at: tokens[first].at, value: tokens[i].at + self[0].length, self: self[0].trim().toLowerCase() });
      while (i + 1 < tokens.length && tokens[i + 1].at < found.at(-1).value) i++;
      continue;
    }
    for (let size = Math.min(6, tokens.length - i); size; size--) {
      const last = i + size - 1;
      const phrase = tokens.slice(i, last + 1).map(t => t.word).join(' ');
      const field = findField(phrase, fields, -1, false);
      if (!field) continue;
      const after = text.slice(tokens[last].end), link = after.match(connector);
      if (!link && !edge || !link && !/^[\s,]+\S/.test(after)) continue;
      found.push({ at: tokens[first].at, value: tokens[last].end + (link?.[0].length || 0), phrase, linked: !!link,
        mine: first < i && tokens[i - 1].word === 'my' });
      i = last;
      break;
    }
  }
  const sure = filling || found.some(f => f.linked || f.mine);
  const kept = found.filter(f => f.linked || f.mine || f.self || sure);
  if (!sure && !kept.every(f => f.self)) return [];
  return kept.map((hit, i) => {
    const end = kept[i + 1]?.at ?? text.length;
    const tail = i + 1 < kept.length ? text.slice(hit.value, end).match(/[\s,]*(?:\b(?:and|then|also|plus)\b[\s,]*)?$/)[0].length : 0;
    return { op: hit.self ? 'self' : 'set', target: hit.phrase, self: hit.self, from: hit.value, to: end - tail };
  }).filter(step => step.to > step.from);
}

// Break a complete command into steps. Returns null when it isn't about a
// form. `sure` is false if only a field on the page can confirm the intent.
// Any language but English has its own words, then falls back to English.
export function parseForm(input, fields, voice = false, language, active = false) {
  if (knowsForms(language)) {
    const groups = familiesFor(language);
    const choices = fields.filter(f => f.options && f.kind !== 'list');
    const known = { active, names: field => Object.values(labels(field, groups)).slice(0, 2).flatMap(set => [...set]),
      choices: text => choices.some(f => localOptions(text, f.options, language).length === 1) };
    const clear = plan => plan?.sure && plan.steps.every(step => step.known || step.op === 'append');
    const local = parseLocalForm(input, fields, language, known);
    if (voice && !clear(local)) {
      const mended = parseLocalForm(input, fields, language, { ...known, mend: true });
      if (clear(mended)) return mended;
    }
    if (!local || local.sure) return local || parseEnglish(input, fields, voice);
    const other = parseEnglish(input, fields, voice);
    return other?.sure ? other : local;
  }
  return parseEnglish(input, fields, voice);
}

function parseEnglish(input, fields, voice) {
  if (voice) input = soundsLike(input, fields);
  if (negative.test(input)) return null;
  const lead = input.match(polite)?.[0].length || 0;
  const opening = input.slice(lead).match(fillForm)?.[0].length || 0;
  const filling = opening > 0;
  let text = input.slice(lead + opening).trim();
  const steps = [];
  if (!text) return filling ? { steps, filling, sure: true } : null;

  let dictated;
  const dictation = text.match(/(?:^|[.,;:!?…]\s*|\b(?:and|then)\s+|\b(?:field|box|area)\s+)dictat(?:e|es|ed|ing)\b[\s:,.…-]*/i);
  if (dictation) {
    let value = text.slice(dictation.index + dictation[0].length), target = 'this field';
    const into = value.match(/^(.*\S)\s+(?:in|into|to|in to)\s+(?:the\s+)?(.+?)\s+(?:field|box|area)[.!?]*$/is);
    const field = into && findField(into[2], fields);
    if (field) { value = into[1]; target = into[2]; }
    // Keep “field” in the target but not the separating punctuation.
    text = text.slice(0, dictation.index) + (/^(?:field|box|area)/i.test(dictation[0]) ? dictation[0].match(/^\w+/)[0] : '');
    dictated = { op: 'append', target, raw: value, explicit: true };
  }

  let sure = filling || !!dictated, last, start = 0;
  const clauses = [];
  for (const m of text.matchAll(joint)) {
    // “From the first dropdown, select two” is a single command.
    const before = text.slice(start, m.index);
    if ((/^\s*(?:from|in|into|on|for|under) (?!.*\b(?:is|are|be)\b)/i.test(before) || place(before.replace(/^\s*\S+\s/, ''))) &&
        /^(?:select|pick|choose|set|type|enter|put|write)\b/i.test(text.slice(m.index + m[0].length).trim())) continue;
    const mark = m[0].match(/^[.!?;…]+/)?.[0].length || 0;
    clauses.push([start, m.index, m.index + mark]);
    start = m.index + m[0].length;
  }
  clauses.push([start, text.length, text.length]);
  for (const [from, end, to] of clauses) {
    const clause = text.slice(from, end);
    const skip = clause.match(/^\s*/)[0].length + (clause.trimStart().match(polite)?.[0].length || 0);
    const body = clause.slice(skip).trimEnd();
    if (!body) continue;
    const at = from + skip;
    let added = [];
    const order = body.match(/^(.{2,60}?)(?=\s+(?:should|shall|must|will|needs|has|is|are|equals)\b|\s*[:=])/i);
    const structural = order && place(order[1]) && body.slice(order[0].length).match(connector);
    const asked = question.test(body) && !(order && findField(order[1], fields, -1, false));
    const explicit = !asked && (command(body) || misheard(body, fields));
    if (structural) added = [{ op: 'set', target: order[1], from: at + order[0].length + structural[0].length, to, explicit: true }];
    else if (explicit) {
      // “pick me up in town” inside a message is not a new command.
      const known = explicit.target && (place(explicit.target) || findField(explicit.target, fields, -1, !last) &&
        (!last || / (?:field|box)\W*$/i.test(explicit.target) || fields.some(f => labels(f).exact.has(strip(explicit.target)))));
      const box = explicit.op === 'check' && findField(explicit.target, fields.filter(f => f.kind === 'checkbox'));
      if (!last || known || box || explicit.op === 'focus' ||
          explicit.op === 'choose' && fields.some(f => f.options && matchOption(explicit.raw, f.options).length === 1)) {
        added = [{ ...explicit, known: !!known, explicit: !!known || ['focus'].includes(explicit.op) }];
        // A value at the end can continue in the next sentence.
        if (explicit.op === 'set' && body.endsWith(explicit.raw)) Object.assign(added[0], { from: at + body.length - explicit.raw.length, to });
      }
    } else if (!asked) {
      added = runs(body, fields, filling || steps.length > 0).map(step => ({ ...step, from: at + step.from, to: step.to === body.length ? to : at + step.to, known: true }));
      const loose = !added.length && order && body.slice(order[0].length).match(connector);
      if (loose) added = [{ op: 'set', target: order[1], from: at + order[0].length + loose[0].length, to, loose: true,
        explicit: / (?:field|box)$/i.test(order[1]) && /should|must|shall/i.test(loose[0]) }];
    }
    if (added.length) {
      steps.push(...added);
      last = added.at(-1);
      sure ||= added.some(s => s.explicit || s.known && s.op === 'set');
    } else if (last?.from !== undefined) last.to = to; // “St. Louis” or a second sentence.
    // Report a sentence that fits nowhere without giving up on the others.
    else steps.push(last = { op: 'self', self: '', from: at, to });
  }
  for (const step of steps) if (step.from !== undefined) step.raw = text.slice(step.from, step.to);
  if (dictated) steps.push(dictated);
  if (!filling && steps.every(step => step.op === 'self' && !step.self)) return null;
  return steps.length ? { steps, filling, sure } : null;
}

const cosine = (a, b) => {
  let dot = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return dot / Math.sqrt(x * y);
};
export const closeMeaning = 0.45, clearLead = 0.05;
// Nearest meaning with a clear lead. A near tie is a question, not an answer.
export async function nearest(phrase, choices, embed) {
  if (!embed || !choices.length) return -1;
  const [query, ...rest] = await embed([phrase, ...choices]);
  const scores = rest.map((vector, index) => ({ index, score: cosine(query, vector) })).sort((a, b) => b.score - a.score);
  return scores[0].score >= closeMeaning && scores[0].score - (scores[1]?.score ?? 0) >= clearLead ? scores[0].index : -1;
}

// Labels first. If none is close, compare labels together with their content.
async function byMeaning(phrase, fields, embed) {
  const named = fields[await nearest(phrase, fields.map(f => f.label || f.aliases?.[0] || ' '), embed)];
  if (named) return named;
  const filled = fields.filter(f => f.value && !f.options);
  return filled[await nearest(phrase, filled.map(describe), embed)];
}

// Resolve steps in order, since “next” depends on where the last one landed.
export async function resolveSteps(steps, fields, current, embed, language) {
  const groups = familiesFor(language);
  const pick = (text, options) => language ? localOptions(text, options, language) : matchOption(text, options);
  const known = name => findField(name, fields, -1, true, groups);
  let cursor = fields.findIndex(f => f.id === current);
  const resolved = [];
  const choices = fields.filter(f => f.options && f.kind !== 'list');
  for (const step of steps) {
    let field, op = step.op, { raw, checked } = step, option;
    if (op === 'self') {
      const value = tidy(raw).replace(/^(?:an?|the) /i, '');
      const years = language && localAge(raw, language);
      const age = years || value.match(/^(\d{1,3}|[a-z -]+?)(?: years? old)?$/i);
      if (step.self === 'called') field = findField('full name', fields, -1, false, groups) || known('first name');
      else if (/born/.test(step.self)) field = known('date of birth');
      else if (/live/.test(step.self)) field = choices.find(f => pick(value, f.options).length === 1) || known('city');
      else if (/work/.test(step.self)) field = known('company');
      else if (years || /\d/.test(value) || / years? old$/i.test(value)) field = age && known('age');
      else {
        // A description without a label must fit exactly one question.
        const hits = choices.filter(f => f.kind !== 'checks' && pick(value, f.options).length === 1);
        const exact = hits.filter(f => pick(value, f.options).some(i => plain(f.options[i].label) === plain(value)));
        field = (exact.length ? exact : hits).length === 1 ? (exact[0] || hits[0]) : undefined;
      }
      raw = years || value.replace(/ years? old$/i, '');
      op = 'set';
    } else if (op === 'choose') {
      const here = fields[cursor];
      field = here?.options && pick(raw, here.options).length ? here
        : choices.find(f => pick(raw, f.options).length === 1);
      if (!field && (field = findField(raw, fields.filter(f => f.kind === 'checkbox'), -1, true, groups))) { op = 'check'; checked = true; }
      op = op === 'choose' ? 'set' : op;
    } else if (op === 'check') {
      const boxes = fields.filter(f => f.kind === 'checkbox');
      const where = step.where ? { ...step.where, test: kindTest(step.where.noun) } : place(step.target);
      if (where) {
        // “The second checkbox” counts the boxes, even inside a group.
        const parts = fields.filter(where.test).flatMap(f => ['checks', 'radio'].includes(f.kind)
          ? f.options.map((_, index) => ({ field: f, option: [index] })) : [{ field: f }]);
        const part = /^(?:last|final)$/.test(where.order) ? parts.at(-1) : parts[rank(where.order)];
        ({ field, option } = part || { field: rank(where.order) < 0 ? byPosition(where, fields, cursor) : undefined });
        step.where = where;
      } else field = findField(step.target, boxes, -1, true, groups);
      if (!field && !where) {
        field = choices.find(f => ['checks', 'radio'].includes(f.kind) && (option = pick(step.target, f.options)).length === 1);
        if (!field) option = undefined;
      }
      if (!field && !where) field = boxes[await nearest(strip(step.target), boxes.map(f => f.label), embed)];
    } else {
      const where = step.where ? { ...step.where, test: kindTest(step.where.noun) } : place(step.target);
      field = where && byPosition(where, fields, cursor);
      if (!where) field = findField(step.target, fields, cursor, true, groups) ||
        await byMeaning(strip(step.target).replace(suffix, ''), fields, embed);
      step.where = where;
    }
    if (field) cursor = fields.indexOf(field);
    resolved.push({ ...step, op, raw, checked, option, field });
  }
  return resolved;
}

// The value a field accepts, from words in the visitor's language.
const spokenKinds = { date: 'date', datedText: 'date', month: 'date', time: 'time', number: 'number', range: 'number', tel: 'tel', email: 'email', url: 'url' };
export function coerceSpoken(field, raw, { language, ...options } = {}) {
  const direct = coerce(field, raw, options);
  if (!knowsForms(language)) return direct;
  if (field.options && field.kind !== 'list') {
    const hits = localOptions(raw, field.options, language);
    return hits.length === 1 ? { options: hits } : direct;
  }
  if (field.kind === 'checkbox') return coerce(field, localValue(raw, language, 'choice'), options);
  if (field.kind === 'datetime') {
    const hit = raw.match(/\d{1,2}\s*(?:[:.h]|uhr)\s*\d{2}(?!\d)/i);
    if (!hit) return direct;
    // “in the afternoon” may stand on either side of the time.
    const [clock] = hit, end = hit.index + clock.length;
    const around = raw.slice(Math.max(0, hit.index - 15), hit.index) + ' ' + raw.slice(end, end + 25);
    return coerce(field, localValue(raw.replace(clock, ' '), language, 'date') + ' at ' + localValue(clock + ' ' + around, language, 'time'), options);
  }
  const kind = spokenKinds[field.kind];
  const value = kind && coerce(field, localValue(raw, language, kind), options);
  // English words are fine too, if the other reading gives nothing.
  return value && !value.error ? value : direct;
}
