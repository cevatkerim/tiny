import { build } from 'vite';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const deps = join(root, 'node_modules');
const cache = resolve(root, '../../portable/kev-cache');
const miniLM = 'Xenova/all-MiniLM-L6-v2';
const miniLMRevision = '751bff37182d3f1213fa05d7196b954e230abad9';
const miniLMFiles = {
  'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
};
const kevModel = 'arbazsiddiqui/kev-0.6b-browser-use-ONNX';
const kevRevision = 'e5a27a360cc42c8bebce3bfd62a8c15edf48c324';
const kevFiles = {
  'config.json': '76f35a3b18e04bff28098fced79a6df29cc0eb24672ea32d612c9c6861c37887',
  'tokenizer.json': 'be75606093db2094d7cd20f3c2f385c212750648bd6ea4fb2bf507a6a4c55506',
  'tokenizer_config.json': 'ddb9f850ca6559a928bb25d511f72e3c6eff81395334a4e0eeec670448333d09',
  'onnx/model_q4f16.onnx': 'ec2ff56e44ecea408b7f9bcba37638927463eb4db9afbd3d04f85538d90551ce',
  'onnx/model_q4f16.onnx_data': '853d0679b0be332a68bc1f6d9623b50e17351dc560ff4ceda7f43c0a6ac9ad40',
};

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

async function buildWorker(outDir, entry, filename, define, minify = false) {
  await build({
    configFile: false, publicDir: false, define,
    resolve: { alias: {
      'open-jev': join(deps, 'open-jev/dist/index.js'),
      '@huggingface/transformers': join(deps, '@huggingface/transformers/dist/transformers.web.js'),
      'onnxruntime-web/webgpu': join(deps, 'onnxruntime-web/dist/ort.wasm.min.mjs'),
    } },
    build: {
      target: 'chrome116', outDir, emptyOutDir: false, minify,
      ...minify
        ? { rolldownOptions: { input: join(root, entry), output: { entryFileNames: filename } } }
        : { lib: { entry: join(root, entry), formats: ['es'], fileName: () => filename } },
    },
  });
}

async function copyModel(folder, model, revision, weights) {
  mkdirSync(join(folder, model, 'onnx'), { recursive: true });
  for (const [file, digest] of Object.entries(weights)) {
    const url = `https://huggingface.co/${model}/resolve/${revision}/${file}`;
    const source = await verifiedFile(join(model, file), url, digest);
    copyFileSync(source, join(folder, model, file));
  }
}

export async function buildLocalModels(outDir, { kev }) {
  if (!existsSync(join(deps, '@huggingface/transformers'))) {
    throw new Error('Install local model dependencies with npm ci --prefix extension/kev --ignore-scripts');
  }
  await buildWorker(outDir, 'embed-worker.js', 'embed-worker.js', {
    'import.meta.env.EMBED_MODEL': JSON.stringify(miniLM),
  });
  await copyModel(join(outDir, 'embeddings'), miniLM, miniLMRevision, miniLMFiles);
  for (const ext of ['mjs', 'wasm']) {
    const name = 'ort-wasm-simd-threaded.' + ext;
    copyFileSync(join(deps, 'onnxruntime-web/dist', name), join(outDir, name));
  }

  await writeNotices(outDir, kev);
  if (!kev) return;
  await buildWorker(outDir, 'worker.js', 'kev-worker.js', {
    'import.meta.env.KEV_MODEL': JSON.stringify(kevModel),
    'import.meta.env.KEV_DTYPE': JSON.stringify('q4f16'),
  });
  await copyModel(join(outDir, 'models'), kevModel, kevRevision, kevFiles);
}

// The optional web package shares the exact model revisions, runtime and
// notices. Model bytes are fetched in the browser only on explicit opt-in.
export async function buildWebModels(outDir) {
  const wasm = 'ort-wasm-simd-threaded.wasm';
  const runtime = join(deps, 'onnxruntime-web/dist', wasm);
  const version = JSON.parse(readFileSync(join(deps, 'onnxruntime-web/package.json'))).version;
  const bytes = readFileSync(runtime);
  await buildWorker(outDir, '../../widget/model-worker.js', 'tiny-models.js', {
    'import.meta.env.MODEL_MANIFEST': JSON.stringify({
      wasm: {
        url: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${version}/dist/${wasm}`,
        size: bytes.length, digest: createHash('sha256').update(bytes).digest('hex'),
      },
      mini: { model: miniLM, revision: miniLMRevision, files: miniLMFiles },
      kev: { model: kevModel, revision: kevRevision, files: kevFiles },
    }),
  }, true);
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
    `https://huggingface.co/${miniLM}/tree/${miniLMRevision}`,
    'The unmodified model files, Transformers.js and @huggingface/tokenizers use Apache-2.0.',
    license('@huggingface/transformers'),
    '@huggingface/jinja', license('@huggingface/jinja'),
  ].join('\n\n'));

  if (!kev) return;
  writeFileSync(join(licenses, 'kev.txt'), [
    'Kev Browser Use by Arbaz Siddiqui, based on Kev by Jared Palmer and Qwen3-0.6B-Base by Qwen.',
    `https://huggingface.co/${kevModel}/tree/${kevRevision}`,
    'The unmodified Kev model files use Apache-2.0.',
    license('@huggingface/transformers'),
    'open-jev', license('open-jev'),
  ].join('\n\n'));
}
