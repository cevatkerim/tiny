import { speechLanguages } from '../engine/languages.js';

// Both settings views use the same site preference. Switching to Auto keeps
// the last manual choice as a visible fallback for short or unclear speech.
export function languagePicker(parent, change, { onPage = false } = {}) {
  function row(id, name) {
    const label = document.createElement('label');
    label.className = 'line';
    const select = document.createElement('select');
    select.id = id;
    select.setAttribute('aria-label', name);
    for (const [code, title] of Object.entries(speechLanguages)) select.add(new Option(title, code));
    label.append(name, select);
    parent.append(label);
    return select;
  }
  const language = row('language', 'Spoken language');
  language.add(new Option('Auto-detect', 'auto'));
  const fallback = row('fallback', 'If unsure, use');
  const help = document.createElement('p');
  help.className = 'hint';
  help.textContent = 'Short commands can be hard to identify.';
  parent.append(help);
  language.onchange = event => {
    if ((!onPage || event.isTrusted) && !language.disabled) change(language.value === 'auto' ?
      { autoDetect: true } : { autoDetect: false, language: language.value });
  };
  fallback.onchange = event => {
    if ((!onPage || event.isTrusted) && !fallback.disabled) change({ language: fallback.value });
  };
  return ({ language: code, autoDetect }, disabled = false) => {
    language.value = autoDetect ? 'auto' : code;
    fallback.value = code;
    fallback.parentElement.hidden = help.hidden = !autoDetect;
    language.disabled = disabled;
    fallback.disabled = disabled || !autoDetect;
  };
}
