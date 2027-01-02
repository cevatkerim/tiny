// Understand form commands in languages other than English. Each language
// supplies words in form-words.js. Word order is not assumed: a verb may open
// or close the sentence, and a field may come before or after its value.
import { foldLetter } from './fold.js';
import { matchOption, plain } from './form-values.js';
import { formWords, topics } from './form-words.js';
import { asksToFind } from './phrases.js';

const kinds = ['text', 'date', 'drop', 'box', 'radio', 'field'];
const orders = ['next', 'prev', 'this', 'last'];
const nth = ['first', 'second', 'third', 'fourth', 'fifth'];
const english = { text: 'text field', date: 'date field', drop: 'dropdown', box: 'checkbox', radio: 'radio', field: 'field', prev: 'previous' };
const verbs = ['focus', 'go', 'untick', 'tick', 'wipe', 'pick', 'put'];
// These close a sentence with the verb, so a new command starts after it.
const verbLast = new Set(['tr', 'az', 'hi', 'ur', 'bn', 'fa', 'ja', 'ko', 'hu']);
// “to”, “in”, “as”: enough next to a verb, but too common to signal a command.
const weak = new Set(('a como por con para com su come à en sur comme avec auf mit als zu op naar met till som med til på la ca cu în na jako ako ' +
  'σε ως με на като с kao kot како как як ke dengan sebagai thành bằng إلى على ب به را رو को में पर के_लिए के_रूप_में से की_जगह میں پر کے_لیے کے_طور_پر سے کو ' +
  'থেকে এ তে হিসেবে হিসাবে 中 里 裡 上 里面 裡面 入面 嗰度 度 填 写 寫 叫 做 を に から で へ の中から 에는 에서 에 을 를 의 으로 로 olarak kimi az ez').split(' ').map(w => fold(w.replace(/_/g, ' ')).text));
