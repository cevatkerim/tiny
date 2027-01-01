import { opaque, words } from './discover.js';

// Only public reading matter. Never use body.innerText, form values,
// accessibility labels, arbitrary metadata, URLs or image alternatives.
const excluded = [
  'head,title,script,style,noscript,template,iframe,object,embed,canvas,svg,math,video,audio',
  'nav,aside,footer,menu,dialog,form,fieldset,label,input,textarea,button,select,option,output',
  'table,address,blockquote,pre,code,time,details:not([open]),[hidden],[inert],[popover]',
  '[aria-hidden="true" i],[aria-modal="true" i],[contenteditable]:not([contenteditable="false"])',
  '[data-nosnippet],[data-guide-ignore],[data-private],[data-sensitive],[data-personal]',
  '[data-user-id],[data-user-generated],[data-author],[data-comment],[data-comment-id]',
  '[rel~="author" i],[rel~="ugc" i],[itemtype*="Person"],[itemtype*="Comment"],[itemtype*="Review"]',
  '[href^="mailto:" i],[href^="tel:" i],[href^="javascript:" i]',
  ...['navigation','banner','contentinfo','complementary','menu','form','search','grid','row','textbox',
    'button','dialog','alert','alertdialog','comment','application','listbox'].map(role => '[role="' + role + '"]'),
].join(',');
const privateArea = /\b(?:private|confidential|personal|accounts?|profiles?|dashboard|billing|inbox|messages?|contacts?|avatar|user(?:name| menu| details| generated)?|members?|chat|forum|threads?|replies|reply|comments?|discussion|feedback|ugc|reviews?|testimonial|patient|author|byline|by line|contributors?|signature|credits?)\b/i;
const boilerplate = /\b(?:noindex|nosnippet|visually hidden|sr only|screen reader|breadcrumbs?|toolbar|action bar|pagination|menu|sidebar|footer|masthead|navigation|nav|toc|cookie|consent|newsletter|subscribe|advertisement|sponsor|social links|share buttons|related (?:posts|content|links)|recommended)\b/i;
const confidential = /\b(?:password|passphrase|passcode|credentials?|bearer|private key|api key|secret|token|security code|one time code|ssn|cvv|credit card|your balance|your address|account number|routing number|date of birth|signed in as|welcome back|written by|posted by|edited by|published by|confidential)\b/i;
const restrictedHeading = /\b(?:discussion|comments?|replies|testimonials?|customer reviews?|user reviews?|ratings and reviews|feedback|related articles?|private|confidential|dashboard|inbox|your account)\b|^(?:reviews|author|byline|forum|contact us)\b/i;
const url = /\b(?:javascript|data|mailto|tel|file):|\/\/|(?:^|\s)\/[\w-]+|\b[a-z\d-]+\.[a-z]{2,}\b/i;
const skipLine = /^(?:by\s|read more(?:$|:)|learn more$|skip to |sign (?:up|in)$|log (?:in|out)$|back to top|all rights reserved|accept cookies|editor['’]s note|republished |download app|[←→©])/i;
const heading = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
const blocks = 'main,article,section,div,p,li,dt,dd,figcaption,summary,[role="paragraph"],[itemprop="description"]';
const clean = text => text.replace(/\s+/g, ' ').replace(/ ([,.!?;:])/g, '$1').trim();
const unsafe = text => opaque(text) || url.test(text) || confidential.test(words(text));

function indexable(root) {
  for (const meta of root.querySelectorAll('meta[content]')) {
    const name = meta.getAttribute('name') || meta.getAttribute('http-equiv') || '';
    if (/^refresh$/i.test(name)) return false;
    if (/^(?:robots|x-robots-tag)$/i.test(name.trim()) &&
        /\b(?:noindex|nosnippet|noarchive|none|noai|max-snippet\s*:\s*0)\b/i.test(meta.content)) return false;
  }
  return true;
}

// Detached HTML has no computed style. Respect simple embedded hiding rules
// without installing stylesheets, resolving @imports or touching the live DOM.
function hidingSelectors(root) {
  const selectors = [];
  for (const style of root.querySelectorAll('style')) {
    for (const rule of style.textContent.slice(0, 100000).split('}')) {
      const [names, body] = rule.split('{');
      if (!body || !/(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s|;|$))/i.test(body)) continue;
      for (const name of names.split(',')) {
        const simple = name.trim();
        if (/^[.#]?[a-z_][\w-]{0,80}$/i.test(simple)) selectors.push(simple);
        if (selectors.length === 64) return selectors.join(',');
      }
    }
  }
  return selectors.join(',');
}

function omitted(node, view, hidden) {
  if (node.matches(excluded) || hidden && node.matches(hidden)) return true;
  if (node.matches('header') && !node.closest('main,article,[role="main"]')) return true;
  const classes = (node.getAttribute('class') || '').replace(/\boverflow-hidden\b/g, '');
  const markers = words([classes, node.id, node.getAttribute('itemprop'), node.getAttribute('aria-label'),
    node.getAttribute('data-testid')].join(' '));
  if (privateArea.test(markers) || boilerplate.test(markers) ||
      (!view && /\b(?:hidden|d none|visuallyhidden)\b/i.test(markers))) return true;
  const style = view ? view.getComputedStyle(node) : node.style;
  return style.display === 'none' || /^(hidden|collapse)$/.test(style.visibility) ||
    style.opacity === '0' || style.contentVisibility === 'hidden' ||
    style.clip && style.clip !== 'auto' || style.clipPath && style.clipPath !== 'none';
}

function passages(title, lines) {
  let text = lines.join('\n');
  if (text.length < 36) return [];
  // Keep short pages granular. A single paragraph may contain the only
  // mention of a topic, surrounded by unrelated instructions.
  const capacity = Math.min(860 - title.length - 1, Math.max(330, Math.ceil(text.length / 6)));
  const chunks = [];
  while (text) {
    let stop = capacity;
    if (text.length > capacity) {
      stop = text.lastIndexOf('\n', capacity);
      if (stop < capacity / 2) stop = text.lastIndexOf(' ', capacity);
      if (stop < capacity / 2) stop = capacity;
    }
    const chunk = text.slice(0, stop).trim();
    chunks.push(title + '\n' + chunk);
    text = text.slice(stop).trimStart();
  }
  // Sample across long reference pages so late sections stay searchable.
  return chunks.length <= 8 ? chunks : Array.from({ length: 8 }, (_, i) => chunks[Math.round(i * (chunks.length - 1) / 7)]);
}

export function pagePassages(source, title) {
  if (typeof title !== 'string' || title.length > 200 || !clean(title) || unsafe(title)) return [];
  title = clean(title);
  let root = source;
  if (typeof source === 'string') {
    if (!source || source.length > 8 * 1024 * 1024) return [];
    // Template contents live in an inert document. Nothing is adopted into
    // the current page, including custom elements, scripts or resource tags.
    const detached = document.implementation.createHTMLDocument('');
    const template = detached.createElement('template');
    // Fragment parsing drops <html> and <body> tags. Keep their privacy
    // markers and visibility attributes as ordinary inert wrappers.
    template.innerHTML = source.replace(/<(\/?)(?:html|body)(?=[\s>])/gi, '<$1div');
    root = template.content;
  }
  if (![Node.DOCUMENT_NODE, Node.DOCUMENT_FRAGMENT_NODE].includes(root?.nodeType) || !indexable(root)) return [];
  const view = root.defaultView;
  const hidden = view ? '' : hidingSelectors(root);
  const scope = root.querySelector('main,[role="main"]') || root.body || root;
  for (let node = scope.parentElement; node; node = node.parentElement) if (omitted(node, view, hidden)) return [];

  const lines = new Set();
  let visited = 0, length = 0, blockedLevel = 0;
  let pending = [];
  function flush(level = 0) {
    const line = clean(pending.join(' '));
    pending = [];
    if (!line) return;
    if (level && blockedLevel && level <= blockedLevel) blockedLevel = 0;
    if (blockedLevel) return;
    if (level && (restrictedHeading.test(line) || boilerplate.test(line))) {
      blockedLevel = level;
      return;
    }
    if (line === title || line.length < 3 || unsafe(line) || skipLine.test(line) || lines.has(line)) return;
    lines.add(line);
    length += line.length;
  }

  function walk(node, depth, collect) {
    if (depth > 48 || ++visited > 16000 || length >= 40000 || lines.size >= 500) return;
    if (node.nodeType === Node.TEXT_NODE) {
      if (collect && node.length <= 40000) pending.push(node.nodeValue);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    const element = node.nodeType === Node.ELEMENT_NODE;
    const level = element && node.matches(heading) ? Number(node.getAttribute('aria-level') || node.localName[1]) || 2 : 0;
    if (element && omitted(node, view, hidden)) {
      // Some sites mark just the heading, not its following paragraphs.
      if (level && privateArea.test(words(node.id + ' ' + node.getAttribute('class')))) {
        flush();
        blockedLevel = Math.min(level, blockedLevel || level);
      }
      return;
    }
    const block = level || element && node.matches(blocks);
    if (block) flush();
    for (const child of node.childNodes) {
      if (visited >= 16000 || length >= 40000 || lines.size >= 500) break;
      walk(child, depth + 1, collect || !!block);
    }
    if (block) flush(level);
  }
  walk(scope, 0, false);
  return passages(title, [...lines]);
}
