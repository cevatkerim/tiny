import { Activity, Check, ChevronDown, Copy, KeyRound, Keyboard, Mic, MousePointer2, RotateCcw, Settings, SquareTerminal, Trash2, X, createElement } from 'lucide';
import { createLedger, summarizeCommand } from '../engine/ledger.js';
import { normalizeSilenceMs, silenceDelay } from '../engine/endpoint.js';
import { speechLanguages } from '../engine/languages.js';
import css from './debug.css?inline';

const icon = value => createElement(value, { 'aria-hidden': 'true', 'stroke-width': 1.8 });
const money = amount => {
  if (amount === null) return 'Not reported';
  if (!amount) return '$0.00';
  if (amount < 1e-12) return '<$0.000000000001';
  return '$' + amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 12 });
};
const number = n => n == null ? '—' : n.toLocaleString('en-US');
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const models = {
  'typesafe/jev-1.16': 'Jev 1.16',
  'mistralai/mistral-5-nano': 'Mistral 5 Nano',
  'openai/gpt-4.1-mini': 'GPT-4.1 Mini',
};

const markup = `
  <button class="debug-toggle" aria-controls="requests" aria-label="Open debug panel">
    Debug<span></span>
  </button>
  <aside class="debug-panel" id="requests" aria-label="Command debug panel" hidden>
    <div class="debug-head">
      <div class="debug-brand"></div>
      <div class="debug-title">Command inspector<div class="debug-mode"></div></div>
      <button class="debug-config" aria-label="Configure OpenRouter" title="Configure OpenRouter"></button>
      <button class="debug-close" aria-label="Close debug panel" title="Close debug panel"></button>
    </div>
    <div class="debug-stats" aria-live="polite">
      <div class="debug-caption"><span class="debug-label">Session cost</span><span>USD</span></div>
      <div class="debug-total"></div>
      <div class="debug-note" hidden></div>
      <div class="debug-metrics">
        <div><span class="debug-calls"></span>API calls</div>
        <div><span class="debug-in"></span>Tokens in</div>
        <div><span class="debug-out"></span>Tokens out</div>
      </div>
    </div>
    <div class="debug-silence">
      <div class="silence-head">
        <label for="silence-delay">Silence delay</label>
        <output for="silence-delay"></output>
        <button type="button" class="silence-reset" aria-label="Reset silence delay">Reset</button>
      </div>
      <input type="range" id="silence-delay" aria-describedby="silence-hint"
        min="${silenceDelay.min}" max="${silenceDelay.max}" step="${silenceDelay.step}">
      <div class="silence-scale" aria-hidden="true">
        <span>${number(silenceDelay.min)} ms · Faster</span>
        <span>Longer pauses · ${number(silenceDelay.max)} ms</span>
      </div>
      <div id="silence-hint">Changes apply to your next recording.</div>
    </div>
    <div class="debug-tools">
      <strong>Command log</strong>
      <button class="debug-clear" title="Clear commands and reset totals">Clear</button>
    </div>
    <div class="debug-scroll">
      <div class="debug-empty">
        <div class="debug-flow" aria-hidden="true"><span></span><i></i><span></span></div>
        <strong>No commands yet</strong>
        <p></p>
        <button class="debug-connect">Connect OpenRouter</button>
      </div>
      <div class="debug-list"></div>
    </div>
    <div class="debug-foot"></div>
  </aside>`;

function sentFields(body) {
  try {
    if (body.questions) return { ...JSON.parse(body.state), options: body.questions.destination.criteria };
    return JSON.parse(body.messages.find(m => m.role === 'user').content);
  } catch { return {}; }
}

const milliseconds = ms => (ms > 0 && ms < 0.5 ? '<1' : number(Math.round(ms))) + ' ms';
const sources = { voice: [Mic, 'Voice'], typed: [Keyboard, 'Typed'], shortcut: [MousePointer2, 'Shortcut'] };
const stageNames = { asr: 'TinyASR finish', pause: 'Silence wait', page: 'Page & widget',
  index: 'Wait for index', embed: 'MiniLM · on device',
  warmup: 'Load Kev', device: 'Kev · on device' };

function labelList(title, labels, selected) {
  const details = document.createElement('details');
  details.className = 'debug-labels';
  const summary = document.createElement('summary');
  summary.textContent = title;
  const list = document.createElement('ol');
  for (const [id, label] of labels) {
    const option = document.createElement('li');
    option.textContent = label;
    if (selected === id) {
      option.className = 'chosen';
      option.setAttribute('aria-current', 'true');
    }
    list.append(option);
  }
  details.append(summary, list);
  return details;
}

