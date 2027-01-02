import { registerTools } from './webmcp.js';
import { films, shows, timeLabel, cinemaTools } from './program.js';

const $ = selector => document.querySelector(selector);
const dialog = $('#dialog'), content = $('#content'), answer = $('#answer'), toggle = $('#enable');
const tools = cinemaTools(draft => {
  if (dialog.open) throw new Error('Finish the open dialog first.');
  review(draft);
});
const plan = new Map();
let lifetime, lastCall;

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function button(text, click, className) {
  const el = node('button', text, className);
  el.onclick = click;
  return el;
}
function modal(title, ...children) {
  $('#dialog-title').textContent = title;
  content.replaceChildren(...children);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  $('.modal-top button').focus();
}
$('.modal-top button').onclick = () => dialog.close();

const priceLine = show => timeLabel(show.time) + ' · $' + show.price + ' each · ' +
  (show.seats ? show.seats + (show.seats === 1 ? ' seat' : ' seats') + ' left' : 'Sold out') +
  (show.captions ? ' · Captions' : '');

function showButton(show, seats) {
  const hit = button('', () => review({ ...show, seats }), 'hit');
  hit.append(node('strong', show.film), node('span', priceLine(show)));
  hit.setAttribute('aria-haspopup', 'dialog');
  return hit;
}

function details(film) {
  const panel = node('div', '', 'tool-list');
  for (const show of shows.filter(s => s.film === film.title)) {
    const row = button(priceLine(show), () => review({ ...show, seats: 1 }), 'secondary');
    row.disabled = !show.seats;
    panel.append(row);
  }
  modal(film.title, node('strong', film.minutes + ' min · Directed by ' + film.director), node('p', film.story), panel);
}

// Saving is deliberately outside the tool surface. Both routes require the
// visitor to review a specific screening and press the button in the dialog.
function review({ film, time, seats }) {
  const show = shows.find(s => s.film === film && s.time === time);
  if (!show || !show.seats || seats > show.seats) return;
  const label = node('label', 'Seats');
  const select = node('select');
  for (let n = 1; n <= show.seats; n++) select.add(new Option(String(n), String(n)));
  select.value = String(seats);
  label.append(select);
  const total = node('strong');
  select.onchange = () => { total.textContent = '$' + show.price * Number(select.value) + ' total'; };
  select.onchange();
  const id = film + ' · ' + timeLabel(time);
  const save = button(plan.has(id) ? 'Update my plan' : 'Save to my plan', () => {
    const count = Number(select.value);
    if (!Number.isInteger(count) || count < 1 || count > show.seats) return;
    plan.set(id, { film, time, seats: count });
    showPlan();
  }, 'primary');
  const selection = node('div', '', 'selection');
  selection.append(label, total);
  modal('Review your visit', node('h3', film), node('p', 'Tonight · ' + priceLine(show)), selection,
    node('p', 'Your plan clears on reload. Saving won’t book seats or charge you.'),
    save, button('Cancel', () => dialog.close(), 'secondary'));
}

function showPlan() {
  $('#count').textContent = String(plan.size);
  $('#count').classList.toggle('saved', !!plan.size);
  modal('My plan', node('p', plan.size ? 'Saved on this page until you reload. No tickets booked.' :
    'Your plan is empty. Pick a showtime to plan a visit.'));
  for (const [id, visit] of plan) {
    content.append(node('strong', id + ' · ' + visit.seats + (visit.seats === 1 ? ' seat' : ' seats')),
      button('Edit ' + visit.film, () => review(visit), 'secondary'),
      button('Remove ' + visit.film, () => { plan.delete(id); showPlan(); }, 'secondary'));
  }
}
$('#plan').onclick = showPlan;
for (const film of films) {
  const card = $('#film').content.firstElementChild.cloneNode(true);
  const poster = card.querySelector('.poster');
  poster.setAttribute('aria-label', film.title);
  poster.onclick = () => details(film);
  poster.firstChild.src = './' + film.poster + '.svg';
  card.querySelector('h2').textContent = film.title;
  card.querySelector('p').textContent = film.genre + ' · ' + film.minutes + ' min';
  for (const show of shows.filter(s => s.film === film.title)) {
    const time = button(timeLabel(show.time), () => review({ ...show, seats: 1 }));
    time.setAttribute('aria-haspopup', 'dialog');
    time.dataset.time = show.time;
    time.dataset.film = show.film;
    time.disabled = !show.seats;
    time.setAttribute('aria-label', film.title + ' at ' + timeLabel(show.time) + (time.disabled ? ', sold out' : ''));
    card.querySelector('.times').append(time);
  }
  $('#films').append(card);
}

function inspect() {
  const json = data => node('pre', JSON.stringify(data, null, 2));
  modal('Site tools', node('p', $('.mode').textContent + '. Only you can save a plan.'));
  if (lastCall) {
    content.append(node('strong', 'Last call · ' + lastCall.name), json(lastCall.args),
      node('strong', 'Result'), json(lastCall.result));
  } else {
    content.append(node('p', 'Run a tool in Tiny to see its inputs and result here.'));
  }
  content.append(node('strong', 'Input schemas'));
  for (const { name, description, inputSchema } of tools) {
    const row = node('details');
    row.append(node('summary', name), node('p', description), json(inputSchema));
    content.append(row);
  }
  const link = node('a', 'Read the WebMCP documentation');
  link.href = 'https://developer.chrome.com/docs/ai/webmcp/imperative-api';
  content.append(link);
}
$('#inspect').onclick = inspect;

