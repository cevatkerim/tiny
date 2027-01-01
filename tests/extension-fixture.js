// Exercise the packaged UI and page script in Chromium even on managed hosts
// where unpacked extensions cannot run. Chrome APIs, grants and events are
// simulated. This does not test the browser's native toolbar or isolated world.
import { once } from 'node:events';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const dist = resolve(process.env.EXTENSION_DIR || 'dist/extension');
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.gz': 'application/gzip',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
};

function extensionFiles(req, res) {
  const file = resolve(dist, '.' + new URL(req.url, 'http://localhost').pathname);
  const info = file.startsWith(dist + sep) && statSync(file, { throwIfNoEntry: false });
  if (req.method !== 'GET' || !info?.isFile()) return res.writeHead(404).end();
  res.writeHead(200, {
    'Content-Type': mime[extname(file)] || 'application/octet-stream',
    'Content-Length': info.size,
  });
  createReadStream(file).pipe(res);
}

function fixtureSite(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname;
  const [heading, button] = path === '/products' ? ['Products', 'Compare prices']
    : path === '/help' ? ['Help', 'Browse tutorials'] : ['Overview', 'Search catalog'];
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><title>${heading}</title>
    <nav><a href="/">Home</a> <a href="/products">Products</a> <a href="/help">Help</a>
      <a href="/logout">Sign out</a><a href="https://partner.invalid/">Partner</a></nav>
    <main>
      <h1>${heading}</h1><button onclick="window.clicked=true">${button}</button>
      <label>Email address<input type="email" value="ada@example.test"></label>
      <label>Password<input type="password" value="private-password"></label>
      <div class="account"><button>Ada Lovelace</button></div>
      <button hidden>Hidden settings</button><button disabled>Disabled settings</button>
    </main>`);
}

function installChrome(origin) {
  if (location.origin !== origin || self !== top) return;
  const listeners = {};
  function event(name) {
    const handlers = listeners[name] = new Set();
    return {
      addListener: fn => handlers.add(fn), removeListener: fn => handlers.delete(fn),
      hasListener: fn => handlers.has(fn),
    };
  }
  window.fixtureEvent = (name, ...args) => {
    for (const fn of listeners[name]) fn(...args);
  };
  Object.assign(window.chrome ??= {}, {
    tabs: {
      query: () => window.fixtureApi('query'),
      onActivated: event('activated'), onUpdated: event('updated'),
    },
    runtime: {
      getURL: path => new URL(path, origin).href,
      onMessage: event('message'),
    },
    storage: { session: {
      get: key => window.fixtureApi('get', key),
      set: record => window.fixtureApi('set', record),
      remove: key => window.fixtureApi('remove', key),
    } },
    scripting: {
      executeScript: ({ target, files, func, args }) =>
        window.fixtureApi('execute', { target, files, invoke: typeof func === 'function', args }),
    },
  });
}

export async function fixture(browser, options = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const servers = [];
  async function serve(handler) {
    const server = createServer(handler).listen(0, '127.0.0.1');
    servers.push(server);
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
  }
  async function close() {
    await context.close();
    for (const server of servers) server.close();
  }

  try {
    const manifest = JSON.parse(readFileSync(resolve(dist, 'manifest.json'), 'utf8'));
    const origin = await serve((req, res) => {
      res.setHeader('Content-Security-Policy', manifest.content_security_policy.extension_pages);
      if (manifest.cross_origin_opener_policy) res.setHeader('Cross-Origin-Opener-Policy', manifest.cross_origin_opener_policy.value);
      if (manifest.cross_origin_embedder_policy) res.setHeader('Cross-Origin-Embedder-Policy', manifest.cross_origin_embedder_policy.value);
      extensionFiles(req, res);
    });
    const siteOrigin = await serve(fixtureSite);
    const otherOrigin = await serve(fixtureSite);
    const requests = [];
    context.on('request', request => {
      if (/^https?:/.test(request.url())) requests.push(request.url());
    });
    await context.route(/^https?:/, route => {
      const url = new URL(route.request().url());
      return [origin, siteOrigin, otherOrigin].includes(url.origin) ? route.continue() : route.abort();
    });

    const site = await context.newPage();
    await site.addInitScript(() => { window.fixtureDocument = crypto.randomUUID(); });
    await site.goto(siteOrigin);
    const panel = await context.newPage();
    const storage = { ...options.storage };
    let id = 1, grant = options.granted ? siteOrigin : null;
    const tab = () => ({ id, windowId: 1, active: true, url: grant ? site.url() : undefined });
    const notify = (name, ...args) => panel.evaluate(([event, ...values]) =>
      window.fixtureEvent(event, ...values), [name, ...args]);

    async function activate(allowed, tabId = id) {
      id = tabId;
      grant = allowed ? new URL(site.url()).origin : null;
      await notify('activated', { tabId: id, windowId: 1 });
      if (grant) await notify('message', { type: 'tiny-activated', windowId: 1 }, {});
    }

    async function execute({ target, files, invoke, args }) {
      if (target.tabId !== id || !grant || new URL(site.url()).origin !== grant) {
        throw new Error('Cannot access contents of the page. Invoke the extension to grant activeTab.');
      }
      const documentId = await site.evaluate(() => window.fixtureDocument);
      if (target.documentIds && !target.documentIds.includes(documentId)) throw new Error('No matching document.');
      let result;
      if (files?.length === 1 && files[0] === 'page.js') {
        await site.addScriptTag({ path: resolve(dist, 'page.js') });
      } else if (invoke) {
        result = await site.evaluate(request => globalThis.__tinyGuide?.(request), args?.[0]);
      } else throw new Error('Unexpected executeScript request.');
      return [{ documentId, frameId: 0, result }];
    }

    await panel.exposeBinding('fixtureApi', ({ frame }, method, arg) => {
      if (frame !== panel.mainFrame() || new URL(frame.url()).origin !== origin) throw new Error('Wrong caller.');
      switch (method) {
        case 'query': return [tab()];
        case 'execute': return execute(arg);
        case 'get': return arg == null ? storage : Object.fromEntries([arg].flat()
          .filter(key => Object.hasOwn(storage, key)).map(key => [key, storage[key]]));
        case 'set': Object.assign(storage, arg); return;
        case 'remove': for (const key of [arg].flat()) delete storage[key]; return;
        default: throw new Error('Unexpected fixture API call.');
      }
    });
    await panel.addInitScript(installChrome, origin);
    await panel.goto(origin + '/panel.html');
    site.on('framenavigated', frame => {
      if (frame !== site.mainFrame()) return;
      if (new URL(site.url()).origin !== grant) grant = null;
      void notify('updated', id, { status: 'loading', url: tab().url }, tab());
    });
    site.on('load', () => { void notify('updated', id, { status: 'complete' }, tab()); });
    return { panel, site, close, activate, storage, requests, otherOrigin };
  } catch (error) {
    await close();
    throw error;
  }
}
