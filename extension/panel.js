import { ArrowUp, ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleDot, Crosshair, FileText, Heading,
  Link2, Mic, MousePointer2, Newspaper, RefreshCw, Settings, ShieldCheck, TextCursorInput, X, createElement } from 'lucide';
import { createVoice } from '../engine/voice.js';
import { pickTarget, requestedLink } from '../engine/selection.js';
import { rank } from '../engine/ranking.js';
import { contentQuery } from '../engine/semantic.js';
import { eligiblePath } from '../engine/page-links.js';
import { findPage, safeRoute } from '../engine/site-map.js';
import { setupDebug } from '../widget/debug.js';
import { setupMatching } from '../widget/settings.js';
import { ribbon } from '../widget/ribbon.js';
import { inspect, activeSite, send } from './bridge.js';
import { updateMap } from './memory.js';
import { SiteIndex } from './search.js';
import { batchSize } from './linked-queue.js';
import { matchLocally, unload } from './local.js';
import { version } from './manifest.json';
import html from './surface.html?raw';
import css from './panel.css?inline';

const root = document.querySelector('#tiny').attachShadow({ mode: 'open' });
root.innerHTML = html;
const $ = selector => root.querySelector(selector);
const icon = value => createElement(value, { 'aria-hidden': 'true', 'stroke-width': 1.8 });
const lifetime = new AbortController();
const inspector = setupDebug(root, {
  scope: 'chrome', signal: lifetime.signal, reposition() {}, onSettings: () => {
    if (page && mode === 'idle') settings();
  },
});
$('header').insertBefore($('.debug-toggle'), $('.settings'));
$('.release').textContent = 'v' + version;
const style = document.createElement('style');
style.textContent = css;
root.append(style);
const list = $('.list'), input = $('.type input'), wave = ribbon($('canvas'));
const kinds = {
  nav: [ArrowUpRight, 'Navigation'], link: [Link2, 'Link'], heading: [Heading, 'Heading'],
  article: [Newspaper, 'Article'],
  button: [MousePointer2, 'Button'], field: [TextCursorInput, 'Field'], page: [FileText, 'Visited page'],
};
for (const [selector, glyph] of [['.settings', Settings], ['.cancel', X], ['.dismiss', X],
  ['.previous', ChevronLeft], ['.next', ChevronRight],
  ['#refresh', RefreshCw], ['.submit', ArrowUp]]) $(selector).append(icon(glyph));

let page, map, voice, resolver, operation, landing, syncTimer, results;
let mode = 'idle', view = 'now', revision = 0, selected = '', library, toggling = false;
function setMatching(online, label) {
  const useKev = !online && import.meta.env.KEV && $('.kev input').checked;
  $('.kev').hidden = !import.meta.env.KEV || !!online;
  if (!useKev) unload();
  resolver = online || (useKev ? matchLocally : null);
  const model = label || (useKev ? 'Kev 0.6B' : '');
  inspector.setModel(model);
  $('.model').textContent = model || 'Local mode';
  $('footer').replaceChildren(icon(ShieldCheck), online ? 'Only this page’s labels and command go to AI.' : 'Speech and matching run on this device.');
}
$('.kev input').onchange = () => setMatching(null);
const settings = setupMatching(root, setMatching, lifetime.signal, inspector.ledger);
$('.matching-data').textContent = 'Audio and your site map stay local. Labels can contain private text. Charges may apply.';
$('.matching-key').textContent = 'Your key goes directly to OpenRouter. Switching tabs or sites, closing the panel or disconnecting clears it.';
settings.disconnect();

