// The worklet delivers 40 ms frames of mono 16 kHz PCM. Count samples, not
// timer ticks, so a busy UI thread doesn't turn speech into a false pause.
export class Endpoint {
  floor = 0.002;
  quiet = 0;
  loud = 0;
  stable = 0;
  text = '';

  update(text) {
    if (text === this.text) return false;
    this.text = text;
    this.stable = 0;
    return true;
  }

  push(samples) {
    let power = 0;
    for (const sample of samples) power += sample * sample;
    const rms = Math.sqrt(power / samples.length);
    // Follow the quiet background faster than speech peaks. Allow a single
    // loud frame (a click) without restarting the pause countdown.
    const rise = this.text ? 0.003 : 0.02;
    this.floor += (rms - this.floor) * (rms < this.floor ? 0.35 : rise);
    const threshold = Math.min(0.035, Math.max(0.004, this.floor * 2.2));
    if (rms > threshold) {
      if (++this.loud >= 2) this.quiet = 0;
    } else {
      this.loud = 0;
      this.quiet += samples.length;
    }
    this.stable += samples.length;
    return {
      level: Math.min(1, rms * 8),
      // Require a real draft. Give late text revisions a moment to settle.
      done: !!this.text && !this.loud && this.quiet >= 0.9 * 16000 && this.stable >= 0.2 * 16000,
    };
  }
}
