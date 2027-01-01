import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Same release of the official web build and language files (TinyASR API 10).
const digests = {
  'models/tinylid.bin.gz': '3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79',
  'tinyasr-relaxed.wasm': '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d',
  'tinyasr.wasm': 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7',
  'models/silero_vad.onnx.gz': '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
  'models/en-ru-uk.tzf.gz': '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
};
for (const [path, expected] of Object.entries(digests)) {
  const digest = createHash('sha256').update(readFileSync('public/' + path)).digest('hex');
  if (digest !== expected) throw new Error('Unexpected TinyASR asset: ' + path);
}
