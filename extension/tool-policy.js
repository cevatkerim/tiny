import { wordsOf } from './webmcp.js';

// An annotation is a claim by the site. Even with the user's per-origin
// opt-in, require a recognizable lookup and reject contradictory actions.
const lookup = /^(?:search|find|list|get|look up|lookup|show|check|fetch|read|query|browse|filter|view|inspect)\b|\b(?:details|search|lookup|availability|showtimes|status)$/;
const change = /\b(?:add|apply|book|buy|cancel|charge|checkout|check out|clear|confirm|create|delete|edit|execute|invite|login|logout|order|pay|payment|post|publish|purchase|register|remove|replace|reserve|reset|save|send|share|sign|submit|subscribe|transfer|update|upload|write)\b/;

export function voicePolicy(tool, args) {
  const name = wordsOf(tool.name);
  const keys = Object.keys(args).map(wordsOf);
  if (keys.some(key => change.test(key))) return;
  const cart = /^add (?:item |product )?to (?:shopping )?(cart|basket|wish list|wishlist)$/.exec(name);
  if (cart) {
    // Never speak arbitrary site text. Read back the validated count and
    // show the exact product and remaining inputs in the review.
    const item = /^(?:(?:product|item|variant)(?: id| name)?|sku|id)$/;
    if (keys.filter(key => item.test(key)).length !== 1) return;
    const counts = Object.entries(args).filter(([key]) => /^(?:qty|count|quantity)$/.test(wordsOf(key)));
    const amount = counts[0]?.[1];
    if (counts.length && (counts.length > 1 || !Number.isSafeInteger(amount) || amount < 1)) return;
    const what = !amount ? 'this item' : amount === 1 ? 'one item' : amount + ' items';
    return { question: 'Add ' + what + ' to your ' + cart[1] + '? Say confirm or cancel.' };
  }
  if (name === 'prepare visit') return { question: 'Prepare a visit preview? Say confirm or cancel.' };
  if (tool.readOnly === true && lookup.test(name) && !change.test(name)) return { run: true };
}

// Require the entire reply. A negation, question, or second instruction
// leaves the form open without executing anything.
export function voiceConsent(text) {
  const reply = text.trim().toLowerCase().replace(/[.!]$/, '').replace(/\s+/g, ' ');
  if (/^(?:i |yes,? )?confirm$/.test(reply)) return 'confirm';
  if (/^(?:cancel|no|stop|never mind|nevermind|no,? cancel)$/.test(reply)) return 'cancel';
}
