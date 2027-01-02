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

function fields(schema) {
  if (!object(schema) || complex(schema) || schema.type !== 'object') return;
  const { properties = {}, required = [] } = schema;
  if (!object(properties) || Object.keys(properties).length > 12 || !Array.isArray(required) ||
      !required.every(key => typeof key === 'string' && Object.hasOwn(properties, key))) return;
  const result = [];
  for (const [key, rule] of Object.entries(properties)) {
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
      phrases: inputs && Array.isArray(inputSchema['x-tiny-commands']) ? inputSchema['x-tiny-commands'].slice(0, 12) : [] });
  }
  return [...found.values()].filter(Boolean).slice(0, 32);
}

const wordsOf = name => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').toLowerCase();
const queryField = ({ key, rule }) => /^(?:query|q|search|search term|search query)$/.test(wordsOf(key)) &&
  rule.type === 'string' && !rule.enum && !rule.format && !rule.pattern;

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
  const words = time.replace(/\s*p\.?\s*m\.?$/, '').split(' ');
  const minute = { fifteen: '15', thirty: '30', 'forty five': '45' }[words.slice(1).join(' ')];
  if (words.length > 1 && !minute) return;
  const match = /^(\d{1,2})(?::([0-5]\d))?$/.exec(number(words[0]));
  if (!match || (minute && match[2])) return;
  const hour = Number(match[1]);
  if (hour < 1 || hour > 23) return;
  return (hour < 12 ? hour + 12 : hour) + ':' + (match[2] || minute || '00');
}

// A site can declare a filter separately from its phrase hints. Only lift a
// complete, unambiguous enum value out of the request. Never treat arbitrary
// leftover words, a partial title, or a choice between values as a filter.
function qualifier(tool, words) {
  let match;
  for (const { key, rule } of tool.inputs) {
    if (rule.type !== 'string' || !rule.enum) continue;
    for (const choice of rule.enum) {
      const name = normalize(choice).split(' ');
      for (let i = words.indexOf(name[0]); i !== -1; i = words.indexOf(name[0], i + 1)) {
        if (!name.every((word, j) => word === words[i + j])) continue;
        if (match) return;
        const start = ['for', 'in', 'on'].includes(words[i - 1]) ? i - 1 : i;
        match = { key, choice, words: words.slice(0, start).concat(words.slice(i + name.length)) };
      }
    }
  }
  return match;
}

// Keep typed values anchored to the site's words. A partial match is only
// evidence for a suggestion, never enough to go straight to review.
function prefill(tool, phrase, words, extra) {
  if (typeof phrase !== 'string' || phrase.length > 160) return;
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
      if (/^a\.? ?m\.?( |$)/.test(words.slice(i, i + 2).join(' '))) return;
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

// Standard WebMCP registrations need not include Tiny hints. Only recognize
// narrow verb + schema combinations. Descriptions never supply instructions,
// defaults or values, and the visitor can edit every field before confirming.
function schemaMatch(tool, label, request) {
  const args = {};
  const uncertain = { args, complete: false };
  const numeric = field => ['integer', 'number'].includes(field.rule.type);
  const unique = test => {
    const matches = tool.inputs.filter(test);
    if (matches.length === 1) return matches[0];
  };
  const search = /^(?:search|find) (.+)$/.exec(label);
  const query = unique(queryField);
  if (search && query && /^(?:search|find)\b/.test(request)) {
    let subject = request.replace(/^(?:search|find)\b */, '');
    const named = subject === search[1] || subject.startsWith(search[1] + ' ');
    if (!named && !request.startsWith('search')) return;
    if (named) subject = subject.slice(search[1].length).trim();
    subject = subject.replace(/^(?:for )?(?:some |an? |the )?/, '');
    if (!subject) return uncertain;
    if (/^(?:on )?(?:this |the )?page\b/.test(subject)) return;
    if (sensitive.test(subject) || /[@=:;]|\b(?:then|and add|and buy|and order)\b/.test(subject)) return uncertain;
    const price = /(?:^| )(?:under|below|up to|at most|less than) \$?(\d+(?:\.\d{1,2})?|[a-z]+)( hundred)?(?: dollars?| usd)?$/.exec(subject);
    if (price) {
      const max = unique(f => numeric(f) && /^(?:max|maximum) price$/.test(wordsOf(f.key)));
      const amount = Number(number(price[1])) * (price[2] ? 100 : 1);
      if (!max || !scalarValue(max.rule, amount)) return uncertain;
      args[max.key] = amount;
      subject = subject.slice(0, price.index);
    }
    if (/\$|\b(?:under|above|below|over|up to|less than|at most)\b/.test(subject)) return uncertain;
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
    const options = [];
    for (const { key, rule } of tool.inputs) {
      if (rule.type !== 'string' || !rule.enum) continue;
      for (const value of rule.enum) {
        const title = wordsOf(value);
        if (product === title || product === title + 's') options.push({ key, value });
      }
    }
    if (options.length !== 1) return named ? uncertain : undefined;
    args[options[0].key] = options[0].value;
    if (counted) {
      const quantity = unique(f => numeric(f) && /^(quantity|qty|count)$/.test(wordsOf(f.key)));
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

export function matchTool(text, tools) {
  if (!text || text.length > 500) return;
  const line = normalize(text);
  if (/^(?:(?:list|show) )?(?:site tools|webmcp tools|webmcp)$/.test(line)) return { list: true };
  if (!tools.length) return;
  if (/\b(?:do not|don'?t|never|cancel|not|instead of|except|without)\b/.test(line)) return;
  if (/^(?:please )?(?:highlight|click|go to|navigate to|find on (?:this )?page)\b/.test(line)) return;
  const polite = line.replace(/, /g, ' ').replace(/^(?:(?:can|could|would) you )?(?:please )?/, '')
    .replace(/ please$/, '');
  const name = wordsOf(polite.replace(/^(?:use|run|open) (?:tool )?/, '').replace(/^add to (?:the|my) /, 'add to '));
  const request = polite.replace(/^(?:can i get |could i get |show me |find me )/, '');
  const phraseText = request.replace(/^find /, '');
  const words = phraseText.split(' ');
  const original = phraseText !== line && line.split(' ');
  const direct = [], qualified = [], possible = [], similar = [];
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
    if (!tool.phrases.length) {
      const match = schemaMatch(tool, label, request);
      if (match) {
        const matches = !match.complete ? possible : match.named ? direct : qualified;
        matches.push({ tool, args: match.args });
      }
      continue;
    }
    const extra = qualifier(tool, words);
    let best, combined;
    for (const phrase of tool.phrases) {
      // Preserve exact site hints even if their literal words look like a polite prefix.
      const literal = original && prefill(tool, phrase, original);
      const plain = literal?.complete ? literal : prefill(tool, phrase, words);
      if (plain?.complete) { direct.push({ tool, args: plain.args }); break; }
      const filtered = extra && prefill(tool, phrase, extra.words, extra);
      if (filtered?.complete) { combined = filtered; continue; }
      const partial = filtered || plain || literal;
      if (partial && (!best || Object.keys(partial.args).length > Object.keys(best.args).length)) best = partial;
    }
    if (combined) qualified.push({ tool, args: combined.args });
    else if (best) possible.push({ tool, args: best.args });
  }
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
