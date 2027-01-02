import { distance } from '../engine/fold.js';

// Treat descriptions, schemas and results as untrusted site data. Nothing in
// this module can follow a link, submit a form, or evaluate a site pattern.
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/;
const sensitive = /password|passcode|secret|credential|token|api.?key|authorization|credit.?card|private.?key|session.?id|one.?time.?code/i;
const scalar = ['string', 'integer', 'number', 'boolean'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clean = value => typeof value === 'string' ? value.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 300) : '';
const validName = name => typeof name === 'string' && identifier.test(name) && !['constructor','prototype'].includes(name);
const complex = schema => ['$ref', 'allOf', 'oneOf', 'anyOf', 'not', 'if', 'const', 'patternProperties',
  'dependentRequired', 'dependentSchemas'].some(key => Object.hasOwn(schema, key));

export function modelContext() {
  try {
    const context = document.modelContext;
    if (typeof context?.getTools === 'function' && typeof context.executeTool === 'function') return context;
  } catch { /* The embedding environment can restrict this experimental API. */ }
}

function scalarValue(rule, value) {
  if (rule.type === 'integer' ? !Number.isSafeInteger(value) : typeof value !== rule.type) return false;
  if (typeof value === 'number' && (!Number.isFinite(value) || value < rule.minimum || value > rule.maximum)) return false;
  if (typeof value === 'string' && (value.length > 500 || value.length < rule.minLength || value.length > rule.maxLength)) return false;
  return !rule.enum || rule.enum.includes(value);
}

// Chromium can repeat a form select's string enum as titled alternatives.
// Drop only that redundant metadata, never a constraint or a distinct choice.
function fieldRule(rule) {
  if (!object(rule) || !Object.hasOwn(rule, 'anyOf')) return rule;
  const { anyOf, ...plain } = rule;
  const choices = plain.enum;
  if (plain.type !== 'string' || Object.keys(plain).some(k => !['type', 'enum', 'title', 'description'].includes(k)) ||
      !Array.isArray(choices) || !choices.length || choices.length > 100 || new Set(choices).size !== choices.length ||
      !Array.isArray(anyOf) || anyOf.length !== choices.length) return;
  for (const [i, option] of anyOf.entries()) {
    if (!object(option) || option.type !== 'string' || option.const !== choices[i] ||
        typeof option.title !== 'string' || clean(option.title) !== option.title ||
        Object.keys(option).some(k => !['type', 'const', 'title'].includes(k))) return;
  }
  return plain;
}

function fields(schema) {
  if (!object(schema) || complex(schema) || schema.type !== 'object') return;
  const { properties = {}, required = [] } = schema;
  if (!object(properties) || Object.keys(properties).length > 12 || !Array.isArray(required) ||
      !required.every(key => typeof key === 'string' && Object.hasOwn(properties, key))) return;
  const result = [];
  for (const [key, property] of Object.entries(properties)) {
    const rule = fieldRule(property);
    if (!validName(key) || !object(rule) || complex(rule) || !scalar.includes(rule.type) ||
        sensitive.test(key) || sensitive.test(rule.format) || rule.writeOnly || rule.readOnly) return;
    if (rule.enum !== undefined && (!Array.isArray(rule.enum) || !rule.enum.length || rule.enum.length > 100 ||
        !rule.enum.every(value => scalarValue(rule, value)))) return;
    if (rule.enum?.some(value => typeof value === 'string' && (!value || clean(value) !== value))) return;
    result.push({ key, rule, required: required.includes(key), description: clean(rule.description) });
  }
  return result;
}

