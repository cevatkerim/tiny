// One extension-owned engine for the active tab. The on-page bar gets only
// display state. Logs, provider settings and the index stay in the extension.
import { createVoice } from '../engine/voice.js';
import { normalizeSilenceMs } from '../engine/endpoint.js';
import { createLedger } from '../engine/ledger.js';
import { browsingAction, incompleteSpeech } from '../engine/browsing.js';
import { spokenAction, spokenTarget } from '../engine/browsing-languages.js';
import { continuesSpeaking, mayBeForm } from '../engine/form-fill.js';
import { matchWithAI } from '../engine/match.js';
import { controlNames, destinationRequest, matchControls, nearControl, pickTarget, requestedLink, uniqueLink } from '../engine/selection.js';
import { rank } from '../engine/ranking.js';
import { megabytes, speechLanguages } from '../engine/languages.js';
import { searchRequest } from '../engine/phrases.js';
import { contentQuery } from '../engine/semantic.js';
import { eligiblePath } from '../engine/page-links.js';
import { findPage, safeRoute } from '../engine/site-map.js';
import { inspect, activeSite, send, session, broker, overlayKey } from './bridge.js';
import { updateMap } from './memory.js';
import { SiteIndex } from './search.js';
import { planForm, runForm } from './form-control.js';
import { interpretTools, matchLocally, unload } from './local.js';
import { loadPack, missingPack } from './speech-pack.js';
import { defaults, preferences } from './preferences.js';
import { displayKey } from './site-access.js';

let page, map, voice, operation, landing, syncTimer, results, library, onFollow, outlineKey, toolReply;
let mode = 'idle', revision = 0, selected = '', toggling = false;
let message = '', follow = '', call = '', progress = 0, level = 0, spoken, downloading = '';
let prefs = defaults, silenceMs = normalizeSilenceMs(), kev = !!import.meta.env.KEV;
let provider, frame, lastDraw, syncing;
let drawSequence = 0;
const ports = new Map();
const ledger = createLedger(publish);
const resolver = import.meta.env.FIREFOX ? null : (query, { signal, choices, onModel, command }) => matchWithAI({
  ...provider.connection, query, signal, choices, onModel, ledger: command,
});

function suggestions() {
  if (!prefs.suggestions || !page) return [];
  const result = [];
  const queue = library?.queue;
  const blocked = new Set(queue?.links.filter(link => queue.decisions.get(link.path)?.action).map(link => link.id));
  for (const kind of ['article', 'link', 'nav', 'heading', 'button']) {
    for (const { id, name, kind: type, current, canOpen, caption } of page.items) {
      if (caption || type !== kind || current || id === selected || !name || name.length < 3 ||
          (['article','link','nav'].includes(kind) && !canOpen) ||
          blocked.has(id) || /\b(?:me|my|now|delete|remove|buy|order|pay|subscribe|sign in|logout|add to|submit|cancel|checkout)\b/i.test(name) ||
          result.some(r => r.title === name)) continue;
      result.push({ id, title: name, kind });
      if (result.length === 3) return result;
    }
  }
  return result;
}

function overlayState() {
  const pager = results?.matches.length > 1 ? (results.index + 1) + ' of ' + results.matches.length : '';
  return { mode, progress, call: mode === 'listening' && spoken ? 'Finish · ' + spoken.split('-')[0].toUpperCase() : call,
    level, ready: !!page, host: page?.host, toolReply: toolReply?.id || null,
    message, follow, pager, suggestions: suggestions() };
}
function draw(reveal = false, retry = true) {
  if (!page) return;
  const { tabId, documentId, token } = page;
  // An SPA can keep its document and identical suggestions across routes.
  // A draw ignored during navigation must not suppress the next snapshot.
  const update = { state: overlayState(), prefs, token };
  const stamp = JSON.stringify([documentId, update]);
  if (stamp === lastDraw && !reveal) return;
  lastDraw = stamp;
  const sequence = ++drawSequence;
  broker('draw', { tabId, documentId, update: { ...update, reveal, sequence } }).catch(() => false).then(shown => {
    if (shown || lastDraw !== stamp || sequence !== drawSequence) return;
    lastDraw = '';
    // A missed completion would otherwise leave the bar on “Finding…”.
    // Retry just the presentation, never the command itself.
    if (retry) setTimeout(() => {
      if (!lastDraw && page?.token === token) draw(reveal, false);
    }, 150);
  });
}

