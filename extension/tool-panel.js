import { allowsEmptyQuery, discoverTools, matchTool, modelContext, readInput, resultText } from './webmcp.js';
import { followUp, parseReply } from './tool-reply.js';
import { voiceConsent, voicePolicy } from './tool-policy.js';
import { canInterpret, catalogForKev, checkedSuggestion } from './tool-candidates.js';

// Manual and opted-in voice requests share the same validation, fresh
// registration check and active-document authorization.
export function mountSiteTools({ dock, add, button, toggle, available, authorize, findOnPage, cancelReply, life }) {
  const context = modelContext();
  const panel = add(dock, 'section', 'panel site-tools');
  panel.setAttribute('aria-label', 'WebMCP site tools');
  panel.hidden = true;
  let revision = 0, pending, route, refresh;
  let tools = [], prompt, proposalId;
  function stopReply() {
    if (!prompt?.id) return;
    cancelReply(prompt.id);
    prompt.id = null;
    prompt.status.textContent = '';
  }
  function clear() {
    proposalId = null;
    stopReply();
    prompt = null;
    pending?.abort();
    pending = null;
    panel.replaceChildren();
    panel.hidden = true;
  }
  function frame(title) {
    proposalId = null;
    stopReply();
    prompt = null;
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
  function choose(choices, text) {
    frame('What did you mean?');
    note('“' + text + '”');
    for (const { tool, args, suggested } of choices) {
      const title = tool.name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ');
      const label = 'Review “' + title[0].toUpperCase() + title.slice(1) + '”';
      const row = button(panel, 'tool-row tool-choice', label, null, () => review(tool, args, { uncertain: true, suggested }));
      add(row, 'strong', '', label);
      const inputs = Object.entries(args).map(([key, value]) => key + ' ' + value).join(' · ');
      add(row, 'span', '', inputs || tool.description);
      row.disabled = !tool.inputs;
    }
    const find = button(panel, 'tool-row page-choice', 'Find on this page', null, () => {
      if (panel.hidden || route !== location.href || document.hidden) return;
      toggle('site');
      findOnPage(text);
    });
    add(find, 'strong', '', 'Find on this page');
    add(find, 'span', '', 'Highlight a match without opening it.');
    panel.querySelector('.tool-row:enabled').focus({ preventScroll: true });
  }
  function ask(tool, entries, container, voice, advance) {
    const values = () => Object.fromEntries(entries.map(({ field, input }) => [field.key, input.value]));
    const request = followUp(tool.inputs, values());
    if (!request) return container.remove();
    const { question, display = question } = request;
    const heading = add(container, 'strong', 'tool-question', display);
    heading.setAttribute('role', 'status');
    const row = add(container, 'div', 'reply-row');
    const input = add(row, 'input', 'tool-reply');
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.maxLength = 120;
    input.placeholder = 'Type a short answer…';
    input.setAttribute('aria-label', display);
    const apply = button(row, 'apply-reply', 'Apply answer', null, () => answer(input.value));
    apply.append('Apply');
    apply.disabled = true;
    const status = add(container, 'div', 'reply-status');
    status.setAttribute('role', 'status');
    if (voice) status.textContent = 'Get ready to answer…';
    function answer(text, spoken = false) {
      if (!text.trim() || !container.isConnected || panel.hidden || route !== location.href || document.hidden) return;
      stopReply();
      const updates = parseReply(tool.inputs, values(), text);
      if (!Object.keys(updates).length) {
        status.textContent = 'I couldn’t match that. Check the fields below.';
        return;
      }
      for (const { field, input } of entries) {
        if (!input.value && Object.hasOwn(updates, field.key)) input.value = String(updates[field.key]);
      }
      const next = entries.find(({ input }) => input.required && !input.value);
      container.replaceChildren();
      prompt = null;
      if (spoken && !next && advance()) return;
      container.remove();
      const changed = entries.find(({ field }) => Object.hasOwn(updates, field.key));
      (next || changed)?.input.focus({ preventScroll: true });
    }
    prompt = { id: voice ? crypto.randomUUID() : null, question, status, input, apply, answer, container };
  }
  function confirmAction(container, question, submit) {
    add(container, 'strong', 'tool-question', question).setAttribute('role', 'status');
    const status = add(container, 'div', 'reply-status', 'Wait for the listening prompt…');
    status.setAttribute('role', 'status');
    function answer(text) {
      prompt = null;
      const decision = voiceConsent(text);
      if (decision === 'cancel') return toggle('site');
      if (decision === 'confirm' && submit()) return;
      container.replaceChildren();
      add(container, 'div', 'reply-status', 'Mic off. Nothing ran. Check the details or close this panel.');
    }
    prompt = { id: crypto.randomUUID(), confirm: true, question, status, answer, container };
  }
  function review(tool, args, { uncertain, voice, handsFree, suggested } = {}) {
    frame(tool.name);
    if (!tool.inputs) return note('Tiny cannot review this tool’s inputs. Use the site directly.');
    note(tool.description);
    if (suggested) note('Suggested by Kev on this device. Check the tool and inputs before running.');
    if (uncertain) note('Check the fields below. Tiny may have matched only part of your request.');
    const container = add(panel, 'div', 'tool-prompt');
    const entries = tool.inputs.map(field => {
      const { rule, key } = field;
      const label = add(panel, 'label', 'tool-field');
      const name = add(label, 'span', '', key);
      const required = field.required && !allowsEmptyQuery(field);
      if (field.required) add(name, 'small', '', required ? ' required' : ' blank allowed');
      const choices = rule.enum || (rule.type === 'boolean' && [true, false]);
      const input = add(label, choices ? 'select' : 'input');
      input.setAttribute('aria-label', key);
      input.required = required;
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
    const missing = entries.find(({ input }) => input.required && !input.value);
    const warning = note('Run sends these values to this site and may change its data. Keep secrets out.');
    const actions = add(panel, 'div', 'tool-actions');
    button(actions, 'other-tools', 'All tools', null, list).append('All tools');
    function readValues() {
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
      return values;
    }
    function submit(expected) {
      if (pending || panel.hidden || route !== location.href || document.hidden || !run.isConnected) return;
      const values = readValues();
      if (!values || (expected && JSON.stringify(values) !== JSON.stringify(expected))) return;
      run.disabled = true;
      execute(tool, values);
      return true;
    }
    function advance() {
      if (!handsFree || uncertain) return;
      const values = readValues();
      if (!values) return;
      const policy = voicePolicy(tool, values);
      if (policy?.run) return submit(values);
      if (!voice || !policy?.question) return;
      confirmAction(container, policy.question, () => submit(values));
      return true;
    }
    const run = button(actions, 'run-tool', 'Run tool', null, () => {
      stopReply();
      submit();
    });
    run.append('Run tool');
    if (missing) ask(tool, entries, container, voice, advance);
    else if (!advance()) container.remove();
    (prompt?.input || missing?.input || entries[0]?.input || panel.querySelector('.close')).focus({ preventScroll: true });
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
      note('Site response');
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
    proposalId = null;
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
    context.addEventListener?.('toolchange', reload, { signal: life });
    reload();
  }
  life.addEventListener('abort', clear, { once: true });
  function open(match = {}, text, voice = false, handsFree = false) {
    route = location.href;
    if (match.choices) choose(match.choices, text);
    else if (match.tool) review(match.tool, match.args, { voice, handsFree, suggested: match.suggested });
    else list();
  }
  function promptInfo() {
    return prompt?.id ? { id: prompt.id, question: prompt.question, confirm: !!prompt.confirm } : true;
  }
  return {
    clear, open,
    edited(target) {
      if (!prompt || !panel.contains(target)) return;
      stopReply();
      if (target === prompt.input) {
        prompt.apply.disabled = !target.value.trim();
        prompt.status.textContent = '';
      } else {
        prompt.container.remove();
        prompt = null;
      }
    },
    applyReply() {
      if (prompt?.input) prompt.answer(prompt.input.value);
    },
    listening(id, mode) {
      if (!id || id !== prompt?.id) return;
      if (mode === 'listening') prompt.status.textContent = 'Listening · Start speaking within 3 seconds';
      if (mode === 'finishing') prompt.status.textContent = 'Checking your answer…';
    },
    reply({ id, text }) {
      if (!id || id !== prompt?.id || !panel.isConnected || panel.hidden || document.hidden ||
          route !== location.href || !prompt.container.getClientRects().length) return false;
      if (text === undefined) return true;
      prompt.id = null;
      if (text || prompt.confirm) prompt.answer(text, true);
      else prompt.status.textContent = 'Mic off. Type an answer or edit the fields below.';
      return promptInfo();
    },
    decide({ text, proposalId: id, answer, voice }) {
      if (!id || id !== proposalId || life.aborted || document.hidden || !panel.isConnected) return null;
      proposalId = null;
      const fallback = matchTool(text, tools);
      const suggested = checkedSuggestion(text, tools.filter(t => t.inputs), answer);
      let match = fallback;
      if (suggested && canInterpret(text, fallback)) {
        const other = fallback?.choices?.filter(c => c.tool !== suggested.tool) || [];
        match = !answer.uncertain && answer.confidence >= 0.75 && !other.length
          ? { ...suggested, suggested: true }
          : { choices: [{ ...suggested, suggested: true }, ...other] };
      }
      if (!match) return false;
      // Reusing the review editor preserves validation and fresh authorization.
      // A model score never permits automatic execution or voice confirmation.
      open(match, text, voice, false);
      toggle('site', true);
      return promptInfo();
    },
    async offer(text, voice, handsFree, interpret) {
      proposalId = null;
      const href = location.href;
      await refresh;
      const match = matchTool(text, tools);
      if (life.aborted || href !== location.href || document.hidden) return false;
      if (interpret && tools.length && canInterpret(text, match)) {
        const catalog = catalogForKev(tools);
        if (catalog.length) {
          proposalId = crypto.randomUUID();
          return { proposalId, tools: catalog };
        }
      }
      if (!match) return false;
      if (!panel.hidden) clear();
      open(match, text, voice, handsFree);
      toggle('site', true);
      return promptInfo();
    },
  };
}
