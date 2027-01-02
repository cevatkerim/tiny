// Serve the same static pages as the Meridian Worker for local walkthroughs.
import { createServer } from 'node:http';
const embedded = process.argv.includes('--widget');
const { default: meridian } = embedded ? await import('../dist/meridian-widget.mjs') : await import('./reading-room.mjs');

const port = Number(process.env.PORT ?? (embedded ? 4175 : 4174));
const server = createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const response = await meridian.fetch(new Request('http://127.0.0.1/' + req.url.replace(/^\/+/, '')));
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(req.method === 'HEAD' ? undefined : await response.text());
});
server.listen(port, '127.0.0.1', () => {
  const address = 'http://127.0.0.1:' + server.address().port;
  console.log('Meridian news   ' + address + '/');
  console.log('Studio Help     ' + address + '/help');
  if (embedded) {
    console.log('CMC Cinemas     ' + address + '/cinema/');
    console.log('Soundroom       ' + address + '/cinema/soundroom/');
    console.log('Tiny timing     ' + address + '/?debug=1');
  }
  else console.log('Action checks   ' + address + '/checks');
});