function notify(port) {
  const client = ports.get(port);
  if (!client) return;
  if (!page || page.windowId !== client.windowId) return port.postMessage({ active: false });
  const state = {
    active: true, host: page.host, origin: page.origin, tabId: page.tabId, token: page.token,
    mode, prefs, toggling, enabled: !!library?.enabled, linked: !!library?.linkId,
    count: library?.records.size || 0, progress: library?.progress, error: library?.error || library?.cacheError,
    cache: !!library?.cached, persistent: library?.persistent,
    status: library?.queue?.status, model: provider?.label || (kev ? 'Kev 0.6B' : 'Local mode'),
  };
  if (client.debug) Object.assign(state, {
    online: !!provider, kev, silenceMs, map, selected, items: page.items, controls: page.controls, audit: library?.audit || [],
    stories: library?.stories.map(({ item, body, linked, kind }) => ({ item, body, linked, kind })) || [],
    commands: ledger.snapshot(),
  });
  port.postMessage(state);
}

function publish() {
  if (frame) return;
  frame = setTimeout(() => {
    frame = null;
    draw();
    for (const port of ports.keys()) notify(port);
  }, 0);
}
function response(text, action, callback) {
  message = text || '';
  follow = callback ? action : '';
  onFollow = callback;
  if (!text) results = null;
  publish();
}
function state(next) {
  mode = next;
  call = '';
  if (next === 'idle') progress = level = 0;
  publish();
}
function cancel() {
  outlineKey = null;
  if (toolReply) endToolReply();
  operation?.abort();
  operation = null;
  if (mode !== 'idle' && mode !== 'looking') {
    voice?.destroy();
    voice = null;
  }
  response('');
  state('idle');
}
function forgetTab() {
  if (page) send(page, 'release').catch(() => {});
  cancel();
  voice?.destroy();
  voice = landing = page = map = provider = null;
  lastDraw = selected = '';
  unload();
  ledger.clear();
  library?.reset();
  library = null;
  publish();
}

// Only Tiny's built-in question phrases reach speech synthesis. If no English
// voice is installed locally, leave a moment to read the visible question.
async function speakQuestion(question, signal) {
  const synth = globalThis.speechSynthesis;
  const english = () => synth?.getVoices().find(v => v.localService && /^en\b/i.test(v.lang));
  // Chrome can populate the list asynchronously on first use.
  if (!english()) await new Promise(resolve => {
    const timer = setTimeout(done, 750);
    function done() {
      clearTimeout(timer);
      synth?.removeEventListener('voiceschanged', changed);
      signal.removeEventListener('abort', done);
      resolve();
    }
    function changed() { if (english()) done(); }
    synth?.addEventListener('voiceschanged', changed);
    signal.addEventListener('abort', done, { once: true });
  });
  const local = english();
  if (!local || signal.aborted) return;
  await new Promise(resolve => {
    const utterance = new SpeechSynthesisUtterance(question);
    utterance.voice = local;
    utterance.lang = local.lang;
    const timer = setTimeout(stop, 4500);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      resolve();
    }
    function stop() {
      synth.cancel();
      done();
    }
    signal.addEventListener('abort', stop, { once: true });
    utterance.onend = utterance.onerror = done;
    try { synth.speak(utterance); } catch { done(); }
  });
}

async function endToolReply(text = '') {
  const turn = toolReply;
  const { current, id, controller, confirm } = turn;
  controller.abort();
  const result = send(current, 'toolReply', { id, text }).catch(() => null);
  // Only a detail reply can lead to one more prompt. Its new ID belongs
  // exclusively to the confirmation, never to the original utterance.
  if (text && !confirm && prefs.handsFreeTools) {
    state('looking');
    const next = await result;
    if (turn !== toolReply) return;
    if (next?.confirm === true && next.id && next.id !== id && next.question &&
        current === page && prefs.voiceFollowUp && prefs.handsFreeTools) return askTool(current, next);
    state('idle');
  }
  toolReply = null;
  publish();
}

