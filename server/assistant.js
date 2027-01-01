import WebSocket from 'ws'
import { globalAgent } from 'node:https'
import { delegate, lookupTools, parseArgs, runLookup } from '../src/lookups.js'

async function lookup(call, key, fetchImpl, signal, send, viaRouter) {
  const { request } = parseArgs(call)
  if (typeof request !== 'string' || !request.trim() || request.length > 500) throw new Error('Invalid request')
  const url = viaRouter ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://api.mistral.ai/v1/chat/completions'
  const res = await fetchImpl(url, {
    method: 'POST', redirect: 'error', signal,
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: viaRouter ? 'mistralai/mistral-5-nano' : 'mistral-5-nano', max_tokens: 1024, parallel_tool_calls: false,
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
  openaiKey, mistralKey, openRouterKey, send, WebSocketImpl = WebSocket, fetchImpl = fetch, timeoutMs = 30_000,
}) {
  const viaRouter = Boolean(openRouterKey)
  const lookupKey = openRouterKey || mistralKey
  const provider = viaRouter ? 'OpenRouter' : 'OpenAI'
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

  function fail(message = 'The assistant connection failed. Check your ' + provider + ' access and try again.') {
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
      output_modalities: ['text'], tool_choice: lookupKey && !followUp ? 'auto' : 'none',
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
    if (event.type === 'error') {
      if (viaRouter && event.error?.code === 'session_option_ignored') return
      return fail('The assistant could not process this request. Check your ' + provider + ' setup and try again.')
    }
    if (event.type === 'session.created' && state === 'connecting') {
      state = 'configuring'
      write({ type: 'session.update', session: {
        type: 'realtime', output_modalities: ['text'], max_output_tokens: 1024,
        instructions: 'You are a helpful live conversation partner. Reply naturally to each spoken turn in the speaker’s language in one or two short sentences. Ask briefly if unclear. Never claim to have taken external actions. ' +
          (lookupKey ? 'Use delegate_lookup for current time in a named place and supported unit conversions. Pass only the necessary details. Skip preambles. If a lookup fails, say so without inventing results.' : 'You have no live data or external tools.'),
        tools: lookupKey ? [delegate] : [], parallel_tool_calls: false,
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
      if (!lookupKey || state !== 'answering' || calls.length !== 1 ||
          call.name !== delegate.name || typeof call.call_id !== 'string' || !call.call_id ||
          (call.status && call.status !== 'completed')) return fail('The assistant requested an invalid lookup.')
      state = 'delegating'
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
      const result = await lookup(call, lookupKey, fetchImpl, signal, send, viaRouter)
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
    if (!openaiKey && !viaRouter) throw new Error('Missing key')
    const url = viaRouter ? 'wss://openrouter.ai/api/alpha/realtime?model=openai/gpt-realtime-2.1-mini'
      : 'wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini'
    socket = new WebSocketImpl(url, {
      agent: globalAgent,
      headers: { Authorization: 'Bearer ' + (openRouterKey || openaiKey) }, maxPayload: 2 * 1024 * 1024,
    })
    if (viaRouter) socket.on('unexpected-response', (request, res) => {
      res.resume()
      const error = {
        401: 'OpenRouter rejected this key. Check your assistant settings.',
        402: 'OpenRouter needs more credits to start Realtime.',
        403: 'Realtime needs OpenRouter alpha access in the Global region. Try Mistral 5 Nano.',
        429: 'OpenRouter is rate limiting Realtime. Try again later.',
      }[res.statusCode]
      fail(error || 'OpenRouter Realtime could not connect. Try Mistral 5 Nano.')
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
