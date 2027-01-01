import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import WebSocket from 'ws';
import { assistantPlugin } from '../vite.config.js';

async function bridge(t, keys = {}) {
  const closed = Promise.withResolvers();
  const connections = [], turns = [];
  const plugin = assistantPlugin(keys, ({ send, ...credentials }) => {
    connections.push(credentials);
    send({ type: 'ready' });
    return {
      turn(text) {
        turns.push(text);
        send({ type: 'delta', text });
      },
      close: closed.resolve,
    };
  });
  const server = await createServer({
    configFile: false, plugins: [plugin], envDir: false, optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  const clients = [];
  t.after(() => {
    for (const client of clients) client.terminate();
    return server.close();
  });
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const url = origin.replace('http:', 'ws:') + '/api/assistant';
  const config = await fetch(origin + '/api/assistant');
  assert.equal(config.headers.get('Cache-Control'), 'no-store');
  function connect(path = '', from = origin) {
    const client = new WebSocket(url + path, { origin: from });
    clients.push(client);
    return client;
  }
  return { connect, flags: await config.json(), connections, turns, closed: closed.promise };
}

test('local Vite bridge exposes flags, accepts same-origin text and releases the session', { timeout: 5000 }, async t => {
  const keys = { openaiKey: 'example-openai', mistralKey: 'example-mistral' };
  const { connect, flags, connections, closed } = await bridge(t, keys);
  assert.deepEqual(flags, { enabled: true, tools: true, openRouterRealtime: true });
  const other = connect('', 'https://other.invalid');
  await assert.rejects(once(other, 'open'));
  const client = connect();
  const [ready] = await once(client, 'message');
  assert.deepEqual(JSON.parse(ready), { type: 'ready' });
  assert.deepEqual(connections, [keys]);
  client.send('one sentence');
  const [delta] = await once(client, 'message');
  assert.deepEqual(JSON.parse(delta), { type: 'delta', text: 'one sentence' });
  client.send(new Uint8Array(20));
  const [code] = await once(client, 'close');
  assert.equal(code, 1003);
  await closed;
});

test('OpenRouter accepts a same-origin first-frame key without server credentials', { timeout: 5000 }, async t => {
  const { connect, flags, connections, turns, closed } = await bridge(t);
  assert.deepEqual(flags, { enabled: false, tools: false, openRouterRealtime: true });
  await assert.rejects(once(connect(), 'open'));
  await assert.rejects(once(connect('/openrouter', 'https://other.invalid'), 'open'));
  const client = connect('/openrouter');
  await once(client, 'open');
  assert.deepEqual(connections, []);
  const openRouterKey = 'sk-or-demo-key-1234';
  client.send(openRouterKey);
  const [ready] = await once(client, 'message');
  assert.deepEqual(JSON.parse(ready), { type: 'ready' });
  assert.deepEqual(turns, []);
  client.send('hello');
  const [delta] = await once(client, 'message');
  assert.deepEqual(JSON.parse(delta), { type: 'delta', text: 'hello' });
  assert.deepEqual(turns, ['hello']);
  assert.deepEqual(connections, [{ openRouterKey }]);
  client.close();
  await closed;
});

test('OpenRouter rejects malformed or binary credentials without calling any provider', { timeout: 5000 }, async t => {
  const { connect, connections } = await bridge(t, { openaiKey: 'configured' });
  for (const frame of ['hello', 'sk-or-short', 'sk-or-invalid key', 'sk-or-' + 'x'.repeat(513),
    Buffer.from('sk-or-demo-key-1234')]) {
    const client = connect('/openrouter');
    await once(client, 'open');
    client.send(frame);
    const [code] = await once(client, 'close');
    assert.equal(code, 1008);
    assert.deepEqual(connections, []);
  }
});
