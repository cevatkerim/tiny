import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import WebSocket from 'ws';
import { assistantPlugin } from '../vite.config.js';

test('local Vite bridge exposes flags, accepts same-origin text and releases the session', { timeout: 5000 }, async t => {
  const closed = Promise.withResolvers();
  const keys = { openaiKey: 'example-openai', mistralKey: 'example-mistral' };
  const plugin = assistantPlugin(keys, ({ send }) => {
    send({ type: 'ready' });
    return { turn: text => send({ type: 'delta', text }), close: closed.resolve };
  });
  const server = await createServer({
    configFile: false, plugins: [plugin], envDir: false, optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  t.after(() => server.close());
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const url = origin.replace('http:', 'ws:') + '/api/assistant';
  const config = await fetch(origin + '/api/assistant');
  assert.deepEqual(await config.json(), { enabled: true, tools: true });

  const other = new WebSocket(url, { origin: 'https://other.invalid' });
  await assert.rejects(once(other, 'open'));
  const client = new WebSocket(url, { origin });
  const [ready] = await once(client, 'message');
  assert.deepEqual(JSON.parse(ready), { type: 'ready' });
  client.send('one sentence');
  const [delta] = await once(client, 'message');
  assert.deepEqual(JSON.parse(delta), { type: 'delta', text: 'one sentence' });
  client.send(new Uint8Array(20));
  const [code] = await once(client, 'close');
  assert.equal(code, 1003);
  await closed.promise;
});
