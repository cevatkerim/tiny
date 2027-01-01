// Only semantic names are candidates. Never collect surrounding prose, row
// contents, control values, selected options, placeholders or editable text.
const candidates = 'h1,h2,h3,h4,button,a[href],input,textarea,select,[role]';
const nav = 'nav,[role="navigation"]';
const excluded = [
  '[data-guide-ignore]', '[data-private]', '[hidden]', '[inert]', '[aria-hidden="true" i]',
  'dialog', '[role="dialog"]', '[role="alertdialog"]', '[aria-modal="true" i]',
  '[contenteditable]:not([contenteditable="false"])', '[aria-disabled="true" i]', ':disabled',
].join(',');
const privateRegion = /\b(?:private|account|avatar|profile|user ?(?:name|info|menu|details)|contact|personal)\b/i;
const sensitive = /\b(?:password|passcode|passwd|secret|token|(?:api ?)?key|auth|pin|otp|credentials?|contact|e ?mail|phone|mobile|telephone|address|ssn|card number|cvv|credit card|bank account|birth(?:day)?|(?:full|first|last|user) ?name)\b/i;
const opaque = /[@<>\x00-\x1f\u202a-\u202e\u2066-\u2069]|:\/\/|\bsk-[\w-]{8,}|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|\d(?:[ ().+-]*\d){6}|[\w-]{25,}/i;
const risky = /\b(?:log ?(?:out|off|in)|sign ?(?:out|off|in|up)|delete|remove|revoke|destroy|unsubscribe|reset|cancel|pay|purchase|checkout|transfer|send|submit|confirm|accept|authorize|oauth|download|export|upload|execute|approve|activate|action|redirect|next|return|url|nonce|session(?: ?id)?|signature|csrf|code)\b/i;

const words = text => text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_+]/g, ' ');
const privateNode = el => privateRegion.test(words(el.id + ' ' + el.getAttribute('class')));

function visible(el) {
  if (!el.isConnected || el.closest(excluded)) return false;
  for (let node = el; node; node = node.parentElement) {
    if (privateNode(node)) return false;
    const style = getComputedStyle(node);
    if (style.opacity === '0' || style.visibility !== 'visible' ||
        style.display === 'none' || style.contentVisibility === 'hidden') return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

// Walk only label text. For example, an implicit <label> can also contain
// the whole <select>, whose option text must never be included in the name.
function labelText(el) {
  const parts = [];
  function collect(node) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) parts.push(child.nodeValue);
      else if (child.nodeType === Node.ELEMENT_NODE &&
          !child.hasAttribute('role') && child.matches('span,b,strong,i,em,small,u,abbr,mark,sub,sup') &&
          visible(child)) collect(child);
    }
  }
  collect(el);
  return parts.join(' ');
}

function accessibleName(el, field) {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids) {
    const refs = ids.split(/\s+/).map(id => el.ownerDocument.getElementById(id));
    if (refs.some(ref => !ref || ref.matches('input,textarea,select,option,output,[role=textbox],[role=combobox]') ||
        ref.closest('table,[role="row"],[role="grid"]') || !visible(ref))) return '';
    return refs.map(labelText).join(' ');
  }
  if (el.hasAttribute('aria-label')) return el.getAttribute('aria-label');
  if (el.labels?.length) return [...el.labels].filter(visible).map(labelText).join(' ');
  if (field || el.matches('input,textarea,select')) return '';
  return labelText(el);
}

