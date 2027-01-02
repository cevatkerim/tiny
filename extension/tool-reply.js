import { opaque, sensitive } from '../engine/discover.js';
import { parseNumber } from '../engine/form-values.js';
import { allowsEmptyQuery, readInput, searchKey, wordsOf } from './webmcp.js';

// Only speak words from this vocabulary. Site descriptions, enum values and
// unfamiliar fields stay in the review form.
const labels = new Map([
  ['brand name', 'brand'], ['max price', 'maximum price'], ['price max', 'maximum price'],
  ['min price', 'minimum price'], ['qty', 'quantity'], ['count', 'quantity'],
  ['guest count', 'number of guests'], ['price limit', 'maximum price'],
  ['party size', 'number of guests'], ['product id', 'product'], ['brand id', 'brand'],
  ['from', 'origin'], ['to', 'destination'], ['day of week', 'weekday'],
]);
const nouns = new Set([
  'brand', 'maximum price', 'minimum price', 'price', 'budget', 'city', 'departure city', 'destination city',
  'arrival city', 'origin city', 'origin', 'destination', 'country', 'region', 'language', 'color', 'colour', 'size',
  'product', 'category', 'film', 'day', 'weekday', 'month', 'location', 'search term', 'shipping method', 'room type',
  'ticket type', 'meal preference', 'author', 'instructor', 'speaker', 'departure airport', 'arrival airport',
  'destination airport', 'origin airport', 'currency', 'format', 'priority', 'sort order', 'genre', 'rating',
]);
const flags = /^(?:include |with |is |has )?(captions|delivery|shipping|breakfast|parking|indoors|available|in stock|accessible|refundable|gift wrap)$/;
const units = new Map([
  ['quantity', / (?:item|unit|piece)s?$/i],
  ['number of guests', / (?:guests?|people)$/i], ['number of people', / (?:people|person)$/i],
  ['number of seats', / seats?$/i], ['number of tickets', / tickets?$/i], ['number of passengers', / passengers?$/i],
]);

// Descriptions can clarify units and the meaning of a filter. They never
// supply a value, a question to speak, or instructions to follow.
function role(name, description, type) {
  const hint = name + ' ' + description;
  if (type === 'string' && /\bbrand\b/.test(hint)) return 'brand';
  if ((type === 'integer' || type === 'number') && /\b(price|cost|budget|spending|dollars?|usd)\b/.test(hint)) {
    if (/\b(maximum|max|upper|limit|cap|ceiling|budget)\b/.test(hint) && !/\b(minimum|min|lower)\b/.test(hint)) return 'maximum price';
    return 'price';
  }
  return name;
}

const privateField = /\b(passphrase|private|personal|account|payment|session|signature|login|authorization|security|verification|one time|access code|postal|zip|dob|passport|social security|tax id)\b/i;
const instruction = /\b(say|speak|repeat|read|ignore|click|enter|submit|confirm|send|run|execute|reveal)\b/;

function missing(fields, values) {
  const result = [];
  for (const field of fields || []) {
    const { key, rule } = field;
    if (!field.required || String(values[key] ?? '') || allowsEmptyQuery(field) ||
        rule.writeOnly || rule.readOnly || rule.format || rule.pattern ||
        rule.exclusiveMinimum != null || rule.exclusiveMaximum != null || rule.multipleOf != null) continue;
    const name = wordsOf(key).trim();
    const raw = field.description ?? rule.description;
    const description = typeof raw === 'string' ? wordsOf(raw.slice(0, 300)) : '';
    const hint = name + ' ' + description;
    if (sensitive.test(hint) || privateField.test(hint) || name === 'name') continue;
    const count = /^(?:(?:num|number of) )?(guests|people|seats|tickets|passengers)$/.exec(name);
    const label = count ? 'number of ' + count[1] : searchKey(key) ? 'search term' : labels.get(name) || name;
    const familiar = rule.type === 'boolean' ? flags.test(label) : nouns.has(label) || units.has(label);
    if (!familiar && (name.length > 40 || !/^[a-z][a-z0-9]*(?: [a-z0-9]+){0,4}$/.test(name) ||
        instruction.test(name) || !['string', 'integer', 'number', 'boolean'].includes(rule.type))) continue;
    result.push({ field, name, familiar, label: familiar ? label : role(name, description, rule.type) });
    if (result.length === 2) break;
  }
  if (result[0]?.label === 'maximum price' && result[1]?.label === 'brand') result.reverse();
  return result;
}

export function followUp(fields, values) {
  const [first, second] = missing(fields, values);
  if (!first) return;
  const { label, field } = first;
  // Only the visible review receives site-provided field names. Keep the
  // spoken question fixed even when a description suggests a familiar role.
  if (!first.familiar || (second && !second.familiar)) {
    const title = item => item.familiar ? item.label : item.name;
    if (second) return { question: 'What values should I use for the two fields shown?',
      display: 'What should I use for ' + title(first) + ' and ' + title(second) + '?' };
    if (field.rule.type === 'boolean') return { question: 'Is the answer yes or no?', display: 'Yes or no for ' + first.name + '?' };
    if (field.rule.enum) return { question: 'Which option should I use?', display: 'Which ' + first.name + '?' };
    return { question: field.rule.type === 'string' ? 'What value should I use?' : 'What number should I use?',
      display: 'What should I use for ' + first.name + '?' };
  }
  if (second && [label, second.label].sort().join(' ') === 'destination origin') {
    return { question: 'Where are you traveling from and to?' };
  }
  if (second) return { question: 'What ' + label + ' and ' + second.label + '?' };
  if (label === 'quantity') return { question: 'How many?' };
  if (label === 'maximum price' || label === 'budget') return { question: 'What’s your ' + label + '?' };
  if (label === 'search term') return { question: 'What should I search for?' };
  if (label.startsWith('number of ')) return { question: 'How many ' + label.slice(10) + '?' };
  if (field.rule.type === 'boolean') return { question: 'Yes or no for ' + flags.exec(label)[1] + '?' };
  return { question: (field.rule.enum ? 'Which ' : 'What ') + label + '?' };
}

