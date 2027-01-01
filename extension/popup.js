import { Bug, ArrowUpRight, createElement } from 'lucide';
import { connect } from './view.js';
import css from './ui.css?inline';
const root = document.querySelector('#tiny').attachShadow({ mode: 'open' });
root.innerHTML = `<style>${css}</style><main class="popup">
  <header><img src="icon48.png" width="32" height="32" alt=""><div><h1>Tiny Assistant</h1><div id="host">Checking this tab…</div></div></header>
  <label class="line enable">Enable on this site<input type="checkbox" role="switch" id="enable" disabled></label>
  <div id="options" hidden>
    <div class="group">
      <label class="line">Show bar<select id="reveal" aria-label="Show bar">
        <option value="hover">On hover</option><option value="always">Always</option><option value="manual">Manually</option></select></label>
      <label class="line">Dim when idle<input type="checkbox" id="dim" role="switch"></label>
      <label class="line">Suggestions<input type="checkbox" id="suggestions" role="switch"></label>
      <p id="hint"></p>
    </div>
    <div class="group">
      <label class="line">Search by meaning<input type="checkbox" id="semantic" role="switch"></label>
      <div id="search" hidden>
        <label class="line">Prefetch linked pages<input type="checkbox" id="linked" role="switch"></label>
        <p>Only on trusted sites. Reads up to 20 public links per page without cookies.</p>
        <label class="line">Keep index for 7 days<input type="checkbox" id="cache" role="switch"></label>
        <p>Save titles, paths and embeddings on this device. Switching this off erases the saved copy.</p>
      </div>
    </div>
  </div>
  <p id="note">Access applies to this tab while you stay on this site.</p>
  <button id="debug" class="primary" disabled>Open debug panel</button>
</main>`;
const $ = sel => root.querySelector(sel);
const icon = glyph => createElement(glyph, { 'aria-hidden': 'true', 'stroke-width': 1.8 });
$('#debug').prepend(icon(Bug));
$('#debug').append(icon(ArrowUpRight));
let view;
function show(state, site) {
  $('#host').textContent = site?.host || 'Open a regular website';
  $('#enable').checked = !!site?.enabled;
  $('#enable').disabled = !site;
  const ready = state.active && state.tabId === site?.tabId && state.origin === site?.origin;
  $('#debug').disabled = !ready;
  $('#options').hidden = !ready;
  $('#note').hidden = !!ready && !state.error;
  $('#note').textContent = state.error || (site?.enabled ? 'Connecting to the page…' :
    'Access applies to this tab while you stay on this site.');
  if (!ready) return;
  for (const id of ['dim','suggestions']) $('#' + id).checked = state.prefs[id];
  $('#reveal').value = state.prefs.reveal;
  $('#hint').textContent = state.prefs.reveal === 'hover' ? 'Move to the bottom center or press Alt + Shift + S.' :
    'Press Alt + Shift + S to bring the bar into focus.';
  $('#search').hidden = !state.enabled;
  $('#semantic').checked = state.enabled;
  $('#linked').checked = state.linked;
  $('#cache').checked = state.cache;
  for (const id of ['semantic','linked','cache']) $('#' + id).disabled = state.toggling || state.mode !== 'idle';
  if (!state.persistent) $('#cache').disabled = true;
}
function error() {
  $('#note').hidden = false;
  $('#note').textContent = 'This tab is unavailable. Try refreshing a regular website.';
  $('#enable').disabled = true;
}
$('#enable').onchange = async e => {
  e.target.disabled = true;
  try { await view.enable(e.target.checked); } catch { error(); }
};
$('#debug').onclick = () => chrome.sidePanel.open({ windowId: view.site.windowId }).then(() => window.close()).catch(error);
for (const id of ['reveal','dim','suggestions']) {
  $('#' + id).onchange = e => view.send('preferences', { [id]: id === 'reveal' ? e.target.value : e.target.checked });
}
for (const id of ['semantic','linked','cache']) $('#' + id).onchange = e => view.send(id, e.target.checked);
connect(show).then(v => { view = v; }).catch(error);
