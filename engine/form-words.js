// Words for filling in forms in other languages. English has its own parser in
// form-fill.js. These words only recognize what the visitor asks for. Values
// always come from their original words, and labels from the page.
//   so: polite openers        fill: “let’s fill in the form”    not: refusals
//   field text date drop box radio: kinds of fields     next prev this last nth
//   focus: move to a field    go: the same, only together with a kind of field
//   put pick tick untick wipe: verbs, at either end of a sentence    say: dictate
//   is: words between a label and its value    in: words before a label
//   end: words that close a sentence after the value    and, my: joining words
//   called am born live work: “my name is …”, “I’m …”, “I was born on …”
//   after: the same, where those words follow the value     years: “years old”
//   names: field labels, in the order of `topics`     days: yesterday to tomorrow
//   bare: a label and a value need no verb between them
//   possessive: labels that already say “my”
//   endings: how many letters a case ending can add     joined: no spaces
//   glued, prefixes: “and” and prepositions written onto the next word
// An asterisk allows a few more letters, a slash separates forms of one entry.
import west from './form-words-west.js';
import east from './form-words-east.js';
import asia from './form-words-asia.js';

// The English label families that `names` adds to, in order.
export const topics = ['first name', 'last name', 'full name', 'email', 'phone number', 'date of birth', 'zip code', 'city', 'state',
  'address', 'country', 'company', 'job title', 'website', 'gender', 'message', 'username', 'password', 'age'];

const join = (a, b, mark) => a && b ? a + mark + b : a || b;
const rows = (a, b, mark, inner) => a.split(mark).map((x, i) => join(x, b.split(mark)[i], inner)).join(mark);
function extend(base, more) {
  const result = { ...base };
  for (const [key, value] of Object.entries(more)) {
    result[key] = typeof value !== 'string' || !base[key] ? value
      : key === 'names' ? rows(base[key], value, ';', '|')
        : ['digits', 'days', 'nth'].includes(key) ? rows(base[key], value, '|', '/') : join(base[key], value, '|');
  }
  return result;
}

const ms = extend(west.id, { so: 'sila|boleh awak|jom', fill: '(?:mari |jom )?(?:kita )?(?:isi|mengisi|lengkapkan) borang(?: ini)?',
  field: 'medan|ruangan|petak', text: 'medan teks|ruangan teks', date: 'medan tarikh|ruangan tarikh|pemilih tarikh|tarikh',
  drop: 'menu lungsur|senarai lungsur|senarai juntai bawah|senarai', box: 'kotak semak|petak semak', radio: 'butang pilihan',
  next: 'seterusnya', focus: 'tumpu pada|tumpukan pada|fokus kepada', put: 'taip|tetapkan|tukar', tick: 'tandakan', untick: 'nyahtanda|buang tanda',
  wipe: 'padam|padamkan', say: 'imlak|rencana|rencanakan', is: 'sepatutnya|mesti', am: 'saya ialah', born: 'saya dilahirkan pada',
  names: 'nama pertama;nama akhir|nama bapa;nama penuh;e-mel|emel|alamat e-mel|alamat emel;nombor telefon|telefon|nombor;tarikh lahir|hari jadi;poskod;bandar|bandaraya;negeri|wilayah;;;syarikat;jawatan;laman web;jantina;mesej|nota;;kata laluan;',
  other: 'lain-lain', digits: 'sifar/kosong||||||||lapan||', days: 'semalam||esok' });

const yue = extend(asia.zh, { so: '唔該你|唔該|同我|跟住', not: '唔好|唔使', fill: '(?:我哋|一齊|開始)?(?:填寫|填好|填)(?:呢份|呢張|份|張)?(?:表格|表)',
  field: '個格|格', this: '呢個|依個', focus: '集中喺|去到', go: '跳去', put: '打|入|改做|設定做', pick: '揀選|揀', tick: '剔選|剔',
  untick: '取消剔選', wipe: '清走|刪走', say: '默書|記低', is: '應該係|要係|係|做|入面|嗰度|度', in: '喺|由', and: '同埋|跟住', my: '我嘅',
  called: '我個名係|我嘅名係', am: '我係', born: '我出世喺|我嘅生日係', live: '我住喺', work: '我喺', after: { work: '返工|做嘢|工作', born: '出世' },
  names: '個名;;;電郵|電郵地址;;;;;;;;;;;;;;;', male: '男仔', female: '女仔', yes: '係', no: '唔係', days: '尋日|今日|聽日' });

// Serbian is written in both scripts, and each Latin word has one Cyrillic form.
const cyrillic = Object.fromEntries('aаbбcцčчćћdдđђeеfфgгhхiиjјkкlлmмnнoоpпrрsсšшtтuуvвzзžж'.match(/../gu).map(pair => [...pair]));
const transliterate = text => text.replace(/\\p\{L\}|lj|nj|dž|\p{L}/gu, c => ({ lj: 'љ', nj: 'њ', dž: 'џ' })[c] || cyrillic[c] || c);
const sr = extend(east.hr, Object.fromEntries(Object.entries(east.hr).filter(([, value]) => typeof value === 'string')
  .map(([key, value]) => [key, transliterate(value)])));

export const formWords = { ...west, ...east, ...asia, ms, yue, sr, bs: east.hr };