export async function discoverTools(context, source = window) {
  if (!context) return [];
  const handles = await context.getTools();
  if (handles.length > 100) return [];
  const found = new Map();
  for (const handle of handles) {
    if ((handle.source ?? handle.window) !== source || handle.origin !== source.location.origin || !validName(handle.name)) continue;
    const { name, description } = handle;
    // Chromium 160+ uses null for an omitted input schema.
    const inputSchema = handle.inputSchema ?? { type: 'object' };
    // Ambiguous names must stay unusable even if a third registration follows.
    if (found.has(name)) { found.set(name, null); continue; }
    const fingerprint = JSON.stringify([name, description, inputSchema, handle.annotations, handle.title]);
    if (fingerprint.length > 16384) { found.set(name, null); continue; }
    const inputs = fields(inputSchema);
    found.set(name, { name, description: clean(description), inputs, fingerprint, handle,
      readOnly: handle.annotations?.readOnlyHint === true && [undefined, false].includes(handle.annotations.consequentialHint),
      phrases: inputs && Array.isArray(inputSchema['x-tiny-commands']) ? inputSchema['x-tiny-commands'].slice(0, 12) : [] });
  }
  return [...found.values()].filter(Boolean).slice(0, 32);
}

export const wordsOf = name => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').toLowerCase();
export const searchKey = key => /^(?:query|q|search|search term|search query|subject|keywords?)$/.test(wordsOf(key));
const freeText = rule => rule.type === 'string' && !rule.enum && !rule.format && !rule.pattern;
const queryField = ({ key, rule }) => /^(?:query|q|search|search term|search query)$/.test(wordsOf(key)) && freeText(rule);
const numeric = field => ['integer', 'number'].includes(field.rule.type);
function unique(items, predicate) {
  const matches = items.filter(predicate);
  if (matches.length === 1) return matches[0];
}

// Required means the key must be present. A blank search can be an
// intentional request for all items matching the other filters.
export const allowsEmptyQuery = field => queryField(field) && scalarValue(field.rule, '');

export function readInput(field, text) {
  const { rule } = field;
  if (text === '' && !field.required) return;
  if (text === '' && allowsEmptyQuery(field)) return '';
  const value = rule.type === 'boolean' ? ({ true: true, false: false })[text]
    : rule.type === 'string' ? text : Number(text);
  if (!text.trim() || !scalarValue(rule, value)) throw new Error('Check ' + field.key + '.');
  return value;
}

const normalize = text => text.trim().toLowerCase().replace(/’/g, "'").replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
const spoken = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
const number = word => spoken.includes(word) ? String(spoken.indexOf(word)) : word;
function evening(time) {
  const clock = time.replace(/\s*p\.?\s*m\.?$/, '');
  const words = clock.split(' ');
  const minute = { fifteen: '15', thirty: '30', 'forty five': '45' }[words.slice(1).join(' ')];
  if (words.length > 1 && !minute) return;
  const match = /^(\d{1,2})(?::([0-5]\d))?$/.exec(number(words[0]));
  if (!match || (minute && match[2])) return;
  const hour = Number(match[1]);
  if (hour < 1 || hour > (clock === time ? 23 : 12)) return;
  return (hour < 12 ? hour + 12 : hour) + ':' + (match[2] || minute || '00');
}

// A site can declare a filter separately from its phrase hints. Only lift a
// complete, unambiguous enum value out of the request. Never treat arbitrary
// leftover words, a partial title, or a choice between values as a filter.
function qualifier(tool, words, counted) {
  let match;
  for (const { key, rule } of tool.inputs) {
    if (rule.type !== 'string' || !rule.enum) continue;
    for (const choice of rule.enum) {
      const name = normalize(choice).split(' ');
      for (let i = words.indexOf(name[0]); i !== -1; i = words.indexOf(name[0], i + 1)) {
        if (!name.every((word, j) => word === words[i + j])) continue;
        if (match) return;
        // “to” is a qualifier only immediately after a declared count + noun.
        const to = counted && i === 3 && words[i - 1] === 'to';
        const start = to || ['for', 'in', 'on'].includes(words[i - 1]) ? i - 1 : i;
        match = { key, choice, words: words.slice(0, start).concat(words.slice(i + name.length)) };
      }
    }
  }
  return match;
}

