// The demo serves only the small, fixed list of files packed at build time.
// The browser fetches TinyASR separately on first use. No chat or audio API.
const files = /*STATIC_FILES*/ {};
const headers = {
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' https://dkaraush.github.io https://openrouter.ai; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
export default {
  fetch(request) {
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
    }
    const { pathname } = new URL(request.url);
    const path = pathname === '/' ? '/index.html' : pathname;
    if (!Object.hasOwn(files, path)) return new Response(null, { status: 404, headers });
    const [type, content] = files[path];
    const response = new Response(request.method === 'HEAD' ? null : content, {
      headers: { ...headers, 'Content-Type': type + '; charset=utf-8' },
    });
    if (path === '/tiny-guide.js') response.headers.set('Access-Control-Allow-Origin', '*');
    return response;
  },
};
