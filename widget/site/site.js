const root = document.querySelector('#workspace');
const paths = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  usage: '<path d="M4 20v-6m8 6V4m8 16V9" stroke-width="2.5"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1m0-16a4 4 0 0 1 0 8m2 2c3 .5 4 3 4 6"/>',
  billing: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  runs: '<path d="M14 2 4 14h7l-1 8 10-12h-7z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  right: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 1 0 14 0m-7 7v4"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8m-8 4h6"/>',
  trend: '<path d="M3 17 10 10l4 4 7-8m-6 0h6v6"/>',
};
const icon = name => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const tabs = [...document.querySelectorAll('.dashboard nav a')];
for (const tab of tabs) tab.insertAdjacentHTML('afterbegin', icon(tab.dataset.page));

const team = [
  ['Alex Morgan', 'Owner'], ['Maya Chen', 'Admin'], ['Sam Rivera', 'Member'],
  ['Jamie Park', 'Member'], ['Noah Williams', 'Member'], ['Leah Patel', 'Member'],
  ['Owen Kim', 'Member'], ['Ella Rossi', 'Member'],
];
const avatar = name => `<span aria-hidden="true" class="avatar">${name.split(' ').map(s => s[0]).join('')}</span>`;
const number = n => n.toLocaleString('en-US');
const date = (d, year = false) => d.toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: year ? 'numeric' : undefined,
});
const today = new Date();
const activity = [
  204, 123, 242, 325, 280, 339, 304, 255, 310, 187, 225, 287, 155, 282, 377,
  252, 389, 407, 362, 268, 305, 241, 252, 291, 356, 313, 245, 318, 360, 324,
  164, 232, 214, 287, 342, 299, 248, 264, 217, 285, 365, 388, 332, 356, 279,
  304, 381, 404, 465, 396, 375, 287, 321, 374, 342, 388, 457, 425, 463, 488,
].map((runs, i) => {
  const day = new Date(today);
  day.setDate(day.getDate() - 59 + i);
  return { day, runs, minutes: Math.round(runs * (1.3 + .24 * Math.sin(i * 1.4))) };
});
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const daysMenu = `<label class="period">${icon('calendar')}
  <select aria-label="Reporting period"><option value="30">Last 30 days</option>
  <option value="14">Last 14 days</option><option value="7">Last 7 days</option></select>${icon('down')}</label>`;

// Cubic segments meet horizontally to keep peaks inside the plotted data range.
function plot(values, id, max = 500) {
  const large = id === 'activity';
  const width = large ? 660 : 108, height = large ? 195 : 45;
  const step = width / (values.length - 1);
  const y = n => +(height - height * n / max).toFixed(1);
  let line = 'M0 ' + y(values[0]);
  for (let i = 1; i < values.length; i++) {
    const mid = ((i - .5) * step).toFixed(1);
    line += ` C${mid} ${y(values[i - 1])} ${mid} ${y(values[i])} ${(i * step).toFixed(1)} ${y(values[i])}`;
  }
  return `<svg class="plot" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1">
      <stop stop-color="currentColor" stop-opacity=".25"/><stop offset="1" stop-color="currentColor" stop-opacity=".015"/>
    </linearGradient></defs>
    <path d="${line} V${height} H0Z" fill="url(#${id})"/>
    <path d="${line}" stroke="currentColor" fill="none" stroke-width="${large ? 3 : 2}" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
    ${large ? `<circle cx="${width}" cy="${y(values.at(-1))}" r="5" fill="currentColor" stroke="white" stroke-width="2"/>` : ''}
  </svg>`;
}

function metric(rows, prior, key, title, symbol) {
  const total = sum(rows, key);
  const change = Math.round(100 * (total / sum(prior, key) - 1));
  const values = rows.map(row => row[key]).slice(-12);
  return `<article class="card stat ${key}">
    <h2><i>${icon(symbol)}</i>${title}</h2>
    <strong>${key === 'runs' ? number(total) : number(Math.round(total / 60)) + ' h'}</strong>
    <p><b>${icon('trend')}${change}%</b> vs prior ${rows.length} days</p>
    ${plot(values, key, Math.max(...values) * 1.1)}
  </article>`;
}

