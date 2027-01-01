// Run with node tests/tinyasr-languages.js. Optionally set ESPEAK_NG to an
// eSpeak NG executable (with ffmpeg on PATH) for Russian and Ukrainian speech.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { on } from 'node:events';
import { readFile } from 'node:fs/promises';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { applyEvents, wordsToText } from '../src/transcript.js';

const assets = new URL('../public/', import.meta.url);
if (!isMainThread) {
  // Bridge only the browser worker API. Use the actual decoder and local
  // weights, with no server, microphone, browser or network dependency.
  globalThis.self = globalThis;
  globalThis.postMessage = data => parentPort.postMessage(data);
  globalThis.fetch = async path => {
    parentPort.postMessage({ type: 'asset', path });
    return new Response(await readFile(new URL(path, assets)));
  };
  await import('../public/recognizer.js');
  parentPort.on('message', data => self.onmessage({ data }));
} else {
  const wav = await readFile(new URL('sample.wav', assets));
  const start = wav.indexOf('data') + 8;
  const english = wav.subarray(start, start + 4 * 16000 * 2);
  const worker = new Worker(new URL(import.meta.url));
  const inbox = on(worker, 'message', { signal: AbortSignal.timeout(120000) });
  let detectorLoads = 0;
  async function until(type, receive) {
    for (;;) {
      const { value: [data] } = await inbox.next();
      if (data.type === 'error') throw new Error(data.message);
      if (data.type === 'asset' && data.path === 'models/tinylid.bin.gz') detectorLoads++;
      if (data.type === type) return data;
      receive?.(data);
    }
  }

  async function session(lang, pcm, fallback) {
    const changes = [];
    let transcript = { words: [], draft: [] };
    function receive(data) {
      if (data.type === 'language') {
        changes.push(data);
        if (data.reset) transcript = { words: [], draft: [] };
      }
      if (data.type === 'events') applyEvents(transcript, data.events);
    }
    worker.postMessage({ type: 'start', lang, fallback });
    await until('started', receive);
    for (let i = 0; i < pcm.length; i += 1280) {
      const frame = pcm.subarray(i, i + 1280);
      const samples = Float32Array.from({ length: frame.length / 2 }, (_, n) => frame.readInt16LE(2 * n) / 32768);
      worker.postMessage({ type: 'audio', samples }, [samples.buffer]);
    }
    worker.postMessage({ type: 'stop' });
    const stopped = await until('stopped', receive);
    const text = wordsToText(transcript.words).trim();
    console.log(stopped.auto ? 'auto → ' + stopped.lang : lang, text || '(silence)');
    return { changes, stopped, text };
  }

  try {
    worker.postMessage({ type: 'init' });
    await until('ready');
    const prompts = {
      ru: 'Здравствуйте, скажите пожалуйста, какая сегодня погода в Москве? Завтра будет дождь или снег?',
      uk: 'Добрий день! Яка сьогодні погода у Києві?',
    };
    for (const lang of ['en', 'ru', 'uk']) {
      let pcm = english;
      if (process.env.ESPEAK_NG && prompts[lang]) {
        const input = execFileSync(process.env.ESPEAK_NG, ['--stdout', '-v', lang, '-s', '145', prompts[lang]]);
        pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-ar', '16000', '-f', 's16le', 'pipe:1'], { input });
      }
      const { text, changes } = await session(lang, pcm);
      if (lang === 'en') assert.match(text, /early train/i);
      else if (pcm !== english) assert.match(text, /\p{Script=Cyrillic}/u);
      else assert.ok(text, 'Expected speech from the shared fixture in ' + lang);
      assert.deepEqual(changes, []);
      assert.equal(detectorLoads, 0);
    }
    const { changes, stopped, text } = await session('auto', english, 'ru');
    assert.equal(changes[0]?.lang, 'ru');
    assert.ok(changes.some(event => event.lang === 'en' && event.reset === true));
    assert.equal(stopped.lang, 'en');
    assert.equal(stopped.auto, true);
    assert.equal(stopped.detected, true);
    assert.match(text, /early train/i);
    const silent = await session('auto', Buffer.alloc(32000), 'uk');
    assert.equal(silent.stopped.lang, 'uk');
    assert.equal(silent.stopped.detected, false);
    assert.equal(silent.text, '');
    assert.equal(detectorLoads, 1);
  } finally { await worker.terminate(); }
}
