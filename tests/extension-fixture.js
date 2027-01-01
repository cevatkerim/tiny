// Run the packaged broker, controller, views and content script as separate
// Chromium pages. Chrome APIs, grants and events are simulated. This does not
// test the native toolbar, service-worker suspension or isolated world.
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

// Runs in each document before its packaged scripts. Only the broker gets
// privileged APIs. An offscreen document has runtime messaging, even for
// operations such as reading session storage.
function installChrome({ role, origin, extensionId }) {
  if (self !== top || (role !== 'site' && location.origin !== origin)) return;
  const documentId = window.fixtureDocument = crypto.randomUUID();
  const api = (op, data) => window.fixtureApi(op, data, documentId);
  const events = {};
  function event(name) {
    const handlers = new Set();
    const result = {
      addListener: fn => handlers.add(fn), removeListener: fn => handlers.delete(fn),
      hasListener: fn => handlers.has(fn), emit: (...args) => [...handlers].map(fn => fn(...args)),
    };
    if (name) events[name] = result;
    return result;
  }

  const ports = new Map();
  function port(id, name, sender) {
    let pending = sender ? Promise.resolve() : api('connect', { id, name });
    const connection = {
      name, sender, onMessage: event(), onDisconnect: event(),
      postMessage(value) {
        pending = pending.then(() => api('post', { id, value })).catch(() => disconnect(id));
      },
      disconnect() {
        ports.delete(id);
        pending.then(() => api('disconnect', { id })).catch(() => {});
      },
    };
    ports.set(id, connection);
    return connection;
  }
  function disconnect(id) {
    const connection = ports.get(id);
    ports.delete(id);
    connection?.onDisconnect.emit(connection);
  }
  const runtime = {
    id: extensionId, getURL: path => new URL(path, origin).href,
    onMessage: event(), sendMessage: msg => api('message', msg),
    onConnect: event(), connect: ({ name }) => port(crypto.randomUUID(), name),
  };
  window.fixtureEvent = (name, ...args) => {
    const [id, value, sender] = args;
    switch (name) {
      case 'message': return new Promise(resolve => {
        if (!runtime.onMessage.emit(...args, resolve).includes(true)) resolve();
      });
      case 'connect': runtime.onConnect.emit(port(id, value, sender)); break;
      case 'post': ports.get(id)?.onMessage.emit(value); break;
      case 'disconnect': disconnect(id); break;
      default: events[name].emit(...args);
    }
  };

  const chrome = window.chrome ??= {};
  chrome.runtime = runtime;
  if (role === 'site') {
    // Let Playwright locate real overlay controls inside its closed shadow.
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (opts) {
      return attach.call(this, this.hasAttribute('data-tiny-assistant') ? { ...opts, mode: 'open' } : opts);
    };
    return;
  }
  if (role === 'controller') {
    Object.defineProperty(document, 'hidden', { value: true });
    Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
    return;
  }
  chrome.windows = { getCurrent: async () => ({ id: 1 }), onFocusChanged: event('focus') };
  chrome.sidePanel = { open: opts => api('debug', opts) };
  if (role === 'popup') window.close = () => api('close');
  if (role !== 'background') return;
  runtime.getContexts = filter => api('contexts', filter);
  chrome.offscreen = {
    createDocument: opts => api('createDocument', opts),
    closeDocument: () => api('closeDocument'),
  };
  chrome.tabs = {
    query: () => api('query'), create: opts => api('newTab', opts),
    sendMessage: (tabId, message, opts) => api('draw', { tabId, message, ...opts }),
    onActivated: event('activated'), onUpdated: event('updated'), onRemoved: event('removed'),
  };
  chrome.storage = { session: {
    get: key => api('get', key), set: record => api('set', record), remove: key => api('remove', key),
  } };
  chrome.scripting = {
    executeScript: ({ target, files, func, args }) =>
      api('execute', { target, files, invoke: typeof func === 'function', args }),
  };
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
      if (req.url === '/background.html') {
        return res.writeHead(200, { 'Content-Type': 'text/html' })
          .end('<!doctype html><script src="/background.js"></script>');
      }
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

    const extensionId = 'abcdefghijklmnopabcdefghijklmnop';
    const roles = new Map(), ports = new Map();
    const storage = { ...options.storage };
    const notify = (view, name, ...args) => view.evaluate(([event, ...values]) =>
      window.fixtureEvent(event, ...values), [name, ...args]);

    async function surface(role) {
      const view = await context.newPage();
      roles.set(view, role);
      await view.addInitScript(installChrome, { role, origin, extensionId });
      const detach = () => {
        for (const [id, peer] of ports) {
          if (peer === view || role === 'controller') disconnect(id, view);
        }
      };
      view.on('close', detach);
      view.on('framenavigated', frame => { if (frame === view.mainFrame()) detach(); });
      return view;
    }
    const site = await surface('site'), background = await surface('background');
    // Keep an empty target for attaching routes before the first activation.
    // Only the broker's createDocument loads the offscreen controller.
    const host = await surface('controller');
    const controllerURL = origin + '/controller.html';
    let panel, opening;
    async function openPanel() {
      if (opening) return opening;
      if (panel && !panel.isClosed()) return panel;
      opening = (async () => {
        panel = await surface('panel');
        await panel.goto(origin + '/panel.html');
        await host.waitForURL(controllerURL, { timeout: 5000 });
        return panel;
      })();
      try { return await opening; } finally { opening = null; }
    }

    let id = 1, authorized = null;
    const tab = () => ({
      id, windowId: 1, active: true,
      url: authorized && new URL(site.url()).origin === authorized ? site.url() : undefined,
    });

    async function activate(allowed, tabId = id) {
      id = tabId;
      authorized = allowed ? new URL(site.url()).origin : null;
      await notify(background, 'activated', { tabId: id, windowId: 1 });
      if (allowed === true) {
        const view = panel && !panel.isClosed() ? panel : await openPopup();
        try {
          const reply = await view.evaluate(data => chrome.runtime.sendMessage({
            to: 'broker', op: 'enable', enabled: true, ...data,
          }), { tabId: id, origin: authorized });
          if (!reply?.result?.enabled) throw new Error('Broker did not enable the active site.');
        } finally {
          if (view !== panel) await view.close();
        }
      }
    }
    const grant = tabId => activate('grant', tabId);
    async function openPopup() {
      if (!tab().url) await grant();
      const popup = await surface('popup');
      await popup.goto(origin + '/popup.html');
      return popup;
    }

    async function grantedDocument(tabId, documentIds) {
      if (tabId !== id || !tab().url) throw new Error('Missing activeTab grant.');
      const current = await site.evaluate(() => window.fixtureDocument);
      if (documentIds && !documentIds.includes(current)) throw new Error('No matching document.');
      return current;
    }
    async function execute({ target, files, invoke, args }) {
      const documentId = await grantedDocument(target.tabId, target.documentIds);
      let result;
      if (files?.length === 1 && files[0] === 'page.js') {
        await site.addScriptTag({ path: resolve(dist, 'page.js') });
      } else if (invoke) {
        result = await site.evaluate(request => globalThis.__tinyGuide?.(request), args?.[0]);
      } else throw new Error('Unexpected executeScript request.');
      return [{ documentId, frameId: 0, result }];
    }

    function disconnect(id, source) {
      const peer = ports.get(id);
      if (!peer) return;
      ports.delete(id);
      void notify(source === host ? peer : host, 'disconnect', id).catch(() => {});
    }

    await context.exposeBinding('fixtureApi', async ({ page, frame }, method, arg, documentId) => {
      const role = roles.get(page);
      if (!role || frame !== page.mainFrame() || (role !== 'site' && new URL(frame.url()).origin !== origin)) {
        throw new Error('Wrong caller.');
      }
      const sender = role === 'background'
        ? { id: extensionId, url: origin + '/background.js' }
        : { id: extensionId, url: frame.url(), documentId };
      if (role === 'site') Object.assign(sender, { tab: tab(), frameId: 0 });
      switch (method) {
        case 'message': return notify(arg.to === 'controller' ? host : background, 'message', arg, sender);
        case 'connect':
          if (host.url() !== controllerURL) throw new Error('No receiving end.');
          ports.set(arg.id, page);
          return notify(host, 'connect', arg.id, arg.name, sender);
        case 'post':
        case 'disconnect': {
          const peer = ports.get(arg.id);
          if (!peer || (page !== peer && page !== host)) throw new Error('Port disconnected.');
          if (method === 'disconnect') return disconnect(arg.id, page);
          return notify(page === host ? peer : host, 'post', arg.id, arg.value);
        }
        case 'debug':
          if (role === 'background' || role === 'popup') return (await openPanel()).bringToFront();
          break;
        case 'close':
          if (role === 'popup') return page.close();
      }
      if (role !== 'background') throw new Error('Only the broker has privileged APIs.');
      switch (method) {
        case 'contexts': return host.url() === controllerURL && (!arg.contextTypes || arg.contextTypes.includes('OFFSCREEN_DOCUMENT'))
          ? [{ contextType: 'OFFSCREEN_DOCUMENT', documentUrl: controllerURL }] : [];
        case 'createDocument':
          if (host.url() === controllerURL || arg.url !== 'controller.html') throw new Error('Invalid offscreen creation.');
          await host.goto(controllerURL);
          return;
        case 'closeDocument': await host.goto('about:blank'); return;
        case 'query': return [tab()];
        case 'newTab': {
          const next = await surface('microphone');
          await next.goto(arg.url);
          return;
        }
        case 'draw':
          await grantedDocument(arg.tabId, [arg.documentId]);
          return notify(site, 'message', arg.message, sender);
        case 'execute': return execute(arg);
        case 'get': return arg == null ? storage : Object.fromEntries([arg].flat()
          .filter(key => Object.hasOwn(storage, key)).map(key => [key, storage[key]]));
        case 'set': Object.assign(storage, arg); return;
        case 'remove': for (const key of [arg].flat()) delete storage[key]; return;
        default: throw new Error('Unexpected fixture API call.');
      }
    });

    await site.goto(siteOrigin);
    await background.goto(origin + '/background.html');
    if (options.debug !== false) await openPanel();
    if (options.granted) await activate(true);
    function updated(change) {
      void notify(background, 'updated', id, change, tab()).catch(() => {});
    }
    site.on('framenavigated', frame => {
      if (frame !== site.mainFrame()) return;
      if (new URL(site.url()).origin !== authorized) authorized = null;
      updated({ status: 'loading', url: tab().url });
    });
    site.on('load', () => updated({ status: 'complete' }));
    return {
      get panel() { return panel; }, site, host, background, close, activate, grant,
      openPopup, openPanel, storage, requests, siteOrigin, otherOrigin,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