function response(message, action, callback) {
  $('.pager').hidden = true;
  $('.response').hidden = !message;
  $('[role=status]').textContent = message || '';
  $('.follow').hidden = !callback;
  $('.follow').textContent = action || '';
  $('.follow').onclick = callback || null;
}
function state(next) {
  mode = next;
  $('.bar').dataset.state = next;
  const idle = mode === 'idle', listening = mode === 'listening';
  $('.talk').disabled = !page || !(idle || listening);
  $('.mic').replaceChildren(icon(listening ? Check : Mic));
  $('.call').textContent = ({
    idle: 'Talk to Tiny', loading: 'Preparing…', permission: 'Allow mic',
    listening: 'Finish now', finishing: 'Transcribing…', looking: 'Finding…',
  })[mode];
  $('.cancel').hidden = idle;
  $('.settings').disabled = !page || !idle;
  $('.debug-connect').disabled = !page || !idle;
  $('.kev input').disabled = !idle;
  for (const id of ['semantic', 'linked', 'next-links', 'clear-index']) $('#' + id).disabled = !idle || toggling;
  $('.type input').disabled = !page || !idle;
  $('.submit').disabled = input.disabled || !input.value.trim();
  $('#refresh').disabled = !idle;
  $('.bar progress').hidden = mode !== 'loading';
  wave.setMode(idle ? 'idle' : listening ? 'live' : 'waiting');
}
function cancel() {
  operation?.abort();
  operation = null;
  results = null;
  if (mode !== 'idle' && mode !== 'looking') {
    voice?.destroy();
    voice = null;
  }
  response('');
  state('idle');
}
function forgetTab() {
  cancel();
  voice?.destroy();
  voice = landing = page = map = null;
  selected = input.value = '';
  settings.disconnect();
  unload();
  inspector.ledger.clear();
  library?.reset();
  library = null;
  view = 'now';
  state('idle');
}

function listen() {
  if (!page) return;
  if (mode === 'listening') return voice.stop();
  if (mode !== 'idle') return;
  ++revision;
  landing = null;
  response('');
  voice ??= createVoice({
    onState: state,
    onLevel: level => wave.level(level),
    onProgress: progress => { $('.bar progress').value = progress; },
    onDraft: draft => { if (mode === 'listening') response(draft); },
    onError(message, name) {
      if (name === 'NotAllowedError') {
        response('Microphone access is blocked.', 'Set up mic', () => {
          chrome.tabs.create({ url: chrome.runtime.getURL('microphone.html') });
        });
      } else response(message);
    },
    onText: (text, timing) => run(text, timing),
  }, { workerUrl: chrome.runtime.getURL('recognizer.js'), workletUrl: chrome.runtime.getURL('capture.js') });
  voice.start(inspector.silenceMs);
}

function empty(title, detail) {
  const block = document.createElement('div'), head = document.createElement('strong');
  block.className = 'empty';
  head.textContent = title;
  block.append(head, detail);
  list.replaceChildren(block);
}
function row(kind, name, subtitle, action, id) {
  const button = document.createElement('button');
  button.className = 'row';
  button.dataset.kind = kind;
  button.innerHTML = '<span class="kind"></span><div><strong></strong><small></small></div>';
  button.querySelector('span').append(icon(kinds[kind][0]));
  button.querySelector('strong').textContent = name;
  button.querySelector('small').textContent = subtitle;
  button.title = name + ' · ' + subtitle;
  button.disabled = !action;
  if (id) {
    button.dataset.id = id;
    button.classList.toggle('active', id === selected);
  }
  button.append(icon(!action ? CircleDot : kind === 'page' ? ChevronRight : Crosshair));
  button.onclick = action;
  list.append(button);
}
function renderLinks() {
  const on = !!library?.linkId;
  const status = library?.queue?.status;
  $('.linked').hidden = !library?.enabled;
  $('#linked').checked = on;
  const progress = $('#linked-progress'), more = $('#next-links');
  progress.hidden = more.hidden = true;
  let label = on ? 'Starting…' : 'Off';
  let detail = 'Only enable on trusted sites. Checks up to ' + batchSize + ' public links per page without cookies.';
  if (on && status) {
    const { message, available, skipped, pending, total } = status;
    if (message) {
      label = message;
      detail = 'Background reads are paused. You can still search saved pages.';
    } else if (pending) {
      label = (available + skipped) + ' / ' + total + ' checked';
      progress.hidden = false;
      progress.max = total;
      progress.value = available + skipped;
      detail = available + ' ready · Search while indexing continues.';
    } else {
      label = total ? available + ' ready' : 'No eligible links';
      detail = status.remaining ? status.remaining + ' more links on this page.' :
        status.blocked ? skipped + ' skipped, including ' + status.blocked + ' flagged by the safety check.' :
        skipped ? skipped + ' skipped. Some pages have no readable public text.' :
        'Switch off to forget pages you haven’t visited.';
      more.hidden = !status.more;
      more.textContent = 'Index next ' + status.more;
    }
  }
  $('#linked-state').replaceChildren(label, icon(ChevronRight));
  $('#linked-help').textContent = detail;
}

