import { foldLabel } from '../engine/articles.js';
import { bars, grid, opaque, privateNode, safeHref, sensitive, words } from '../engine/discover.js';
import { operationPath } from '../engine/content-path.js';
import { controlName, privateLabelNode } from './control-name.js';
import { controlBox, parentOf } from './control-geometry.js';
import { filterRow, hiddenChoice, needsRequest, possibleRow, toggles } from './control-filters.js';

// Keep element references inside the owning document. Only the small,
// sanitized projection below may cross the extension bridge.
const candidates = 'a[href],button,input,textarea,select,summary,[role="button"],[role="link"],[role="tab"],' +
  '[role="menuitem"],[role="switch"],[role="checkbox"],[role="searchbox"],[role="textbox"],' +
  '[role="combobox"],[role="listbox"],[role="slider"],[role="spinbutton"],[onclick],[tabindex="0"],' + toggles;
const own = '[data-tiny-assistant],[data-tiny-guide-highlight]';
const regions = 'article,[role="article"],[role="feed"],[role="comment"],[role="log"]';
const topHeight = () => Math.min(innerHeight / 4, 160);
const maxRows = 480;
const action = /\b(?:clear|dismiss|mute|mark (?:all )?as|archive|compose|reply|write)\b/i;

function roleOf(el) {
  if (el.matches('iframe')) return 'Frame';
  if (el.matches('button,[role="button"],input[type="submit"],input[type="button"]')) return 'Button';
  if (el.matches('[role="tab"]')) return 'Tab';
  if (el.matches('[role="menuitem"]')) return 'Menu item';
  if (el.matches('a[href],[role="link"]')) return 'Link';
  if (el.matches('input,textarea,select,[role="textbox"],[role="searchbox"],[role="combobox"]')) return 'Field';
  if (el.matches('summary')) return 'Disclosure';
  return 'Control';
}

// A recovered caption or accessible alias must never turn an operation,
// download, external address or scripted route into a followable link.
function linkReason(el) {
  if (el.matches('[download],[ping],[rel~="external" i],[rel~="author" i],[data-method],[data-turbo-method],[hx-post],[hx-delete]')) {
    return 'Download, external link or action';
  }
  if (!el.matches('a[href]')) return;
  try {
    const url = new URL(el.getAttribute('href'), el.baseURI);
    if (!/^https?:$/.test(url.protocol) || url.origin !== location.origin || url.username || url.password) {
      return 'External or unsupported link';
    }
    const path = decodeURIComponent(url.pathname);
    if (sensitive.test(words(path)) || opaque(path)) return 'Sensitive or opaque path';
    if (operationPath(words(path + decodeURIComponent(url.search + url.hash)))) return 'Action-like address';
  } catch { return 'Unreadable address'; }
}

function inspectControl(el, prior, pointer, row, choice) {
  const filter = row || choice || el.matches(toggles) && !el.matches('a,input,select,textarea,option');
  const role = filter ? 'Filter' : roleOf(el);
  let region = 'Page', toolbar = false, disabled = false, inForm = false, bodyRegion = false;
  const boundary = (el.getRootNode().host ? ' · Shadow' : '') + (el.ownerDocument !== document ? ' · Frame' : '');
  const skip = (reason, name) => ({ role, area: region + boundary, reason, name });
  if (!el.isConnected) return skip('Removed from document');
  for (let node = el; node; node = parentOf(node)) {
    if (node.matches(bars)) {
      toolbar = true;
      region = node.matches('nav,[role="navigation"]') ? 'Navigation' : region === 'Page' ? 'Toolbar' : region;
    }
    if (node.matches('main,aside,footer,[role=main],[role=complementary]')) bodyRegion = true;
    if (node.matches(grid)) return skip('Table or grid may contain private data');
    if (node.matches(regions)) return skip('Article or user feed content');
    if (node.matches('form,[role="form"]')) inForm = true;
    if (node.matches('[data-private],[data-sensitive],[data-user-generated],[data-user-id],[data-comment],[data-nosnippet],[data-user-content],[contenteditable],[data-guide-ignore]') ||
        privateNode(node) || (!node.matches('form,input,textarea,select') && privateLabelNode(node))) {
      return skip('Private or editable region');
    }
    if (node.matches('[inert],dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true" i]')) return skip('Inert or dialog content');
    if (node.matches('[hidden],[aria-hidden="true" i]')) return skip('Hidden from the page or accessibility tree');
    if (node.matches(':disabled,[aria-disabled="true" i]')) disabled = true;
    const style = node.ownerDocument.defaultView?.getComputedStyle(node);
    if (!style || style.visibility !== 'visible' || style.display === 'none' || style.opacity === '0' ||
        style.contentVisibility === 'hidden') return skip('Hidden by page styles');
  }
  if (role === 'Frame') return skip('Cross-origin or unavailable frame');
  // Existing named fields go through discover's field and autocomplete checks.
  // Never recover new labels from inside forms or read input values.
  if ((!prior || filter) && (inForm || role === 'Field' || el.matches('input,textarea,select'))) return skip('Form or sensitive field');
  const box = controlBox(el);
  if (!box.reason && !box.offscreen && !toolbar && box.top < topHeight() && box.width <= 340 && box.height <= 120 &&
      !bodyRegion) {
    toolbar = true;
    region = 'Top bar';
  }
  if (pointer && (!toolbar || box.offscreen)) return skip('No control role outside the toolbar');
  const linkSkip = !prior && linkReason(el);
  const label = controlName(el, !filter && prior?.kind === 'field' || el.matches('input,textarea,select'), choice);
  if (label.reason) return skip(label.reason);
  const { name, aliases, source } = label;
  if (filter && (row || choice) && (source !== 'Visible text' || box.offscreen || name.split(' ').length > 4)) {
    return skip('No short visible filter caption');
  }
  if (disabled) return skip('Disabled', name);
  if (box.reason) return skip(box.reason, name);
  if (linkSkip) return skip(linkSkip, name);
  if ([name, ...aliases].some(text => action.test(text) || operationPath(words(text)))) {
    if (!prior || filter) return skip('Action-like label', name);
    if (aliases.length || name !== prior.name) return skip('Conflicting action label', name);
  }
  if (!prior && role === 'Link' && !toolbar && el.matches('a[href]') && el.ownerDocument === document &&
      !el.getRootNode().host && !el.matches('[aria-label],[aria-labelledby],[title]') &&
      source === 'Visible text' && name.split(' ').length > 5) return skip('Long content link');
  if (box.offscreen) region += ' · Off screen';
  return { name, aliases, source, role, area: region + boundary, toolbar, offscreen: !!box.offscreen };
}

