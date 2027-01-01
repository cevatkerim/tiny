import { mountGuide } from './tiny-guide.js';
import { matchWithAI } from './match.js';

// Site owners provide the destinations the current visitor is allowed to see.
// Each control has a matching data-guide attribute on the destination page.
const destinations = [
  {
    id: 'download-invoice', label: 'Download my latest invoice',
    page: 'Billing', href: '?page=billing',
    intro: 'Your latest invoice is at the top of your billing history. I can point out the download button.',
    terms: ['invoice', 'invoices', 'bill', 'bills', 'billing', 'receipt', 'receipts', 'payment', 'payments', 'how much did i pay'],
    hint: 'Use Download on the first invoice in your billing history.',
  },
  {
    id: 'invite-member', label: 'Invite a teammate',
    page: 'Team', href: '?page=team',
    intro: 'You can invite someone from the Team page. I can show you where to start.',
    terms: ['invite', 'invitation', 'teammate', 'teammates', 'member', 'members', 'team', 'colleague', 'add someone', 'coworker', 'add a user'],
    hint: 'Choose Invite member to open the invitation form. This demo never sends an email.',
  },
  {
    id: 'export-usage', label: 'Export a usage report',
    page: 'Usage', href: '?page=usage',
    intro: 'You can download a CSV from the Usage page. I can point out the export button.',
    terms: ['csv', 'spreadsheet', 'usage', 'report', 'reports', 'analytics', 'export', 'stats', 'statistics'],
    hint: 'Select Export CSV to download the sample usage data.',
  },
];

const guide = mountGuide({
  name: 'Orbit guide',
  scope: 'orbit-demo',
  destinations,
  onSettings: openSettings,
});
document.querySelector('#open-guide')?.addEventListener('click', () => guide.open());

// Demo-only BYOK. Site operators should supply an authenticated resolver on
// their own backend and never ship a shared provider credential in a script.
const dialog = document.querySelector('#matching');
const form = dialog.querySelector('form');
const model = form.querySelector('select');
const input = form.querySelector('input');
const submit = form.querySelector('[type=submit]');
const error = form.querySelector('[role=alert]');
const disable = form.querySelector('.disable');
let connection, checking;

function reset() {
  checking?.abort();
  checking = undefined;
  input.value = '';
  input.disabled = model.disabled = submit.disabled = false;
  error.hidden = true;
}

function openSettings() {
  reset();
  if (connection) model.value = connection.model;
  input.placeholder = connection ? 'Connected · enter a new key to replace' : 'sk-or-v1-…';
  disable.hidden = !connection;
  submit.textContent = connection ? 'Save changes' : 'Enable AI matching';
  dialog.showModal();
}

function disconnect() {
  connection = undefined;
  guide.setResolver(null);
  reset();
  dialog.close();
}
disable.onclick = disconnect;
form.querySelector('.cancel').onclick = () => dialog.close();
dialog.onclose = reset;
window.addEventListener('pagehide', disconnect);

form.onsubmit = async event => {
  event.preventDefault();
  if (checking) return;
  const key = input.value.trim() || connection?.key;
  function showError(text) {
    error.textContent = text;
    error.hidden = false;
    input.focus();
  }
  if (!key || !/^sk-or-[A-Za-z0-9_.-]{8,512}$/.test(key)) return showError('Enter your OpenRouter key beginning with sk-or-.');
  if (key !== connection?.key) {
    const controller = checking = new AbortController();
    input.disabled = model.disabled = submit.disabled = true;
    submit.textContent = 'Checking key…';
    error.hidden = true;
    let ok = false;
    try {
      const result = await fetch('https://openrouter.ai/api/v1/key', {
        headers: { Authorization: 'Bearer ' + key },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      });
      ok = result.ok;
    } catch { /* Do not display untrusted provider errors. */ }
    if (checking !== controller || !dialog.open) return;
    reset();
    submit.textContent = connection ? 'Save changes' : 'Enable AI matching';
    if (!ok) return showError('OpenRouter could not verify this key. Check your key and connection.');
  }
  connection = { key, model: model.value };
  guide.setResolver((query, { signal }) => matchWithAI({
    ...connection, query, signal, choices: destinations,
  }), model.selectedOptions[0].textContent);
  input.value = '';
  dialog.close();
};
