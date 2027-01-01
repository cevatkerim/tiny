export const delegate = {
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
export const lookupTools = [
  tool('get_current_time', 'Get the current date and time in an IANA time zone.', {
    timeZone: { type: 'string', description: 'IANA name such as Asia/Tokyo' },
  }),
  tool('convert_units', 'Convert between two units of the same kind.', {
    value: { type: 'number' }, from: unit, to: unit,
  }),
]

export function parseArgs(call) {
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
export function runLookup(call, send) {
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
