import { isArticleRoute } from './article-route.js';

// Only semantic names are candidates. Never collect surrounding prose, row
// contents, control values, selected options, placeholders or editable text.
const candidates = 'h1,h2,h3,h4,button,a[href],input,textarea,select,[role]';
const nav = 'nav,[role="navigation"]';
const menus = nav + ',[role="tablist"],[role="menubar"],[role="menu"],[role="toolbar"]';
const bars = menus + ',header,[role="banner"]';
const navControls = 'a[href],button,[role="button"],[role="link"],[role="tab"],[role="menuitem"]';
const controlLimit = 200;
// Card layouts often put the headline in a nested span next to a date
// and a separate image link. Only consider these markers inside links.
const linkedHeadline = 'a[href] :is([data-editable="headline" i],[data-testid="headline" i],[class$="__headline-text"])';
const headline = 'h1,h2,h3,h4,h5,h6,[role="heading"],[itemprop~="headline"],' + linkedHeadline;
export const headlineLimit = 320;
const card = 'article,[role="article"]';
const grid = 'table,[role="row"],[role="grid"]';
const excluded = [
  '[data-guide-ignore]', '[data-private]', '[data-sensitive]', '[data-user-id]', '[data-user-generated]',
  '[data-user-content]', '[data-comment]', '[data-nosnippet]', '[hidden]', '[inert]', '[aria-hidden="true" i]',
  'dialog', '[role="dialog"]', '[role="alertdialog"]', '[aria-modal="true" i]',
  '[contenteditable]:not([contenteditable="false"])', '[aria-disabled="true" i]', ':disabled',
].join(',');
const privateRegion = /\b(?:private|account|avatar|profile|user ?(?:name|info|menu|details)|contact|personal)\b/i;
const sensitive = /\b(?:password|passcode|passwd|secret|token|(?:api ?)?key|auth|pin|otp|credentials?|contact|e ?mail|phone|mobile|telephone|address|ssn|card number|cvv|credit card|bank account|birth(?:day)?|(?:full|first|last|user) ?name)\b/i;
const identifier = /[@<>\x00-\x1f\u202a-\u202e\u2066-\u2069]|:\/\/|\bsk-[\w-]{8,}|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|\d(?:[ ().+-]*\d){6}/i;
const longToken = /[\w-]{25,}/;
const opaque = text => identifier.test(text) || longToken.test(text);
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
function labelText(el, navigation = false) {
  const parts = [];
  function collect(node) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        // A number in an ordinary label ("Project 2") is meaningful.
        if (navigation && node !== el && /^\d{1,3}\+?$/.test(child.nodeValue.trim()) &&
            node.closest('sup,[class*="badge" i]')) continue;
        parts.push(child.nodeValue);
      } else if (child.nodeType === Node.ELEMENT_NODE &&
          (!child.hasAttribute('role') || navigation && child.matches('[role="none"],[role="presentation"]')) &&
          (child.matches('span,b,strong,i,em,small,u,abbr,mark,sub,sup') || navigation && child.matches('div,p')) &&
          visible(child)) collect(child);
    }
  }
  collect(el);
  return parts.join(' ');
}

function accessibleName(el, field, navigation = false) {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids) {
    const refs = ids.split(/\s+/).map(id => el.ownerDocument.getElementById(id));
    if (refs.some(ref => !ref || ref.matches('input,textarea,select,option,output,[role=textbox],[role=combobox]') ||
        ref.closest('table,[role="row"],[role="grid"]') || !visible(ref))) return '';
    return refs.map(ref => labelText(ref, navigation)).join(' ');
  }
  if (el.hasAttribute('aria-label')) return el.getAttribute('aria-label');
  if (el.labels?.length) return [...el.labels].filter(visible).map(label => labelText(label)).join(' ');
  if (field || el.matches('input,textarea,select')) return '';
  return labelText(el);
}

// A badge can change between finding a control and highlighting it. Strip
// count annotations, never arbitrary words such as "Clear all" or "Delete".
function withoutBadge(text) {
  const label = text.replace(/[.!?…]+$/, '')
    .replace(/\s*(?:\(\d{1,3}\+?\)|\[\d{1,3}\+?\])$/, '')
    .replace(/[\s,:·–—-]+\d{1,3}\+? (?:new|unread)(?: (?:notifications?|messages?|items?))?$/i, '')
    .trim();
  // Some screen-reader descriptions precede the same visible label.
  const described = label.match(/^\d{1,3}\+? (?:new|unread) (.+)$/i);
  return described ? described[1].replace(/^(.+) (\1)$/i, '$2') : label;
}

