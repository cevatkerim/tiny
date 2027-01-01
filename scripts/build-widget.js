import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { build } from 'vite';

const outDir = 'dist/widget';
await build({
  configFile: false,
  publicDir: false,
  build: {
    lib: { entry: 'widget/entry.js', formats: ['es'], fileName: () => 'tiny-guide.js' },
    outDir, emptyOutDir: true, minify: true,
  },
});

// Bundle the demo's optional matching code while keeping the widget an
// independent ES module that a different site can import on its own.
await build({
  configFile: false, publicDir: false,
  build: {
    lib: { entry: 'widget/site/guide.js', formats: ['es'], fileName: () => 'guide.js' },
    outDir, emptyOutDir: false, minify: true,
    rolldownOptions: { external: ['./tiny-guide.js', './site.js'] },
  },
});

const read = file => readFileSync(file, 'utf8');
const files = {};
for (const name of ['index.html', 'site.js', 'site.css', 'guide.js', 'tiny-guide.js', 'licenses.txt']) {
  if (name === 'licenses.txt') {
    const notices = ['tinyasr', 'silero', 'lucide', 'build-tools'].map(pkg => pkg + '\n' + read('public/licenses/' + pkg + '.txt'));
    writeFileSync(outDir + '/' + name, [read('NOTICE'), read('LICENSE'), ...notices].join('\n\n'));
  } else if (name !== 'tiny-guide.js' && name !== 'guide.js') {
    copyFileSync('widget/site/' + name, outDir + '/' + name);
  }
  const type = { html: 'text/html', js: 'text/javascript', css: 'text/css', txt: 'text/plain' }[name.split('.').at(-1)];
  files['/' + name] = [type, read(outDir + '/' + name)];
}
const worker = read('widget/worker.js').replace('/*STATIC_FILES*/ {}', () => JSON.stringify(files));
writeFileSync('dist/widget-worker.mjs', worker);

// Keep Meridian independent of the dashboard and the extension test origin.
// The Worker includes only the magazine, widget module and their notices.
await build({
  configFile: false, publicDir: false,
  build: {
    lib: { entry: 'examples/meridian-widget.mjs', formats: ['es'], fileName: () => 'meridian-widget.mjs' },
    outDir: 'dist', emptyOutDir: false,
  },
});
