import { build } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { buildWebModels } from '../extension/kev/build.js';

const dir = 'dist/widget';
await buildWebModels(dir);
const notices = ['minilm', 'kev', 'onnxruntime', 'onnxruntime-third-party']
  .map(name => readFileSync(dir + '/licenses/' + name + '.txt', 'utf8'));
writeFileSync(dir + '/model-licenses.txt', notices.join('\n\n'));

// Keep Meridian independent of the dashboard and the extension test origin.
// The Worker includes only the magazine, widget module and their notices.
await build({
  configFile: false, publicDir: false,
  build: {
    lib: { entry: 'examples/meridian-widget.mjs', formats: ['es'], fileName: () => 'meridian-widget.mjs' },
    outDir: 'dist', emptyOutDir: false,
  },
});