// Rich markup can hide a native control's name from the shared scanner.
// Keep its destination in this document only. Never promote a caption into
// a direct navigation, a model candidate or a link the index can prefetch.
function nativeControl(el, info) {
  if (info.source !== 'Visible text' || info.aliases.length || el.getRootNode() !== document) return;
  if (info.role === 'Button' && el instanceof HTMLButtonElement && !el.matches('[role]:not([role="button"])')) {
    return { kind: 'button' };
  }
  if (info.role === 'Link' && el instanceof HTMLAnchorElement && el.hasAttribute('href') &&
      !el.matches('[aria-current]:not([aria-current="false" i]),[role]:not([role="link"])')) {
    const href = safeHref(el, info.name);
    if (href) return { kind: 'link', href };
  }
}

// A toolbar made of pointer-styled containers may have no roles at all.
// Probe the narrow top region only. This never simulates input or activates a node.
function topControls(names) {
  const result = new Set();
  for (let y = 12; y < topHeight(); y += 24) {
    for (let x = 16; x < innerWidth; x += Math.max(32, innerWidth / 64)) {
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest(own + ',' + regions + ',' + grid + ',form,[data-private]')) continue;
      const control = hit.closest(candidates);
      if (control) result.add(control);
      else if (getComputedStyle(hit).cursor === 'pointer') {
        let target = hit;
        while (target.parentElement && getComputedStyle(target.parentElement).cursor === 'pointer') target = target.parentElement;
        result.add(target);
      } else if (names.length && hit.matches('span,p,small,bdi,div') && !hit.childElementCount &&
          !hit.closest('main,footer,aside,h1,h2,h3,h4,[role=heading],[contenteditable]') &&
          hit.childNodes.length === 1 && hit.firstChild.nodeType === 3 && hit.firstChild.length <= 48 &&
          names.includes(foldLabel(hit.firstChild.data.trim()))) {
        // Some client routers use delegated handlers, with no role, tabindex
        // or pointer cursor. Only locate a literal requested top-strip caption.
        result.add(hit);
      }
    }
  }
  return result;
}