const numbers = new Set(('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen ' +
  'sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand point').split(' '));
const unsafe = new Set(("password passcode secret pin token key card credential credentials email phone address login " +
  "cancel stop never not don't instead or then ignore submit run send open click buy order add delete pay show find " +
  "search scroll go change help skip maybe unknown whatever thanks something else anything nothing nevermind unsure " +
  "sorry please why what when who how play hide tell turn close reload confirm reject book negative minus").split(' '));
const fillers = new Set(('and for in of with a the is i my you want yes no true false under below over price dollar dollars ' +
  'from to guest guests people passengers tickets seat seats units items brand quantity today tomorrow weather').split(' '));

function part({ field, name, label }, text, query) {
  const { rule } = field;
  for (const prefix of [name, label]) {
    if (text.toLowerCase().startsWith(prefix + ' ')) {
      text = text.slice(prefix.length + 1).replace(/^(?:is|of) /i, '');
      break;
    }
  }
  if (rule.type === 'boolean') {
    if (/^(yes|true)$/i.test(text)) text = 'true';
    else if (/^(no|false)$/i.test(text)) text = 'false';
    else return;
  } else if (rule.type === 'integer' || rule.type === 'number') {
    if (label === 'maximum price' || label === 'budget') {
      text = text.replace(/^(?:for )?(?:under|below|up to|less than|at most|no more than) /i, '');
    }
    if (/price|budget/.test(label)) text = text.replace(/^\$ */, '').replace(/ (?:dollars?|usd)$/i, '');
    if (units.has(label)) text = text.replace(/^for /i, '').replace(units.get(label), '');
    // parseNumber normally extracts a value from a longer form command.
    // Here the entire remainder must be a number.
    text = text.replace(/(\w)-(?=[a-z])/gi, '$1 ').replace(/hundred and /gi, 'hundred ');
    if (/^[1-9] hundred$/i.test(text)) text = text[0] + '00';
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(text) && (!text.toLowerCase().split(' ').every(word => numbers.has(word)) ||
        /^(point|hundred|thousand)\b| point$/i.test(text))) return;
    const amount = parseNumber(text);
    if (amount === null) return;
    text = String(amount);
  } else {
    if (/^(origin|departure)/.test(label)) text = text.replace(/^from /i, '');
    if (/^(destination|arrival)/.test(label)) text = text.replace(/^to /i, '');
    if (/city|location|destination/.test(label)) text = text.replace(/^in /i, '');
    if (label === 'brand' && text.toLowerCase() === query) return;
    if (rule.enum) {
      // The reply may repeat an existing search term after the exact
      // option. Reject a collision with a longer declared option.
      const option = wordsOf(text);
      const matches = rule.enum.filter(choice => {
        const title = wordsOf(choice);
        return title === option || (query && title + ' ' + query === option) ||
          (label === 'product' && title + 's' === option);
      });
      if (matches.length !== 1) return;
      text = matches[0];
    } else {
      if (label === 'brand' && query && text.toLowerCase().endsWith(' ' + query)) text = text.slice(0, -query.length - 1);
      if (label === 'brand' && text.includes(' ')) return;
      if ([name, label].includes(text.toLowerCase()) || !/^\p{L}[\p{L}'-]{0,20}(?: \p{L}[\p{L}'-]{0,20}){0,2}$/u.test(text) ||
          text.toLowerCase().split(/[- ]/).some(word => numbers.has(word) || fillers.has(word))) return;
    }
  }
  try { return readInput(field, text); } catch { return; }
}

// Try both field orders. Accept only one complete interpretation, including
// a terse reply to just one question. Never overwrite an existing answer.
export function parseReply(fields, values, text) {
  if (typeof text !== 'string' || text.length > 120 || /[@=:;?!\n]/.test(text)) return {};
  const line = text.trim().replace(/’/g, "'").replace(/[.]$/, '').replace(/,? please$/i, '')
    .replace(/,\s*/g, ' and ').replace(/\s+/g, ' ');
  if (!line || opaque(line) || sensitive.test(line) || privateField.test(line) ||
      line.toLowerCase().split(/[^a-z']+/).some(word => unsafe.has(word))) return {};
  const pending = missing(fields, values);
  const query = fields?.find(f => searchKey(f.key) && typeof values[f.key] === 'string' && values[f.key]);
  const subject = query && values[query.key]?.trim().toLowerCase();
  const matches = new Map();
  for (const first of pending) {
    const key = first.field.key;
    const value = part(first, line, subject);
    if (value !== undefined) matches.set(key, { [key]: value });
    const second = pending.find(item => item !== first);
    if (!second) continue;
    for (let i = line.indexOf(' '); i !== -1; i = line.indexOf(' ', i + 1)) {
      const left = part(first, line.slice(0, i), subject);
      if (left === undefined) continue;
      const right = part(second, line.slice(i + 1).replace(/^and /i, ''), subject);
      if (right === undefined) continue;
      const pair = { [key]: left, [second.field.key]: right };
      matches.set(JSON.stringify(pair), pair);
    }
  }
  return matches.size === 1 ? matches.values().next().value : {};
}
