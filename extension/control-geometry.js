// Treat DOM presence, a rendered box and a usable point as separate checks.
// All rectangles leaving this module use top-document CSS pixels.
export function parentOf(el) {
  return el.assignedSlot || el.parentElement || el.getRootNode().host || el.ownerDocument.defaultView?.frameElement;
}

function belongsTo(hit, el) {
  for (let node = hit; node; node = parentOf(node)) if (node === el) return true;
  return false;
}

function hitAt(doc, x, y, el) {
  let hit = doc.elementFromPoint(x, y);
  // A document hit test stops at shadow hosts. Descend only into open roots.
  while (hit && !belongsTo(hit, el)) {
    const inner = hit.shadowRoot?.elementFromPoint?.(x, y);
    if (!inner || inner === hit || !hit.shadowRoot.contains(inner)) return false;
    hit = inner;
  }
  return !!hit;
}

function frameOffset(frame) {
  const box = frame.getBoundingClientRect();
  const sx = box.width / frame.offsetWidth, sy = box.height / frame.offsetHeight;
  return { x: box.left + frame.clientLeft * sx, y: box.top + frame.clientTop * sy, sx, sy };
}

function hit(el, x, y) {
  for (let node = el; node;) {
    const doc = node.ownerDocument;
    if (!hitAt(doc, x, y, node)) return false;
    if (doc === document) return true;
    node = doc.defaultView?.frameElement;
    if (!node || node.contentDocument !== doc) return false;
    const frame = frameOffset(node);
    x = frame.x + x * frame.sx;
    y = frame.y + y * frame.sy;
  }
  return false;
}

// display:contents removes a link's own box. Its descendants, including
// bare text nodes, still have client rects and can receive a hit.
function rects(el) {
  if (el.getClientRects().length) return [el.getBoundingClientRect()];
  if (getComputedStyle(el).display !== 'contents') return [];
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  return [...range.getClientRects()].slice(0, 40);
}

function project(el, rect) {
  let { left, top, width, height } = rect;
  let doc = el.ownerDocument;
  while (doc !== document) {
    const owner = doc.defaultView?.frameElement;
    if (!owner || owner.contentDocument !== doc || !owner.isConnected) return;
    const frame = frameOffset(owner);
    left = frame.x + left * frame.sx;
    top = frame.y + top * frame.sy;
    width *= frame.sx;
    height *= frame.sy;
    doc = owner.ownerDocument;
  }
  if ([left, top, width, height].every(Number.isFinite)) return { left, top, width, height };
}

export function controlBox(el, verify = true) {
  if (!el.isConnected) return { reason: 'Control was removed' };
  const win = el.ownerDocument.defaultView;
  if (!win) return { reason: 'Frame changed' };
  let offscreen, covered = false;
  for (const rect of rects(el)) {
    if (rect.height <= 1 || rect.width <= 1) continue;
    const box = project(el, rect);
    if (!box || box.width <= 1 || box.height <= 1) continue;
    if (!verify) return box;
    const x = Math.max(0, rect.left), y = Math.max(0, rect.top);
    const w = Math.min(win.innerWidth, rect.right) - x, h = Math.min(win.innerHeight, rect.bottom) - y;
    if (w <= 0 || h <= 0 || box.top + box.height <= 0 || box.left + box.width <= 0 ||
        box.left >= innerWidth || box.top >= innerHeight) {
      offscreen ??= { ...box, offscreen: true };
      continue;
    }
    for (const [a, b] of [[.5,.5], [.2,.25], [.8,.75], [.2,.75], [.8,.25]]) {
      if (hit(el, x + a * w, y + b * h)) return box;
    }
    covered = true;
  }
  if (covered) return { reason: 'Covered, clipped or outside the hit area' };
  return offscreen || { reason: 'No rendered box' };
}
