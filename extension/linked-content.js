// Runs in the authorized tab's isolated world. No new host permissions.
// The controller supplies a snapshot ID, never a free-form URL to fetch.
import { actionLink, eligiblePath, eligibleSource, linkedPages, skippedLinks, validLink } from '../engine/page-links.js';
import { pagePassages } from '../engine/page-content.js';
import { articleContent } from '../engine/article-content.js';

const byteLimit = 8 * 1024 * 1024;
const robots = /\b(?:noindex|nosnippet|noarchive|none)\b/i;

function allowsIndex() {
  return eligibleSource(location.href) &&
    ![...document.querySelectorAll('meta[name="robots" i]')].some(meta => robots.test(meta.content));
}

export function pageSnapshot(items, prefetch) {
  if (!allowsIndex()) return {
    documents: [], links: [], allowed: false,
    audit: prefetch ? [{
      title: 'Current page', path: '', status: 'skipped', stage: 'rules',
      reason: eligibleSource(location.href) ? 'This site asks not to index the page.' : 'The current URL is not a public page.',
    }] : [],
  };
  const documents = articleContent(items);
  const byId = new Map(items.map(item => [item.id, item]));
  // An unsafe card can still be highlighted here, but must never become
  // a saved destination that bypasses the anchor checks on a later page.
  for (const doc of documents) {
    if (!doc.body && doc.path && (!eligiblePath(doc.path, location.origin) || actionLink(byId.get(doc.id)))) {
      doc.path = null;
      doc.texts = [doc.title];
    }
  }
  const links = prefetch ? linkedPages(items) : [];
  // A rendered support page can be an ordinary main with lists, sections
  // and a heading, with no article markup at all.
  const primary = items.find(i => i.kind === 'heading' && i.element.matches('h1,[aria-level="1"]'));
  if (primary && !primary.element.closest('article,[role="article"]') &&
      !documents.some(doc => !doc.body) && !document.querySelector('article,[role="article"]')) {
    const texts = pagePassages(document, primary.name);
    if (texts.length) documents.splice(0, documents.length, {
      id: primary.id, title: primary.name, path: location.pathname, body: true, kind: 'page', texts,
    });
  }
  return { documents, links, allowed: true, audit: prefetch ? skippedLinks(items, links) : [] };
}

async function html(response) {
  const { headers, body } = response;
  let reason;
  if (response.status !== 200) reason = 'The site returned HTTP ' + response.status + '.';
  else if (!body) reason = 'The response had no body.';
  else if (!/^text\/html(?:\s*;|$)/i.test(headers.get('content-type') || '')) reason = 'The response was not HTML.';
  else if (headers.has('content-disposition')) reason = 'The response included a file disposition.';
  else if (Number(headers.get('content-length')) > byteLimit) reason = 'The response exceeded the 8 MiB limit.';
  else if (robots.test(headers.get('x-robots-tag'))) reason = 'The site asked not to index this page.';
  else if (/\b(?:private|no-store)\b/i.test(headers.get('cache-control'))) reason = 'The site marked this page private or no-store.';
  if (reason) {
    await body?.cancel();
    return { reason };
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return { source: text + decoder.decode() };
    bytes += value.byteLength;
    if (bytes > byteLimit) {
      await reader.cancel();
      return { reason: 'The response exceeded the 8 MiB limit.' };
    }
    text += decoder.decode(value, { stream: true });
  }
}

// One outstanding same-origin read per document. No open tab, cookies,
// referrer, redirects or recursive traversal of the fetched document.
export function linkedReader() {
  let current;
  function cancel(job) {
    if (!current || (job && current.job !== job)) return;
    current.controller.abort();
    current = null;
  }
  window.addEventListener('pagehide', () => cancel());
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });

  async function read(items, { id, path, job, href }) {
    const item = items.find(i => i.id === id);
    if (!item || !job || current || !allowsIndex() || !validLink(item, path)) {
      return { skipped: true, stage: 'rules', reason: 'The page or link no longer passes the safety checks.' };
    }
    // A site may link to the same destination as both "Details" and
    // "Order now". Discovery can omit the second link or de-duplicate it.
    for (const other of document.links) {
      if (other.href === item.href && other !== item.element.closest('a[href]') &&
          actionLink({ element: other, href: other.href, name: other.textContent })) {
        return { skipped: true, stage: 'rules', action: true, reason: 'Another link to this page looks like an action.' };
      }
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    current = { job, controller };
    try {
      const url = new URL(path, location.origin);
      const response = await fetch(url.href, {
        method: 'GET', mode: 'same-origin', credentials: 'omit', redirect: 'error',
        referrerPolicy: 'no-referrer', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'text/html' },
      });
      if ([429, 503].includes(response.status)) {
        return { limited: true, reason: 'The site returned HTTP ' + response.status + '. Background reads paused.' };
      }
      if (response.redirected || response.url !== url.href) return { skipped: true, reason: 'Redirects are blocked.' };
      const { source, reason } = await html(response);
      if (reason) return { skipped: true, reason };
      if (controller.signal.aborted || document.hidden || location.href !== href || !validLink(item, path)) {
        return { skipped: true, stage: 'rules', reason: 'The page or link changed during the read.' };
      }
      const texts = pagePassages(source, item.name);
      return texts.length ? { texts } : { skipped: true, reason: 'No eligible public text was found.' };
    } catch {
      const reason = controller.signal.aborted ? 'The read timed out or was cancelled.' : 'The read failed or a redirect was blocked.';
      return { skipped: true, reason };
    } finally {
      clearTimeout(timeout);
      if (current?.controller === controller) current = null;
      controller.abort();
    }
  }
  return { cancel, read };
}
