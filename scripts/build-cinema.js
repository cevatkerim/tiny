import { copyFileSync, globSync, mkdirSync, rmSync } from 'node:fs';

// Keep the Pages artifact independent of the extension, widget and model files.
const source = 'examples/cinema';
const out = 'dist/cinema';
const files = ['index.html', 'style.css', 'client.js', 'program.js', 'webmcp.js', ...globSync('*.svg', { cwd: source })];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const name of files) copyFileSync(source + '/' + name, out + '/' + name);
for (const name of ['LICENSE', 'NOTICE']) copyFileSync(name, out + '/' + name + '.txt');