async function askTool(current, { id, question, confirm = false }) {
  const controller = new AbortController();
  const turn = toolReply = { current, id, controller, confirm };
  state('looking');
  call = confirm ? 'Confirm action…' : 'One question…';
  try {
    await speakQuestion(question, controller.signal);
    // The original, visible review must still be waiting for this answer.
    // Never open a permission prompt or download another speech pack here.
    if (turn !== toolReply) return;
    const mic = await navigator.permissions.query({ name: 'microphone' });
    const ready = mic.state === 'granted' && await send(current, 'toolReply', { id });
    if (turn !== toolReply) return;
    if (!ready || page !== current || !voice) return cancel();
    await voice.start(silenceMs, { language: 'en', autoDetect: false }, { reply: true });
  } catch {
    if (turn === toolReply) cancel();
  }
}

async function listen(download) {
  if (!page) return;
  if (mode === 'listening') return voice.stop();
  if (mode !== 'idle') return;
  const turn = ++revision;
  landing = null;
  response('');
  // Chrome cannot show a first-use permission prompt inside an offscreen
  // document. Ask in a visible extension tab before loading the voice model.
  const mic = await navigator.permissions.query({ name: 'microphone' }).catch(() => null);
  if (turn !== revision || !page || mode !== 'idle') return;
  if (mic && mic.state !== 'granted') return broker('microphone');
  // Ask before using the network, and only for the language just shown.
  const { language } = prefs;
  const pack = await missingPack(language);
  if (turn !== revision || !page || mode !== 'idle' || language !== prefs.language) return;
  if (pack && download !== language) {
    return response(speechLanguages[language] + ' needs a ' + megabytes(pack.size) +
      ' download from Hugging Face. It’s saved on your device for next time.', 'Download', () => listen(language));
  }
  // A deleted language can still be loaded here. Start over so that the
  // download the visitor just accepted is fetched and saved.
  if (pack) {
    voice?.destroy();
    voice = null;
  }
  downloading = pack ? speechLanguages[language] : '';
  voice ??= createVoice({
    isLong: text => !toolReply && spokenTarget(text, spoken || prefs.language)?.verb !== 'click' && continuesSpeaking(text, spoken || prefs.language),
    onState(next) {
      if (next === 'loading' && downloading) response('Downloading ' + downloading + '…');
      if (next === 'permission' && downloading) response('');
      state(next);
    },
    onLanguage: code => { spoken = code; publish(); },
    onLevel: n => { level = n; draw(); },
    onProgress: n => { progress = n; draw(); },
    onDraft: draft => { if (!toolReply && mode === 'listening') response(draft); },
    onError(text, name) {
      if (toolReply) return endToolReply();
      if (name === 'NotAllowedError') {
        response('Allow Tiny Assistant to use your microphone.', 'Set up mic', () => broker('microphone'));
      } else response(text);
    },
    // A reply belongs only to its open review. Never run it as a new
    // command, include it in the ledger or pass it to a model for matching.
    onText: (text, timing) => toolReply ? endToolReply(timing.stopReason === 'timeout' ? '' : text) : run(text, timing),
  }, { workerUrl: chrome.runtime.getURL('recognizer.js'), workletUrl: chrome.runtime.getURL('capture.js'), loadPack });
  voice.start(silenceMs, prefs, { download: !!pack });
}

async function setIndex(enabled, linksOnly = false) {
  if (!page || !library || toggling || mode !== 'idle') return;
  const current = library;
  toggling = true;
  publish();
  try {
    if (!enabled) send(page, 'pauseIndex').catch(() => {});
    if (linksOnly) await current.setLinked(enabled);
    else if (enabled) await current.enable();
    else await current.clear();
    if (current !== library) return;
    response('');
    selected = '';
    send(page, 'clear').catch(() => {});
    if (current.enabled && !current.error) current.capture(page);
  } finally {
    toggling = false;
    publish();
  }
}

function sync(reveal = false) {
  const task = syncing = syncActive(reveal);
  return task.finally(() => { if (syncing === task) syncing = null; });
}

