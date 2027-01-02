import { ChevronRight, RefreshCw, Scan, Search, Settings, createElement } from 'lucide';
import { setupDebug } from '../widget/debug.js';
import { setupMatching } from '../widget/settings.js';
import { createAudit } from './audit.js';
import { connect } from './view.js';
import { version } from './manifest.json';
import html from './surface.html?raw';
import common from './ui.css?inline';
import css from './panel.css?inline';

const root = document.querySelector('#tiny').attachShadow({ mode: 'open' });
root.innerHTML = html;
const $ = selector => root.querySelector(selector);
const icon = value => createElement(value, { 'aria-hidden': 'true', 'stroke-width': 1.8 });
const lifetime = new AbortController();
const audit = createAudit($('#audit'));
let view, current, previous, tab = 'prefetch', online = false;
const send = (action, value) => view?.send(action, value);
const inspector = setupDebug(root, {
  scope: 'chrome', signal: lifetime.signal, open: true, reposition() {},
  onSettings: import.meta.env.FIREFOX ? null : () => settings(),
});
const settings = import.meta.env.FIREFOX ? null : setupMatching(root, (resolve, label, connection) => {
  online = !!connection;
  send('provider', connection ? { connection, label } : null);
}, lifetime.signal);
if (settings) {
  $('.matching-data').textContent = 'Only your command and visible labels can go to OpenRouter. Indexing and action checks stay local.';
  $('.matching-key').textContent = 'Closing Debug, switching tabs or disconnecting clears your key.';
} else $('.settings').style.display = 'none';
$('.release').textContent = 'v' + version;
const style = document.createElement('style');
style.textContent = common + css;
root.append(style);
$('.settings').append(icon(Settings));
$('#refresh').append(icon(RefreshCw));
$('footer').before($('.debug-panel'));
$('.debug-clear').onclick = () => send('clearLog');
$('.debug-foot').textContent = 'Latest 50 commands · Switch tabs or clear to reset.';
$('#silence-delay').addEventListener('input', () => send('silence', inspector.silenceMs));
$('.silence-reset').addEventListener('click', () => send('silence', inspector.silenceMs));
$('.debug-panel').addEventListener('keydown', e => {
  if (e.key === 'Escape') e.stopPropagation();
}, { capture: true });

function row(kind, name, subtitle, action) {
  const button = document.createElement('button');
  button.className = 'row';
  button.dataset.kind = kind;
  const text = document.createElement('span');
  const label = document.createElement('strong'), detail = document.createElement('small');
  label.textContent = name;
  detail.textContent = subtitle;
  text.append(label, detail);
  button.append(text);
  if (action) button.append(icon(ChevronRight));
  button.onclick = action;
  button.disabled = !action;
  $('.list').append(button);
}
function browse(s) {
  const list = $('.list'), offset = list.scrollTop;
  const mapped = tab === 'map', indexed = tab === 'index';
  $('.memory').hidden = !mapped;
  $('.index-info').hidden = !indexed || !s.enabled;
  $('#remember').checked = s.map.enabled;
  $('#forget').disabled = !s.map.pages.length;
  $('#cache').checked = s.cache;
  $('#cache').disabled = !s.persistent || s.mode !== 'idle';
  list.replaceChildren();
  if (mapped) for (const entry of s.map.pages) {
    const here = entry.path === s.map.path;
    row('page', entry.title, (here ? 'Here · ' : '') + entry.path + ' · ' + entry.labels.length + ' labels',
      here ? null : () => send('visit', { path: entry.path }));
    if (!entry.labels.length) continue;
    const details = document.createElement('details');
    details.className = 'saved';
    details.innerHTML = '<summary>Saved controls and headings</summary>';
    for (const target of entry.labels) {
      const button = document.createElement('button');
      button.textContent = target.name;
      button.onclick = () => send('visit', { path: entry.path, name: target.name, kind: target.kind });
      details.append(button);
    }
    list.append(details);
  } else {
    const items = indexed ? s.stories : s.items.map(item => ({ item }));
    items.forEach(({ item, linked, body, kind }, index) => {
      const type = linked ? 'Linked page' : body ? (kind === 'page' ? 'Page text' : 'Article text') : 'Headline & preview';
      const subtitle = indexed ? type + (item.savedPath ? ' · Saved' : ' · On this page') :
        item.caption ? (item.toolbar ? 'Toolbar' : 'Control') + (item.native ? ' · local label' : ' · highlight only') :
        item.kind + (item.current ? ' · Here' : '');
      row(kind || item.kind, item.name, subtitle, () => send('inspect', { index, indexed, name: item.name }));
      if (s.selected && s.selected === item.id) list.lastChild.classList.add('active');
    });
  }
  if (!list.children.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = indexed && !s.enabled ? 'Enable Search by meaning in Prefetch to build an index.' :
      mapped ? 'No routes saved for this site.' : 'No items found yet.';
    list.append(empty);
  }
  list.scrollTop = offset;
}

