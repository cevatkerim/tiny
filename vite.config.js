import { defineConfig, loadEnv } from 'vite';
import { readFileSync } from 'node:fs';
import { WebSocketServer } from 'ws';
import { createAssistant } from './server/assistant.js';

// The Realtime routes are loopback-only. Ordinary OpenRouter text requests
// go directly from the user's browser to OpenRouter, bypassing this plugin.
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
      res.end(JSON.stringify({ enabled, tools: enabled && Boolean(keys.mistralKey), openRouterRealtime: local(req) }));
    });
    if (!httpServer) return;
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
    httpServer.on('upgrade', (req, socket, head) => {
      const viaRouter = req.url === '/api/assistant/openrouter';
      if (!viaRouter && req.url !== '/api/assistant') return;
      const scheme = req.socket.encrypted ? 'https' : 'http';
      if ((!viaRouter && !keys.openaiKey) || !local(req) ||
          req.headers.origin !== scheme + '://' + req.headers.host || wss.clients.size >= 3) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, client => {
        function send(message) {
          if (client.readyState === client.OPEN) client.send(JSON.stringify(message));
        }
        let assistant;
        const deadline = setTimeout(() => client.terminate(), 8000);
        client.on('close', () => {
          clearTimeout(deadline);
          assistant?.close();
        });
        client.on('error', () => client.terminate());
        function start(credentials) {
          clearTimeout(deadline);
          try {
            assistant = connect({ ...credentials, send });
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
        }
        if (!viaRouter) return start(keys);
        // Only this route expects a credential as the first frame. Never put
        // it in a URL, a log, server configuration, or the conversation.
        client.once('message', (message, binary) => {
          const key = message.toString();
          if (binary || !/^sk-or-[A-Za-z0-9_.-]{8,512}$/.test(key)) return client.close(1008);
          start({ openRouterKey: key });
        });
      });
    });
  }
  return { name: 'local-assistant', configureServer: attach, configurePreviewServer: attach };
}

export default defineConfig(({ mode }) => {
  const keys = loadEnv(mode, process.cwd(), ['OPENAI_API_KEY', 'MISTRAL_API_KEY']);
  return {
    build: { assetsInlineLimit: 160_000 },
    plugins: [
      assistantPlugin({ openaiKey: keys.OPENAI_API_KEY, mistralKey: keys.MISTRAL_API_KEY }),
      {
        name: 'project-licenses',
        apply: 'build',
        generateBundle() {
          for (const name of ['LICENSE', 'NOTICE']) {
            this.emitFile({ type: 'asset', fileName: 'licenses/' + name + '.txt', source: readFileSync(name) });
          }
        },
      },
    ],
  };
});
