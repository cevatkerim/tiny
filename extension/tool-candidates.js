import { parseNumber } from '../engine/form-values.js';
import { readInput, roles, wordsOf } from './webmcp.js';

// A model suggestion is never an authorization. Keep explicit page control
// commands, negations, likely secrets and compound requests out of this path.
export function canInterpret(text, match) {
  if (match?.tool || (match && !match.choices) || match?.choices?.some(c => Object.keys(c.args).length)) return false;
  const line = text.trim().toLowerCase().replace(/’/g, "'");
  return line.length <= 280 && line.split(/\s+/).length >= 3 &&
    !/[@;\n]|\b(?:never|not|don'?t|cancel|except|without|instead|then|password|passcode|secret|token|credentials?|api key|credit card|pin)\b/.test(line) &&
    !/\b(?:click|highlight|scroll|navigate|go to|go back|on (?:this |the )?page|button|link|field|tab|menu|type into|fill in)\b/.test(line) &&
    !/^(?:(?:can|could|would) you )?(?:please )?(?:open|fill|enter|type|press|close|reload)\b/.test(line);
}

// No handles, results, defaults or unsupported fields cross into the worker.
// Keep metadata bounded and never evaluate a site-supplied pattern.
export function catalogForKev(tools) {
  return tools.filter(tool => tool.inputs).map(({ name, description, inputs }) => ({
    name, description: description.slice(0, 120),
    inputs: inputs.map(({ key, description, required, rule }) => {
      const { type, minimum, maximum, minLength, maxLength, format, pattern } = rule;
      return { key, required, description: description.slice(0, 100),
        rule: { type, minimum, maximum, minLength, maxLength, format, pattern, enum: rule.enum } };
    }),
  }));
}

const numberWord = /^(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)$/i;
const separator = /^(?:an?|the|i|my|me|please|can|could|you|would|want|like|need|some|any|to|from|of|on|at|around|by|in|into|for|and|with|or|under|below|over|before|after|up|than|less|more|dollars?|usd|is|are|there|what|when|where|how|do|show|find|search|look|get|give|bring|put|add)$/i;
const keyOf = value => String(value).toLowerCase().replace(/[-_ ]+/g, ' ');
const identifier = key => /\b(?:id|identifier|code|sku)\b/.test(wordsOf(key));
const valid = (field, value) => {
  try { return value !== undefined && readInput(field, String(value)) === value; } catch { return false; }
};

// Each value must be traceable to a contiguous part of the user's request.
// Keep character offsets for masking, so enum labels, dates, and quantities
// don't become part of a free-text query. Never evaluate a site regex.
export function candidatesFor(text, inputs) {
  const tokens = [...text.matchAll(/\d{4}-\d{2}-\d{2}|\d{1,2}:\d\d|[-+]?\d+(?:,\d{3})*(?:\.\d+)?\b|[\p{L}\p{M}\d]+(?:[-_'][\p{L}\p{M}\d]+)*|[^\s]/gu)]
    .map(m => ({ word: m[0], start: m.index, end: m.index + m[0].length }));
  const options = inputs.map(() => []);
  const explicit = inputs.map(() => new Set());
  const relations = inputs.map(({ key }) => ['from', 'to'].find(role => roles[role].test(wordsOf(key))));
  const add = (i, value, previous) => {
    if (!valid(inputs[i], value)) return;
    if (!options[i].includes(value)) options[i].push(value);
    if (previous && previous.toLowerCase() === relations[i]) explicit[i].add(value);
  };
  // Index declared choices once, even if a field has a long list of IDs.
  const choices = new Map();
  let longest = 0;
  for (let i = 0; i < inputs.length; i++) {
    const { rule } = inputs[i];
    if (!rule.enum && rule.type !== 'boolean') continue;
    for (const value of rule.enum || [true, false]) {
      const target = keyOf(value);
      for (const label of target.length > 2 ? [target, target + 's'] : [target]) {
        longest = Math.max(longest, label.length);
        if (!choices.has(label)) choices.set(label, []);
        choices.get(label).push({ i, value });
      }
    }
  }
  for (let j = 0; j < tokens.length && longest; j++) {
    for (let k = j; k < tokens.length; k++) {
      const span = keyOf(text.slice(tokens[j].start, tokens[k].end));
      if (span.length > longest) break;
      const matches = choices.get(span);
      if (matches) {
        for (const { i, value } of matches) add(i, value, tokens[j - 1]?.word);
        for (let p = j; p <= k; p++) tokens[p].used = true;
      }
    }
  }
  for (let j = 0; j < tokens.length; j++) {
    const token = tokens[j];
    if (token.used) continue;
    if (/^\d{4}-\d\d-\d\d$/.test(token.word)) {
      const date = new Date(token.word);
      if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(token.word)) {
        inputs.forEach(({ rule }, i) => { if (rule.format === 'date') add(i, token.word); });
      }
      token.used = true;
      continue;
    }
    // Keep an identifier intact. A number beside a field name or "#"
    // can be an ID even if the schema also declares a numeric limit.
    if (/^[\p{L}\d_-]*\d[\p{L}\d_-]*$/u.test(token.word)) {
      const prefix = tokens[j - 1]?.word.toLowerCase();
      inputs.forEach(({ key, rule }, i) => {
        if (rule.type !== 'string' || rule.pattern || rule.format || rule.enum || !identifier(key)) return;
        if (/\p{L}/u.test(token.word) || prefix === '#' || wordsOf(key).split(' ').includes(prefix)) {
          add(i, token.word);
          token.used = true;
        }
      });
      if (token.used) continue;
    }
    if (!/^[-+]?\d+(?:,\d{3})*(?:\.\d+)?$/.test(token.word) && !numberWord.test(token.word)) continue;
    let last = j;
    while (numberWord.test(token.word) && numberWord.test(tokens[last + 1]?.word) && !tokens[last + 1].used) last++;
    const sign = tokens[j - 1];
    const negative = sign && /^(?:minus|negative|-)$/i.test(sign.word);
    if (negative) sign.used = true;
    const value = parseNumber((negative ? 'minus ' : '') + text.slice(token.start, tokens[last].end));
    if (value !== null) inputs.forEach(({ rule }, i) => {
      if (rule.type === 'number' || rule.type === 'integer') add(i, value);
      else if (rule.enum) add(i, String(value));
    });
    for (; j <= last; j++) tokens[j].used = true;
    j--;
  }
  const spans = [];
  const usable = t => t && !t.used && !separator.test(t.word) && /^\p{L}/u.test(t.word);
  for (let j = 0; j < tokens.length; j++) {
    if (!usable(tokens[j])) continue;
    let end = j;
    while (usable(tokens[end + 1]) && end - j < 5) end++;
    spans.push({ value: text.slice(tokens[j].start, tokens[end].end), previous: tokens[j - 1]?.word });
    j = end;
  }
  for (let i = 0; i < inputs.length; i++) {
    const { key, rule } = inputs[i];
    if (rule.type !== 'string' || rule.enum || rule.format) continue;
    if (rule.pattern) {
      // Recognize a fixed-length uppercase code without interpreting a regexp.
      const fixed = /^\^\[A-Z\]\{(\d{1,2})\}\$$/.exec(rule.pattern);
      if (fixed) for (const [j, { word, used }] of tokens.entries()) {
        if (!used && /^[A-Z]+$/.test(word) && word.length === Number(fixed[1])) add(i, word, tokens[j - 1]?.word);
      }
    } else if (!identifier(key)) for (const { value, previous } of spans) add(i, value, previous);
  }
  // Use the same explicit relations for text, codes and dropdowns. Preserve
  // the exact declared spelling when two fields share a list of choices.
  return options.map((values, i) => explicit[i].size === 1 ? [...explicit[i]] : values);
}

export function checkedSuggestion(text, tools, answer) {
  if (!Number.isInteger(answer?.index) || !Number.isFinite(answer.confidence) ||
      answer.confidence < 0.4 || answer.confidence > 1) return;
  const tool = tools[answer.index];
  if (!tool?.inputs || !answer.args || typeof answer.args !== 'object' || Array.isArray(answer.args)) return;
  const options = candidatesFor(text, tool.inputs);
  const args = {};
  for (const [key, value] of Object.entries(answer.args)) {
    const index = tool.inputs.findIndex(field => field.key === key);
    if (index < 0 || !options[index].includes(value)) return;
    args[key] = value;
  }
  return { tool, args };
}
