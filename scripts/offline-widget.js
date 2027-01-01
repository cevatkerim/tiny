// Run after build:widget. Package the exact same demo and speech files for
// file:// without a server, network matcher, credentials or runtime downloads.
import './check-assets.js';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'vite';

const read = file => readFileSync('dist/widget/' + file, 'utf8');
const escapeScript = text => text.replace(/<\/script/gi, '<\\/script');
const entry = 'virtual:offline-widget';
const bundle = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  define: { 'import.meta.env.WIDGET_OFFLINE': 'true' },
  plugins: [{
    name: 'offline-widget', enforce: 'pre',
    resolveId(id, importer) {
      if (id.endsWith(entry)) return '\0' + entry;
      if (id === './settings.js' && importer?.endsWith('/widget/entry.js')) return '\0no-settings';
    },
    load(id) {
      if (id === '\0no-settings') return 'export function setupMatching() {}';
      if (id === '\0' + entry) return `
        import { mountGuide } from '/widget/entry.js';
        import { performDemoAction } from '/widget/site/actions.js';
        const guide = mountGuide({
          name: 'Tiny', scope: 'tiny-offline', perform: performDemoAction,
          personalKey: false, debug: { open: matchMedia('(min-width: 1110px)').matches },
        });
        document.addEventListener('click', event => {
          if (event.target.closest('#open-guide')) guide.open();
        });
      `;
    },
  }],
  build: { write: false, lib: { entry, name: 'OfflineWidget', formats: ['iife'] } },
});
const [{ output }] = bundle;
if (output.length !== 1 || /openrouter\.ai|dkaraush\.github\.io/.test(output[0].code)) {
  throw new Error('Expected one local-only widget module.');
}

function installSpeechFiles() {
  window.tinyAssets = {};
  for (const tag of document.querySelectorAll('script[data-speech]')) {
    const path = tag.dataset.speech;
    const type = path.endsWith('.wasm') ? 'application/wasm' : 'application/gzip';
    let bytes;
    if (Uint8Array.fromBase64) {
      bytes = Uint8Array.fromBase64(tag.textContent);
    } else {
      const binary = atob(tag.textContent);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    }
    window.tinyAssets[path] = URL.createObjectURL(new Blob([bytes], { type }));
    tag.remove();
  }
}

const assets = ['tinyasr-relaxed.wasm', 'tinyasr.wasm', 'models/silero_vad.onnx.gz', 'models/en-ru-uk.tzf.gz'];
const files = assets.map(path =>
  `<script type="application/octet-stream" data-speech="${path}">${readFileSync('public/' + path, 'base64')}</script>`);

// URL fragments work even on browsers that reject pushState query changes for file URLs.
const localLinks = text => text.replaceAll('?page=', '#page=');
const site = localLinks(read('site.js')).replace('new URLSearchParams(location.search)', 'new URLSearchParams(location.hash.slice(1))');
const code = escapeScript(`(${installSpeechFiles})();\n${site}\n${output[0].code}`).replace(/\r\n?/g, '\n');
const digest = createHash('sha256').update(code).digest('base64');
const policy = `default-src 'none'; script-src 'sha256-${digest}' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src blob:; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`;
const html = localLinks(read('index.html'))
  .replace('<meta charset="utf-8">', match => match + `\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`)
  .replace('<link rel="stylesheet" href="./site.css">', () => `<style>${read('site.css')}</style>`)
  .replace(/<script type="module" src="\.\/(site|guide)\.js"><\/script>/g, '')
  .replace('</body>', () => `<script type="text/plain">${escapeScript(read('licenses.txt'))}</script>
${files.join('\n')}
<script type="module">${code}</script>
</body>`);
mkdirSync('portable', { recursive: true });
writeFileSync('portable/Tiny-Assistant-offline.html', html);
console.log(`portable/Tiny-Assistant-offline.html (${(Buffer.byteLength(html) / 2 ** 20).toFixed(1)} MiB)`);
