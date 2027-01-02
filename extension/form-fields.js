// Find, focus and fill form fields in the page. Runs only for a form command
// the visitor gave. Existing text is a local clue to what a field is for.
// Passwords are never read, and nothing here submits a form.
import { words } from '../engine/discover.js';
import { controlBox } from './control-geometry.js';

const controls = 'input,textarea,select,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]';
const ignored = '[data-tiny-assistant],[data-tiny-guide-highlight],[data-guide-ignore],[data-private],[data-sensitive],[inert]';
const buttons = ['button', 'submit', 'reset', 'image', 'hidden'];
const kinds = { email: 'email', tel: 'tel', url: 'url', number: 'number', range: 'range', color: 'color', date: 'date',
  time: 'time', month: 'month', 'datetime-local': 'datetime', checkbox: 'checkbox', radio: 'radio', file: 'file', password: 'password' };
const secret = /\b(?:password|passcode|passphrase|one time code|verification code)\b/i;
// The same on sites in other languages. Here a false alarm beats a leak.
const secretWords = new RegExp('(?<!\\p{L})(?:' + [
  'passwor[dt]|kennwort|contrase[ñn]|senha|palavra-passe|mot de passe|parola(?! chiave)|parol(?!\\p{L})|wachtwoord|wagwoord|l[öo]senord',
  'passord|adgangskode|kodeord|lykilor[ðd]|jelsz[óo]|salasana|parool|has[łl]o|hesl[oa]|gesl[oa]|lozink|slapta[žz]od|fjal[ëe]kalim',
  '[şs][iİ]fr[eə]|m[ậa]t kh[ẩa]u|(?:kata )?sandi(?!\\p{L})|kata laluan|best[äa]tigungscode|code de v[ée]rification|c[óo]digo de verifica',
  'codice di verifica|do[ğg]rulama kodu',
].join('|') + ')|парол|лозинк|код подтвержд|код підтвердж|κωδικ[όο]ς? πρ[όο]σβασης|συνθηματικ|סיסמ[הא]|كلمة (?:المرور|السر)|رمز عبور|گذرواژه' +
  '|پاس ?ورڈ|पासवर्ड|পাসওয়ার্ড|密[码碼]|验证码|驗證碼|パスワード|認証コード|確認コード|비밀번호|암호|인증번호|รหัสผ่าน', 'iu');
const datePattern = /\b[dmy]{1,4}[-/. ][dmy]{1,4}[-/. ][dmy]{1,4}\b/i;
const maxFields = 200, maxOptions = 300;
const clip = text => text.replace(/\s+/g, ' ').trim().slice(0, 160);

function textOf(node) {
  let text = '';
  for (const child of node.childNodes) {
    if (child.nodeType === 3) text += child.data;
    else if (child.nodeType === 1 && !child.matches(controls + ',button,datalist,script,style,template,svg,[aria-hidden="true"],[hidden]')) {
      text += ' ' + textOf(child) + ' ';
    }
  }
  return text;
}

