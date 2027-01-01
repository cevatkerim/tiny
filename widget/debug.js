import { Activity, Check, ChevronDown, Copy, KeyRound, Mic, Network, Settings, SquareTerminal, Trash2, X, createElement } from 'lucide';
import { createLedger } from './ledger.js';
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
  <aside class="debug-panel" id="requests" aria-label="OpenRouter debug panel" hidden>
    <div class="debug-head">
      <div class="debug-brand"></div>
      <div class="debug-title">OpenRouter<div class="debug-mode"></div></div>
      <button class="debug-config" aria-label="Configure OpenRouter" title="Configure OpenRouter"></button>
      <button class="debug-close" aria-label="Close debug panel" title="Close debug panel"></button>
    </div>
    <div class="debug-stats" aria-live="polite">
      <div class="debug-caption"><span class="debug-label">Session cost</span><span>USD</span></div>
      <div class="debug-total"></div>
      <div class="debug-note" hidden></div>
      <div class="debug-metrics">
        <div><span class="debug-calls"></span>Model calls</div>
        <div><span class="debug-in"></span>Tokens in</div>
        <div><span class="debug-out"></span>Tokens out</div>
      </div>
    </div>
    <div class="debug-tools">
      <strong>Request log</strong>
      <button class="debug-clear" title="Clear requests and reset totals">Clear</button>
    </div>
    <div class="debug-scroll">
      <div class="debug-empty">
        <div class="debug-flow" aria-hidden="true"><span></span><i></i><span></span></div>
        <strong>No requests yet</strong>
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
      <details class="debug-labels"><summary></summary><ol></ol></details>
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
  $('.debug-duration').textContent = pending ? '' : Math.round(row.duration) + ' ms';
  $('.debug-price').textContent = keyCheck ? 'No charge' : pending ? '…' : money(row.cost);
  $('.debug-path').textContent = (keyCheck ? 'GET ' : 'POST ') + row.path;
  if (keyCheck) {
    $('.debug-question').textContent = 'No request body. Credentials and account details are hidden.';
    $('.debug-labels').remove();
    $('.debug-body').remove();
    return details;
  }
  const body = JSON.parse(row.body);
  const { query, options } = sentFields(body);
  const labels = Object.entries(options || {}).filter(([id]) => id !== 'none');
  $('.debug-labels summary').textContent = labels.length + ' page label' + (labels.length === 1 ? '' : 's') + ' sent';
  for (const [id, label] of labels) {
    const option = document.createElement('li');
    option.textContent = label;
    if (row.choice === id) option.className = 'chosen';
    $('.debug-labels ol').append(option);
  }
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

export function setupDebug(root, { open, onSettings, signal, reposition }) {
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
    ['.debug-close', X], ['.debug-clear', Trash2], ['.debug-flow span', Mic], ['.debug-flow span:last-child', Network]]) {
    $(sel).prepend(icon(glyph));
  }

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
    clear.disabled = !entries.length || entries.some(row => row.state === 'pending');
    $('.debug-foot').textContent = (entries.length >= 50 ? 'Latest 50 shown. ' : '') +
      'Clear or reload to reset the log and totals.';

    const previous = new Map([...list.children].map(node => [Number(node.dataset.id), node]));
    const newest = entries[0] && !previous.has(entries[0].id);
    const atTop = scroller.scrollTop < 10;
    for (const row of entries) {
      const existing = previous.get(row.id);
      if (existing && existing.dataset.state === row.state) continue;
      const node = entry(row);
      if (existing) {
        node.open = existing.open;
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
    $('.debug-empty p').textContent = label
      ? 'Speak or type a command to inspect the model requests here.'
      : 'Commands run locally until you connect an OpenRouter model.';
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
  return { ledger, setModel };
}
