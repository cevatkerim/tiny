// Carry out spoken form commands through the page adapter. Values stay out of
// the command log, and no step here can reach a model provider.
import { coerceSpoken, nearest, parseForm, resolveSteps } from '../engine/form-fill.js';
import { send } from './bridge.js';

const quote = text => '“' + text + '”';
const title = field => quote(field.label || field.options?.slice(0, 2).map(o => o.label).join(' / ') || 'Unlabeled field');
const list = names => names.length < 2 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);

const refused = {
  password: field => title(field) + ' is a password field, so I can’t fill it in. Please type it yourself.',
  file: field => title(field) + ' needs a file. Please choose it yourself.',
  disabled: field => title(field) + ' is disabled on this page.',
  readonly: field => title(field) + ' is read-only.',
  rejected: field => 'The site didn’t accept the value for ' + title(field) + '.',
};

export async function planForm(text, page, embed, voice, language) {
  const scan = await send(page, 'fields');
  if (!scan?.fields?.length) return null;
  const { fields, current } = scan;
  const parsed = parseForm(text, fields, voice, language, fields.some(f => f.id === current));
  if (!parsed) return null;
  const meaning = texts => embed(texts).catch(() => texts.map(() => [1, 0]).map((v, i) => i ? [0, 1] : v));
  const steps = await resolveSteps(parsed.steps, fields, current, meaning, language);
  // Without clear form wording, only a field that fits makes this a form command.
  // Something like “X is Y” may still hold a personal value, so say so and
  // let the caller keep the text away from an optional cloud model.
  if (!parsed.sure && steps.some(step => !step.field)) return { unclear: true };
  const labels = [...new Set(steps.filter(s => s.field).map(s => title(s.field)))];
  const log = (parsed.filling ? 'Fill the form' : 'Form command') + (labels.length ? ' · ' + labels.join(', ') : '') + ' (values hidden)';
  return { ...parsed, language, steps, fields, meaning, log };
}

function missing({ where, target, self }) {
  if (self !== undefined) return 'I couldn’t tell which field part of that belongs to.';
  if (!where) return target ? 'I couldn’t find a field for ' + quote(target.trim().slice(0, 60)) + '.' : 'I couldn’t find a matching choice. Name the field too.';
  if (/^(?:this|that|current|same|focused|it)$/.test(where.order)) return 'Choose a field first. Try “focus on” and its name.';
  if (where.order === 'only') return 'There’s no ' + where.noun + ' here.';
  return 'There’s no ' + [where.order, where.noun || 'field'].join(' ') + ' here.';
}

export async function runForm(plan, page, { signal, voice }) {
  const filled = [], focused = [], problems = [];
  if (!plan.steps.length) {
    const open = plan.fields.filter(f => !f.locked);
    const first = open.find(f => f.value === '') || open[0];
    if (first && await send(page, 'focusField', { id: first.id }) === 'focused') {
      return { message: 'Ready. Say a field and its value, such as ' + quote((first.label || 'First name') + ' is …') + '.', acted: true };
    }
    return { message: 'No field on this page can be filled in.' };
  }
  for (const step of plan.steps) {
    signal.throwIfAborted();
    const { field, op, raw } = step;
    if (!field) { problems.push(missing(step)); continue; }
    const { id } = field;
    let request = { id }, note;
    if (op === 'focus' || field.locked) {
      // Show the visitor which field was meant, even if it must stay manual.
      const outcome = await send(page, 'focusField', request);
      if (outcome === 'focused') focused.push(field);
      else if (refused[outcome]) problems.push(refused[outcome](field));
      else throw new Error('Page changed');
      continue;
    }
    if (op === 'check' && !['checkbox', 'checks', 'radio'].includes(field.kind) || op === 'check' && field.kind !== 'checkbox' && !step.option) {
      await send(page, 'focusField', request);
      problems.push('Say which choice to check in ' + title(field) + '.');
      continue;
    }
    if (op === 'check') request = { ...request, checked: step.checked, options: step.option };
    else if (op === 'clear') {
      if (field.options && field.kind !== 'list' || ['checkbox', 'range', 'color'].includes(field.kind)) {
        problems.push(title(field) + ' can’t be cleared by voice.');
        continue;
      }
      request.value = '';
    } else if (op === 'append' && field.kind === 'text') {
      request = { ...request, value: raw.trim().replace(/^["“”„«»'‘’「」『』]+\s*|\s*["“”„«»'‘’「」『』]+([.!?。！？]?)$/g, '$1'), append: true };
      if (!request.value) { problems.push('I didn’t catch what to dictate.'); continue; }
    } else {
      const value = coerceSpoken(field, raw, { voice, language: plan.language });
      if (value.missing) {
        const index = await nearest(raw.trim(), field.options.map(o => o.label), plan.meaning);
        signal.throwIfAborted();
        if (index >= 0 && !field.options[index].blank) { value.options = [index]; delete value.error; }
      }
      if (value.error) {
        // Move there anyway, so the next attempt can say “this field”.
        await send(page, 'focusField', request);
        problems.push(value.error + ' for ' + title(field) + '.');
        continue;
      }
      Object.assign(request, value);
    }
    const outcome = await send(page, 'fillField', request);
    if (outcome === 'filled' || outcome === 'shortened') {
      filled.push(field);
      if (outcome === 'shortened') note = title(field) + ' was shortened to the site’s limit.';
      if (note) problems.push(note);
    } else if (refused[outcome]) problems.push(refused[outcome](field));
    else throw new Error('Page changed');
  }
  const names = [...new Set(filled.map(title))];
  const messages = [];
  if (names.length) messages.push((plan.steps.every(s => s.op === 'clear') ? 'Cleared ' : 'Filled ') + list(names) + '.');
  else if (focused.length) messages.push('Focused on ' + title(focused.at(-1)) + '.');
  return { message: [...messages, ...new Set(problems)].join('\n'), acted: !!(names.length || focused.length) };
}