// Keep typed values anchored to the site's words. A partial match is only
// evidence for a suggestion, never enough to go straight to review.
function prefill(tool, phrase, words, extra) {
  const args = {};
  let i = 0, anchored = false, complete = true;
  for (const token of phrase.trim().split(/\s+/)) {
    const slot = /^\{([\w.-]+)(:pm)?\}$/.exec(token);
    if (!slot) {
      if (token.toLowerCase() !== words[i]) { complete = false; break; }
      if (!/^(a|an|the|is|what|for|in|on|to|at|of|my|and|with)$/i.test(token)) anchored = true;
      i++;
      continue;
    }
    const field = tool.inputs.find(f => f.key === slot[1]);
    if (!field || Object.hasOwn(args, field.key) || field.key === extra?.key) return;
    if (i >= words.length) { complete = false; break; }
    const { rule } = field;
    let value;
    if (slot[2] && rule.type === 'string') {
      for (let n = Math.min(5, words.length - i); n > 0; n--) {
        value = evening(words.slice(i, i + n).join(' '));
        if (value) { i += n; break; }
      }
      if (/^[ap]\.? ?m\.?( |$)/.test(words.slice(i, i + 2).join(' '))) return;
    } else if (rule.enum) {
      let end = i;
      for (const choice of rule.enum) {
        const name = normalize(String(choice)), length = name.split(' ').length;
        if (i + length <= end || words.slice(i, i + length).join(' ') !== name) continue;
        value = choice;
        end = i + length;
      }
      i = end;
    } else if (rule.type === 'integer' || rule.type === 'number') {
      const decimal = number(words[i++].replace(/^\$/, ''));
      if (!/^-?\d+(?:\.\d+)?$/.test(decimal)) return;
      value = Number(decimal);
    }
    if (!scalarValue(rule, value)) return;
    args[field.key] = value;
  }
  const slots = Object.keys(args).length;
  if (!slots) return;
  complete &&= i === words.length;
  // A single value with a weak prefix must not intercept a longer page query.
  // Multiple corroborating fields can still suggest a tool with words left over.
  if ((!complete || extra) && (!anchored || i < 2)) return;
  if (!extra && slots === 1 && i * 2 < words.length) return;
  if (extra) args[extra.key] = extra.choice;
  return { args, complete };
}

// A named resource and an explicit preposition must agree with a single
// declared field. Keep a site's exact enum spelling, even for spoken input.
export const roles = {
  from: /^(from|origin|departure)( city| airport)?$/,
  to: /^(to|destination|arrival)( city| airport)?$/,
  in: /^(city|location|destination|region)$/,
  on: /^(date|day|weekday|day of week|departure date|event date)$/,
  by: /^(author|speaker|instructor)$/,
  for: /^(quantity|count|people|guests|seats|passengers|tickets|participants|party size|number of (guests|people|passengers|tickets))$/,
};
function namedFilters(inputs, subject) {
  if (/\$|\b(?:and|or|under|over|before|after|with)\b/.test(subject)) return;
  const args = {};
  for (const part of subject.split(/ (?=(?:from|to|in|on|by|for) )/)) {
    const [, role, text] = /^(from|to|in|on|by|for) (.+)$/.exec(part) || [];
    if (!role) return;
    const count = role === 'for' && /^(\w+)(?: (?:guests?|people|passengers?|seats?|tickets?))?$/.exec(text);
    if (role === 'for' && (!count || !/^\d+$/.test(number(count[1])))) return;
    const field = unique(inputs, f => roles[role].test(wordsOf(f.key)) &&
      (count ? numeric(f) : f.rule.type === 'string'));
    if (!field || Object.hasOwn(args, field.key)) return;
    const { rule } = field;
    let value;
    if (count) value = Number(number(count[1]));
    else if (rule.enum) value = unique(rule.enum, choice => wordsOf(choice) === text);
    else if (freeText(rule) && text.split(' ').length <= 5) value = text;
    if (!scalarValue(rule, value)) return;
    args[field.key] = value;
  }
  return args;
}

