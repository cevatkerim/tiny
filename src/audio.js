export const asset = name => window.tinyAssets?.[name] || '/' + name;

export function microphone(id) {
  const constraints = { channelCount: 1, echoCancellation: true };
  if (id) constraints.deviceId = { exact: id };
  return navigator.mediaDevices.getUserMedia({ audio: constraints });
}

export class Capture {
  constructor({ onAudio, onEnd, onError }) {
    this.onAudio = onAudio;
    this.onEnd = onEnd;
    this.onError = onError;
    this.context = new AudioContext();
  }

  async prepare(sample, deviceId, workletUrl = asset('capture.js')) {
    this.sample = sample;
    const context = this.context;
    // Resume inside the user gesture, before any permission prompt or fetch.
    await context.resume();
    if (this.closed) return;
    if (!context.audioWorklet) throw new Error('AudioWorklet is unavailable. Use HTTPS or localhost in a recent browser.');
    await context.audioWorklet.addModule(workletUrl);
    if (this.closed) return;
    if (sample) {
      const response = await fetch(asset('sample.wav'));
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      if (this.closed) return;
      this.source = context.createBufferSource();
      this.source.buffer = buffer;
      this.source.onended = this.onEnd;
    } else {
      this.stream = await microphone(deviceId);
      if (this.closed) {
        this.releaseTracks();
        return;
      }
      this.stream.getAudioTracks()[0].onended = () => this.onError('Microphone disconnected.');
      this.source = context.createMediaStreamSource(this.stream);
    }
    this.node = new AudioWorkletNode(context, 'capture', {
      channelCount: 1, channelCountMode: 'explicit', numberOfOutputs: 1,
    });
    this.node.onprocessorerror = () => this.onError('Audio capture was interrupted.');
    this.node.port.onmessage = ({ data }) => {
      if (data === null) this.flushed?.();
      else if (!this.closed) this.onAudio(data);
    };
  }

  start() {
    this.source.connect(this.node);
    this.node.connect(this.context.destination); // Silent output keeps processing active.
    if (this.sample) {
      this.source.connect(this.context.destination);
      this.source.start();
    }
  }

  async pause(paused) {
    for (const track of this.stream?.getTracks() ?? []) track.enabled = !paused;
    if (paused) await this.context.suspend();
    else await this.context.resume();
  }

  releaseTracks() {
    for (const track of this.stream?.getTracks() ?? []) track.stop();
  }

  async finish() {
    this.releaseTracks();
    this.source.disconnect();
    this.source.onended = null;
    // A suspended worklet must run again to deliver the final partial buffer.
    if (this.context.state === 'suspended') this.context.resume().catch(() => {});
    await new Promise(resolve => {
      const timeout = setTimeout(resolve, 500);
      this.flushed = () => { clearTimeout(timeout); resolve(); };
      this.node.port.postMessage('flush');
    });
    this.close();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.releaseTracks();
    if (this.source) this.source.onended = null;
    this.node?.port.close();
    this.context.close().catch(() => {});
  }
}
