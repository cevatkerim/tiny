import test from 'node:test';
import assert from 'node:assert/strict';
import { isArticleRoute } from '../engine/article-route.js';
import { safeRoute } from '../engine/site-map.js';

const origin = 'https://news.test';
const cars = '/cars/2026/12/the-best-cars-ars-technica-drove-in-2026/';
const space = '/space/2026/12/nasa-schedules-emergency-spacewalks-for-space-station-due-to-thermal-issue/';

test('accepts dated headlines with a section or from the root, without relaxing saved routes', () => {
  for (const path of [cars, space, '/2026/12/the-best-cars-of-2026/', '/2026/12/31/the-best-cars-of-2026',
    '/science-news/2024/02/29/a-new-telescope-in-orbit/', '/tech-policy/1999/01/the-early-internet',
    '/2026/12/29/health/dental-insurance-missing-tooth-clause']) {
    assert.equal(isArticleRoute(path, origin), true, path);
    assert.equal(isArticleRoute(origin + path, origin), true, path);
    assert.equal(safeRoute(path, origin), null, path);
  }
  const localhost = 'http://localhost:4173';
  assert.equal(isArticleRoute(localhost + space, localhost), true);
});

test('requires a section and a substantial headline when no date is present', () => {
  assert.equal(isArticleRoute('/reviews/a-long-road-trip-in-an-electric-car/', origin), true);
  assert.equal(isArticleRoute('/science-news/what-the-new-spacewalks-mean', origin), true);
  for (const path of ['/what-the-new-spacewalks-mean/', '/cars/short-story/', '/cars/a-b-c-d-e-f-g-h-i/',
    '/cars/', '/cars/latest/', '/cars/2026/12/', '/news/cars/the-new-electric-cars/']) {
    assert.equal(isArticleRoute(path, origin), false, path);
  }
});

test('validates year, month and optional day as calendar components', () => {
  for (const date of ['26/01', '2026', '2026/00', '2026/13', '2026/1', '2026/12/00',
    '2026/11/31', '2026/02/29', '1900/02/29', '2026/12/32', '2026/12/31/01', '123456/12']) {
    assert.equal(isArticleRoute('/science/' + date + '/a-new-telescope-in-orbit/', origin), false, date);
  }
});

test('rejects external, credentialed, ambiguous or non-canonical URLs', () => {
  for (const href of [null, 1, {}, '', 'file://' + cars, 'http://news.test' + cars, '//news.test' + cars,
    'https://other.test' + cars, 'https://news.test:4443' + cars, 'https://news.test.evil.test' + cars,
    'https://me:pass@news.test' + cars, 'https://user@news.test' + cars, 'https://@news.test' + cars,
    '/x/..' + cars, '/.' + cars, '/x/%2e%2e' + cars, '/news%2fother' + cars, '/news\\..' + cars,
    ' ' + cars, cars + '\n', cars + '?', cars + '#', cars + '?utm_source=social', cars + '#comments',
    cars.replace('best', 'best%2Dnew'), cars.slice(0, -1) + '.pdf']) {
    assert.equal(isArticleRoute(href, origin), false, String(href));
  }
  for (const base of [undefined, '', 'file://local', 'https://user@news.test', origin + '/not-an-origin']) {
    assert.equal(isArticleRoute(cars, base), false, String(base));
  }
});

test('rejects action endpoints, private routes, identifiers and oversized or opaque slugs', () => {
  for (const part of ['add', 'messages', 'orders', 'save', 'payment', 'update', 'change']) {
    assert.equal(isArticleRoute('/' + part + '/the-future-of-electric-cars', origin), false, part);
    assert.equal(isArticleRoute('/2026/12/29/' + part + '/the-future-of-electric-cars', origin), false, part);
  }
  for (const part of ['logout', 'sign-out', 'delete', 'checkout', 'download', 'unsubscribe', 'reset',
    'redirect', 'private', 'users', 'profile', 'account', 'api', 'session', 'token', 'secret', 'auth', 'password']) {
    assert.equal(isArticleRoute('/' + part + '/the-future-of-electric-cars', origin), false, part);
    assert.equal(isArticleRoute('/news/2026/12/how-to-' + part + '-an-item', origin), false, part);
  }
  for (const token of ['12345', '9876543210', 'abc123', 'sk-or-v1-key', 'deadbeef', 'a'.repeat(32),
    '7bdd7ef7-0348-4844-8e38-edb302524bc7', 'news-'.repeat(40) + 'report']) {
    assert.equal(isArticleRoute('/space/2026/12/a-new-report-' + token + '/', origin), false, token);
  }
});
