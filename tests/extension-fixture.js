// Run the packaged broker, controller, views and content script as separate
// browser pages. Extension APIs, grants and events are simulated. This does not
// test the native toolbar, service-worker suspension or isolated world.
import { once } from 'node:events';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.gz': 'application/gzip',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
};

function extensionFiles(req, res, dist, omitModelLengths) {
  const file = resolve(dist, '.' + new URL(req.url, 'http://localhost').pathname);
  const info = file.startsWith(dist + sep) && statSync(file, { throwIfNoEntry: false });
  if (req.method !== 'GET' || !info?.isFile()) return res.writeHead(404).end();
  // Chrome's extension scheme can deliver packaged weights with no length.
  const omit = omitModelLengths && /^\/(models|embeddings)\//.test(req.url);
  if (!omit) res.setHeader('Content-Length', info.size);
  res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' });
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

// Runs in each document before its packaged scripts. The popup may request
// site access. An offscreen document has runtime messaging only.
function installChrome({ role, origin, extensionId, incognito, portable }) {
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

  const chrome = portable ? (window.browser = {}) : (window.chrome ??= {});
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
  chrome.extension = { inIncognitoContext: incognito };
  chrome.windows = { getCurrent: async () => ({ id: portable && role === 'panel' ? 2 : 1 }), onFocusChanged: event('focus') };
  if (portable) {
    chrome.windows.create = opts => api('newWindow', opts);
    chrome.windows.onRemoved = event('windowRemoved');
  } else chrome.sidePanel = { open: opts => api('debug', opts) };
  if (role === 'popup' || role === 'background') {
    chrome.permissions = {
      request: ({ origins }) => api('request', { origins, gesture: navigator.userActivation.isActive }),
      contains: ({ origins }) => api('contains', origins),
      remove: ({ origins }) => api('removePermissions', origins),
      onRemoved: event('revoked'),
    };
  }
  if (role === 'popup' || role === 'voice') window.close = () => api('close');
  if (role !== 'background') return;
  runtime.onStartup = event('startup');
  runtime.onInstalled = event('installed');
  if (!portable) {
    runtime.getContexts = filter => api('contexts', filter);
    chrome.offscreen = {
      createDocument: opts => api('createDocument', opts),
      closeDocument: () => api('closeDocument'),
    };
  }
  chrome.tabs = {
    query: opts => api('query', opts), create: opts => api('newTab', opts),
    sendMessage: (tabId, message, opts) => api('draw', { tabId, message, ...opts }),
    onActivated: event('activated'), onUpdated: event('updated'), onRemoved: event('removed'),
  };
  const area = name => ({
    get: keys => api('get', { name, keys }), set: record => api('set', { name, record }),
    remove: keys => api('remove', { name, keys }), clear: () => api('clear', { name }),
    setAccessLevel: async () => {},
  });
  chrome.storage = { session: area('session'), local: area('local') };
  chrome.scripting = {
    executeScript: ({ target, files, func, args, world }) =>
      api('execute', { target, files, invoke: typeof func === 'function', args, world }),
  };
}

export async function fixture(browser, options = {}) {
  const dist = resolve(options.dist || process.env.EXTENSION_DIR || 'dist/extension');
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
    const portable = !!manifest.background.scripts;
    const origin = await serve((req, res) => {
      res.setHeader('Content-Security-Policy', manifest.content_security_policy.extension_pages);
      if (manifest.cross_origin_opener_policy) res.setHeader('Cross-Origin-Opener-Policy', manifest.cross_origin_opener_policy.value);
      if (manifest.cross_origin_embedder_policy) res.setHeader('Cross-Origin-Embedder-Policy', manifest.cross_origin_embedder_policy.value);
      if (req.url === '/background.html') {
        return res.writeHead(200, { 'Content-Type': 'text/html' })
          .end('<!doctype html><script src="/background.js"></script>');
      }
      extensionFiles(req, res, dist, options.omitModelLengths);
    });
    const siteOrigin = await serve(fixtureSite);
    const otherOrigin = await serve(fixtureSite);
    const requests = [], modelWarnings = [];
    if (options.omitModelLengths) context.on('console', message => {
      if (/unable to determine content-length|expand buffer when needed/i.test(message.text())) {
        modelWarnings.push(message.text());
      }
    });
    context.on('request', request => {
      if (/^https?:/.test(request.url())) requests.push(request.url());
    });
    await context.route(/^https?:/, route => {
      const url = new URL(route.request().url());
      return [origin, siteOrigin, otherOrigin].includes(url.origin) ? route.continue() : route.abort();
    });

    const extensionId = 'abcdefghijklmnopabcdefghijklmnop';
    const roles = new Map(), ports = new Map(), tabs = new Map();
    const storage = { ...options.storage }, local = { ...options.local };
    const permissions = new Set(options.permissions), prompts = [];
    let deny = false, restarting = false;
    const notify = (view, name, ...args) => view.evaluate(([event, ...values]) =>
      window.fixtureEvent(event, ...values), [name, ...args]);

    async function surface(role) {
      const view = await context.newPage();
      roles.set(view, role);
      await view.addInitScript(installChrome, { role, origin, extensionId, portable, incognito: !!options.incognito });
      const detach = () => {
        for (const [id, peer] of ports) {
          if (peer === view || role === 'controller' || (portable && role === 'background')) disconnect(id, view);
        }
      };
      view.on('close', () => { detach(); roles.delete(view); });
      view.on('framenavigated', frame => { if (frame === view.mainFrame()) detach(); });
      return view;
    }
    const site = await surface('site'), background = await surface('background');
    // Keep an empty target for attaching routes before the first activation.
    // Only the broker's createDocument loads the offscreen controller.
    const host = portable ? background : await surface('controller');
    const controllerURL = origin + (portable ? '/background.html' : '/controller.html');
    let panel, opening, voice, focusedTool;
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

    let current = site;
    const pattern = url => url.protocol + '//' + url.hostname + '/*';
    function tab(view = current) {
      const { id, grant } = tabs.get(view);
      const url = new URL(view.url());
      const visible = grant === url.origin || permissions.has(pattern(url));
      return { id, windowId: 1, active: current === view, incognito: !!options.incognito,
        url: visible ? view.url() : undefined };
    }

    function watchSite(view, id) {
      const record = { id, grant: null };
      tabs.set(view, record);
      function updated(change) {
        if (!restarting) void notify(background, 'updated', record.id, change, tab(view)).catch(() => {});
      }
      view.on('framenavigated', frame => {
        if (frame !== view.mainFrame()) return;
        if (new URL(view.url()).origin !== record.grant) record.grant = null;
        updated({ status: 'loading', url: tab(view).url });
      });
      view.on('load', () => updated({ status: 'complete' }));
      view.on('close', () => {
        tabs.delete(view);
        if (view === current) current = tabs.keys().next().value;
        if (!background.isClosed()) void notify(background, 'removed', record.id, { windowId: 1 }).catch(() => {});
      });
    }

    async function selectSite(view) {
      if (!tabs.has(view)) throw new Error('Unknown site tab.');
      current = view;
      focusedTool = null;
      await view.bringToFront();
      await notify(background, 'activated', { tabId: tab().id, windowId: 1 });
    }
    async function openSite(url) {
      const view = await surface('site');
      await view.goto(url);
      watchSite(view, Math.max(...[...tabs.values()].map(t => t.id)) + 1);
      await selectSite(view);
      return view;
    }

    async function activate(allowed, tabId = tab().id) {
      const authorized = allowed ? new URL(current.url()).origin : null;
      Object.assign(tabs.get(current), { id: tabId, grant: authorized });
      await selectSite(current);
      if (allowed === true) {
        const view = panel && !panel.isClosed() ? panel : await openPopup();
        try {
          const reply = await view.evaluate(data => (window.browser ?? chrome).runtime.sendMessage({
            to: 'broker', op: 'enable', enabled: true, ...data,
          }), { tabId, origin: authorized });
          if (!reply?.result?.enabled) throw new Error('Broker did not enable the active site.');
        } finally {
          if (view !== panel) await view.close();
        }
      }
    }
    const grant = tabId => activate('grant', tabId);
    async function openPopup() {
      if (!tabs.get(current).grant) await grant();
      const popup = await surface('popup');
      await popup.goto(origin + '/popup.html');
      return popup;
    }

    async function documentFor(tabId, documentIds, inject = false) {
      const view = [...tabs.keys()].find(page => tabs.get(page).id === tabId);
      if (!view || (inject && !tab(view).url)) throw new Error('Missing site access.');
      const documentId = await view.evaluate(() => window.fixtureDocument);
      if (documentIds && !documentIds.includes(documentId)) throw new Error('No matching document.');
      return { view, documentId };
    }
    async function execute({ target, files, invoke, args, world }) {
      if (!portable && world !== 'ISOLATED') throw new Error('Expected isolated script execution.');
      const { view, documentId } = await documentFor(target.tabId, target.documentIds, true);
      let result;
      if (files?.length === 1 && files[0] === 'page.js') {
        // Chrome may retain the source URL of the isolated script context
        // through pushState/replaceState. Reinjection reuses that context.
        const record = tabs.get(view);
        if (record.script?.documentId !== documentId) record.script = { documentId, url: view.url() };
        await view.addScriptTag({ path: resolve(dist, 'page.js') });
      } else if (invoke) {
        if (portable) throw new Error('Use a pinned message in portable builds.');
        result = await view.evaluate(request => globalThis.__tinyGuide?.(request), args?.[0]);
      } else throw new Error('Unexpected executeScript request.');
      return [{ documentId: portable ? undefined : documentId, frameId: 0, result }];
    }

    function disconnect(id, source) {
      const peer = ports.get(id);
      if (!peer) return;
      ports.delete(id);
      void notify(source === host ? peer : host, 'disconnect', id).catch(() => {});
    }

    async function revoke(patterns) {
      const origins = [patterns].flat().filter(value => permissions.delete(value));
      if (!origins.length) return false;
      await Promise.all([...roles].filter(([, role]) => ['background', 'popup'].includes(role))
        .map(([view]) => notify(view, 'revoked', { origins, permissions: [] })));
      return true;
    }

    // Keep the extension origin and its real IndexedDB, but discard all
    // running scripts, temporary grants, ports and session storage.
    async function restart() {
      restarting = true;
      for (const [view, role] of roles) {
        if (role === 'panel' || role === 'popup') await view.close();
      }
      panel = undefined;
      await background.goto('about:blank');
      if (!portable) await host.goto('about:blank');
      for (const [view, record] of tabs) {
        record.grant = null;
        await view.reload();
      }
      for (const key of Object.keys(storage)) delete storage[key];
      await background.goto(origin + '/background.html');
      restarting = false;
      await notify(background, 'startup');
    }

    await context.exposeBinding('fixtureApi', async ({ page, frame }, method, arg, documentId) => {
      const role = roles.get(page);
      if (!role || frame !== page.mainFrame() || (role !== 'site' && new URL(frame.url()).origin !== origin)) {
        throw new Error('Wrong caller.');
      }
      const sender = role === 'background'
        ? { id: extensionId, url: origin + '/background.js' }
        : { id: extensionId, url: frame.url(), documentId: portable ? undefined : documentId };
      if (role === 'site') {
        const script = tabs.get(page)?.script;
        if (!portable && script?.documentId === documentId) sender.url = script.url;
        Object.assign(sender, { tab: tab(page), frameId: 0, origin: new URL(sender.url).origin, documentLifecycle: 'active' });
      }
      if (portable && (role === 'voice' || role === 'panel')) {
        sender.tab = { id: role === 'panel' ? 22 : 33, windowId: role === 'panel' ? 2 : 3 };
      }
      if (role === 'preview') sender.tab = { id: 44, windowId: 1 };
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
          if (role === 'popup' || role === 'voice') return page.close();
          break;
      }
      if (role === 'background' || role === 'popup') {
        if (method === 'contains') return arg.every(value => permissions.has(value));
        if (method === 'removePermissions') return revoke(arg);
        if (method === 'request') {
          if (!arg.gesture) throw new Error('Host access requires a user gesture.');
          for (const value of arg.origins) {
            const url = new URL(value);
            const declared = manifest.optional_host_permissions || [];
            if (value !== pattern(url) || ![value, url.protocol + '//*/*', '*://*/*'].some(v => declared.includes(v))) {
              throw new Error('Unexpected or undeclared host permission.');
            }
          }
          prompts.push(arg.origins);
          if (deny) { deny = false; return false; }
          for (const value of arg.origins) permissions.add(value);
          return true;
        }
      }
      if (role !== 'background') throw new Error('Only the broker has privileged APIs.');
      const area = arg?.name === 'local' ? local : storage;
      switch (method) {
        case 'contexts': return host.url() === controllerURL && (!arg.contextTypes || arg.contextTypes.includes('OFFSCREEN_DOCUMENT'))
          ? [{ contextType: 'OFFSCREEN_DOCUMENT', documentUrl: controllerURL }] : [];
        case 'createDocument':
          if (host.url() === controllerURL || arg.url !== 'controller.html') throw new Error('Invalid offscreen creation.');
          await host.goto(controllerURL);
          return;
        case 'closeDocument': await host.goto('about:blank'); return;
        case 'query':
          if (focusedTool && arg.lastFocusedWindow) return [{ active: true, windowId: focusedTool }];
          return arg?.active && current ? [tab()] : [...tabs.keys()].map(tab);
        case 'newWindow': {
          if (!portable || arg.type !== 'popup') throw new Error('Unexpected tool window.');
          let view, id;
          if (arg.url === origin + '/panel.html') {
            id = 2;
            view = await openPanel();
          } else if (arg.url === origin + '/voice.html') {
            id = 3;
            view = voice = await surface('voice');
            await view.goto(arg.url);
          } else throw new Error('Unexpected tool URL.');
          focusedTool = id;
          view.once('close', () => {
            if (focusedTool === id) focusedTool = null;
            void notify(background, 'windowRemoved', id).catch(() => {});
          });
          void notify(background, 'focus', id).catch(() => {});
          return { id };
        }
        case 'newTab': {
          if (arg.url.startsWith(origin + '/screenshot.html#') && arg.windowId === 1) {
            const preview = await surface('preview');
            await preview.goto(arg.url);
            return { id: 44, windowId: 1 };
          }
          const next = await surface('microphone');
          await next.goto(arg.url);
          return;
        }
        case 'draw': {
          if (portable && (arg.frameId !== 0 || arg.documentId)) throw new Error('Unsupported document target.');
          // A previously injected listener can still accept cleanup messages
          // after removal of the permission to inject new scripts.
          const { view } = await documentFor(arg.tabId, arg.documentId && [arg.documentId]);
          return notify(view, 'message', arg.message, sender);
        }
        case 'execute': return execute(arg);
        case 'get': {
          if (arg.keys == null) return area;
          const defaults = typeof arg.keys === 'object' && !Array.isArray(arg.keys) ? arg.keys : null;
          const keys = defaults ? Object.keys(defaults) : [arg.keys].flat();
          return { ...defaults, ...Object.fromEntries(keys.filter(key => Object.hasOwn(area, key)).map(key => [key, area[key]])) };
        }
        case 'set': Object.assign(area, arg.record); return;
        case 'remove': for (const key of [arg.keys].flat()) delete area[key]; return;
        case 'clear': for (const key of Object.keys(area)) delete area[key]; return;
        default: throw new Error('Unexpected fixture API call.');
      }
    });

    await site.goto(siteOrigin);
    watchSite(site, 1);
    await background.goto(origin + '/background.html');
    await notify(background, 'installed', { reason: 'install' });
    if (options.debug !== false) await openPanel();
    if (options.granted) await activate(true);
    return {
      get panel() { return panel; }, get voice() { return voice; }, site, host, background, close, activate, grant,
      openPopup, openPanel, storage, requests, modelWarnings, siteOrigin, otherOrigin,
      local, permissions, prompts, revoke, denyNext() { deny = true; }, restart, openSite, selectSite,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
