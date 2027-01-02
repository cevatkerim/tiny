// Compare labels and speech across keyboards, scripts and typography. This is
// for matching only. Never show a folded label to the visitor.
export function foldLabel(value) {
  return value.normalize().toLowerCase().replace(/[ʼ’]/g, "'")
    // Turkish dotted and dotless i differ between capitals, speech and pages.
    .replace(/ı/g, 'i').replace(/i\u0307/g, 'i')
    // Optional Arabic and Hebrew vowel marks, stretching, and Persian letters.
    .replace(/[\u064b-\u0652\u0640\u0591-\u05bd\u05bf-\u05c7]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک');
}

// People often type “goster” for “göster”. Letters keep their positions, so a
// match can be cut from the original. Other scripts need their marks.
export function withoutAccents(value) {
  return value.replace(/[\u00c0-\u024f\u1e00-\u1eff]/gu, letter => letter.normalize('NFD')[0]);
}

// Several scripts have no spaces between words. Use the browser's dictionary
// for them. Elsewhere keep combining vowel signs attached to their letters.
const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
let segmenter;
export function splitWords(value) {
  if (unspaced.test(value) && globalThis.Intl?.Segmenter) {
    segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
    return [...segmenter.segment(value)].filter(part => part.isWordLike).map(part => part.segment);
  }
  return value.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) || [];
}

// “ayarları” should reach “Ayarlar”. Endings vary, so accept a few extra
// letters after a shared beginning, outside English only.
export function sameStem(a, b) {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.length - short.length <= 3 && long.startsWith(short);
}

// Looser still, for form labels and commands: no accents or vowel points.
// Indic vowel signs and Japanese and Korean letters stay whole.
const accents = /[\u0300-\u036f\u0591-\u05c7\u0640\u064b-\u065f\u0670\u093c\u09bc]/g;
export const foldLetter = letter => foldLabel(letter).normalize('NFKD').replace(accents, '').normalize('NFC')
  // Hindi and Bengali spell many words with either a short or a long vowel.
  .replace(/[يى]/g, 'ی').replace(/\u09c0/g, '\u09bf').replace(/\u0940/g, '\u093f').replace(/\u09c2/g, '\u09c1').replace(/\u0942/g, '\u0941').replace(/\u200c/g, ' ');

// Levenshtein distance for short, normalized labels.
export function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let corner = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(above + 1, row[j - 1] + 1, corner + (a[i - 1] !== b[j - 1]));
      corner = above;
    }
  }
  return row[b.length];
}
