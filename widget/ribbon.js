// A small, static signature when idle. Live strands use recent mic levels
// so a consonant produces a short peak and a pause settles back to a line.
export function ribbon(canvas, gold = false) {
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const levels = new Float32Array(24);
  let frame, mode = 'off', amplitude = 0, last = 0;

  function draw(time) {
    if (mode === 'off') return;
    if (time - last > 30 || !frame) {
      last = time;
      const idle = mode === 'idle';
      const waiting = mode === 'waiting';
      const w = canvas.width, h = canvas.height;
      const t = reduced.matches || idle ? .4 : time / 650;
      amplitude += (levels[0] - amplitude) * (levels[0] > amplitude ? .55 : .18);
      const gradient = ctx.createLinearGradient(0, 0, w, 0);
      gradient.addColorStop(0, gold ? '#ffc23d00' : '#25d6ff00');
      gradient.addColorStop(.14, gold ? '#f69c18' : '#4ceaff');
      gradient.addColorStop(.37, gold ? '#ffca50' : '#7ea2ff');
      gradient.addColorStop(.58, gold ? '#ffd982' : '#ba86ff');
      gradient.addColorStop(.82, gold ? '#f0a726' : '#ff82d9');
      gradient.addColorStop(1, gold ? '#ffab2000' : '#e860fd00');
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = gradient;
      ctx.globalCompositeOperation = 'lighter';
      for (let strand = -5; strand <= 5; strand++) {
        const d = strand / 5;
        ctx.beginPath();
        for (let i = 0; i <= 144; i++) {
          const x = i / 144;
          const history = levels[Math.floor(Math.abs(.5 - x) * 44)];
          const energy = idle ? .94 : waiting ? .52 : Math.min(1.1, .39 + amplitude * .85 + history * .55);
          const edge = Math.sin(Math.PI * x) ** 1.4;
          const swell = .74 + Math.cos(x * 13 + t * 1.6) * .26;
          const a = Math.sin(x * 18 - t * 2.4 + d * 1.55);
          const b = Math.cos(x * 28 + t * 2.1 - d * 1.85);
          const y = edge * swell * energy * (.64 * a + .36 * b);
          ctx.lineTo(x * w, h * (.5 + .45 * y));
        }
        ctx.lineWidth = strand ? 1.8 : 3.6;
        ctx.globalAlpha = strand ? .24 : .96;
        ctx.stroke();
      }
    }
    if (mode !== 'idle' && !reduced.matches) frame = requestAnimationFrame(draw);
  }

  return {
    setMode(next) {
      cancelAnimationFrame(frame);
      frame = undefined;
      mode = next;
      levels.fill(0);
      amplitude = 0;
      if (mode === 'off') return;
      canvas.width = mode === 'idle' ? 196 : 660;
      canvas.height = mode === 'idle' ? 90 : 82;
      draw(performance.now());
    },
    level(value) {
      levels.copyWithin(1, 0, levels.length - 1);
      levels[0] = value;
      if (reduced.matches) draw(performance.now());
    },
  };
}
