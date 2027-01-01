import { headlineLimit, visible, safeHref, opaque, sensitive, words } from './discover.js';
import { maxPassages, readablePath } from './semantic.js';
import { isArticleRoute } from './article-route.js';

// Opt-in only. A page scan supplies the live headline and ID. Never index a
// document title, body.innerText, metadata, form value or arbitrary page text.
const article = 'article,[role="article"]';
const card = article + ',.story-card,.article-card,.news-card,li';
const paragraph = 'p,[role="paragraph"]';
const summary = '[itemprop~="description"],.summary,.description,.excerpt,.teaser,.dek,.deck,.standfirst,.subtitle,.lede';
const inline = 'a,span,b,strong,i,em,small,u,abbr,mark,sub,sup,s,q';
const excluded = [
  'nav,aside,footer,menu,dialog,form,fieldset,label,input,textarea,select,button,output,table',
  'address,time,pre,code,blockquote,figure,details,template,[rel~="author"],[href^="mailto:" i],[href^="tel:" i]',
  '[data-sensitive],[data-nosnippet],[data-user-id],[data-user-generated],[data-author],[data-comment],[data-comment-id],[itemtype*="Person"]',
  '[role="navigation"],[role="complementary"],[role="contentinfo"],[role="menu"],[role="form"]',
  '[role="textbox"],[role="button"],[role="grid"],[role="row"],[role="comment"],[role="alert"]',
].join(',');
const privateArea = /\b(?:admin|private|personal|confidential|accounts?|profiles?|dashboard|workspace|billing|settings|orders?|inbox|messages?|contacts?|customers?|users?|members?|chat|forum|threads?|replies|reply|comments?|discussion|feedback|ugc|user generated)\b/i;
const skipArea = /\b(?:byline|by line|authors?|writer|contributor|credits?|signature|metadata|meta|published|timestamp|breadcrumbs?|social links|share|toolbar|newsletter|subscribe|advertisement|sponsored|related|recommendations?|visually hidden|sr only|screen reader)\b/i;
const unsafeText = /\b(?:bearer|credentials?|passphrase|your balance|signed in|welcome back|written by|posted by|published by|reported by|edited by|author|javascript:|mailto:|www\.)|^by\s|\/\/|(?:^|\s)\/[a-z]|\b[a-z\d-]+\.[a-z]{2,}\b/i;

function publicPath(href) {
  if (!href || !/^https?:$/.test(location.protocol) || /[?#]/.test(href)) return null;
  const { pathname, origin, username, password } = new URL(href, location.origin);
  if (origin !== location.origin || username || password || privateArea.test(words(pathname))) return null;
  return readablePath(pathname, origin) ? pathname : null;
}

function publicNode(element) {
  if (!visible(element) || element.closest(excluded)) return false;
  for (let node = element; node; node = node.parentElement) {
    // Responsive order-1, order-2, etc. set layout, not purchase context.
    const classes = node.getAttribute('class')?.replace(/\border-(?:[1-9]|1[0-2]|first|last|none)\b/g, '');
    const region = words([classes, node.id, node.getAttribute('itemprop'), node.getAttribute('aria-label'), node.getAttribute('data-testid')].join(' '));
    if (privateArea.test(region) || skipArea.test(region)) return false;
    const style = getComputedStyle(node);
    if (style.clip !== 'auto' || style.clipPath !== 'none') return false;
  }
  return true;
}

export function publicText(element) {
  if (!publicNode(element) || (element.matches(paragraph) &&
      element.querySelector('time,[rel~="author"],[itemprop="author"]'))) return '';
  const parts = [];
  function collect(node) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) parts.push(child.nodeValue);
      else if (child.nodeType === Node.ELEMENT_NODE && child.matches(inline) && publicNode(child)) collect(child);
    }
  }
  collect(element);
  const text = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (element.matches(paragraph) && /^(?:\p{Lu}[\p{Ll}.-]*\s+){1,2}\p{Lu}[\p{Ll}-]+$/u.test(text)) return '';
  // "To address a problem" uses the verb, not a contact field.
  const check = words(text).replace(/\bto address (?=(?:an? |the )?(?:issues?|problems?|concerns?|challenges?)\b)/gi, '');
  if (opaque(text) || unsafeText.test(text) || sensitive.test(check) || privateArea.test(text)) return '';
  return text;
}

