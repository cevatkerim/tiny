import { grid, privateNode, sensitive, words } from '../engine/discover.js';
import { parentOf } from './control-geometry.js';
import { privateLabelNode } from './control-name.js';

export const toggles = '[role="radio"],[role="option"],[aria-pressed="true" i],[aria-pressed="false" i]';
const choices = 'input[type="radio" i],input[type="checkbox" i]';
const ignore = grid + ',form,[role="form"],article,[role="article"],[role="feed"],[role="log"],[role="comment"],a,button,' +
  '[contenteditable],[data-user-generated],[data-private],[data-sensitive],[data-guide-ignore],[data-tiny-assistant]';

// Use the label as the target when the native toggle has no usable box.
// Neither the input's value nor its checked state is part of the name.
export function hiddenChoice(label) {
  const input = label.control;
  if (!input?.matches(choices) || !input.isConnected || input.form || input.labels?.length !== 1 ||
      input.getRootNode() !== label.getRootNode() || input.matches(':disabled,[autocomplete],[data-private],' +
        '[data-sensitive],[data-user-generated],[data-user-id],[data-comment],[data-nosnippet],[data-user-content],[data-guide-ignore]') ||
      privateNode(input) || sensitive.test(words([input.id, input.name, input.className].join(' ')))) return;
  for (let node = input; node; node = parentOf(node)) {
    if (node.matches('[role="form"],[aria-disabled="true" i],[inert],dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true" i]') ||
        node !== input && privateLabelNode(node)) return;
  }
  const style = input.ownerDocument.defaultView.getComputedStyle(input);
  const box = input.getBoundingClientRect();
  if (box.height <= 2 || box.width <= 2 || style.opacity === '0' || style.visibility !== 'visible' ||
      style.clipPath !== 'none' || style.clip !== 'auto') return input;
}

const marker = /\b(?:filters?|pills?|chips?|segmented|tabs?)\b/i;
function marked(el) {
  return marker.test(words([el.id, el.getAttribute('class'), el.getAttribute('aria-label')].join(' ')));
}

// Some sites delegate clicks from an entire strip. Only accept compact
// horizontal siblings with a filter marker or repeated interactive styling.
// No page text or field values are used to locate candidate groups.
export function possibleRow(el) {
  return el.childElementCount >= 2 && el.childElementCount <= 14 &&
    el.matches('div,ul,ol,section,[role="group"],[role="radiogroup"],[role="tablist"]') &&
    !el.closest(ignore);
}

// Outside main, an unmarked strip needs an explicit request for its
// visible caption. Never include the neighboring labels in the report.
export function needsRequest(row) {
  return !marked(row) && !row.matches('[role="radiogroup"],[role="tablist"]') && !row.closest('main,[role="main"]');
}

export function filterRow(row) {
  if (!possibleRow(row)) return [];
  const cells = [...row.children].filter(el => !el.matches('[hidden],style,script,' + choices));
  if (cells.length < 2 || cells.length > 12) return [];
  if (needsRequest(row) && (cells.length < 3 || row.closest('nav,header,aside,footer,[role="navigation"],[role="toolbar"]'))) return [];
  const explicit = marked(row) || row.matches('[role="radiogroup"],[role="tablist"]');
  let first, previous;
  for (const cell of cells) {
    if (!cell.matches('div,span,li,label,button,' + toggles) || cell.childElementCount > 4) return [];
    const box = cell.getBoundingClientRect();
    const middle = box.y + box.height / 2;
    first ??= middle;
    if (box.width < 8 || box.width > 240 || box.height < 12 || box.height > 64 ||
        Math.abs(middle - first) > 8 || previous && box.left < previous.right && box.right > previous.left) return [];
    previous = box;
    if (explicit || marked(cell) || cell.matches('button,label,[aria-selected],' + toggles)) continue;
    const style = cell.ownerDocument.defaultView.getComputedStyle(cell);
    if (style.cursor !== 'pointer' && !(parseFloat(style.borderTopLeftRadius) >= 6 &&
        parseFloat(style.paddingInlineStart) >= 4)) return [];
  }
  return cells.filter(el => el.matches('div,span,li') && !el.matches('[role]:not([role="presentation"],[role="none"])') &&
    !el.querySelector('h1,h2,h3,h4,[role="heading"],a,button,input,label,textarea,select,[role="button"],' + toggles) &&
    el.querySelectorAll('p').length <= 1);
}
