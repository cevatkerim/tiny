import './check-assets.js';
import { buildLocalModels } from '../extension/kev/build.js';
import { build } from 'vite';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const kev = process.argv.includes('--kev');
const outDir = kev ? 'dist/extension-kev' : 'dist/extension';
for (const name of ['panel', 'page', 'controller', 'popup', 'background']) {
  await build({
    configFile: false, publicDir: false, define: { 'import.meta.env.KEV': JSON.stringify(kev) },
    build: {
      target: 'chrome116', outDir, emptyOutDir: name === 'panel',
      lib: { entry: 'extension/' + name + '.js', formats: ['iife'], name: 'TinyAssistant', fileName: () => name + '.js' },
      minify: false,
    },
  });
}
function copy(directory, names, subdirectory = '') {
  mkdirSync(outDir + '/' + subdirectory, { recursive: true });
  for (const name of names) copyFileSync(directory + '/' + name, outDir + '/' + subdirectory + name);
}
copy('extension', ['manifest.json', 'controller.html', 'popup.html', 'panel.html', 'microphone.html', 'microphone.js',
  'icon16.png', 'icon32.png', 'icon48.png', 'icon128.png']);
copy('public', ['capture.js', 'recognizer.js', 'tinyasr.wasm', 'tinyasr-relaxed.wasm']);
copy('public/models', ['en-ru-uk.tzf.gz', 'silero_vad.onnx.gz'], 'models/');
copy('public/licenses', ['tinyasr.txt', 'silero.txt', 'lucide.txt', 'build-tools.txt'], 'licenses/');
for (const name of ['LICENSE', 'NOTICE']) copyFileSync(name, outDir + '/licenses/' + name + '.txt');
copyFileSync('node_modules/@fontsource-variable/albert-sans/files/albert-sans-latin-wght-normal.woff2', outDir + '/albert.woff2');
copyFileSync('node_modules/@fontsource-variable/albert-sans/LICENSE', outDir + '/licenses/albert-sans.txt');

const manifest = JSON.parse(readFileSync(outDir + '/manifest.json'));
if (manifest.host_permissions || manifest.content_scripts || manifest.web_accessible_resources ||
    JSON.stringify(manifest.optional_host_permissions) !== JSON.stringify(['https://*/*', 'http://*/*'])) {
  throw new Error('Review any increase in extension access before packaging.');
}
if (kev) {
  manifest.name = 'Tiny Assistant · Kev';
  manifest.cross_origin_embedder_policy = { value: 'require-corp' };
  manifest.cross_origin_opener_policy = { value: 'same-origin' };
  writeFileSync(outDir + '/manifest.json', JSON.stringify(manifest, null, 2));
}
await buildLocalModels(outDir, { kev });
if (process.argv.includes('--zip')) {
  mkdirSync('portable', { recursive: true });
  const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => (file.parentPath + '/' + file.name).slice(outDir.length + 1));
  const archive = 'portable/Tiny-Assistant-' + (kev ? 'Kev' : 'Chrome') + '.zip';
  execFileSync('zip', ['-q', '-X', '-FS', resolve(archive), ...files], { cwd: outDir });
  console.log(archive);
}