const navAction = /\b(?:clear|dismiss|archive|mark (?:all )?as|disable|enable|mute)\b/i;

function inBar(el) {
  return el.matches(navControls) && (el.matches('[role="tab"],[role="menuitem"]') || !!el.closest(menus) ||
    !!el.closest('header,[role="banner"]') && !el.closest('main,[role="main"],article,[role="article"]'));
}

// Discovery and navigation have separate gates. The widget follows only
// navigation landmarks. The panel checks routes again before offering a link.
function safeHref(el, name, article = false, appControl = false) {
  const raw = el.getAttribute('href')?.trim();
  const target = el.getAttribute('target') ?? document.querySelector('base[target]')?.target;
  // Framework tabs can have placeholder URLs or JS handlers. Keep the
  // label for highlighting, with no URL for following or prefetching.
  const scripted = !raw || raw === '#' || el.onclick || el.hasAttribute('onclick');
  if ((scripted && !appControl) || target && target.toLowerCase() !== '_self' ||
      el.matches('[download],[ping],[rel~="external" i],[data-method],[data-turbo-method],[hx-post],[hx-delete]')) return;
  if (!raw || raw === '#') return null;
  try {
    const url = new URL(raw, el.baseURI);
    if (import.meta.env?.WIDGET_OFFLINE && location.protocol === 'file:' &&
        /^#page=[a-z-]+$/.test(raw) && url.href.split('#')[0] === location.href.split('#')[0]) return url.href;
    if (!/^https?:$/.test(url.protocol) || url.origin !== location.origin || url.username || url.password) return;
    const route = decodeURIComponent(url.pathname + url.search + url.hash);
    // Test the individual words of a headline slug, keeping the opaque
    // identifier checks on all other paths, query strings and fragments.
    const slug = article && !url.search && !url.hash && /\/[a-z\d]+(?:-[a-z\d]+){2,}\/?$/i.test(route);
    const check = slug ? route.replace(/[^/]+\/?$/, part => part.replaceAll('-', ' ')) : route;
    if (identifier.test(route) || longToken.test(check) || /[%\\]|\.(?:pdf|zip|csv|exe|docx?|xlsx?|json)(?:$|[?#])/i.test(route) ||
        sensitive.test(words(route))) return;
    if (risky.test(words(route + ' ' + name))) {
      // Action words can be part of a news title. Keep such a headline
      // highlight-only, without retaining its URL or granting a follow action.
      if (slug) return null;
      return;
    }
    return scripted ? null : url.href;
  } catch { return; }
}

// Read the headline itself, never a card's concatenated text, byline,
// teaser, image description or comments. Both <h2><a> and <a><h2> occur.
function articleTargets(root) {
  const titles = [];
  const handled = new Set(), seen = new Set();
  for (const el of root.querySelectorAll(headline + ',a[href]')) {
    const heading = el.matches(headline);
    const anchor = el.closest('a[href]') || el.querySelector('a[href]');
    if (!heading && (el.closest(headline) || el.querySelector(headline))) continue;
    // Dashboards also wrap ordinary metrics in <article>. An unlinked
    // heading needs explicit headline markup to enter the news index.
    if (!anchor && !el.matches('[itemprop~="headline"]')) continue;
    if (el.closest(nav + ',' + grid) || anchor?.matches('[rel~="author"],[rel~="tag"],[role="button"]')) continue;
    const marked = el.matches('[itemprop~="headline"],' + linkedHeadline) || anchor?.matches('[rel~="bookmark"]');
    const articleRoute = anchor && isArticleRoute(anchor.getAttribute('href'), location.origin);
    const container = el.closest(card);
    if (!heading && !marked && !articleRoute && (!container || container.querySelector(headline))) continue;
    const title = anchor?.querySelector(linkedHeadline) || (anchor && el.contains(anchor) ? anchor : el);
    if (!visible(title) || (anchor && anchor !== title && !visible(anchor))) continue;
    const name = labelText(title).replace(/\s+/g, ' ').trim();
    if (!name || name.length > 200 || opaque(name) || sensitive.test(words(name))) continue;
    if (!marked && (!heading || !container && !articleRoute) && name.split(' ').length < 3) continue;
    const href = anchor ? safeHref(anchor, name, true) : undefined;
    if (anchor && href === undefined) continue;
    handled.add(el);
    if (anchor) handled.add(anchor);
    const key = href || name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    // Keep the full headline for local matching, but cap the provider menu.
    const label = 'Article · ' + (name.length > 96 ? name.slice(0, 95) + '…' : name);
    // Only the readable category, never the full address, can inform local topic matching.
    const section = href && articleRoute && new URL(href).pathname.match(/^\/(?:\d{4}\/\d\d\/\d\d\/)?([a-z-]+)\//)?.[1];
    titles.push({ element: title, name, href, kind: 'article', label, articleRoute, section: section || '' });
    if (titles.length === headlineLimit) break;
  }
  return { titles, handled };
}

function describe(el, includeLinks = false) {
  const role = el.getAttribute('role');
  // Only an explicitly named action may be shown in a table. Row and cell
  // text often identify customers or contain transaction data.
  if (el.closest(grid) &&
      !el.matches(':is(button,[role=button])[aria-label]')) return;
  const bar = inBar(el);
  let kind, prefix;
  if (role === 'button' || el.matches('button,input:is([type=button],[type=submit],[type=reset])') ||
      bar && (role === 'tab' || role === 'menuitem')) {
    kind = 'button';
    prefix = 'Button';
  } else if (role === 'link' || el.matches('a[href]')) {
    if (el.matches('[rel~="author"]')) return;
    if (!includeLinks && !el.closest(nav + ',main,[role="main"]') && !(bar && !el.matches('a[href]'))) return;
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
  const raw = accessibleName(el, kind === 'field', bar).replace(/\s+/g, ' ').trim();
  const primary = kind === 'heading' && el.matches('h1,[aria-level="1"]') &&
    (el.closest('main,article,[role="main"],[role="article"]') || isArticleRoute(location.href, location.origin));
  if (raw.length > (primary ? 200 : 96) || opaque(raw) || sensitive.test(words(raw))) return;
  let name = raw, follow = true;
  if (bar) {
    // Restrict richer markup to actual navigation controls. Invalid or
    // private ARIA references must never fall back to visible text.
    const declared = el.matches('[aria-label],[aria-labelledby]');
    if (declared && !raw) return;
    const text = labelText(el, true).replace(/\s+/g, ' ').trim();
    if (text.length > 96 || opaque(text) || sensitive.test(words(text))) return;
    const display = withoutBadge(text);
    const aria = declared ? withoutBadge(raw) : '';
    name = display || aria;
    // A conflicting accessible label can describe a different operation.
    // Keep the visible control highlightable but never navigate or prefetch.
    if (aria && display && aria.toLowerCase() !== display.toLowerCase()) follow = false;
    if (navAction.test(words(aria))) name = aria;
    if (navAction.test(words(name))) follow = false;
  }
  if (!name) return;

  const item = { element: el, name, kind, label: prefix + ' · ' + (name.length > 96 ? name.slice(0, 95) + '…' : name) };
  if (el.matches('a[href]')) {
    const href = safeHref(el, bar ? raw + ' ' + name : name, false, bar && includeLinks);
    if (href === undefined) return;
    if (!follow || !href) return item;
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

function* controlTargets(root) {
  const nodes = root.querySelectorAll(candidates);
  // Some apps render a fixed navigation bar after hundreds of feed controls.
  // Give those landmarks a place in the same budget, without duplicating them.
  const seen = new Set();
  if (nodes.length > controlLimit) {
    for (const el of root.querySelectorAll(`:is(${bars}) :is(${navControls}),[role="tab"],[role="menuitem"]`)) {
      if (!inBar(el)) continue;
      seen.add(el);
      yield el;
    }
  }
  for (const el of nodes) if (!seen.has(el)) yield el;
}

export function discover(root = document, { includeLinks = false } = {}) {
  const results = [];
  const counts = new Map();
  // Keep a separate budget so a large menu cannot crowd out the entire feed.
  const { titles, handled } = articleTargets(root);
  for (const el of controlTargets(root)) {
    if (handled.has(el)) continue;
    const item = describe(el, includeLinks);
    if (!item) continue;
    results.push(item);
    if (results.length === controlLimit) break;
  }
  return results.concat(titles).map(item => {
    const key = identity(location.href + '\n' + item.label + '\n' + (item.href || '') +
      (item.kind === 'article' ? '\n' + item.name : ''));
    const index = (counts.get(key) || 0) + 1;
    counts.set(key, index);
    return { ...item, id: key + '-' + index };
  });
}

export function canFollow(item) {
  if (item?.kind !== 'nav' || !(item.element instanceof HTMLAnchorElement) || !document.contains(item.element)) return false;
  const current = describe(item.element);
  return current?.kind === 'nav' && current.href === item.href && current.name === item.name;
}

// Share the visibility, link and sensitive-text checks with the optional
// article index without reading any prose during ordinary discovery.
export { visible, safeHref, opaque, sensitive, words, privateNode, excluded, grid, bars, navControls, withoutBadge };
