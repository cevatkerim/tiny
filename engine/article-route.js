// Validate a same-site story link before confirmed navigation. Session
// indexing applies additional restrictions in readablePath.
const sensitive = /\b(?:private|personal|accounts?|profiles?|users?|username|(?:first|last|full)-name|contact|e-?mail|address|phone|pass(?:word|code|wd)|secrets?|tokens?|keys?|auth|oauth|pin|otp|credentials?|session(?:id)?|signature|nonce|csrf|id|uuid|code|api|admin|callback|redirects?|url)\b/;
const action = /\b(?:log-?(?:in|out|off)|sign-?(?:in|out|up|off)|register|delete|destroy|remove|revoke|subscribe|unsubscribe|reset|cancel|pay|purchase|checkout|transfer|send|submit|confirm|accept|authorize|execute|approve|activate|deactivate|disable|enable|download|upload|export|import|edit|create|invite|verify|grant|action|join|leave|connect|disconnect)\b/;
const restrictedSection = /\b(?:new|next|return|save|update|change|add|access|messages?|billing|orders?|cart|payments?)\b/;
const section = /^[a-z]{2,20}(?:-[a-z]{1,20}){0,2}$/;
const headline = /^[a-z0-9]+(?:-[a-z0-9]+){1,31}$/;
const word = /^(?:[a-z]{1,24}|(?:19|20)\d\d)$/;

export function isArticleRoute(href, origin) {
  if (typeof href !== 'string' || typeof origin !== 'string' || href.length > 512 || origin.length > 256) return false;
  // Match raw spelling first. URL parsing alone would normalize dot segments,
  // backslashes and some control characters before we could reject them.
  const raw = /^(?:https?:\/\/[^/?#@\s\\%]+)?(\/[a-z0-9/-]+)$/.exec(href);
  if (!raw || !/^https?:\/\/[^/?#@\s\\%]+\/?$/.test(origin)) return false;
  const path = raw[1];
  try {
    const base = new URL(origin);
    const target = new URL(href, base);
    if (target.origin !== base.origin || target.pathname !== path) return false;
  } catch { return false; }

  if (path.length > 240 || sensitive.test(path) || action.test(path) ||
      /[a-f]{8}|[b-df-hj-np-tv-z]{8}/.test(path)) return false;
  const parts = path.slice(1).replace(/\/$/, '').split('/');
  const title = parts.pop();
  if (title.length > 180 || !headline.test(title)) return false;
  const terms = title.split('-');
  if (!terms.every(s => word.test(s)) || terms.filter(s => /^[a-z]{3,}$/.test(s)).length < 2) return false;

  const hasSection = section.test(parts[0] || '') && !restrictedSection.test(parts[0]);
  if (hasSection) parts.shift();
  // Some publishers use /year/month/day/section/headline. Keep the
  // same section restrictions and validate the date below in either order.
  else if (parts.length === 4 && section.test(parts[3]) && !restrictedSection.test(parts[3])) parts.pop();
  // An undated link needs both a section and a substantial headline.
  if (!parts.length) return hasSection && terms.length >= 3 && title.length >= 16;
  if (parts.length !== 2 && parts.length !== 3) return false;
  const [year, month, day] = parts;
  if (!/^(?:19|20)\d\d$/.test(year) || !/^(?:0[1-9]|1[0-2])$/.test(month)) return false;
  return day === undefined || (/^(?:0[1-9]|[12]\d|3[01])$/.test(day) &&
    Number(day) <= new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate());
}
