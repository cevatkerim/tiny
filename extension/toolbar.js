import { foldLabel } from '../engine/articles.js';
import { bars, excluded, grid, navControls, opaque, privateNode, sensitive, visible, words, withoutBadge } from '../engine/discover.js';
import { operationPath } from '../engine/content-path.js';

// Some app shells render the caption separately from the accessibility
// label, e.g. a painted "Messaging" below an icon and an unread counter.
// Keep these visual targets out of the link reader, map and model prompts.
const controls = navControls + ',[tabindex="0"],[onclick]';
const skip = grid + ',form,input,textarea,select,option,output,[role=textbox],[role=combobox],' +
  'article,[role=article],[role=feed],[data-sensitive],[data-user-generated],[data-tiny-assistant]';
const operation = /\b(?:clear|dismiss|mute|mark (?:all )?as|archive|compose|reply|write)\b/i;
const unsafe = text => opaque(text) || sensitive.test(words(text)) || operation.test(text) || operationPath(words(text));
const clean = value => value.replace(/[\u200b\u00ad\ufeff]/g, '').replace(/\s+/g, ' ').trim();

function eligible(el) {
  if (!visible(el) || el.closest(skip) || el.matches('[download],[ping],[rel~="external" i],[data-method],[hx-post],[hx-delete]')) return false;
  const aria = clean(el.getAttribute('aria-label') || '');
  if (unsafe(aria) || el.hasAttribute('aria-labelledby')) return false;
  if (!el.matches('a[href]')) return true;
  try {
    const url = new URL(el.getAttribute('href'), el.baseURI);
    // Opaque tracking parameters can disqualify an otherwise visible link
    // from discovery. Never return, strip, fetch or follow its address here.
    return url.origin === location.origin && /^https?:$/.test(url.protocol) && !url.username && !url.password &&
      !unsafe(decodeURIComponent(url.pathname)) && !operationPath(decodeURIComponent(url.search + url.hash));
  } catch { return false; }
}

export function toolbarCaption(el) {
  const box = el.getBoundingClientRect();
  if (box.width > 320 || box.height > 112 || box.top >= innerHeight || box.bottom <= 0 ||
      box.left >= innerWidth || box.right <= 0 || !eligible(el)) return '';
  // Use glyph rectangles rather than wrapper sizes. display:contents has
  // no box, and an aria-hidden duplicate can be the only painted label.
  const range = document.createRange(), parts = [];
  const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  next: for (let node, n = 0; (node = nodes.nextNode());) {
    if (++n > 40 || node.length > 200) return '';
    if (node.parentElement.closest('svg,script,style,noscript')) continue;
    for (let p = node.parentElement; p !== el; p = p.parentElement) {
      if (privateNode(p) || p.matches(skip + ',[hidden],[inert],[data-private],[data-guide-ignore],[contenteditable]')) return '';
      const style = getComputedStyle(p);
      if (style.visibility !== 'visible' || style.opacity === '0' || style.clipPath !== 'none' ||
          style.clip !== 'auto' || style.contentVisibility === 'hidden') continue next;
      if (style.overflow !== 'visible' && style.display !== 'contents') {
        const bounds = p.getBoundingClientRect();
        if (bounds.width < 2 || bounds.height < 2) continue next;
      }
    }
    const text = clean(node.data);
    if (!text) continue;
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (rect.height < 3 || rect.width < 1) continue;
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    if (!hit || !el.contains(hit)) continue;
    if (/^\d{1,3}\+?$/.test(text) && node.parentElement.closest('sup,[class*="badge" i],[aria-hidden=true]')) continue;
    parts.push(text);
  }
  const raw = parts.join(' ');
  if (raw.length > 96 || unsafe(raw)) return '';
  if (parts.length > 1 && /^\d{1,3}\+? (?:new|unread)(?: (?:notifications?|messages?|items?))?$/i.test(parts[0])) {
    parts.shift();
  }
  // Keep meaningful numbers in "Project 2" and "3 days". A counter on
  // its own before a matching accessible name is safe to ignore.
  const aria = withoutBadge(clean(el.getAttribute('aria-label') || ''));
  if (aria && foldLabel(raw.replace(/^\d{1,3}\+?\s+/, '')) === foldLabel(aria)) return aria;
  return withoutBadge(parts.join(' '));
}

export function toolbarCaptions(items, names = []) {
  const known = new Map(items.map(item => [item.element, item]));
  const requested = [], other = [];
  function check(element, landmark) {
    const prior = known.get(element);
    if (prior?.kind === 'article') return;
    if (prior && names.includes(foldLabel(prior.name))) {
      prior.toolbar = true;
      return;
    }
    if (prior && !names.length) return;
    const name = toolbarCaption(element);
    if (!name || name.length > 48 || !/\p{L}/u.test(name)) return;
    const wanted = names.includes(foldLabel(name));
    if (!wanted && (!landmark || prior)) return;
    (wanted ? requested : other).push({ element, name, kind: 'nav', caption: true, label: 'Toolbar · ' + name });
  }
  const landmarks = new Set(document.querySelectorAll(`:is(${bars}) :is(${controls})`));
  for (const element of landmarks) check(element, true);
  // A non-semantic app bar may be composed entirely of clickable divs.
  // Probe the top strip only for an unresolved, explicitly requested name.
  if (names.length && !requested.length && !items.some(i => (i.toolbar || i.kind === 'nav') && names.includes(foldLabel(i.name)))) {
    const targets = new Set();
    for (let y = 12; y < Math.min(innerHeight / 4, 144); y += 24) {
      for (let x = 16; x < innerWidth; x += Math.max(32, innerWidth / 64)) {
        const hit = document.elementFromPoint(x, y);
        if (!hit) continue;
        const control = hit.closest(controls);
        if (control) targets.add(control);
        else if (!hit.closest(excluded + ',' + skip) && getComputedStyle(hit).cursor === 'pointer') {
          let button = hit;
          while (button.parentElement && getComputedStyle(button.parentElement).cursor === 'pointer') button = button.parentElement;
          targets.add(button);
        }
      }
    }
    for (const element of targets) if (!landmarks.has(element)) check(element, false);
  }
  return [...requested, ...other].slice(0, 24).map((item, index) => ({ ...item, id: 'toolbar-' + index }));
}