async function syncActive(reveal) {
  const version = ++revision;
  const active = await activeSite().catch(() => null);
  if (version !== revision) return;
  // After suspension the isolated script may still be mounted. Keep only
  // opaque document identifiers so a revocation can remove that exact bar.
  if (import.meta.env.EVENT_PAGE && !page) {
    const last = (await session().get(overlayKey))[overlayKey];
    if (version !== revision) return;
    if (last && last.tabId !== active?.tabId) {
      send(last, 'release').catch(() => {});
      session().remove(overlayKey).catch(() => {});
    }
  }
  const previous = page;
  const switched = !active || !previous || active.tabId !== previous.tabId || active.origin !== previous.origin;
  const changed = switched || active.href !== previous.href;
  if (switched) forgetTab();
  else if (changed) {
    library?.stopQueue();
    cancel();
    selected = '';
  }
  if (!active || mode !== 'idle') return;
  try {
    const current = await inspect(active);
    if (version !== revision || mode !== 'idle') return;
    const nextMap = await updateMap(current);
    if (version !== revision || mode !== 'idle') return;
    if (!library) {
      const local = new SiteIndex(current.origin, publish, current.incognito);
      const key = displayKey(current.origin);
      const [saved] = await Promise.all([session().get([key, 'tiny:delay', 'tiny:kev']), local.load()]);
      if (version !== revision || mode !== 'idle') return;
      prefs = preferences(saved[key] ?? active.savedPrefs);
      silenceMs = normalizeSilenceMs(saved['tiny:delay']);
      // Safari can discard an idle event page. Keep the user's choice for
      // this browser session so a restart can't silently reload the model.
      if (import.meta.env.KEV && import.meta.env.EVENT_PAGE) kev = saved['tiny:kev'] !== false;
      library = local;
    }
    if (changed || current.documentId !== previous?.documentId) response('');
    page = current;
    map = nextMap;
    library.capture(current);
    state('idle');
    draw(reveal);
    await arrive(current);
  } catch {
    if (version === revision) forgetTab();
  }
}

async function remember(operation) {
  const current = page;
  if (!current) return;
  const next = await updateMap(current, operation);
  if (page !== current) return;
  map = next;
  publish();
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
  const key = crypto.randomUUID();
  if (matches.length !== 1 || !await send(current, 'highlight', { id: matches[0].id, key })) {
    response('That control has changed. Rescan this page to look again.');
    return;
  }
  if (current === page) {
    outlineKey = key;
    publish();
    selected = matches[0].id;
    response('Highlighted “' + matches[0].name + '”');
  }
}

async function browse(current, action, key, signal, finish) {
  if (['back', 'forward', 'reload'].includes(action) || action.startsWith('zoom ')) {
    const { tabId, windowId, documentId, href, token } = current;
    const result = await broker('tabAction', { tabId, windowId, documentId, href, token, action });
    if (!result) throw new Error();
    return finish(result.message, result.acted ? 'action' : 'result');
  }
  if (action === 'click' || action === 'context') {
    if (!key) return finish('Highlight a link or button first.');
    const outcome = await send(current, 'interact', { action, key });
    switch (outcome) {
      case 'clicked': return finish('Clicked the highlighted control.', 'action');
      case 'opened': return finish('Opening the highlighted link…', 'action');
      case 'context': return finish('Sent a right-click to the site.', 'action');
      case 'unhandled': return finish('Right-click sent. For the browser menu, right-click manually.', 'action');
      case 'field': return finish('Select this field manually.');
      case 'heading': return finish('That’s a heading. Highlight a link or button instead.');
      case 'labels': return finish('The control has different labels. Click it manually.');
      case 'filter': return finish('Select this filter or toggle manually.');
      case 'caption': return finish('Tiny found the text but couldn’t verify a clickable control.');
      case 'link': return finish('Tiny couldn’t verify this link. Open it manually.');
      case 'form': return finish('This form control needs a manual click.');
      case 'action': return finish('This control could change data. Click it manually.');
      default: return finish('The highlight expired or changed. Highlight the target again.');
    }
  }
  if (action === 'screenshot') {
    const key = crypto.randomUUID();
    const restore = () => send(current, 'unmask', { key }).catch(() => {});
    signal.addEventListener('abort', restore, { once: true });
    let outcome;
    try {
      if (!await send(current, 'mask', { key })) throw new Error();
      signal.throwIfAborted();
      const { tabId, windowId, documentId, href, token } = current;
      outcome = await broker('capture', { tabId, windowId, documentId, href, token, key });
    } finally {
      signal.removeEventListener('abort', restore);
      await restore();
    }
    if (outcome === 'preview') return finish('Screenshot opened in a private preview.', 'action');
    if (outcome === 'unavailable') return finish('Screenshots are unavailable in this browser.');
    if (outcome === 'denied') return finish('Click Tiny in the toolbar on this tab, then try the screenshot again.');
    return finish('The page changed. Screenshot discarded.');
  }
  const result = await send(current, 'scroll', { direction: action });
  if (!result) throw new Error();
  if (result === 'edge') return finish('No further to scroll in that direction.');
  return finish('Scrolled ' + (['top', 'bottom'].includes(action) ? 'to the ' : '') + action + '.', 'action');
}

