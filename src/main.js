import {
  createElement, Captions, ChevronDown, CircleAlert, Copy, Download,
  FileText, Globe, History, Mic, Moon, Pause, Play, ShieldCheck,
  Sparkles, Square, Sun, Timer, Trash2, Wrench, X,
} from 'lucide';
import { asset, Capture, microphone } from './audio';
import { applyEvents, clock, exportText, wordsToText } from './transcript';
import { mountTiming, TranscriptTiming } from './timing';
import { createWave } from './wave';
import { beginAssistant, setupAssistant, showReplies } from './assistant';
import './style.css';
import './timing.css';

const icons = { Captions, ChevronDown, CircleAlert, Copy, Download, FileText, Globe,
  History, Mic, Moon, Pause, Play, ShieldCheck, Sparkles, Square, Trash2, Wrench, X };
const icon = value => createElement(value, { 'aria-hidden': 'true', 'stroke-width': 1.85 });
const el = id => document.getElementById(id);
for (const node of document.querySelectorAll('[data-icon]')) node.replaceWith(icon(icons[node.dataset.icon]));
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  };
}

const device = el('device');
const language = el('language');
const wave = createWave(el('wave'));
const renderTiming = mountTiming(document.querySelector('.transcript'), icon(Timer));
const sessions = [];
let worker, capture, assistant, current, toastTimer;
let mode = 'loading';
const messages = {
  loading: 'Loading model', failed: 'Model unavailable', ready: 'Ready',
  starting: 'Preparing', permission: 'Allow microphone', recording: 'Recording',
  sample: 'Playing sample', paused: 'Paused', stopping: 'Finalizing', complete: 'Complete',
};
const active = () => ['recording', 'sample', 'paused'].includes(mode);
const available = () => ['ready', 'complete'].includes(mode);

function setMode(next) {
  mode = next;
  const starting = ['starting', 'permission'].includes(mode);
  const idle = ['ready', 'complete', 'loading', 'failed'].includes(mode);
  el('status').dataset.mode = mode;
  el('status-text').textContent = messages[mode];
  el('record').disabled = el('sample').disabled = !available();
  el('record').hidden = el('sample').hidden = !idle;
  el('cancel').hidden = !starting;
  el('stop').hidden = !active() && mode !== 'stopping';
  el('stop').disabled = mode === 'stopping';
  el('stop').replaceChildren(icon(Square), mode === 'stopping' ? 'Finalizing…' : 'Stop');
  el('pause').hidden = !active();
  el('pause').replaceChildren(icon(mode === 'paused' ? Play : Pause), mode === 'paused' ? 'Resume' : 'Pause');
  device.disabled = language.disabled = !idle;
  el('history').disabled = el('assistant').disabled = !idle;
  el('clear').disabled = !idle || !current;
  el('language-label').textContent = !idle && current?.sample && !starting ? 'English' : language.selectedOptions[0].text;
  el('device-label').textContent = !idle && current?.sample && !starting ? 'Sample audio' : device.selectedOptions[0].text;
  el('empty-text').textContent = active() ? (mode === 'paused' ? 'Recording paused' : 'Listening for speech…')
    : mode === 'stopping' ? 'Finishing transcript…'
    : current ? 'No speech detected' : 'Your transcript will appear here';
}

function render() {
  renderTiming(current?.timing);
  const words = current?.words ?? [];
  const draft = current?.draft ?? [];
  const count = words.length + draft.length;
  el('timer').textContent = clock((current?.samples ?? 0) / 16000);
  el('count').textContent = count + (count === 1 ? ' word' : ' words');
  el('copy').disabled = el('export').disabled = !count;
  el('empty').hidden = count > 0;
  const result = el('result');
  const atBottom = result.scrollHeight - result.scrollTop - result.clientHeight < 40;
  result.hidden = !count;
  const committed = wordsToText(words);
  if (el('committed').textContent !== committed) el('committed').textContent = committed;
  el('draft').textContent = wordsToText(draft, words.length > 0);
  if (atBottom) result.scrollTop = result.scrollHeight;
  if (!count) formats(false);
}

