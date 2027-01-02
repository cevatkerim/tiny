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

export function readInput(field, text) {
  const { rule } = field;
  if (text === '' && !field.required) return;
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

// A phrase hint is an exact sequence of words with bounded typed slots.
// No arbitrary text capture, executable patterns, defaults or hidden values.
function prefill(tool, phrase, line) {
  if (typeof phrase !== 'string' || phrase.length > 160) return;
  const words = line.split(' '), args = {};
  let i = 0;
  for (const token of phrase.trim().split(/\s+/)) {
    const slot = /^\{([\w.-]+)(:pm)?\}$/.exec(token);
    if (!slot) {
      if (token.toLowerCase() !== words[i++]) return;
      continue;
    }
    const field = tool.inputs.find(f => f.key === slot[1]);
    if (!field || Object.hasOwn(args, field.key) || i >= words.length) return;
    const { rule } = field;
    let value;
    if (slot[2] && rule.type === 'string') {
      for (let n = Math.min(5, words.length - i); n > 0; n--) {
        value = evening(words.slice(i, i + n).join(' '));
        if (value) { i += n; break; }
      }
    } else if (rule.enum) {
      for (const choice of rule.enum) {
        const name = normalize(String(choice)), length = name.split(' ').length;
        if (words.slice(i, i + length).join(' ') !== name) continue;
        value = choice;
        i += length;
        break;
      }
    } else if (rule.type === 'integer' || rule.type === 'number') {
      const decimal = number(words[i++].replace(/^\$/, ''));
      if (!/^-?\d+(?:\.\d+)?$/.test(decimal)) return;
      value = Number(decimal);
    }
    if (!scalarValue(rule, value)) return;
    args[field.key] = value;
  }
  return i === words.length && Object.keys(args).length ? args : undefined;
}

export function matchTool(text, tools) {
  if (!text || text.length > 500) return;
  const line = normalize(text);
  if (/^(?:(?:list|show) )?(?:site tools|webmcp tools|webmcp)$/.test(line)) return { list: true };
  if (/\b(?:do not|don'?t|never|cancel)\b/i.test(line)) return;
  const name = line.replace(/^(?:use|run|open) (?:tool )?/, '').replace(/[_.-]/g, ' ');
  const matches = [];
  for (const tool of tools) {
    if (name === tool.name.toLowerCase().replace(/[_.-]/g, ' ')) matches.push({ tool, args: {} });
    else for (const phrase of tool.phrases) {
      const args = prefill(tool, phrase, line);
      if (args) { matches.push({ tool, args }); break; }
    }
  }
  if (matches.length) return matches.length === 1 ? matches[0] : { list: true };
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
