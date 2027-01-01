import WebSocket from 'ws'

const delegate = {
  type: 'function',
  name: 'delegate_lookup',
  description: 'Use for current local time in a named place or a length, mass or temperature conversion. Include only the lookup request.',
  parameters: {
    type: 'object',
    properties: { request: { type: 'string' } },
    required: ['request'],
    additionalProperties: false,
  },
}

// Each family shares a base unit. Convert temperatures through Celsius.
const units = {
  meters: ['length', 1], kilometers: ['length', 1000], centimeters: ['length', 0.01],
  miles: ['length', 1609.344], feet: ['length', 0.3048], inches: ['length', 0.0254],
  kilograms: ['mass', 1], grams: ['mass', 0.001], pounds: ['mass', 0.45359237],
  celsius: ['temperature', 1], fahrenheit: ['temperature', 5 / 9, 32],
}
const unit = { type: 'string', enum: Object.keys(units) }
function tool(name, description, properties) {
  return {
    type: 'function',
    function: {
      name, description,
      parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
    },
  }
}
const lookupTools = [
  tool('get_current_time', 'Get the current date and time in an IANA time zone.', {
    timeZone: { type: 'string', description: 'IANA name such as Asia/Tokyo' },
  }),
  tool('convert_units', 'Convert between two units of the same kind.', {
    value: { type: 'number' }, from: unit, to: unit,
  }),
]

function parseArgs(call) {
  const args = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : call.arguments
  const schema = [delegate, ...lookupTools.map(t => t.function)].find(t => t.name === call.name)
  const keys = schema?.parameters.required
  if (!keys || !args || typeof args !== 'object' || Array.isArray(args) ||
      Object.keys(args).length !== keys.length || !keys.every(key => Object.hasOwn(args, key))) {
    throw new Error('Invalid tool arguments')
  }
  return args
}

// Never execute arbitrary model-selected code, URLs or function names.
function runLookup(call, send) {
  const { timeZone, value, from, to } = parseArgs(call)
  if (call.name === 'get_current_time' && typeof timeZone === 'string' &&
      /^(UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2})$/.test(timeZone) && timeZone.length <= 64) {
    const format = new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'short' })
    send({ type: 'tool', name: 'Current time' })
    return { timeZone, time: format.format(new Date()) }
  }
  if (call.name === 'convert_units' && Number.isFinite(value) && Math.abs(value) <= 1e12 &&
      unit.enum.includes(from) && unit.enum.includes(to) && units[from][0] === units[to][0]) {
    const [, scale, offset = 0] = units[from]
    const [, newScale, newOffset = 0] = units[to]
    send({ type: 'tool', name: 'Unit conversion' })
    const result = (value - offset) * scale / newScale + newOffset
    return { value, from, to, result: Number(result.toPrecision(10)) }
  }
  throw new Error('Unsupported lookup')
}

async function lookup(call, key, fetchImpl, signal, send) {
  const { request } = parseArgs(call)
  if (typeof request !== 'string' || !request.trim() || request.length > 500) throw new Error('Invalid request')
  const res = await fetchImpl('https://api.mistral.ai/v1/chat/completions', {
    method: 'POST', redirect: 'error', signal,
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'mistral-5-nano', max_tokens: 1024, parallel_tool_calls: false,
      messages: [
        { role: 'system', content: 'Select exactly one matching tool for this lookup. If information is missing or unsupported, do not call a tool. Never guess missing values.' },
        { role: 'user', content: request },
      ],
      tools: lookupTools, tool_choice: 'auto',
    }),
  })
  if (!res.ok) throw new Error('Lookup failed')
  const calls = (await res.json()).choices?.[0]?.message?.tool_calls
  signal.throwIfAborted()
  if (!Array.isArray(calls) || calls.length !== 1 || calls[0].type !== 'function') throw new Error('Invalid lookup')
  return runLookup(calls[0].function, send)
}

