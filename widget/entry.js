import { createElement, ArrowRight, ArrowUp, AudioLines, Mic, Minus, RotateCcw, Settings, Square, X } from 'lucide';
import { createSession, matchDestination } from './session.js';
import { createVoice } from './voice.js';
import css from './guide.css?inline';

const icon = value => createElement(value, { 'aria-hidden': 'true', 'stroke-width': 2 });
const markup = `
  <div class="spot" hidden><button aria-label="Dismiss highlight" title="Dismiss highlight"><span>Here it is</span></button></div>
  <div class="dock">
    <button class="teaser"></button>
    <button class="launch" aria-label="Open voice guide" aria-expanded="false"></button>
  </div>
  <section class="panel" hidden>
    <header>
      <span class="avatar"></span>
      <div><strong></strong><small>Voice &amp; text</small></div>
      <button class="action settings" aria-label="AI matching settings" title="AI matching settings"></button>
      <button class="action reset" aria-label="Clear conversation" title="Clear conversation"></button>
      <button class="action close" aria-label="Minimize guide" title="Minimize guide"></button>
    </header>
    <div class="log" role="log" aria-label="Conversation"></div>
    <div class="tip" role="status" hidden></div>
    <form>
      <input placeholder="Ask a question…" aria-label="Ask the guide" maxlength="500" autocomplete="off">
      <button class="mic" type="button"></button>
      <button class="send" type="submit" aria-label="Send message" disabled></button>
    </form>
    <footer></footer>
  </section>`;

