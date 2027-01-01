export function applyEvents(state, events, onCommit) {
  for (const event of events) {
    if (event.type === 'partial') {
      state.draft = [...event.open, ...event.tail];
    } else if (event.type === 'commit') {
      state.words.push(...event.words);
      state.draft = [];
      onCommit?.(wordsToText(event.words));
    } else if (event.type === 'replace') {
      // A replacement revises text already committed. Never send it twice.
      state.words = event.words;
      state.draft = [];
    }
  }
}

export function wordsToText(words, continuing = false) {
  return words.map(({ text, join }, i) => {
    const space = (i || continuing) && !join && !text.startsWith('\n') && !words[i - 1]?.text.endsWith('\n');
    return (space ? ' ' : '') + text;
  }).join('');
}

function pad(number, length = 2) {
  return String(number).padStart(length, '0');
}

export function clock(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map(n => pad(n)).join(':');
}

export function exportText(words, format) {
  if (format === 'txt') return wordsToText(words);
  const srt = format === 'srt';
  const stamp = ms => clock(ms / 1000) + (srt ? ',' : '.') + pad(ms % 1000, 3);
  const cues = [];
  let start = 0;
  let previousEnd = 0;
  for (let i = 0; i < words.length; i++) {
    const { end, text } = words[i];
    const next = words[i + 1];
    if (!next || next.start - end > 0.6 || end - words[start].start >= 4 ||
      i - start >= 10 || /[.!?]$/u.test(text)) {
      const from = Math.max(previousEnd, Math.round(words[start].start * 1000));
      previousEnd = Math.max(from + 1, Math.round(end * 1000));
      const range = stamp(from) + ' --> ' + stamp(previousEnd);
      const caption = wordsToText(words.slice(start, i + 1)).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
      cues.push((srt ? (cues.length + 1) + '\n' : '') + range + '\n' + caption);
      start = i + 1;
    }
  }
  return (srt ? '' : 'WEBVTT\n\n') + cues.join('\n\n') + '\n';
}
