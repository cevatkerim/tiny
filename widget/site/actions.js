// Optional demo dashboard adapter. A suggested element is never enough to act.
// Validate the current page, the exact control and the complete local command.
export function performDemoAction(element, command) {
  const root = document.querySelector('main');
  if (typeof command !== 'string' || !command.trim() || !(element instanceof HTMLElement) ||
      !root?.contains(element) || !element.getClientRects().length ||
      element.matches(':disabled') || element.closest('dialog, [hidden], [inert], [aria-disabled="true"], [aria-hidden="true"]')) return;

  // Preserve question marks, negations and extra clauses so they fail the
  // whole-command checks. Normalize common variations in speech recognition.
  const text = command.trim().toLowerCase().replace(/\s+/g, ' ')
    .replace(/\bwork[ -]flow\b/g, 'workflow').replace(/\bteam[ -]mate\b/g, 'teammate')
    .replace(/^please,? /, '').replace(/[.!]$/, '').replace(/,? please$/, '');
  const title = root.querySelector('h1')?.textContent.trim();
  const label = element.textContent.trim();
  const actionButton = element === root.querySelector(':scope > .actions > button');

  if (title === 'Billing') {
    const first = root.querySelector('tbody tr');
    if (element !== first?.querySelector('button') || label !== 'Download' ||
        element.getAttribute('aria-label') !== 'Download latest invoice for ' + first.cells[0].textContent.trim() ||
        !/^download (?:(?:my|our|the) )?(?:(?:latest|last|most recent) )?invoice$/.test(text)) return;
    element.click();
    return 'Started the latest sample invoice download.';
  }

  if (title === 'Team') {
    if (!actionButton || label !== 'Invite member' ||
        !/^(?:invite|add) (?:(?:a|my|another) )?(?:new )?(?:teammate|team member|member|colleague|coworker|someone)$/.test(text)) return;
    element.click();
    return 'Opened the demo invitation form.';
  }

  const overview = title === 'Workspace overview';
  if (!overview && title !== 'Usage') return;
  const period = root.querySelector('select[aria-label="Reporting period"]');
  if (!period || period.disabled) return;

  // Accept both “the last seven days of usage” and “usage for the last 7 days”.
  let days;
  const task = text.replace(/ (?:(?:for|over|from) )?(?:the )?(?:last|past) (7|14|30|seven|fourteen|thirty) days(?: of)?\b/, (_, count) => {
    days = { seven: '7', fourteen: '14', thirty: '30' }[count] || count;
    return '';
  });
  const heading = element.matches('h2') && label === (overview ? 'Workflow activity' : 'Daily usage');
  const show = overview
    ? /^(?:show(?: me)?|display|view) (?:(?:my|our|the) )?workflow (?:activity|runs)$/.test(task)
    : /^(?:show(?: me)?|display|view) (?:(?:my|our|the) )?usage(?: report| data)?$/.test(task);
  const exportCsv = !overview && actionButton && label === 'Export CSV' &&
    /^(?:export|download) (?:(?:my|our|the|a) )?usage(?: report| data)?(?: as (?:a )?csv| csv)?$/.test(task);
  if (!exportCsv && !(show && days && (heading || element === period))) return;
  if (days) {
    period.value = days;
    period.dispatchEvent(new Event('change'));
  }
  if (exportCsv) {
    element.click();
    return 'Started a CSV download for the last ' + period.value + ' days.';
  }
  return 'Showing the last ' + days + ' days.';
}
