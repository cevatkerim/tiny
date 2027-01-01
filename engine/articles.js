import { foldLabel, sameStem, splitWords } from './fold.js';
import { skipWords } from './phrases.js';
export { foldLabel };

// Article search is a retrieval task. A topic can have several good answers,
// and a reply like "the story about X" shouldn't activate a site's About link.
const topicRequest = /\b(?:articles?|story|stories|posts?|headlines?|news|read|(?:something|anything) (?:about|around|on))\b/i;
const headlineRequest = /^(?:стат(?:ья|ью|ьи|тя|тю|ті)|новости|новость|новини|новину)(?:\s+(?:(?:про|об|о)\s+)?(.+))?$/;
const filler = new Set(('please can could will would should i we you is are was were my our here there this that these those your ' +
  'the and or an of in at to from by on about around with for as it me any some show want like need find see look looking ' +
  'search get take go highlight point locate have read tell open give link page articles article stories story headlines headline ' +
  'news post posts latest recent related something anything one ones more what which who where how do does did regarding ' +
  'covering called titled than out up into just has am interested new right now going mentions mentioning talks talking ' +
  'wrote written concerning discusses discussing stuff things').split(' '));

function terms(value, language) {
  const skip = skipWords(language);
  const clean = foldLabel(value).replace(/'(?:s|re|ve|ll)\b/g, '').replace(/\bspace[ -]?walk(ing)?/g, 'spacewalk')
    .replace(/\bextra[ -]?vehicular activit(?:y|ies)\b/g, 'spacewalk');
  return new Set(splitWords(clean).filter(w => (w.length > 1 || /\p{Script=Han}/u.test(w)) && !filler.has(w) && !skip.has(w)).map(w =>
    w.endsWith('ies') && w.length > 4 && w !== 'movies' ? w.slice(0, -3) + 'y'
      : w.length >= 4 && !/(ss|us|is|os)$/.test(w) ? w.replace(/s$/, '') : w));
}

// Prefer literal topic words over related vocabulary and section names.
// No site-specific titles, selectors or destinations are needed.
const families = [
  'car vehicle auto automobile automotive sedan suv ev truck', 'spacewalk eva',
  'astronaut cosmonaut', 'movie cinema film', 'electric ev',
  'tech technology', 'gaming game videogame', 'health medical medicine',
  'cybersecurity security', 'mobile smartphone phone', 'climate warming',
].map(group => new Set(group.split(' ')));

export function rankArticles(text, entries, destination, language = 'en') {
  const articles = entries.filter(item => item.kind === 'article');
  const cyrillic = /\p{Script=Cyrillic}/u.test(text);
  const request = destination.match(headlineRequest);
  const explicit = !!request || topicRequest.test(text);
  if (/\b(?:menu|section|button|field|input|navigation|control)\b/i.test(text) && !/\b(?:about|around)\b/i.test(text)) return;
  if ((cyrillic || destination !== text.toLowerCase().replace(/[.!?]+$/, '')) &&
      entries.some(i => i.kind !== 'article' && foldLabel(i.name) === destination)) return;
  // Don't turn a missing story into a request to click a search icon.
  if (!articles.length) {
    if (explicit && !/^read\s+(?:more|later)/i.test(text)) return { local: null, ordered: [], matches: [] };
    return;
  }

  const topic = text.match(/\b(?:about|around|related to|regarding)\s+(.+)/i)?.[1];
  const subject = request ? request[1] || '' : cyrillic ? destination : text;
  const topics = terms(topic || subject, language);
  const hits = articles.map(item => {
    const title = terms(item.name, language);
    const section = terms(item.section || '', language);
    let score = cyrillic && foldLabel(item.name) === destination ? 7 : 0, matched = 0;
    for (const word of topics) {
      if (title.has(word)) score += 12;
      else if (families.some(group => group.has(word) && [...group].some(term => title.has(term)))) score += 6;
      else if (language !== 'en' && [...title].some(term => sameStem(term, word))) score += 8;
      else if (section.has(word)) score += 3;
      else continue;
      matched++;
    }
    return { item, score, matched };
  }).sort((a, b) => b.score - a.score);

  // Loose overlap in a longer command is useful for shortlisting, but not
  // enough to skip the resolver and highlight a possibly unrelated story.
  const best = Math.max(...hits.map(hit => hit.matched));
  const minimum = /\bor\b/i.test(text) ? 1 : Math.max(1, best, Math.ceil(topics.size / 2));
  const matches = hits.filter(hit => hit.matched >= minimum).map(hit => hit.item);
  if (!best && !explicit && !topic) return;
  if (!topics.size && explicit) matches.push(...articles);
  return { local: matches[0] ?? null, ordered: hits.map(hit => hit.item), matches };
}
