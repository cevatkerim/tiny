// A separate deployment wraps the unmodified extension test site. All pages
// import the published widget as-is. No API credentials or server inference.
import meridian from './reading-room.mjs';
import { cinemaFiles } from './cinema/files.js';
import widget from '../dist/widget/tiny-guide.js?raw';
import licenses from '../dist/widget/licenses.txt?raw';
import modelWorker from '../dist/widget/tiny-models.js?raw';
import ort from '../dist/widget/ort-wasm-simd-threaded.mjs?raw';
import modelLicenses from '../dist/widget/model-licenses.txt?raw';
import logo from '../extension/icon.svg?raw';
import client from './meridian-bar.js?raw';
import styles from './meridian-widget.css?raw';

const privacy = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tiny Assistant · Privacy</title><link rel="icon" href="/tiny.svg">
<style>
body { background:#fffcf4; color:#15294a; font:17px/1.65 system-ui,sans-serif; margin:auto; max-width:44rem; padding:24px 6% 96px }
nav,nav a { display:flex; align-items:center; gap:10px; font-size:15px; font-weight:650; text-decoration:none }
nav { border-bottom:2px solid; justify-content:space-between; padding-bottom:22px }
h1,h2 { font: bold clamp(2.2rem,6vw,3.8rem)/1.06 Georgia,serif; letter-spacing:-.04em; margin:1em 0 .4em }
h2 { font-size:1.75rem; margin-top:1.65em }
h1+p { font-size:.9em; color:#655f53 }
li { margin-block:.85em }
a { color:inherit; text-underline-offset:.2em }
a:hover { color:#983807 }
</style>
<nav><a href="/"><img src="/tiny.svg" alt="" width="34" height="34">Tiny Assistant</a>
<a href="https://github.com/cevatkerim/tiny">GitHub
<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
 stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13 13 3M4 3h9v9"/></svg></a></nav>
<main>${import.meta.env.PRIVACY_HTML}</main></html>`;

const files = new Map([
  ...cinemaFiles,
  ['/privacy', ['text/html', privacy]],
  ['/tiny-guide.js', ['text/javascript', widget]],
  ['/meridian-bar.js', ['text/javascript', client]],
  ['/tiny.svg', ['image/svg+xml', logo]],
  ['/tiny-models.js', ['text/javascript', modelWorker]],
  ['/ort-wasm-simd-threaded.mjs', ['text/javascript', ort]],
  ['/licenses.txt', ['text/plain', licenses + '\n\n' + modelLicenses]],
]);
const policy = [
  "default-src 'none'", "script-src 'self' blob: 'wasm-unsafe-eval'",
  "worker-src 'self' blob:", "style-src 'unsafe-inline'", "img-src 'self'",
  "connect-src https://dkaraush.github.io/tinyasr/ https://cdn.jsdelivr.net/npm/ https://huggingface.co https://*.hf.co",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');
const headers = {
  'Content-Security-Policy': policy,
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-cache',
};

const badge = `<button type="button" class="tiny-badge" data-guide-ignore popovertarget="about-tiny"
    aria-label="About the Tiny Assistant demo">
  <img src="/tiny.svg" alt="" width="24" height="24">
  <span>Tiny Assistant</span>
  <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.7" fill="none"/></svg>
</button>`;

const demoStrip = `<aside class="tiny-demo" aria-label="Tiny Assistant demos" data-guide-ignore>
  <div>${badge}<span>Sample news site</span></div>
  <div>
    <a href="/cinema/">Try site tools at the cinema <span aria-hidden="true">→</span></a>
    <a href="https://github.com/cevatkerim/tiny">GitHub
      <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13 13 3M4 3h9v9"/></svg></a>
  </div>
</aside>`;

function about(debug) {
  return `<aside popover id="about-tiny" aria-label="About Tiny Assistant" data-guide-ignore>
    <div><img src="/tiny.svg" alt="" width="32" height="32"><strong>Tiny Assistant</strong>
    <button popovertarget="about-tiny" popovertargetaction="hide" aria-label="Close">×</button></div>
    <p>Find a headline or control on this page. Choose <strong>Talk to Tiny</strong> to speak in English or tap the keyboard to type.</p>
    <p>Type right away or choose which models to download. Voice input needs about 36 MB. Speech and matching run on your device.</p>
    <button id="show-models">Try MiniLM and Kev</button>
    <div><a href="https://github.com/cevatkerim/tiny">GitHub</a>
    <a href="${debug ? '?' : '?debug=1'}">${debug ? 'Exit debug' : 'Inspect timing'}</a>
    <a href="/privacy">Privacy</a>
    <a href="/licenses.txt">Licenses</a></div>
  </aside>`;
}

export default {
  async fetch(request) {
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
    }
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === '/cinema' || pathname === '/cinema/soundroom') {
      return new Response(null, { status: 308, headers: { Location: pathname + '/' } });
    }
    const file = files.get(pathname);
    let status = 200, [type, content] = file || ['text/html'];
    if (!file) {
      const page = meridian.fetch(request);
      // The action audit is specific to the extension's prefetch panel.
      if (!page.ok || /^\/checks\/?$/.test(pathname)) {
        status = 404;
        type = 'text/plain';
        content = 'Page not found';
      } else {
        const news = !pathname.startsWith('/help');
        content = (await page.text())
          .replace('<title>', '<link rel="icon" href="/tiny.svg"><title>' + (pathname === '/' ? 'Tiny Assistant demo · ' : ''))
          .replace('</style>', () => styles + '</style>')
          .replace('<header>', () => (news ? demoStrip : '') + '<header>')
          .replace('<small>Sample edition</small>', news ? '' : badge)
          .replace('</html>', () => about(searchParams.get('debug') === '1') +
            '<script type="module" src="/meridian-bar.js"></script></html>');
      }
    }
    return new Response(request.method === 'HEAD' ? null : content, {
      status, headers: { ...headers, 'Content-Type': type + '; charset=utf-8',
        ...(pathname === '/cinema/' && { 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }),
      },
    });
  },
};
