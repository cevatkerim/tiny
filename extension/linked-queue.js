import { inactive, send } from './bridge.js';
import { auditTitle, eligiblePath } from '../engine/page-links.js';
import { actionThreshold } from '../engine/prefetch.js';

export const batchSize = 20;
const delay = 600;

// The queue belongs to one open document. Scans refresh the snapshot token
// and live anchors without restarting reads, even while the user is speaking.
export class LinkedQueue {
  constructor(index, page) {
    this.index = index;
    this.linkId = index.linkId;
    this.page = page;
    this.links = [];
    this.limit = batchSize;
    this.decisions = new Map();
    this.exclusions = [];
    this.skipped = new Set();
    this.blocked = 0;
    this.attempted = new Set();
    this.message = '';
    this.stopped = false;
  }

  update(page, links, allowed, exclusions = []) {
    this.exclusions = exclusions;
    this.page = page;
    this.links = links;
    this.allowed = allowed;
    if (!allowed) this.cancelRead();
    this.schedule();
  }

  // Build a fresh, serializable view for this page only. Nothing here is
  // written to the session index, which stores embeddings separately.
  get audit() {
    let places = this.limit - this.attempted.size;
    const rows = this.links.map(({ title, path }) => {
      const row = { title: auditTitle(title), path: eligiblePath(path, this.index.origin) &&
        !/\b(?:bearer|sk-or-|authorization|session|signature|secret|token)/i.test(path) ? path : '' };
      const decision = this.decisions.get(path);
      if (this.index.records.get(path)?.body && decision?.status !== 'read') {
        return { ...row, status: 'cached', stage: 'queue', reason: 'Already indexed for this site. No new request.' };
      }
      if (decision) return { ...row, ...decision };
      if (this.message) return { ...row, status: 'deferred', stage: 'queue', reason: 'Reads are paused by the site.' };
      return places-- > 0
        ? { ...row, status: 'queued', stage: 'queue', reason: 'Waiting for the local action check.' }
        : { ...row, status: 'deferred', stage: 'queue', reason: 'Outside the current batch. Select the next batch to check it.' };
    });
    return rows.concat(this.exclusions.map(row => ({ ...row })));
  }

  get status() {
    const { records } = this.index;
    const available = this.links.filter(link => records.get(link.path)?.body).length;
    const skipped = this.links.filter(link => !records.get(link.path)?.body && this.skipped.has(link.path)).length;
    const remaining = this.links.length - available - skipped;
    const pending = Math.max(0, Math.min(remaining, this.limit - this.attempted.size + (this.job ? 1 : 0)));
    return {
      available, skipped, blocked: this.blocked, pending, total: available + skipped + pending,
      remaining: remaining - pending, more: Math.min(batchSize, remaining - pending),
      message: !this.allowed ? 'Unavailable on this page' : this.message,
    };
  }

  more() {
    this.limit += batchSize;
    this.schedule();
    this.index.notify();
  }

  cancelRead() {
    if (this.job) send(this.page, 'cancelRead', { job: this.job }).catch(() => {});
    if (this.job) {
      this.skipped.add(this.reading);
      this.decisions.set(this.reading, { status: 'skipped', stage: 'queue', reason: 'The read was cancelled.' });
    }
    this.job = null;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.cancelRead();
  }

  schedule() {
    if (this.stopped || this.message || this.job || this.timer || !this.allowed || !this.status.pending) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.next();
    }, delay);
  }

  async next() {
    if (this.stopped || this.job || this.message || !this.linkId || this.index.linkId !== this.linkId ||
        !this.allowed || this.attempted.size >= this.limit || inactive()) return;
    const link = this.links.find(({ path }) => !this.attempted.has(path) && !this.index.records.get(path)?.body);
    if (!link) return;
    const { path, id } = link;
    const job = this.job = crypto.randomUUID();
    this.reading = path;
    this.attempted.add(path);
    let evidence, stage = 'model';
    const record = (status, reason, action = false) => {
      if (job !== this.job) return;
      if (status === 'skipped') this.skipped.add(path);
      if (action) this.blocked++;
      this.decisions.set(path, { status, stage, reason, ...evidence, ...(action && { action }) });
      if (status === 'checking') this.index.notify();
    };
    try {
      record('checking', 'Comparing the label with action examples on this device.');
      const allowed = await this.index.mayRead(this, link, result => { evidence = result; });
      if (job !== this.job) return;
      if (!allowed) {
        if (evidence?.score >= actionThreshold) {
          record('skipped', 'The closest action example reached the safety threshold.', true);
        } else if (evidence === null) {
          record('skipped', 'MiniLM returned an invalid embedding. No request sent.');
        } else {
          stage = 'queue';
          record('skipped', 'Permission to read this link could not be verified.');
        }
        return;
      }
      stage = 'rules';
      if (this.linkId !== this.index.linkId || inactive()) {
        record('skipped', 'The tab is no longer active or permission changed.');
        return;
      }
      if (!this.links.some(l => l.path === path && l.id === id && l.title === link.title)) {
        record('skipped', 'The link changed after the local check.');
        return;
      }
      stage = 'fetch';
      record('checking', 'The local check passed. Reading the page without cookies.');
      const page = this.page;
      const result = await send(page, 'readLink', { path, id, job, linkId: this.linkId });
      if (job !== this.job) return;
      if (!result) {
        // If a concurrent scan replaced the token, try the new snapshot.
        if (this.page !== page) {
          this.attempted.delete(path);
          this.decisions.delete(path);
        } else record('skipped', 'The page is no longer available.');
        return;
      }
      if (result.limited) {
        this.message = 'Paused by site';
        record('skipped', result.reason || 'The site paused background reads.');
        return;
      }
      if (result.skipped || !result.texts?.length) {
        if (result.stage === 'rules') stage = 'rules';
        record('skipped', result.reason || 'This page could not be read safely.', result.action === true);
        return;
      }
      if (this.links.some(l => l.path === path && l.id === id)) {
        await this.index.addLinked(this, link, result.texts);
      }
      if (this.index.records.get(path)?.body) record('read', 'Public text was read and indexed on this device.');
      else record('skipped', 'The page changed or its text could not be indexed.');
    } catch {
      record('skipped', stage === 'model' ? 'The local safety check failed. No request sent.' :
        'The page could not be read or indexed.');
    } finally {
      if (job === this.job) {
        this.job = null;
        this.index.notify();
        this.schedule();
      }
    }
  }
}
