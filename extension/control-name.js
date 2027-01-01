import { foldLabel } from '../engine/articles.js';
import { grid, opaque, privateNode, sensitive, words, withoutBadge } from '../engine/discover.js';

const privateArea = grid + ',form,input,textarea,select,option,output,[contenteditable],[role="textbox"],' +
  '[role="searchbox"],[role="combobox"],[role="listbox"],[role="spinbutton"],[role="slider"],' +
  'article,[role="article"],[role="feed"],[role="log"],[role="comment"],[data-user-generated],[data-user-content],' +
  '[data-user-id],[data-comment],[data-nosnippet],[data-sensitive],[data-private],[data-guide-ignore],[data-tiny-assistant]';
const staticLabel = 'label,span,div,p,b,bdi,strong,i,em,small,u,abbr,mark,sub,sup,title,h1,h2,h3,h4,h5,h6,br';
const personal = /\b(?:author|recipient|sender|comment|user (?:content|generated)|(?:chat|message|post) (?:body|text|content|preview))\b/i;
const clean = value => value.normalize('NFKC').replace(/[\u200b\u00ad\ufeff]/g, '').replace(/\s+/g, ' ').trim();

// Check one element. Callers walk the composed ancestors of the control itself.
export function privateLabelNode(el) {
  if (el.matches(privateArea) || privateNode(el)) return true;
  const meta = words(el.id + ' ' + (el.getAttribute('class') || ''));
  return personal.test(meta) || sensitive.test(meta);
}

function privateReference(ref) {
  for (let node = ref; node; node = node.assignedSlot || node.parentElement || node.getRootNode().host) {
    if (node.localName !== 'form' && privateLabelNode(node)) return true;
  }
  return false;
}

class Skip extends Error {}

