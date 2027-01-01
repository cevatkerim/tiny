// Transcribe a few seconds of real speech with every downloadable language,
// through the packaged recognizer. Downloads about 1.3 GB of packs and short
// FLEURS clips (google/fleurs, CC BY 4.0) to portable/language-packs/.
// Run npm run test:packs, or pass pack names to check only those.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { speechPacks } from '../engine/languages.js';
import { foldLabel } from '../engine/fold.js';
import { applyEvents, wordsToText } from '../src/transcript.js';

const assets = new URL('../public/', import.meta.url);
const cache = new URL('../portable/language-packs/', import.meta.url).pathname;
// FLEURS writes Serbian in Latin letters. It has no Albanian, Sinhala, Turkmen, Tatar or Bashkir,
// and one variety of Arabic. Those codes, and alternate spellings, are only checked for output.
const clips = {
  es: 'es_419', it: 'it_it', pt: 'pt_br', fr: 'fr_fr', de: 'de_de', pl: 'pl_pl', cs: 'cs_cz', sk: 'sk_sk', nl: 'nl_nl',
  sv: 'sv_se', 'no-Bokmål': 'nb_no', 'no-Nynorsk': 'nb_no', da: 'da_dk', is: 'is_is', af: 'af_za', ro: 'ro_ro', sq: 'ro_ro',
  hu: 'hu_hu', fi: 'fi_fi', et: 'et_ee', el: 'el_gr', bg: 'bg_bg', sr: 'sr_rs', 'sr-Latn': 'sr_rs', hr: 'hr_hr', bs: 'bs_ba',
  sl: 'sl_si', mk: 'mk_mk', be: 'be_by', lt: 'lt_lt', lv: 'lv_lv', hi: 'hi_in', 'hi-Deva': 'hi_in', mr: 'mr_in', 'mr-Deva': 'mr_in',
  ur: 'ur_pk', bn: 'bn_in', gu: 'gu_in', pa: 'pa_in', si: 'ta_in', or: 'or_in', as: 'as_in', ta: 'ta_in', te: 'te_in', kn: 'kn_in',
  ml: 'ml_in', 'zh-Hans': 'cmn_hans_cn', 'zh-Hant': 'cmn_hans_cn', ja: 'ja_jp', 'ja-Hira': 'ja_jp', 'ja-Kana': 'ja_jp', yue: 'yue_hant_hk',
  ko: 'ko_kr', fa: 'fa_ir', am: 'am_et', 'ku-Kurmanji': 'ckb_iq', 'ku-Sorani': 'ckb_iq', he: 'he_il', id: 'id_id', ms: 'ms_my', vi: 'vi_vn',
  th: 'th_th', lo: 'lo_la', my: 'my_mm', km: 'km_kh', tr: 'tr_tr', az: 'az_az', 'uz-Latn': 'uz_uz', 'uz-Latin-Russian': 'uz_uz', 'uz-Cyrl': 'uz_uz',
  kk: 'kk_kz', ky: 'ky_kg', tg: 'tg_tj', tk: 'tr_tr', mn: 'mn_mn', tt: 'kk_kz', ba: 'kk_kz', ka: 'ka_ge', hy: 'hy_am',
};
const unscored = /^(?:sq|si|tk|tt|ba|no-Nynorsk|sr|hi-Deva|mr-Deva|zh-Hant|ja-.+|ku-Kurmanji|uz-(?:Latin-Russian|Cyrl)|ar-.+)$/;

