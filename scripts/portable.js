// Turn Vite's output into one local HTML file, with no server or CDN needed.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = (file, encoding = 'utf8') => readFileSync('dist/' + file, encoding);
const scriptText = text => text.replace(/<\/script/gi, '<\\/script');
const files = {
  'tinyasr-relaxed.wasm': 'application/wasm',
  'tinyasr.wasm': 'application/wasm',
  'models/en-ru-uk.tzf.gz': 'application/gzip',
  'models/silero_vad.onnx.gz': 'application/gzip',
  'capture.js': 'text/javascript',
  'sample.wav': 'audio/wav',
};

// This function runs inside the portable page, before the app module. Blob
// URLs work for a worker and AudioWorklet even when the page is opened locally.
function installAssets() {
  const urls = {};
  for (const tag of document.querySelectorAll('script[data-file]')) {
    let bytes;
    if (Uint8Array.fromBase64) {
      bytes = Uint8Array.fromBase64(tag.textContent);
    } else {
      const binary = atob(tag.textContent);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: tag.dataset.mime });
    urls[tag.dataset.file] = URL.createObjectURL(blob);
    tag.remove();
  }

  // Resolve the recognizer's relative requests only against embedded assets.
  const prefix = 'const files = ' + JSON.stringify(urls) + ';\n' +
    'const fetch = path => self.fetch(files[path]);\n';
  const source = document.getElementById('recognizer-code').textContent;
  const worker = new Blob([prefix, source], { type: 'text/javascript' });
  urls['recognizer.js'] = URL.createObjectURL(worker);
  window.tinyAssets = urls;
}

let html = read('index.html');
const modules = [...html.matchAll(/<script\b[^>]*\bsrc="\.?\/(assets\/[^"]+\.js)"[^>]*><\/script>/g)];
const styles = [...html.matchAll(/<link\b[^>]*\bhref="\.?\/(assets\/[^"]+\.css)"[^>]*>/g)];
if (modules.length !== 1 || styles.length !== 1) {
  throw new Error('Portable build expects one Vite module and one stylesheet.');
}
const [[scriptTag, js]] = modules;
const [[styleTag, css]] = styles;
html = html.replace(scriptTag, '')
  .replace(styleTag, () => `<style>${read(css)}</style>`)
  .replaceAll('/mark.svg', 'data:image/svg+xml;base64,' + read('mark.svg', 'base64'));

const embedded = [];
for (const name of readdirSync('dist/licenses').sort()) {
  embedded.push(`<script type="text/plain" data-license="${name}">${scriptText(read('licenses/' + name))}</script>`);
}
for (const [file, mime] of Object.entries(files)) {
  embedded.push(`<script type="application/octet-stream" data-file="${file}" data-mime="${mime}">${read(file, 'base64')}</script>`);
}
embedded.push(
  `<script type="text/plain" id="recognizer-code">${scriptText(read('recognizer.js'))}</script>`,
  `<script>(${installAssets.toString()})();</script>`,
  `<script type="module">${scriptText(read(js))}</script>`,
);
html = html.replace('</body>', () => embedded.join('\n') + '\n</body>');
mkdirSync('portable', { recursive: true });
writeFileSync('portable/TinyASR.html', html);
console.log(`portable/TinyASR.html (${(Buffer.byteLength(html) / 2 ** 20).toFixed(1)} MiB)`);