const controlList = $('#control-list'), controlSearch = $('#control-search');
const found = $('#controls-found'), skipped = $('#controls-skipped');
$('.control-search').prepend(icon(Search));
let showSkipped = false, renderedScan;

function resetControls() {
  showSkipped = false;
  controlSearch.value = '';
  controlList.replaceChildren();
  renderedScan = null;
}

function controlRow(entry, item, index, token) {
  const live = !entry.reason && item;
  const row = document.createElement(live ? 'button' : 'div');
  row.className = 'control-row';
  const text = document.createElement('span');
  const add = (kind, content) => {
    const line = document.createElement('span');
    line.className = 'control-' + kind;
    line.dir = 'auto';
    line.textContent = content;
    text.append(line);
  };
  add('name', entry.name || 'Label withheld');
  add('meta', [entry.role, entry.area, entry.source].filter(Boolean).join(' · '));
  if (live && item.aliases?.length) add('meta', 'Also matches “' + item.aliases.join('”, “') + '”');
  row.append(text);
  if (!live) {
    add('reason', entry.reason || 'No longer available. Rescan the page.');
    return row;
  }
  row.dataset.id = item.id;
  row.title = 'Highlight on page';
  row.append(icon(Scan));
  row.onclick = () => {
    const target = current?.items?.[index];
    if (tab !== 'controls' || !row.isConnected || current?.token !== token ||
        !target || target.id !== item.id || target.name !== item.name) return;
    send('inspect', { index, indexed: false, name: item.name });
  };
  return row;
}

function controls(s, reset = false) {
  const { rows = [], shadows = 0, frames = 0, ms = 0, limited = 0 } = s.controls || {};
  // Keep the focused button and scroll position through voice and index updates.
  if (reset || !s.token || renderedScan !== s.token) {
    renderedScan = s.controls ? s.token : null;
    const offset = reset ? 0 : controlList.scrollTop;
    const skippedCount = rows.filter(row => row.reason).length;
    found.querySelector('b').textContent = rows.length - skippedCount;
    skipped.querySelector('b').textContent = skippedCount;
    found.setAttribute('aria-pressed', String(!showSkipped));
    skipped.setAttribute('aria-pressed', String(showSkipped));
    const query = controlSearch.value.trim().toLowerCase();
    const indices = new Map(s.items.map((item, index) => [item.id, index]));
    const filtered = rows.filter(row => !!row.reason === showSkipped && (!query ||
      [row.name, row.role, row.area, row.source, row.reason, s.items[indices.get(row.id)]?.aliases].join(' ').toLowerCase().includes(query)));
    const stats = [Math.round(ms) + ' ms', shadows + ' shadow root' + (shadows === 1 ? '' : 's'),
      frames + ' frame' + (frames === 1 ? '' : 's')];
    $('#control-stats').textContent = s.controls ? stats.join(' · ') : '';
    $('#control-count').textContent = filtered.length + ' shown';
    $('#control-limit').hidden = !limited;
    $('#control-limit').textContent = limited ? 'Scan limit reached. Some controls may be missing.' : '';
    $('#control-hint').textContent = showSkipped ? 'Skipped controls are excluded from matching.' :
      'Select a control to highlight it without activating it.';
    const list = document.createDocumentFragment();
    for (const entry of filtered) {
      const index = entry.id && indices.get(entry.id);
      list.append(controlRow(entry, s.items[index], index, s.token));
    }
    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = !s.controls ? 'No scan available. Rescan the page to check controls.' :
        query ? 'No matches in this filter. Try another word or switch filters.' :
        showSkipped ? 'No controls were skipped.' : 'No controls found. Try rescanning after the page loads.';
      list.append(empty);
    }
    controlList.replaceChildren(list);
    controlList.scrollTop = offset;
  }
  for (const button of controlList.querySelectorAll('button')) {
    const selected = button.dataset.id === s.selected;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-current', String(selected));
  }
}