// Only short, static labels for local highlighting. Never read field values,
// surrounding prose or arbitrary hidden text to fill in a missing name.
export function controlName(el, field = false, choice) {
  const doc = el.ownerDocument, view = doc.defaultView;
  const names = new Map(), icons = [];
  let budget = 96, range, bounds;
  function add(raw, source, required = false) {
    if (raw.length > 256) throw new Skip('Label too long.');
    const text = clean(raw);
    if (opaque(text) || sensitive.test(words(text)) || /\b(?:www\.|[\w-]+\.(?:com|org|net)\/)/i.test(text)) {
      throw new Skip('Sensitive or identifying label.');
    }
    const name = withoutBadge(text);
    if (name.length > 48 || text.length > 96) throw new Skip('Label too long.');
    if (!/\p{L}/u.test(name)) {
      if (required) throw new Skip('Invalid accessible label.');
      return;
    }
    const key = foldLabel(name);
    if (!names.has(key)) names.set(key, { name, source });
  }

  function read(root, reference = false) {
    const painted = [], spoken = [];
    function walk(node, visible, audible, badge) {
      if (--budget < 0) throw new Skip('Label too complex.');
      if (node.nodeType === 3) {
        if (node.length > 256) throw new Skip('Label too long.');
        const text = clean(node.data);
        if (!text || badge && /^\d{1,3}\+?$/.test(text)) return;
        if (audible) spoken.push(text);
        if (visible) {
          // Glyphs have a box even under display:contents or a nested slot.
          range ??= doc.createRange();
          range.selectNodeContents(node);
          const box = range.getBoundingClientRect();
          bounds ??= el.getBoundingClientRect();
          if (box.height >= 3 && box.width >= 1 && (!bounds.width ||
              box.right > bounds.left && box.left < bounds.right && box.bottom > bounds.top && box.top < bounds.bottom)) {
            painted.push(text);
          }
        }
        return;
      }
      if (node.nodeType !== 1 || reference && node === el || node === choice) return;
      if (privateLabelNode(node)) throw new Skip('Private or editable label.');
      if (node !== el && node.matches('a[href],button,[role="button"],[role="link"],[role="tab"],[onclick]')) {
        throw new Skip('Label includes another control.');
      }
      if (reference) {
        if (node.shadowRoot || !node.matches(staticLabel) || node.matches('[aria-live],[aria-labelledby],[role="status"],[role="alert"]')) {
          throw new Skip('Non-static label reference.');
        }
      } else {
        if (node.matches('script,style,noscript,template,iframe,object,canvas')) return;
        const style = view.getComputedStyle(node);
        if (node.hidden || style.display === 'none' || style.visibility !== 'visible' ||
            style.contentVisibility === 'hidden' || style.opacity === '0') return;
        audible &&= !node.matches('[aria-hidden="true" i]');
        visible &&= style.clipPath === 'none' && style.clip === 'auto';
        if (visible && style.display !== 'contents' && style.overflow !== 'visible') {
          const box = node.getBoundingClientRect();
          visible = box.width > 2 && box.height > 2;
        }
        if (node.matches('img,svg,[role="img"]')) {
          if (!audible) return;
          if (node !== el && node.hasAttribute('aria-label')) icons.push([node.getAttribute('aria-label'), 'aria-label']);
          if (node.hasAttribute('alt')) icons.push([node.getAttribute('alt'), 'Image alt']);
          const title = node.querySelector(':scope > title');
          if (title) icons.push([read(title, true), 'SVG title']);
          return;
        }
      }
      badge ||= node !== el && (node.matches('sup,[class*="badge" i]') ||
        !node.firstElementChild && node.matches('[aria-hidden="true" i]'));
      // Traverse each slot itself so private wrappers and fallback content
      // are checked even when an assigned node is another slot.
      const assigned = node.localName === 'slot' ? node.assignedNodes() : null;
      const children = assigned?.length ? assigned : (node.shadowRoot || node).childNodes;
      if (children.length > budget) throw new Skip('Label too complex.');
      for (const child of children) walk(child, visible, audible, badge);
    }
    walk(root, !reference, true, false);
    if (reference) return spoken.join(' ');
    if (painted.length > 1 && /^\d{1,3}\+? (?:new|unread)(?: (?:notifications?|messages?|items?))?$/i.test(painted[0])) {
      painted.shift();
    }
    add(painted.join(' '), 'Visible text');
    return spoken.join(' ');
  }

  try {
    // A field may have a static label. Never read its children, which can
    // include selected options or its current value.
    const spoken = field ? '' : read(el);
    const ids = el.getAttribute('aria-labelledby');
    const reflected = el.ariaLabelledByElements;
    if (ids !== null || reflected?.length) {
      const tree = el.getRootNode();
      if (ids?.length > 256) throw new Skip('Label reference too long.');
      // Explicitly assigned references can have an empty IDREF attribute.
      // For attribute values, check every ID (reflection drops missing IDs).
      const refs = ids?.trim() ? ids.trim().split(/\s+/).map(id => {
        const ref = tree.getElementById(id);
        if (!ref || tree.querySelectorAll('#' + view.CSS.escape(id)).length !== 1) {
          throw new Skip('Missing or ambiguous label reference.');
        }
        return ref;
      }) : reflected || [];
      if (refs.length > 4 || new Set(refs).size !== refs.length) throw new Skip('Ambiguous label reference.');
      const text = refs.map(ref => {
        if (ref.getRootNode() !== tree || ref.contains(el)) throw new Skip('Unsafe label reference.');
        if (privateReference(ref)) throw new Skip('Private label reference.');
        const value = read(ref, true);
        if (!value) throw new Skip('Empty label reference.');
        return value;
      });
      add(text.join(' '), 'aria-labelledby', true);
    }
    if (el.hasAttribute('aria-label')) add(el.getAttribute('aria-label'), 'aria-label', true);
    if (el.labels?.length) {
      if (el.labels.length > 4 || [...el.labels].some(privateReference)) throw new Skip('Unsafe native label.');
      add([...el.labels].map(label => read(label, true)).join(' '), 'Native label');
    }
    if (ids === null && !el.hasAttribute('aria-label')) add(spoken, 'Accessible text');
    for (const icon of icons) add(...icon);
    if (el.hasAttribute('title')) add(el.getAttribute('title'), 'Title');
    // A wrapping <label> may contain its own hidden radio. Only skip the
    // exact verified input. Check its ARIA references and titles separately.
    if (choice && (choice.matches('[aria-label],[aria-labelledby],[title]') || choice.ariaLabelledByElements?.length)) {
      const label = controlName(choice, true);
      if (label.reason) return label;
      for (const text of [label.name, ...label.aliases]) add(text, label.source);
    }
    const [primary, ...rest] = names.values();
    if (!primary) return { reason: 'No short control label.' };
    return { ...primary, aliases: rest.map(entry => entry.name) };
  } catch (error) {
    return { reason: error instanceof Skip ? error.message : 'Label unavailable.' };
  }
}
