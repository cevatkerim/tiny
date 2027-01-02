import { Bug, ArrowUpRight, createElement } from 'lucide';
import { connect } from './view.js';
import { broker } from './bridge.js';
import { hostPattern } from './site-access.js';
import { languagePicker } from './language-picker.js';
import { toolTrustHint } from './preferences.js';
import { removePacks, savedSize } from './speech-pack.js';
import { megabytes } from '../engine/languages.js';
import css from './ui.css?inline';
const root = document.querySelector('#tiny').attachShadow({ mode: 'open' });
root.innerHTML = `<style>${css}</style><main class="popup">
  <header><img src="icon48.png" width="32" height="32" alt=""><div><h1>Tiny Assistant</h1><div id="host">Checking this tab…</div></div></header>
  <label class="line enable">Enable on this site<input type="checkbox" role="switch" id="enable" disabled></label>
  <div id="access" hidden>
    <label class="remember"><input type="checkbox" id="remember" checked disabled aria-describedby="scope">Remember this site</label>
    <p id="scope"></p>
    <p id="notice" role="status"></p>
  </div>
  <div id="options" hidden>
    <div id="speech" class="group"></div>
    <div class="group">
      <label class="line">Show bar<select id="reveal" aria-label="Show bar">
        <option value="hover">On hover</option><option value="always">Always</option><option value="manual">Manually</option></select></label>
      <label class="line">Dim when idle<input type="checkbox" id="dim" role="switch"></label>
      <label class="line">Suggestions<input type="checkbox" id="suggestions" role="switch"></label>
      <div id="replySetting">
        <label class="line">Listen for site tool replies<input type="checkbox" id="voiceFollowUp" role="switch"></label>
        <label class="line">Hands-free site tools<input type="checkbox" id="handsFreeTools" role="switch" aria-describedby="toolTrust"></label>
        <p id="toolTrust">${toolTrustHint}</p>
      </div>
      <p id="hint"></p>
    </div>
    <div class="group">
      <label class="line">Search by meaning<input type="checkbox" id="semantic" role="switch"></label>
      <div id="search" hidden>
        <label class="line">Prefetch linked pages<input type="checkbox" id="linked" role="switch"></label>
        <p>Trusted sites only. Reads up to 20 public links per page without cookies.</p>
        <label class="line">Keep index for 7 days<input type="checkbox" id="cache" role="switch"></label>
        <p>Saves titles, paths and embeddings locally. Turn off to erase them.</p>
      </div>
    </div>
  </div>
  <p id="note">Access applies to this tab while you stay on this site.</p>
  <button id="debug" class="primary" disabled>Open debug panel</button>
</main>`;
const $ = sel => root.querySelector(sel);
$('#replySetting').hidden = !!import.meta.env.EVENT_PAGE;
const switches = ['dim', 'suggestions', 'voiceFollowUp', 'handsFreeTools'];
const icon = glyph => createElement(glyph, { 'aria-hidden': 'true', 'stroke-width': 1.8 });
$('#debug').prepend(icon(Bug));
$('#debug').append(icon(ArrowUpRight));
let view, busy = false;
const showLanguage = languagePicker($('#speech'), value => view.send('preferences', value));
const removeLanguages = document.createElement('button');
removeLanguages.id = 'remove-languages';
removeLanguages.hidden = true;
$('#speech').append(removeLanguages);
async function showDownloads() {
  const bytes = await savedSize();
  removeLanguages.hidden = !bytes;
  removeLanguages.textContent = 'Delete downloaded languages (' + megabytes(bytes) + ')';
}
removeLanguages.onclick = () => removePacks().catch(() => {}).then(showDownloads);
showDownloads();
function showAccess(site) {
  $('#access').hidden = !site;
  $('#enable').disabled = busy || !site;
  $('#remember').disabled = busy || !site || site.incognito;
  if (!site) return;
  if (site.incognito) $('#remember').checked = false;
  else if (site.enabled && !busy) $('#remember').checked = site.remembered;
  $('#scope').textContent = site.incognito ? 'Incognito access is temporary.' :
    !$('#remember').checked ? 'Only in this tab while you stay on this site.' :
    site.remembered ? 'Opens in new tabs and after browser restarts.' :
    'Allow site access to open Tiny automatically on future visits and in new tabs.';
}
function show(state, site) {
  $('#host').textContent = site?.host || 'Open a regular website';
  $('#host').title = site?.origin || '';
  if (!busy) $('#enable').checked = !!site?.enabled;
  showAccess(site);
  const ready = state.active && state.tabId === site?.tabId && state.origin === site?.origin;
  $('#debug').disabled = !ready;
  $('#options').hidden = !ready;
  $('#note').hidden = !state.error && (!site?.enabled || !!ready);
  $('#note').textContent = state.error || 'Connecting to the page…';
  if (!ready) return;
  showLanguage(state.prefs, state.mode !== 'idle');
  for (const id of switches) {
    $('#' + id).checked = state.prefs[id];
    $('#' + id).disabled = state.mode !== 'idle';
  }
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
  $('#remember').disabled = true;
}
async function setAccess(enabled) {
  const { site } = view;
  const remember = enabled && !site.incognito && $('#remember').checked;
  busy = true;
  showAccess(site);
  $('#notice').textContent = '';
  try {
    // Keep request() directly inside the user's trusted checkbox gesture.
    let granted = false;
    if (remember) {
      granted = await chrome.permissions.request({ origins: [hostPattern(site.origin)] }).catch(() => false);
    }
    await view.enable(enabled, granted);
    busy = false;
    $('#enable').checked = view.site.enabled;
    showAccess(view.site);
    if (remember && !view.site.remembered) {
      $('#notice').textContent = 'Site access wasn’t granted. Tiny is available in this tab only.';
    }
  } catch { busy = false; error(); }
}
$('#enable').onchange = e => setAccess(e.target.checked);
$('#remember').onchange = () => {
  if (view.site.enabled) return setAccess(true);
  showAccess(view.site);
};
$('#debug').onclick = () => (import.meta.env.EVENT_PAGE ? broker('debug') :
  chrome.sidePanel.open({ windowId: view.site.windowId })).then(() => window.close()).catch(error);
for (const id of ['reveal', ...switches]) {
  $('#' + id).onchange = e => view.send('preferences', { [id]: id === 'reveal' ? e.target.value : e.target.checked });
}
for (const id of ['semantic','linked','cache']) $('#' + id).onchange = e => view.send(id, e.target.checked);
connect(show).then(v => { view = v; }).catch(error);