function renderIndex() {
  $('.semantic').hidden = !page;
  $('.index-info').hidden = view !== 'index' || !page;
  const enabled = !!library?.enabled;
  const count = library?.records.size || 0;
  const progress = library?.progress;
  $('#semantic').checked = enabled;
  renderLinks();
  $('#index span').textContent = count;
  $('#index-state').replaceChildren(library?.error || (progress ? 'Indexing ' + progress.done + '/' + progress.total
    : enabled ? count + ' indexed' : 'How it works'), icon(ChevronRight));
  $('#index-progress').hidden = !progress;
  if (progress) {
    $('#index-progress').max = progress.total;
    $('#index-progress').value = progress.done;
  }
  if (view !== 'index' || !page) return;
  $('#clear-index').hidden = !enabled && !library?.error;
  $('#index-help').textContent = enabled
    ? 'Tiny keeps up to 160 pages until Chrome restarts. Prefetch checks direct links for actions and skips risky ones.'
    : 'Turn on Search by meaning to index this site as you browse. Titles, paths and embeddings stay on your device until Chrome restarts.';
  const scroll = list.scrollTop;
  list.replaceChildren();
  if (!enabled) return empty('Find pages by meaning', 'Search guides, news and other content even when the link uses different words.');
  const busy = progress || library.queue?.status.pending;
  if (!count) return empty(busy ? 'Building your index…' : 'No pages indexed yet',
    busy ? 'Results will appear as pages are ready.' : 'Visit a page with readable text or enable linked pages to search beyond this page.');
  const rows = library.stories.sort((a,b) => Number(!!a.item.savedPath) - Number(!!b.item.savedPath));
  for (const { item, body, linked, kind } of rows) {
    const here = !item.savedPath;
    const type = linked ? 'Linked page' : body ? (kind === 'page' ? 'Page text' : 'Article text') : 'Headline & preview';
    row(kind === 'page' ? 'page' : 'article', item.name, type + (here ? ' · On this page' : ' · Saved'),
      () => run(item.name, null, item), item.id);
  }
  list.scrollTop = scroll;
}

async function setIndex(enabled, linksOnly = false) {
  if (!page || !library || toggling || mode !== 'idle') return;
  const current = library;
  toggling = true;
  state('idle');
  try {
    if (linksOnly) {
      if (!enabled) send(page, 'pauseIndex').catch(() => {});
      await current.setLinked(enabled);
      if (current === library && current.enabled && !current.error) {
        results = null;
        response('');
        current.capture(page);
      }
    } else if (enabled) {
      await current.enable();
      if (current === library && current.enabled) current.capture(page);
    } else {
      send(page, 'pauseIndex').catch(() => {});
      await current.clear();
      if (current === library) {
        results = null;
        response('');
        send(page, 'clear').catch(() => {});
        selected = '';
      }
    }
  } finally {
    toggling = false;
    state(mode);
    render();
  }
}

