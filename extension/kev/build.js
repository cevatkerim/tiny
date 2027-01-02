import { build } from 'vite';
import { models, runtime, sizes } from '../../engine/model-manifest.js';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const deps = join(root, 'node_modules');
const cache = resolve(root, '../../portable/kev-cache');

// The npm build of ONNX Runtime omits these files. Fetch them from its exact source commit.
const ortSource = 'https://raw.githubusercontent.com/microsoft/onnxruntime/8d85527a010e294a26b274749f74294b2a32cec5';
const notices = {
  'LICENSE': '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c',
  'ThirdPartyNotices.txt': '143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3',
};

async function verifiedFile(name, url, expected) {
  const file = join(cache, name);
  const download = !existsSync(file);
  const source = download ? file + '.' + process.pid + '.part' : file;
  try {
    if (download) {
      mkdirSync(dirname(file), { recursive: true });
      console.log('Downloading ' + name);
      execFileSync('curl', ['--fail', '--location', '--proto', '=https', '--retry', '2',
        '--max-time', '1800', '--output', source, url], { stdio: 'inherit' });
    }
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(source)) hash.update(chunk);
    if (hash.digest('hex') !== expected) throw new Error('Checksum mismatch for ' + file);
    if (download) renameSync(source, file);
    return file;
  } finally {
    if (download) rmSync(source, { force: true });
  }
}

async function buildWorker(outDir, entry, filename, define, { minify = false, target = 'chrome116' } = {}) {
  await build({
    configFile: false, publicDir: false, define,
    resolve: { alias: {
      'open-jev': join(deps, 'open-jev/dist/index.js'),
      '@huggingface/transformers': join(deps, '@huggingface/transformers/dist/transformers.web.js'),
      'onnxruntime-web/webgpu': join(deps, 'onnxruntime-web/dist/ort.wasm.min.mjs'),
    } },
    build: {
      target, outDir, emptyOutDir: false, minify,
      ...minify
        ? { rolldownOptions: { input: join(root, entry), output: { entryFileNames: filename } } }
        : { lib: { entry: join(root, entry), formats: ['es'], fileName: () => filename } },
    },
  });
}

async function copyModel(outDir, folder, kind) {
  const { model, revision, files } = models[kind];
  const dest = join(outDir, folder, model);
  const verified = {};
  mkdirSync(join(dest, 'onnx'), { recursive: true });
  for (const [file, digest] of Object.entries(files)) {
    const url = `https://huggingface.co/${model}/resolve/${revision}/${file}`;
    const source = await verifiedFile(join(model, file), url, digest);
    copyFileSync(source, join(dest, file));
    verified[file] = statSync(join(dest, file)).size;
    if (verified[file] !== sizes[kind][file]) throw new Error('Unexpected packaged model size for ' + file);
  }
  return { 'import.meta.env.PACKAGED_MODEL': JSON.stringify({ folder, model, sizes: verified }) };
}

export async function buildLocalModels(outDir, { kev, target }) {
  if (!existsSync(join(deps, '@huggingface/transformers'))) {
    throw new Error('Install local model dependencies with npm ci --prefix extension/kev --ignore-scripts');
  }
  await buildWorker(outDir, 'embed-worker.js', 'embed-worker.js', await copyModel(outDir, 'embeddings', 'mini'), { target });
  for (const ext of ['mjs', 'wasm']) {
    const name = 'ort-wasm-simd-threaded.' + ext;
    copyFileSync(join(deps, 'onnxruntime-web/dist', name), join(outDir, name));
  }

  await writeNotices(outDir, kev);
  if (!kev) return;
  await buildWorker(outDir, 'worker.js', 'kev-worker.js', await copyModel(outDir, 'models', 'kev'), { target });
}

// The optional web package shares the exact model revisions, runtime and
// notices. Model bytes are fetched in the browser only on explicit opt-in.
export async function buildWebModels(outDir) {
  const wasm = 'ort-wasm-simd-threaded.wasm';
  const file = join(deps, 'onnxruntime-web/dist', wasm);
  const version = JSON.parse(readFileSync(join(deps, 'onnxruntime-web/package.json'))).version;
  const bytes = readFileSync(file);
  if (version !== runtime.version || bytes.length !== runtime.size ||
      createHash('sha256').update(bytes).digest('hex') !== runtime.digest) {
    throw new Error('Review the pinned browser runtime in engine/model-manifest.js');
  }
  await buildWorker(outDir, '../../widget/model-worker.js', 'tiny-models.js', {}, { minify: true });
  copyFileSync(join(deps, 'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs'), join(outDir, 'ort-wasm-simd-threaded.mjs'));
  await writeNotices(outDir, true);
}

async function writeNotices(outDir, kev) {
  const licenses = join(outDir, 'licenses');
  mkdirSync(licenses, { recursive: true });
  for (const [file, digest] of Object.entries(notices)) {
    const source = await verifiedFile(join('onnxruntime', file), ortSource + '/' + file, digest);
    copyFileSync(source, join(licenses, file === 'LICENSE' ? 'onnxruntime.txt' : 'onnxruntime-third-party.txt'));
  }
  const license = pkg => readFileSync(join(deps, pkg, 'LICENSE'), 'utf8');
  writeFileSync(join(licenses, 'minilm.txt'), [
    'Sentence Transformers all-MiniLM-L6-v2, quantized ONNX conversion by Xenova.',
    'https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2',
    `https://huggingface.co/${models.mini.model}/tree/${models.mini.revision}`,
    'The unmodified model files, Transformers.js and @huggingface/tokenizers use Apache-2.0.',
    license('@huggingface/transformers'),
    '@huggingface/jinja', license('@huggingface/jinja'),
  ].join('\n\n'));

  if (!kev) return;
  writeFileSync(join(licenses, 'kev.txt'), [
    'Kev Browser Use by Arbaz Siddiqui, based on Kev by Jared Palmer and Qwen3-0.6B-Base by Qwen.',
    `https://huggingface.co/${models.kev.model}/tree/${models.kev.revision}`,
    'The unmodified Kev model files use Apache-2.0.',
    license('@huggingface/transformers'),
    'open-jev', license('open-jev'),
  ].join('\n\n'));
}
