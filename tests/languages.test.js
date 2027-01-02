import test from 'node:test';
import assert from 'node:assert/strict';
import { isBundled, packFor, speechLanguages, speechPacks, speechSettings } from '../engine/languages.js';
import { foldLabel, splitWords } from '../engine/fold.js';
import { searchRequest } from '../engine/phrases.js';
import { rank } from '../engine/ranking.js';
import { matchControls, requestedLink } from '../engine/selection.js';

test('every language belongs to one pinned pack and only three are built in', () => {
  const codes = Object.values(speechPacks).flatMap(pack => Object.keys(pack.languages));
  assert.equal(new Set(codes).size, codes.length);
  assert.deepEqual(Object.keys(speechLanguages), codes);
  assert.deepEqual(codes.filter(isBundled), ['en', 'ru', 'uk']);
  for (const pack of Object.values(speechPacks)) {
    assert.match(pack.digest, /^[0-9a-f]{64}$/);
    assert.match(pack.url, /^https:\/\/huggingface\.co\/TelegramMessenger\/TinyASR\/resolve\/[0-9a-f]{40}\/models\//);
  }
  assert.equal(packFor('it'), packFor('es'));
  assert.equal(packFor('constructor'), undefined);
});

test('Auto-detect keeps to built-in languages', () => {
  assert.deepEqual(speechSettings({ language: 'tr' }), { language: 'tr', autoDetect: false });
  assert.deepEqual(speechSettings({ language: 'tr', autoDetect: true }), { language: 'en', autoDetect: true });
  assert.deepEqual(speechSettings({ language: 'uk', autoDetect: true }), { language: 'uk', autoDetect: true });
});

test('words keep vowel signs and split scripts without spaces', () => {
  assert.deepEqual(splitWords('हिन्दी समाचार'), ['हिन्दी', 'समाचार']);
  assert.deepEqual(splitWords('电动汽车 新闻').join(''), '电动汽车新闻');
  assert.ok(splitWords('ข่าวรถยนต์ไฟฟ้า').length > 1);
  assert.equal(foldLabel('IŞIK'), foldLabel('ışık'));
  assert.equal(foldLabel('İletişim'), 'iletişim');
});

// language, control label, request for it, headline, request for its topic
const examples = [
  ['es', 'Configuración', 'Abre la configuración.', 'Los coches eléctricos llegan a la ciudad', '¿Busca el artículo sobre coches eléctricos?'],
  ['pt', 'Mensagens', 'Onde estão as mensagens?', 'Carros elétricos chegam à cidade', 'Encontre o artigo sobre carros elétricos.'],
  ['it', 'Impostazioni', 'Dove sono le impostazioni?', 'Le auto elettriche arrivano in città', "Trova l'articolo sulle auto elettriche."],
  ['fr', 'Paramètres', 'Où sont les paramètres ?', 'Les voitures électriques arrivent en ville', "Trouve l'article sur les voitures électriques."],
  ['de', 'Einstellungen', 'Wo finde ich die Einstellungen?', 'Elektroautos erobern die Stadt', 'Finde den Artikel über Elektroautos.'],
  ['nl', 'Instellingen', 'Laat de instellingen zien.', 'Elektrische auto’s veroveren de stad', 'Zoek het artikel over elektrische auto’s.'],
  ['pl', 'Ustawienia', 'Gdzie są ustawienia?', 'Samochody elektryczne w mieście', 'Znajdź artykuł o samochody elektryczne.'],
  ['tr', 'Ayarlar', "Ayarlar'ı aç.", 'Elektrikli arabalar şehre geliyor', 'Elektrikli arabalar hakkındaki haberi bul.'],
  ['tr', 'Mesajlar', 'Mesajları göster.', 'Uzay yürüyüşü ertelendi', 'Uzay yürüyüşü ile ilgili haberi göster.'],
  ['ar', 'الإعدادات', 'أين الإعدادات؟', 'السيارات الكهربائية تصل إلى المدينة', 'ابحث عن مقال عن السيارات الكهربائية'],
  ['hi', 'सेटिंग्स', 'सेटिंग्स कहाँ हैं?', 'शहर में आई इलेक्ट्रिक कार', 'इलेक्ट्रिक कार के बारे में लेख खोजो।'],
  ['zh-Hans', '设置', '打开设置。', '电动汽车进入城市', '找一下关于电动汽车的文章。'],
  ['ja', '設定', '設定を開いて。', '電気自動車が街にやってくる', '電気自動車についての記事を探して。'],
  ['ko', '설정', '설정을 열어 줘.', '전기차 도시에 오다', '전기차에 대한 기사를 찾아줘.'],
  ['th', 'การตั้งค่า', 'เปิดการตั้งค่า', 'รถยนต์ไฟฟ้ามาถึงเมือง', 'หาบทความเกี่ยวกับรถยนต์ไฟฟ้า'],
  ['sv', 'Inställningar', 'Var finns inställningar?', 'Elbilar intar staden', 'Hitta artikeln om elbilar.'],
];
for (const [language, label, request, headline, topic] of examples) {
  test(language + ' requests find “' + label + '” and a headline without opening either', () => {
    const control = { kind: 'nav', name: label, canOpen: true };
    const story = { kind: 'article', name: headline };
    const other = { kind: 'button', name: 'OK' }, filler = { kind: 'article', name: 'Lorem ipsum' };
    const entries = [other, filler, control, story];
    for (const text of [label, request]) {
      const query = searchRequest(text, language);
      assert.equal(matchControls(query, entries).matches[0] || rank(query, entries, language).local, control, query);
      assert.equal(requestedLink(text, entries), null);
    }
    const query = searchRequest(topic, language);
    assert.deepEqual(rank(query, entries, language).matches, [story], query);
  });
}

test('a request word can itself be a label, and other languages pass through', () => {
  assert.equal(matchControls(searchRequest('Buscar.', 'es'), [{ kind: 'button', name: 'Buscar' }]).matches.length, 1);
  assert.equal(searchRequest('Haz clic en el botón Enviar', 'es'), 'haz clic en el botón enviar');
  assert.equal(searchRequest('Busca el botón Enviar', 'es'), 'highlight enviar button');
  assert.equal(searchRequest('Open Settings.', 'en'), 'Open Settings.');
  assert.equal(searchRequest('Fungua Mipangilio', 'mn'), 'Fungua Mipangilio');
});
