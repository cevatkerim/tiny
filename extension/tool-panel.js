import { discoverTools, matchTool, modelContext, readInput, resultText } from './webmcp.js';

// Lives in Tiny's closed overlay in the authorized top document. Only the
// trusted Run button can invoke a handler. Results stay in this panel.
export function mountSiteTools({ dock, add, button, toggle, available, authorize, life }) {
  const context = modelContext();
  const panel = add(dock, 'section', 'panel site-tools');
  panel.setAttribute('aria-label', 'WebMCP site tools');
  panel.hidden = true;
  let revision = 0, pending, route, refresh;
  let tools = [];
  function clear() {
    pending?.abort();
    pending = null;
    panel.replaceChildren();
    panel.hidden = true;
  }
  function frame(title) {
    panel.replaceChildren();
    panel.hidden = false;
    panel.scrollTop = 0;
    const heading = add(panel, 'div', 'tool-heading', title);
    add(heading, 'small', '', 'WebMCP · ' + location.host);
    button(panel, 'close', 'Close site tools', null, () => toggle('site')).append('×');
  }
  function note(text) {
    const status = add(panel, 'p', 'tool-note', text);
    status.setAttribute('role', 'status');
    return status;
  }
  function list() {
    frame('Site tools');
    note('This site provides these WebMCP tools. Choose one to review before running.');
    for (const tool of tools) {
      const row = button(panel, 'tool-row', tool.name, null, () => review(tool, {}));
      add(row, 'strong', '', tool.name);
      add(row, 'span', '', tool.inputs ? tool.description : 'Unsupported or sensitive inputs');
      row.disabled = !tool.inputs;
    }
    if (!tools.length) note('No tools are registered by this page.');
    (panel.querySelector('.tool-row:enabled') || panel.querySelector('.close')).focus({ preventScroll: true });
  }
  function review(tool, args) {
    frame(tool.name);
    if (!tool.inputs) return note('Tiny cannot review this tool’s inputs. Use the site directly.');
    note(tool.description);
    const entries = tool.inputs.map(field => {
      const { rule, key } = field;
      const label = add(panel, 'label', 'tool-field');
      const name = add(label, 'span', '', key);
      if (field.required) add(name, 'small', '', ' required');
      const choices = rule.enum || (rule.type === 'boolean' && [true, false]);
      const input = add(label, choices ? 'select' : 'input');
      input.setAttribute('aria-label', key);
      input.required = field.required;
      if (choices) {
        input.add(new Option(field.required ? 'Choose…' : 'Any', ''));
        for (const value of choices) input.add(new Option(String(value), String(value)));
      } else {
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.maxLength = 500;
        if (rule.type !== 'string') {
          input.inputMode = 'decimal';
          if (Number.isFinite(rule.minimum) && Number.isFinite(rule.maximum)) input.placeholder = rule.minimum + ' – ' + rule.maximum;
        }
      }
      input.value = String(args[key] ?? '');
      if (field.description) add(label, 'small', 'tool-info', field.description);
      return { input, field };
    });
    const warning = note('Run sends these values to this site and may change its data. Keep secrets out.');
    const actions = add(panel, 'div', 'tool-actions');
    button(actions, 'other-tools', 'All tools', null, list).append('All tools');
    const run = button(actions, 'run-tool', 'Run tool', null, () => {
      if (pending || panel.hidden || route !== location.href || document.hidden) return;
      const values = {};
      for (const { field, input } of entries) {
        try {
          const value = readInput(field, input.value);
          if (value !== undefined) values[field.key] = value;
        } catch {
          warning.textContent = 'Check the value for ' + field.key + '.';
          input.focus();
          return;
        }
      }
      run.disabled = true;
      execute(tool, values);
    });
    run.append('Run tool');
    (entries[0]?.input || panel.querySelector('.close')).focus({ preventScroll: true });
  }

  async function execute(tool, args) {
    const controller = pending = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    frame(tool.name);
    note('Waiting for this site…');
    try {
      // Chrome returns new handles on each discovery. Reject any changed
      // definition or registration, and require a fresh active-tab check.
      const current = (await discoverTools(context)).find(t => t.name === tool.name);
      if (!current || current.fingerprint !== tool.fingerprint || !await authorize() ||
          document.hidden || !panel.isConnected || route !== location.href || panel.hidden) throw new Error();
      controller.signal.throwIfAborted();
      const result = await context.executeTool(current.handle, args, { signal: controller.signal });
      controller.signal.throwIfAborted();
      if (route !== location.href || document.hidden) return;
      frame(tool.name);
      note('Response from ' + location.host);
      add(panel, 'pre', 'tool-output', resultText(result));
      button(panel, 'other-tools', 'All tools', null, list).append('All tools');
    } catch {
      if (controller !== pending) return;
      frame(tool.name);
      note('Tiny couldn’t confirm the result. Check the site before trying again.');
    } finally {
      clearTimeout(timeout);
      if (controller === pending) pending = null;
    }
  }

  function reload() {
    const seq = ++revision;
    if (!panel.hidden) toggle('site');
    if (tools.length) available(false);
    tools = [];
    refresh = discoverTools(context).then(found => {
      if (seq !== revision || life.aborted) return;
      tools = found;
      available(!!tools.length);
    }).catch(() => {});
  }
  if (context) {
    context.addEventListener('toolchange', reload, { signal: life });
    reload();
  }
  life.addEventListener('abort', clear, { once: true });
  function open(match = {}) {
    route = location.href;
    if (match.tool) review(match.tool, match.args);
    else list();
  }
  return {
    clear, open,
    async offer(text) {
      const href = location.href;
      await refresh;
      const match = matchTool(text, tools);
      if (!match || life.aborted || href !== location.href || document.hidden) return false;
      if (!panel.hidden) clear();
      open(match);
      toggle('site', true);
      return true;
    },
  };
}