function commandEntry(row) {
  const { stages, calls, pending, unpriced, cost } = summarizeCommand(row);
  const details = document.createElement('details');
  details.className = 'debug-command';
  details.dataset.id = row.id;
  details.dataset.state = row.state;
  details.dataset.revision = row.revision;
  details.innerHTML = `
    <summary>
      <div class="command-meta"><span></span><time></time><span></span></div>
      <div class="command-text"></div>
      <div class="command-stats"><span class="command-label"></span><strong class="command-total"></strong><strong class="command-cost"></strong></div>
    </summary>
    <div class="command-content">
      <div class="command-timeline" aria-hidden="true"></div>
      <div class="command-stages"></div>
      <div class="command-note"></div>
      <div class="command-outcome"></div>
      <div class="command-requests"></div>
    </div>`;
  const $ = sel => details.querySelector(sel);
  const [glyph, source] = sources[row.source];
  const voice = row.source === 'voice';
  const from = voice ? row.pause === null ? 'Mic stop' : 'Speech end' : 'Submit';
  const to = row.state === 'action' ? 'action' : row.state === 'cancelled' ? 'cancel' : 'result';
  $('summary').append(icon(ChevronDown));
  $('.command-meta span').append(icon(glyph), source);
  $('time').textContent = time.format(row.time);
  if (voice && row.silenceMs !== null) {
    const delay = document.createElement('span');
    delay.className = 'command-delay';
    delay.textContent = milliseconds(row.silenceMs) + ' delay';
    $('time').after(delay);
  }
  $('.command-meta span:last-child').textContent = calls ? calls + (calls === 1 ? ' call' : ' calls') : 'Local';
  $('.command-text').textContent = row.text;
  $('.command-label').textContent = row.state === 'pending' ? 'Working…' : from + ' → ' + to;
  $('.command-total').textContent = row.duration === null ? '' : (row.pause === null ? '' : '≈') + milliseconds(row.duration);
  $('.command-cost').textContent = pending && cost === null ? '…' : money(cost) + (cost !== null && (pending || unpriced) ? '*' : '');
  const notes = [];
  if (voice && Object.hasOwn(speechLanguages, row.language)) {
    const name = speechLanguages[row.language];
    if (row.autoDetect) {
      const duration = Number.isFinite(row.lidMs) ? ' (' + milliseconds(row.lidMs) + ')' : '';
      notes.push((row.detected ? 'TinyLID detected ' + name : 'Language uncertain. Used ' + name + ' fallback') + duration + '.');
    } else notes.push('Spoken language · ' + name + '.');
  }
  if (row.controls && (row.controls.matches || row.search?.matches === 0)) {
    const { count, matches } = row.controls;
    notes.push((matches ? 'Matched ' + number(matches) + ' of ' : 'No exact label among ') +
      number(count) + (count === 1 ? ' page control' : ' page controls') + (matches ? ' by name.' : '.'));
    if (row.controls.caption) notes.push(row.controls.toolbar
      ? 'Found a visible toolbar caption. Highlight only.'
      : 'Found a local control. Highlight only.');
  }
  if (row.articles) {
    const { count, matches } = row.articles;
    notes.push((matches ? 'Matched ' + number(matches) + ' of ' : 'Checked ') +
      number(count) + (count === 1 ? ' headline' : ' headlines') + ' locally.');
  }
  if (row.search) {
    const { count, matches, similarity, failed, unit = 'page' } = row.search;
    notes.push(failed ? 'Index unavailable or incomplete. Headline matching is still available.'
      : 'Searched ' + number(count) + ' ' + unit + (count === 1 ? '' : 's') + ' locally · ' +
        number(matches) + (matches === 1 ? ' match.' : ' matches.') +
        (similarity == null ? '' : ' Top cosine similarity ' + similarity.toFixed(2) + '.'));
  }
  if (row.local) {
    const { confidence, matched, count, labels, index } = row.local;
    notes.push(confidence == null ? 'Kev unavailable. Used local word matching.'
      : 'Kev evaluated ' + count + (count === 1 ? ' label. ' : ' labels. ') + (matched ? 'Selected target' : 'Abstained') +
        ' · top score ' + Math.round(confidence * 100) + '%.');
    if (labels?.length) $('.command-note').after(labelList('Kev shortlist', labels.entries(), index));
  }
  if (unpriced) notes.push(unpriced + ' unpriced ' + (unpriced === 1 ? 'call' : 'calls') + '.');
  if (voice) notes.push(row.pause === null ? 'Speech end unknown. Timed from mic stop.' : 'Speech end estimated from audio.');
  if (row.decodeMs !== null) notes.push('TinyASR ran for ' + milliseconds(row.decodeMs) + ' across the full recording, including while you spoke.');
  if (calls) notes.push('Model times include network.');
  $('.command-note').textContent = notes.join(' ');
  $('.command-outcome').textContent = row.outcome;
  if (row.duration !== null) {
    for (const stage of stages) {
      const tone = stage.model?.startsWith('mistralai/') ? 'mistral' : stage.kind;
      let name = stage.model ? models[stage.model] || stage.model : stageNames[stage.kind];
      if (stage.kind === 'pause' && row.stopReason === 'manual') name = 'Wait to manual stop';
      if (stage.kind === 'pause' && row.stopReason === 'timeout') name = 'Wait to timeout';
      const segment = document.createElement('i');
      segment.dataset.tone = tone;
      segment.style.flexGrow = stage.duration;
      $('.command-timeline').append(segment);
      const line = document.createElement('div');
      line.dataset.tone = tone;
      const duration = document.createElement('span');
      duration.textContent = milliseconds(stage.duration);
      line.append(name + (stage.calls > 1 ? ' × ' + stage.calls : ''), duration);
      $('.command-stages').append(line);
    }
  }
  for (const request of row.requests) $('.command-requests').append(entry(request));
  return details;
}

