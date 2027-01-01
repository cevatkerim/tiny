import { send } from './bridge.js';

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
    this.skipped = new Set();
    this.blocked = 0;
    this.attempted = new Set();
    this.message = '';
    this.stopped = false;
  }

  update(page, links, allowed) {
    this.page = page;
    this.links = links;
    this.allowed = allowed;
    if (!allowed) this.cancelRead();
    this.schedule();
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
    if (this.job) this.skipped.add(this.reading);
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
        !this.allowed || this.attempted.size >= this.limit || document.hidden) return;
    const link = this.links.find(({ path }) => !this.attempted.has(path) && !this.index.records.get(path)?.body);
    if (!link) return;
    const { path, id } = link;
    const job = this.job = crypto.randomUUID();
    this.reading = path;
    this.attempted.add(path);
    try {
      // Link discovery has already applied the hard exclusions. Model
      // uncertainty or failure can only remove an eligible destination.
      if (!await this.index.mayRead(this, link)) {
        this.skipped.add(path);
        this.blocked++;
        return;
      }
      if (job !== this.job || this.linkId !== this.index.linkId || document.hidden) return;
      if (!this.links.some(l => l.path === path && l.id === id && l.title === link.title)) {
        this.skipped.add(path);
        return;
      }
      const page = this.page;
      const result = await send(page, 'readLink', { path, id, job, linkId: this.linkId });
      if (job !== this.job) return;
      if (!result) {
        // If a concurrent scan replaced the token, try the new snapshot.
        if (this.page !== page) this.attempted.delete(path);
        else this.skipped.add(path);
        return;
      }
      if (result.limited) {
        this.message = 'Paused by site';
        return;
      }
      if (result.texts?.length && this.links.some(l => l.path === path && l.id === id)) {
        await this.index.addLinked(this, link, result.texts);
      }
      if (!this.index.records.get(path)?.body) this.skipped.add(path);
    } catch {
      if (job === this.job) this.skipped.add(path);
    } finally {
      if (job === this.job) {
        this.job = null;
        this.index.notify();
        this.schedule();
      }
    }
  }
}
