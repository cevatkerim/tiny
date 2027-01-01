// A visible extension page provides a real user gesture, microphone
// permission UI and a local audio context, even when the event page sleeps.
import { createVoice } from '../engine/voice.js';
import { continuesSpeaking } from '../engine/form-fill.js';
import { broker } from './bridge.js';
import { speechLanguages } from '../engine/languages.js';

const button = document.querySelector('#speak');
const status = document.querySelector('p');
let site, listening = false;
function showLanguage(code) {
  document.querySelector('#language').textContent =
    (site.autoDetect ? 'Auto-detect · ' : 'Spoken language · ') + speechLanguages[code];
}
function changed() {
  button.disabled = true;
  status.textContent = 'The original page is no longer available. Return to it and try again.';
}
const voice = createVoice({
  isLong: continuesSpeaking,
  onLanguage: showLanguage,
  onState(mode) {
    listening = mode === 'listening';
    button.disabled = !listening;
    button.textContent = listening ? 'Finish' : 'Start speaking';
    if (mode === 'loading') status.textContent = 'Starting local recognition…';
    if (mode === 'permission') status.textContent = 'Allow Tiny Assistant to use the microphone.';
    if (listening) status.textContent = 'Listening…';
    if (mode === 'finishing') status.textContent = 'Finishing…';
  },
  onDraft(text) { if (text) status.textContent = text; },
  onError(text) {
    button.disabled = false;
    status.textContent = text;
  },
  async onText(text, timing) {
    // This window sends one command. Free the recognizer before the event
    // page loads a potentially large model to interpret the transcript.
    voice.destroy();
    status.textContent = text;
    const sent = await broker('speech', { text, timing, timeOrigin: performance.timeOrigin }).catch(() => false);
    if (sent) window.close();
    else changed();
  },
}, { workerUrl: chrome.runtime.getURL('recognizer.js'), workletUrl: chrome.runtime.getURL('capture.js') });

broker('voice').then(result => {
  if (!result) return changed();
  site = result;
  showLanguage(site.language);
  document.querySelector('strong').textContent = site.host;
  status.textContent = 'Audio is processed on your device. Pause to send the command to the original page.';
  button.disabled = false;
  button.focus();
}).catch(changed);
button.onclick = () => listening ? voice.stop() : voice.start(site.silenceMs, site);
document.querySelector('#cancel').onclick = () => { voice.destroy(); window.close(); };
window.addEventListener('pagehide', () => voice.destroy());
