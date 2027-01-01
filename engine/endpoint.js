// The worklet delivers 40 ms frames of mono 16 kHz PCM. Count samples, not
// timer ticks, so a busy UI thread doesn't turn speech into a false pause.
const sampleRate = 16000;
export const silenceDelay = Object.freeze({ min: 120, max: 2000, step: 40, defaultMs: 920 });

export function normalizeSilenceMs(value) {
  const { min, max, step, defaultMs } = silenceDelay;
  if (!Number.isFinite(value)) return defaultMs;
  return Math.min(max, Math.max(min, Math.round(value / step) * step));
}

export class Endpoint {
  floor = 0.002;
  quiet = 0;
  loud = 0;
  stable = 0;
  text = '';
  samples = 0;
  origin = Infinity;
  lastSpeech = null;

  constructor(silenceMs) {
    this.silenceMs = normalizeSilenceMs(silenceMs);
  }

  // Filling in a form or dictating includes longer pauses for thought.
  wait(ms) { this.silenceMs = Math.max(this.silenceMs, ms); }

  update(text) {
    text = text.trim();
    if (text === this.text) return false;
    this.text = text;
    this.stable = 0;
    return true;
  }

  speechEndAt(stoppedAt) {
    if (this.lastSpeech === null) return null;
    // The final partial frame can arrive after a manual stop.
    return Math.min(stoppedAt, this.origin + this.lastSpeech * 1000 / sampleRate);
  }

  push(samples, receivedAt = performance.now()) {
    this.samples += samples.length;
    // A worklet message arrives at or after the frame's end. Keep the
    // least delayed estimate of the first frame's start on the UI clock.
    this.origin = Math.min(this.origin, receivedAt - this.samples * 1000 / sampleRate);
    let power = 0;
    for (const sample of samples) power += sample * sample;
    const rms = Math.sqrt(power / samples.length);
    // Follow the quiet background faster than speech peaks. Allow a single
    // loud frame (a click) without restarting the pause countdown.
    const rise = this.text ? 0.003 : 0.02;
    this.floor += (rms - this.floor) * (rms < this.floor ? 0.35 : rise);
    const threshold = Math.min(0.035, Math.max(0.004, this.floor * 2.2));
    if (rms > threshold) {
      if (++this.loud >= 2) {
        this.quiet = 0;
        this.lastSpeech = this.samples;
      }
    } else {
      this.loud = 0;
      this.quiet += samples.length;
    }
    this.stable += samples.length;
    return {
      level: Math.min(1, rms * 8),
      // Require a real draft. Give late text revisions a moment to settle.
      done: !!this.text && !this.loud && this.quiet >= this.silenceMs * sampleRate / 1000 &&
        this.stable >= 0.2 * sampleRate,
    };
  }
}