function entry(row) {
  const keyCheck = row.path === '/api/v1/key';
  const details = document.createElement('details');
  details.className = 'debug-entry';
  details.dataset.id = row.id;
  details.dataset.state = row.state;
  details.innerHTML = `
    <summary>
      <div class="debug-line"><b></b><span class="debug-price"></span></div>
      <div class="debug-line debug-sub"><time></time><span class="debug-state"></span><span class="debug-duration"></span></div>
    </summary>
    <div class="debug-content">
      <code class="debug-path"></code>
      <div class="debug-question"></div>
      <div class="debug-answer"></div>
      <div class="debug-usage"></div>
      <div class="debug-body"><div>Request JSON<button title="Copy request JSON" aria-label="Copy request JSON"></button></div><pre tabindex="0"></pre></div>
    </div>`;
  const $ = sel => details.querySelector(sel);
  const pending = row.state === 'pending';
  $('summary').append(icon(ChevronDown));
  $('b').append(icon(keyCheck ? KeyRound : Activity), keyCheck ? 'Key check' : models[row.model] || row.model);
  $('time').textContent = time.format(row.time);
  $('.debug-state').textContent = ({
    pending: 'Sending…', ok: row.status + ' OK',
    failed: row.status && row.status >= 400 ? 'HTTP ' + row.status : 'Failed', cancelled: 'Cancelled',
  })[row.state];
  $('.debug-duration').textContent = pending ? '' : milliseconds(row.duration);
  $('.debug-price').textContent = keyCheck ? 'No charge' : pending ? '…' : money(row.cost);
  $('.debug-path').textContent = (keyCheck ? 'GET ' : 'POST ') + row.path;
  if (keyCheck) {
    $('.debug-question').textContent = 'No request body. Credentials and account details are hidden.';
    $('.debug-body').remove();
    return details;
  }
  const body = JSON.parse(row.body);
  const { query, options } = sentFields(body);
  const labels = Object.entries(options || {}).filter(([id]) => id !== 'none');
  const title = labels.length + ' page label' + (labels.length === 1 ? '' : 's') + ' sent';
  $('.debug-body').before(labelList(title, labels, row.choice));
  $('.debug-question').textContent = query || '';
  if (row.choice) {
    const label = row.choice === 'none' ? 'No selection' : options?.[row.choice];
    const confidence = row.confidence == null ? '' : ' · ' + Math.round(row.confidence * 100) + '%';
    $('.debug-answer').textContent = label ? label + confidence : '';
  }
  if (!pending) $('.debug-usage').textContent = number(row.input) + ' tokens in  ·  ' + number(row.output) + ' out';
  $('pre').textContent = JSON.stringify(body, null, 2);
  const button = $('.debug-body button');
  button.append(icon(Copy));
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(row.body);
      button.replaceChildren(icon(Check), 'Copied');
    } catch {
      const selection = document.getSelection();
      selection.selectAllChildren($('pre'));
      button.textContent = 'Select and copy';
    }
    setTimeout(() => button.replaceChildren(icon(Copy)), 1800);
  };
  return details;
}

