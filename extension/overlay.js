import { ArrowUp, ArrowUpRight, AudioLines, Bug, ChevronDown, ChevronLeft, ChevronRight, FileText,
  Wrench, Keyboard, Link2, LoaderCircle, Mic, MousePointer2, Power, Settings, Square, TextCursorInput, X, createElement } from 'lucide';
import font from '@fontsource-variable/albert-sans/files/albert-sans-latin-wght-normal.woff2?inline';
import css from './overlay.css?inline';
import { preferences as normalize, toolTrustHint } from './preferences.js';
import { mountSiteTools } from './tool-panel.js';
import { languagePicker } from './language-picker.js';

const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));
const icon = glyph => createElement(glyph, { 'aria-hidden': 'true', 'stroke-width': 1.8 });
const calls = { idle: 'Talk to Tiny', loading: 'Preparing…', permission: 'Allow mic',
  listening: 'Finish now', finishing: 'Transcribing…', looking: 'Finding…' };

export function mountOverlay(send, preferences, authorize) {
  const life = new AbortController();
  const host = document.createElement('div');
  host.setAttribute('data-guide-ignore', '');
  host.setAttribute('data-tiny-assistant', '');
  const root = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];
  // A buffer keeps font loading local even on sites that disallow data URLs.
  const bytes = Uint8Array.from(atob(font.split(',')[1]), c => c.charCodeAt(0));
  const face = new FontFace('TinyAlbert', bytes, { weight: '100 900' });
  document.fonts.add(face);
  face.load().catch(() => {});

  let prefs = normalize(preferences), state = { mode: 'idle', ready: false };
  let panel = '', inside = false, hold = false, hidden = false, timer, lastSuggestions;
  const on = (el, event, fn, capture = false) => el.addEventListener(event, e => {
    if (e.isTrusted) fn(e);
  }, { capture, signal: life.signal });
  function add(parent, tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  }
  function button(parent, cls, label, glyph, click) {
    const el = add(parent, 'button', cls);
    el.type = 'button';
    el.setAttribute('aria-label', label);
    el.title = label;
    if (glyph) el.append(icon(glyph));
    // Bind actions to private nodes, never to events or IDs on the host.
    el.addEventListener('click', e => {
      if (!e.isTrusted || !el.isConnected || life.signal.aborted || el.disabled) return;
      wake();
      click();
    });
    return el;
  }

  const dock = add(root, 'div', 'dock');
  dock.setAttribute('role', 'region');
  dock.setAttribute('aria-label', 'Tiny Assistant');
  const handle = button(root, 'handle', 'Show Tiny Assistant (Alt+Shift+S)', null, reveal);
  handle.setAttribute('aria-keyshortcuts', 'Alt+Shift+S');
  const hints = add(dock, 'div', 'panel hints');
  hints.setAttribute('role', 'group');
  hints.setAttribute('aria-label', 'Suggestions');
  const result = add(dock, 'div', 'panel result');
  const message = add(result, 'div', 'message');
  message.setAttribute('role', 'status');
  const dismiss = button(result, 'close dismiss', 'Dismiss result', X, () => send('dismiss'));
  const actions = add(result, 'div', 'actions');
  const pager = add(actions, 'div', 'pager');
  button(pager, 'previous', 'Previous result', ChevronLeft, () => send('previous'));
  const count = add(pager, 'span');
  count.setAttribute('aria-live', 'polite');
  button(pager, 'next', 'Next result', ChevronRight, () => send('next'));
  const follow = button(actions, 'follow', 'Open', null, () => send('follow'));
  const followText = add(follow, 'span');
  follow.append(icon(ArrowUpRight));

  const field = add(dock, 'div', 'field');
  field.hidden = true;
  field.setAttribute('role', 'note');
  field.append(icon(TextCursorInput));
  add(field, 'small', '', 'Focused');
  const fieldName = add(field, 'span');

  const options = add(dock, 'div', 'panel options');
  const brand = add(options, 'div', 'brand');
  brand.append(icon(AudioLines), 'Tiny Assistant');
  const site = add(brand, 'span');
  button(brand, 'close', 'Close settings', X, () => toggle('options'));
  const showLanguage = languagePicker(add(options, 'div', 'speech'), value => {
    configure(value);
    send('preferences', value);
  }, { onPage: true });
  const show = add(options, 'div', 'label', 'Show voice bar');
  add(show, 'kbd', '', 'Alt + Shift + S');
  const modes = add(options, 'div', 'modes');
  const choices = [
    ['hover', 'On hover'], ['always', 'Always'], ['manual', 'Manually'],
  ].map(([value, name]) => {
    const el = button(modes, '', name, null, () => change('reveal', value));
    el.append(name);
    return [value, el];
  });
  const hint = add(options, 'p', 'hint');
  const settings = [['dim', 'Dim when idle'], ['suggestions', 'Show suggestions']];
  if (!import.meta.env.EVENT_PAGE) settings.push(['voiceFollowUp', 'Listen for site tool replies'],
    ['handsFreeTools', 'Hands-free site tools']);
  const switches = settings.map(([key, title]) => {
    const el = button(options, 'toggle', title, null, () => change(key, !prefs[key]));
    el.setAttribute('role', 'switch');
    el.append(title);
    add(el, 'span');
    return [key, el];
  });
  if (!import.meta.env.EVENT_PAGE) add(options, 'p', 'hint', toolTrustHint);
  const tools = add(options, 'div', 'tools');
  button(tools, 'debug', 'Open debug panel', Bug, () => {
    toggle('options');
    send('debug');
  }).append('Debug panel');
  button(tools, 'disable', 'Disable on this site', Power, () => send('disable')).append('Disable on this site');

  let hasTools = false;
  const siteTools = mountSiteTools({ dock, add, button, toggle, authorize, life: life.signal,
    findOnPage: text => send('findOnPage', text),
    cancelReply: id => send('cancelReply', id),
    available(value) {
      hasTools = value;
      paint();
    },
  });
  const bar = add(dock, 'div', 'bar');
  const talk = button(bar, 'talk', calls.idle, null, () => send('talk'));
  const mic = add(talk, 'span', 'mic');
  const label = add(talk, 'span', 'call');
  const waveform = add(talk, 'span', 'wave');
  waveform.setAttribute('aria-hidden', 'true');
  [4, 6, 9, 5, 12, 19, 10, 7, 16, 25, 16, 9, 13, 20, 12, 8, 15, 11, 6, 9, 5, 4].forEach((size, i) => {
    const line = add(waveform, 'i');
    line.style.height = size + 'px';
    line.style.animationDelay = (-i * 73) + 'ms';
  });
  const progress = add(bar, 'progress');
  progress.max = 1;
  progress.setAttribute('aria-label', 'Preparing voice');
  const typing = add(bar, 'div', 'typing');
  button(typing, 'back', 'Back to voice', Mic, () => toggle('typing'));
  const input = add(typing, 'input');
  input.setAttribute('aria-label', 'Type a command');
  input.placeholder = 'Type a command…';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.maxLength = 500;
  input.enterKeyHint = 'send';
  const submit = button(typing, 'submit', 'Run command', ArrowUp, submitText);
  const keyboard = button(bar, 'keyboard', 'Type a command', Keyboard, () => toggle('typing'));
  const wrench = button(bar, 'webmcp', 'Site tools', Wrench, () => {
    if (panel !== 'site') siteTools.open();
    toggle('site');
  });
  const gear = button(bar, 'gear', 'Assistant settings', Settings, () => toggle('options'));
  const minimize = button(bar, 'minimize', 'Minimize Tiny Assistant', ChevronDown, collapse);
  const cancel = button(bar, 'cancel', 'Cancel', X, () => send('cancel'));

  function submitText() {
    const text = input.value.trim();
    if (!text || input.disabled || panel !== 'typing') return;
    input.value = '';
    toggle('typing');
    send('type', text);
  }

  function change(key, value) {
    configure({ [key]: value });
    send('preferences', { ...prefs });
  }

  function configure(next) {
    prefs = normalize({ ...prefs, ...next });
    if (prefs.reveal === 'always') hidden = false;
    paint();
    wake();
  }

  function setPanel(view) {
    if (panel === 'site' && view !== 'site') siteTools.clear();
    panel = view;
  }
  function toggle(view, force = false) {
    setPanel(panel === view && !force ? '' : view);
    if (view === 'site' && panel) hidden = false;
    paint();
    if (panel === 'typing') input.focus({ preventScroll: true });
    else if (panel === 'options' && gear.matches(':focus-visible')) {
      options.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
    } else if (!panel) {
      input.value = '';
      (view === 'typing' ? keyboard : view === 'site' ? wrench : gear).focus({ preventScroll: true });
    }
    wake();
  }

  function paint() {
    const idle = state.mode === 'idle', type = panel === 'typing';
    dock.hidden = hidden;
    handle.hidden = !hidden;
    options.hidden = panel !== 'options';
    gear.setAttribute('aria-expanded', String(!options.hidden));
    site.textContent = state.host || '';
    showLanguage(prefs, !idle);
    for (const [value, el] of choices) el.setAttribute('aria-pressed', String(prefs.reveal === value));
    if (!options.hidden) hint.textContent = {
      hover: 'Move to the bottom center or tap the gold handle.',
      manual: 'Tap the gold handle or use the shortcut to show Tiny.',
      always: 'The bar stays in view until you minimize it.',
    }[prefs.reveal];
    for (const [key, el] of switches) el.setAttribute('aria-checked', String(!!prefs[key]));
    typing.hidden = !type;
    input.disabled = !state.ready || !idle || !type;
    submit.disabled = input.disabled || !input.value.trim();
    keyboard.disabled = !state.ready;
    talk.hidden = type;
    gear.hidden = keyboard.hidden = !idle || type;
    bar.classList.toggle('has-tools', hasTools);
    wrench.hidden = !hasTools || !idle || type;
    wrench.setAttribute('aria-expanded', String(panel === 'site'));
    minimize.hidden = !idle;
    cancel.hidden = idle;
    result.hidden = !state.message || !!panel;
    dismiss.hidden = !idle;
    actions.hidden = !idle || !(state.follow || state.pager);
    pager.hidden = !state.pager;
    follow.hidden = !state.follow;
    hints.hidden = panel === 'site' || !options.hidden || !result.hidden || !idle || !prefs.suggestions ||
      !state.ready || !state.suggestions?.length;
  }

  function update(next) {
    if (life.signal.aborted) return;
    const prev = state;
    state = { ...state, ...next };
    const mode = state.mode, idle = mode === 'idle', live = mode === 'listening';
    waveform.style.setProperty('--level', clamp(state.level));
    progress.value = clamp(state.progress);
    // The controller sends complete snapshots even for audio frames.
    if (!idle && mode === prev.mode && prev.message === state.message && prev.call === state.call &&
        state.toolReply === prev.toolReply) return;
    if (!idle && !(panel === 'site' && (mode === 'looking' || state.toolReply))) setPanel('');
    siteTools.listening(state.toolReply, mode);
    if (prev.mode !== mode || !mic.firstChild) {
      bar.dataset.mode = mode;
      mic.replaceChildren(icon(idle ? Mic : live ? Square : LoaderCircle));
    }
    const call = state.call || calls[mode];
    talk.title = label.textContent = call;
    talk.setAttribute('aria-label', call);
    talk.disabled = !live && (!idle || !state.ready);
    progress.hidden = mode !== 'loading';
    if (state.message !== prev.message) message.textContent = state.message || '';
    count.textContent = state.pager || '';
    follow.title = followText.textContent = state.follow || '';
    follow.setAttribute('aria-label', state.follow || 'Open');
    const list = state.suggestions?.slice(0, 3) || [];
    const key = JSON.stringify(list);
    if (key !== lastSuggestions) {
      lastSuggestions = key;
      hints.replaceChildren();
      for (const { id, title, kind } of list) {
        const glyph = kind === 'article' || kind === 'page' ? FileText : kind === 'link' || kind === 'nav' ? Link2 : MousePointer2;
        const row = button(hints, 'suggest', title, glyph, () => {
          setPanel('');
          paint();
          send('suggest', id);
        });
        add(row, 'span', '', title);
        row.append(icon(ArrowUpRight));
      }
    }
    if (mode !== prev.mode || state.message && state.message !== prev.message) reveal();
    else paint();
  }

  function wake() {
    clearTimeout(timer);
    dock.classList.remove('dim');
    if (life.signal.aborted || hidden || inside || panel || state.mode !== 'idle' || root.activeElement?.matches(':focus-visible')) return;
    timer = setTimeout(() => {
      if (prefs.dim) dock.classList.add('dim');
      if (prefs.reveal !== 'always') timer = setTimeout(collapse, 2200);
    }, state.message ? 11000 : 4000);
  }
  function collapse() {
    if (state.mode !== 'idle') return;
    hidden = true;
    hold = inside;
    input.value = '';
    inside = false;
    setPanel('');
    clearTimeout(timer);
    paint();
  }
  function reveal() {
    if (life.signal.aborted) return;
    hidden = hold = false;
    paint();
    wake();
  }

  on(dock, 'pointerenter', e => { if (e.pointerType === 'mouse') { inside = true; wake(); } });
  on(dock, 'pointerleave', () => { inside = false; wake(); });
  on(dock, 'focusout', () => queueMicrotask(wake));
  on(dock, 'focusin', wake);
  // Some messaging apps refocus the composer on every focus event.
  // Keep the bar's trusted focus events out of document-level handlers.
  for (const event of ['focus', 'focusin']) {
    on(window, event, e => {
      if (e.target === host) {
        e.stopPropagation();
        wake();
      }
    }, true);
  }
  on(window, 'pointermove', e => {
    if (!hidden || prefs.reveal !== 'hover' || e.pointerType !== 'mouse') return;
    const near = innerHeight - e.clientY < 56 && Math.abs(e.clientX - innerWidth / 2) < 170;
    if (!near) hold = false;
    else if (!hold) reveal();
  });
  on(window, 'pointerdown', e => {
    if (panel && e.target !== host) { setPanel(''); paint(); wake(); }
  }, true);
  for (const event of ['keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'paste', 'copy', 'cut', 'compositionstart', 'compositionupdate', 'compositionend']) {
    on(window, event, e => {
      const shortcut = e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyS';
      if (e.target !== host && !shortcut) return;
      if (event === 'input') {
        submit.disabled = !input.value.trim();
        if (panel === 'site') siteTools.edited(root.activeElement);
      }
      e.stopImmediatePropagation();
      if (event !== 'keydown' || e.isComposing) return;
      if (shortcut) {
        e.preventDefault();
        setPanel('');
        reveal();
        (talk.disabled ? (cancel.hidden ? gear : cancel) : talk).focus({ preventScroll: true });
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (panel) toggle(panel);
        else if (state.mode !== 'idle') send('cancel');
        else if (state.message) send('dismiss');
        else collapse();
      } else if (e.key === 'Enter' && root.activeElement === input) {
        e.preventDefault();
        submitText();
      } else if (e.key === 'Enter' && root.activeElement?.classList.contains('tool-reply')) {
        e.preventDefault();
        siteTools.applyReply();
      }
    }, true);
  }
  for (const event of ['click', 'pointerdown', 'pointerup', 'contextmenu']) {
    on(root, event, e => e.stopPropagation());
  }
  document.documentElement.append(host);
  update({mode:'idle', ready:false});
  if (prefs.reveal === 'manual') collapse();
  else reveal();
  return {
    update, configure, reveal,
    offerTool: siteTools.offer,
    toolDecision: siteTools.decide,
    toolReply: siteTools.reply,
    resetTools() { if (panel === 'site') { setPanel(''); paint(); } },
    // Show where a form command will land. Doesn't open a minimized bar.
    focus(label) {
      field.hidden = !label;
      field.title = fieldName.textContent = label;
    },
    mask(value) {
      for (const el of [dock, handle]) el.style.display = value ? 'none' : '';
    },
    get connected() { return host.isConnected && host.parentElement === document.documentElement; },
    destroy() {
      life.abort();
      clearTimeout(timer);
      document.fonts.delete(face);
      input.value = '';
      host.remove();
    },
  };
}