// A link may only navigate within the current site, and only through a
// navigation landmark. Everything else is at most a highlight target.
function safeHref(el, name) {
  const raw = el.getAttribute('href')?.trim();
  const target = el.getAttribute('target') ?? document.querySelector('base[target]')?.target;
  if (!raw || raw === '#' || el.onclick || target && target.toLowerCase() !== '_self' ||
      el.matches('[download],[ping],[rel~="external" i],[onclick],[data-method],[data-turbo-method],[hx-post],[hx-delete]')) return;
  try {
    const url = new URL(raw, el.baseURI);
    if (import.meta.env?.ORBIT_OFFLINE && location.protocol === 'file:' &&
        /^#page=[a-z-]+$/.test(raw) && url.href.split('#')[0] === location.href.split('#')[0]) return url.href;
    if (!/^https?:$/.test(url.protocol) || url.origin !== location.origin || url.username || url.password) return;
    const route = decodeURIComponent(url.pathname + url.search + url.hash);
    if (opaque.test(route) || /[%\\]|\.(?:pdf|zip|csv|exe|docx?|xlsx?|json)(?:$|[?#])/i.test(route) ||
        sensitive.test(words(route)) || risky.test(words(route + ' ' + name))) return;
    return url.href;
  } catch { return; }
}

function describe(el, includeLinks = false) {
  const role = el.getAttribute('role');
  // Only an explicitly named action may be shown in a table. Row and cell
  // text often identify customers or contain transaction data.
  if (el.closest('table,[role="row"],[role="grid"]') &&
      !el.matches(':is(button,[role=button])[aria-label]')) return;
  let kind, prefix;
  if (role === 'button' || el.matches('button,input:is([type=button],[type=submit],[type=reset])')) {
    kind = 'button';
    prefix = 'Button';
  } else if (role === 'link' || el.matches('a[href]')) {
    if (!includeLinks && !el.closest(nav + ',main,[role="main"]')) return;
    kind = 'link';
    prefix = 'Link';
  } else if (role === 'heading' || el.matches('h1,h2,h3,h4')) {
    if (Number(el.getAttribute('aria-level')) > 4) return;
    kind = 'heading';
    prefix = 'Heading';
  } else if (el.matches('select,input,textarea') ||
      ['combobox', 'listbox', 'textbox', 'searchbox', 'switch', 'checkbox', 'radio', 'spinbutton', 'slider'].includes(role)) {
    const meta = [el.id, el.getAttribute('name'), el.getAttribute('autocomplete')].join(' ');
    if (sensitive.test(words(meta)) || (el.autocomplete && !['on', 'off'].includes(el.autocomplete))) return;
    kind = 'field';
    prefix = el.matches('select,[role=combobox],[role=listbox]') ? 'Select' : 'Field';
  } else return;
  if (!visible(el) || el.matches('input:is([type=password],[type=hidden],[type=email],[type=tel],[type=url],[type=file])')) return;
  const name = accessibleName(el, kind === 'field').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 96 || opaque.test(name) || sensitive.test(words(name))) return;

  const item = { element: el, name, kind, label: prefix + ' · ' + name };
  if (el.matches('a[href]')) {
    const href = safeHref(el, name);
    if (!href) return;
    if (includeLinks && kind === 'link') item.href = href;
    if (kind === 'link' && el.closest(nav)) {
      item.kind = 'nav';
      item.label = 'Navigation · ' + name;
      item.href = href;
      const current = el.getAttribute('aria-current');
      item.current = href === location.href || !!current && current !== 'false';
    }
  }
  return item;
}

// Local, repeatable identity for restoring a highlight after a refresh.
function identity(key) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return 'e-' + (hash >>> 0).toString(36);
}

export function discover(root = document, { includeLinks = false } = {}) {
  const results = [];
  const counts = new Map();
  for (const el of root.querySelectorAll(candidates)) {
    const item = describe(el, includeLinks);
    if (!item) continue;
    const key = identity(location.href + '\n' + item.label + '\n' + (item.href || ''));
    const index = (counts.get(key) || 0) + 1;
    counts.set(key, index);
    results.push({ ...item, id: key + '-' + index });
    if (results.length === 200) break;
  }
  return results;
}

export function canFollow(item) {
  if (item?.kind !== 'nav' || !(item.element instanceof HTMLAnchorElement) || !document.contains(item.element)) return false;
  const current = describe(item.element);
  return current?.kind === 'nav' && current.href === item.href && current.name === item.name;
}