// An explicit destination can disambiguate a short descriptive phrase.
// Prefer the full item ID. A single modifier may precede a unique ID, but
// never select one item from a compound request or infer an undeclared ID.
function itemChoice(inputs, product, named) {
  const options = [];
  for (const { key, rule } of inputs) {
    if (rule.type !== 'string' || !rule.enum) continue;
    for (const value of rule.enum) options.push({ key, value, title: wordsOf(value) });
  }
  const matches = (item, title) => item === title || item === title + 's';
  const exact = options.filter(o => matches(product, o.title));
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const [modifier, item, extra] = product.split(' ');
  if (!named || !item || extra || !/^\p{L}{2,30}$/u.test(modifier) ||
      options.some(o => matches(modifier, o.title))) return;
  const option = unique(options, o => matches(item, o.title.split(' ').at(-1)));
  if (option && matches(item, option.title)) return option;
}

// Interpret the site's name and schema only. Descriptions never supply
// instructions, defaults or values. Every field remains editable.
function schemaMatch(tool, label, request, firstPerson) {
  const args = {};
  const uncertain = { args, complete: false };
  const action = /^(search|find|list|look up|lookup|book|reserve)(?: (.+))?$/.exec(label);
  const intent = /^(search|find|list|look up|show|book|reserve)(?: (.+))?$/.exec(request);
  if (action && intent) {
    const booking = verb => verb === 'book' || verb === 'reserve';
    if (booking(action[1]) !== booking(intent[1])) return;
    let subject = (intent[2] || '').replace(/^(?:for )?(?:some |an? |the )?/, '');
    const noun = action[2];
    const named = !!noun && (subject === noun || subject.startsWith(noun + ' '));
    const query = unique(tool.inputs, f => searchKey(f.key) && freeText(f.rule));
    const search = intent[1] === 'search' || (firstPerson && intent[1] === 'find');
    if (!named && !(query && search && ['search', 'find'].includes(action[1]))) return;
    if (named) subject = subject.slice(noun.length).trim();
    uncertain.named = named;
    if (!subject) return named ? { args, complete: true, named } : uncertain;
    if (/^(?:on )?(?:this |the )?page\b|\b(?:button|field|link|tab|menu|icon|control|input)$/.test(subject)) return;
    if (sensitive.test(subject) || /[@=:;]|\b(?:then|and add|and buy|and order)\b/.test(subject)) return uncertain;
    if (named && /^(?:from|to|in|on|by|for) /.test(subject)) {
      const filters = namedFilters(tool.inputs, subject);
      if (filters) return { args: filters, complete: true, named };
      if (!subject.startsWith('for ') || !query) return uncertain;
    }
    if (!query || booking(action[1])) return uncertain;
    subject = subject.replace(/^(?:for )?(?:some |an? |the )?/, '');
    const price = /(?:^| )(?:under|below|up to|at most|less than) \$?(\d+(?:\.\d{1,2})?|[a-z]+)( hundred)?(?: dollars?| usd)?$/.exec(subject);
    if (price) {
      const max = unique(tool.inputs, f => numeric(f) && /^(?:max|maximum) price$/.test(wordsOf(f.key)));
      const amount = Number(number(price[1])) * (price[2] ? 100 : 1);
      if (!max || !scalarValue(max.rule, amount)) return uncertain;
      args[max.key] = amount;
      subject = subject.slice(0, price.index);
    }
    if (/\$|\b(?:under|above|below|over|up to|less than|at most)\b/.test(subject)) return uncertain;
    // Only separate an explicit filter from a search when the schema
    // identifies its exact value. Free text alone can't establish a brand.
    const filter = unique(tool.inputs, f => f.rule.type === 'string' && f.rule.enum &&
      /^(brand|brand name|brand id|color|colour)$/.test(wordsOf(f.key)) &&
      f.rule.enum.some(value => subject.startsWith(wordsOf(value) + ' ')));
    if (filter) {
      const option = unique(filter.rule.enum, value => subject.startsWith(wordsOf(value) + ' '));
      if (option) {
        args[filter.key] = option;
        subject = subject.slice(wordsOf(option).length + 1);
      }
    }
    if (!scalarValue(query.rule, subject)) return uncertain;
    if (subject || query.required) args[query.key] = subject;
    return { args, complete: true, named };
  }

  const destination = /^add to (.+)$/.exec(label);
  if (destination && request.startsWith('add ')) {
    const words = request.replace(/ to (?:the |my )?/, ' to ');
    const suffix = ' to ' + destination[1];
    const named = words.endsWith(suffix);
    const item = words.slice(4, named ? -suffix.length : undefined).trim();
    const first = item.split(' ')[0];
    const count = /^an?$/.test(first) ? '1' : number(first);
    const counted = /^\d+$/.test(count) && item.includes(' ');
    const product = counted ? item.slice(first.length + 1) : item.replace(/^the /, '');
    const option = itemChoice(tool.inputs, product, named);
    if (!option) return named ? uncertain : undefined;
    args[option.key] = option.value;
    if (counted) {
      const quantity = unique(tool.inputs, f => numeric(f) && /^(quantity|qty|count)$/.test(wordsOf(f.key)));
      const amount = Number(count);
      if (!quantity || !scalarValue(quantity.rule, amount)) return uncertain;
      args[quantity.key] = amount;
    }
    return { args, complete: named, named };
  }
}

