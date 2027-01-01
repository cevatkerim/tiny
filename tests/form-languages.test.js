import test from 'node:test';
import assert from 'node:assert/strict';
import { coerceSpoken, continuesSpeaking, mayBeForm, parseForm, resolveSteps } from '../engine/form-fill.js';
import { localValue } from '../engine/form-languages.js';
import { formWords } from '../engine/form-words.js';
import { hasPhrases } from '../engine/phrases.js';
import { sentences } from './form-sentences.js';

const options = (...labels) => labels.map(label => ({ label }));
let id = 0;
const field = (kind, label, more = {}) => ({ id: 'l' + ++id, kind, label, ...more });
// English labels, as on https://www.selenium.dev/selenium/web/web-form.html.
const selenium = [field('text', 'Text input'), field('password', 'Password', { locked: 'password' }), field('text', 'Textarea', { multiline: true }),
  field('select', 'Dropdown (select)', { options: [{ label: 'Open this select menu', blank: true }, ...options('One', 'Two', 'Three')] }),
  field('list', 'Dropdown (datalist)', { options: options('San Francisco', 'New York', 'Seattle') }), field('file', 'File input', { locked: 'file' }),
  field('checkbox', 'Default checkbox'), field('color', 'Color picker'), field('datedText', 'Date picker'), field('range', 'Example range', { min: 0, max: 10 })];

// A profile form, labelled in English or in the visitor's language.
function profile(language) {
  const names = language && formWords[language].names.split(';').map(row => row.split('|')[0]);
  const label = (index, english) => names ? names[index] : english;
  const first = key => formWords[language][key].split('|')[0];
  return [field('text', label(0, 'First name')), field('text', label(1, 'Last name')), field('email', label(3, 'Email address')),
    field('password', label(17, 'Password'), { locked: 'password' }), field('tel', label(4, 'Phone number')), field('date', label(5, 'Date of birth')),
    field('radio', label(14, 'Gender'), { options: language ? options(first('female'), first('male')) : options('Female', 'Male') }),
    field('text', label(7, 'City')), field('select', label(10, 'Country'), { options: options('Germany', 'Turkey', 'Spain') }),
    field('number', label(18, 'Age')), field('text', label(15, 'Message'), { multiline: true })];
}

// null means “not a form command”, so the page search handles it.
async function fill(text, fields, language, at) {
  if (!mayBeForm(text, language)) return null;
  const current = fields[at]?.id;
  const plan = parseForm(text, fields, true, language, !!current);
  if (!plan) return null;
  const steps = await resolveSteps(plan.steps, fields, current, undefined, language);
  if (!plan.sure && steps.some(step => !step.field)) return null;
  return steps.map(({ op, field, raw }) => {
    const index = fields.indexOf(field);
    if (op !== 'set') return [index, op === 'append' ? raw : op];
    const value = coerceSpoken(field, raw, { voice: true, language });
    return [index, value.value ?? value.options?.map(i => field.options[i].label).join('+') ?? value.checked ?? value.error];
  });
}

test('every language with request phrases can also fill in forms', () => {
  for (const language of Object.keys(formWords)) assert.ok(sentences[language], language);
  for (const language of ['ru', 'uk', 'tr', 'de', 'ja', 'sr-Latn', 'no-Nynorsk', 'zh-Hant', 'hi-Deva', 'ar-EG']) {
    assert.ok(formWords[language.split('-')[0]], language);
    assert.ok(hasPhrases(language) || /^(?:ru|uk)$/.test(language), language);
  }
});

