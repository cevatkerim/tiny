import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostPattern, sessionStorageFor, siteAccess } from '../extension/site-access.js';
import { preferences } from '../extension/preferences.js';

const a = 'https://docs.example.org';
const b = a + ':8443';
const tab = (url, id = 1) => ({ id, windowId: 1, url });

test('existing and invalid site settings keep speech in manual English', () => {
  for (const prior of [{}, { language: 'xx', autoDetect: 'false' }, { language: 'constructor' },
    { language: ['ru'], autoDetect: 1 }, { language: 'auto' }]) {
    assert.equal(preferences(prior).language, 'en');
    assert.equal(preferences(prior).autoDetect, false);
  }
  assert.equal(preferences({ language: 'ru' }).language, 'ru');
  assert.equal(preferences({ handsFreeTools: 'true' }).handsFreeTools, false);
});

function area() {
  const values = {};
  return {
    values,
    async get(names) {
      return structuredClone(names === null ? values : Object.fromEntries([names].flat()
        .filter(key => key in values).map(key => [key, values[key]])));
    },
    async set(data) { Object.assign(values, structuredClone(data)); },
    async remove(keys) { for (const key of [keys].flat()) delete values[key]; },
  };
}

function browser() {
  const grants = new Set();
  return {
    storage: { local: area(), session: area() }, grants,
    permissions: {
      contains: async ({ origins }) => origins.every(x => grants.has(x)),
      remove: async ({ origins }) => origins.forEach(x => grants.delete(x)),
    },
  };
}

test('permission patterns only accept a canonical web origin and never broaden to wildcard hosts', () => {
  assert.equal(hostPattern(b), 'https://docs.example.org/*');
  assert.equal(hostPattern('http://127.0.0.1:8080'), 'http://127.0.0.1/*');
  for (const origin of ['file:///tmp', 'chrome://settings', 'https://*', 'http://*.example.org',
    'https://name:pass@example.org', a + '/path', a + '?id=1', 'null', '']) {
    assert.equal(hostPattern(origin), undefined);
  }
});

test('same Chrome pattern, two origins and independent display choices', async () => {
  const chrome = browser();
  const access = siteAccess(chrome);
  chrome.grants.add(hostPattern(a));
  await access.configure(await access.resolve(tab(a)), true, true);
  await access.display(await access.resolve(tab(a)), { reveal: 'manual', dim: false, key: 'secret', linkId: 1,
    language: 'uk', autoDetect: true, voiceFollowUp: false, handsFreeTools: true });
  assert.equal((await access.resolve(tab(b))).enabled, false);
  await access.configure(await access.resolve(tab(b)), true, true);
  assert.deepEqual(chrome.storage.local.values['tiny:site:' + a],
    { reveal: 'manual', dim: false, suggestions: true, language: 'uk', autoDetect: true, voiceFollowUp: false, handsFreeTools: true });
  assert.equal((await access.resolve(tab(b))).savedPrefs.voiceFollowUp, true);
  assert.equal((await access.resolve(tab(b))).savedPrefs.handsFreeTools, false);
  assert.equal((await access.resolve(tab(b))).savedPrefs.language, 'en');
  assert.equal((await access.resolve(tab(b))).savedPrefs.autoDetect, false);
  assert.equal((await access.resolve(tab(b))).savedPrefs.reveal, 'hover');
  await access.configure(await access.resolve(tab(b)), false, false);
  assert.equal((await access.resolve(tab(a))).remembered, true);
  await access.configure(await access.resolve(tab(a)), false, false);
  assert.equal(chrome.grants.size, 0);
  assert.deepEqual(chrome.storage.local.values, {});
});

test('temporary access expires on navigation and never becomes site-wide without an actual grant', async () => {
  const chrome = browser();
  const access = siteAccess(chrome);
  await access.configure(await access.resolve(tab(a)), true, true);
  assert.equal((await access.resolve(tab(a, 2))).enabled, false);
  assert.deepEqual(chrome.storage.local.values, {});
  await access.navigated(1, a + '/docs');
  assert.equal((await access.resolve(tab(a))).enabled, true);
  await access.navigated(1, b);
  assert.equal((await access.resolve(tab(a))).enabled, false);
  await access.configure(await access.resolve(tab(a)), true, false);
  chrome.grants.add(hostPattern(a));
  await access.configure(await access.resolve(tab(a, 2)), true, true);
  chrome.grants.clear();
  assert.deepEqual(await access.revoked(), [a]);
  assert.equal((await access.resolve(tab(a))).enabled, false);
  assert.equal((await access.resolve(tab(a, 2))).enabled, false);
});

test('private windows never reuse regular site grants, preferences, indexes or prefetch consent', async () => {
  const chrome = browser();
  const regular = siteAccess(chrome);
  chrome.grants.add(hostPattern(a));
  await regular.configure(await regular.resolve(tab(a)), true, true);
  const index = 'tiny:content:v2:' + a;
  await chrome.storage.session.set({ [index]: { linkId: 'regular' } });
  const incognito = { ...chrome, extension: { inIncognitoContext: true } };
  const privateSite = siteAccess(incognito);
  const privateStore = sessionStorageFor(incognito);
  assert.equal((await privateSite.resolve(tab(a))).enabled, false);
  assert.deepEqual(await privateStore.get(null), {});
  await privateStore.set({ [index]: { linkId: 'private' } });
  assert.deepEqual(await privateStore.get(index), { [index]: { linkId: 'private' } });
  await privateStore.remove([index]);
  await privateSite.configure(await privateSite.resolve(tab(a)), true, true);
  assert.equal((await privateSite.resolve(tab(a))).remembered, false);
  await privateSite.configure(await privateSite.resolve(tab(a)), false, false);
  assert.equal((await regular.resolve(tab(a))).remembered, true);
  assert.equal((await chrome.storage.session.get(index))[index].linkId, 'regular');
});
