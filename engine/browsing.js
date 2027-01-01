// Only complete user commands can authorize an action. Never feed model
// output, page labels, or a partial speech transcript through this parser.
export function browsingAction(text) {
  const command = text.toLowerCase().trim().replace(/\s+/g, ' ')
    .replace(/[.!?…]+$/, '').trim().replace(/^please,? /, '').replace(/,? please$/, '');
  const click = command.match(/^(?:(right|left)[ -])?click(?: (?:it|that|this|on it|on that))?$/);
  if (click) return click[1] === 'right' ? 'context' : 'click';
  const scroll = command.match(/^scroll (?:the page )?(?:(up|down)|(?:to )?(?:the )?(top|bottom))$/);
  if (scroll) return scroll[1] || scroll[2];
  if (/^(?:take (?:a )?)?screen ?shot$/.test(command)) return 'screenshot';
  return null;
}
