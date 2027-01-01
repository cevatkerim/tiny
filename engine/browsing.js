// Only complete user commands can authorize an action. Never feed model
// output, page labels, or a partial speech transcript through this parser.
export function browsingAction(text) {
  const command = text.toLowerCase().trim().replace(/\s+/g, ' ')
    .replace(/[.!?…]+$/, '').trim().replace(/^please,? /, '').replace(/,? please$/, '');
  const click = command.match(/^(?:(right|left)[ -])?click(?: (?:it|that|this|on it|on that))?$/);
  if (click) return click[1] === 'right' ? 'context' : 'click';
  const scroll = command.match(/^scroll (?:the page )?(?:(up|down)|(?:to )?(?:the )?(top|bottom))$/);
  if (scroll) return scroll[1] || scroll[2];
  const history = command.match(/^(?:go )?(back|forward)$/);
  if (history) return history[1];
  if (/^(?:reload|refresh)(?: (?:this |the )?(?:page|tab))?$/.test(command)) return 'reload';
  if (/^zoom (in|out)$/.test(command)) return command;
  if (/^(?:reset (?:the )?zoom|zoom reset|restore default zoom|zoom (?:back )?to (?:default|normal))$/.test(command)) return 'zoom reset';
  // A spoken "zoom to 150 percent" can lose the final unit in TinyASR.
  // Still require a complete zoom instruction with either a unit or to/at.
  const percent = command.match(/^(?:set )?zoom (?:to |at )?(\d{1,3}) ?(?:%|percent)$/) ||
    command.match(/^(?:set )?zoom (?:to|at) (\d{1,3})$/);
  if (percent) return 'zoom ' + percent[1];
  if (/^(?:take (?:a )?)?screen ?shot$/.test(command)) return 'screenshot';
  return null;
}

// Check only a final voice transcript after exact control matching. A
// hesitation followed by an unfinished prompt can match a stray headline
// word. Don't guess the missing subject or rewrite the recorded transcript.
export function incompleteSpeech(text) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  if (!words.length) return true;
  const hesitation = /^(?:ah+|uh+|um+|er+|hm+)$/;
  if (!hesitation.test(words[0])) return false;
  const rest = words.filter(word => !hesitation.test(word)).join(' ');
  return !rest || /^(?:let(?: me| us| s)?|(?:can|could|would) you|show me|i (?:want|would like) to)$/.test(rest);
}
