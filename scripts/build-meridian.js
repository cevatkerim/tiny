import { build } from 'vite';
import { marked } from 'marked';
import { readFileSync, writeFileSync } from 'node:fs';
import { buildWebModels } from '../extension/kev/build.js';

const dir = 'dist/widget';
await buildWebModels(dir);
const notices = ['minilm', 'kev', 'onnxruntime', 'onnxruntime-third-party']
  .map(name => readFileSync(dir + '/licenses/' + name + '.txt', 'utf8'));
writeFileSync(dir + '/model-licenses.txt', notices.join('\n\n'));

// Only compile the checked-in policy. No runtime markdown or external scripts.
const privacy = marked.parse(readFileSync('docs/store/PRIVACY.md', 'utf8'));

// Keep Meridian independent of the dashboard and the extension test origin.
// The Worker includes only the magazine, widget module and their notices.
await build({
  configFile: false, publicDir: false,
  define: { 'import.meta.env.PRIVACY_HTML': JSON.stringify(privacy) },
  build: {
    lib: { entry: 'examples/meridian-widget.mjs', formats: ['es'], fileName: () => 'meridian-widget.mjs' },
    outDir: 'dist', emptyOutDir: false,
  },
});
