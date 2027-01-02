// The injection runs in the browser's isolated world, only in the main document.
// No DOM events or page scripts can send us navigation instructions.
import { discover } from '../engine/discover.js';
import { safeRoute } from '../engine/site-map.js';
import { actionLink, eligiblePath, validLink } from '../engine/page-links.js';
import { linkedReader, pageSnapshot } from './linked-content.js';
import { modelContext } from './webmcp.js';
import { mountOverlay } from './overlay.js';
import { createControlIndex } from './control-index.js';
import { controlBox } from './control-geometry.js';
import { createForms } from './form-fields.js';
import { activate, scrollPage } from './page-actions.js';

function install() {
  let snapshot, remove, updates, overlay, appearance;
  let outlined, mask, maskTimer, voiceKey;
  let routeEvents, routeTimer, shownToken, deliveryError = false;
  let repairTimer, lastRepair = 0, repairs = 0;
  // Firefox and Safari cannot target a documentId through scripting.
  // Bind all requests, including cleanup, to this isolated document.
  const identifier = () => crypto.getRandomValues(new Uint32Array(4)).join('-');
  const documentId = import.meta.env.EVENT_PAGE ? identifier() : undefined;
  chrome.runtime.onMessage?.addListener((msg, sender, reply) => {
    if (msg?.to !== 'overlay' || sender.id !== chrome.runtime.id || sender.tab) return;
    if (import.meta.env.EVENT_PAGE) {
      if (msg.identify) {
        reply(msg.voiceKey && msg.voiceKey !== voiceKey ? null : documentId);
        return;
      }
      if (msg.documentId !== documentId) return;
      if (msg.request) {
        Promise.resolve().then(() => globalThis.__tinyGuide(msg.request)).then(reply, () => reply(null));
        return true;
      }
    }
    if (msg.release) {
      if (snapshot?.token === msg.token) release();
      reply(true);
      return;
    }
    if (document.hidden || !snapshot || snapshot.stale || snapshot.href !== location.href || snapshot.token !== msg.token) {
      reply(false);
      return;
    }
    // Audio frames and status updates travel independently. A late
    // "Finding…" from this same scan must not overwrite its final result.
    if (msg.sequence <= snapshot.sequence) {
      reply(true);
      return;
    }
    snapshot.sequence = msg.sequence;
    if (!overlay?.connected) {
      overlay?.destroy();
      overlay = mountOverlay(notify, msg.prefs, authorizeTool);
      overlay.focus(focusedField);
      watchMount();
    }
    const current = JSON.stringify(msg.prefs);
    if (current !== appearance) overlay.configure(msg.prefs);
    appearance = current;
    overlay.update(msg.state);
    shownToken = msg.token;
    deliveryError = false;
    if (msg.reveal) overlay.reveal();
    reply(true);
  });

  async function authorizeTool() {
    const href = location.href;
    if (snapshot?.stale || snapshot?.href !== href || document.hidden) return false;
    const reply = await chrome.runtime.sendMessage({ to: 'broker', op: 'authorizeTool', documentId, href });
    return reply?.ok && reply.result === true && !snapshot?.stale && snapshot?.href === href;
  }

  async function notify(action, value) {
    if (!snapshot) return;
    if (deliveryError && action === 'dismiss') {
      deliveryError = false;
      overlay.update({ message: '' });
      return;
    }
    if (['suggest','follow','previous','next','findOnPage'].includes(action) &&
        (snapshot.stale || snapshot.href !== location.href || snapshot.token !== shownToken)) return;
    const op = ['debug','disable'].includes(action) ? action : 'overlay';
    const href = location.href, token = shownToken;
    // A detached voice window can outlive an SPA route or a highlight.
    // Bind it to this interaction without storing a URL or page label.
    if (import.meta.env.EVENT_PAGE && action === 'talk') value = voiceKey = identifier();
    if (['dismiss','type','follow','previous','next','suggest','findOnPage'].includes(action)) voiceKey = null;
    try {
      const reply = await chrome.runtime.sendMessage({ to: 'broker', op, action, value, documentId, href });
      if (reply?.ok && reply.result === true) return;
    } catch { /* The extension may have restarted while this tab was open. */ }
    // Never replay a voice start or a navigation after a lost response.
    if (['type','talk'].includes(action) && overlay?.connected && href === location.href && token === shownToken) {
      deliveryError = true;
      overlay.update({ message: 'Tiny couldn’t confirm the command. Reopen Tiny from the extension icon and try again.',
        follow: '', pager: '' });
    }
  }

  // A client router can replace the app without replacing the document.
  // Invalidate immediately, even when the previous target (a shared header)
  // is still mounted. A normal tabs.onUpdated scan cancels the fallback.
  function routeChanged(event) {
    if (!snapshot || (snapshot.href === location.href && !event?.persisted && !snapshot.stale)) return;
    snapshot.stale = true;
    overlay?.resetTools();
    voiceKey = null;
    remove?.();
    forms.clear();
    stopWatching();
    reader.cancel();
    controls.reset();
    clearTimeout(routeTimer);
    if (!document.hidden) routeTimer = setTimeout(() => notify('route'), 80);
  }
  // Watch only the document root and its immediate children. Hydration can
  // remove the host repeatedly. Rate-limit repairs and recheck authorization.
  const mountWatch = new MutationObserver(() => {
    if (!overlay || overlay.connected || repairTimer) return;
    if (performance.now() - lastRepair > 3000) repairs = 0;
    if (repairs >= 4) return;
    repairTimer = setTimeout(() => {
      repairTimer = null;
      if (overlay && !overlay.connected && !document.hidden && snapshot?.href === location.href) {
        repairs++;
        lastRepair = performance.now();
        notify('restore');
      }
    }, Math.max(0, lastRepair + 500 - performance.now()));
  });
  function watchMount() {
    mountWatch.disconnect();
    mountWatch.observe(document, { childList: true });
    mountWatch.observe(document.documentElement, { childList: true });
  }
  function watchRoute() {
    clearTimeout(routeTimer);
    repairs = 0;
    if (routeEvents) return;
    routeEvents = new AbortController();
    const options = { signal: routeEvents.signal };
    window.navigation?.addEventListener('currententrychange', routeChanged, options);
    for (const name of ['popstate','hashchange','pageshow']) window.addEventListener(name, routeChanged, options);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) overlay?.resetTools();
      if (!document.hidden && snapshot?.href === location.href && !snapshot.stale) notify('restore');
      else routeChanged();
    }, options);
  }
  const controls = createControlIndex(() => {
    if (snapshot && snapshot.href !== location.href) routeChanged();
    else notify('controlsChanged');
  });
  let focusedField = '';
  const forms = createForms(label => {
    focusedField = label;
    overlay?.focus(label);
  });
  const reader = linkedReader();
  const scan = () => discover(document, { includeLinks: true });
  const sameItem = (a, b) => a.id === b.id && a.element === b.element &&
    a.label === b.label && a.name === b.name && a.href === b.href;
  const canOpen = item => !item.aliases?.length && !!item.href && !item.current && item.href !== location.href && !actionLink(item) &&
    (!!item.articleRoute || !!safeRoute(item.href, location.origin) ||
      validLink(item, new URL(item.href).pathname));

  // Infinite feeds can append a whole section without a tab event. Notify
  // the authorized controller once, with no text. A new capture rearms the watch.
  function watchStories() {
    if (updates || !chrome.runtime?.sendMessage) return;
    const story = 'article,[role="article"],h1,h2,h3,h4,[role="heading"],a[href],[itemprop~="headline"],article p';
    updates = new MutationObserver(changes => {
      if (document.hidden || !changes.some(change => [...change.addedNodes].some(node =>
        node.nodeType === Node.ELEMENT_NODE && (node.matches(story) || node.querySelector(story))))) return;
      stopWatching();
      notify('rescan');
    });
    updates.observe(document.documentElement, { childList: true, subtree: true });
  }
  function stopWatching() {
    updates?.disconnect();
    updates = null;
  }

  function release() {
    voiceKey = null;
    forms.destroy();
    unmask();
    clearTimeout(routeTimer);
    clearTimeout(repairTimer);
    repairTimer = null;
    deliveryError = false;
    routeEvents?.abort();
    routeEvents = null;
    mountWatch.disconnect();
    controls.reset();
    stopWatching();
    reader.cancel();
    remove?.();
    overlay?.destroy();
    overlay = snapshot = shownToken = null;
  }

  function unmask() {
    clearTimeout(maskTimer);
    mask = null;
    overlay?.mask(false);
  }

  function highlight(item, target, key) {
    voiceKey = null;
    const { element } = item;
    const control = !!target;
    remove?.();
    if (!control || controlBox(element).offscreen) {
      const anchor = getComputedStyle(element).display === 'contents' ? element.firstElementChild || element : element;
      anchor.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
    if (control) {
      const box = controlBox(element);
      if (box.reason || box.offscreen) return false;
    }
    const ring = document.createElement('div');
    ring.setAttribute('aria-hidden', 'true');
    ring.setAttribute('data-tiny-guide-highlight', '');
    ring.style.cssText = 'all: initial; position: fixed; pointer-events: none; z-index: 2147483647; box-sizing: border-box;' +
      'border: 3px solid #ffc23d; border-radius: 10px; background: #ffc23d12; box-shadow: 0 0 0 1px #392305a8,0 0 0 6px #ffc23d48,0 0 24px #ffae2566;';
    document.documentElement.append(ring);
    const events = new AbortController();
    outlined = { item, target, key, ring, until: performance.now() + 20000 };
    const timer = setTimeout(clear, 20000);
    function clear() {
      if (remove !== clear) return;
      clearTimeout(timer);
      events.abort();
      observer.disconnect();
      ring.remove();
      outlined = null;
      remove = null;
    }
    function position() {
      const r = control ? controlBox(element, !element.getClientRects().length) : element.getBoundingClientRect();
      if (!element.isConnected || !r.width || !r.height) return clear();
      Object.assign(ring.style, {
        left: r.left - 5 + 'px', top: r.top - 5 + 'px',
        width: r.width + 10 + 'px', height: r.height + 10 + 'px',
      });
    }
    const observer = new ResizeObserver(position);
    observer.observe(element);
    const options = { signal: events.signal, capture: true };
    for (let win = element.ownerDocument.defaultView; win; win = win.frameElement?.ownerDocument.defaultView) {
      win.addEventListener('scroll', position, options);
      win.addEventListener('resize', position, options);
      if (win.frameElement) observer.observe(win.frameElement);
    }
    window.addEventListener('pagehide', clear, options);
    window.addEventListener('keydown', e => { if (e.key === 'Escape') clear(); }, options);
    remove = clear;
    position();
    return !!remove;
  }

  function interact(request) {
    const live = outlined;
    // Consume this particular outline before running any site code. A
    // later result, even in the same scan, has a different action key.
    if (!live || !live.key || live.key !== request.key) return 'stale';
    const { item, target, ring, until } = live;
    const style = getComputedStyle(ring);
    const outline = ring.getBoundingClientRect();
    const visible = ring.isConnected && outline.width && outline.height && performance.now() < until &&
      style.visibility === 'visible' && style.opacity !== '0';
    remove();
    snapshot.highlighted = null;
    if (!visible || !item.element.isConnected) return 'stale';
    if (target && !controls.validate(target)) return 'stale';
    if (item.kind === 'field' || item.kind === 'heading') return item.kind;
    if (item.aliases?.length) return 'labels';
    if (item.caption) {
      if (target?.role === 'Filter') return 'filter';
      if (!target?.native) return target?.role === 'Link' ? 'link' : 'caption';
      // The control index rechecked the original node, its visible label
      // and the exact native destination. Only this explicit action can use it.
      const native = { element: item.element, name: item.name, ...target.native };
      return activate(native, canOpen(native), request.action === 'context', outline);
    }
    const current = scan().find(entry => sameItem(entry, item));
    if (!current) return 'stale';
    return activate(item, canOpen(current), request.action === 'context', outline);
  }

  return request => {
    if (request.op === 'cancelRead') {
      reader.cancel(request.job);
      return true;
    }
    if (request.op === 'release') {
      release();
      return true;
    }
    if (request.op === 'pauseIndex') {
      stopWatching();
      if (snapshot) snapshot.linkId = null;
      reader.cancel();
      return true;
    }
    if (request.op === 'clear') {
      remove?.();
      if (snapshot) snapshot.highlighted = null;
      return true;
    }
    if (request.op === 'unmask') {
      if (mask && mask === request.key) unmask();
      return true;
    }
    if (location.href !== request.href || document.hidden) return null;
    if (request.op === 'scan') {
      if (request.scanner && snapshot?.scanner === request.scanner && request.scanId <= snapshot.scanId) return null;
      if (snapshot && snapshot.href !== location.href && !snapshot.stale) routeChanged();
      watchRoute();
      forms.watch();
      const items = scan();
      const index = controls.scan(items, request.names);
      if (outlined && (snapshot?.scanner !== request.scanner ||
          !index.items.some(item => sameItem(item, outlined.item)))) remove?.();
      // An infinite feed can refresh the scan before the visitor confirms
      // a link. Carry the highlight only while the original node survives.
      const previous = !snapshot?.stale && snapshot?.scanner === request.scanner && snapshot?.highlighted;
      const highlighted = previous && index.items.some(item => sameItem(item, previous.item) && canOpen(item))
        ? previous : null;
      if (previous && !highlighted) remove?.();
      snapshot = { token: request.token, href: location.href, items, targets: index.targets, sequence: 0,
        scanner: request.scanner, scanId: request.scanId, highlighted };
      const projected = index.items.map(item => ({
        id: item.id, name: item.name, kind: item.kind, label: item.label,
        caption: !!item.caption, toolbar: !!item.toolbar, native: !!index.targets.get(item.id)?.native,
        aliases: item.aliases, offscreen: item.offscreen,
        current: !!item.current, canOpen: canOpen(item), section: item.section,
      }));
      return request.controlReport ? { items: projected, controls: index.report, webmcp: !!modelContext() } : projected;
    }
    if (!snapshot || snapshot.stale || snapshot.token !== request.token || snapshot.href !== location.href) return null;
    if (request.op === 'offerTool' && typeof request.text === 'string') {
      return overlay?.offerTool(request.text, request.voice, request.handsFree, request.interpret) ?? false;
    }
    if (request.op === 'toolDecision') return overlay?.toolDecision(request) ?? null;
    if (request.op === 'toolReply') return overlay?.toolReply(request) ?? false;
    if (request.op === 'tabReady') {
      remove?.();
      snapshot.highlighted = null;
      return true;
    }
    if (request.op === 'interact' && ['click', 'context'].includes(request.action)) return interact(request);
    if (request.op === 'fields') {
      remove?.();
      snapshot.highlighted = null;
      return forms.list();
    }
    if (request.op === 'focusField' || request.op === 'fillField') return forms.act(request);
    if (request.op === 'scroll') {
      const element = outlined?.item.element;
      remove?.();
      snapshot.highlighted = null;
      return scrollPage(request.direction, element);
    }
    if (request.op === 'mask' && request.key && !mask && overlay?.connected) {
      remove?.();
      forms.clear();
      snapshot.highlighted = null;
      mask = request.key;
      overlay.mask(true);
      // Restore even if a background page goes away mid-capture. A hidden
      // document may stop receiving animation frames, so bound the wait.
      maskTimer = setTimeout(unmask, 5000);
      return new Promise(resolve => {
        const timeout = setTimeout(() => resolve(false), 1200);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          clearTimeout(timeout);
          resolve(mask === request.key && !document.hidden);
        }));
      });
    }
    if (request.op === 'captureReady') return !!mask && mask === request.key && overlay?.connected;
    if (request.op === 'content') {
      watchStories();
      snapshot.linkId = request.linkId || null;
      return pageSnapshot(snapshot.items, !!snapshot.linkId);
    }
    if (request.op === 'readLink') {
      if (!snapshot.linkId || request.linkId !== snapshot.linkId) return { skipped: true };
      return reader.read(snapshot.items, request);
    }
    if (request.op === 'openIndexed' && eligiblePath(request.path, location.origin)) {
      location.assign(new URL(request.path, location.origin).href);
      return true;
    }
    if (request.op === 'visit') {
      const url = new URL(request.path, location.origin);
      if (safeRoute(url.href, location.origin) !== request.path || !request.path) return null;
      location.assign(url.href);
      return true;
    }
    const target = snapshot.targets.get(request.id);
    if (request.op === 'highlight') snapshot.highlighted = null;
    if (target) {
      if (!controls.validate(target) || request.op === 'follow' && target.item.aliases.length) return null;
      if (target.item.caption) {
        return request.op === 'highlight' && highlight(target.item, target, request.key);
      }
    }
    const old = snapshot.items.find(it => it.id === request.id);
    const item = old && scan().find(it => sameItem(it, old));
    if (!item || (!target && !['article','heading'].includes(item.kind))) return null;
    if (request.op === 'highlight') {
      const shown = highlight(target?.item || item, target, request.key);
      if (shown && canOpen(item)) snapshot.highlighted = { token: request.token, item };
      return shown;
    }
    if (request.op === 'follow' && canOpen(item)) {
      if (request.highlightToken && (snapshot.highlighted?.token !== request.highlightToken ||
          !sameItem(item, snapshot.highlighted.item))) return null;
      // Only a validated link URL. Never invoke arbitrary application handlers.
      location.assign(item.href);
      return true;
    }
    return null;
  };
}

globalThis.__tinyGuide ??= install();