export function createControlIndex(onChange) {
  let roots, timer, events, nextId = 0;
  // A rescan can move a different control into the same row. The UI must
  // never carry selection across to that control merely because of its rank.
  const ids = new WeakMap();
  const observer = new MutationObserver(records => {
    if (!records.some(change => {
      if (change.target.parentElement?.closest(own) || change.target.matches?.(own)) return false;
      if (change.type === 'childList') return [...change.addedNodes, ...change.removedNodes].some(node => !node.matches?.(own));
      return !!change.target.parentElement?.closest(candidates) || change.target.matches?.(candidates + ',' + bars);
    })) return;
    invalidate();
  });
  function invalidate() {
    roots = null;
    if (!timer) timer = setTimeout(() => {
      timer = null;
      if (!document.hidden) onChange();
    }, 750);
  }
  function reset() {
    clearTimeout(timer);
    timer = roots = null;
    observer.disconnect();
    events?.abort();
  }

  function collect() {
    reset();
    events = new AbortController();
    const found = { landmarks: [], ordinary: [], rows: [], unmarked: [], labels: [], shadows: 0, frames: 0, limited: 0 };
    let remaining = 24000;
    function visit(root) {
      observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ['aria-label','aria-labelledby','aria-pressed','for','role','aria-disabled','hidden','disabled','aria-hidden','inert','title','alt','href','tabindex','data-private'] });
      root.addEventListener('slotchange', invalidate, { signal: events.signal });
      // Give navigation priority even if the app appends it after a long feed.
      for (const control of root.querySelectorAll(':is(' + bars + ') :is(' + candidates + '),[role="tab"]')) {
        if (found.landmarks.length >= maxRows) { found.limited++; break; }
        found.landmarks.push(control);
      }
      for (const el of root.querySelectorAll('*')) {
        if (--remaining < 0) { found.limited++; break; }
        if (el.matches(own)) continue;
        if (el.matches(candidates)) found.ordinary.push(el);
        if (el.localName === 'label' && found.labels.length < maxRows) found.labels.push(el);
        // A large app shell can have many incidental rows before <main>.
        // Reserve a separate budget for marked groups and main content.
        if ((found.rows.length < 96 || found.unmarked.length < 96) && possibleRow(el)) {
          const bucket = needsRequest(el) ? found.unmarked : found.rows;
          if (bucket.length < 96) bucket.push(el);
        }
        if (!el.shadowRoot && el.localName !== 'iframe') continue;
        if (el.closest(own + ',[data-private],[data-sensitive],[data-guide-ignore]')) continue;
        if (found.shadows + found.frames >= 80) { found.limited++; continue; }
        if (el.shadowRoot) {
          found.shadows++;
          visit(el.shadowRoot);
        } else {
          el.addEventListener('load', invalidate, { signal: events.signal });
          const child = el.contentDocument;
          if (!child) found.ordinary.push(el);
          else { found.frames++; visit(child); }
        }
      }
    }
    visit(document);
    return found;
  }

  function scan(items, names = []) {
    // Mutation records may still be queued during same-task DOM replacement.
    if (observer.takeRecords().length) roots = null;
    const start = performance.now();
    const pool = roots ??= collect();
    const prior = new Map(items.filter(i => !['article','heading'].includes(i.kind)).map(i => [i.element, i]));
    const groups = new Map(), choices = new Map();
    for (const row of names.length ? pool.rows.concat(pool.unmarked) : pool.rows) {
      for (const cell of filterRow(row)) if (!cell.matches(candidates)) groups.set(cell, row);
    }
    for (const label of pool.labels) {
      const input = hiddenChoice(label);
      if (input) choices.set(label, input);
    }
    const all = new Set([...topControls(names), ...pool.landmarks, ...choices.keys(), ...groups.keys(), ...prior.keys(), ...pool.ordinary]);
    const rows = [], targets = new Map();
    const local = [];
    let limited = pool.limited;
    for (const element of all) {
      const existing = prior.get(element);
      if (rows.length >= maxRows && !existing) { limited++; continue; }
      const row = groups.get(element), choice = choices.get(element);
      const pointer = !existing && !row && !choice && !element.matches(candidates + ',iframe');
      const info = inspectControl(element, existing, pointer, row, choice);
      const { name, area, source, role, reason, toolbar, aliases, offscreen } = info;
      if (row && needsRequest(row) && (!name || !names.includes(foldLabel(name)))) continue;
      if (reason) {
        rows.push({ name, area, role, reason });
        continue;
      }
      if (!existing && !ids.has(element)) ids.set(element, 'control-' + ++nextId);
      const id = existing?.id || ids.get(element);
      const sameName = existing?.name === name && role !== 'Filter';
      const kind = pointer || role === 'Link' && toolbar ? 'nav' : role === 'Link' ? 'link' : 'button';
      // Local-only entries can be selected by name but never join the
      // provider menu, history, semantic index or linked-page reader.
      const item = sameName ? { ...existing } : {
        id, element, name, kind, caption: true, label: (toolbar ? 'Toolbar' : role) + ' · ' + name,
      };
      Object.assign(item, { aliases, toolbar, offscreen });
      const native = existing ? undefined : nativeControl(element, info);
      targets.set(id, { item, existing, pointer, role, row, choice, native });
      rows.push({ id, name, role, area, source });
      if (!existing) local.push(item);
    }
    for (const item of items) {
      if (!prior.has(item.element)) local.push(item);
      else if (targets.has(item.id)) local.push(targets.get(item.id).item);
    }
    return { targets, items: local, report: { rows, limited, shadows: pool.shadows, frames: pool.frames,
      ms: Math.round((performance.now() - start) * 10) / 10 } };
  }

  function validate(target) {
    const { item, existing, pointer, role, row, choice } = target;
    if (choice && hiddenChoice(item.element) !== choice || row && !filterRow(row).includes(item.element)) return false;
    const fresh = inspectControl(item.element, existing, pointer, row, choice);
    if (fresh.reason || fresh.name !== item.name || fresh.role !== role || pointer && !fresh.toolbar ||
        JSON.stringify(fresh.aliases) !== JSON.stringify(item.aliases)) return false;
    if (!target.native) return true;
    const native = nativeControl(item.element, fresh);
    return native?.kind === target.native.kind && native.href === target.native.href;
  }

  return { scan, reset, validate };
}
