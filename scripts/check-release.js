// Validate the exact files people download before generating SHA256SUMS.txt.
// Running this script never creates a tag or publishes a release.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';

const source = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
const hashes = [];

for (const edition of ['Chrome', 'Kev']) {
  const name = 'Tiny-Assistant-' + edition + '.zip';
  const file = 'portable/' + name;
  const unzip = (...args) => execFileSync('unzip', args);
  unzip('-tqq', file);
  const files = unzip('-Z1', file).toString().trimEnd().split('\n');
  const members = new Set(files);
  assert.equal(members.size, files.length, 'Duplicate ZIP entries');
  for (const member of members) {
    assert.ok(!member.split('/').some(part => !part || part.startsWith('.')) &&
      !member.includes('\\') && !member.endsWith('.wav'), 'Unexpected release file ' + member);
  }
  const read = path => unzip('-p', file, path);
  const manifest = JSON.parse(read('manifest.json'));
  const kev = edition === 'Kev';
  assert.equal(manifest.version, source.version);
  assert.equal(manifest.name, source.name + (kev ? ' · Kev' : ''));
  assert.equal(manifest.host_permissions, undefined);
  for (const path of ['background.js', 'panel.js', 'controller.js', 'popup.js', 'page.js',
    'recognizer.js', 'capture.js', 'tinyasr.wasm', 'tinyasr-relaxed.wasm', 'models/en-ru-uk.tzf.gz',
    'models/silero_vad.onnx.gz', 'embed-worker.js', 'ort-wasm-simd-threaded.wasm',
    'licenses/minilm.txt', 'licenses/onnxruntime.txt', 'licenses/onnxruntime-third-party.txt',
    'licenses/tinyasr.txt', 'licenses/silero.txt', 'licenses/lucide.txt', 'licenses/albert-sans.txt',
    'licenses/build-tools.txt']) assert.ok(members.has(path), 'Missing ' + path);
  assert.ok(files.some(path => path.startsWith('embeddings/') && path.endsWith('.onnx')));
  assert.equal(members.has('kev-worker.js'), kev);
  assert.equal(members.has('licenses/kev.txt'), kev);
  assert.equal(files.some(path => path.endsWith('.onnx_data')), kev);
  for (const notice of ['LICENSE', 'NOTICE']) {
    assert.deepEqual(read('licenses/' + notice + '.txt'), readFileSync(notice));
  }
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  hashes.push(digest.digest('hex') + '  ' + name);
}

writeFileSync('portable/SHA256SUMS.txt', hashes.join('\n') + '\n');
console.log('Verified Tiny Assistant v' + source.version);
console.log(hashes.join('\n'));
