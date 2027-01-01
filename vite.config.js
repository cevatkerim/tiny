import { defineConfig, loadEnv } from 'vite';
import { WebSocketServer } from 'ws';
import { createAssistant } from './server/assistant.js';

// Only a local development/preview server with credentials can use AI.
// The static dist/ and single-file builds need no server or API keys.
export function assistantPlugin(keys, connect = createAssistant) {
  function attach({ httpServer, middlewares }) {
    function local(request) {
      const peer = request.socket.remoteAddress;
      return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer)
        && /^(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$/i.test(request.headers.host);
    }
    middlewares.use('/api/assistant', (req, res) => {
      const enabled = local(req) && Boolean(keys.openaiKey);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ enabled, tools: enabled && Boolean(keys.mistralKey) }));
    });
    if (!httpServer || !keys.openaiKey) return;
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
    httpServer.on('upgrade', (req, socket, head) => {
      if (req.url !== '/api/assistant') return;
      const scheme = req.socket.encrypted ? 'https' : 'http';
      if (!local(req) || req.headers.origin !== scheme + '://' + req.headers.host || wss.clients.size >= 3) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, client => {
        function send(message) {
          if (client.readyState === client.OPEN) client.send(JSON.stringify(message));
        }
        let assistant;
        client.on('close', () => assistant?.close());
        client.on('error', () => client.terminate());
        try {
          assistant = connect({ ...keys, send });
          client.on('message', (message, binary) => {
            if (binary) return client.close(1003);
            const text = message.toString().trim();
            if (!text || text.length > 4000) return client.close(1008);
            assistant.turn(text);
          });
        } catch {
          send({ type: 'error', message: 'Assistant setup failed. Check your server configuration.' });
          client.close();
        }
      });
    });
  }
  return { name: 'local-assistant', configureServer: attach, configurePreviewServer: attach };
}

export default defineConfig(({ mode }) => {
  const keys = loadEnv(mode, process.cwd(), ['OPENAI_API_KEY', 'MISTRAL_API_KEY']);
  return {
    build: { assetsInlineLimit: 160_000 },
    plugins: [assistantPlugin({ openaiKey: keys.OPENAI_API_KEY, mistralKey: keys.MISTRAL_API_KEY })],
  };
});