// A near miss such as “add to card” is a reason to ask, not to pick a tool.
// Require a shared substantial word and just one different word.
function nearName(request, label) {
  if (request.length > 64 || Math.abs(request.length - label.length) > 3) return false;
  const words = request.split(' '), target = label.split(' ');
  if (words.length !== target.length || !words.some((w, i) => w.length >= 3 && w === target[i])) return false;
  const changed = words.findIndex((w, i) => w !== target[i]);
  if (changed < 0 || words.some((w, i) => i !== changed && w !== target[i])) return false;
  return distance(words[changed], target[changed]) <= Math.min(3, Math.max(label.length, request.length) / 4);
}

// Infer one only for a regular singular of the noun in this site's numeric
// hint, e.g. “a copy” for “{n} copies”. Never guess an uncounted plural.
function countedRequest(tool, phrase, words) {
  const hint = /^\s*\{([\w.-]+)\}\s+([a-z]{2,}s)(?:\s|$)/i.exec(phrase);
  if (!hint || !tool.inputs.some(field => field.key === hint[1] && numeric(field))) return;
  const noun = hint[2].toLowerCase();
  const count = number(words[0]);
  if (/^\d+$/.test(count) && words[1] === noun) return [count, ...words.slice(1)];
  const index = count === '1' || /^an?$/.test(words[0]) ? 1 : 0;
  const word = words[index];
  if (!word || words.length < 2 || !/^[a-z]{2,}$/.test(word)) return;
  const plural = /[^aeiou]y$/.test(word) ? word.slice(0, -1) + 'ies' :
    word + (/(?:s|x|z|ch|sh)$/.test(word) ? 'es' : 's');
  if (plural === noun) return ['1', noun, ...words.slice(index + 1)];
}

