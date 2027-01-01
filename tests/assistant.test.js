import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createAssistant } from '../server/assistant.js'

const message = text => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] })
const delegate = (request = '20 miles to kilometers') => ({
  type: 'function_call', name: 'delegate_lookup', call_id: 'lookup-1', arguments: JSON.stringify({ request }),
})
const toolReply = (name, args) => ({
  ok: true,
  json: async () => ({ choices: [{ message: {
    tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  } }] }),
})

function setup(t, options = {}) {
  const sent = []
  const ui = []
  let socket
  class MockSocket extends EventEmitter {
    constructor(url, config) {
      super()
      socket = this
      this.url = url
      this.config = config
    }
    send(json) { sent.push(JSON.parse(json)) }
    terminate() { this.closed = true; this.emit('close') }
  }
  const assistant = createAssistant({
    openaiKey: 'secret-openai', send: event => ui.push(event), WebSocketImpl: MockSocket,
    fetchImpl: async () => { throw new Error('Unexpected request') }, ...options,
  })
  t.after(assistant.close)
  const receive = data => socket.emit('message', JSON.stringify(data))
  const ready = () => {
    receive({ type: 'session.created' })
    receive({ type: 'session.updated' })
  }
  const finish = (...output) => receive({ type: 'response.done', response: { status: 'completed', output } })
  return { ...assistant, socket, sent, ui, receive, ready, finish }
}

test('uses text only, waits for session configuration and serializes turns without duplicating text', t => {
  const { turn, socket, sent, ui, ready, finish, receive } = setup(t)
  assert.equal(socket.url, 'wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini')
  assert.equal(socket.config.headers.Authorization, 'Bearer secret-openai')
  assert.equal(turn('   '), false)
  assert.equal(turn('  Hello  '), true)
  assert.deepEqual(sent, [])
  ready()
  assert.deepEqual(sent[0].session.output_modalities, ['text'])
  assert.deepEqual(sent[0].session.tools, [])
  assert.deepEqual(sent[1].item.content, [{ type: 'input_text', text: 'Hello' }])
  assert.equal(sent[2].response.tool_choice, 'none')
  turn('Next')
  receive({ type: 'response.output_text.delta', delta: 'Hi!' })
  assert.equal(sent.length, 3)
  finish(message('Hi!'))
  assert.equal(sent[3].item.content[0].text, 'Next')
  finish(message('Second'))
  assert.deepEqual(ui, [
    { type: 'ready' }, { type: 'thinking' }, { type: 'delta', text: 'Hi!' }, { type: 'done' },
    { type: 'thinking' }, { type: 'delta', text: 'Second' }, { type: 'done' },
  ])
})

test('delegates a minimal request, computes server-side and disables further calls for that turn', async t => {
  let api
  const { turn, sent, ui, ready, finish } = setup(t, {
    mistralKey: 'secret-mistral',
    fetchImpl: async (url, opts) => {
      api = { url, ...opts, body: JSON.parse(opts.body) }
      return toolReply('convert_units', { value: 20, from: 'miles', to: 'kilometers' })
    },
  })
  ready()
  turn('I just moved house. How many kilometers are in twenty miles?')
  assert.equal(sent[0].session.tools[0].name, 'delegate_lookup')
  assert.equal(sent[2].response.tool_choice, 'auto')
  finish(delegate())
  await setImmediate()
  assert.equal(api.url, 'https://api.mistral.ai/v1/chat/completions')
  assert.equal(api.headers.Authorization, 'Bearer secret-mistral')
  assert.equal(api.body.model, 'mistral-5-nano')
  assert.equal(api.body.messages.at(-1).content, '20 miles to kilometers')
  assert.doesNotMatch(JSON.stringify(api.body), /moved house|secret-/)
  assert.deepEqual(ui.at(-1), { type: 'tool', name: 'Unit conversion' })
  assert.equal(sent[3].item.type, 'function_call_output')
  assert.equal(sent[3].item.call_id, 'lookup-1')
  assert.equal(JSON.parse(sent[3].item.output).result, 32.18688)
  assert.equal(sent[4].response.tool_choice, 'none')
  finish(message('About 32.2 kilometers.'))
  assert.equal(ui.at(-1).type, 'done')
})

