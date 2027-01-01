import assert from 'node:assert/strict';
import test from 'node:test';
import { packagedFetch } from '../extension/kev/packaged.js';

const prefix = '/models/organization/pack/';
const file = 'onnx/model_q4f16.onnx';
const path = prefix + file;
const loader = fetchFile => packagedFetch(prefix, { [file]: 3 }, fetchFile);
const weights = path + '_data';
const weightLoader = fetchFile => packagedFetch(prefix, { [file + '_data']: 3 }, fetchFile);

test('checking Kev metadata opens no weight stream, then inference reads the packaged file once', async () => {
  let requests = 0;
  const load = weightLoader((requested, options) => {
    requests++;
    assert.equal(requested, weights);
    assert.equal(options.redirect, 'error');
    return new Response('abc');
  });
  const probe = await load(weights);
  assert.equal(probe.headers.get('content-length'), '3');
  assert.equal(probe.headers.get('content-type'), 'application/octet-stream');
  const data = await load(weights);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 0);
  assert.equal(await data.text(), 'abc');
  assert.equal(requests, 1);
  await probe.body.cancel();
  assert.equal(requests, 1);
});

test('deferred weight reads still reject missing, mis-sized and truncated model data', async () => {
  for (const [source, reason] of [
    [new Response(null, { status: 404 }), /unavailable/],
    [new Response('ab', { headers: { 'Content-Length': '2' } }), /size/],
    [new Response('ab'), /Truncated/],
    [new Response('abcd'), /Oversized/],
  ]) {
    const response = await weightLoader(() => source)(weights);
    await assert.rejects(response.arrayBuffer(), reason);
  }
  const unknown = weightLoader(() => assert.fail('Unexpected request'));
  assert.equal((await unknown(prefix + 'other.onnx_data')).status, 404);
});

test('cancelling an active weight stream releases its reader', async () => {
  let cancelled = false;
  const source = new ReadableStream({
    start(controller) { controller.enqueue(Uint8Array.of(1)); },
    cancel() { cancelled = true; },
  });
  const response = await weightLoader(() => new Response(source, { headers: { 'Content-Length': '3' } }))(weights);
  const reader = response.body.getReader();
  assert.deepEqual((await reader.read()).value, Uint8Array.of(1));
  await reader.cancel();
  assert.ok(cancelled);
});

test('a packaged file without headers streams immediately with its verified byte count', async () => {
  let source;
  const body = new ReadableStream({ start(controller) { source = controller; } });
  const load = loader(async (requested, options) => {
    assert.equal(requested, path);
    assert.equal(options.redirect, 'error');
    return new Response(body, { headers: { 'Content-Type': 'application/octet-stream' } });
  });
  const response = await load(path);
  assert.equal(response.headers.get('content-length'), '3');
  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  const reader = response.body.getReader();
  source.enqueue(Uint8Array.of(1, 2));
  assert.deepEqual((await reader.read()).value, Uint8Array.of(1, 2));
  source.enqueue(Uint8Array.of(3));
  source.close();
  assert.deepEqual((await reader.read()).value, Uint8Array.of(3));
  assert.ok((await reader.read()).done);
});

test('wrong headers, truncated files and excess bytes still fail', async () => {
  const wrong = new Response('ab', { headers: { 'Content-Length': '2' } });
  await assert.rejects(loader(() => wrong)(path), /size/);
  for (const [bytes, reason] of [['ab', /Truncated/], ['abcd', /Oversized/]]) {
    const response = await loader(() => new Response(bytes))(path);
    await assert.rejects(response.arrayBuffer(), reason);
  }
});

test('normal responses and errors pass through and only packaged paths are requested', async () => {
  for (const response of [new Response('abc', { headers: { 'Content-Length': '3' } }),
    new Response(null, { status: 404 })]) {
    assert.equal(await loader(() => response)(path), response);
  }
  await assert.rejects(loader(async () => { throw new Error('Unavailable'); })(path), /Unavailable/);
  const load = loader(() => assert.fail('Unexpected request'));
  for (const unknown of [prefix + 'config.json', prefix + '../' + file, 'https://example.test' + path]) {
    assert.equal((await load(unknown)).status, 404);
  }
});
