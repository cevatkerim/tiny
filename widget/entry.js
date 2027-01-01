import { createElement, ArrowRight, ArrowUp, ArrowUpRight, Check, CircleCheck, Cpu, Info, Keyboard, Mic, Settings, Trash2, X } from 'lucide';
import { createSession, matchDestination } from './session.js';
import { createVoice } from './voice.js';
import { setupMatching } from './settings.js';
import { setupDebug } from './debug.js';
import { pageLocator } from './locate.js';
import { ribbon } from './ribbon.js';
import { setupAutoHide } from './auto-hide.js';
import { setupLocalModels } from './local-models.js';
import css from './guide.css?inline';

const icon = value => createElement(value, { 'aria-hidden': 'true', 'stroke-width': 1.9 });
const markup = `
  <div class="spot" hidden><button aria-label="Dismiss highlight" title="Dismiss highlight"></button></div>
  <div class="feedback" hidden>
    <div class="result">
      <span class="status" role="status"></span>
      <button class="dismiss tool" aria-label="Dismiss"></button>
    </div>
    <span class="match-source" hidden></span>
    <a class="read-story" hidden>Open article</a>
    <div class="choices" hidden></div>
    <button class="model-prompt" hidden>Try MiniLM and Kev</button>
    <div class="history" hidden>
      <div><div class="previous"></div><div class="meta"></div></div>
      <button class="reset tool" aria-label="Clear session" title="Clear session"></button>
    </div>
  </div>
  <div class="bar" data-state="idle" role="region">
    <button class="talk">
      <span class="orb"></span><span class="name"></span><span class="signature"></span>
    </button>
    <span class="divider"></span>
    <button class="keyboard tool" aria-label="Type a command" title="Type a command"></button>
    <button class="settings tool" aria-label="AI matching settings" title="AI matching settings"></button>
    <div class="stage" hidden>
      <div class="stage-label"><span class="stage-title" role="status"></span><span class="percent"></span></div>
      <div class="track" role="progressbar" aria-label="Preparing voice" aria-valuemin="0" aria-valuemax="100">
        <div class="fill"></div>
      </div>
    </div>
    <button class="cancel tool" aria-label="Cancel" title="Cancel" hidden></button>
    <div class="live" hidden>
      <div class="draft"></div><div class="spectrum"></div>
    </div>
    <button class="finish" aria-label="Finish now" title="Finish now or pause to send" hidden></button>
    <form class="type" hidden>
      <input placeholder="Type a command…" aria-label="Type a command" maxlength="500" autocomplete="off">
      <button class="send" type="submit" aria-label="Run command" disabled></button>
    </form>
  </div>`;

