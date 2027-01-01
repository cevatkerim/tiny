import { safeHref, visible, words } from './discover.js';
import { readablePath } from './semantic.js';
import { namedOperation, operationPath, restrictedContent } from './content-path.js';

export function eligiblePath(path, origin) {
  return readablePath(path, origin) && !restrictedContent(path);
}

export function eligibleSource(href) {
  if (typeof href !== 'string') return false;
  const raw = /^https?:\/\/[^/?#@\s\\%]+(\/[^?#\s\\%]*)?$/.exec(href);
  if (!raw) return false;
  try {
    const { pathname, origin } = new URL(href);
    return pathname === (raw[1] || '/') && eligiblePath(pathname, origin);
  } catch { return false; }
}

const ignored = [
  'form', '[role="form"]', '[role="button"]', '[role="comment"]', '[data-nosnippet]', '[data-sensitive]',
  '[data-user-id]', '[data-user-generated]', '[data-comment]', '[data-remote]', '[hx-put]', '[hx-patch]',
  '[aria-current]:not([aria-current="false" i])', '[rel~="nofollow" i]', '[rel~="sponsored" i]',
  '[rel~="ugc" i]', '[rel~="author" i]',
].join(',');
const key = path => path.replace(/\/$/, '');
const privateArea = /\b(?:admin|private|personal|confidential|accounts?|profiles?|dashboard|workspace|billing|settings|orders?|inbox|messages?|contacts?|customers?|users?|members?|chat|forum|threads?|replies|reply|comments?|discussion|feedback|ugc|user generated)\b/i;

function liveName(element, article) {
  if (!article) {
    const ids = element.getAttribute('aria-labelledby')?.trim();
    if (ids) {
      const refs = ids.split(/\s+/).map(id => document.getElementById(id));
      if (refs.some(ref => !ref || !visible(ref) || ref.closest(ignored))) return '';
      return refs.map(ref => ref.innerText).join(' ');
    }
    if (element.hasAttribute('aria-label')) return element.getAttribute('aria-label');
  }
  return element.innerText;
}

// Labels can explain an operation. An operation URL, button or
// event handler is always excluded, including inside an article card.
const imperative = /^(?:(?:please|click|tap|press|here|to|button|icon|proceed to|continue to|go to|i want to|yes) )*(?:add|delete|remove|destroy|erase|wipe|clear|empty|discard|purge|trash|archive|restore|revoke|reset|cancel|close account|unsubscribe|pay|buy|purchase|order|pre ?order|reorder|check ?out|place (?:an? |this |my |your )?order|transfer|send|submit|confirm|accept|authorize|execute|approve|activate|deactivate|disable|enable|download|upload|export|import|edit|create|invite|verify|grant|join|leave|connect|disconnect|save|follow|unfollow|subscribe|register|log (?:in|out)|sign (?:in|up|out)|share|vote|apply|donate|book (?:now|an?|this|your)|reserve|enroll|redeem|upgrade|install|uninstall|update|change|publish|unpublish|start (?:a |my |your )?(?:free )?trial)\b/;
const transaction = /\b(?:cart|basket|shopping bag|check ?out|buy now|pay now|order now|(?:place|complete|submit|confirm|cancel) (?:an? |this |my |your )?order|add to (?:bag|wish list|wishlist|favorites)|sign up now)\b/;
const controls = /\b(?:button|btn|cta|submit|checkout|order|basket|cart|wishlist|buy|purchase|pay|trash|delete|remove|add|destroy|erase|revoke|confirm|subscribe|unsubscribe|reset|cancel|mutation|command|increment|decrement|js action|js trigger|js submit)\b/;
const trigger = /^(?:on[a-z]+|(?:data-)?(?:action|method|command|trigger|operation|mutation|confirm|remote|submit|turbo-method|lifecycle|hx-|ajax|bind|request|on[-:]|js-)|form(?:action|method)?$|commandfor$|popovertarget|(?:x-on:|v-on:|@|wire:|ng-)(?:click|submit|init|load))/i;
const control = 'form,button,input,select,textarea,[role~="button" i],[role="switch" i],[role="checkbox" i],[role="form" i],[aria-pressed],[aria-checked],[type="submit" i],[type="reset" i]';

function normalized(value) {
  return words(value.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '')).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function actionLabel(value) {
  return value.split(/[|·:;!?–—\n]/).some(part => {
    const text = normalized(part);
    if (/^(?:how (?:to|do|can|should)|what|why|when|learn how|a guide to|guide to|understanding)\b/.test(text)) return false;
    const compact = text.replaceAll(' ', '');
    return imperative.test(text) || transaction.test(text) || namedOperation.test(text) ||
      namedOperation.test(compact) || /^(?:add|delete|submit|checkout|order|remove)$/.test(compact);
  });
}

function actionNode(node) {
  if (node.matches(control) || node.onclick || node.onmousedown || node.onpointerdown || node.onsubmit) return true;
  for (const attr of node.getAttributeNames()) {
    if (trigger.test(attr) || (attr.startsWith('data-') && controls.test(normalized(attr)))) return true;
    if (/^(?:aria-label|aria-description|title|alt)$/.test(attr) && actionLabel(node.getAttribute(attr))) return true;
    if (attr === 'aria-labelledby' || attr === 'aria-describedby') {
      for (const id of node.getAttribute(attr).split(/\s+/)) {
        const label = document.getElementById(id);
        if (label && actionLabel(label.textContent)) return true;
      }
    }
    if (/^(?:class|id|name|data-(?:testid|test|name|icon|role|event|type|controller|handler|operation|task|verb|intent|url)|xlink:href)$/.test(attr) ||
        (attr === 'href' && node.localName === 'use')) {
      const marker = normalized(node.getAttribute(attr).replace(/\border-(?:\d+|first|last|none)\b/g, ''));
      if (controls.test(marker) || namedOperation.test(marker)) return true;
    }
  }
  return node.localName === 'title' && actionLabel(node.textContent);
}

export function actionLink(item) {
  const anchor = item?.element?.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement) || !item.href) return true;
  try {
    for (const href of new Set([item.href, anchor.href])) {
      const url = new URL(href);
      if (!/^https?:$/.test(url.protocol) || operationPath(decodeURIComponent(url.pathname + url.search + url.hash))) return true;
    }
  } catch { return true; }
  if (actionLabel(item.name) || actionLabel(anchor.innerText)) return true;
  for (let node = anchor; node; node = node.parentElement) {
    if (actionNode(node)) return true;
  }
  for (const node of anchor.querySelectorAll('*')) {
    if (actionNode(node)) return true;
  }
  return false;
}

