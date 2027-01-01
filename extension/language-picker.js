import { bundledPack, isBundled, megabytes, packFor, speechLanguages, speechPacks } from '../engine/languages.js';

// Both settings views use the same site preference. Switching to Auto keeps
// the last manual choice as a visible fallback for short or unclear speech.
export function languagePicker(parent, change, { onPage = false } = {}) {
  function row(id, name) {
    const label = document.createElement('label');
    label.className = 'line';
    const select = document.createElement('select');
    select.id = id;
    select.setAttribute('aria-label', name);
    for (const [code, title] of Object.entries(speechPacks[bundledPack].languages)) select.add(new Option(title, code));
    label.append(name, select);
    parent.append(label);
    return select;
  }
  const language = row('language', 'Spoken language');
  language.add(new Option('Auto-detect', 'auto'));
  const more = document.createElement('optgroup');
  more.label = 'Download on first use';
  more.append(...Object.entries(speechLanguages).filter(([code]) => !isBundled(code))
    .sort((a, b) => a[1].localeCompare(b[1], 'en')).map(([code, title]) => new Option(title, code)));
  language.append(more);
  const fallback = row('fallback', 'If unsure, use');
  const help = document.createElement('p');
  help.className = 'hint';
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
    fallback.parentElement.hidden = !autoDetect;
    help.hidden = !autoDetect && isBundled(code);
    help.textContent = autoDetect ? 'Chooses between English, Russian and Ukrainian. Short commands can be hard to identify.' :
      'Tiny asks before downloading this language (' + megabytes(packFor(code).size) + '). Speech stays on your device.';
    language.disabled = disabled;
    fallback.disabled = disabled || !autoDetect;
  };
}
