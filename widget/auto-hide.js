import css from './auto-hide.css?inline';

// Only the bar and feedback move. The highlight, Debug and settings dialog
// stay in their own layers and keep their original positioning and focus.
export function setupAutoHide(root, signal) {
  const { host } = root;
  const bar = root.querySelector('.bar');
  const feedback = root.querySelector('.feedback');
  const talk = bar.querySelector('.talk');
  const style = document.createElement('style');
  style.textContent = css;
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'handle';
  handle.hidden = true;
  handle.title = 'Show voice controls (Alt+Shift+S)';
  handle.setAttribute('aria-label', 'Show voice controls');
  handle.setAttribute('aria-keyshortcuts', 'Alt+Shift+S');
  root.append(style);
  bar.after(handle);

  const modal = () => root.querySelector('dialog[open]') || document.querySelector('dialog:modal');
  let frame, hover, scrollGuard = 0;
  function cancelHover() {
    clearTimeout(hover);
    hover = undefined;
  }
  function minimize(event) {
    if (!handle.hidden || !event.isTrusted || event.composedPath().includes(host)) return;
    if (event.type === 'scroll' && (frame || performance.now() < scrollGuard)) return;
    if (bar.dataset.state !== 'idle' || modal()) return;
    host.setAttribute('data-minimized', '');
    bar.inert = feedback.inert = true;
    handle.hidden = false;
  }

  // Called before a highlight scrolls into view. Its scroll events, including
  // those from nested containers, are delivered before the next paint.
  function reveal() {
    cancelHover();
    if (!handle.hidden) {
      host.removeAttribute('data-minimized');
      bar.inert = feedback.inert = false;
      handle.hidden = true;
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { frame = 0; });
  }
  function focusBar() {
    reveal();
    talk.focus({ preventScroll: true });
  }
  function keydown(event) {
    if (!event.isTrusted || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey) return;
    if (event.altKey && event.shiftKey && event.code === 'KeyS') {
      if (bar.dataset.state !== 'idle' || modal()) return;
      event.preventDefault();
      focusBar();
    } else if (!event.altKey && event.key.length === 1) minimize(event);
  }
  function pointermove(event) {
    if (handle.hidden || event.pointerType !== 'mouse') return;
    if (event.clientY < innerHeight - 80 || event.buttons) return cancelHover();
    const rect = handle.getBoundingClientRect();
    const near = event.clientY >= rect.bottom - 34 &&
      Math.abs(event.clientX - (rect.left + rect.width / 2)) <= 100;
    if (!near) cancelHover();
    else if (!hover) {
      // Allow a click to land on the handle before moving anything beneath it.
      hover = setTimeout(reveal, 100);
    }
  }

  // Keep the handle in the tab order only while minimized. Pointer activation
  // waits for click so a touch cannot start the microphone underneath.
  handle.addEventListener('pointerdown', event => {
    cancelHover();
    event.preventDefault();
  }, { signal });
  handle.addEventListener('click', reveal, { signal });
  handle.addEventListener('focus', focusBar, { signal });
  const capture = { signal, capture: true, passive: true };
  // Wheel and touch scrolling can spill into the page after a dialog closes
  // or a list of suggestions reaches its edge. Honor the gesture's origin.
  for (const type of ['wheel', 'touchmove']) {
    window.addEventListener(type, event => {
      if (!handle.hidden) return;
      scrollGuard = event.composedPath().includes(host) || modal() ? performance.now() + 160 : 0;
    }, capture);
  }
  for (const type of ['scroll', 'pointerdown', 'click', 'focusin', 'input']) {
    window.addEventListener(type, minimize, capture);
  }
  window.addEventListener('pointermove', pointermove, capture);
  window.addEventListener('keydown', keydown, { signal });
  window.addEventListener('pageshow', reveal, { signal });
  window.addEventListener('popstate', reveal, { signal });
  const observer = new MutationObserver(() => {
    if (!handle.hidden && bar.dataset.state !== 'idle') reveal();
  });
  observer.observe(bar, { attributes: true, attributeFilter: ['data-state'] });
  signal.addEventListener('abort', () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    cancelHover();
    host.removeAttribute('data-minimized');
    bar.inert = feedback.inert = false;
    handle.remove();
    style.remove();
  }, { once: true });
  reveal();
  return reveal;
}
