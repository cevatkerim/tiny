// Exclude personal areas and operations even when a URL looks like a static page.
const personal = /\b(?:personal|private|confidential|inbox|messages?|mail|chats?|forums?|comments?|replies|threads?|discussions?|accounts?|profiles?|users?|members?|patients?|customers?|contacts?|dashboard|workspace|admin|orders?|billing|payments?|invoices?|receipts?|balance|bank|cart|basket|settings|preferences|notifications?|saved|favorites?|bookmarks?|subscriptions?|credentials?|passwords?|passcode|secrets?|tokens?|keys?|session|auth|oauth|sso|username|email|address|phone|otp|pin|signature|nonce|csrf|id|uuid|api)\b/i;
const actions = /\b(?:log ?(?:in|out|off)|sign ?(?:in|out|up|off)|register|subscribe|unsubscribe|delete|destroy|remove|revoke|reset|cancel|pay|buy|purchase|check ?out|pre ?order|orders?|cart|basket|transfer|send|submit|confirm|accept|authorize|execute|approve|activate|deactivate|disable|enable|download|upload|export|import|edit|create|invite|verify|grant|join|leave|connect|disconnect|save|add|follow|unfollow|actions?|redirects?|callback|return|url|commands?|mutations?|purge|erase|wipe|discard|reorder|publish|unpublish|redeem|enroll|donate|refund)\b/i;

// Some sites name the operation without separators, e.g. /addtocart.
export const namedOperation = /\b(?:(?:add|move|remove)(?:to|from)?(?:cart|bag|basket|wishlist|favorites?)|(?:place|complete|submit|confirm|cancel|process)order|(?:add|remove|update|delete|create|archive|clear|restore|edit|save|reset|empty|send)(?:item|record|product|page|entry|post|file|user|account|list|cart|basket|task|project|document|changes|password|invite|all)|(?:buy|pay|order|checkout|join|subscribe|book|apply)now|(?:start|begin|complete|proceedto)checkout|oneclick(?:buy|order|purchase)?)\b/i;

export function operationPath(value) {
  const words = value.replace(/[-_+]/g, ' ');
  return actions.test(words) || namedOperation.test(words) ||
    /\/(?:share|like|apply|react|vote|reply|unlock|request|restore|archive-all|clear|empty|run|trigger|toggle|dispatch|invoke|commit|install|uninstall|update|change|reserve|charge|mute|block|report-abuse|mark-read)(?:[./?#]|$)/i.test(value);
}

export function restrictedContent(value) {
  const words = value.replace(/[-_+]/g, ' ');
  return personal.test(words) || operationPath(value) ||
    /^\/(?:history|activity|recent)(?:[./]|$)/i.test(value) ||
    /\/(?:me|my|cards?)(?:[./]|$)/i.test(value);
}

// Additional static formats for public guides. Only explicit version segments
// may contain digits, never an arbitrary ID. Ordinary paths use safeRoute.
export function staticContentPath(path) {
  if (typeof path !== 'string' || path.length > 160 || !path.startsWith('/') || restrictedContent(path)) return false;
  const html = /\.html?$/.test(path);
  const parts = path.slice(1).replace(/(?:\.html?|\/)$/, '').split('/');
  if (parts.length > 6) return false;
  let versioned = false;
  for (const part of parts) {
    if (!versioned && /^v\d{1,2}(?:\.\d{1,2}){0,2}$/.test(part)) {
      versioned = true;
      continue;
    }
    if (part.length > 48 || !/^[a-z]{1,20}(?:[-_][a-z]{1,20})*$/.test(part) ||
        /[a-f]{8}|[b-df-hj-np-tv-z]{7}/.test(part) ||
        /^(?:new|update|change|access|next|code)$/.test(part)) return false;
  }
  return html || (versioned && parts.length > 1);
}
