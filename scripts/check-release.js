// Validate the exact files people download before generating SHA256SUMS.txt.
// Running this script never creates a tag or publishes a release.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
const hashes = [];
const unzip = (...args) => execFileSync('unzip', args);
const archive = name => 'portable/Tiny-Assistant-' + name + '.zip';
async function checksum(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  hashes.push(digest.digest('hex') + '  ' + file.slice('portable/'.length));
}

for (const edition of ['Chrome', 'Kev', 'Firefox', 'Safari', 'Safari-Kev']) {
  const file = archive(edition);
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
  const kev = edition === 'Kev' || edition === 'Safari-Kev';
  assert.equal(manifest.version, source.version);
  assert.equal(manifest.name, source.name + (kev ? ' · Kev' : ''));
  assert.equal(manifest.host_permissions, undefined);
  const portable = edition === 'Firefox' || edition.startsWith('Safari');
  if (portable) {
    assert.deepEqual(manifest.background.scripts, ['background.js']);
    assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'scripting', 'storage']);
    assert.equal(manifest.side_panel, undefined);
    assert.equal(manifest.cross_origin_opener_policy, undefined);
    assert.equal(manifest.cross_origin_embedder_policy, undefined);
    assert.equal(manifest.incognito, 'not_allowed');
    if (edition === 'Firefox') {
      assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions.required, ['none']);
      for (const path of ['manifest.json', 'panel.js', 'background.js']) {
        assert.doesNotMatch(read(path).toString(), /openrouter\.ai/i);
      }
    } else {
      assert.deepEqual(manifest.background.preferred_environment, ['document']);
      assert.equal(manifest.background.persistent, false);
    }
  } else assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(members.has('controller.js'), !portable);
  assert.equal(members.has('voice.js'), portable);
  assert.deepEqual(read('icon128.png'), readFileSync('docs/store/assets/icon-128.png'));
  for (const path of ['background.js', 'panel.js', portable ? 'voice.html' : 'controller.html', 'popup.js', 'page.js',
    'screenshot.html', 'screenshot.css', 'screenshot.js', 'recognizer.js', 'capture.js',
    'tinyasr.wasm', 'tinyasr-relaxed.wasm', 'models/en-ru-uk.tzf.gz',
    'models/silero_vad.onnx.gz', 'models/tinylid.bin.gz', 'embed-worker.js', 'ort-wasm-simd-threaded.wasm',
    'licenses/minilm.txt', 'licenses/onnxruntime.txt', 'licenses/onnxruntime-third-party.txt',
    'licenses/tinyasr.txt', 'licenses/whisper.txt', 'licenses/silero.txt', 'licenses/lucide.txt', 'licenses/albert-sans.txt',
    'licenses/build-tools.txt']) assert.ok(members.has(path), 'Missing ' + path);
  assert.ok(files.some(path => path.startsWith('embeddings/') && path.endsWith('.onnx')));
  assert.equal(members.has('kev-worker.js'), kev);
  assert.equal(members.has('licenses/kev.txt'), kev);
  assert.equal(files.some(path => path.endsWith('.onnx_data')), kev);
  for (const notice of ['LICENSE', 'NOTICE']) {
    assert.deepEqual(read('licenses/' + notice + '.txt'), readFileSync(notice));
  }
  await checksum(file);
}

// Keep reviewer materials separate from the installable ZIPs. Only include
// tracked source files. Exclude recordings, build caches and local settings.
for (const [edition, inputs] of [
  ['Firefox-source', ['LICENSE', 'NOTICE', 'package.json', 'package-lock.json', 'extension',
    'engine', 'widget', 'src', 'scripts', 'docs/store/FIREFOX.md', 'docs/store/PRIVACY.md', 'docs/LICENSING.md',
    'public/capture.js', 'public/recognizer.js', 'public/models', 'public/licenses',
    'public/tinyasr.wasm', 'public/tinyasr-relaxed.wasm']],
  ['Store-kit', ['docs/store', 'docs/LICENSING.md', 'scripts/store-assets.js', 'LICENSE', 'NOTICE']],
]) {
  const file = archive(edition);
  const paths = execFileSync('git', ['ls-files', '-z', '--', ...inputs]).toString().split('\0').filter(Boolean);
  assert.ok(paths.includes('docs/store/FIREFOX.md'));
  assert.ok(!paths.some(path => path.endsWith('.wav') || path.includes('node_modules/')));
  execFileSync('zip', ['-q', '-X', '-FS', file, ...paths]);
  // Give publishers plain text they can paste without Markdown or headings.
  if (edition === 'Store-kit') {
    for (const [name, doc, section, limit] of [
      ['Chrome-description', 'LISTING', 'Detailed description', 16000],
      ['Chrome-test-instructions', 'REVIEW', 'Short version for the dashboard', 4000],
      ['Firefox-description', 'FIREFOX', 'Description for addons.mozilla.org', 10000],
      ['Safari-description', 'SAFARI', 'App description', 4000],
    ]) {
      const markdown = readFileSync('docs/store/' + doc + '.md', 'utf8');
      const copy = markdown.split('## ' + section + '\n')[1]?.split('\n## ')[0].trim();
      assert.ok(copy && copy.length <= limit, 'Review ' + doc + ' listing copy');
      writeFileSync('portable/' + name + '.txt', copy + '\n');
      execFileSync('zip', ['-q', '-X', resolve(file), name + '.txt'], { cwd: 'portable' });
    }
  }
  unzip('-tqq', file);
  await checksum(file);
}

writeFileSync('portable/SHA256SUMS.txt', hashes.join('\n') + '\n');
console.log('Verified Tiny Assistant v' + source.version);
console.log(hashes.join('\n'));
