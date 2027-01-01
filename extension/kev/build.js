import { build } from 'vite';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const deps = join(root, 'node_modules');
const cache = resolve(root, '../../portable/kev-cache');
const model = 'arbazsiddiqui/kev-0.6b-browser-use-ONNX';
const revision = 'e5a27a360cc42c8bebce3bfd62a8c15edf48c324';
const dtype = 'q4f16';
const weights = {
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
    if (hash.digest('hex') !== expected) throw new Error('Kev checksum mismatch for ' + file);
    if (download) renameSync(source, file);
    return file;
  } finally {
    if (download) rmSync(source, { force: true });
  }
}

export async function buildKev(outDir) {
  if (!existsSync(join(deps, 'open-jev'))) {
    throw new Error('Install Kev with npm ci --prefix extension/kev --ignore-scripts');
  }
  await build({
    configFile: false, publicDir: false,
    define: {
      'import.meta.env.KEV_MODEL': JSON.stringify(model),
      'import.meta.env.KEV_DTYPE': JSON.stringify(dtype),
    },
    resolve: { alias: {
      'open-jev': join(deps, 'open-jev/dist/index.js'),
      '@huggingface/transformers': join(deps, '@huggingface/transformers/dist/transformers.web.js'),
      'onnxruntime-web/webgpu': join(deps, 'onnxruntime-web/dist/ort.wasm.min.mjs'),
    } },
    build: {
      target: 'chrome116', outDir, emptyOutDir: false, minify: false,
      lib: { entry: join(root, 'worker.js'), formats: ['es'], fileName: () => 'kev-worker.js' },
    },
  });
  for (const ext of ['mjs', 'wasm']) {
    const name = 'ort-wasm-simd-threaded.' + ext;
    copyFileSync(join(deps, 'onnxruntime-web/dist', name), join(outDir, name));
  }
  mkdirSync(join(outDir, 'models', model, 'onnx'), { recursive: true });
  for (const [file, digest] of Object.entries(weights)) {
    const url = `https://huggingface.co/${model}/resolve/${revision}/${file}`;
    const source = await verifiedFile(join(model, file), url, digest);
    copyFileSync(source, join(outDir, 'models', model, file));
  }

  const licenses = join(outDir, 'licenses');
  mkdirSync(licenses, { recursive: true });
  for (const [file, digest] of Object.entries(notices)) {
    const source = await verifiedFile(join('onnxruntime', file), ortSource + '/' + file, digest);
    copyFileSync(source, join(licenses, file === 'LICENSE' ? 'onnxruntime.txt' : 'onnxruntime-third-party.txt'));
  }
  const license = pkg => readFileSync(join(deps, pkg, 'LICENSE'), 'utf8');
  writeFileSync(join(licenses, 'kev.txt'), [
    'Kev Browser Use by Arbaz Siddiqui, based on Kev by Jared Palmer and Qwen3-0.6B-Base by Qwen.',
    `https://huggingface.co/${model}/tree/${revision}`,
    'The unmodified model files, Transformers.js and @huggingface/tokenizers use Apache-2.0.',
    license('@huggingface/transformers'),
    'open-jev', license('open-jev'),
    '@huggingface/jinja', license('@huggingface/jinja'),
  ].join('\n\n'));
}
