import { rankArticles } from './articles.js';
import { foldLabel, sameStem, splitWords } from './fold.js';
import { skipWords } from './phrases.js';

// Lexical fallback when the visitor hasn't connected a provider. No page
// routes, selectors, action IDs or product-specific configuration live here.
const related = [
  'billing bill invoice receipt payment subscription',
  'team member invite colleague teammate people user',
  'usage report export csv spreadsheet analytics',
  'export download csv',
  'overview dashboard home workflow activity',
  'setting preference configuration',
  'notification alert',
  'account profile',
  'date period range calendar timeframe',
].map(group => new Set(group.split(' ')));
const ignored = new Set(('please can could will would i my our the a an for to on of with at me it this where how why is are do does ' +
  'want need find go open show tell take get view see looking navigate point highlight locate click button link page section ' +
  'last past days day seven fourteen thirty week').split(' '));

// Strip common Russian and Ukrainian search prompts for scoring only.
// The original command still goes through the separate navigation checks.
const searchPrompt = /^(?:(?:пожалуйста|будь ласка),?\s+)?(?:найди(?:те)?|знайди|знайдіть|покажи(?:те)?|покажіть|где|де)(?:\s+(?:мне|мені))?\s+/;
const controlPrompt = /^(?:кнопк[ау]|поле|ссылк[ау]|посилання)\s+/;

function words(value, language) {
  const skip = skipWords(language);
  const clean = foldLabel(value).replace(/\bwork[ -]flow\b/g, 'workflow').replace(/\bteam[ -]mate\b/g, 'teammate');
  return new Set(splitWords(clean.replace(/\p{N}+/gu, ' ')).filter(w => !ignored.has(w) && !skip.has(w)).map(w =>
    w.length > 4 && !w.endsWith('ss') ? w.replace(/s$/, '') : w));
}

export function rank(text, entries, language = 'en') {
  const phrase = foldLabel(text);
  const query = phrase.replace(searchPrompt, '');
  const control = query !== phrase && controlPrompt.test(query);
  const subject = control ? query.replace(controlPrompt, '') : query;
  const destination = subject.replace(/^(?:please,? )?(?:go to|navigate to|take me to|open|visit) (?:the )?/, '')
    .replace(/[.!?]+$/, '');
  const articles = !control && rankArticles(text, entries, destination, language);
  if (articles) return articles;
  const tokens = words(subject, language);
  const preferControl = control || /\b(button|field|input|link|control|chart|heading)\b/i.test(text);
  const preferNavigation = /\b(go to|take me to|navigate to|open)\b/i.test(text);
  const results = entries.filter(item => item.kind !== 'article').map(item => {
    const terms = words(item.name, language);
    let score = 0;
    for (const word of tokens) {
      if (terms.has(word)) score += 12;
      else if (related.some(group => group.has(word) && [...terms].some(term => group.has(term)))) score += 4;
      else if (language !== 'en' && [...terms].some(term => sameStem(term, word))) score += 8;
    }
    const nav = item.kind === 'nav';
    if (score) {
      if (item.current) score -= 3;
      else if (nav && !preferControl) score += preferNavigation ? 7 : 2;
      if (!nav && preferControl) score += 3;
      if (item.kind === 'button' || item.kind === 'field') score += 2;
      if (tokens.has('export') && terms.has('export')) score += 8;
      if (tokens.has('invoice') && terms.has('latest')) score += 2;
      if (foldLabel(item.name) === destination) score += 7;
    }
    return { item, score };
  }).sort((a,b) => b.score - a.score);
  const [best, second] = results;
  const clear = best?.score > 0 && best.score !== second?.score;
  return { local: clear ? best.item : null, ordered: results.map(entry => entry.item) };
}
