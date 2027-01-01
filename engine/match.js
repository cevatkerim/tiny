import { askJev, destinationOptions, instructions, MatchUnavailable, requestMatch, uncertain } from './jev.js';

// Only called when the visitor opts in with their own key for this public demo.
export async function matchWithAI({ key, model, query, choices, signal, onModel, fetchImpl = fetch, ledger }) {
  const options = { key, query, choices, signal, fetchImpl, ledger };
  const prepared = destinationOptions(key, query, choices);
  if (!prepared) return null;
  if (model === 'typesafe/jev-1.16' || model === 'cascade') {
    onModel?.('Jev');
    try {
      const result = await askJev(options, prepared);
      if (result !== uncertain) return result;
      if (model !== 'cascade') return null;
    } catch (error) {
      if (model !== 'cascade' || signal?.aborted || !(error instanceof MatchUnavailable)) throw error;
    }
    model = 'mistralai/mistral-5-nano';
  }
  if (!['mistralai/mistral-5-nano', 'openai/gpt-4.1-mini'].includes(model)) return null;
  onModel?.(model === 'mistralai/mistral-5-nano' ? 'Mistral 5 Nano' : 'GPT-4.1 Mini');
  const { ids, criteria } = prepared;
  const name = 'select_destination';
  const data = await requestMatch(options, {
    model, max_tokens: 1024, parallel_tool_calls: false,
    reasoning: model === 'mistralai/mistral-5-nano' ? { effort: 'low', exclude: true } : undefined,
    messages: [
      { role: 'system', content: instructions },
      { role: 'user', content: JSON.stringify({ query: query.trim(), options: criteria }) },
    ],
    tools: [{ type: 'function', function: {
      name, strict: true, description: 'Select a destination to highlight, or none.',
      parameters: {
        type: 'object', additionalProperties: false, required: ['destination'],
        properties: { destination: { type: 'string', enum: Object.keys(criteria) } },
      },
    } }],
    tool_choice: { type: 'function', function: { name } },
  });
  const choice = data.choices?.[0];
  const calls = choice?.message?.tool_calls;
  if (choice?.error || choice?.finish_reason === 'error') throw new Error('OpenRouter could not complete this match.');
  if (data.choices?.length !== 1 || choice?.finish_reason !== 'tool_calls' || choice.message?.refusal ||
      !Array.isArray(calls) || calls.length !== 1 || calls[0]?.type !== 'function' ||
      calls[0].function?.name !== name) return null;
  try {
    const args = JSON.parse(calls[0].function.arguments);
    if (Object.keys(args).length === 1) return ids.get(args.destination) ?? null;
  } catch { /* Malformed arguments cannot select a destination. */ }
  return null;
}
