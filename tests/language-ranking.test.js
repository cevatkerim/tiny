import test from 'node:test';
import assert from 'node:assert/strict';
import { rank } from '../engine/ranking.js';
import { requestedLink } from '../engine/selection.js';

const search = { kind: 'button', name: 'Поиск' };
const settings = { kind: 'nav', name: 'Налаштування', canOpen: true };
const contact = { kind: 'link', name: 'Зворотний зв’язок' };
const cars = { kind: 'article', name: 'Поиск парковки для электромобилей' };
const flight = { kind: 'article', name: 'Новий супутник досліджує Землю' };
const feed = [search, settings, contact, cars, flight];

test('Russian and Ukrainian control labels match without losing Cyrillic letters', () => {
  for (const [command, expected] of [
    ['ПОИСК', search], ['Пожалуйста, покажите мне поиск.', search],
    ['Найди кнопку Поиск', search], ['Знайдіть налаштування!', settings],
    ['Будь ласка, покажи мені налаштування', settings],
    ['Де зворотний звʼязок?'.normalize('NFD'), contact],
  ]) {
    assert.equal(rank(command, feed).local, expected, command);
    assert.equal(requestedLink(command, feed), null);
  }
});

test('headline prompts isolate the requested topic and preserve exact titles', () => {
  assert.deepEqual(rank('Найди статью про поиск', feed).matches, [cars]);
  assert.deepEqual(rank('Покажи мне статьи о погоде', feed).matches, []);
  assert.deepEqual(rank('Знайди статтю про супутник', feed).matches, [flight]);
  assert.deepEqual(rank('Покажи новини', feed).matches, [cars, flight]);
  const similar = { kind: 'article', name: flight.name + ' з космосу' };
  assert.deepEqual(rank(flight.name.normalize('NFD'), [similar, ...feed]).matches, [flight, similar]);
});

test('literal matching does not translate labels or guess between duplicate controls', () => {
  assert.equal(rank('Покажи настройки', [settings]).local, null);
  assert.equal(rank('Покажи налаштування', [settings, { ...settings }]).local, null);
  assert.equal(rank('Знайди пошук', [{ kind: 'button', name: 'Search' }]).local, null);
});