for (const [language, said] of Object.entries(sentences)) {
  test('the requested sentences work in ' + language, async () => {
    const expect = async (text, fields, at, result) => assert.deepEqual(await fill(text, fields, language, at), result, text);
    await expect(said[0], selenium, undefined, [[0, 'Jack']]);
    await expect(said[1], selenium, 0, [[1, 'Ryan123']]);
    await expect(said[2], selenium, 1, [[3, 'Two']]);
    await expect(said[3], selenium, 3, [[4, 'New York']]);
    await expect(said[4], selenium, 4, [[8, '01/31/2027']]);
    for (const fields of [profile(), profile(language)]) {
      await expect(said[5], fields, undefined, [[0, 'Kerim'], [1, 'Ryan'], [4, '456 55 00'], [6, fields[6].options[1].label]]);
      await expect(said[6], fields, undefined, [[10, 'focus'], [10, said[7]]]);
      for (const at of [undefined, 4]) await expect(said[8], fields, at, null);
    }
  });
}

test('other ways to name a field, a value or oneself', async () => {
  const fields = profile();
  for (const [language, text, result, at] of [
    ['de', 'Schreibe Hallo Welt in das Nachrichtenfeld', [[10, 'Hallo Welt']]],
    ['de', 'Nachricht ist Ich komme morgen an. Bis dann!', [[10, 'Ich komme morgen an. Bis dann']]],
    ['de', 'Ich bin am 3. Mai 1990 geboren', [[5, '1990-05-03']]],
    ['de', 'E-Mail ist kerim at example punkt com', [[2, 'kerim@example.com']]],
    ['de', 'Telefonnummer ist null eins sieben zwei', [[4, '0172']]],
    ['de', 'Lösche Nachricht', [[10, 'clear']]],
    ['es', 'La ciudad es Madrid y el país es España', [[7, 'Madrid'], [8, 'Spain']]],
    ['es', 'Escribe Kerim en el campo nombre', [[0, 'Kerim']]],
    ['fr', "J'ai 35 ans", [[9, '35']]], ['fr', "Je m'appelle Kerim", [[0, 'Kerim']]],
    ['tr', "Berlin'de yaşıyorum", [[7, 'Berlin']]], ['tr', 'Ülkem Almanya olsun', [[8, 'Germany']]],
    ['tr', 'Mesaj alanına yarın geliyorum yaz', [[10, 'yarın geliyorum']]],
    ['tr', 'Adım Mehmet', [[0, 'Mehmet']]], ['tr', 'E-posta adresim anne@example.com', [[2, 'anne@example.com']]], ['tr', 'Şehrim İstanbul', [[7, 'İstanbul']]],
    ['fr', 'Le chant de texte doit être Anna', [[0, 'Anna']]],
    ['ja', '名前に太郎と入力して', [[0, '太郎']]], ['ja', '東京に住んでいます', [[7, '東京']]],
    ['ko', '이름에 김철수를 입력해 줘', [[0, '김철수']]], ['zh', '把城市改成上海', [[7, '上海']]],
    ['hi', 'शहर में दिल्ली लिखो', [[7, 'दिल्ली']]], ['ar', 'اكتب كريم في حقل الاسم الأول', [[0, 'كريم']]],
    ['ru', 'Моя фамилия Райан', [[1, 'Райан']]], ['ru', 'Город Москва', [[7, 'Москва']], 4],
    ['de', 'First name is Kerim', [[0, 'Kerim']]],
  ]) assert.deepEqual(await fill(text, fields, language, at), result, text);
});

test('navigation and searches stay out of the form', async () => {
  const fields = profile();
  for (const [language, ...texts] of [['de', 'Kontakt', 'Zeige mir die Nachrichten', 'Gehe zu Produkte', 'Geh zu Nachrichten', 'Hallo wie geht es dir'],
    ['es', 'Abre contacto', 'Ve al mensaje', 'Contacto con ventas'], ['tr', 'Haberler', 'Mesajları göster', 'Ürünlere git', 'Şirket haberleri', 'Adım adım rehber', 'Yorum yaz', 'Ülke haberleri'],
    ['ru', 'Открой сообщения', 'Компания', 'Город Москва'], ['ja', 'ニュース', 'メッセージを見せて'], ['ko', '메시지 보여줘'], ['zh', '打开消息', '公司新闻'],
    ['ar', 'افتح الرسائل'], ['hi', 'संदेश दिखाओ']]) {
    for (const text of texts) assert.equal(await fill(text, fields, language), null, text);
  }
  // A label with a value, but no clear command: keep it from a cloud model.
  assert.equal(parseForm('Şifre gizli', fields, true, 'tr').sure, false);
});