async function run(value, timing, shortcut) {
  const submittedAt = performance.now();
  const text = value.trim().slice(0, 500);
  if (!text || mode !== 'idle' || !page || !library) return;
  const key = outlineKey;
  outlineKey = null;
  if (/sk-or-|\bbearer\s/i.test(text)) return response('Use the settings button to enter a key.');
  const current = page;
  // Commands with side effects read only the visitor's own words. Everything
  // that merely finds a target can use the English form of the request.
  const language = timing?.language || prefs.language;
  let query = shortcut ? text : searchRequest(text, language);
  const action = !shortcut && value.trim().length <= 500 && (browsingAction(text) || spokenAction(text, language));
  const target = !shortcut && !action && spokenTarget(text, language);
  const named = target ? target.names.map(name => 'highlight ' + name + (['button', 'link', 'tab'].includes(target.kind) ? ' ' + target.kind : '')) : [];
  // “Messaging e tıkla” means the control on the page, not a similar field.
  const pressable = target ? current.items.filter(i => i.kind !== 'field') : [];
  const pressed = named.some(name => matchControls(name, pressable).matches.length) ||
    target?.verb === 'click' && nearControl(target.names, pressable);
  // A message someone dictates may contain “don't”. Check for a form first.
  const maybeForm = !shortcut && !action && !pressed && mayBeForm(text, language);
  const declined = /\b(?:do not|don['’]?t|never|cancel)\b/i.test(text);
  if (declined && !maybeForm) return response('Cancelled.');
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
  const control = operation = new AbortController();
  const { signal } = control;
  let form, unclear = false;
  if (maybeForm) {
    state('looking');
    response(text);
    try {
      const active = await activeSite();
      if (active?.tabId === current.tabId && active.href === current.href) {
        form = await planForm(value.trim().slice(0, 4000), current, texts => library.meanings(texts), !!timing, language);
        if (form?.unclear !== undefined) ({ unclear } = form), form = null;
      }
    } catch { /* The page changed. The steps below report it. */ }
    if (signal.aborted) return;
    if (!form && declined) {
      operation = null;
      state('idle');
      return response('Cancelled.');
    }
  }
  // Only a fresh spoken command can opt in to a hands-free offer. Keep
  // typing, suggestions, truncated utterances and model predictions manual.
  if (!shortcut && !action && !form && !declined && value.trim().length <= 500) {
    const list = /^(?:(?:list|show) )?(?:site tools|webmcp tools|webmcp)[.!?]*$/i.test(text);
    if (current.webmcp || list) {
      state('looking');
      response('');
      const spoken = !!timing && timing.stopReason !== 'timeout' && language === 'en' && !import.meta.env.EVENT_PAGE;
      const ask = spoken && prefs.voiceFollowUp;
      const handsFree = spoken && prefs.handsFreeTools;
      // An unmatched form-like phrase can still name a tool. As with page
      // labels, it can go to the local worker only. Keep the provider veto.
      const interpret = kev && current.webmcp && language === 'en' && !pressed &&
        timing?.stopReason !== 'timeout' && !requestedLink(text, current.items) &&
        !matchControls(query, current.items).matches.length;
      let offered = current.webmcp && await send(current, 'offerTool', {
        text, voice: ask, handsFree, interpret,
      }).catch(() => null);
      if (signal.aborted) return;
      if (offered?.proposalId) {
        const { tools, proposalId } = offered;
        const answer = await interpretTools(text, tools, {
          signal, onModel(name) { call = name === 'Kev' ? 'Matching site tools…' : 'Loading Kev…'; publish(); },
        }).catch(() => null);
        if (signal.aborted || current !== page) return;
        // Only the original document may render the suggestion. No voice
        // execution flag crosses this boundary, even for read-only tools.
        offered = await send(current, 'toolDecision', { text, proposalId, answer, voice: ask }).catch(() => null);
      }
      if (signal.aborted) return;
      if (offered || list || offered == null) {
        operation = null;
        selected = '';
        state('idle');
        if (offered) {
          send(current, 'clear').catch(() => {});
          if (ask && offered.id && offered.question) return askTool(current, offered);
          return;
        }
        return response(current.webmcp ? 'Refresh this page and try again.' : 'WebMCP is unavailable in this browser or on this page.');
      }
    }
  }
  const command = ledger.beginCommand({
    // Names, numbers and messages for a form don't belong in the Debug log.
    text: form ? form.log : text, timing, submittedAt, source: timing ? 'voice' : shortcut ? 'shortcut' : 'typed',
  });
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
    if (form) {
      selected = '';
      const { message, acted } = await runForm(form, current, { signal, voice: !!timing });
      return finish(message, acted ? 'action' : 'result');
    }
    if (action) {
      selected = '';
      return await browse(current, action, key, signal, finish);
    }
    // Refresh on every spoken/typed command. For row clicks retain the old
    // snapshot so stale controls fail revalidation instead of being retargeted.
    const live = shortcut ? current : await inspect(active, [...new Set([query, ...named].flatMap(controlNames))]);
    signal.throwIfAborted();
    if (live.documentId !== current.documentId) throw new Error();
    if (!shortcut) {
      page = live;
      library.capture(live);
      await remember('scan');
      signal.throwIfAborted();
    }
    // Resolve live control names before article ranking, saved pages or a
    // model. A spoken label alone highlights, even if a link is safe to open.
    const explicit = !shortcut && (requestedLink(text, live.items) ||
      target?.verb === 'open' && target.kind !== 'button' && uniqueLink(target.names, live.items));
    const label = named.find(name => matchControls(name, live.items).matches.length);
    const near = target && !label && !explicit && nearControl(target.names, live.items);
    if (label) query = label;
    else if (target?.verb === 'click') query = 'find ' + target.subject;
    const controls = shortcut ? null : matchControls(query, live.items);
    if (controls) command.recordControls({ count: controls.count, matches: controls.matches.length,
      caption: controls.matches[0]?.caption, toolbar: controls.matches[0]?.toolbar });
    let matches = previous?.matches ?? controls?.matches;
    let item = shortcut || explicit || matches?.[0] || near, failed;
    if (!item && timing && incompleteSpeech(text)) {
      selected = '';
      await send(live, 'clear').catch(() => {});
      return finish('I missed that. Please say the label again.');
    }
    if (!item && destinationRequest(query)) {
      selected = '';
      await send(live, 'clear').catch(() => {});
      return finish('No matching control on this page. Check Found and Skipped in Debug → Controls.');
    }
    const ranked = !item && rank(query, live.items.filter(i => !i.caption), language);
    // The bundled MiniLM is English-centric. Prefer the actual non-English
    // label on this page to a weak embedding match on a different page.
    const topic = ranked && library.enabled && !(ranked.local && (language !== 'en' || /\p{Script=Cyrillic}/u.test(text))) &&
      contentQuery(query, ranked, false);
    const found = ranked && !topic && !ranked.matches && findPage(map.pages, query, map.path);
    if (found) {
      return finish('“' + found.target.name + '” was on ' + found.page.title + '.', 'result',
        'Open and highlight', () => visit(map.pages.find(p => p.path === found.page.path), found.target));
    }
    if (topic) {
      call = 'Searching…'; publish();
      matches = await library.search(topic, ranked.matches || [], command, signal);
      item = matches[0];
    } else if (!item) {
      ({ item, failed, matches } = await pickTarget(query, live.items, { resolve: provider && !unclear ? resolver : kev ? matchLocally : null, signal, command, ranked,
        onModel: name => {
          call = name + '…'; publish();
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
      const key = crypto.randomUUID();
      if (!await send(live, 'highlight', { id: item.id, key })) throw new Error();
      signal.throwIfAborted();
      outlineKey = key;
      selected = item.id;
      const follow = item.canOpen ? async () => {
        // Use the current scan for authorization and the original highlight
        // for identity. Never reselect a link by its label after a refresh.
        if (!await send(page, 'follow', { id: item.id, highlightToken: live.token }).catch(() => false) &&
            onFollow === follow) response('Rescan the page and try again.');
      } : null;
      finish((item.possible ? 'Possible match · ' : 'Highlighted ') + '“' + item.name + '”', 'action',
        item.kind === 'article' ? 'Open article' : item.indexed ? 'Open page' : 'Open link', follow);
    }
    if (matches?.length > 1) {
      const index = matches.indexOf(item);
      results = { matches, index };
      publish();
    }
  } catch {
    if (signal.aborted) return;
    finish('The page changed. Try again after rescanning.');
    schedule();
  }
}

function command(action, value) {
  if (!page) return;
  if (action === 'cancel') return cancel();
  if (action === 'cancelReply' && toolReply && toolReply.id === value) return cancel();
  if (!import.meta.env.EVENT_PAGE && action === 'talk') return listen();
  if (action === 'rescan') return schedule(900);
  if (action === 'controlsChanged') {
    // Don't invalidate a highlight, previous/next pager or pending follow link.
    if (mode === 'idle' && !message && [...ports.values()].some(p => p.watchControls && p.windowId === page.windowId)) schedule();
    return;
  }
  if (mode !== 'idle') return;
  switch (action) {
    case 'dismiss':
      outlineKey = null;
      selected = '';
      landing = null;
      response('');
      return send(page, 'clear').catch(() => {});
    case 'type': if (typeof value === 'string') return run(value); break;
    case 'findOnPage': {
      // Resolve only against this document. The shortcut path revalidates
      // the target without replaying the request as a command or model input.
      if (typeof value !== 'string' || value.length > 500) return;
      const item = matchControls(value, page.items).matches[0] ||
        rank(value, page.items.filter(i => !i.caption), prefs.language).local;
      if (item) return run(item.name, null, item);
      return response('No clear match on this page. Try a label on the page.');
    }
    case 'previous': case 'next': if (results) return run(action + ' result'); break;
    case 'suggest': {
      if (!suggestions().some(row => row.id === value)) return;
      const item = page.items.find(row => row.id === value);
      if (item) return run(item.name, null, item);
      break;
    }
    case 'follow': return onFollow?.();
    case 'preferences':
      prefs = preferences({ ...prefs, ...value });
      publish();
      return broker('display', { tabId: page.tabId, origin: page.origin, prefs });
  }
}

function schedule(delay = 120) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync(), delay);
}
function receive(msg, reply) {
  if (msg.op === 'refresh') {
    sync(msg.reveal).then(() => reply(true), () => reply(false));
    return true;
  }
  if (msg.op === 'disable' && msg.origin === page?.origin) {
    const current = library;
    ++revision;
    const revoke = current?.linkId ? current.setLinked(false) : Promise.resolve();
    forgetTab();
    revoke.then(() => reply(true), () => reply(false));
    return true;
  }
  if (msg.op === 'overlay' && msg.tabId === page?.tabId && msg.documentId === page?.documentId) {
    if (import.meta.env.EVENT_PAGE && (msg.action === 'speech' || msg.action === 'type')) {
      // Keep the extension message pending during cold inference, even if
      // no Debug window is holding a connection to this event page.
      const task = msg.action === 'speech' ? run(msg.value.text, msg.value.timing) : command('type', msg.value);
      Promise.resolve(task).then(() => reply(true), () => reply(false));
      return true;
    }
    Promise.resolve(command(msg.action, msg.value)).catch(() => response('Try refreshing the page.'));
  }
  reply(true);
}

if (!import.meta.env.EVENT_PAGE) chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab || msg?.to !== 'controller') return;
  dispatch(msg).then(reply, () => reply(false));
  return true;
});

