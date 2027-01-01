// The first audio message arrives at the end of a 16 kHz PCM chunk. Use
// that chunk's duration to estimate the beginning of the audio timeline.
export class TranscriptTiming {
  audio(sampleCount, now = performance.now()) {
    this.firstFrame ??= now - sampleCount / 16;
  }

  pause(paused, now = performance.now()) {
    if (paused) {
      this.pausedAt = now;
    } else if (this.pausedAt != null) {
      // TinyASR timestamps advance only when we supply more audio.
      if (this.firstFrame != null) this.firstFrame += now - this.pausedAt;
      this.pausedAt = undefined;
    }
  }

  draft(words, now = performance.now()) {
    if (this.draftMs != null || this.firstFrame == null) return;
    const word = words.find(w => w.text.trim());
    if (!Number.isFinite(word?.start)) return;
    const speechStart = this.firstFrame + word.start * 1000;
    this.draftMs = Math.max(0, (this.pausedAt ?? now) - speechStart);
  }

  stop(now = performance.now()) {
    this.stopRequested = now;
  }

  finish(now = performance.now()) {
    this.finalMs = now - this.stopRequested;
  }
}

export function duration(ms, estimated = false) {
  if (!Number.isFinite(ms)) return '—';
  const step = estimated ? 100 : 10;
  if (ms < step) return '<' + step + ' ms';
  const rounded = Math.round(ms / step) * step;
  const value = rounded < 1000 ? rounded + ' ms' : (rounded / 1000).toFixed(1) + ' s';
  return (estimated ? '≈ ' : '') + value;
}

export function mountTiming(panel, icon) {
  const row = document.createElement('div');
  row.id = 'asr-timing';
  row.hidden = true;
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Transcription timing');
  row.innerHTML = `
    <span title="Estimated time from the first word’s start to the first live draft, excluding pauses.">
      First draft <strong id="draft-time"></strong>
    </span>
    <span title="Time from pressing Stop or reaching the end of the sample until TinyASR finishes.">
      Stop to final <strong id="final-time"></strong>
    </span>`;
  row.firstElementChild.prepend(icon);
  panel.append(row);
  const draft = row.querySelector('#draft-time');
  const final = row.querySelector('#final-time');
  return timing => {
    row.hidden = !timing;
    draft.textContent = duration(timing?.draftMs, true);
    final.parentElement.hidden = timing?.stopRequested == null;
    final.textContent = timing?.finalMs == null ? '…' : duration(timing.finalMs);
  };
}