export function createAssistant({
  openaiKey, mistralKey, send, WebSocketImpl = WebSocket, fetchImpl = fetch, timeoutMs = 30_000,
}) {
  const queue = []
  const controller = new AbortController()
  let state = 'connecting'
  let timer, socket, streamed

  function close() {
    if (state === 'closed') return
    state = 'closed'
    clearTimeout(timer)
    queue.length = 0
    controller.abort()
    socket?.terminate()
  }

  function fail(message = 'The assistant connection failed. Check your OpenAI key and try again.') {
    if (state === 'closed') return
    close()
    send({ type: 'error', message })
  }

  function waitForReply() {
    clearTimeout(timer)
    timer = setTimeout(() => fail('The assistant timed out. Please try again.'), timeoutMs)
  }

  function write(event) {
    socket.send(JSON.stringify(event))
  }

  function respond(item, followUp = false) {
    state = followUp ? 'finishing' : 'answering'
    streamed = false
    waitForReply()
    write({ type: 'conversation.item.create', item })
    write({ type: 'response.create', response: {
      output_modalities: ['text'], tool_choice: mistralKey && !followUp ? 'auto' : 'none',
    } })
  }

  function pump() {
    if (state !== 'idle' || !queue.length) return
    send({ type: 'thinking' })
    respond({ type: 'message', role: 'user', content: [{ type: 'input_text', text: queue.shift() }] })
  }

  function turn(text) {
    if (typeof text !== 'string' || !text.trim() || state === 'closed') return false
    if (queue.length >= 5 || text.length > 4000) {
      fail('Too much speech is waiting for a reply. Restart the assistant and try shorter turns.')
      return false
    }
    queue.push(text.trim())
    pump()
    return true
  }

  async function receive(raw) {
    if (state === 'closed') return
    const event = JSON.parse(raw.toString())
    if (event.type === 'error') return fail('The assistant could not process this request. Check your OpenAI setup and try again.')
    if (event.type === 'session.created' && state === 'connecting') {
      state = 'configuring'
      write({ type: 'session.update', session: {
        type: 'realtime', output_modalities: ['text'], max_output_tokens: 1024,
        instructions: 'You are a helpful live conversation partner. Reply naturally to each spoken turn in the speaker’s language in one or two short sentences. Ask briefly if unclear. Never claim to have taken external actions. ' +
          (mistralKey ? 'Use delegate_lookup for current time in a named place and supported unit conversions. Pass only the necessary details. Skip preambles. If a lookup fails, say so without inventing results.' : 'You have no live data or external tools.'),
        tools: mistralKey ? [delegate] : [], parallel_tool_calls: false,
      } })
      return
    }
    if (event.type === 'session.updated' && state === 'configuring') {
      clearTimeout(timer)
      state = 'idle'
      send({ type: 'ready' })
      return pump()
    }
    if (state !== 'answering' && state !== 'finishing') return
    if (event.type === 'response.output_text.delta' && typeof event.delta === 'string' && event.delta) {
      streamed = true
      return send({ type: 'delta', text: event.delta })
    }
    if (event.type !== 'response.done') return
    const { status, output } = event.response
    if (status !== 'completed' || !Array.isArray(output)) return fail('The assistant could not complete its reply.')
    const calls = output.filter(item => item.type === 'function_call')
    if (calls.length) {
      const call = calls[0]
      if (!mistralKey || state !== 'answering' || calls.length !== 1 ||
          call.name !== delegate.name || typeof call.call_id !== 'string' || !call.call_id ||
          (call.status && call.status !== 'completed')) return fail('The assistant requested an invalid lookup.')
      state = 'delegating'
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
      const result = await lookup(call, mistralKey, fetchImpl, signal, send)
        .catch(() => ({ error: 'Lookup unavailable or invalid. Do not invent a result.' }))
      if (controller.signal.aborted) return
      if (streamed) send({ type: 'delta', text: ' ' })
      return respond({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) }, true)
    }
    if (!streamed) {
      const text = output.filter(o => o.type === 'message' && o.role === 'assistant')
        .flatMap(o => o.content).filter(part => part.type === 'output_text').map(part => part.text).join('')
      if (!text) return fail('The assistant returned an empty reply.')
      send({ type: 'delta', text })
    }
    clearTimeout(timer)
    state = 'idle'
    send({ type: 'done' })
    pump()
  }

  try {
    if (!openaiKey) throw new Error('Missing key')
    socket = new WebSocketImpl('wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini', {
      headers: { Authorization: 'Bearer ' + openaiKey }, maxPayload: 2 * 1024 * 1024,
    })
    socket.on('message', raw => receive(raw).catch(() => fail()))
    socket.on('error', () => fail())
    socket.on('close', () => fail())
    waitForReply()
  } catch {
    fail()
  }
  return { turn, close }
}
