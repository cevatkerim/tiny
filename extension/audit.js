import { Check, ChevronDown, CircleSlash, Clock3, Database, ListFilter, LoaderCircle, Pause,
  Search, SearchX, ShieldAlert, ShieldCheck, X, createElement } from 'lucide';
import { actionThreshold } from '../engine/prefetch.js';
import css from './audit.css?inline';

const cutoff = actionThreshold.toFixed(2);
const states = {
  read: ['Read', Check], skipped: ['Skipped', CircleSlash], checking: ['Checking', LoaderCircle],
  cached: ['Cached', Database], queued: ['Queued', Clock3], deferred: ['Deferred', Pause],
};
const stages = { rules: 'Rules', model: 'MiniLM', fetch: 'Fetch', queue: 'Queue' };
const groups = { all: 'All links', read: 'Read', skipped: 'Skipped', actions: 'Actions' };
const icon = glyph => createElement(glyph, { 'aria-hidden': 'true', 'stroke-width': 1.9 });
const scored = row => Number.isFinite(row.score) && Math.abs(row.score) <= 1;
const matchGroup = (row, group) => group === 'all' || (group === 'actions' ? row.action : row.status === group);
function matchFilter(row, key) {
  if (key === 'model') return row.stage === key || scored(row);
  return !key || row.stage === key || row.status === key;
}

function el(tag, name, text) {
  const node = document.createElement(tag);
  if (name) node.className = name;
  if (text !== undefined) node.textContent = text;
  return node;
}

function scoreLabel(value) {
  // Avoid rounding a near miss up to the threshold.
  return value < actionThreshold && +value.toFixed(3) >= actionThreshold
    ? '<' + actionThreshold.toFixed(3) : value.toFixed(3);
}

function evidence(row) {
  const body = el('div', 'audit-detail');
  if (row.path) body.append(el('div', 'audit-path', row.path));
  body.append(el('div', 'audit-reason', row.reason));
  if (scored(row)) {
    const score = el('div', 'audit-evidence');
    const blocked = row.score >= actionThreshold;
    const label = el('div', 'audit-comparison', 'Action similarity');
    const value = scoreLabel(row.score);
    label.append(el('b', '', value.startsWith('<') ? 'Below ' + cutoff : value + (blocked ? ' ≥ ' : ' < ') + cutoff));
    const scale = el('div', 'audit-scale');
    scale.setAttribute('aria-hidden', 'true');
    scale.style.setProperty('--score', (row.score + 1) * 50 + '%');
    for (const tick of ['−1', '0', cutoff, '1']) scale.append(el('span', '', tick));
    score.append(label, scale);
    if (row.example) {
      const match = el('div', 'audit-example', 'Closest action ');
      match.append(el('strong', '', '“' + row.example + '”'));
      score.append(match);
    }
    body.append(score);
  }
  return body;
}

function setEntry(entry, row) {
  const [status, glyph] = states[row.status];
  entry.dataset.status = row.status;
  entry.dataset.stage = row.stage;
  entry.dataset.action = String(!!row.action);
  const marker = el('span', 'audit-icon');
  marker.append(icon(row.action ? ShieldAlert : glyph));
  const copy = el('span', 'audit-label');
  const title = el('b', '', row.title);
  title.dir = 'auto';
  const meta = el('span', 'audit-meta');
  meta.append(el('span', '', status), ' · ' + stages[row.stage] + (row.action ? ' · Action' : ''));
  copy.append(title, meta);
  const summary = entry.firstElementChild;
  summary.replaceChildren(marker, copy);
  if (scored(row)) {
    const score = el('span', 'audit-score', scoreLabel(row.score));
    score.title = 'MiniLM action similarity. Threshold ' + cutoff;
    summary.append(score);
  }
  summary.append(icon(ChevronDown));
  entry.lastElementChild.replaceWith(evidence(row));
}