function resetResult() {
  lastCall = null;
  $('#copy-status').textContent = '';
  $('#examples .copied')?.classList.remove('copied');
  $('#inspect-label').textContent = 'Inspect tools';
  answer.hidden = true;
  answer.replaceChildren();
  for (const el of document.querySelectorAll('.times .match')) el.classList.remove('match');
}

function reportCall(name, args, result) {
  resetResult();
  $('#inspect-label').textContent = 'Inspect last call';
  if (name === 'prepare_visit' && result.available) {
    return 'Review ' + result.film + ' at ' + timeLabel(result.time) + ' for $' + result.total + '. No tickets booked.';
  }
  answer.hidden = false;
  if (name === 'prepare_visit') {
    answer.append(node('p', 'That showing is unavailable. Try another time or fewer seats.'));
  } else if (name === 'film_details') {
    answer.append(node('strong', result.film + ' · ' + result.minutes + ' min'),
      node('p', result.story + ' Directed by ' + result.director + '.'));
  } else {
    const count = result.screenings.length;
    const summary = count ? count + (count === 1 ? ' screening matches' : ' screenings match') : 'No screenings match';
    answer.append(node('strong', summary));
    if (!count && !result.limited.length) answer.append(node('p', 'Try an earlier time or fewer seats.'));
    for (const show of result.screenings) {
      const time = [...document.querySelectorAll('.times button')].find(el => el.dataset.time === show.time && el.dataset.film === show.film);
      time?.classList.add('match');
      answer.append(showButton(show, args.seats || 1));
    }
    for (const { film, time, seats } of result.limited) {
      answer.append(node('p', film + ' at ' + timeLabel(time) + ' has only ' + seats + (seats === 1 ? ' seat' : ' seats') + ' left.'));
    }
  }
  return [...answer.children].map(el => el.classList.contains('hit')
    ? [...el.children].map(part => part.textContent).join(' · ') : el.textContent).join('\n\n');
}

function promptButton(text) {
  const prompt = $('#prompt').content.firstElementChild.cloneNode(true);
  const label = prompt.querySelector('span');
  label.textContent = text;
  prompt.setAttribute('aria-label', 'Copy “' + text + '”');
  prompt.title = 'Copy command';
  prompt.onclick = async () => {
    $('#examples .copied')?.classList.remove('copied');
    const status = $('#copy-status');
    try {
      await navigator.clipboard.writeText(text);
      if (!prompt.isConnected) return;
      prompt.classList.add('copied');
      status.textContent = 'Copied. Paste into Tiny.';
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(label);
      status.textContent = 'Copy the selected text and paste it into Tiny.';
    }
  };
  return prompt;
}

function status(message, hint = '') {
  $('.mode').textContent = message;
  $('#protocol').hidden = message.startsWith('WebMCP');
  $('#hint').textContent = hint;
  $('#hint').hidden = !hint;
}

async function configure() {
  lifetime?.abort();
  resetResult();
  $('#run-hint').hidden = !toggle.checked;
  const prompts = toggle.checked
    ? ['Two seats after 8 PM', 'What is Afterglow about?', 'Plan Low Tide at 8:15 for two']
    : ['Two seats after 8 PM', 'Find Night Train at 9:30 PM', 'Where is my plan?'];
  $('#examples').replaceChildren(...prompts.map(promptButton));
  if (!toggle.checked) {
    status('Page only', 'Tiny can find visible buttons. Turn on site tools to check seat availability.');
    return;
  }
  status('Checking…');
  lifetime = new AbortController();
  const { signal } = lifetime;
  const handlers = tools.map(tool => ({
    ...tool,
    async execute(args, options) {
      signal.throwIfAborted();
      const result = await tool.execute(args, options);
      signal.throwIfAborted();
      const text = reportCall(tool.name, args, result);
      const response = { content: [{ type: 'text', text }], structuredContent: result };
      lastCall = { name: tool.name, args, result: response };
      return response;
    },
  }));
  try {
    const active = await registerTools(handlers, { signal });
    if (signal.aborted) return;
    if (active) status(tools.length + ' tools registered');
    else {
      $('#run-hint').hidden = true;
      status('WebMCP unavailable', 'In a compatible Chrome test profile, enable chrome://flags/#enable-webmcp-testing and relaunch.');
    }
  } catch {
    if (!signal.aborted) {
      lifetime.abort();
      $('#run-hint').hidden = true;
      status('Registration failed', 'Check WebMCP support and turn site tools off and on to retry.');
    }
  }
}
toggle.onchange = configure;
window.addEventListener('pagehide', () => lifetime?.abort());
window.addEventListener('pageshow', event => { if (event.persisted) configure(); });
configure();
