// Inputs are mixed to mono by Web Audio. Integrate across fractional sample
// boundaries to keep the 16 kHz output clock accurate even at 44.1 kHz.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.remaining = this.ratio;
    this.sum = 0;
    this.chunk = new Float32Array(640);
    this.used = 0;
    this.finished = false;
    this.port.onmessage = () => {
      this.finished = true;
      if (this.used) this.flush();
      this.port.postMessage(null);
    };
  }
  flush() {
    const samples = this.chunk.subarray(0, this.used);
    this.port.postMessage(samples, [samples.buffer]);
    this.chunk = new Float32Array(640);
    this.used = 0;
  }
  process(inputs) {
    if (this.finished) return false;
    const data = inputs[0][0];
    if (!data) return true;
    for (let i = 0; i < data.length; i++) {
      let fraction = 1;
      while (fraction > 0) {
        const take = Math.min(fraction, this.remaining);
        this.sum += data[i] * take;
        this.remaining -= take;
        fraction -= take;
        if (this.remaining < 1e-8) {
          this.chunk[this.used++] = Math.max(-1, Math.min(1, this.sum / this.ratio));
          this.remaining = this.ratio;
          this.sum = 0;
          if (this.used === this.chunk.length) this.flush();
        }
      }
    }
    return true;
  }
}
registerProcessor('capture', Capture);