export function setupDebug(root, { open, scope, onSettings, signal, reposition }) {
  const style = document.createElement('style');
  style.textContent = css;
  const template = document.createElement('template');
  template.innerHTML = markup;
  root.append(style, template.content);
  const $ = sel => root.querySelector(sel);
  const panel = $('.debug-panel'), toggle = $('.debug-toggle'), list = $('.debug-list');
  const empty = $('.debug-empty'), clear = $('.debug-clear');
  const scroller = $('.debug-scroll');
  const settings = $('.debug-config');
  for (const [sel, glyph] of [['.debug-toggle', SquareTerminal], ['.debug-brand', SquareTerminal], ['.debug-config', Settings],
    ['.debug-close', X], ['.debug-clear', Trash2], ['.silence-reset', RotateCcw], ['.debug-flow span', Mic], ['.debug-flow span:last-child', Activity]]) {
    $(sel).prepend(icon(glyph));
  }

  const slider = $('#silence-delay'), reset = $('.silence-reset');
  const storageKey = 'tiny-guide:silence-ms:' + scope;
  reset.title = 'Reset to ' + milliseconds(silenceDelay.defaultMs);
  function setDelay(value, save = true) {
    const ms = normalizeSilenceMs(value);
    slider.valueAsNumber = ms;
    slider.setAttribute('aria-valuetext', milliseconds(ms));
    $('.debug-silence output').value = milliseconds(ms);
    reset.disabled = ms === silenceDelay.defaultMs;
    if (!save) return;
    try {
      if (reset.disabled) sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, String(ms));
    } catch { /* The slider also works with browser storage disabled. */ }
  }
  let savedDelay;
  try { savedDelay = sessionStorage.getItem(storageKey); } catch { /* Optional. */ }
  setDelay(savedDelay ? Number(savedDelay) : undefined, false);
  slider.oninput = () => setDelay(slider.valueAsNumber);
  reset.onclick = () => setDelay(silenceDelay.defaultMs);

  function display(visible) {
    panel.hidden = !visible;
    toggle.hidden = visible;
    toggle.setAttribute('aria-expanded', String(visible));
    root.host.toggleAttribute('data-debug-open', visible);
    reposition();
  }

  function render({ entries, calls, total, unpriced, pending, input, output }) {
    const priced = calls - unpriced - pending;
    const cost = !priced && calls ? '—' : money(total);
    $('.debug-total').textContent = cost;
    $('.debug-label').textContent = unpriced || pending ? 'Reported cost' : 'Session cost';
    $('.debug-toggle span').textContent = calls ? cost + (unpriced || pending ? '*' : '') : '';
    $('.debug-calls').textContent = number(calls);
    $('.debug-in').textContent = number(input);
    $('.debug-out').textContent = number(output);
    const notes = [];
    if (unpriced) notes.push(unpriced + ' unpriced');
    if (pending) notes.push(pending + ' in progress');
    $('.debug-note').hidden = !notes.length;
    $('.debug-note').textContent = notes.join(' · ') + (unpriced ? ' · Total may be higher' : '');
    empty.hidden = !!entries.length;
    clear.disabled = !entries.length || !!pending || entries.some(row => row.state === 'pending');
    $('.debug-foot').textContent = (entries.length >= 50 ? 'Latest 50 shown. ' : '') +
      'Clear or reload to reset the log and totals.';

    const previous = new Map([...list.children].map(node => [Number(node.dataset.id), node]));
    const newest = entries[0] && !previous.has(entries[0].id);
    const atTop = scroller.scrollTop < 10;
    for (const row of entries) {
      const existing = previous.get(row.id);
      if (existing && existing.dataset.state === row.state && Number(existing.dataset.revision || 0) === (row.revision || 0)) continue;
      const node = row.kind === 'command' ? commandEntry(row) : entry(row);
      if (existing) {
        node.open = existing.open;
        // Keep an inspected request expanded when a later match returns.
        for (const nested of existing.querySelectorAll('.debug-entry')) {
          const next = node.querySelector('[data-id="' + nested.dataset.id + '"]');
          if (next.dataset.state === nested.dataset.state) next.replaceWith(nested);
          else {
            next.open = nested.open;
            next.querySelector('.debug-labels').open = nested.querySelector('.debug-labels').open;
          }
        }
        existing.replaceWith(node);
      } else {
        node.open = row.path !== '/api/v1/key' && atTop;
        list.prepend(node);
      }
    }
    for (const [id, node] of previous) if (!entries.some(r => r.id === id)) node.remove();
    if (newest && atTop) {
      for (const node of [...list.children].slice(1)) node.open = false;
      scroller.scrollTop = 0;
    }
  }

  const ledger = createLedger(render);
  function setModel(label) {
    $('.debug-mode').textContent = label || 'Local mode';
    $('.debug-mode').classList.toggle('connected', !!label);
    $('.debug-empty p').textContent = 'Speak or type a command to see its timing and cost.' +
      (!label && !onSettings ? ' Everything runs on this device.' : '');
    $('.debug-connect').hidden = !!label || !onSettings;
    settings.hidden = !onSettings;
  }
  $('.debug-connect').onclick = settings.onclick = onSettings;
  clear.onclick = () => ledger.clear();
  toggle.onclick = () => display(true);
  $('.debug-close').onclick = () => display(false);
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      display(false);
      toggle.focus();
      event.stopPropagation();
    }
  });
  signal.addEventListener('abort', () => ledger.clear(), { once: true });
  render(ledger.snapshot());
  display(!!open);
  return { ledger, setModel, render, setDelay, get silenceMs() { return slider.valueAsNumber; } };
}
