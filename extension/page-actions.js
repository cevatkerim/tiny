import { actionLabel } from '../engine/page-links.js';
import { operationPath } from '../engine/content-path.js';
import { words } from '../engine/discover.js';
import { controlBox } from './control-geometry.js';

// Keep form actions, ambiguous controls and obvious mutations manual. A
// site's JavaScript can still have effects, even on a navigation button.
function ordinaryButton(item) {
  const el = item.element;
  if (item.kind !== 'button' || !el.matches('button,[role="button"],[role="tab"],[role="menuitem"]') ||
      el.closest('a,label,input,select,textarea,[contenteditable],[aria-pressed],[aria-checked]') ||
      el.matches('[commandfor],[data-method],' +
        '[data-turbo-method],[hx-post],[hx-put],[hx-delete],[hx-patch]')) return false;
  const metadata = [item.name, el.id, el.className, el.getAttribute('name'), el.getAttribute('data-action'),
    el.getAttribute('data-testid')].join(' ');
  return !actionLabel(item.name) && !operationPath(words(metadata)) &&
    !/\b(?:post|like|share|reply|vote|archive|block|report|mute|dismiss|clear|mark as|start a post)\b/i.test(words(metadata));
}

export function activate(item, link, context, outline) {
  const el = item.element;
  if (el.form || el.closest('form,[role="form"]') ||
      el.matches('[form],[formaction],[type="submit" i],[type="reset" i]')) return 'form';
  if (!link && item.kind !== 'button') return 'link';
  if (!link && !ordinaryButton(item)) return 'action';
  const box = controlBox(el);
  // Layout shifts don't always resize the element or fire scroll events.
  // Don't activate anything that moved out from under the gold outline.
  if (box.reason || box.offscreen ||
      Math.abs(box.left + box.width / 2 - (outline.left + outline.width / 2)) > 2 ||
      Math.abs(box.top + box.height / 2 - (outline.top + outline.height / 2)) > 2) return 'stale';
  if (context) {
    // Synthetic events can reach a site's contextmenu handler. Only the
    // browser can open its own native menu in response to trusted input.
    const event = new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, composed: true, view: window, button: 2,
      clientX: box.left + box.width / 2, clientY: box.top + box.height / 2,
    });
    return el.dispatchEvent(event) ? 'unhandled' : 'context';
  }
  if (link) {
    location.assign(item.href);
    return 'opened';
  }
  el.click();
  return 'clicked';
}

// A feed or app panel may scroll independently from the outer document.
function scrollPanel(start) {
  for (let node = start; node && node !== document.scrollingElement; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 1 && /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY)) return node;
  }
}

export function scrollPage(direction, highlighted) {
  const root = document.scrollingElement;
  if (!root || !['down','up','top','bottom'].includes(direction)) return;
  const pane = highlighted?.isConnected && scrollPanel(highlighted);
  const scroller = pane || (root.scrollHeight > root.clientHeight + 1 ? root :
    scrollPanel(document.elementFromPoint(innerWidth / 2, innerHeight / 2)) || root);
  const before = scroller.scrollTop;
  const step = Math.round(scroller.clientHeight * 0.8);
  const top = direction === 'top' ? 0 : direction === 'bottom' ? scroller.scrollHeight :
    before + (direction === 'up' ? -step : step);
  scroller.scrollTo({ top, behavior: 'instant' });
  return scroller.scrollTop === before ? 'edge' : 'scrolled';
}