function renderOverview() {
  root.innerHTML = `<div class="heading"><h1>Workspace overview</h1>${daysMenu}</div>
    <section class="stats" aria-label="Key metrics"></section>
    <div class="split">
      <section class="card chart">
        <div class="row"><h2>Workflow activity</h2><a href="?page=usage">View usage ${icon('right')}</a></div>
        <p>Workflow runs per day</p>
        <div id="graph"></div>
      </section>
      <aside class="guide">
        <svg class="waves" viewBox="0 0 340 110" preserveAspectRatio="none" aria-hidden="true">
          ${Array.from({ length: 19 }, (_, i) =>
            `<path d="M-10 ${32 + i * 4} C85 ${-44 + i * 3} 135 ${167 - i * 5} 222 ${56 + i * 2} S317 ${2 + i * 4} 360 ${19 + i * 4}" fill="none" stroke="white" stroke-opacity="${.12 + i * .013}"/>`
          ).join('')}
        </svg>
        <h2>Try a voice command</h2>
        <p>“Show the last 7 days of workflow activity”</p>
        <button id="open-guide" type="button">${icon('mic')} Start listening</button>
      </aside>
    </div>`;
  function update() {
    const days = Number(root.querySelector('select').value);
    const rows = activity.slice(-days), prior = activity.slice(-2 * days, -days);
    root.querySelector('.stats').innerHTML = metric(rows, prior, 'runs', 'Workflow runs', 'runs')
      + metric(rows, prior, 'minutes', 'Time saved', 'clock')
      + `<article class="card stat members">
           <h2><i>${icon('team')}</i>Team members</h2>
           <strong>${team.length}</strong><div class="stack">${team.slice(0, 4).map(([name]) => avatar(name)).join('')}<span class="avatar">+4</span></div>
           <a href="?page=team">Manage team ${icon('right')}</a>
         </article>`;
    root.querySelector('#graph').innerHTML = `
      ${[500, 400, 300, 200, 100, 0].map(value => `<div class="gridline"><span>${value}</span></div>`).join('')}
      ${plot(rows.map(row => row.runs), 'activity')}
      <div class="dates">${Array.from({ length: 7 }, (_, i) =>
        `<span>${date(rows[Math.round((days - 1) * i / 6)].day)}</span>`).join('')}</div>`;
  }
  root.querySelector('select').onchange = update;
  update();
}