if (!isMainThread) {
  globalThis.self = globalThis;
  globalThis.postMessage = data => parentPort.postMessage(data);
  globalThis.fetch = async path => new Response(await readFile(new URL(path, assets)));
  await import('../public/recognizer.js');
  parentPort.on('message', data => self.onmessage({ data }));
} else {
  const selected = process.argv.slice(2);
  const packs = Object.values(speechPacks).filter(pack => pack.name !== 'en-ru-uk' && (!selected.length || selected.includes(pack.name)));
  mkdirSync(cache, { recursive: true });
  const curl = (url, ...args) => execFileSync('curl', ['-sSfL', '--retry', '3', ...args, url], { maxBuffer: 2 ** 28 });

  function packBytes(pack) {
    const path = cache + pack.name + '.tzf.gz';
    if (!existsSync(path)) curl(pack.url, '-o', path);
    const bytes = readFileSync(path);
    assert.equal(bytes.length, pack.size, pack.name);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), pack.digest, pack.name);
    return bytes;
  }

  // The archive is a stream of WAV files. Its first few megabytes are enough.
  function speech(config, lang) {
    const directory = cache + 'fleurs-' + config + '/';
    const base = 'https://huggingface.co/datasets/google/fleurs/resolve/main/data/' + config;
    if (!existsSync(directory + 'dev.tsv')) {
      mkdirSync(directory, { recursive: true });
      const start = curl(base + '/audio/dev.tar.gz', '-r', '0-5000000');
      try { execFileSync('tar', ['-xzf', '-', '-C', directory, '--strip-components=1', '--wildcards', '*.wav'], { input: start, stdio: ['pipe', 'ignore', 'ignore'] }); }
      catch { /* The range ends in the middle of a file. */ }
      writeFileSync(directory + 'dev.tsv', curl(base + '/dev.tsv'));
    }
    const rows = new Map(readFileSync(directory + 'dev.tsv', 'utf8').split('\n').map(line => line.split('\t')).map(r => [r[1], r[3]]));
    const result = [];
    for (const name of readdirSync(directory).sort()) {
      if (!name.endsWith('.wav') || !rows.has(name)) continue;
      const wav = readFileSync(directory + name);
      const start = wav.indexOf('data') + 8, size = wav.readUInt32LE(start - 4), format = wav.readUInt16LE(20);
      if (start + size > wav.length || wav.readUInt32LE(24) !== 16000) continue; // Cut off by the range.
      const float = format === 3, step = float ? 4 : 2;
      result.push({ text: rows.get(name), samples: Float32Array.from({ length: size / step },
        (_, i) => float ? wav.readFloatLE(start + i * 4) : wav.readInt16LE(start + i * 2) / 32768) });
    }
    result.sort((a, b) => a.samples.length - b.samples.length).splice(unscored.test(lang) ? 1 : 2);
    assert.ok(result.length, 'No speech for ' + config);
    return result;
  }

  const letters = text => [...foldLabel(text).replace(/[^\p{L}\p{M}\p{N}]/gu, '')];
  function distance(a, b) {
    let row = b.map((_, i) => i + 1);
    for (const [i, x] of a.entries()) {
      let corner = i, left = i + 1;
      row = row.map((above, j) => {
        left = Math.min(above + 1, left + 1, corner + (x !== b[j]));
        corner = above;
        return left;
      });
    }
    return row.at(-1) ?? a.length;
  }

  const poor = [];
  for (const pack of packs) {
    const worker = new Worker(new URL(import.meta.url));
    const until = async (type, receive) => {
      for (;;) {
        const [data] = await once(worker, 'message');
        if (data.type === 'error') throw new Error(pack.name + ': ' + data.message);
        receive?.(data);
        if (data.type === type) return data;
      }
    };
    const bytes = Uint8Array.from(packBytes(pack));
    worker.postMessage({ type: 'init', lang: Object.keys(pack.languages)[0], pack: bytes.buffer }, [bytes.buffer]);
    await until('ready');
    for (const [lang, name] of Object.entries(pack.languages)) {
      let errors = 0, total = 0, sample = '';
      for (const { text, samples } of speech(clips[lang] || 'ar_eg', lang)) {
        const transcript = { words: [], draft: [] };
        worker.postMessage({ type: 'start', lang });
        await until('started');
        worker.postMessage({ type: 'audio', samples });
        worker.postMessage({ type: 'stop' });
        await until('stopped', data => { if (data.type === 'events') applyEvents(transcript, data.events); });
        const heard = wordsToText(transcript.words);
        assert.ok(heard.trim(), name + ' returned no text');
        errors += distance(letters(text), letters(heard));
        total += letters(text).length;
        sample ||= heard;
      }
      const rate = Math.round(100 * errors / total);
      const scored = !unscored.test(lang);
      if (scored && rate > 25) poor.push(name + ' ' + rate + '%');
      console.log([lang, name, scored ? rate + '% character errors' : 'output only', sample.slice(0, 70)].join(' · '));
    }
    await worker.terminate();
  }
  assert.deepEqual(poor, [], 'Too many character errors');
}
