// Playwright evaluates this function in the document that owns audio capture.
export function fixtureMic(direct) {
  async function getUserMedia() {
    const ctx = new AudioContext();
    await ctx.resume();
    const buffer = await ctx.decodeAudioData(await (await fetch('/fixture.wav')).arrayBuffer());
    // Headless WPE can emit silence on a MediaStream loopback. Feed the
    // same audio buffer directly to the real AudioWorklet in that case.
    if (direct) {
      AudioContext.prototype.createMediaStreamSource = function () {
        const input = this.createBufferSource();
        input.buffer = buffer;
        input.start(this.currentTime + 0.4);
        return input;
      };
      await ctx.close();
      return { getAudioTracks: () => [{}], getTracks: () => [] };
    }
    const dst = ctx.createMediaStreamDestination(), source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(dst);
    source.start(ctx.currentTime + 0.4);
    return dst.stream;
  }
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia } });
}