// The bar can outlive an offscreen controller or event page. A site may
// also change routes before the browser delivers its tab update. Use the
// broker's authorized URL and document, never a URL supplied by the site.
export async function dispatch(msg) {
  if (msg.op === 'overlay') {
    const samePage = () => page && page.tabId === msg.tabId && page.documentId === msg.documentId &&
      (!msg.href || page.href === msg.href);
    // Voice draws use the current scan token until transcription finishes.
    // Let an already running refresh install that token before starting.
    if (msg.action === 'talk' && mode === 'idle' && syncing) await syncing;
    if (!samePage() || msg.action === 'route') {
      await sync();
      // Only a new command may cross a refresh. Never replay a follow,
      // suggestion, or result pager against a different set of targets.
      if (!['type', 'talk', 'speech', 'preferences'].includes(msg.action)) return false;
      // Another tab update may have superseded our scan while it ran.
      if (!samePage() && syncing) await syncing;
    }
    if (!samePage()) return false;
    if (msg.action === 'restore') {
      lastDraw = '';
      draw();
      return true;
    }
  }
  return new Promise(resolve => receive(msg, resolve));
}

function control(port, { action, value, tabId, origin, token }) {
  const client = ports.get(port);
  if (action === 'subscribe') {
    client.windowId = value;
    return notify(port);
  }
  if (!page || page.windowId !== client.windowId || page.tabId !== tabId || origin !== page.origin) return;
  if (action === 'preferences') return command(action, value);
  if (action === 'semantic' || action === 'linked') return setIndex(value === true, action === 'linked');
  if (action === 'cache' && mode === 'idle' && !toggling) return library?.keep(value === true);
  if (action === 'show') return draw(true);
  if (!client.debug) return;
  switch (action) {
    case 'watchControls':
      client.watchControls = value === true;
      if (client.watchControls && mode === 'idle' && !message) return sync();
      return;
    case 'silence':
      silenceMs = normalizeSilenceMs(value);
      return session().set({ 'tiny:delay': silenceMs });
    case 'clearLog': return ledger.clear();
    case 'provider':
      if (import.meta.env.FIREFOX) return;
      if (provider && !value) cancel();
      provider = value ? { ...value, port } : null;
      if (provider) unload();
      return publish();
    case 'kev':
      kev = !!import.meta.env.KEV && !!value;
      if (!kev) unload();
      publish();
      if (import.meta.env.KEV && import.meta.env.EVENT_PAGE) return session().set({ 'tiny:kev': kev });
      return;
    case 'refresh': return sync();
    case 'more': return library?.queue?.more();
    case 'remember': return remember(value ? 'resume' : 'pause');
    case 'forget': return remember('forget');
  }
  if (token !== page.token) return;
  if (action === 'inspect') {
    const row = value.indexed ? library?.stories[value.index]?.item : page.items[value.index];
    if (row && row.name === value.name) return run(row.name, null, row);
  }
  if (action === 'visit') {
    const entry = map.pages.find(row => row.path === value.path);
    if (!entry) return;
    if (!value.name) return visit(entry);
    const target = entry.labels.find(row => row.name === value.name && row.kind === value.kind);
    if (!target) return;
    if (map.path !== entry.path) return visit(entry, target);
    const matches = page.items.filter(row => row.name === target.name && row.kind === target.kind);
    if (matches.length === 1) return run(target.name, null, matches[0]);
    response('No unique match here. Rescan this page to look again.');
  }
}

// Only trusted extension views can configure prefetch, inspect requests
// or connect a provider. The key lives no longer than its owning port.
chrome.runtime.onConnect.addListener(port => {
  const sender = port.sender;
  const debug = sender?.url === chrome.runtime.getURL('panel.html');
  if (port.name !== 'tiny-view' || sender?.id !== chrome.runtime.id ||
      (!debug && sender?.url !== chrome.runtime.getURL('popup.html'))) return;
  ports.set(port, { debug });
  port.onMessage.addListener(msg => {
    Promise.resolve(control(port, msg)).catch(() => notify(port));
  });
  port.onDisconnect.addListener(() => {
    ports.delete(port);
    if (provider?.port === port) {
      provider = null;
      cancel();
    }
  });
});
