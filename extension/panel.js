import { ChevronRight, RefreshCw, Settings, createElement } from 'lucide';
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
        item.caption ? 'Toolbar · highlight only' :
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

function render(s) {
  current = s;
  if (previous && (!s.active || previous.tabId !== s.tabId || previous.origin !== s.origin)) {
    if (settings && (online || $('#matching').open)) settings.disconnect();
    inspector.render(inspector.ledger.snapshot());
    audit.update([], false, false);
    $('.list').replaceChildren();
  }
  previous = s.active ? s : null;
  $('.site').classList.toggle('connected', s.active);
  $('.site strong').textContent = s.host || 'No site connected';
  for (const button of root.querySelectorAll('nav button')) button.setAttribute('aria-pressed', String(button.id === tab));
  $('.settings').disabled = $('#refresh').disabled = !s.active || s.mode !== 'idle';
  $('.disconnected').hidden = s.active;
  $('.prefetch').hidden = !s.active || tab !== 'prefetch';
  $('.debug-panel').hidden = !s.active || tab !== 'commands';
  $('.browse').hidden = !s.active || ['commands','prefetch'].includes(tab);
  $('.model').textContent = s.model || 'Local mode';
  $('.kev').hidden = !s.active || !import.meta.env.KEV || s.online;
  $('.kev input').checked = !!s.kev;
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
  if (!$('.browse').hidden) browse(s);
}

for (const button of root.querySelectorAll('nav button')) button.onclick = () => {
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