function showError(message, retry = false) {
  el('notice-text').textContent = message;
  el('notice').hidden = false;
  el('retry').hidden = !retry;
  el('dismiss').hidden = retry;
}
function toast(text) {
  clearTimeout(toastTimer);
  el('toast').textContent = text;
  el('toast').hidden = false;
  toastTimer = setTimeout(() => { el('toast').hidden = true; }, 2500);
}
function fail(message) {
  capture?.close();
  capture = undefined;
  assistant?.close();
  worker?.terminate();
  wave.reset(false);
  setMode('failed');
  showError(message, true);
}

function init() {
  el('notice').hidden = true;
  setMode('loading');
  try {
    worker = new Worker(asset('recognizer.js'));
    worker.onmessage = ({ data }) => {
      switch (data.type) {
        case 'ready':
          setMode(current ? 'complete' : 'ready');
          break;
        case 'progress':
          el('status-text').textContent = data.value >= 0.9 ? 'Preparing model' : 'Loading ' + Math.round(100 * data.value) + '%';
          break;
        case 'started':
          try { capture.start(); } catch { stop('Could not start the audio source.'); }
          break;
        case 'events':
          applyEvents(current, data.events, assistant?.commit);
          current.timing.draft(current.draft);
          render();
          break;
        case 'stopped':
          current.timing.finish();
          assistant?.finish();
          if (current.words.length) sessions.unshift(current);
          wave.reset(false);
          setMode('complete');
          render();
          break;
        case 'error':
          fail('TinyASR could not process audio. ' + data.message);
          break;
      }
    };
    worker.onerror = () => fail('Could not start TinyASR. Check that the app files loaded and try again.');
    worker.postMessage({ type: 'init' });
  } catch {
    fail('This browser could not start the speech engine. Try a current version of Chrome or Firefox.');
  }
}

function microphoneError(error) {
  switch (error.name) {
    case 'NotAllowedError': return 'Microphone access was denied. Allow it in your browser’s site settings, or try the sample.';
    case 'NotFoundError': return 'No microphone found. Connect a microphone or try the sample.';
    case 'NotReadableError': return 'Could not open your microphone. Check whether another app is using it.';
    case 'OverconstrainedError': return 'That microphone is unavailable. Choose a different input.';
    default: return error.message || 'Could not start audio capture.';
  }
}

async function listDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const previous = device.value;
  device.replaceChildren(new Option('Default microphone', ''));
  for (const input of devices) {
    if (input.kind !== 'audioinput' || !input.deviceId || ['default', 'communications'].includes(input.deviceId)) continue;
    device.add(new Option(input.label || 'Microphone ' + device.length, input.deviceId));
  }
  if (device.length === 1) device.add(new Option('Allow access to list inputs…', 'allow'));
  if (previous && [...device.options].some(o => o.value === previous)) device.value = previous;
  if (available()) el('device-label').textContent = device.selectedOptions[0].text;
}

async function start(sample) {
  if (!available()) return;
  if (!sample && !navigator.mediaDevices?.getUserMedia) {
    showError('Microphone access requires HTTPS or localhost in a supported browser. You can still try the sample.');
    return;
  }
  el('notice').hidden = true;
  formats(false);
  setMode(sample ? 'starting' : 'permission');
  let session;
  try {
    session = new Capture({
      onEnd: () => stop(),
      onError: message => stop(message),
      onAudio: samples => {
        if (session !== capture) return;
        if (!current.samples) current.timing.audio(samples.length);
        current.samples += samples.length;
        const time = clock(current.samples / 16000);
        if (el('timer').textContent !== time) el('timer').textContent = time;
        wave.push(samples);
        worker.postMessage({ type: 'audio', samples }, [samples.buffer]);
      },
    });
    capture = session;
    await session.prepare(sample, device.value);
    if (session !== capture) return;
  } catch (error) {
    session?.close();
    if (session !== capture) return;
    capture = undefined;
    setMode(current ? 'complete' : 'ready');
    showError(sample ? 'Could not play the sample. Check your audio output and try again.' : microphoneError(error));
    return;
  }
  assistant?.close();
  current = {
    sample, lang: sample ? 'en' : language.value, date: new Date(),
    words: [], draft: [], samples: 0, timing: new TranscriptTiming(),
  };
  assistant = beginAssistant(current);
  showReplies(current);
  setMode(sample ? 'sample' : 'recording');
  render();
  wave.reset(true);
  worker.postMessage({ type: 'start', lang: current.lang });
  if (!sample) listDevices();
}