for (const button of [found, skipped]) button.onclick = () => {
  showSkipped = button === skipped;
  controls(current, true);
};
controlSearch.oninput = () => controls(current, true);

function render(s) {
  current = s;
  if (previous && (!s.active || previous.tabId !== s.tabId || previous.origin !== s.origin)) {
    if (settings && (online || $('#matching').open)) settings.disconnect();
    inspector.render(inspector.ledger.snapshot());
    audit.update([], false, false);
    $('.list').replaceChildren();
    resetControls();
  }
  previous = s.active ? s : null;
  $('.site').classList.toggle('connected', s.active);
  $('.site strong').textContent = s.host || 'No site connected';
  for (const button of root.querySelectorAll('nav button')) button.setAttribute('aria-pressed', String(button.id === tab));
  $('.settings').disabled = $('#refresh').disabled = !s.active || s.mode !== 'idle';
  $('.disconnected').hidden = s.active;
  $('.prefetch').hidden = !s.active || tab !== 'prefetch';
  $('.debug-panel').hidden = !s.active || tab !== 'commands';
  $('#control-view').hidden = !s.active || tab !== 'controls';
  $('.browse').hidden = !s.active || ['commands','prefetch','controls'].includes(tab);
  $('.model').textContent = s.model || 'Local mode';
  $('.kev').hidden = !s.active || !import.meta.env.KEV || s.online;
  $('.kev input').checked = !!s.kev;
  $('.kev input').disabled = s.mode !== 'idle';
  $('#now span').textContent = s.items?.length ?? '';
  $('#map span').textContent = s.map?.pages.length ?? '';
  $('#index span').textContent = s.count ?? '';
  if (!s.active) return;
  if (online && !s.online && !$('#matching').open) settings.disconnect();
  inspector.setModel(s.model === 'Local mode' ? '' : s.model);
  inspector.render(s.commands);
  $('.debug-foot').textContent = 'Latest 50 commands · Switch tabs or clear to reset.';
  inspector.setDelay(s.silenceMs, false);
  for (const id of ['semantic','linked','next-links','clear-index']) $('#' + id).disabled = s.mode !== 'idle' || s.toggling;
  $('#semantic').checked = s.enabled;
  $('#linked').checked = s.linked;
  $('.linked').hidden = !s.enabled;
  $('.error').hidden = !s.error;
  $('.error').textContent = s.error || '';
  $('#index-state').textContent = !s.enabled ? '' : s.progress ? 'Indexing ' + s.progress.done + '/' + s.progress.total : s.count + ' indexed';
  const { available = 0, pending, total, skipped, more, message } = s.status || {};
  $('#linked-state').textContent = !s.linked ? 'Off' : message || (!s.status ? 'Starting…' : pending ?
    (available + skipped) + ' / ' + total + ' checked' : available + ' ready');
  $('#linked-help').textContent = !s.linked ? 'Only on trusted sites. Up to 20 public links per page, without cookies.' :
    (message ? 'Background reads paused.' : pending ? 'Checking direct links on this page…' : 'Direct links only · No cookies or redirects');
  $('#linked-progress').hidden = !s.linked || !pending || !!message;
  $('#linked-progress').max = total || 1;
  $('#linked-progress').value = available + (skipped || 0);
  $('#next-links').hidden = !more || !!pending || !!message;
  $('#next-links').textContent = 'Index next ' + more;
  audit.update(s.audit, s.enabled, s.linked);
  if (tab === 'controls') controls(s);
  if (!$('.browse').hidden) browse(s);
}

for (const button of root.querySelectorAll('nav button')) button.onclick = () => {
  if (tab === 'controls' || button.id === 'controls') send('watchControls', button.id === 'controls');
  tab = button.id;
  render(current);
};
$('.settings').onclick = settings;
$('#refresh').onclick = () => send('refresh');
for (const id of ['semantic','linked','cache','remember']) $('#' + id).onchange = e => send(id, e.target.checked);
$('.kev input').onchange = e => send('kev', e.target.checked);
$('#clear-index').onclick = () => send('semantic', false);
$('#next-links').onclick = () => send('more');
$('#forget').onclick = () => send('forget');
render({ active: false });
connect(render, true).then(client => { view = client; }).catch(() => {
  $('.disconnected').textContent = 'Could not connect. Reload the extension and reopen Debug.';
});
