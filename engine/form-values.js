// Turn spoken values into what a field accepts. Pure functions: nothing here
// reads the page, and an unusable value is an error instead of a guess.
import { foldLabel } from './articles.js';

const units = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ordinals = ('zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth ' +
  'fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth').split(' ');
const months = 'january february march april may june july august september october november december'.split(' ');
const colors = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', brown: '#a52a2a', gray: '#808080', grey: '#808080', gold: '#ffd700',
  cyan: '#00ffff', magenta: '#ff00ff', navy: '#000080', teal: '#008080', silver: '#c0c0c0', maroon: '#800000', lime: '#00ff00' };
const same = [['male', 'man', 'boy', 'mail'], ['female', 'woman', 'girl'], ['united states', 'usa', 'us', 'america', 'united states of america'],
  ['united kingdom', 'uk', 'britain', 'great britain', 'england'], ['turkey', 'turkiye'], ['other', 'something else']];

const quotes = /^[\s"“”„«»'‘’`]+|[\s"“”«»'‘’`]+$/g;
export const plain = text => foldLabel(text).normalize('NFKD').replace(/\p{M}/gu, '').replace(/&/g, ' and ')
  .replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
const pad = (n, size = 2) => String(n).padStart(size, '0');

export function tidy(text, keepEnd = false) {
  let value = text.replace(/\s+/g, ' ').replace(/^(?:\s*[,.:;…-]+(?=\s))+/, '').replace(quotes, '');
  if (!keepEnd) value = value.replace(/[.,;:!?…]+$/, '').replace(quotes, '');
  return value;
}

// Add up runs of number words. “thirty first” is 31, “two thousand twenty
// seven” and the spoken year “twenty twenty seven” are both 2027.
function numbers(text) {
  const out = [];
  let run = null;
  const flush = () => { if (run) out.push(String(run.sum + run.value)); run = null; };
  for (const word of text.toLowerCase().replace(/(\p{L})-(?=\p{L})/gu, '$1 ').split(/\s+/)) {
    const bare = word.replace(/[,.]+$/, '');
    let n = units.indexOf(bare), size = n >= 0 && n < 10 ? 1 : 2, last = false;
    if (n < 0 && (n = tens.indexOf(bare)) > 1) { n *= 10; size = 10; }
    else if (n < 0 && (n = ordinals.indexOf(bare)) > 0) { last = true; size = n < 10 ? 1 : 2; }
    else if (n < 0 && bare === 'thirtieth') { n = 30; last = true; size = 2; }
    if (n > 0 || bare === 'zero') {
      if (run && size === 1 && run.open && n) run.value += n;
      else if (run && run.value >= 100 && !run.open && run.value % 100 === 0 && size !== 1) { run.value += n; }
      else if (run && run.sum && !run.value) run.value = n;
      else if (run && run.value >= 10 && run.value < 100 && size !== 1 && !run.sum) run.sum = run.value * 100, run.value = n;
      else { flush(); run = { sum: 0, value: n }; }
      run.open = size === 10;
      if (last) flush();
    } else if (run && bare === 'hundred') { run.value *= 100; run.open = false; }
    else if (run && bare === 'thousand') { run.sum = (run.sum + run.value) * 1000; run.value = 0; run.open = false; }
    else if (run && bare === 'and' && (run.sum || run.value >= 100)) continue;
    else { flush(); out.push(word); }
  }
  flush();
  return out.join(' ');
}

export function parseNumber(text) {
  const value = numbers(text).replace(/\bminus (?=\d)/, '-').replace(/(\d) point (\d)/, '$1.$2').replace(/(\d),(?=\d{3}\b)/g, '$1');
  const found = value.match(/-?\d+(?:\.\d+)?/g);
  return found?.length === 1 ? Number(found[0]) : null;
}

function valid(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? { year, month, day } : null;
}

// Month names are unambiguous. For 3/4/2027 follow the order the page uses.
export function parseDate(text, { dayFirst = false, today = new Date() } = {}) {
  const value = numbers(text.replace(/\bof\b|\bthe\b/gi, ' ')).toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, '$1').trim();
  const relative = { yesterday: -1, today: 0, tomorrow: 1 }[value.replace(/[.,]+$/, '')];
  if (relative !== undefined) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + relative);
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
  }
  const iso = value.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) return valid(+iso[1], +iso[2], +iso[3]);
  const word = value.match(/\p{L}{3,}/gu)?.find(w => months.some(m => m === w || w.length < 5 && m.startsWith(w.slice(0, 3)) && m.startsWith(w.replace('sept', 'sep'))));
  const parts = (value.match(/\d+/g) || []).map(Number);
  if (word) {
    const month = months.findIndex(m => m.startsWith(word.slice(0, 3))) + 1;
    if (!parts.length || parts.length > 2) return null;
    const [day, year = today.getFullYear()] = parts[0] > 31 ? [parts[1], parts[0]] : parts;
    return day ? valid(year < 100 ? 2000 + year : year, month, day) : null;
  }
  const slash = value.match(/\b(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})\b/);
  if (!slash) return null;
  let [, a, b, year] = slash.map(Number);
  if (year < 100) year += 2000;
  if (a > 12 || b <= 12 && dayFirst) [a, b] = [b, a];
  return valid(year, a, b);
}