export function mountGuide({ name = 'Guide', scope = 'site', destinations, resolve, onSettings, perform,
  personalKey = false, debug = false, theme, prompts = [], autoHide = true, localModels = false } = {}) {
  let models;
  const page = destinations ? null : pageLocator(scope, () => models?.controls);
  if (page) destinations = page.items;
  if (!scope || document.getElementById('tiny-guide')) {
    throw new Error('Provide a scope for one guide per page.');
  }

  // Session records and models can supply an ID, never a selector or URL.
  const routes = new Map();
  for (const item of destinations) {
    const url = new URL(item.href, location.href);
    if (!/^[a-z][a-z0-9-]*$/.test(item.id) || routes.has(item.id) ||
        url.origin !== location.origin || url.username || url.password || !/^https?:$/.test(url.protocol)) {
      throw new Error('Expected a unique guide ID and a same-origin route.');
    }
    routes.set(item.id, { ...item, url });
  }
  page?.scan();
  const session = createSession(scope, destinations);
  let state = session.read();
  let voice, target, request, timeout, modelName, latency = '';
  let listeningAt, firstDraft;
  const events = new AbortController();
  const host = document.createElement('div');
  host.id = 'tiny-guide';
  const gold = theme === 'gold';
  if (gold) host.dataset.theme = 'gold';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = markup;
  const style = document.createElement('style');
  style.textContent = css;
  root.prepend(style);
  const $ = sel => root.querySelector(sel);
  const bar = $('.bar'), input = $('input'), spot = $('.spot'), feedback = $('.feedback');
  const draft = $('.draft'), track = $('.track');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const wave = ribbon(canvas, gold);
  const article = $('.read-story');
  article.append(icon(ArrowRight));
  bar.setAttribute('aria-label', name + ' voice controls');
  $('.name').textContent = 'Talk to ' + name;
  for (const [sel, glyph] of [['.spot button', X], ['.orb', Mic], ['.keyboard', Keyboard], ['.settings', Settings],
    ['.reset', Trash2], ['.dismiss', X], ['.send', ArrowUp], ['.cancel', X], ['.finish', Check]]) {
    $(sel).append(icon(glyph));
  }
  document.body.append(host);
  const reveal = autoHide ? setupAutoHide(root, events.signal) : null;
  if (!import.meta.env.WIDGET_OFFLINE) {
    models = setupLocalModels(root, {
      scope, signal: events.signal, options: page && localModels, run, reveal, listen, releaseVoice,
    });
  }
  if (models && localModels && page) {
    const prompt = $('.model-prompt');
    prompt.prepend(icon(Cpu));
    prompt.append(icon(ArrowRight));
    prompt.onclick = models.show;
  }

  function progress(fraction) {
    const amount = Math.round(fraction * 100);
    if (amount > 0) track.setAttribute('aria-valuenow', String(amount));
    else track.removeAttribute('aria-valuenow');
    $('.fill').style.width = amount ? amount + '%' : '';
    $('.percent').textContent = amount ? amount + '%' : '';
    $('.stage-title').textContent = amount >= 90 ? 'Starting voice…' : 'Loading voice';
  }
  function mode(next) {
    bar.dataset.state = next;
    const idle = next === 'idle', typing = next === 'typing';
    const live = next === 'listening' || next === 'finishing';
    const waiting = !idle && !live && !typing;
    for (const sel of ['.talk', '.divider', '.keyboard']) $(sel).hidden = !idle;
    $('.settings').hidden = !idle || !onSettings;
    models?.syncTrigger();
    $('.stage').hidden = !waiting;
    $('.type').hidden = !typing;
    $('.live').hidden = !live;
    $('.cancel').hidden = idle;
    $('.finish').hidden = !live;
    $('.finish').disabled = next === 'finishing';
    if (waiting) {
      progress(0);
      if (next === 'permission') $('.stage-title').textContent = 'Allow microphone access';
      if (next === 'resolving') $('.stage-title').textContent = 'Finding a match…';
      track.hidden = next === 'permission';
    }
    if (next === 'listening') {
      listeningAt = performance.now();
      firstDraft = undefined;
      draft.textContent = 'Listening…';
    }
    if (next === 'finishing') {
      if (!firstDraft) draft.textContent = 'Transcribing…';
    }
    if (live || idle) $(live ? '.spectrum' : '.signature').append(canvas);
    wave.setMode(idle ? 'idle' : live ? next === 'listening' ? 'live' : 'waiting' : 'off');
    bar.style.setProperty('--energy', 0);
  }
  function hideFeedback() {
    clearTimeout(timeout);
    feedback.hidden = true;
    article.hidden = true;
    article.removeAttribute('href');
    article.onclick = null;
    feedback.classList.remove('prompts');
    $('.match-source').hidden = true;
    $('.model-prompt').hidden = true;
  }
  function show(text, options = {}) {
    const { choices, success } = options;
    const expanded = !!choices;
    hideFeedback();
    feedback.hidden = false;
    feedback.classList.toggle('expanded', expanded);
    $('.result > svg')?.remove();
    $('.result').prepend(icon(success ? CircleCheck : Info));
    $('.status').textContent = text;
    if (expanded) choices();
    $('.choices').hidden = !expanded;
    const previous = state.messages.findLast(m => m.role === 'user');
    $('.history').hidden = !expanded || !previous;
    $('.previous').textContent = previous?.text || '';
    $('.meta').textContent = latency || 'Last command in this tab';
    if (!expanded) timeout = setTimeout(hideFeedback, success ? 5500 : 9000);
  }
  function setResolver(fn, label = 'AI matching') {
    resolve = fn;
    modelName = fn ? label : '';
    inspector?.setModel(modelName);
    $('.settings').classList.toggle('active', !!fn);
    $('.settings').title = fn ? modelName + ' · AI matching settings' : 'AI matching settings';
  }
  function releaseVoice() {
    voice?.destroy();
    voice = undefined;
  }
  function close() {
    request?.abort();
    request = undefined;
    if (['loading', 'permission', 'listening', 'finishing'].includes(bar.dataset.state)) {
      releaseVoice();
      models?.cancelVoice();
    }
    input.value = '';
    $('.send').disabled = true;
    hideFeedback();
    mode('idle');
  }
  function open() {
    if (!['idle', 'typing'].includes(bar.dataset.state)) return;
    reveal?.();
    close();
    if (models) models.startVoice();
    else listen();
  }
  function listen(allowed = []) {
    if (bar.dataset.state !== 'idle') return;
    reveal?.();
    hideFeedback();
    voice ??= createVoice({
      onState(next) {
        mode(next);
        models?.voiceState(next);
      },
      onProgress: progress,
      onLevel(value) {
        wave.level(value);
        bar.style.setProperty('--energy', value);
      },
      onDraft(text) {
        if (!text || bar.dataset.state !== 'listening') return;
        firstDraft ??= performance.now();
        draft.textContent = text;
        draft.scrollTop = draft.scrollHeight;
      },
      onText(text, timing) { run(text, { source: 'voice', timing: { ...timing, listeningAt, firstDraft } }); },
      onError(message, micError) {
        if (micError) models?.cancelVoice();
        if (models?.voiceError()) {
          releaseVoice();
          show('Speech files unavailable. Choose Talk to review downloads.');
        } else show(message);
      },
    }, allowed);
    voice.start(inspector?.silenceMs);
  }

  function removeSpot() {
    if (!article.hidden) hideFeedback();
    layout.disconnect();
    removal.disconnect();
    target = undefined;
    spot.hidden = true;
    state.highlight = '';
    state.arrived = false;
  }
  const layout = new ResizeObserver(position);
  const removal = new MutationObserver(() => {
    if (target && !target.isConnected) {
      removeSpot();
      if (bar.dataset.state === 'idle') hideFeedback();
    }
  });
  function position() {
    if (!target) return;
    if (!target.isConnected) { removeSpot(); return; }
    const r = target.getBoundingClientRect();
    spot.hidden = !r.width || !r.height || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth;
    Object.assign(spot.style, {
      top: r.top - 6 + 'px', left: r.left - 6 + 'px',
      width: r.width + 12 + 'px', height: r.height + 12 + 'px',
    });
  }
  function here(item) {
    return location.pathname === item.url.pathname && location.search === item.url.search;
  }
  function highlight(item, result) {
    const matches = item.element ? [item.element] : [...document.querySelectorAll('[data-guide="' + item.id + '"]')].filter(el =>
      el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
    if (matches.length !== 1) {
      removeSpot();
      show('That control is unavailable here.');
      return;
    }
    target = matches[0];
    layout.observe(target);
    removal.observe(document.body, { childList: true, subtree: true });
    reveal?.();
    target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    position();
    if (!state.arrived) {
      state.arrived = true;
      show(result || item.hint || 'Highlighted “' + item.name + '”', { success: true });
      // Only offer the same link the visitor can already follow. A model
      // cannot supply its URL. Recheck the live headline on confirmation.
      if (page && item.kind === 'article' && item.href) {
        article.href = item.href;
        article.hidden = false;
        article.onclick = event => {
          if (page.scan().some(i => i.id === item.id && i.element === target && i.href === item.href)) return;
          event.preventDefault();
          removeSpot();
          show('The page changed. Try that search again.');
        };
        clearTimeout(timeout);
      }
    }
  }
  function restore() {
    removeSpot();
    page?.scan();
    latency = '';
    state = session.read();
    let item = page ? page.items.find(i => i.id === state.highlight) : routes.get(state.highlight);
    if (page?.consume()) {
      const previous = state.messages.findLast(m => m.role === 'user');
      if (previous) item = page.followUp(previous.text);
      state.current = state.highlight = item?.id || '';
      state.arrived = false;
    }
    if (item && (page || here(item))) {
      const firstVisit = !state.arrived;
      highlight(item);
      if (firstVisit) session.save(state);
    } else removeSpot();
  }
  async function run(value, { choice, timing, source = 'typed' } = {}) {
    const submittedAt = performance.now();
    const text = value.trim().slice(0, 500);
    if (!text || request) return;
    close();
    if (/sk-or-[a-zA-Z0-9_.-]{8,}/.test(text)) return show('Enter API keys in settings only.');
    if (/^(?:cancel|never ?mind|stop|forget it)\W*$/i.test(text)) return;
    if (/\b(?:do not|don['’]?t|never|cancel)\b/i.test(text)) return show('Cancelled. Nothing changed.');
    const command = inspector?.ledger.beginCommand({
      text, timing, submittedAt, source,
    });
    const lookup = resolve && ((query, context) => resolve(query, { ...context, command }));
    const current = state.current;
    removeSpot();
    latency = '';
    state.messages.push({ role: 'user', text });
    state.current = '';
    const pending = request = new AbortController();
    pending.signal.addEventListener('abort', () => command?.end('Cancelled', 'cancelled'), { once: true });
    function complete(outcome, state = 'action') {
      const at = performance.now();
      const start = timing?.speechEndAt ?? timing?.stoppedAt ?? submittedAt;
      const from = timing ? timing.speechEndAt == null ? 'Mic stop' : 'Speech end' : 'Submit';
      const draftTime = timing?.firstDraft ? 'First draft ' + ((timing.firstDraft - timing.listeningAt) / 1000).toFixed(1) + ' s · ' : '';
      latency = draftTime + from + ' to ' + (state === 'action' ? 'action ' : 'result ') + Math.round(at - start) + ' ms';
      $('.meta').textContent = latency;
      command?.end(outcome, state, at);
    }
    let item, failed, direct, note;
    try {
      if (page) {
        if ((resolve || models?.active) && !choice) mode('resolving');
        ({item, failed, direct, note} = await page.find({
          text, choice, current, command, models, resolve: lookup, signal: pending.signal,
          onModel(name) {
            if (request !== pending) return;
            $('.stage-title').textContent = 'Finding with ' + name + '…';
          },
          beforeNavigation() {
            mode('resolving');
            session.save(state);
          },
        }));
      } else {
        const match = choice || matchDestination(text, destinations, current);
        item = routes.get(match?.id);
        if (!item && lookup) {
          mode('resolving');
          const choices = destinations.map(({id, label}) => ({id, label}));
          item = routes.get(await lookup(text, { signal: pending.signal, choices }));
        }
      }
    } catch { failed = true; }
    if (request !== pending) return;
    request = undefined;
    mode('idle');
    state.current = state.highlight = item?.id || '';
    if (!item) {
      session.save(state);
      show(note || (failed ? 'AI unavailable. Choose a task.' : 'Which task did you mean?'), { choices: renderChoices });
      complete(failed ? 'AI unavailable' : 'Needs clarification', 'result');
      return;
    }
    if (!page && !here(item)) {
      session.save(state);
      location.assign(item.url.href);
      complete('Navigating to ' + item.label);
      return;
    }
    // Only the owner can implement an action. Never forward a model decision
    // or a restored session as an instruction to act.
    let result;
    try {
      if (page && direct) result = perform?.(item.element, text);
      highlight(item, result);
      if (target && note) {
        $('.match-source').hidden = false;
        $('.match-source').textContent = note;
      }
    } catch {
      removeSpot();
      show('Couldn’t open that task. Try again.');
    }
    complete($('.status').textContent, target ? 'action' : 'result');
    session.save(state);
  }

  function clear() {
    close();
    removeSpot();
    state = session.clear();
    inspector?.ledger.clear();
    latency = '';
    show('Session cleared.', { success: true });
  }
  function renderChoices() {
    const choices = $('.choices');
    choices.replaceChildren();
    for (const item of page ? page.suggestions() : destinations) {
      const button = document.createElement('button');
      button.textContent = item.short || item.name || item.label;
      button.onclick = () => run(item.name || item.label, { choice: item, source: 'shortcut' });
      choices.append(button);
    }
  }
  function renderPrompts() {
    feedback.classList.add('prompts');
    $('.model-prompt').hidden = !models || !localModels || !page || bar.dataset.state !== 'idle';
    const choices = $('.choices');
    choices.replaceChildren();
    for (const prompt of prompts.slice(0, 3)) {
      const button = document.createElement('button');
      button.textContent = prompt;
      button.append(icon(ArrowUpRight));
      // Go through the same matching path as a typed or spoken request.
      button.onclick = () => run(prompt, { source: 'shortcut' });
      choices.append(button);
    }
  }
  $('.talk').onclick = open;
  $('.keyboard').onclick = () => {
    mode('typing');
    show('Try a command', { choices: prompts.length ? renderPrompts : renderChoices });
    input.focus({ preventScroll: true });
  };
  $('.type').onsubmit = e => {
    e.preventDefault();
    run(input.value);
  };
  input.oninput = () => { $('.send').disabled = !input.value.trim(); };
  const inspector = debug ? setupDebug(root, {
    open: debug.open, scope, signal: events.signal, reposition: position,
    onSettings: personalKey || onSettings ? () => { close(); onSettings?.(); } : null,
  }) : null;
  if (personalKey) onSettings = setupMatching(root, setResolver, events.signal, inspector?.ledger);
  $('.settings').onclick = () => {
    hideFeedback();
    onSettings?.();
  };
  $('.finish').onclick = () => voice?.stop();
  $('.reset').onclick = clear;
  $('.cancel').onclick = close;
  $('.dismiss').onclick = close;
  $('.spot button').onclick = () => {
    removeSpot();
    session.save(state);
    hideFeedback();
  };

  const { signal } = events;
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (bar.dataset.state !== 'idle' || !feedback.hidden)) close();
  }, { signal });
  window.addEventListener('resize', position, { signal });
  window.addEventListener('scroll', position, { capture: true, passive: true, signal });
  window.addEventListener('pagehide', () => {
    close();
    voice?.destroy();
    voice = undefined;
    inspector?.ledger.clear();
  }, { signal });
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); }, { signal });
  window.addEventListener('popstate', () => { close(); restore(); }, { signal });
  setResolver(resolve);
  mode('idle');
  restore();
  if (prompts.length && !state.messages.length && !target && !debug?.open) {
    show('Try saying or typing', { choices: renderPrompts });
  }
  return { open, close, clear, setResolver, showModels: models?.show, destroy() {
    close();
    removeSpot();
    voice?.destroy();
    events.abort();
    host.remove();
  } };
}