function render() {
  for (const tab of ['now', 'map', 'index']) $('#' + tab).setAttribute('aria-pressed', String(view === tab));
  $('#now span').textContent = page?.items.length ?? 0;
  $('#map span').textContent = map?.pages.length ?? 0;
  $('.memory').hidden = view !== 'map' || !page;
  $('.site').classList.toggle('connected', !!page);
  $('.site strong').textContent = page?.host || 'No site connected';
  list.replaceChildren();
  renderIndex();
  if (!page) return empty('Connect a site', 'Open a regular website and click Tiny Guide in Chrome’s toolbar. Chrome blocks access to internal pages and the Web Store.');
  if (view === 'index') return;
  if (view === 'map') {
    $('#remember').checked = map.enabled;
    $('#remember').disabled = map.unavailable;
    $('#forget').disabled = !map.pages.length;
    if (map.unavailable) return empty('Site map unavailable', 'Session storage is unavailable. You can still search this page.');
    if (!map.pages.length) return empty('No saved pages', map.enabled
      ? 'Visit a page on this site to add it. Sensitive or complex addresses are skipped.' : 'Turn on Remember controls to build a site map.');
    for (const entry of map.pages) {
      const current = entry.path === map.path;
      row('page', entry.title, (current ? 'Here · ' : '') + entry.path + ' · ' + entry.labels.length + ' labels',
        current ? null : () => visit(entry));
      if (!entry.labels.length) continue;
      const details = document.createElement('details');
      details.className = 'saved';
      details.innerHTML = '<summary>Saved controls and headings</summary>';
      for (const target of entry.labels) {
        const chip = document.createElement('button');
        chip.textContent = target.name;
        chip.title = current ? 'Highlight here' : 'Open ' + entry.title + ' and highlight';
        chip.onclick = () => {
          if (!current) return visit(entry, target);
          const matches = page.items.filter(it => it.name === target.name && it.kind === target.kind);
          if (matches.length === 1) run(target.name, null, matches[0]);
          else response('No unique match here. Rescan this page to look again.');
        };
        details.append(chip);
      }
      list.append(details);
    }
    return;
  }
  if (!page.items.length) return empty('Nothing found yet', 'Rescan after the page loads. Tiny checks headlines, headings, links, buttons and labeled fields.');
  for (const item of page.items) {
    row(item.kind, item.name, kinds[item.kind][1] + (item.current ? ' · Here' : ''),
      () => run(item.name, null, item), item.id);
  }
}
function select(item) {
  selected = item.id;
  for (const button of list.children) button.classList.toggle('active', button.dataset.id === selected);
  if (item.kind === 'article' || item.indexed) list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}
async function remember(operation) {
  const current = page;
  if (!current) return;
  const next = await updateMap(current, operation);
  if (page !== current) return;
  map = next;
  render();
}
async function visit(entry, target) {
  if (!page || !entry || mode !== 'idle' || !map.pages.includes(entry) ||
      safeRoute(entry.path, page.origin) !== entry.path) return;
  const current = page;
  landing = target ? {
    path: entry.path, target, origin: page.origin, tabId: page.tabId, until: Date.now() + 12000,
  } : null;
  response('Opening ' + entry.title + '…');
  try {
    if (!await send(current, 'visit', { path: entry.path })) throw new Error();
  } catch {
    // A native navigation may discard the old script before it returns.
    if ((await activeSite())?.href === current.href) {
      landing = null;
      response('Page changed. Rescan and try again.');
    }
  }
}

// A cached match has no live element. Only an explicit press can revisit
// its path. Never accept addresses from a model.
async function openSaved(current, item) {
  const path = item.savedPath;
  const active = await activeSite().catch(() => null);
  const record = library?.records.get(path);
  if (page !== current || active?.tabId !== current.tabId || active.href !== current.href ||
      record?.title !== item.name || !eligiblePath(path, current.origin)) return response('Rescan this page and try again.');
  response('Opening “' + item.name + '”…');
  if (!await send(current, 'openIndexed', { path }).catch(() => false) && current === page) {
    response('Rescan this page and try again.');
  }
}

async function arrive(current) {
  if (!landing) return;
  const pending = landing;
  if (pending.until < Date.now() || pending.tabId !== current.tabId || pending.origin !== current.origin) {
    landing = null;
    return;
  }
  if (pending.path !== map.path) return;
  const matches = current.items.filter(it => it.name === pending.target.name && it.kind === pending.target.kind);
  if (!matches.length && Date.now() + 500 < pending.until) {
    // Frameworks often render the controls after Chrome's load event.
    response('Waiting for “' + pending.target.name + '”…');
    schedule(500);
    return;
  }
  landing = null;
  if (matches.length !== 1 || !await send(current, 'highlight', { id: matches[0].id })) {
    response('That control has changed. Rescan this page to look again.');
    return;
  }
  if (current === page) {
    view = 'now';
    render();
    select(matches[0]);
    response('Highlighted “' + matches[0].name + '”');
  }
}