test('dates, numbers and times are read in the spoken language', () => {
  for (const [language, kind, text, result] of [['tr', 'date', "31 Ocak'ta", '31 january'], ['ja', 'date', '二〇二七年一月三十一日', '2027-1-31'],
    ['th', 'date', '31 มกราคม 2570', '31 2027 january'], ['hi', 'number', '३५', '35'], ['zh', 'tel', '四五六五五零零', '4565500'],
    ['fr', 'time', '15h30', '15:30'], ['es', 'time', '3:30 de la tarde', '3:30 pm'], ['de', 'number', '1.250,5', '1250.5']]) {
    assert.equal(localValue(text, language, kind), result, text);
  }
});

test('what the recognizer wrote still finds the right field', async () => {
  const fields = selenium;
  for (const [language, text, result, at] of [
    ['hi', 'अगले field में राहुल लिखो', [[1, 'राहुल']], 0], ['ru', 'Следующая, Нью-Йорк', [[4, 'Нью-Йорк']], 3],
  ]) assert.deepEqual(await fill(text, fields, language, at), result, text);
  // Ordinary words that sound like a command are left alone.
  assert.equal(await fill('Gehe zu Produkte', fields, 'de', 4), null);
});

test('a refusal anywhere in the sentence leaves the form alone', async () => {
  const fields = profile();
  for (const [language, text, at] of [['de', 'Bitte Nachricht nicht ändern'], ['de', 'Ändere die Nachricht nicht'], ['de', 'Die Nachricht soll nicht geändert werden'],
    ['de', 'Bitte nicht die Nachricht ändern'], ['es', 'El mensaje no se cambia'], ['tr', 'Mesajı değiştirme', 10], ['hi', 'संदेश हैलो मत लिखो'], ['sv', 'Meddelandet ska inte ändras']]) {
    assert.equal(await fill(text, fields, language, at), null, text);
  }
  for (const [language, text, value] of [['de', 'Nachricht ist Nicht da', 'Nicht da'], ['de', 'Schreibe Ich komme nicht in das Nachrichtenfeld', 'Ich komme nicht'],
    ['it', 'Il messaggio è Non posso venire', 'Non posso venire']]) assert.deepEqual(await fill(text, fields, language), [[10, value]], text);
});

test('afternoon times and accented addresses keep their meaning', () => {
  for (const [language, kind, text, value] of [['es', 'datetime', '31 de enero de 2027 a las 3:30 de la tarde', '2027-01-31T15:30'],
    ['de', 'datetime', 'January 31 2027 at 3:30 pm', '2027-01-31T15:30'], ['ja', 'datetime', '2027年1月31日 午後3:30', '2027-01-31T15:30'],
    ['de', 'email', 'info@müller.de', 'info@müller.de'], ['de', 'url', 'www.müller.de', 'https://www.müller.de']]) {
    assert.equal(coerceSpoken({ kind }, text, { voice: true, language }).value, value, text);
  }
});

test('months work where the browser has no names for them', async () => {
  const original = Intl.DateTimeFormat.supportedLocalesOf;
  Intl.DateTimeFormat.supportedLocalesOf = () => [];
  try {
    const { localValue } = await import('../engine/form-languages.js?without-months');
    assert.equal(localValue('31 јануари 2027', 'mk', 'date'), localValue('31 студзеня 2027', 'be', 'date'));
    assert.match(localValue('31 јануари 2027', 'mk', 'date'), /january/);
  } finally { Intl.DateTimeFormat.supportedLocalesOf = original; }
});

test('an opening or a dictation waits longer in every language', () => {
  for (const [language, said] of Object.entries(sentences)) {
    assert.ok(continuesSpeaking(said[5], language), said[5]);
    assert.ok(continuesSpeaking(said[6], language), said[6]);
    assert.ok(!continuesSpeaking('Notifications', language), language);
  }
});