// Recheck the actual anchor immediately before reading, even if the same
// element has survived a client-side navigation or a feed update.
export function validLink(item, path) {
  if (!eligibleSource(location.href) || !eligiblePath(path, location.origin) ||
      key(path) === key(location.pathname) || item?.href !== location.origin + path ||
      item.current || !['article', 'nav', 'link'].includes(item.kind)) return false;
  const { element, name } = item;
  const article = item.kind === 'article';
  if (!(element instanceof HTMLElement) || !document.contains(element) || !visible(element) || element.closest(ignored)) return false;
  const anchor = element.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement) || !visible(anchor) ||
      safeHref(anchor, name, article) !== item.href || actionLink(item)) return false;
  const raw = anchor.getAttribute('href');
  if (/^\/\/|[?#%\\@\s]|(?:^|\/)\.\.(?:\/|$)/.test(raw)) return false;
  for (let node = element; node; node = node.parentElement) {
    const classes = node.getAttribute('class')?.replace(/\border-(?:[1-9]|1[0-2]|first|last|none)\b/g, '');
    const region = [node.id, classes, node.getAttribute('data-testid')].join(' ');
    if (privateArea.test(words(region))) return false;
  }
  if (!article && /^(?:my |account$|register\b|subscribe\b|checkout\b|preferences$|settings$|unsubscribe\b)/i.test(name)) return false;
  return liveName(element, article)?.replace(/\s+/g, ' ').trim() === name;
}

export function linkedPages(items) {
  const pages = [];
  const seen = new Set();
  for (const article of [true, false]) {
    for (const item of items) {
      if ((item.kind === 'article') !== article || !item.href) continue;
      const path = item.href.slice(location.origin.length);
      if (seen.has(key(path)) || !validLink(item, path)) continue;
      seen.add(key(path));
      pages.push({ id: item.id, title: item.name, path, kind: article ? 'article' : 'page' });
    }
  }
  return pages;
}