test('uses the OpenRouter key and routes for both Realtime and delegated lookups', async t => {
  const openRouterKey = 'sk-or-demo-key-1234'
  const requests = []
  const { turn, socket, sent, ui, ready, receive, finish } = setup(t, {
    openaiKey: undefined, openRouterKey,
    fetchImpl: async (url, opts) => {
      requests.push({ url, ...opts, body: JSON.parse(opts.body) })
      return toolReply('convert_units', { value: 20, from: 'miles', to: 'kilometers' })
    },
  })
  assert.equal(socket.url, 'wss://openrouter.ai/api/alpha/realtime?model=openai/gpt-realtime-2.1-mini')
  assert.equal(socket.config.headers.Authorization, 'Bearer ' + openRouterKey)
  receive({ type: 'error', error: { code: 'session_option_ignored' } })
  ready()
  assert.deepEqual(ui, [{ type: 'ready' }])
  assert.equal(sent[0].session.tools[0].name, 'delegate_lookup')
  turn('My commute is twenty miles. How many kilometers is that?')
  finish(delegate())
  await setImmediate()
  assert.equal(requests.length, 1)
  const [lookup] = requests
  assert.equal(lookup.url, 'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(lookup.headers.Authorization, 'Bearer ' + openRouterKey)
  assert.equal(lookup.redirect, 'error')
  assert.equal(lookup.body.model, 'mistralai/mistral-5-nano')
  assert.equal(lookup.body.messages.at(-1).content, '20 miles to kilometers')
  assert.doesNotMatch(JSON.stringify(lookup.body), /commute/)
  assert.equal(JSON.parse(sent[3].item.output).result, 32.18688)
  assert.equal(sent[4].response.tool_choice, 'none')
  finish(message('About 32.2 kilometers.'))
  assert.equal(ui.at(-1).type, 'done')
  assert.doesNotMatch(JSON.stringify([ui, sent, lookup.body]), /sk-or-/)
})

test('OpenRouter handshake failures provide guidance without exposing credentials', t => {
  for (const [statusCode, hint] of [[401, /key/i], [402, /credit/i], [403, /alpha/i], [429, /rate/i]]) {
    const { socket, ui } = setup(t, { openRouterKey: 'sk-or-demo-key-1234' })
    const resume = t.mock.fn()
    socket.emit('unexpected-response', {}, { statusCode, resume })
    assert.equal(resume.mock.callCount(), 1)
    assert.ok(socket.closed)
    assert.equal(ui.length, 1)
    assert.equal(ui[0].type, 'error')
    assert.match(ui[0].message, hint)
    assert.doesNotMatch(JSON.stringify(ui), /sk-or-/)
  }
})

test('can look up local time by IANA zone', async t => {
  const { ready, turn, finish, sent, ui } = setup(t, {
    mistralKey: 'secret', fetchImpl: async () => toolReply('get_current_time', { timeZone: 'Asia/Tokyo' }),
  })
  ready()
  turn('What time is it in Tokyo?')
  finish(delegate('Tokyo time'))
  await setImmediate()
  assert.match(JSON.parse(sent[3].item.output).time, /\d+:\d\d/)
  assert.deepEqual(ui.at(-1), { type: 'tool', name: 'Current time' })
})

test('rejects invalid calls and never passes through provider errors or model prose', async t => {
  for (const result of [
    toolReply('run_command', { command: 'secret' }),
    toolReply('get_current_time', { timeZone: 'Invalid/Place' }),
    toolReply('convert_units', { from: 'kilograms', to: 'inches', value: 2 }),
    toolReply('convert_units', { from: 'constructor', to: 'grams', value: 2 }),
    toolReply('convert_units', { from: 'pounds', to: 'grams', value: '2' }),
    toolReply('get_current_time', { timeZone: 'UTC', extra: 'secret' }),
    { ok: true, json: async () => ({ choices: [{ message: { content: 'secret' } }] }) },
    { ok: false, status: 401 },
  ]) {
    const { turn, sent, ui, ready, finish } = setup(t, { mistralKey: 'secret', fetchImpl: async () => result })
    ready()
    turn('Question')
    finish(delegate())
    await setImmediate()
    assert.ok(JSON.parse(sent[3].item.output).error)
    assert.doesNotMatch(JSON.stringify([ui, sent]), /secret/)
    assert.deepEqual(ui.map(e => e.type), ['ready', 'thinking'])
  }
})

test('closing aborts a pending lookup, discards buffered turns and ignores stale events', async t => {
  let signal
  const { turn, close, sent, ui, ready, finish, socket } = setup(t, {
    mistralKey: 'secret', fetchImpl: (_, options) => new Promise((resolve, reject) => {
      signal = options.signal
      signal.addEventListener('abort', () => reject(signal.reason))
    }),
  })
  ready()
  turn('Question')
  finish(delegate())
  turn('Next')
  close()
  assert.ok(signal.aborted && socket.closed)
  finish(message('late'))
  await setImmediate()
  assert.equal(sent.length, 3)
  assert.deepEqual(ui.map(e => e.type), ['ready', 'thinking'])
  assert.equal(turn('After close'), false)
})

test('bounds the queue to five waiting turns and reports a single generic error on failure', t => {
  const { turn, ready, ui, socket } = setup(t)
  ready()
  turn('active')
  for (let i = 0; i < 5; i++) assert.ok(turn('waiting'))
  assert.equal(turn('overflow'), false)
  socket.emit('error', new Error('sensitive provider message'))
  assert.equal(ui.filter(e => e.type === 'error').length, 1)
  assert.doesNotMatch(JSON.stringify(ui), /sensitive/)
  assert.ok(socket.closed)
})

test('timeouts close stalled connections', async t => {
  const { ui, socket } = setup(t, { timeoutMs: 5 })
  await new Promise(resolve => socket.once('close', resolve))
  assert.equal(ui[0].type, 'error')
  assert.match(ui[0].message, /timed out/)
})

test('stops unexpected or recursive tool requests and redacts provider errors', async t => {
  let requests = 0
  const fetchImpl = async () => {
    requests++
    return toolReply('convert_units', { value: 32, from: 'fahrenheit', to: 'celsius' })
  }
  const disabled = setup(t, { fetchImpl })
  disabled.ready()
  disabled.turn('Temperature')
  disabled.finish(delegate())
  assert.equal(disabled.ui.at(-1).type, 'error')
  assert.equal(requests, 0)

  const enabled = setup(t, { fetchImpl, mistralKey: 'secret' })
  enabled.ready()
  enabled.turn('Temperature')
  enabled.finish(delegate('32 Fahrenheit to Celsius'))
  await setImmediate()
  assert.equal(JSON.parse(enabled.sent[3].item.output).result, 0)
  enabled.finish(delegate())
  assert.equal(enabled.ui.at(-1).type, 'error')
  assert.equal(requests, 1)

  const failed = setup(t)
  failed.receive({ type: 'error', error: { message: 'secret-openai' } })
  assert.ok(failed.socket.closed)
  assert.equal(failed.ui.at(-1).type, 'error')
  assert.doesNotMatch(JSON.stringify(failed.ui), /secret-openai/)
})
