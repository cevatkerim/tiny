// Fixed envelope for the idle illustration. Recording replaces this with the
// most recent RMS levels, one rounded bar per 40 ms of microphone audio.
const peaks = [
  [.08, .11, .018], [.135, .23, .017], [.172, .38, .011], [.208, .26, .022],
  [.26, .09, .018], [.302, .34, .018], [.344, .64, .014], [.384, .38, .019],
  [.425, .13, .022], [.468, .6, .014], [.495, .96, .013], [.524, .67, .017],
  [.561, .23, .015], [.601, .17, .013], [.645, .55, .019], [.683, .36, .013],
  [.725, .15, .022], [.78, .35, .016], [.816, .48, .012], [.853, .24, .017],
  [.884, .17, .011], [.927, .07, .018],
];

function illustration(position, index) {
  let envelope = 0;
  for (const [center, height, spread] of peaks) {
    const t = (position - center) / spread;
    envelope += height * Math.exp(-0.5 * t * t);
  }
  const noise = Math.sin(index * 31.768) * 114.295;
  return Math.min(1, envelope * (0.32 + 0.72 * (noise - Math.floor(noise))));
}

export function createWave(canvas) {
  const ctx = canvas.getContext('2d');
  const levels = [];
  let active = false;
  function paint() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const gradient = ctx.createLinearGradient(0, 0, width, 0);
    const colors = ['#7b87fc22', '#8895ff', '#6c6dff', '#7250f9', '#9950fa', '#cc54f6',
      '#f069b9', '#ff9486', '#e561c5', '#ab65ff', '#797dff', '#838ffa22'];
    colors.forEach((value, i) => gradient.addColorStop(i / (colors.length - 1), value));
    ctx.strokeStyle = gradient;
    ctx.lineWidth = width < 550 ? 2.7 : 3.35;
    ctx.lineCap = 'round';
    const count = Math.floor(width / (width < 550 ? 4.7 : 6));
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = (i + 0.5) * width / count;
      const amp = active ? (levels[levels.length - count + i] ?? 0) : illustration(x / width, i);
      const h = Math.max(0.1, amp * (height / 2 - 3));
      ctx.moveTo(x, height / 2 - h);
      ctx.lineTo(x, height / 2 + h);
    }
    ctx.stroke();
  }
  new ResizeObserver(paint).observe(canvas);
  return {
    reset(recording) {
      active = recording;
      levels.length = 0;
      paint();
    },
    push(samples) {
      let sum = 0;
      for (const value of samples) sum += value * value;
      const rms = Math.sqrt(sum / samples.length);
      levels.push(Math.min(1, Math.pow(rms * 5, 0.73)));
      if (levels.length > 300) levels.shift();
      paint();
    },
  };
}
