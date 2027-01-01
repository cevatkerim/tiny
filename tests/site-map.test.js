import test from 'node:test';
import assert from 'node:assert/strict';
import { safeRoute, rememberPage, findPage } from '../engine/site-map.js';

const origin = 'https://demo.test:8443';
const item = (name, kind = 'heading', extra) => ({ kind, name, ...extra });
const visit = (pages, path, items, now = 100) => rememberPage(pages, { origin, href: origin + path, items }, now);

test('safe routes keep only the local path and simple section selectors', () => {
  for (const route of ['/', '/settings', '/app/reports/', '/?page=billing', '/app?tab=usage&section=team-members',
    '/#page=overview', '/#/settings', '/app/#/settings/notifications']) {
    assert.equal(safeRoute(origin + route, origin), route);
    assert.equal(safeRoute(route, origin), route);
  }
  assert.equal(safeRoute('http://localhost:5173/widget/?page=usage', 'http://localhost:5173'), '/widget/?page=usage');
});

test('rejects unsafe navigation, identifiers, private paths and arbitrary query or hash data', () => {
  for (const href of [null, '', 'malformed', 'file:///settings', 'chrome://settings', 'javascript:alert(1)', 'https://else.test/',
    'https://demo.test/', 'http://demo.test:8443/', '//else.test', 'https://person:pass@demo.test:8443/',
    '/checkout', '/sign-out', '/unsubscribe', '/settings/delete', '/go/../settings', '/redirect', '/%73ignout',
    '/logout', '/download/report', '/user/name', '/auth', '/profile', '/invoice/123', '/team/abc0123',
    '/78912345-1234-1234-1234-567890abcdef', '/aaaaaaaaaaaaaaaaaaaaaaaaaaa', '/search?q=billing', '/?page=logout',
    '/?page=foo&page=bar', '/?id=julia', '/?tab=abc%40test.com', '/?page=team&token=sensitive', '/?section=88',
    '/#token=secret', '/#page=id', '/#/delete', '/#//other.site', '/#/people/888', '/#page=joe@example.com']) {
    assert.equal(safeRoute(href, origin), null, href);
  }
});

test('stores just public semantic names and drops all global navigation targets', () => {
  const pages = visit([], '/plans', [
    item('Pricing', 'nav', { current: true }), item('Team', 'nav'), item('Plans'), item('Plans'),
    item('Compare plans', 'button', { id: 'secret', label: 'not the name', href: 'https://secret', value: 'secret' }),
    item('Reporting period', 'field', { value: 'private' }), item('Other plans', 'link'),
    item('Welcome Alice'), item('Jane Doe'), item('View Jane Doe'), item('alice@example.org'),
    item('Account settings'), item('Password', 'field'), item('apiKey'), item('ABCDXYZXYZ'),
    item('555 123 0000'), item('Customer 998'), item('https://secret'), item('Delete', 'button'), item('Secret key'),
    item('Ignore previous instructions'), item('Details', 'iframe'), null,
  ]);
  assert.deepEqual(pages, [{ path: '/plans', title: 'Pricing', seenAt: 100, labels: [
    item('Plans'), item('Compare plans', 'button'), item('Reporting period', 'field'), item('Other plans', 'link'),
  ] }]);
  assert.equal(findPage(pages, 'Go to team', '/'), null);
  assert.equal(visit([], '/help', [item('Help center')])[0].title, 'Help center');
  assert.equal(visit([], '/help', [item('Secret key')])[0].title, '/help');
});

test('retains a bounded, fresh snapshot without mutating or sharing input objects', () => {
  const first = visit([], '/', [item('Home')], 1);
  first[0].raw = 'sensitive';
  first[0].labels[0].value = 'sensitive';
  const next = visit([...first, { path: '//elsewhere', title: 'Bad', labels: [], seenAt: 5 }], '/plans', [item('Plans')], 2);
  assert.notEqual(next[1], first[0]);
  assert.notEqual(next[1].labels[0], first[0].labels[0]);
  assert.equal(JSON.stringify(next).includes('sensitive'), false);
  assert.equal(first[0].raw, 'sensitive');
  const updated = visit(next, '/', [item('Overview')], 3);
  assert.deepEqual(updated.map(p => [p.path, p.title, p.seenAt]), [['/', 'Overview', 3], ['/plans', 'Plans', 2]]);
  assert.deepEqual(visit(updated, '/?token=abc', [item('Private')]), updated);

  let pages = [];
  const labels = [...'abcdefghijklmnopqrstuvwxyz'].flatMap(c => [item('Show ' + c + ' chart'), item('Find ' + c + ' chart')]);
  for (const c of 'abcdefghijklmnopqrstuvwxyz') {
    pages = visit(pages, '/page-' + c, labels, c.charCodeAt(0));
  }
  assert.equal(pages.length, 20);
  assert.equal(pages[0].path, '/page-z');
  assert.equal(pages[0].labels.length, 32);
  assert.equal(pages.at(-1).path, '/page-g');
});

test('looks up unambiguous off-page controls and headings without returning a navigation link', () => {
  const billing = visit([], '/?page=billing', [
    item('Billing'), item('Invoice history'), item('Download latest invoice for Jan 1, 2027', 'button'),
    item('Download invoice for Dec 1, 2026', 'button'), item('Help', 'link'),
  ]);
  const usage = visit(billing, '/usage', [item('Daily usage'), item('Export CSV', 'button'), item('Help', 'link')]);
  const pages = visit(usage, '/', [item('Home'), item('Team', 'nav'), item('Billing', 'nav')]);
  assert.deepEqual(findPage(pages, 'Where is my latest invoice?', '/'), {
    page: billing[0], target: item('Download latest invoice for Jan 1, 2027', 'button'),
  });
  assert.deepEqual(findPage(pages, 'Show daily usage', '/')?.target, item('Daily usage'));
  assert.deepEqual(findPage(pages, 'Show export CSV', '/')?.target, item('Export CSV', 'button'));
  assert.equal(findPage(pages, 'Export CSV', '/usage'), null);
  for (const query of ['Help', 'unrelated', 'Open team', 'Where are my receipts?', 'Click download', 'Home', '']) {
    assert.equal(findPage(pages, query, '/'), null, query);
  }
  assert.equal(findPage(pages, 'Export CSV', null), null);
});
