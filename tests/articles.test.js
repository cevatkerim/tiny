import test from 'node:test';
import assert from 'node:assert/strict';
import { rank } from '../engine/ranking.js';
import { pickTarget, requestedLink } from '../engine/selection.js';
import { rememberPage } from '../engine/site-map.js';

const article = (id, name, section = '') => ({ id, kind: 'article', name, section, label: 'Article · ' + name, canOpen: true });
const nav = name => ({ id: name, kind: 'nav', name, label: 'Navigation · ' + name, canOpen: true });
const cars = article('feature', 'The best cars Ars Technica drove in 2026', 'cars');
const nasa = article('nasa', 'NASA schedules emergency spacewalks for space station due to thermal issue', 'space');
const truck = article('truck', 'Production begins on the new electric truck', 'cars');
const feed = [nav('About'), nav('Cars'), nav('Space'), nav('News'), nav('Help'),
  ...Array.from({ length: 44 }, (_, i) => article(String(i), 'Local history museum exhibit ' + i)),
  article('films', 'Our best films of 2026'), article('probe', 'A mission to a distant planet', 'space'),
  cars, truck, nasa,
];

test('topics find headlines anywhere in the feed before Kev or a paid model runs', async () => {
  const calls = [];
  const resolve = () => { calls.push('called'); return 'About'; };
  for (const [command, expected] of [
    ['cars', cars], ['show me the article about cars', cars], ['something around cars', cars],
    ['I am interested in the car article', cars], ['Find a story about automobiles', cars],
    ['highlight the best cars', cars], ['find the electric truck article', truck],
    ['spacewalks', nasa], ['space walk', nasa], ['Find the space-walk article', nasa],
    ['What about the NASA space walks?', nasa], ['anything on extravehicular activity?', nasa],
    ['Find the story about the thermal issue', nasa],
  ]) {
    const result = await pickTarget(command, feed, { resolve });
    assert.equal(result.item, expected, command);
    assert.equal(result.matches[0], expected);
  }
  assert.deepEqual(calls, []);
});

test('article results are ranked groups and preserve explicit navigation', () => {
  assert.deepEqual(rank('cars', feed).matches, [cars, truck]);
  assert.deepEqual(rank('best cars', feed).matches, [cars]);
  assert.deepEqual(rank('science fiction movies', feed).matches, []);
  assert.deepEqual(rank('articles about space', feed).matches, [nasa, feed.at(-4)]);
  assert.deepEqual(rank('find articles about cars or spacewalks', feed).matches, [cars, nasa, truck]);
  assert.equal(rank('show movies', feed).local?.id, 'films');
  assert.equal(rank('go to cars', feed).local.kind, 'nav');
  assert.equal(rank('open news', feed).local.kind, 'nav');
  assert.equal(rank('open about', feed).local.name, 'About');
  assert.equal(requestedLink('Open Cars', feed).kind, 'nav');
  assert.equal(requestedLink('Open the story about cars', feed), null);
  assert.equal(requestedLink('Open ' + cars.name, feed), null);
});

test('unresolved story requests offer only short, distinct headline labels and never fall back to About', async () => {
  const text = 'Find the article about a comet orbiting Pluto';
  let choices;
  const result = await pickTarget(text, feed, { resolve: (_, options) => {
    choices = options.choices;
    return 'About';
  } });
  assert.equal(choices.length, 32);
  assert.ok(choices.every(item => item.label.startsWith('Article · ') && Object.keys(item).length === 2));
  assert.equal(result.item, null);
  assert.equal(rank(text, feed).local, null);
});

test('the site map does not cache article headlines or category information', () => {
  const origin = 'https://news.test';
  const [page] = rememberPage([], { origin, href: origin + '/', items: feed });
  assert.deepEqual(page.labels, []);
  assert.equal(page.title, '/');
});