async function sync() {
  const version = ++revision;
  const active = await activeSite().catch(() => null);
  if (version !== revision) return;
  const previous = page;
  const switched = !active || !previous || active.tabId !== previous.tabId || active.origin !== previous.origin;
  const changed = switched || active.href !== previous.href;
  if (switched) forgetTab();
  else if (changed) {
    library?.stopQueue();
    cancel();
    selected = input.value = '';
  }
  if (changed && previous) send(previous, 'release').catch(() => {});
  if (!active) return render();
  if (mode !== 'idle') return;
  try {
    const current = await inspect(active);
    if (version !== revision || mode !== 'idle') return;
    const nextMap = await updateMap(current);
    if (version !== revision || mode !== 'idle') return;
    if (!library) {
      const local = new SiteIndex(current.origin, renderIndex);
      await local.load();
      if (version !== revision || mode !== 'idle') return;
      library = local;
    }
    if (changed || current.documentId !== previous?.documentId) {
      results = null;
      response('');
    }
    page = current;
    map = nextMap;
    library.capture(current);
    state('idle');
    render();
    await arrive(current);
  } catch {
    if (version !== revision) return;
    forgetTab();
    render();
  }
}

async function run(value, timing, shortcut) {
  const submittedAt = performance.now();
  const text = value.trim().slice(0, 500);
  if (!text || mode !== 'idle' || !page || !library) return;
  input.value = '';
  if (/sk-or-|\bbearer\s/i.test(text)) return response('Use the settings button to enter a key.');
  if (/\b(?:do not|don['’]?t|never|cancel)\b/i.test(text)) return response('Cancelled.');
  const current = page;
  const turn = results && !shortcut &&
    text.match(/^(?:show me (?:the )?)?(next|previous|another)(?: (?:one|article|story|result|match))?[.!?]*$/i);
  const previous = turn && results;
  results = null;
  if (previous) {
    const step = /^previous$/i.test(turn[1]) ? -1 : 1;
    const { matches, index } = previous;
    shortcut = matches[(index + step + matches.length) % matches.length];
  }
  ++revision;
  landing = null;
  const command = inspector.ledger.beginCommand({
    text, timing, submittedAt, source: timing ? 'voice' : shortcut ? 'shortcut' : 'typed',
  });
  const control = operation = new AbortController();
  const { signal } = control;
  signal.addEventListener('abort', () => command.end('Cancelled', 'cancelled'), { once: true });
  const finish = (message, type = 'result', action, callback) => {
    if (operation !== control) return;
    command.end(message, type);
    operation = null;
    state('idle');
    response(message, action, callback);
  };
  state('looking');
  response(text);
  try {
    const active = await activeSite();
    signal.throwIfAborted();
    if (active?.tabId !== current.tabId || active.href !== current.href) throw new Error();
    // Refresh on every spoken/typed command. For row clicks retain the old
    // snapshot so stale controls fail revalidation instead of being retargeted.
    const live = shortcut ? current : await inspect(active);
    signal.throwIfAborted();
    if (live.documentId !== current.documentId) throw new Error();
    if (!shortcut) {
      page = live;
      library.capture(live);
      await remember('scan');
      signal.throwIfAborted();
    }
    const explicit = !shortcut && requestedLink(text, live.items);
    const ranked = !shortcut && !explicit && rank(text, live.items);
    const topic = ranked && library.enabled && contentQuery(text, ranked, view === 'index');
    const found = ranked && !topic && !ranked.matches && findPage(map.pages, text, map.path);
    if (found) {
      return finish('“' + found.target.name + '” was on ' + found.page.title + '.', 'result',
        'Open and highlight', () => visit(map.pages.find(p => p.path === found.page.path), found.target));
    }
    let item = shortcut || explicit, matches = previous?.matches, failed;
    if (topic) {
      $('.call').textContent = 'Searching…';
      matches = await library.search(topic, ranked.matches || [], command, signal);
      item = matches[0];
    } else if (!item) {
      ({ item, failed, matches } = await pickTarget(text, live.items, { resolve: resolver, signal, command, ranked,
        onModel: name => {
          $('.call').textContent = name + '…';
          if (name === 'Loading Kev') response('Starting Kev on this device. The first command can take several seconds.');
          if (name === 'Kev') response(text);
        },
      }));
    }
    signal.throwIfAborted();
    if (!item || item.savedPath) {
      await send(live, 'clear').catch(() => {});
      signal.throwIfAborted();
      selected = '';
      list.querySelector('.active')?.classList.remove('active');
    }
    if (!item && topic) return finish(library.error || (library.queue?.status.pending && !library.queue.status.message
      ? 'No close match yet. More linked pages are being indexed.'
      : 'No close match on this site yet. Try another topic or visit more pages.'));
    if (!item && ranked.matches) return finish('No matching headline on this page. Try another topic or load more stories.');
    if (!item) return finish(failed ? 'AI unavailable. Try a label on this page.' : 'No clear match. Try a label on this page.');
    if (explicit) {
      if (!await send(live, 'follow', { id: item.id })) throw new Error();
      return finish('Opening ' + item.name + '…', 'action');
    }
    if (item.savedPath) {
      finish((item.possible ? 'Possible match' : 'From this site') + ' · “' + item.name + '”', 'result',
        item.kind === 'article' ? 'Open article' : 'Open page', () => openSaved(live, item));
    } else {
      if (!await send(live, 'highlight', { id: item.id })) throw new Error();
      signal.throwIfAborted();
      select(item);
      const follow = item.canOpen ? async () => {
        if (!await send(live, 'follow', { id: item.id }).catch(() => false)) response('Rescan the page and try again.');
      } : null;
      finish((item.possible ? 'Possible match · ' : 'Highlighted ') + '“' + item.name + '”', 'action',
        item.kind === 'article' ? 'Open article' : item.indexed ? 'Open page' : 'Open link', follow);
    }
    if (matches?.length > 1) {
      const index = matches.indexOf(item);
      results = { matches, index };
      $('.pager span').textContent = (index + 1) + ' of ' + matches.length;
      $('.pager').hidden = false;
    }
  } catch {
    if (signal.aborted) return;
    finish('The page changed. Try again after rescanning.');
    schedule();
  }
}

function schedule(delay = 180) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, delay);
}
$('.talk').onclick = listen;
$('.cancel').onclick = cancel;
$('.settings').onclick = () => settings();
input.oninput = () => { $('.submit').disabled = !input.value.trim(); };
$('.type').onsubmit = event => { event.preventDefault(); run(input.value); };
$('.previous').onclick = () => run('Previous result');
$('.next').onclick = () => run('Next result');
$('.dismiss').onclick = () => {
  results = null;
  landing = null;
  response('');
  if (page) send(page, 'clear').catch(() => {});
  selected = '';
  render();
};
$('#refresh').onclick = sync;
for (const tab of ['now', 'map', 'index']) $('#' + tab).onclick = () => { view = tab; render(); };
$('#index-state').onclick = $('#linked-state').onclick = () => {
  if (root.host.hasAttribute('data-debug-open')) $('.debug-close').click();
  view = 'index';
  render();
};
$('#semantic').onchange = e => setIndex(e.target.checked);
$('#linked').onchange = e => setIndex(e.target.checked, true);
$('#next-links').onclick = () => library?.queue?.more();
$('#clear-index').onclick = () => setIndex(false);
chrome.storage.onChanged?.addListener((changes, area) => {
  // Another panel may have cleared or evicted this site's index.
  if (area !== 'session' || !library?.enabled) return;
  const change = changes[library.key];
  if (change?.oldValue?.epoch !== library.epoch) return;
  if (change.newValue?.epoch === library.epoch && (change.newValue.linkId === change.oldValue.linkId ||
      (change.newValue.linkId || null) === library.linkId)) return;
  library.reset();
  library = null;
  send(page, 'pauseIndex').catch(() => {});
  cancel();
  selected = '';
  send(page, 'clear').catch(() => {});
  render();
  schedule();
});
$('#remember').onchange = e => remember(e.target.checked ? 'resume' : 'pause');
$('#forget').onclick = () => { response(''); remember('forget'); };
chrome.tabs.onActivated.addListener(({ windowId }) => {
  if (page && windowId !== page.windowId) return;
  ++revision;
  if (page) send(page, 'release').catch(() => {});
  forgetTab();
  render();
  schedule();
});
chrome.tabs.onUpdated.addListener((id, change) => {
  if ((page ? id === page.tabId : true) && (change.status || change.url)) schedule();
});
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.type === 'tiny-activated' && (!page || message.windowId === page.windowId)) schedule();
  if (message.type === 'tiny-stories-changed' && library?.enabled &&
      sender.tab?.id === page?.tabId && sender.documentId === page.documentId) schedule(900);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    library?.stopQueue();
    cancel();
  } else schedule();
});
window.addEventListener('pagehide', () => {
  if (page) send(page, 'release').catch(() => {});
  forgetTab();
  lifetime.abort();
});
state('idle');
sync();