async function stop(error) {
  if (!active()) return;
  current.timing.stop();
  renderTiming(current.timing);
  if (error) showError(error);
  setMode('stopping');
  const session = capture;
  await session.finish();
  if (capture !== session) return;
  capture = undefined;
  worker.postMessage({ type: 'stop' });
}

el('record').onclick = () => start(false);
el('sample').onclick = () => start(true);
el('stop').onclick = () => stop();
el('cancel').onclick = () => {
  capture?.close();
  capture = undefined;
  setMode(current ? 'complete' : 'ready');
};
el('pause').onclick = async () => {
  const pause = mode !== 'paused';
  const session = capture;
  el('pause').disabled = true;
  try {
    await session.pause(pause);
    if (capture === session && active()) {
      current.timing.pause(pause);
      setMode(pause ? 'paused' : current.sample ? 'sample' : 'recording');
    }
  } catch { stop('Audio was interrupted. Start a new recording.'); }
  finally { el('pause').disabled = false; }
};
el('dismiss').onclick = () => { el('notice').hidden = true; };
el('retry').onclick = init;
device.onchange = async () => {
  if (device.value !== 'allow') {
    el('device-label').textContent = device.selectedOptions[0].text;
    return;
  }
  device.value = '';
  try {
    const stream = await microphone();
    try { await listDevices(); } finally { stream.getTracks().forEach(track => track.stop()); }
  } catch (error) { showError(microphoneError(error)); }
};
language.onchange = () => { el('language-label').textContent = language.selectedOptions[0].text; };
navigator.mediaDevices?.addEventListener('devicechange', listDevices);

function view(entry) {
  assistant?.close();
  assistant = undefined;
  current = entry;
  setMode(available() ? (entry ? 'complete' : 'ready') : mode);
  showReplies(entry);
  render();
}
el('history').onclick = () => {
  const list = el('session-list');
  list.replaceChildren();
  if (!sessions.length) {
    const empty = document.createElement('p');
    empty.textContent = 'No completed transcripts yet.';
    list.append(empty);
  }
  for (const entry of sessions) {
    const item = document.createElement('button');
    const info = document.createElement('small');
    const summary = document.createElement('span');
    const time = entry.date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    info.textContent = [entry.sample ? 'Sample' : 'Microphone', time, clock(entry.samples / 16000), entry.lang.toUpperCase()].join('  ·  ');
    summary.textContent = wordsToText(entry.words);
    item.append(info, summary);
    item.onclick = () => { el('sessions').close(); view(entry); };
    list.append(item);
  }
  el('sessions').showModal();
};
el('clear').onclick = () => el('confirmation').showModal();
el('confirm').onclick = () => {
  const index = sessions.indexOf(current);
  if (index >= 0) sessions.splice(index, 1);
  view(undefined);
  el('confirmation').close();
  toast('Transcript cleared');
};
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(wordsToText([...current.words, ...current.draft]));
    toast('Transcript copied');
  } catch {
    const range = document.createRange();
    range.selectNodeContents(el('result'));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    toast('Transcript selected. Use your device’s Copy command.');
  }
};
function formats(open) {
  el('formats').hidden = !open;
  el('export').setAttribute('aria-expanded', String(open));
}
el('export').onclick = () => formats(el('formats').hidden);
document.addEventListener('click', event => {
  if (!event.target.closest('.export-anchor')) formats(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !el('formats').hidden) {
    formats(false);
    el('export').focus();
  }
});
for (const button of document.querySelectorAll('[data-format]')) {
  button.onclick = () => {
    const format = button.dataset.format;
    const value = exportText([...current.words, ...current.draft], format);
    const link = document.createElement('a');
    link.download = 'transcript-' + current.date.toISOString().slice(0, 19).replaceAll(':', '-') + '.' + format;
    link.href = URL.createObjectURL(new Blob([value], { type: 'text/plain;charset=utf-8' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    formats(false);
  };
}
el('theme').onclick = () => {
  const dark = document.documentElement.classList.toggle('dark');
  el('theme').replaceChildren(icon(dark ? Sun : Moon));
  el('theme').title = 'Switch to ' + (dark ? 'light' : 'dark') + ' mode';
  el('theme').setAttribute('aria-label', el('theme').title);
};
window.addEventListener('pagehide', () => {
  capture?.close();
  assistant?.close();
});
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
setupAssistant(() => {
  assistant?.close();
  assistant = undefined;
});
listDevices();
init();