export function createAudit(container) {
  container.classList.add('audit');
  container.style.setProperty('--cutoff', (actionThreshold + 1) * 50 + '%');
  const style = el('style', '', css);
  const tools = el('div', 'audit-tools');
  const counts = el('div', 'audit-counts');
  counts.setAttribute('role', 'group');
  counts.setAttribute('aria-label', 'Filter prefetch decisions');
  const buttons = Object.entries(groups).map(([group, label]) => {
    const button = el('button');
    button.type = 'button';
    button.dataset.filter = group;
    button.append(el('b'), el('span', '', label));
    button.onclick = () => {
      active = active === group ? 'all' : group;
      if (select.value in states) select.value = '';
      filter();
    };
    counts.append(button);
    return button;
  });
  const controls = el('div', 'audit-controls');
  const search = el('label', 'audit-search');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Search links';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Search titles, paths and reasons');
  input.oninput = () => filter();
  search.append(icon(Search), input);
  const filters = el('label', 'audit-filter');
  const select = el('select');
  select.setAttribute('aria-label', 'Filter by check or status');
  select.add(new Option('All checks', ''));
  for (const [label, choices] of [
    ['Check', { rules: 'Rules', model: 'Model', fetch: 'Fetch', queue: 'Queue' }],
    ['More statuses', { checking: 'Checking', queued: 'Queued', deferred: 'Deferred', cached: 'Cached' }],
  ]) {
    const group = el('optgroup');
    group.label = label;
    for (const [key, name] of Object.entries(choices)) group.append(new Option(name, key));
    select.append(group);
  }
  select.onchange = () => {
    if (select.value in states) active = 'all';
    filter();
  };
  filters.append(icon(ListFilter), select, icon(ChevronDown));
  controls.append(search, filters);
  const guide = el('details', 'audit-guide');
  const summary = el('summary');
  summary.append(icon(ShieldCheck), 'Action threshold ', el('b', '', cutoff), icon(ChevronDown));
  guide.append(summary, el('p', '', 'Rules screen links first. MiniLM compares eligible labels with example actions on this device. ' +
    'Cosine similarity ranges from −1 to 1. A score of ' + cutoff + ' or higher skips the link. ' +
    'The score doesn’t predict the probability of an action.'));
  const caption = el('div', 'audit-caption');
  const results = el('span');
  const reset = el('button', 'audit-reset');
  reset.type = 'button';
  reset.append(icon(X), 'Clear filters');
  reset.onclick = () => {
    active = 'all';
    input.value = select.value = '';
    filter();
    input.focus();
  };
  caption.append(results, reset);
  tools.append(counts, controls, guide, caption);

  const list = el('div', 'audit-list');
  const empty = el('div', 'audit-empty');
  container.replaceChildren(style, tools, list, empty);
  let entries = new Map(), active = 'all';

  function filter(keepScroll = false) {
    const term = input.value.trim().toLowerCase();
    let shown = 0;
    const other = { checking: 0, queued: 0, cached: 0, deferred: 0 };
    for (const { row, entry, haystack } of entries.values()) {
      entry.hidden = !(matchGroup(row, active) && matchFilter(row, select.value) && haystack.includes(term));
      if (!entry.hidden) shown++;
      if (row.status in other) other[row.status]++;
    }
    for (const button of buttons) button.setAttribute('aria-pressed', String(active === button.dataset.filter));
    const filtered = !!(term || active !== 'all' || select.value);
    reset.hidden = !filtered;
    const summary = Object.entries(other).filter(([, n]) => n).map(([name, n]) => n + ' ' + name).join(' · ');
    results.textContent = filtered ? shown + ' of ' + entries.size + (entries.size === 1 ? ' link' : ' links')
      : summary || 'Link decisions';
    if (!keepScroll) list.scrollTop = 0;
    list.hidden = !shown;
    empty.hidden = !!shown;
    if (!shown) showEmpty(SearchX, 'No matching links', 'Try another search or clear the filters.');
  }

  function showEmpty(glyph, title, detail) {
    const symbol = el('div', 'audit-symbol');
    symbol.append(icon(glyph));
    empty.replaceChildren(symbol, el('strong', '', title), el('p', '', detail));
  }

  function update(rows, enabled, linked) {
    if (!enabled || !linked || !rows?.length) {
      tools.hidden = list.hidden = true;
      empty.hidden = false;
      entries.clear();
      list.replaceChildren();
      if (!enabled || !linked) {
        input.value = select.value = '';
        active = 'all';
        showEmpty(ShieldCheck, 'Prefetch is off', (enabled ? 'Turn on Prefetch linked pages' :
          'Turn on Search by meaning, then Prefetch linked pages') + ' to see how Tiny checks links on this site.');
      } else showEmpty(ListFilter, 'No links to check yet', 'Decisions will appear here when Tiny finds links on the current page.');
      return;
    }
    tools.hidden = false;
    const next = new Map(), repeated = new Map();
    const counts = { all: 0, read: 0, skipped: 0, actions: 0 };
    // Pathless rule skips can repeat. Keep the same details nodes as the
    // queue advances so focus, scroll and expanded explanations survive.
    let cursor = list.firstElementChild;
    for (const row of rows) {
      const key = row.path || row.title;
      const nth = repeated.get(key) || 0;
      repeated.set(key, nth + 1);
      const identity = JSON.stringify([key, nth]);
      const signature = JSON.stringify([row.title, row.path, row.status, row.stage, row.reason, row.action, row.score, row.example]);
      const cached = entries.get(identity);
      const entry = cached?.entry || el('details', 'audit-entry');
      if (!cached) entry.append(el('summary'), el('div'));
      if (signature !== cached?.signature) setEntry(entry, row);
      const haystack = cached?.signature === signature ? cached.haystack : [
        row.title, row.path, row.reason, row.example, row.status, stages[row.stage], row.action ? 'action' : ''
      ].join(' ').toLowerCase();
      next.set(identity, { row, entry, signature, haystack });
      if (cursor !== entry) list.insertBefore(entry, cursor);
      cursor = entry.nextElementSibling;
      for (const group of Object.keys(groups)) if (matchGroup(row, group)) counts[group]++;
    }
    for (const [key, { entry }] of entries) if (!next.has(key)) entry.remove();
    entries = next;
    for (const button of buttons) button.firstElementChild.textContent = counts[button.dataset.filter];
    filter(true);
  }

  return { update };
}