export function matchTool(text, tools) {
  if (!text || text.length > 500) return;
  const line = normalize(text);
  if (/^(?:(?:list|show) )?(?:site tools|webmcp tools|webmcp)$/.test(line)) return { list: true };
  if (!tools.length) return;
  if (/\b(?:do not|don'?t|never|cancel|not|instead of|except|without)\b/.test(line)) return;
  const prompt = line.replace(/, /g, ' ').replace(/^(?:(?:can|could|would) you )?(?:please )?/, '')
    .replace(/ please$/, '');
  const polite = prompt.replace(/^i(?:'d like| would like| want| need) to /, '');
  if (/^(?:highlight|click|go to|navigate to|fill|type|enter|find on (?:this )?page)\b/.test(polite)) return;
  const name = wordsOf(polite.replace(/^(?:use|run|open) (?:tool )?/, '').replace(/^add to (?:the|my) /, 'add to '));
  const request = polite.replace(/^(?:can i get |could i get |show me |find me )/, '');
  const schemaRequest = /^(?:show|find) me /.test(polite) ? polite.replace(' me ', ' ') : request;
  const phraseText = request.replace(/^find /, '');
  const original = line.split(' ');
  const words = phraseText === line ? original : phraseText.split(' ');
  const bare = phraseText.replace(/^(?:i(?:'d like| would like| want| need)|(?:can|could) i have|get(?: me)?) /, '').split(' ');
  const direct = [], incomplete = [], qualified = [], possible = [], similar = [];
  for (const tool of tools) {
    const label = wordsOf(tool.name);
    if (name === label || name === tool.name.toLowerCase()) {
      // "Open X" may also refer to a page link. "Use X" is unambiguous.
      const matches = /^open (?!tool )/.test(polite) ? possible : direct;
      matches.push({ tool, args: {} });
      continue;
    }
    if (!tool.inputs) continue;
    if (nearName(name, label)) similar.push({ tool, args: {} });
    const filters = new Map();
    let best, combined, exact;
    for (const phrase of tool.phrases) {
      if (typeof phrase !== 'string' || phrase.length > 160) continue;
      const counted = countedRequest(tool, phrase, bare);
      const normalized = counted || words;
      // Preserve exact site hints even if their literal words look like a polite prefix.
      const literal = normalized !== original && prefill(tool, phrase, original);
      const plain = literal?.complete ? literal : prefill(tool, phrase, normalized);
      if (plain?.complete) { exact = plain; break; }
      // Hints sharing the same noun see the same words. Scan the enums once.
      const noun = counted?.[1];
      if (!filters.has(noun)) filters.set(noun, qualifier(tool, normalized, !!counted));
      const extra = filters.get(noun);
      const filtered = extra && prefill(tool, phrase, extra.words, extra);
      if (filtered?.complete) { combined = filtered; continue; }
      const partial = filtered || plain || literal;
      if (partial && (!best || Object.keys(partial.args).length > Object.keys(best.args).length)) best = partial;
    }
    if (exact) direct.push({ tool, args: exact.args });
    else if (combined) qualified.push({ tool, args: combined.args });
    else if (best) possible.push({ tool, args: best.args });
    else {
      const match = schemaMatch(tool, label, schemaRequest, prompt !== polite);
      if (match) {
        const matches = match.complete ? (match.named ? direct : qualified) : (match.named ? incomplete : possible);
        matches.push({ tool, args: match.args });
      }
    }
  }
  // Don't send a named but incomplete search to a different generic search tool.
  if (!direct.length && incomplete.length) return { list: true, choices: incomplete };
  const matches = direct.length ? direct : qualified;
  if (matches.length === 1) return matches[0];
  const choices = matches.length ? matches : possible.length ? possible : similar;
  if (choices.length) return { list: true, choices };
}

export function resultText(value) {
  if (typeof value === 'string' && value.length < 32768) {
    try { value = JSON.parse(value); } catch { /* Plain text is also valid. */ }
  }
  if (Array.isArray(value?.content) && value.content.every(item => item?.type === 'text' && typeof item.text === 'string')) {
    value = value.content.map(item => item.text).join('\n');
  }
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return !text ? 'The site returned no text.' : text.length > 6000 ? text.slice(0, 6000) + '\n… (truncated)' : text;
}