export function mountGuide({ name = 'Site guide', scope, destinations, resolve, onSettings }) {
  if (!scope || !destinations?.length || document.getElementById('tiny-guide')) {
    throw new Error('Provide a scope and destinations for one guide per page.');
  }

  // Resolve only routes declared by the host. Session records and optional
  // classifiers can supply an ID, never a selector, URL or runnable action.
  const routes = new Map();
  for (const item of destinations) {
    const url = new URL(item.href, location.href);
    if (!/^[a-z][a-z0-9-]*$/.test(item.id) || routes.has(item.id) ||
        url.origin !== location.origin || url.username || url.password || !/^https?:$/.test(url.protocol)) {
      throw new Error('Expected a unique guide ID and a same-origin route.');
    }
    routes.set(item.id, { ...item, url });
  }
  const session = createSession(scope, destinations);
  let state = session.read();
  let resumed = !!state.messages.length;
  let voice, target, request;
  let micState = 'idle';
  let listeningAt, firstDraft, stoppedAt;
  const events = new AbortController();
  const host = document.createElement('div');
  host.id = 'tiny-guide';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = markup;
  const style = document.createElement('style');
  style.textContent = css;
  root.prepend(style);
  const $ = sel => root.querySelector(sel);
  const panel = $('.panel'), log = $('.log'), spot = $('.spot'), input = $('input');
  $('strong').textContent = name;
  panel.setAttribute('aria-label', name);
  for (const [sel, glyph] of [['.spot button', X], ['.launch', AudioLines], ['.avatar', AudioLines],
    ['.settings', Settings], ['.reset', RotateCcw], ['.close', Minus], ['.send', ArrowUp]]) $(sel).append(icon(glyph));
  $('.settings').hidden = !onSettings;
  $('.settings').onclick = onSettings ?? null;
  document.body.append(host);

  let modelName = resolve ? 'AI matching' : '';
  const notice = () => resolve ? 'Audio stays local · Unmatched requests use AI' :
    'Audio stays on your device · Chat stays in this tab';
  $('footer').textContent = notice();
  function setResolver(fn, label = 'AI matching') {
    resolve = fn;
    modelName = fn ? label : '';
    $('footer').textContent = notice();
    if (micState === 'idle') $('small').textContent = modelName || 'Voice & text';
    tip('');
  }
  function save() {
    $('footer').textContent = session.save(state) ? notice() : 'Storage unavailable · Chat ends on refresh';
  }
  function tip(text) {
    $('.tip').textContent = text;
    $('.tip').hidden = !text;
  }
  function busy() {
    const locked = micState !== 'idle' || !!request;
    input.disabled = locked;
    $('.settings').disabled = locked;
    $('.send').disabled = locked || !input.value.trim();
    $('.mic').disabled = !!request || micState === 'finishing';
    for (const button of root.querySelectorAll('.choices button')) button.disabled = locked;
  }
  function setMic(next) {
    micState = next;
    if (next === 'listening') {
      listeningAt = performance.now();
      firstDraft = stoppedAt = undefined;
    }
    if (next === 'finishing') stoppedAt = performance.now();
    const mic = $('.mic');
    const live = next === 'listening';
    const label = next === 'idle' ? 'Start microphone' : live ? 'Stop and send' : 'Cancel microphone';
    mic.setAttribute('aria-label', label);
    mic.title = label;
    mic.classList.toggle('live', live);
    mic.replaceChildren(icon(next === 'idle' ? Mic : live ? Square : X));
    if (live) mic.append('Stop');
    $('small').textContent = ({
      idle: modelName || 'Voice & text', loading: 'Loading TinyASR…', permission: 'Waiting for microphone',
      listening: 'Listening · English', finishing: 'Transcribing…',
    })[next];
    tip(({
      loading: 'Loading the voice model (about 36 MB on first use)…',
      permission: 'Allow microphone access in your browser.',
      listening: 'Speak now. Tap Stop to send.',
    })[next] || '');
    busy();
  }
  function cancel() {
    const interrupted = !!request;
    request?.abort();
    request = undefined;
    voice?.destroy();
    voice = undefined;
    setMic('idle');
    if (interrupted) render();
  }
  $('.mic').onclick = () => {
    voice ??= createVoice({
      onState: setMic,
      onDraft(text) {
        if (text && !firstDraft) firstDraft = performance.now();
        tip(text);
      },
      onText(text) { ask(text, undefined, { listeningAt, firstDraft, stoppedAt }); },
      onError: tip,
    });
    if (micState === 'idle') voice.start();
    else voice.stop();
  };

  function showPanel(open) {
    state.open = open;
    $('.dock').hidden = open;
    panel.hidden = !open;
    $('.launch').setAttribute('aria-expanded', String(open));
    $('.teaser').textContent = target ? routes.get(state.highlight).hint :
      state.messages.length ? 'Continue our chat' : 'Ask the voice guide';
    if (open) log.scrollTop = log.scrollHeight;
  }
  function open() {
    showPanel(true);
    save();
    if (matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
  }
  function close() {
    cancel();
    showPanel(false);
    save();
    $('.launch').focus({ preventScroll: true });
  }

  function line(className, text) {
    const item = document.createElement('div');
    item.className = className;
    item.textContent = text;
    log.append(item);
  }
  function render() {
    log.replaceChildren();
    if (resumed) line('handoff', 'Conversation restored in this tab');
    if (!state.messages.length) {
      line('message guide', 'Hi! What can I help you find? Ask by voice, type a question, or pick a task.');
    }
    for (const { role, text } of state.messages) line('message ' + role, text);
    const choices = document.createElement('div');
    choices.className = 'choices';
    function choice(label, fn, primary = false) {
      const button = document.createElement('button');
      if (primary) button.className = 'go';
      button.append(label, icon(ArrowRight));
      button.onclick = fn;
      choices.append(button);
    }
    const current = routes.get(state.current);
    if (current && !target) {
      choice(here(current) ? 'Show me' : 'Show me in ' + current.page, () => go(current), true);
    } else if (target) {
      choice('Find another task', () => {
        removeSpot();
        state.current = '';
        save();
        render();
      });
    } else if (!request) {
      for (const d of destinations) {
        if (d.id !== state.highlight) choice(d.label, () => ask(d.label, d));
      }
    }
    log.append(choices);
    busy();
    showPanel(state.open);
  }
  function reply(text) {
    state.messages.push({ role: 'guide', text });
  }
  async function ask(value, selection, timing) {
    const text = value.trim().slice(0, 500);
    if (!text || request || micState !== 'idle') return;
    if (/sk-or-[a-zA-Z0-9_.-]{8,}/.test(text)) {
      tip('Keep API keys out of the conversation. Use the settings button to connect.');
      busy();
      return;
    }
    removeSpot();
    tip('');
    state.messages.push({ role: 'user', text });
    let matched = selection || matchDestination(text, destinations, state.current);
    state.current = '';
    let detail = '';
    if (!matched && resolve) {
      const pending = request = new AbortController();
      render();
      tip('Checking destinations with ' + modelName + '…');
      const start = performance.now();
      let failed = false;
      try {
        const id = await resolve(text, { signal: pending.signal });
        matched = routes.get(id);
      } catch { failed = true; }
      if (request !== pending) return;
      request = undefined;
      detail = failed ? 'AI matching is unavailable. Check your key or pick a task.' :
        modelName + (matched ? ' matched' : ' found no clear match') + ' in ' + Math.round(performance.now() - start) + ' ms';
    }
    if (matched) {
      state.current = matched.id;
      reply(matched.intro || 'I can show you where to do that on the ' + matched.page + ' page.');
    } else reply('Which of these tasks did you mean? I can guide you through any of them.');
    save();
    render();
    if (timing?.stoppedAt) {
      const draft = timing.firstDraft ? 'Listening to draft ' + ((timing.firstDraft - timing.listeningAt) / 1000).toFixed(1) + ' s · ' : '';
      const elapsed = Math.round(performance.now() - timing.stoppedAt);
      detail = draft + 'Stop to reply ' + elapsed + ' ms' + (detail ? '\n' + detail : '');
    }
    tip(detail);
  }

  function here(item) {
    return location.pathname === item.url.pathname && location.search === item.url.search;
  }
  function go(item) {
    state.highlight = item.id;
    state.arrived = false;
    save();
    if (here(item)) arrive();
    else location.assign(item.url.href);
  }
  function removeSpot() {
    target = undefined;
    spot.hidden = true;
    state.highlight = '';
    state.arrived = false;
  }
  function position() {
    if (!target) return;
    const r = target.getBoundingClientRect();
    spot.hidden = !r.width || !r.height || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth;
    Object.assign(spot.style, {
      top: r.top - 6 + 'px', left: r.left - 6 + 'px',
      width: r.width + 12 + 'px', height: r.height + 12 + 'px',
    });
    spot.classList.toggle('up', r.bottom > innerHeight - 55);
    spot.classList.toggle('left', r.right < 140);
    spot.classList.toggle('side', innerWidth >= 800 && r.right < innerWidth - 135);
    spot.classList.toggle('compact', innerWidth < 800);
  }
  function arrive() {
    const item = routes.get(state.highlight);
    if (item && here(item)) {
      const matches = [...document.querySelectorAll('[data-guide="' + item.id + '"]')].filter(el =>
        el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
      if (matches.length === 1) {
        target = matches[0];
        if (!state.arrived) reply(item.hint);
        state.arrived = true;
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        position();
      } else {
        removeSpot();
        reply('I couldn’t locate that control here. It may be unavailable for this account.');
      }
    } else removeSpot();
    render();
    if (target && state.open) {
      const p = panel.getBoundingClientRect(), r = target.getBoundingClientRect();
      if (r.right > p.left - 16 && r.bottom > p.top - 55) showPanel(false);
    }
    if (item) save();
  }
  function clear() {
    cancel();
    removeSpot();
    state = session.clear();
    resumed = false;
    state.open = true;
    input.value = '';
    render();
    $('footer').textContent = notice();
  }
  $('form').onsubmit = e => {
    e.preventDefault();
    const text = input.value;
    input.value = '';
    ask(text);
  };
  input.oninput = busy;
  $('.launch').onclick = $('.teaser').onclick = open;
  $('.reset').onclick = clear;
  $('.close').onclick = close;
  $('.spot button').onclick = () => {
    removeSpot();
    save();
    render();
  };
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape' && state.open) close();
  });
  const { signal } = events;
  window.addEventListener('resize', position, { signal });
  window.addEventListener('scroll', position, { capture: true, passive: true, signal });
  window.addEventListener('pagehide', cancel, { signal });
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      removeSpot();
      state = session.read();
      resumed = !!state.messages.length;
      arrive();
    }
  }, { signal });
  setMic('idle');
  arrive();
  return { open, close, clear, setResolver, destroy() { cancel(); events.abort(); host.remove(); } };
}
