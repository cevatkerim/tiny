import { lookupTools, runLookup } from './lookups.js';

const endpoint = 'https://openrouter.ai/api/v1/chat/completions';
const toolModels = new Set(['mistralai/mistral-5-nano', 'openai/gpt-4.1-mini', 'openai/gpt-5.4-nano']);
const failures = {
  401: 'OpenRouter rejected the API key. Check your key and try again.',
  402: 'Your OpenRouter account needs more credits.',
  403: 'OpenRouter denied access. Check your key and model permissions.',
  404: 'This model is unavailable on OpenRouter. Try another model.',
  429: 'OpenRouter rate limit reached. Wait a moment and try again.',
};
class ReplyError extends Error {}

// Decode before splitting lines so multi-byte characters and CRLF can span reads.
async function* events(body, signal) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '', bytes = 0;
  const fields = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      bytes += value?.length ?? 0;
      if (bytes > 2 * 1024 * 1024) throw new ReplyError('The assistant reply was too large.');
      pending += decoder.decode(value, { stream: !done });
      if (done) pending += '\n\n';
      const lines = pending.split(/\r\n|\r(?!$)|\n/);
      pending = lines.pop();
      for (const line of lines) {
        if (line.startsWith('data:')) fields.push(line.slice(5).replace(/^ /, ''));
        if (line || !fields.length) continue;
        const data = fields.join('\n').trim();
        fields.length = 0;
        if (data === '[DONE]') return;
        if (data) yield JSON.parse(data);
      }
      if (done) throw new ReplyError('The assistant stream ended early. Try again.');
    }
  } finally {
    reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function appendTool(call, part) {
  if ((part.index ?? 0) !== 0 || (part.type && part.type !== 'function') ||
      (call.id && part.id && part.id !== call.id)) {
    throw new ReplyError('Only one local lookup is supported per reply.');
  }
  if (part.id) call.id = part.id;
  for (const key of ['name', 'arguments']) {
    const fragment = part.function?.[key] ?? '';
    if (typeof fragment !== 'string' || call.function[key].length + fragment.length > 2000) {
      throw new ReplyError('The assistant requested an invalid lookup.');
    }
    call.function[key] += fragment;
  }
}

export async function streamReply({ key, model, messages, signal, onText, onTool, fetchImpl = fetch }) {
  const tools = toolModels.has(model);
  const history = [{
    role: 'system',
    content: 'Answer spoken turns naturally in the speaker’s language in one or two short sentences. Ask briefly if unclear. Never claim to take external actions.' +
      (tools ? ' Use one local lookup for current time in a named place or supported unit conversions. Skip preambles.' : ''),
  }, ...messages];
  // Mistral 5 Nano requires reasoning. Use its lowest effort for interactive turns.
  const reasoning = model === 'mistralai/mistral-5-nano' ? { effort: 'low', exclude: true }
    : model === 'openai/gpt-5.4-nano' ? { effort: 'none', exclude: true } : undefined;
  let reply = '';
  try {
    for (let step = 0; step < 2; step++) {
      signal?.throwIfAborted();
      const response = await fetchImpl(endpoint, {
        method: 'POST', signal, redirect: 'error', referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-store',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({
          model, messages: history, stream: true, max_tokens: 1024, reasoning,
          ...(tools && { tools: lookupTools, tool_choice: step ? 'none' : 'auto', parallel_tool_calls: false }),
        }),
      });
      if (!response.ok || !response.body) {
        throw new ReplyError(failures[response.status] || 'OpenRouter could not start a reply. Try again.');
      }
      let text = '', call, finish;
      for await (const event of events(response.body, signal)) {
        signal?.throwIfAborted();
        const choice = event.choices?.[0];
        if (event.error || choice?.error || event.type === 'error') throw new ReplyError('OpenRouter interrupted the reply.');
        if (!choice) continue; // Usage-only event.
        if (choice.finish_reason) finish = choice.finish_reason;
        const delta = choice.delta;
        // Only assistant content belongs in the UI. Ignore reasoning and tool progress.
        if (typeof delta?.content === 'string' && delta.content) {
          const part = !text && reply && !/\s$/.test(reply) && !/^\s/.test(delta.content)
            ? ' ' + delta.content : delta.content;
          text += delta.content;
          reply += part;
          onText(part);
        }
        for (const part of delta?.tool_calls ?? []) {
          if (!tools || step > 0) throw new ReplyError('The assistant requested an unexpected lookup.');
          call ??= { id: '', type: 'function', function: { name: '', arguments: '' } };
          appendTool(call, part);
        }
      }
      signal?.throwIfAborted();
      if (!call) {
        if (!text.trim() || (finish && finish !== 'stop')) throw new ReplyError('The assistant could not complete its reply.');
        return reply;
      }
      if (finish !== 'tool_calls' || typeof call.id !== 'string' || !call.id || call.id.length > 256) {
        throw new ReplyError('The assistant returned an incomplete lookup.');
      }
      let result;
      try {
        result = runLookup(call.function, e => onTool?.(e.name));
      } catch {
        throw new ReplyError('The assistant requested an unsupported lookup. Try rephrasing.');
      }
      history.push(
        { role: 'assistant', content: text || null, tool_calls: [call] },
        { role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) },
      );
    }
  } catch (error) {
    if (signal?.aborted) throw new DOMException('The assistant request was cancelled.', 'AbortError');
    if (error instanceof ReplyError) throw error;
    throw new Error('Could not read the OpenRouter reply. Check your connection and try again.');
  }
}