function referenced(el) {
  return (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
    .map(id => el.getRootNode().getElementById?.(id)).filter(Boolean).map(textOf).join(' ');
}

// Plenty of forms print the label next to the input without connecting them.
function nearby(el) {
  for (let node = el, depth = 0; node && depth < 3; node = node.parentElement, depth++) {
    const before = node.previousElementSibling;
    if (before && !before.matches(controls) && !before.querySelector(controls + ',button')) {
      const text = clip(textOf(before));
      if (text && text.length <= 60) return text;
    }
    if (node.parentElement?.querySelectorAll(controls).length > 1) return '';
  }
  return '';
}

function labelOf(el) {
  const own = [[...el.labels || []].map(textOf).join(' '), referenced(el), el.getAttribute('aria-label') || ''].map(clip).filter(Boolean);
  const hints = [el.getAttribute('placeholder'), el.getAttribute('title')].map(text => clip(text || '')).filter(Boolean);
  const coded = [el.getAttribute('name'), el.id].map(text => clip(words(text || '').replace(/[[\].:]/g, ' ')))
    .filter(text => /\p{L}{2}/u.test(text) && !/\d{3}/.test(text));
  const all = [...own, ...own.length ? [] : [nearby(el)].filter(Boolean), ...hints, ...coded];
  return { label: all[0] || '', aliases: [...new Set(all.slice(1))].slice(0, 6) };
}

function groupOf(el) {
  const box = el.closest('fieldset,[role="group"],[role="radiogroup"]');
  if (!box) return { box: null, name: '' };
  const legend = [...box.children].find(child => child.localName === 'legend');
  return { box, name: clip(legend ? textOf(legend) : referenced(box) || box.getAttribute('aria-label') || '') };
}

const visual = el => ['checkbox', 'radio'].includes(el.type) && [...el.labels || []].find(label => label.contains(el)) || el;
function shown(el) {
  const choice = el.matches('input[type="checkbox" i],input[type="radio" i]');
  // Styled checkboxes hide the real input and draw the label instead.
  return [el, ...choice ? el.labels || [] : []].some((node, index) => {
    const box = node.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && box.right + scrollX > 0 && box.bottom + scrollY > 0 &&
      node.checkVisibility({ opacityProperty: index > 0 || !choice, visibilityProperty: true,
        checkOpacity: index > 0 || !choice, checkVisibilityCSS: true });
  });
}

function dayFirst(doc) {
  const language = doc.documentElement.lang || navigator.language;
  if (/^en$/i.test(language)) return false;
  try {
    const parts = new Intl.DateTimeFormat(language).formatToParts(new Date(2027, 0, 31));
    return parts.findIndex(p => p.type === 'day') < parts.findIndex(p => p.type === 'month') && parts[0].type !== 'year';
  } catch { return false; }
}

function lockOf(el, kind, label) {
  const complete = (el.getAttribute('autocomplete') || '').toLowerCase();
  // A “show password” button turns the field into plain text.
  if (kind === 'password' || /password|one-time-code/.test(complete) ||
      !['checkbox', 'radio', 'select'].includes(kind) && (secret.test(words(label + ' ' + (el.name || ''))) || secretWords.test(label.normalize('NFC')))) return 'password';
  if (kind === 'file') return 'file';
  if (el.matches(':disabled,[aria-disabled="true" i]')) return 'disabled';
  if (el.readOnly || el.getAttribute('aria-readonly') === 'true') return 'readonly';
}

// A date already in the box shows the order and separators the site expects.
function dateFormat(value) {
  const m = value.match(/^(\d{1,4})([-/.])(\d{1,2})\2(\d{2,4})$/);
  if (!m) return;
  const [, a, mark, b, c] = m;
  if (a.length === 4) return ['yyyy', 'mm', 'dd'].join(mark);
  const year = 'y'.repeat(c.length);
  if (+a > 12) return ['dd', 'mm', year].join(mark);
  if (+b > 12) return ['mm', 'dd', year].join(mark);
}

const number = value => value === '' || value == null || !Number.isFinite(Number(value)) ? undefined : Number(value);

function describe(el) {
  const type = el.localName === 'input' ? el.type : '';
  const { label, aliases } = labelOf(el);
  const group = groupOf(el).name;
  const field = { label, aliases, group, kind: el.localName === 'select' ? 'select' : kinds[type] || 'text' };
  const complete = (el.getAttribute('autocomplete') || '').toLowerCase().trim().split(/\s+/).at(-1);
  if (complete && !['on', 'off'].includes(complete)) field.autocomplete = complete;
  field.locked = lockOf(el, field.kind, label);
  if (field.locked === 'password') return field;
  if (el.localName === 'textarea' || el.isContentEditable) field.multiline = true;
  const value = el.isContentEditable ? el.innerText : el.localName === 'select' ? el.selectedOptions[0]?.label : el.value;
  if (!['checkbox', 'radio', 'file', 'color', 'range'].includes(field.kind)) field.value = clip(value || '');
  if (field.kind === 'select') {
    field.multiple = el.multiple;
    field.options = [...el.options].slice(0, maxOptions).map((option, index) => ({ label: clip(option.label || option.text),
      value: clip(option.value), blank: option.disabled || !option.value ||
        !index && /^(?:-|(?:please )?(?:select|choose|pick|open)\b)/i.test(option.text.trim()) }));
  } else if (el.list) {
    field.kind = 'list';
    field.options = [...el.list.options].slice(0, maxOptions).map(option => ({ label: clip(option.value), value: clip(option.label) }));
  } else if (field.kind === 'number' || field.kind === 'range') {
    field.min = number(el.min) ?? (field.kind === 'range' ? 0 : undefined);
    field.max = number(el.max) ?? (field.kind === 'range' ? 100 : undefined);
  } else if (field.kind === 'text' && !field.multiline) {
    const hint = [el.getAttribute('data-date-format'), el.getAttribute('data-format'), el.placeholder].find(text => datePattern.test(text || '')) ||
      dateFormat(field.value);
    if (hint || /\b(?:date|birthday|dob)\b/i.test(label) || /date-?picker/i.test(el.className + ' ' + el.id)) {
      field.kind = 'datedText';
      if (hint) field.format = hint;
    }
    if (field.autocomplete === 'username' || /^user ?name$/i.test(label)) field.username = true;
    if (/^(?:given|family|additional)-name$|^name$/.test(field.autocomplete) || /^(?:(?:first|last|full|middle) )?name\b/i.test(label)) field.person = true;
  }
  if (['datedText', 'date', 'datetime'].includes(field.kind)) field.dayFirst = dayFirst(el.ownerDocument);
  return field;
}

export function createForms(onFocus) {
  const ids = new WeakMap(), marks = new Map();
  let live = new Map(), current, watching, timer, nextId = 0;

  function collect() {
    const found = [];
    let budget = 24000;
    (function visit(root) {
      for (const el of root.querySelectorAll('*')) {
        if (--budget < 0 || found.length >= maxFields * 2) return;
        if (el.shadowRoot && !el.matches(ignored)) visit(el.shadowRoot);
        else if (el.localName === 'iframe' && el.contentDocument && shown(el)) visit(el.contentDocument);
        if (el.matches(controls) && !buttons.includes(el.type) && !el.closest(ignored) &&
            !el.parentElement?.closest('[contenteditable=""],[contenteditable="true"]') && shown(el)) found.push(el);
      }
    })(document);
    return found;
  }

  function id(el) {
    if (!ids.has(el)) ids.set(el, 'field-' + ++nextId);
    return ids.get(el);
  }

  // One row per question. Radios always belong together. Checkboxes do only
  // when the page names the group, as in “Interests”.
  function list() {
    const all = collect(), used = new Set(), rows = [];
    for (const el of all) {
      if (used.has(el)) continue;
      const field = describe(el), { box, name } = groupOf(el);
      const radios = field.kind === 'radio' && all.filter(other => other === el ||
        other.type === 'radio' && el.name && other.name === el.name && other.form === el.form);
      const boxes = field.kind === 'checkbox' && name && el.name && all.filter(other => other.type === 'checkbox' &&
        other.name === el.name && groupOf(other).box === box);
      const parts = radios || boxes?.length > 1 && boxes;
      if (parts) {
        parts.forEach(part => used.add(part));
        const open = parts.filter(part => !part.disabled);
        Object.assign(field, { kind: radios ? 'radio' : 'checks', multiple: !radios, label: name,
          aliases: [clip(words(el.name))].filter(Boolean), group: '', locked: open.length ? undefined : 'disabled',
          options: open.map(part => ({ label: labelOf(part).label, value: part.value === 'on' ? '' : clip(part.value) })) });
        rows.push({ el, parts: open, field });
      } else rows.push({ el, field });
      if (rows.length >= maxFields) break;
    }
    // A search box in the page header shouldn't be “the first field”.
    const counts = new Map();
    for (const { el } of rows) counts.set(el.form || null, (counts.get(el.form || null) || 0) + 1);
    const main = current?.isConnected && rows.some(row => holds(row, current)) ? current.form
      : [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    rows.sort((a, b) => ((a.el.form || null) !== (main || null)) - ((b.el.form || null) !== (main || null)));
    live = new Map(rows.map(row => [id(row.el), row]));
    const active = rows.find(row => holds(row, current));
    return { current: active && id(active.el), fields: rows.map(row => ({ id: id(row.el), ...row.field })) };
  }
  const holds = (row, el) => !!el && (row.el === el || !!row.parts?.includes(el));

  // The glow is a separate layer. It can't disturb the site's own styles.
  function mark(el, name) {
    let entry = marks.get(el);
    if (!entry) {
      const layer = document.createElement('div');
      layer.setAttribute('aria-hidden', 'true');
      layer.setAttribute('data-tiny-guide-highlight', '');
      layer.style.cssText = 'all:initial;position:fixed;pointer-events:none;z-index:2147483646;box-sizing:border-box;opacity:0;transition:opacity .35s,box-shadow .35s,background .35s';
      document.documentElement.append(layer);
      const radius = getComputedStyle(visual(el)).borderRadius;
      layer.style.borderRadius = parseFloat(radius) ? radius : '6px';
      marks.set(el, entry = { layer });
    }
    if (name === 'filled') {
      clearTimeout(entry.fade);
      entry.filled = true;
      entry.fade = setTimeout(() => { entry.filled = false; paint(); }, 6000);
    }
    paint();
    requestAnimationFrame(() => { entry.layer.style.opacity = '1'; });
    timer ??= setInterval(place, 200);
  }
  function paint() {
    for (const [el, entry] of marks) {
      const focused = el === current;
      if (!entry.filled && !focused) { drop(el, true); continue; }
      entry.layer.setAttribute('data-state', [entry.filled && 'filled', focused && 'focused'].filter(Boolean).join(' '));
      entry.layer.style.background = entry.filled ? '#ffc23d14' : 'transparent';
      entry.layer.style.boxShadow = (focused ? '0 0 0 2px #ffc23dd9' : '0 0 0 1px #ffc23d66') +
        (entry.filled ? ',0 0 12px 2px #ffc23d4d' : '');
    }
    place();
  }
  function place() {
    for (const [el, { layer }] of marks) {
      const box = controlBox(visual(el), false);
      if (!el.isConnected || box.reason) { drop(el); continue; }
      const space = visual(el) === el ? 0 : 3;
      Object.assign(layer.style, { left: box.left - space + 'px', top: box.top - space + 'px',
        width: box.width + space * 2 + 'px', height: box.height + space * 2 + 'px' });
    }
    if (!marks.size) { clearInterval(timer); timer = null; }
  }
  function drop(el, fade) {
    const entry = marks.get(el);
    if (!entry) return;
    marks.delete(el);
    clearTimeout(entry.fade);
    entry.layer.style.opacity = '0';
    if (fade) setTimeout(() => entry.layer.remove(), 400);
    else entry.layer.remove();
  }

  function setCurrent(el, label) {
    current = el;
    if (el) mark(el, 'focused');
    else paint();
    onFocus(el ? label || 'Unlabeled field' : '');
  }
  const caption = ({ field }) => field.label || field.options?.map(o => o.label).slice(0, 2).join(' / ') || '';

  // Follow the visitor's own clicks and tabbing too, so “next field” starts
  // where they are. Only the label is read.
  function watch() {
    if (watching) return;
    watching = new AbortController();
    const options = { capture: true, passive: true, signal: watching.signal };
    document.addEventListener('focusin', event => {
      const el = event.composedPath()[0];
      if (!el?.matches?.(controls) || buttons.includes(el.type) || el.closest(ignored) || el === current) return;
      const label = ['radio', 'checkbox'].includes(el.type) ? groupOf(el).name || labelOf(el).label : labelOf(el).label;
      setCurrent(el, label);
    }, options);
    document.addEventListener('pointerdown', event => {
      const path = event.composedPath(), [target] = path;
      // Tapping the assistant to speak must not lose the visitor's place.
      if (!current || !target?.closest || path.some(node => node.matches?.(ignored)) || target.closest(ignored + ',' + controls + ',label')) return;
      setCurrent(null);
    }, options);
    for (const name of ['scroll', 'resize']) window.addEventListener(name, place, options);
  }

  function clear() {
    for (const el of [...marks.keys()]) drop(el);
    place();
    current = null;
    onFocus('');
  }
  function destroy() {
    watching?.abort();
    watching = null;
    live.clear();
    clear();
  }

  function focus(row, el = row.el) {
    setCurrent(el, caption(row));
    el.focus({ preventScroll: true });
    const box = controlBox(visual(el), false);
    // Keep clear of the assistant at the bottom of the window.
    if (box.reason || box.top < 60 || box.top + box.height > innerHeight - 130) {
      visual(el).scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
    place();
  }

  function write(el, value, append) {
    const view = el.ownerDocument.defaultView;
    const old = el.isContentEditable ? el.innerText.replace(/\n$/, '') : el.value;
    let next = append && old ? old + (/\s$/.test(old) ? '' : ' ') + value : value;
    const limit = el.maxLength > 0 ? el.maxLength : Infinity, short = next.length > limit;
    if (short) next = next.slice(0, limit);
    if (el.isContentEditable) {
      // Rich editors keep their own model and only accept real edits.
      const range = el.ownerDocument.createRange(), selection = view.getSelection();
      range.selectNodeContents(el);
      if (append) range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
      const inserted = append && old && !/\s$/.test(old) ? ' ' + value : value;
      el.ownerDocument.execCommand(inserted ? 'insertText' : 'delete', false, inserted);
      return el.innerText.includes(value) ? 'filled' : 'rejected';
    }
    const type = el.localName === 'textarea' ? view.HTMLTextAreaElement : view.HTMLInputElement;
    const send = (name, Type, init) => el.dispatchEvent(new view[Type](name, { bubbles: true, composed: true, ...init }));
    // The prototype's setter lets React and similar frameworks see the edit.
    // Scripted date boxes listen for keys, so end with a neutral key press.
    send('keydown', 'KeyboardEvent', { key: 'Unidentified' });
    Object.getOwnPropertyDescriptor(type.prototype, 'value').set.call(el, next);
    send('input', 'InputEvent', { inputType: 'insertReplacementText', data: value });
    send('keyup', 'KeyboardEvent', { key: 'Unidentified' });
    send('change', 'Event');
    if (next && !el.value) return 'rejected';
    return short ? 'shortened' : 'filled';
  }

  function act(request) {
    const row = live.get(request.id);
    if (!row || !row.el.isConnected || !shown(row.el)) return 'stale';
    const fresh = describe(row.el);
    if (!row.parts && (fresh.label !== row.field.label || fresh.kind !== row.field.kind)) return 'stale';
    const locked = row.parts ? row.field.locked : fresh.locked;
    if (locked === 'disabled') return locked;
    if (locked || request.op === 'focusField') {
      focus(row);
      return locked || 'focused';
    }
    let el = row.el, outcome = 'filled';
    if (row.parts) {
      const chosen = request.options.map(index => row.parts[index]);
      if (chosen.some((part, i) => !part?.isConnected || part.disabled || labelOf(part).label !== row.field.options[request.options[i]].label)) return 'stale';
      for (const part of chosen) {
        focus(row, el = part);
        // A click runs the site's own handlers. Nothing else is clicked.
        if (part.checked !== (request.checked !== false)) part.click();
        if (part.checked !== (request.checked !== false)) outcome = 'rejected';
        else mark(part, 'filled');
      }
      return outcome;
    }
    focus(row);
    if (fresh.kind === 'checkbox') {
      if (el.checked !== request.checked) el.click();
      if (el.checked !== request.checked) return 'rejected';
    } else if (fresh.kind === 'select') {
      const wanted = new Set(request.options);
      if (request.options.some(index => clip(el.options[index]?.label || '') !== row.field.options[index].label)) return 'stale';
      if (el.multiple) [...el.options].forEach((option, index) => { option.selected = wanted.has(index); });
      else el.selectedIndex = request.options[0];
      for (const name of ['input', 'change']) el.dispatchEvent(new Event(name, { bubbles: true, composed: true }));
      if (!el.options[request.options[0]]?.selected) return 'rejected';
    } else {
      if (typeof request.value !== 'string') return 'stale';
      outcome = write(el, request.value, request.append === true);
      if (outcome === 'rejected') return outcome;
    }
    mark(el, 'filled');
    return outcome;
  }

  return { list, act, watch, clear, destroy };
}