function save(filename, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function renderUsage() {
  root.innerHTML = `<h1>Usage</h1>
    <div class="actions"><button>${icon('download')} Export CSV</button>${daysMenu}</div>
    <section class="card">
      <h2>Daily usage</h2>
      <table><thead><tr><th>Date</th><th>Workflow runs</th><th>Time saved</th></tr></thead><tbody></tbody></table>
    </section>`;
  const period = root.querySelector('select');
  const rows = () => activity.slice(-Number(period.value)).reverse();
  function update() {
    root.querySelector('tbody').innerHTML = rows().map(({ day, runs, minutes }) =>
      `<tr><td>${date(day, true)}</td><td>${runs}</td><td>${minutes} min</td></tr>`).join('');
  }
  period.onchange = update;
  root.querySelector('button').onclick = () => {
    const lines = rows().map(({ day, runs, minutes }) => [day.toLocaleDateString('en-CA'), runs, minutes].join(','));
    save('usage.csv', ['Date,Workflow runs,Time saved (minutes)', ...lines].join('\r\n'), 'text/csv');
  };
  update();
}

function renderBilling() {
  root.innerHTML = `<h1>Billing</h1>
    <p>Team plan · $96 per month for 8 seats</p>
    <section class="card">
      <h2>Invoice history</h2>
      <table><thead><tr><th>Invoice date</th><th>Invoice</th><th>Status</th><th>Amount</th></tr></thead><tbody></tbody></table>
    </section>`;
  for (let i = 0; i < 6; i++) {
    const when = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const label = date(when, true);
    const ref = `INV-${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}`;
    const row = root.querySelector('tbody').insertRow();
    row.innerHTML = `<td>${icon('file')}${label}</td>
      <td><button class="download" aria-label="Download ${i ? '' : 'latest '}invoice for ${label}">${icon('download')} Download</button></td>
      <td><span class="badge">Paid</span></td><td>$96.00</td>`;
    row.querySelector('button').onclick = () => save(ref + '.html', `<!doctype html>
      <html lang="en"><meta charset="utf-8"><title>Sample invoice ${ref} · Atlas Studio</title>
      <style>body{max-width:660px;margin:10vh auto;padding:24px;color:#192342;font:16px/1.6 system-ui}
      h1{color:#5643ce}p{border-top:1px solid #ccc;padding-top:1em}strong{float:right}</style>
      <h1>Sample invoice ${ref}</h1>Atlas Studio · ${label}
      <p>Team plan · 8 seats × $12.00 <strong>$96.00</strong></p><p>Paid · Balance due <strong>$0.00</strong></p>
      <small>This demo invoice has no monetary value.</small></html>`, 'text/html');
  }
}

function renderTeam() {
  root.innerHTML = `<h1>Team</h1>
    <div class="actions"><button>${icon('plus')} Invite member</button></div>
    <section class="card">
      <h2>Workspace members</h2>
      <p role="status" hidden></p>
      <table><thead><tr><th>Name</th><th>Role</th><th>Status</th></tr></thead>
      <tbody>${team.map(([name, role]) =>
        `<tr><td>${avatar(name)}${name}</td><td>${role}</td><td><span class="badge">Active</span></td></tr>`).join('')}</tbody></table>
    </section>
    <dialog aria-labelledby="invite-title">
      <form method="dialog">
        <h2 id="invite-title">Invite a team member</h2>
        <p>This demo only adds a pending invite to this page. No email will be sent.</p>
        <label>Email address<input type="email" placeholder="name@example.com" required maxlength="120"></label>
        <div class="actions"><button type="submit">Add demo invite</button>
        <button type="button" class="secondary">Cancel</button></div>
      </form>
    </dialog>`;
  const dialog = root.querySelector('dialog'), form = dialog.querySelector('form');
  root.querySelector('button').onclick = () => { form.reset(); dialog.showModal(); };
  form.querySelector('.secondary').onclick = () => dialog.close();
  form.onsubmit = () => {
    const row = root.querySelector('tbody').insertRow(0);
    row.insertCell().textContent = form.querySelector('input').value;
    row.insertCell().textContent = 'Member';
    row.insertCell().textContent = 'Pending';
    const feedback = root.querySelector('[role=status]');
    feedback.hidden = false;
    feedback.textContent = 'Demo invite added. No email was sent.';
  };
}

function renderPage() {
  const selected = new URLSearchParams(location.search).get('page');
  const active = tabs.find(a => a.dataset.page === selected) || tabs[0];
  for (const tab of tabs) tab.removeAttribute('aria-current');
  active.setAttribute('aria-current', 'page');
  document.title = active.textContent + ' · Atlas Studio';
  ({ overview: renderOverview, usage: renderUsage, team: renderTeam, billing: renderBilling })[active.dataset.page]();

  const period = root.querySelector('.period select');
  if (!period) return;
  if (['7', '14', '30'].includes(history.state?.days)) {
    period.value = history.state.days;
    period.dispatchEvent(new Event('change'));
  }
  period.addEventListener('change', () => {
    history.replaceState({ ...history.state, days: period.value }, '');
  });
}

renderPage();
window.addEventListener('popstate', renderPage);

// Keep normal link behavior for new tabs, downloads and other sites.
document.querySelector('.dashboard').addEventListener('click', event => {
  if (event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const link = event.target.closest('a[href]');
  if (!link || link.target || link.hasAttribute('download') || link.origin !== location.origin ||
      link.pathname !== location.pathname || !tabs.some(tab => tab.href === link.href)) return;
  event.preventDefault();
  if (location.href !== link.href) {
    history.pushState(null, '', link.href);
    renderPage();
  }
  window.scrollTo(0, 0);
});