// Helper verbs that say little without a field: “do”, “make”.
const vague = /^(?:yap|et|koy|ayarla|करो|करें|कर दो|کرو|کریں|کر دو|করো|(?:으)?로 .*|cambia|change|muda|mude|endre|ændr)$/;
const openers = /^[\s,.،、，。:;!?¿¡"'“”„«»「」-]+/;
const closers = /[\s,.،、，。:;!?؟！？।۔…"'“”„«»「」]+$/;

// Fold for comparison and remember where every letter came from, because a
// value must keep the visitor's own letters.
function fold(source) {
  const original = source.normalize();
  let text = '';
  const at = [];
  let index = 0;
  for (const letter of original) {
    const folded = foldLetter(letter);
    for (let i = 0; i < folded.length; i++) at.push(index);
    text += folded;
    index += letter.length;
  }
  at.push(original.length);
  return { original, text, at };
}

// Everything but spaces and punctuation. Much faster to compile than \p{L}.
const gaps = '\\s!-\\/:-@\\[-`{-¿×÷\\u2000-\\u206f\\u3000-\\u303f،؛؟۔।॥\\uff01-\\uff0f\\uff1a-\\uff20';
const letter = `[^${gaps}]`, ending = `[^${gaps}\\d]`;
const compiled = new Map();
function profile(language) {
  const [base] = String(language || '').toLowerCase().split(/[-_]/);
  if (!Object.hasOwn(formWords, base)) return null;
  if (compiled.has(base)) return compiled.get(base);
  const source = formWords[base], { joined } = source;
  const start = joined ? '' : `(?<!${letter})`, stop = joined ? '' : `(?!${letter})`;
  const word = entry => fold(entry).text.replace(/\((?!\?)/g, '(?:').replace(/-/g, '[\\s-]?').replace(/\bdropdown/g, 'drop[\\s-]?down').replace(/\*/g, ending + '{0,6}').replace(/ (?!\?)/g, '[\\s-]+');
  // Check the word boundary once for a whole list, since each check is slow to
  // compile. An elided “l'” and a Hebrew prefix run into the next word.
  const bounded = list => {
    const open = list.filter(w => /^'/.test(w)), ahead = list.filter(w => /'$|\s[בל]$/.test(w)), whole = list.filter(w => !open.includes(w) && !ahead.includes(w));
    const group = (words, a, b) => words.length ? [a + '(?:' + words.map(word).join('|') + ')' + b] : [];
    return '(?:' + [...group(whole, start, stop), ...group(ahead, start, ''), ...group(open, '', stop)].join('|') + ')';
  };
  // Longest first, so “date field” wins over “date”. Patterns keep their order.
  const any = value => !value ? '(?!)' : bounded(/[([]/.test(value) ? splitTop(value) : value.split(/[|/]/).sort((a, b) => b.length - a.length));
  const p = { base, possessive: source.possessive && any(source.possessive), joined: !!joined, bare: !!source.bare, final: verbLast.has(base), endings: source.endings || 0, prefixes: source.prefixes,
    glued: source.glued || '', start, stop };
  for (const key of ['so', 'not', ...kinds, ...orders, 'focus', 'go', 'put', 'pick', 'tick', 'untick', 'wipe', 'say', 'in', 'end', 'and', 'my',
    'called', 'am', 'born', 'live', 'work', 'years', 'male', 'female', 'other', 'yes', 'no', 'at', 'dot', 'is']) p[key] = any(source[key]);
  p.strong = any(source.is.split('|').filter((w, i) => !i && !source.bare || !weak.has(fold(w).text)).join('|'));
  p.nth = source.nth.split('|').map(any);
  p.order = '(?:' + [...p.nth, ...orders.map(o => p[o])].join('|') + ')';
  // Polish “to” is both “this” and “is”. After a noun it means “is”.
  const links = new Set(source.is.split('|'));
  p.trailing = '(?:' + [...p.nth, p.next, p.prev, p.last, any(source.this.split('|').filter(w => !links.has(w)).join('|'))].join('|') + ')';
  p.kind = '(?:' + kinds.map(k => p[k]).join('|') + ')';
  p.after = Object.fromEntries(Object.entries(source.after || {}).map(([key, value]) => [key, any(value)]));
  p.fill = start + '(?:' + source.fill.split('\\p{L}').map(part => fold(part).text).join('\\p{L}') + ')' + stop;
  p.names = new Map(source.names.split(';').map((row, i) => [topics[i], row.split('|').map(plain).filter(Boolean)]));
  p.digits = source.digits.split('|').map(any);
  p.stems = source.digits.split('|').map(row => start + '(?:' + row.split('/').map(word).join('|') + ')');
  p.days = source.days.split('|').map(any);
  const gap = joined ? '\\s*' : '\\s+';
  p.gap = gap;
  p.pre = `(?:(?:${p.in}|${p.my})\\s*)*`;
  // “Viestikenttä”, “Nachrichtenfeld”: a label and its noun in one word.
  p.compound = ['fi', 'hu', 'de', 'nl', 'sv', 'da', 'no'].includes(base);
  p.tail = `(?:${source.field.split('|').map(word).join('|')})${stop}`;
  p.space = base === 'th' ? '|\\s' : ''; // Thai writes a space between phrases.
  // Command words that speech recognition may get a letter wrong in.
  const spoken = [...kinds, 'next', 'prev', 'last', 'nth', 'focus', 'put', 'pick', 'tick', 'wipe', 'say'].map(key => source[key]).filter(row => !/[([]/.test(row)).join('|');
  p.vocabulary = [...new Set(fold(spoken).text.replace(/\*/g, '').split(/[|/\s]+/))].filter(w => w.length > 3);
  // Words that are already right, such as “gehe”, never turn into “gebe”.
  p.common = new Set(Object.entries(source).filter(([key, row]) => typeof row === 'string' && !['fill', 'names'].includes(key) && !/[([]/.test(row))
    .flatMap(([, row]) => fold(row).text.replace(/\*/g, '').split(/[|/\s]+/)));
  compiled.set(base, p);
  return p;
}
function splitTop(text) {
  const parts = [''];
  let depth = 0;
  for (const c of text) {
    if ('(['.includes(c)) depth++;
    if (')]'.includes(c)) depth--;
    if (c === '|' && !depth) parts.push('');
    else parts[parts.length - 1] += c;
  }
  return parts;
}
const regex = new Map();
const re = (source, flags = 'u') => {
  const key = flags + source;
  if (!regex.has(key)) {
    if (regex.size > 600) regex.clear();
    regex.set(key, new RegExp(source, flags));
  }
  const r = regex.get(key);
  r.lastIndex = 0;
  return r;
};

export const knowsForms = language => !!profile(language);
// Words this language uses for each kind of field, added to the English ones.
export const fieldNames = language => profile(language)?.names;

// “Nachricht nicht ändern” and “संदेश हैलो मत लिखो” refuse a change. A clear
// “is” before the value, as in “Nachricht ist Nicht da”, makes it a value.
const suffixes = /(?:지 ?마(?:세요|요)?|지 ?말아(?: ?(?:줘|주세요))?|ないで(?:ください|下さい)?)$/;
function refuses(step, p, raw, before) {
  if (step.op !== 'set' || step.from === undefined || /^["'“„«「]/.test(raw.trim())) return false;
  let value = fold(raw).text.trim().replace(openers, '').replace(/[\s.,!?。！？،।۔]+$/, '');
  value = value.slice(opening(value, p));
  if (suffixes.test(value) || p.final && re(`${p.not}$`).test(value) && !(step.linked && re(`^${p.not}$`).test(value))) return true;
  return re(`^${p.not}`).test(value) && (!step.linked || /(?:soll|muss|darf|moet|mag|ska|skal|ma)\s*$/.test(before));
}

const opening = (text, p) => text.match(re(`^(?:${p.so}[\\s,.،、，。:;!?]*)+`))?.[0].length || 0;

export function localMayBeForm(text, language) {
  const p = profile(language);
  if (!p) return false;
  const folded = fold(text.trim()).text;
  if (re(`^${p.not}`).test(folded.replace(openers, ''))) return false;
  if (/[:=：]/.test(folded) || p.bare && (p.joined || /\S\s+\S/.test(folded))) return true;
  return re([p.fill, p.kind, ...verbs.map(v => p[v]), p.say, p.strong, p.my, p.called, p.am, p.born, p.live, p.work, ...Object.values(p.after)].join('|')).test(folded);
}

export function localContinues(text, language) {
  const p = profile(language);
  if (!p) return false;
  const folded = fold(text).text.replace(closers, '');
  return re(`${p.fill}|${p.focus}|${p.say}|${p.kind}$`).test(folded);
}

// Names for the fields on this page, as patterns. `names(field)` lists a
// field's own label and its common equivalents.
function labelPatterns(fields, names, p) {
  const all = new Map();
  for (const field of fields) for (const name of names(field)) if (name.length > (p.joined ? 0 : 1)) all.set(name, field);
  return [...all.keys()].sort((a, b) => b.length - a.length).map(name => {
    const source = text => text.replace(/[+#]/g, '\\$&').replace(/ /g, p.joined ? `[${gaps}]*` : `[${gaps}]+`);
    // “soyadım”, “сообщения”: allow a case ending on a label of some length.
    const inflected = p.endings && name.length > 3 && !/[\d+#]$/.test(name) ? `|${source(/[aeiouyаеиоуяюыіьöü]$/.test(name) && name.length > 4 ? name.slice(0, -1) : name)}'?${ending}{0,${p.endings}}` : '';
    return { name, squashed: name.replace(/ /g, ''), source: `(?:${source(name)}${inflected})` };
  });
}

function reader(fields, names, p) {
  const patterns = labelPatterns(fields, names, p);
  const glue = [p.glued, ...(p.prefixes ? p.prefixes.split('|') : [])].filter(Boolean).join('|');
  const prefix = p.start + (glue ? `(?:${glue})?` : '');
  const label = patterns.length ? `${prefix}(?:${patterns.map(x => x.source).join('|')})${p.stop}` : '(?!)';
  const mine = `(?:\\s*${p.my})?`;
  const compound = p.compound && patterns.length ? `|${p.start}(?:${patterns.map(x => x.source).join('|')})(?:e?[ns])?${p.tail}` : '';
  const target = `${p.pre}(?:${p.order}\\s*${p.kind}|${p.kind}\\s*${p.trailing}${compound}|(?:${p.kind}\\s*(?:${p.in}\\s*)?)?["'“„«「]?${label}["'”“»」]?(?:${mine}|\\s*${p.in})(?:\\s*${p.kind})?|${p.order}|${p.kind})`;
  const named = text => {
    const letters = text.replace(re(`[${gaps}]`, 'gu'), '');
    // Cheap checks first. Most names don't even share a beginning.
    return patterns.find(x => x.squashed === letters)?.name || patterns.find(x =>
      (glue || letters.startsWith(x.squashed.slice(0, 3))) && re(`^${prefix}${x.source}$`).test(text))?.name;
  };
  // What a phrase points at: a label on the page, or a position such as “next”.
  function identify(phrase) {
    const pre = phrase.match(re(`^${p.pre}`))[0];
    const rest = phrase.trim().replace(closers, '').replace(openers, '');
    const whole = phrase.slice(pre.length).replace(closers, '').replace(openers, '');
    const inside = !!pre && re(p.in).test(pre), own = re(p.my).test(phrase);
    for (const text of [rest, whole]) { const name = named(text); if (name) return { target: name, inside, own, kind: false }; }
    // Without accents a preposition can look like a noun: Vietnamese “ở” and “ô”.
    for (const body of new Set([whole, rest.replace(re(`^(?:${p.in}|${p.my})\\s*`), ''), rest])) {
      const order = orders.find(o => re(`^${p[o]}|${p[o]}$`).test(body)) || nth[p.nth.findIndex(n => re(`^${n}|${n}$`).test(body))];
      const kind = kinds.find(k => re(`^(?:${p.order}\\s*)?${p[k]}(?:\\s*${p.order})?$`).test(body));
      if (order && (kind || re(`^${p.order}$`).test(body))) return { where: { order: english[order] || order, noun: kind ? english[kind] : '' }, target: '', inside, own, kind: !!kind, alone: !kind };
      if (kind) return { where: { order: 'only', noun: english[kind] }, target: '', inside, own, kind: true, only: true };
      const bare = body.replace(re(`^${p.kind}\\s*(?:${p.in}\\s*)?|\\s*${p.kind}$|\\s*${p.my}$|\\s*${p.in}$`, 'gu'), '').replace(closers, '').replace(openers, '')
        .replace(re(`\\s*(?:${p.in}|${p.my})$`), '');
      const name = bare !== body && named(bare);
      if (name) return { target: name, inside, own, kind: re(p.kind).test(body) };
      const joint = p.compound && patterns.find(x => re(`^${x.source}(?:e?[ns])?${p.tail}$`).test(body))?.name;
      if (joint) return { target: joint, inside, own, kind: true };
    }
    return null;
  }
  return { target, identify, label };
}

// Edits between two words, up to a limit.
function differs(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    if (Math.min(...next) > limit) return limit + 1;
    row = next;
  }
  return row.at(-1);
}
// Read “felt” as “fält” and “victa” as “dicta”. This only helps to find the
// command: values are still cut from what was heard.
function mended({ original, text, at }, common, vocabulary) {
  let result = '', places = [], last = 0;
  const known = new Set(vocabulary);
  for (const m of text.matchAll(re(`${ending}{4,}`, 'gu'))) {
    if (known.has(m[0]) || common.has(m[0])) continue;
    const limit = m[0].length > 7 ? 2 : 1;
    let best, least = limit + 1;
    for (const word of vocabulary) {
      const n = differs(m[0], word, limit);
      if (n < least) { best = word; least = n; }
    }
    if (!best) continue;
    result += text.slice(last, m.index) + best;
    places.push(...at.slice(last, m.index), ...Array(best.length).fill(at[m.index]));
    last = m.index + m[0].length;
  }
  return { original, text: result + text.slice(last), at: [...places, ...at.slice(last)] };
}

// Break a command into steps, like parseForm() does for English. `active`
// means a field is focused, so a label with a value is clearly about the form.
export function parseLocalForm(input, fields, language, { names, active = false, choices, mend = false }) {
  const p = profile(language);
  if (!p) return null;
  const heard = fold(input.trim());
  const { original, text: all, at } = mend && !p.joined ? mended(heard, p.common, [...new Set([...p.vocabulary, ...fields.flatMap(names).flatMap(name => name.split(' ')).filter(w => w.length > 4)])]) : heard;
  const slice = (from, to) => original.slice(at[from], at[Math.max(from, to)]);
  let begin = all.match(openers)?.[0].length || 0;
  if (re(`^${p.not}`).test(all.slice(begin + opening(all.slice(begin), p)))) return null;
  const filler = all.slice(begin).match(re(`^(?:${p.so}[\\s,.،、，。:;!?]*)*${p.fill}[\\s,.،、，。:;!?…-]*`));
  const filling = !!filler;
  begin += filler ? filler[0].length : 0;
  const steps = [];
  if (begin >= all.length) return filling ? { steps, filling, sure: true } : null;
  const { target: T, identify, label } = reader(fields, names, p);

  let end = all.length, dictated, doubtful = false;
  const say = all.slice(begin).match(re(`(?:^|[.,;:!?…。，、،۔।]\\s*|${p.and}\\s*|${p.kind}\\s*|${label}\\s*${p.space})(${p.say})[\\s:,.…،、，。：-]*`));
  if (say && begin + say.index + say[0].length < all.length) {
    const open = begin + say.index + say[0].length;
    end = begin + say.index + say[0].lastIndexOf(say[1]);
    dictated = { op: 'append', target: 'this field', raw: slice(open, all.length), explicit: true };
  }

  // Sentences first, then commands that follow a comma, “and” or a final verb.
  const clauses = [];
  const body = all.slice(0, end);
  const verb = '(?:' + verbs.map(v => p[v]).join('|') + ')';
  const cut = re(`[.!?;…]+(?=\\s|$)|[。！？；।۔؟]+|\\n+|${p.final ? `(?<=${verb})(?:\\s*[,،、，]\\s*(?:${p.and}\\s*)?|\\s*${p.and}\\s*)(?=\\S)`
    : `(?:\\s*[,،、，]\\s*(?:${p.and}\\s*)?|\\s*${p.and}\\s*)(?=${verb})`}`, 'gu');
  cut.lastIndex = begin;
  let from = begin;
  for (const m of body.matchAll(cut)) {
    if (m.index < from) continue;
    // “31. Januar” is a date, not the end of a sentence.
    if (m[0] === '.' && /\d$/.test(body.slice(0, m.index)) && /^\s*\p{Ll}/u.test(slice(m.index + 1, body.length))) continue;
    if (m[0] === '.' && /\d$/.test(body.slice(0, m.index)) && monthNames(p).some(([name]) => body.slice(m.index + 1).trimStart().startsWith(name))) continue;
    const before = body.slice(from, m.index);
    if (!p.final && !/[.!?;…。！？；।۔؟\n]/.test(m[0]) && re(`^\\s*${T}\\s*$`).test(before)) continue; // “In the first dropdown, select two.”
    clauses.push([from, m.index]);
    from = m.index + m[0].length;
  }
  clauses.push([from, end]);

  const trim = (a, b) => {
    a += all.slice(a, b).match(/^[\s,.،、，。:;：=–—-]+/)?.[0].length || 0;
    b -= all.slice(a, b).match(/[\s,.،、，。:;：]+$/)?.[0].length || 0;
    return [a, b];
  };
  const dropEnd = (a, b, source) => {
    const hit = all.slice(a, b).match(re(`${source}\\s*$`));
    return hit && hit.index > 0 ? [a, a + hit.index, true] : [a, b, false];
  };
  const dropStart = (a, b, source) => {
    const hit = all.slice(a, b).match(re(`^\\s*${source}\\s*`));
    return hit && hit[0].length < b - a ? [a + hit[0].length, b, true] : [a, b, false];
  };
  const at0 = (a, b) => all.slice(a, b).match(re(`^\\s*${T}`));
  const at1 = (a, b) => all.slice(a, b).match(re(`${T}\\s*$`));

  // “select two from the first dropdown”, in any order of its three parts.
  function assignment(op, a, b, direct) {
    [a, b] = trim(a, b);
    const first = at0(a, b), last = at1(a, b);
    const options = [];
    for (const [hit, side] of [[first, 0], [last, 1]]) {
      if (!hit || hit[0].trim().length >= (b - a)) continue;
      const found = identify(hit[0].trim());
      if (!found) continue;
      let [x, y] = side ? [a, a + hit.index] : [a + hit[0].length, b], linked = false;
      if (!side) { [x, y] = trim(x, y); [x, y, linked] = dropStart(x, y, p.is); }
      else { [x, y] = trim(x, y); [x, y] = dropEnd(x, y, `(?:${p.in}|${p.my})`); }
      [x, y] = trim(x, y);
      if (y <= x || (found.only || found.alone) && !found.inside && !linked) continue;
      options.push({ found, x, y, score: (linked ? 2 : 0) + (found.inside ? 2 : 0) + (found.only ? 0 : 1) + (side ? 0 : 0.5) });
    }
    options.sort((m, n) => n.score - m.score);
    const best = options[0];
    if (best) return [{ op: 'set', ...best.found, from: best.x, to: best.y, known: true, explicit: true }];
    if (op === 'pick') return b > a && [{ op: 'choose', raw: slice(a, b) }];
    return direct && active && !mend && b > a && [{ op: 'set', target: 'this field', from: a, to: b, known: true, explicit: true }];
  }

  function command(a, b) {
    const text = all.slice(a, b);
    for (const name of verbs) {
      for (const side of p.final ? [1, 0] : [0, 1]) {
        let hit = text.match(re(side ? `\\s*${p[name]}$` : `^${p[name]}\\s*`));
        if (!hit || hit[0].length >= text.length) continue;
        let [x, y] = side ? [a, a + hit.index] : [a + hit[0].length, b];
        if (!side && !p.bare) [x, y] = dropEnd(x, y, p.end);
        [x, y] = trim(x, y);
        const region = all.slice(x, y), found = y > x && re(`^${T}$`).test(region) && identify(region);
        if (name === 'focus' || name === 'go') {
          if (found && (name === 'focus' || found.kind || found.alone)) return [{ op: 'focus', ...found, known: true, explicit: true }];
          if (name === 'focus' && y > x && region.length < 60 && !/[,.:]/.test(region)) return [{ op: 'focus', target: loosen(region, x, y), explicit: re(p.kind).test(region) }];
        } else if (name === 'tick' || name === 'untick') {
          if (y > x) return [{ op: 'check', checked: name === 'tick', ...(found || { target: slice(x, y) }), known: !!found }];
        } else if (name === 'wipe') { if (found) return [{ op: 'clear', ...found, known: true, explicit: true }]; }
        else {
          const result = assignment(name, x, y, !vague.test(hit[0].trim()));
          if (result) return result;
        }
      }
    }
    // “In the first dropdown select two”, “在第一个下拉菜单中选择二”.
    const first = at0(a, b);
    if (first) {
      const found = identify(first[0].trim());
      const rest = all.slice(a + first[0].length, b).match(re(`^[\\s,،、，]*(?:${p.is})?[\\s,،、，]*(?:${p.put}|${p.pick})\\s*`));
      const from = a + first[0].length + (rest?.[0].length || 0);
      const [, to] = p.bare ? [0, b] : dropEnd(from, b, p.end);
      if (found && rest && from < b && !(p.final && !found.inside)) return [{ op: 'set', ...found, from, to, known: true, explicit: true }];
      if (found && found.kind && first[0].trim().length === b - a && !(found.only && !found.inside)) return [{ op: 'focus', ...found, known: true, explicit: true }];
    }
  }
  const loosen = (region, x, y) => {
    const [a, b] = dropEnd(...dropStart(x, y, `(?:${p.pre}(?:${p.kind}\\s*)?)`).slice(0, 2), p.kind);
    return slice(a, b).trim() || slice(x, y);
  };

  // “First name is Kerim, last name is Ryan, my phone number 456 55 00”.
  function runs(a, b) {
    const text = all.slice(a, b), found = [];
    const self = ['called', 'born', 'live', 'work', 'am'];
    const edge = `(?:^${p.space}|[,،、，:;]\\s*|${p.and}\\s*${p.glued ? `|(?<!${letter})${p.glued}` : ''})`;
    for (let i = 0; i < text.length;) {
      const inside = i && re(letter).test(text[i - 1]) && re(letter).test(text[i]);
      if (!p.joined && inside && !(p.glued && re(`(?<!${letter})${p.glued}$`).test(text.slice(0, i)))) { i++; continue; }
      const rest = text.slice(i), m = rest.match(re(`^${T}`));
      const before = text.slice(0, i);
      const open = re(`${edge}$`).test(before) || p.joined && !i;
      const hit = m && m[0].trim() && identify(m[0].trim());
      if (hit) {
        const tail = rest.slice(m[0].length);
        const link = tail.match(re(`^\\s*(?:[:=：–—]|-(?=\\s)|[,،、，]?\\s*${p.strong})\\s*`)) || (open && tail.match(re(`^\\s*${p.is}\\s*`)));
        const strong = link && re(`^\\s*(?:[:=：–—-]|[,،、，]?\\s*${p.strong})`).test(link[0]);
        const short = p.joined && hit.target?.length === 1;
        // “Adım Kerim”: the label itself says “my”. “Adım adım” is “step by step”.
        const own = (hit.own || open && !mend && p.possessive && re(`^${p.possessive}$`).test(m[0].trim()) && !tail.trim().startsWith(m[0].trim())) && !hit.where;
        if ((open || strong && !p.joined || own) && !(short && !(open && link)) && !((hit.only || hit.alone) && !strong && !open) && (tail.trim() || link)) {
          found.push({ ...hit, at: i, value: i + m[0].length + (link ? link[0].length : 0), linked: !!strong, own });
          i = found.at(-1).value;
          continue;
        }
      }
      if (open) {
        const kind = self.find(k => re(`^${p[k]}`).test(rest));
        if (kind) {
          const size = rest.match(re(`^${p[kind]}\\s*`))[0].length;
          if (size < rest.length) { found.push({ self: kind, at: i, value: i + size }); i += size; continue; }
        }
      }
      i++;
    }
    // “35 yaşındayım”, “35歳です”: an age needs no “I am”.
    if (!found.length && re(`^\\d{1,3}\\s*${p.years}$`).test(text)) return [{ op: 'self', self: 'am', from: a, to: b, known: true }];
    // “… és férfi vagyok”: the last part says it with the verb at the end.
    if (found.length && !found.at(-1).self) for (const [kind, source] of Object.entries(p.after)) {
      const from = found.at(-1).value;
      const hit = text.slice(from).match(re(`(?:[,،、，]\\s*|\\s*${p.and}\\s*)([^,،、，]+?)\\s*${source}$`));
      if (hit) { found.push({ self: kind, at: from + hit.index, value: from + hit.index + hit[0].indexOf(hit[1]), to: from + hit.index + hit[0].indexOf(hit[1]) + hit[1].length }); break; }
    }
    // “Berlin'de yaşıyorum”: the words that explain the value come after it.
    if (!found.length || found.length === 1 && found[0].self) {
      for (const [kind, source] of Object.entries(p.after)) {
        const hit = text.match(re(`\\s*${source}$`));
        if (hit && hit.index) return [{ op: 'self', self: kind, from: a + (found[0]?.value || 0), to: a + hit.index, known: true }];
      }
    }
    const result = found.map((hit, i) => {
      let x = a + hit.value, y = a + (found[i + 1]?.at ?? hit.to ?? text.length), closed = false, ended = false;
      if (i + 1 < found.length) [x, y] = dropEnd(x, y, `[,،、，]?\\s*(?:${p.and}${p.glued ? `|${p.glued}` : ''})`);
      [x, y] = trim(x, y);
      // “soll … sein”, “skal være …”, or a language that ends with the verb.
      if (p.bare || /soll|muss|moet|ska/.test(all.slice(a + hit.at, a + hit.value))) {
        [x, y, closed] = dropEnd(x, y, `(?:${p.put}|${p.pick})`);
        [x, y, ended] = dropEnd(x, y, p.end);
        [x, y] = trim(x, y);
      }
      return { op: hit.self ? 'self' : 'set', ...hit, from: x, to: y, known: true, closed: closed || ended };
    }).filter(step => step.to > step.from)
      // A position needs a clear “is” or a closing word. “Next Friday” doesn't.
      .filter(step => !step.where || step.linked || step.closed || active && step.alone && /^\s*[,،、，]/.test(all.slice(a + step.at).replace(re(`^${p.pre}${p.order}`), '')))
      .filter(step => step.self !== 'am' || choices(localValue(slice(step.from, step.to), language, 'choice')) || re(p.years + '$').test(all.slice(step.from, step.to)));
    const certain = filling || active && p.bare || result.filter(s => !s.self).length > 1 || result.some(s => s.linked || s.own || s.closed);
    if (certain || result.every(s => s.self)) return result;
    doubtful ||= result.length > 0;
    return [];
  }

  let sure = filling || !!dictated, last;
  for (let [a, b] of clauses) {
    a += all.slice(a, b).match(openers)?.[0].length || 0;
    a += opening(all.slice(a, b), p);
    const stop = b;
    b -= all.slice(a, b).match(/[\s,.،、，。:;!?؟！？।۔…]+$/)?.[0].length || 0;
    if (b <= a) continue;
    const text = all.slice(a, b), finding = asksToFind(slice(a, b), language);
    let added = !finding && command(a, b);
    // Inside a message, only a field on the page starts another command.
    if (added && last && !added[0].known && !['check', 'choose'].includes(added[0].op)) added = null;
    if (added && last && added[0].op === 'choose' && !choices(localValue(added[0].raw, language, 'choice'))) added = null;
    if (added && last && added[0].op === 'check' && !added[0].known) added = null;
    if (!added?.length && !finding) added = runs(a, b);
    if (!added?.length && !finding && !last) {
      const link = !p.joined && text.match(re(`^(.{2,60}?)\\s+${p.strong}\\s+(?=\\S)`));
      if (link && !/[,،]/.test(link[1])) {
        const [x, y] = [a, a + link[1].length];
        added = [{ op: 'set', target: loosen(all.slice(x, y), x, y), from: a + link[0].length, to: b, explicit: re(p.kind).test(link[1]) }];
      }
    }
    if (added?.length) {
      steps.push(...added);
      last = added.at(-1);
      if (last.to === b) last.to = stop;
      sure ||= added.some(s => s.explicit || s.known && s.op === 'set' && (s.linked || s.own || s.closed || active) || s.op === 'set' && added.length > 1);
    } else if (last?.from !== undefined) last.to = stop; // A second sentence of the value.
    else if (!finding) steps.push(last = { op: 'self', self: '', from: a, to: b });
  }
  for (const step of steps) if (step.from !== undefined) step.raw = slice(step.from, step.to);
  if (steps.some(step => refuses(step, p, step.raw || '', all.slice(0, step.from)))) return null;
  if (dictated) steps.push(dictated);
  // “Şifrem gizli” may hold a personal value. Say so, and don't fill it in.
  if (!filling && steps.every(step => step.op === 'self' && !step.self)) return doubtful ? { steps, filling, sure: false } : null;
  return steps.length ? { steps, filling, sure } : null;
}

// Month, weekday-free and country names come from the browser.
const spokenMonths = {
  mk: 'јануари февруари март април мај јуни јули август септември октомври ноември декември',
  be: 'студзеня|студзень лютага|люты сакавіка|сакавік красавіка|красавік мая|май чэрвеня|чэрвень ліпеня|ліпень жніўня|жнівень верасня|верасень кастрычніка|кастрычнік лістапада|лістапад снежня|снежань',
};
const calendars = new Map();
function monthNames(p) {
  if (calendars.has(p.base)) return calendars.get(p.base);
  const names = [];
  const locales = p.base === 'ar' ? ['ar-EG', 'ar-SY', 'ar-MA'] : p.base === 'no' ? ['nb', 'nn'] : p.base === 'bs' ? ['bs', 'hr'] : p.base === 'hr' ? ['hr', 'bs'] : p.base === 'sr' ? ['sr-Cyrl', 'sr-Latn'] : [p.base];
  // Chrome knows no month names for these two.
  for (const [m, forms] of (spokenMonths[p.base] || '').split(' ').entries()) for (const form of forms.split('|')) if (form) names.push([fold(form).text, m]);
  for (const locale of locales) for (const style of [{ month: 'long' }, { month: 'long', day: 'numeric' }, { month: 'short' }]) {
    try {
      if (!Intl.DateTimeFormat.supportedLocalesOf(locale).length) continue;
      const format = new Intl.DateTimeFormat(locale + '-u-ca-gregory', { ...style, timeZone: 'UTC' });
      for (let m = 0; m < 12; m++) {
        const name = format.formatToParts(new Date(Date.UTC(2027, m, 15))).find(part => part.type === 'month')?.value;
        const text = name && fold(name).text.replace(/\./g, '').trim();
        if (text && /[\p{L}\p{M}]{2}/u.test(text)) names.push([text, m]);
      }
    } catch { /* This browser doesn't know the language. Digits still work. */ }
  }
  calendars.set(p.base, names.sort((a, b) => b[0].length - a[0].length));
  return calendars.get(p.base);
}
const months = 'january february march april may june july august september october november december'.split(' ');
const regions = ('US GB DE FR ES IT PT BR TR NL BE CH AT PL CZ SK HU RO BG GR SE NO DK FI IE IS UA RU BY RS HR SI BA MK AL LT LV EE IN PK BD LK NP CN JP KR TW HK ' +
  'TH VN ID MY SG PH AU NZ CA MX AR CL CO PE VE EG SA AE IL IR IQ SY LB JO MA DZ TN NG KE ZA AZ AM GE KZ UZ QA KW').split(' ');
const countries = new Map();
function country(text, p) {
  if (!countries.has(p.base)) {
    const names = new Map();
    try {
      const own = new Intl.DisplayNames(p.base === 'no' ? 'nb' : p.base, { type: 'region' }), en = new Intl.DisplayNames('en', { type: 'region' });
      for (const code of regions) names.set(plain(own.of(code)), en.of(code));
    } catch { /* Keep the spoken name. */ }
    countries.set(p.base, names);
  }
  return countries.get(p.base).get(plain(text));
}

const numerals = { 零: 0, '〇': 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function hanNumbers(text) {
  return text.replace(/[零〇一二三四五六七八九十百]+/g, run => {
    if (!/[十百]/.test(run)) return [...run].map(c => numerals[c]).join('');
    const [, h, t, o] = run.match(/^(?:(.)?百)?[零〇]?(?:(.)?十)?(.)?$/) || [];
    return String((run.includes('百') ? (h ? numerals[h] : 1) * 100 : 0) + (run.includes('十') ? (t ? numerals[t] : 1) * 10 : 0) + (o ? numerals[o] : 0));
  });
}
const scripts = [0x660, 0x6f0, 0x966, 0x9e6, 0xe50];
export const asciiDigits = text => text.normalize().replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\u0e50-\u0e59\uff10-\uff19]/g, c =>
  String(c.charCodeAt(0) - [...scripts, 0xff10].findLast(base => base <= c.charCodeAt(0))));
const evening = /下午|晚上|午後|夜|오후|저녁|de la (?:tarde|noche)|da (?:tarde|noite)|del pomeriggio|di sera|apres-midi|du soir|nachmittag|abend|middags|avond|مساء|عصر|شب|بعد از ظهر|शाम|रात|دوپہر|شام|বিকাল|রাত|wieczor|po poludniu|odpoledne|popoludni|vecer|вечер|дня|chieu|toi|บ่าย|เย็น|aksam|ogleden sonra|petang|sore|malam|delutan|este|illalla|απογευμα|βραδυ|pm\b|p\.m\b/, morning = /\ba\.?m\b/;

// Rewrite a spoken value in the English words that form-values.js reads. Use
// this only where a field needs a date, number, choice or address. Text that
// someone dictates is never changed.
export function localValue(raw, language, kind) {
  const p = profile(language);
  if (!p) return raw;
  if (kind === 'email' || kind === 'url') {
    // “müller.de” and “muller.de” are different sites, so only the spoken
    // separators change.
    const { original, text, at } = fold(asciiDigits(raw));
    let result = '', last = 0;
    for (const m of text.matchAll(re(`(${p.at})|${p.dot}`, 'gu'))) {
      result += original.slice(at[last], at[m.index]) + (m[1] ? ' at ' : ' dot ');
      last = m.index + m[0].length;
    }
    return (result + original.slice(at[last])).replace(/\s+/g, ' ').trim();
  }
  let text = fold(asciiDigits(raw)).text.replace(closers, '').replace(openers, '').trim();
  const swap = (source, to) => { text = text.replace(re(source, 'gu'), to); };
  if (kind === 'choice') {
    text = text.replace(re(`^(?:${p.my}\\s*)+(?=\\S)`), '');
    const named = country(text, p);
    if (named) return named;
    for (const [key, to] of [['female', 'female'], ['male', 'male'], ['other', 'other'], ['yes', 'yes'], ['no', 'no']]) {
      if (re(`^(?:${p.my}\\s*)*${p[key]}(?:\\s*${p.end})?$`).test(text)) return to;
    }
    const number = p.digits.findIndex((d, index) => re(`^${d}$`).test(text) || p.endings && re(`^${p.stems[index]}'?${ending}{0,4}$`).test(text));
    return number >= 0 ? String(number) : raw;
  }
  if (['zh', 'yue', 'ja'].includes(p.base)) text = hanNumbers(text);
  const words = () => p.digits.forEach((source, n) => { if (!['zh', 'yue', 'ja'].includes(p.base)) swap(source, p.joined ? String(n) : ` ${n} `); });
  if (kind === 'tel') {
    const spelled = !/\d/.test(text);
    words();
    return spelled ? text.replace(/\s+/g, '') : text;
  }
  const day = p.days.findIndex(source => re(`^${source}$`).test(text));
  if (kind === 'date' && day >= 0) return ['yesterday', 'today', 'tomorrow'][day];
  if (kind === 'time') {
    if (!p.joined) words();
    const [hour, minute = '00'] = text.match(/\d+/g) || [];
    if (hour === undefined) return raw;
    return hour + ':' + minute.padStart(2, '0') + (evening.test(text) && +hour < 12 ? ' pm' : morning.test(text) && +hour <= 12 ? ' am' : '');
  }
  if (kind === 'date') {
    // 2027年1月31日, 2027년 1월 31일. Thai years can count from 543 BC.
    const cjk = text.match(/(?:(\d{4})\s*[年년]\s*)?(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日号號일]?/);
    if (cjk) return [cjk[1] || new Date().getFullYear(), cjk[2], cjk[3]].join('-');
    for (const [name, month] of monthNames(p)) {
      const hit = text.match(re(`${p.base === 'he' ? '' : p.start}${name}${name.length > 2 || p.joined ? '' : p.stop}`));
      if (!hit || p.base === 'vi') continue;
      text = text.slice(0, hit.index) + ` ${months[month]} ` + text.slice(hit.index + name.length).replace(/^'?\p{L}{0,4}(?!\p{L})/u, '');
      break;
    }
    text = text.replace(/thang\s*(\d{1,2})/, (_, m) => months[m - 1] || _).replace(/(\d)\s*[.ºª°]/g, '$1 ').replace(/(\d{1,4})\s*-?(?!may\b)(?:\p{L}{1,3})(?=\s)/gu, '$1 ');
    if (p.base === 'vi') text = text.replace(/\bnam(?=\s*\d{4})/, ' ');
    if (p.base === 'th') text = text.replace(/\b2[56]\d\d\b/, year => year - 543);
    if (/^\D*\d{1,2}\s+\d{1,2}\s+\d{4}/.test(text)) text = text.replace(/(\d{1,2})\s+(\d{1,2})\s+(\d{4})/, '$1/$2/$3');
    words();
    const name = text.match(re(`(?:${months.join('|')})`))?.[0];
    return name ? [text.match(/\d+/g)?.join(' '), name].join(' ') : text;
  }
  words();
  return text.replace(re(`${p.years}$`), '').replace(/(\d)[.\s](?=\d{3}(?!\d))/g, '$1').replace(/(\d),(\d{1,2})(?!\d)/, '$1.$2').trim();
}

// A choice may be labelled in English or in the visitor's language. Compare
// the words as spoken first, then what both sides mean.
export function localOptions(raw, options, language) {
  const text = raw.replace(closers, '');
  const exact = matchOption(text, options);
  if (!knowsForms(language) || exact.length === 1) return exact;
  const p = profile(language);
  const meant = localValue(text, language, 'choice');
  const hits = meant === text ? [] : matchOption(meant, options);
  if (hits.length) return hits;
  const same = matchOption(meant, options.map(o => ({ ...o, label: localValue(o.label, language, 'choice'), value: undefined })));
  if (same.length) return same;
  // “İstanbul'u”, “Berlina”: one option that the word extends by an ending.
  const word = plain(text);
  const near = p.endings || p.joined ? options.flatMap((o, i) => {
    const label = plain(o.label), stem = label.length > 5 ? label.slice(0, -1) : label;
    return !o.blank && label.length > 2 && word.startsWith(stem) && word.length - label.length <= 4 ? [i] : [];
  }) : [];
  return near.length ? near : exact;
}
export const localAge = (raw, language) => {
  const p = profile(language);
  const text = p && fold(asciiDigits(raw)).text.replace(closers, '');
  return p && re(p.years + '$').test(text) ? localValue(raw, language, 'number') : undefined;
};
