import './check-assets.js';
import { buildLocalModels } from '../extension/kev/build.js';
import { build } from 'vite';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const kev = process.argv.includes('--kev');
const firefox = process.argv.includes('--firefox'), safari = process.argv.includes('--safari');
if ([kev, firefox, safari].filter(Boolean).length > 1) throw new Error('Choose a single extension target.');
const portable = firefox || safari;
const edition = firefox ? 'Firefox' : safari ? 'Safari' : kev ? 'Kev' : 'Chrome';
const outDir = 'dist/extension' + (edition === 'Chrome' ? '' : '-' + edition.toLowerCase());
for (const name of ['panel', 'page', portable ? 'voice' : 'controller', 'popup', 'background']) {
  const entry = name === 'background' && portable ? 'event-page' : name;
  await build({
    configFile: false, publicDir: false, define: {
      'import.meta.env.KEV': JSON.stringify(kev),
      'import.meta.env.FIREFOX': JSON.stringify(firefox),
      'import.meta.env.EVENT_PAGE': JSON.stringify(portable),
      ...(portable && { chrome: 'browser' }),
    },
    build: {
      target: firefox ? 'firefox140' : safari ? 'safari18' : 'chrome116', outDir, emptyOutDir: name === 'panel',
      lib: { entry: 'extension/' + entry + '.js', formats: ['iife'], name: 'TinyAssistant', fileName: () => name + '.js' },
      minify: false,
    },
  });
}
function copy(directory, names, subdirectory = '') {
  mkdirSync(outDir + '/' + subdirectory, { recursive: true });
  for (const name of names) copyFileSync(directory + '/' + name, outDir + '/' + subdirectory + name);
}
copy('extension', portable ? ['voice.html'] : ['controller.html', 'microphone.html', 'microphone.js']);
copy('extension', ['manifest.json', 'popup.html', 'panel.html',
  'icon16.png', 'icon32.png', 'icon48.png', 'icon128.png']);
copy('public', ['capture.js', 'recognizer.js', 'tinyasr.wasm', 'tinyasr-relaxed.wasm']);
copy('public/models', ['en-ru-uk.tzf.gz', 'silero_vad.onnx.gz', 'tinylid.bin.gz'], 'models/');
copy('public/licenses', ['tinyasr.txt', 'whisper.txt', 'silero.txt', 'lucide.txt', 'build-tools.txt'], 'licenses/');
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
if (portable) {
  delete manifest.minimum_chrome_version;
  delete manifest.side_panel;
  manifest.permissions = manifest.permissions.filter(name => !['offscreen', 'sidePanel'].includes(name));
  manifest.incognito = 'not_allowed';
  manifest.background = { scripts: ['background.js'] };
  if (safari) Object.assign(manifest.background, { persistent: false, preferred_environment: ['document'] });
  if (firefox) {
    manifest.content_security_policy.extension_pages =
      manifest.content_security_policy.extension_pages.replace(' https://openrouter.ai', '');
    manifest.browser_specific_settings = {
      gecko: { id: 'tiny-assistant@cevatkerim.github.io', strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] } },
    };
  }
  writeFileSync(outDir + '/manifest.json', JSON.stringify(manifest, null, 2));
}
await buildLocalModels(outDir, { kev });
if (process.argv.includes('--zip')) {
  mkdirSync('portable', { recursive: true });
  const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => (file.parentPath + '/' + file.name).slice(outDir.length + 1));
  const archive = 'portable/Tiny-Assistant-' + edition + '.zip';
  execFileSync('zip', ['-q', '-X', '-FS', resolve(archive), ...files], { cwd: outDir });
  console.log(archive);
}