// A scripted date box is an ordinary text input. Use its own hint first,
// then the page's language. Bootstrap and jQuery pickers default to US order.
export function dateText({ year, month, day }, { format, dayFirst } = {}) {
  const hint = format?.toLowerCase().match(/[dmy]+(?:[^a-z\d][dmy]+){2}/)?.[0];
  return (hint || (dayFirst ? 'dd/mm/yyyy' : 'mm/dd/yyyy'))
    .replace(/y+/, run => run.length === 2 ? pad(year % 100) : String(year))
    .replace(/m+/, run => run.length === 1 ? month : pad(month)).replace(/d+/, run => run.length === 1 ? day : pad(day));
}

export function parseTime(text) {
  const value = numbers(text).toLowerCase().replace(/\./g, '');
  if (/\bnoon\b/.test(value)) return '12:00';
  if (/\bmidnight\b/.test(value)) return '00:00';
  const m = value.match(/\b(\d{1,2})(?:[: ](\d{2}))?\s*(am|pm|a m|p m)?\b/);
  if (!m) return null;
  let hour = +m[1];
  const minute = +(m[2] || 0), half = m[3]?.[0];
  if (half && (hour < 1 || hour > 12)) return null;
  if (half) hour = hour % 12 + (half === 'p' ? 12 : 0);
  return hour < 24 && minute < 60 ? pad(hour) + ':' + pad(minute) : null;
}

const symbols = [[/\s+(?:at|@)\s+/g, '@'], [/\s+(?:dot|period|point)\s+/g, '.'], [/\s*\bunderscore\b\s*/g, '_'],
  [/\s*\b(?:dash|hyphen|minus)\b\s*/g, '-'], [/\s*\bplus\b\s*/g, '+'], [/\s*\b(?:forward )?slash\b\s*/g, '/']];
const spoken = text => symbols.reduce((value, [from, to]) => value.replace(from, to), ' ' + text.toLowerCase() + ' ').replace(/\s+/g, '');