// Keep each summary in its own card. Never inherit text from a sibling story.
export function description(item) {
  const title = item.element;
  const scope = title.closest(card) || title.closest('a');
  if (!scope || scope.querySelectorAll('h1,h2,h3,h4,[role="heading"]').length > 1) return '';
  for (const node of scope.querySelectorAll(summary + ',' + paragraph)) {
    if (node.contains(title) || node.closest(card) !== title.closest(card)) continue;
    const text = publicText(node);
    if (text.length >= 16 && text !== item.name) return text;
  }
  return '';
}

function passages(title, text, limit) {
  const result = [];
  const room = limit - title.length - 1;
  while (text) {
    const boundary = text.lastIndexOf(' ', room);
    const stop = text.length <= room ? text.length : boundary > 0 ? boundary : room;
    result.push(title + '\n' + text.slice(0, stop));
    text = text.slice(stop).trimStart();
  }
  // Sample the article rather than truncating every long story to its lede.
  if (result.length <= maxPassages) return result;
  return Array.from({ length: maxPassages }, (_, i) => result[Math.round(i * (result.length - 1) / (maxPassages - 1))]);
}

function story(item, path) {
  const { element, name: title, id } = item;
  const primary = 'h1,[role="heading"][aria-level="1"]';
  const heading = element.closest(primary + ',h2,[role="heading"]');
  let scope = heading?.closest(article + ',main,[role="main"]');
  // A publisher may put a single headline above, outside the article.
  // Bind it only on a permalink with one unambiguous reading area.
  if (!scope && heading?.matches(primary) && isArticleRoute(path, location.origin) &&
      document.querySelectorAll(primary).length === 1) {
    const candidates = document.querySelectorAll(article);
    if (candidates.length === 1 && !candidates[0].querySelector(primary)) scope = candidates[0];
  }
  if (!scope || (element.closest('a') && item.href !== location.href)) return;
  const generic = !scope.matches(article);
  if (!heading.matches(primary) && (generic || scope.querySelector(primary) ||
      document.querySelectorAll(article).length !== 1)) return;
  if (generic && (scope.querySelector('table,[role="grid"],[role="application"]') ||
      /^(?:home|overview|news|latest|welcome|analytics|statistics|reports?|usage|activity|performance|metrics|invoices?)$/i.test(title))) return;
  const lines = [];
  let length = 0, count = 0;
  for (const node of scope.querySelectorAll(paragraph)) {
    if (++count > 120 || length >= 10000) break;
    if (!(heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) ||
        node.closest(article) !== scope.closest(article) || node.closest(card) !== scope.closest(card)) continue;
    const text = publicText(node);
    if (text.length < 24 || text === title || lines.includes(text)) continue;
    lines.push(text);
    length += text.length;
  }
  if (length < (generic ? 100 : 48)) return;
  return { id, title, path, texts: passages(title, lines.join(' ').slice(0, 10000), 860), body: true };
}

export function articleContent(items) {
  const path = publicPath(location.href);
  if (!path) return [];
  const documents = [];
  let current;
  for (const item of items) {
    const { id, kind, element, name: title, href } = item;
    if (kind !== 'article' && kind !== 'heading') continue;
    if (!document.contains(element) || publicText(element) !== title) continue;
    const link = element.closest('a[href]');
    if (link ? safeHref(link, title, true) !== href || privateArea.test(words(link.pathname || '')) : href !== undefined) continue;
    if (!current) {
      current = story(item, path);
      if (current) { documents.unshift(current); continue; }
    }
    if (kind !== 'article') continue;
    const destination = publicPath(href);
    if (destination === path) continue;
    // A readable headline can be highlighted even if its permalink is too
    // complex for session storage. Never retain that URL or its surrounding text.
    if (href && !destination) {
      const { pathname, search, hash } = new URL(href);
      if (search || hash || !/\/[a-z\d]+(?:-[a-z\d]+){2,}\/?$/i.test(pathname)) continue;
    }
    const summary = destination ? description(item) : '';
    const text = summary ? passages(title, summary.slice(0, 480), 480)[0] : title;
    documents.push({ id, title, path: destination, texts: [text], body: false });
    if (documents.length === headlineLimit) break;
  }
  return documents.slice(0, headlineLimit);
}
