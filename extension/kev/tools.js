import { candidatesFor } from '../tool-candidates.js';
import { roles, wordsOf } from '../webmcp.js';

const none = 'none';
const brief = text => text.replace(/\s+/g, ' ').trim().split('.')[0].slice(0, 55);
const score = result => Number.isFinite(result?.confidence) && result.confidence >= 0 && result.confidence <= 1
  ? result.confidence : 0;
const question = (instructions, labels) => ({ type: 'choice', instructions, options: [...labels, none] });

// Score the signatures and the descriptions independently in one forward
// pass. Opaque operation names can still be resolved from their descriptions.
// Site metadata is option text only. Never let a model generate an operation.
export async function decideWebTool(kev, text, tools) {
  const miss = { index: -1, confidence: 0, args: {} };
  if (!tools.length || tools.length > 32 || !text || text.length > 280) return miss;
  const candidates = tools.map(t => candidatesFor(text, t.inputs));
  const signatures = [], meanings = [];
  for (const [i, { name, description, inputs }] of tools.entries()) {
    const mentioned = [];
    const keys = inputs.map((field, j) => {
      const values = candidates[i][j];
      if (!field.rule.enum || values.length !== 1) return field.key;
      const value = String(values[0]).slice(0, 40);
      mentioned.push(value);
      return field.key + ': ' + value;
    });
    signatures.push(wordsOf(name) + ' (' + keys.join(', ').slice(0, 96) + ')');
    meanings.push((wordsOf(name) + ' ' + brief(description) + ' ' + mentioned.join(' ').slice(0, 64)).trim());
  }
  // Bound WASM work without silently dropping competing tools.
  const menus = [signatures, meanings];
  if (menus.some(labels => new Set(labels).size !== labels.length || labels.includes(none)) ||
      menus.flat().join('').length > 2600) return miss;
  const picks = await kev.decide(text, [
    question('Which action would help the user?', signatures),
    question('Which task best matches this request?', meanings),
  ]);
  const votes = picks.map((result, i) => ({ index: menus[i].indexOf(result.choice), confidence: score(result) }))
    .filter(v => v.index >= 0 && v.confidence >= 0.4);
  if (!votes.length || votes.some(v => v.index !== votes[0].index)) return miss;
  const { index } = votes[0];
  const confidence = Math.max(...votes.map(v => v.confidence));
  const args = await bindFields(kev, text, tools[index].inputs, candidates[index]);
  return { index, confidence, args, uncertain: votes.length < 2 };
}

async function bindFields(kev, text, inputs, options) {
  const args = {}, questions = [], slots = [];
  for (const [i, values] of options.entries()) {
    const { key, rule, description } = inputs[i];
    if (!values.length || values.length > 8 || values.includes(none)) continue;
    const shared = options.flatMap((other, j) => other.length === 1 && other[0] === values[0] ? [j] : []);
    // When one value could fill multiple fields, ask which field it belongs
    // to, instead of asking the model to pick the same value multiple times.
    if (values.length === 1 && shared.length > 1) {
      if (shared[0] !== i || questions.length >= 5) continue;
      const keys = shared.map(j => wordsOf(inputs[j].key));
      if (new Set(keys).size !== keys.length || keys.includes(none)) continue;
      questions.push(question('Which field does ' + values[0] + ' belong to?', keys));
      slots.push(keys.map((option, k) => ({ option, key: inputs[shared[k]].key, value: values[0] })));
      continue;
    }
    const related = roles.from.test(wordsOf(key)) || roles.to.test(wordsOf(key));
    if (values.length === 1 && (rule.enum || rule.type !== 'string' || rule.format || rule.pattern || related)) {
      args[key] = values[0];
      continue;
    }
    if (rule.enum || questions.length >= 5) continue;
    const label = wordsOf(key) + (description ? ': ' + brief(description) : '');
    questions.push(question('What is the ' + label + '?', values.map(String)));
    slots.push(values.map(value => ({ option: String(value), key, value })));
  }
  if (questions.length) {
    const results = await kev.decide(text, questions);
    for (const [j, result] of results.entries()) {
      if (score(result) < 0.55) continue;
      const match = slots[j].find(s => s.option === result.choice);
      if (match) args[match.key] = match.value;
    }
  }
  // A single mention cannot establish two different fields.
  const counts = Object.values(args);
  for (const [key, value] of Object.entries(args)) if (counts.indexOf(value) !== counts.lastIndexOf(value)) delete args[key];
  return args;
}