// Keep a dictated number's own grouping. Only number words need rewriting.
function phone(text) {
  const value = text.toLowerCase().replace(/,\s*/g, ' ').replace(/\bplus\b\s*/g, '+').replace(/\b(double|triple) (\w+)/g,
    (_, times, digit) => Array(times === 'double' ? 2 : 3).fill(digit).join(' '));
  let words = false;
  const out = value.split(/\s+/).map(word => {
    const n = ['oh', 'o'].includes(word) ? 0 : units.indexOf(word);
    if (n < 0 || n > 9) return word;
    words = true;
    return n;
  }).join(words ? '' : ' ').trim();
  return /\d/.test(out) && /^[\d\s()+.\-/#*]+$/.test(out) ? out : null;
}

function synonyms(text) {
  return same.find(group => group.includes(text)) || [text];
}

// Whole words only. “male” must never select “female”.
export function matchOption(value, options) {
  const wanted = plain(value).replace(/^(?:an?|the|option) /, '').replace(/ option$/, '');
  if (!wanted) return [];
  const number = plain(numbers(wanted));
  const keys = new Set([...synonyms(wanted), wanted, number]);
  const rows = options.map((option, index) => ({ index, names: [plain(option.label), plain(numbers(plain(option.label))),
    ...option.value ? [plain(option.value)] : []] })).filter(row => !options[row.index].blank);
  for (const test of [row => keys.has(row.names[0]), row => row.names.some(name => keys.has(name)),
    row => (' ' + row.names[0] + ' ').includes(' ' + wanted + ' '),
    row => row.names[0].length > 2 && (' ' + wanted + ' ').includes(' ' + row.names[0] + ' ')]) {
    const hits = rows.filter(test);
    if (hits.length) return hits.map(row => row.index);
  }
  return [];
}

const yes = /^(?:yes|yeah|on|true|checked|ticked|selected|enabled|agree|accept)$/;
const no = /^(?:no|nope|off|false|unchecked|unticked|empty|disabled|not checked)$/;

// Returns { value }, { checked }, { options } or { error }. `missing` asks the
// caller to try the meaning of the choices before giving up.
export function coerce(field, raw, { voice = false, today } = {}) {
  const value = tidy(raw, field.multiline && /\s\S+\s/.test(raw.trim()));
  if (!value) return { error: 'I didn’t catch a value' };
  const { kind } = field;
  const wanted = { dayFirst: field.dayFirst, today };
  if (kind === 'checkbox') {
    const word = plain(value);
    return yes.test(word) ? { checked: true } : no.test(word) ? { checked: false } : { error: 'Say “check” or “uncheck”' };
  }
  if (['select', 'radio', 'checks'].includes(kind)) {
    const whole = matchOption(value, field.options);
    if (whole.length === 1) return { options: whole };
    if (field.multiple) {
      const parts = value.split(/\s*(?:,|\band\b|\bplus\b)\s*/i).filter(Boolean);
      const found = parts.map(part => matchOption(part, field.options));
      if (parts.length > 1 && found.every(hit => hit.length === 1)) return { options: [...new Set(found.flat())] };
    }
    return whole.length ? { error: 'More than one choice matches', ambiguous: whole } : { error: 'No matching choice', missing: true };
  }
  if (kind === 'list') {
    const hit = matchOption(value, field.options);
    return { value: hit.length === 1 ? field.options[hit[0]].label : value };
  }
  if (kind === 'date' || kind === 'datedText') {
    const date = parseDate(value, wanted);
    if (!date) return { error: 'That isn’t a date I understand' };
    return { value: kind === 'date' ? [date.year, pad(date.month), pad(date.day)].join('-') : dateText(date, field) };
  }
  if (kind === 'month') {
    const date = parseDate('1 ' + value, wanted) || parseDate(value, wanted);
    return date ? { value: date.year + '-' + pad(date.month) } : { error: 'That isn’t a month I understand' };
  }
  if (kind === 'datetime') {
    const [day, clock] = value.split(/\s+at\s+|,?\s+(?=\d{1,2}(?::\d\d)?\s*[ap]\.?m)/i);
    const date = parseDate(day, wanted), time = clock && parseTime(clock);
    return date && time ? { value: [date.year, pad(date.month), pad(date.day)].join('-') + 'T' + time }
      : { error: 'I need a date and a time' };
  }
  if (kind === 'time') {
    const time = parseTime(value);
    return time ? { value: time } : { error: 'That isn’t a time I understand' };
  }
  if (kind === 'number' || kind === 'range') {
    const number = parseNumber(value);
    if (number === null) return { error: 'That isn’t a number' };
    if (field.min !== undefined && number < field.min || field.max !== undefined && number > field.max) {
      return { error: 'The number has to be ' + (field.min === undefined ? 'at most ' + field.max
        : field.max === undefined ? 'at least ' + field.min : 'between ' + field.min + ' and ' + field.max) };
    }
    return { value: String(number) };
  }
  if (kind === 'color') {
    const color = colors[plain(value)] || value.toLowerCase().replace(/\s/g, '').match(/^#?([\da-f]{6})$/)?.[1].replace(/^/, '#');
    return color ? { value: color } : { error: 'I don’t know that color' };
  }
  if (kind === 'email') {
    const email = spoken(value);
    return /^[^@\s]+@[^@\s]+\.[^@\s.]+$/.test(email) ? { value: email } : { error: 'That doesn’t look like an email address' };
  }
  if (kind === 'url') {
    const url = spoken(value);
    if (!/^[^\s]+\.[^\s]+$/.test(url)) return { error: 'That doesn’t look like a web address' };
    return { value: /^[a-z]+:\/\//.test(url) ? url : 'https://' + url };
  }
  if (kind === 'tel') {
    const number = phone(value);
    return number ? { value: number } : { error: 'That doesn’t look like a phone number' };
  }
  if (field.username) return { value: value.replace(/\s+/g, '') };
  if (voice && field.person && value === value.toLowerCase()) {
    return { value: value.replace(/(^|[\s-])\p{L}/gu, letter => letter.toUpperCase()) };
  }
  return { value };
}
