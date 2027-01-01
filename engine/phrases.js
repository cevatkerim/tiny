import { foldLabel, withoutAccents } from './fold.js';

// Common ways to ask for something in other languages. They only turn a
// request into the equivalent English search ("find …"), so a phrase here can
// highlight a result but can never open, click or submit anything. Without an
// entry, a visitor can still say the label or topic by itself.
//   ask: request words before the subject    asked: request words after it
//   about: “the article about” before        on: “… about article” after
//   button, link, field: control nouns       the: words to drop before a name
//   skip: words too common to count as a topic
const phrases = {
  es: { ask: 'busca|buscar|búscame|encuentra|encontrar|muestra|muéstrame|enséñame|abre|abrir|ve a|ir a|llévame a|resalta|dónde está|dónde están|dónde puedo encontrar|dónde encuentro|quiero ver',
    about: 'artículo sobre|artículos sobre|noticia sobre|noticias sobre|historia sobre|artículo de|noticias de', button: 'botón|botón de', link: 'enlace|enlace de|enlace a', field: 'campo|campo de',
    the: 'el|la|los|las|un|una|mi|mis', skip: 'de|del|y|o|en|con|por|para|que|se|su|al|sobre' },
  pt: { ask: 'procura|procure|procurar|encontra|encontre|encontrar|busca|busque|buscar|mostra|mostre|mostrar|mostra-me|mostre-me|abre|abra|abrir|vai para|vá para|ir para|destaca|destaque|onde está|onde estão|onde fica|onde ficam|onde encontro|onde posso encontrar|quero ver',
    about: 'artigo sobre|artigos sobre|notícia sobre|notícias sobre|história sobre|matéria sobre', button: 'botão|botão de', link: 'link|link de|ligação', field: 'campo|campo de',
    the: 'o|a|os|as|um|uma|meu|minha|meus|minhas', skip: 'de|do|da|dos|das|e|ou|em|no|na|com|por|para|que|se|sobre' },
  it: { ask: 'cerca|cercare|trova|trovami|trovare|mostra|mostrami|fammi vedere|apri|aprire|vai a|vai alle|vai al|vai alla|evidenzia|dove|dov\'è|dove si trova|dove sono|dove trovo|dove posso trovare|voglio vedere',
    about: 'articolo su|articolo sul|articolo sulla|articolo sulle|articolo sugli|articoli su|notizia su|notizie su|notizie sul|notizie sulla|notizie sulle|notizie sugli|storia su', button: 'pulsante|pulsante di|bottone', link: 'link|collegamento', field: 'campo|campo di',
    the: 'il|lo|la|i|gli|le|un|uno|una|mio|mia|miei|mie', skip: 'di|del|della|dei|delle|e|o|in|con|per|che|si|su|sul|sulla|sulle|sugli|da|al|alla' },
  fr: { ask: 'cherche|chercher|recherche|trouve|trouve-moi|trouver|montre|montre-moi|affiche|ouvre|ouvrir|va à|va sur|aller à|surligne|où est|où sont|où se trouve|où se trouvent|où puis-je trouver|je veux voir',
    about: 'article sur|articles sur|actualité sur|actualités sur|histoire sur|article à propos de', button: 'bouton|bouton de', link: 'lien|lien vers', field: 'champ|champ de',
    the: 'le|la|les|un|une|l\'|mon|ma|mes', skip: 'de|du|des|d|l|et|ou|en|dans|avec|par|pour|que|qui|se|sur|au|aux|à' },
  de: { ask: 'suche|such|suche nach|finde|find|zeige|zeig|zeige mir|zeig mir|öffne|gehe zu|geh zu|markiere|wo ist|wo sind|wo finde ich|wo kann ich|ich möchte|ich suche', asked: 'finden|suchen|öffnen|anzeigen|sehen',
    about: 'artikel über|beitrag über|bericht über|nachricht über|nachrichten über|geschichte über|artikel zu|artikel zum', button: 'schaltfläche|button|knopf', link: 'link|link zu', field: 'feld|eingabefeld',
    the: 'der|die|das|den|dem|ein|eine|einen|mein|meine|meinen', skip: 'und|oder|in|im|mit|von|vom|für|auf|zu|zum|zur|des|über|an|am|aus|bei' },
  nl: { ask: 'zoek|zoek naar|vind|toon|laat zien|laat|open|ga naar|markeer|waar is|waar zijn|waar vind ik|waar kan ik|ik zoek|ik wil', asked: 'zien|vinden|zoeken|openen',
    about: 'artikel over|artikelen over|bericht over|nieuws over|verhaal over', button: 'knop', link: 'link|link naar', field: 'veld',
    the: 'de|het|een|mijn|me', skip: 'van|en|of|in|met|voor|op|aan|te|uit|bij|over' },
  sv: { ask: 'sök|sök efter|hitta|visa|visa mig|öppna|gå till|markera|var är|var finns|var hittar jag|jag vill se', about: 'artikel om|artikeln om|artiklar om|nyheter om|nyheten om',
    button: 'knapp|knappen', link: 'länk|länken', field: 'fält|fältet', the: 'en|ett|den|det|de|min|mitt|mina', skip: 'och|eller|i|på|med|för|av|till|om|som' },
  da: { ask: 'søg|søg efter|find|vis|vis mig|åbn|gå til|marker|hvor er|hvor finder jeg|jeg vil se', about: 'artikel om|artiklen om|artikler om|nyheder om|nyheden om',
    button: 'knap|knappen', link: 'link|linket', field: 'felt|feltet', the: 'en|et|den|det|de|min|mit|mine', skip: 'og|eller|i|på|med|for|af|til|om|som' },
  no: { ask: 'søk|søk etter|finn|vis|vis meg|åpne|gå til|marker|hvor er|hvor finner jeg|kvar er|jeg vil se|eg vil sjå', about: 'artikkel om|artikkelen om|artikler om|nyheter om|nyheten om',
    button: 'knapp|knappen', link: 'lenke|lenken|lenka', field: 'felt|feltet', the: 'en|et|ei|den|det|de|min|mitt|mine', skip: 'og|eller|i|på|med|for|av|til|om|som' },
  pl: { ask: 'znajdź|szukaj|wyszukaj|poszukaj|pokaż|pokaż mi|otwórz|przejdź do|idź do|zaznacz|podświetl|gdzie jest|gdzie są|gdzie znajdę|chcę zobaczyć',
    about: 'artykuł o|artykuły o|wiadomości o|wiadomość o|historię o|artykuł na temat', button: 'przycisk', link: 'link|link do|odnośnik', field: 'pole', the: 'mój|moja|moje', skip: 'i|lub|w|we|z|ze|na|do|o|od|dla|po|się' },
  cs: { ask: 'najdi|najít|hledej|vyhledej|ukaž|ukaž mi|zobraz|otevři|přejdi na|jdi na|zvýrazni|kde je|kde jsou|kde najdu|chci vidět', about: 'článek o|články o|zprávy o|zprávu o',
    button: 'tlačítko', link: 'odkaz|odkaz na', field: 'pole', the: 'můj|moje|moji', skip: 'a|i|nebo|v|ve|s|se|z|ze|na|do|o|od|pro|po|k' },
  sk: { ask: 'nájdi|nájsť|hľadaj|vyhľadaj|ukáž|ukáž mi|zobraz|otvor|prejdi na|choď na|zvýrazni|kde je|kde sú|kde nájdem|chcem vidieť', about: 'článok o|články o|správy o|správu o',
    button: 'tlačidlo', link: 'odkaz|odkaz na', field: 'pole', the: 'môj|moja|moje', skip: 'a|i|alebo|v|vo|s|so|z|zo|na|do|o|od|pre|po|k' },
  ro: { ask: 'caută|găsește|găsește-mi|arată|arată-mi|deschide|mergi la|du-te la|evidențiază|unde este|unde e|unde sunt|unde găsesc|vreau să văd', about: 'articolul despre|articol despre|articole despre|știri despre|știrea despre',
    button: 'butonul|buton|butonul de', link: 'linkul|link|legătura', field: 'câmpul|câmp', the: 'un|o', skip: 'și|sau|în|cu|de|la|pe|din|pentru|a|al|ale|despre' },
  hu: { ask: 'keresd meg|keresd|keress|mutasd|mutasd meg|nyisd meg|hol van|hol vannak|hol találom', about: 'cikket erről|cikk erről', button: 'gomb|gombot', link: 'link|linket', field: 'mező|mezőt', the: 'a|az|egy', skip: 'és|vagy|a|az|egy' },
  fi: { ask: 'etsi|hae|näytä|avaa|siirry|korosta|missä on|missä ovat|mistä löydän', about: 'artikkeli aiheesta|uutinen aiheesta|uutiset aiheesta|artikkelit aiheesta', button: 'painike|nappi', link: 'linkki', field: 'kenttä', skip: 'ja|tai|on' },
  el: { ask: 'βρες|βρες μου|ψάξε|αναζήτησε|δείξε|δείξε μου|άνοιξε|πήγαινε|πήγαινε στο|πήγαινε στη|πού είναι|πού βρίσκεται', about: 'άρθρο για|άρθρα για|ειδήσεις για|νέα για|άρθρο σχετικά με', button: 'κουμπί', link: 'σύνδεσμο|σύνδεσμος', field: 'πεδίο',
    the: 'ο|η|το|οι|τα|τον|την|τη|τους|τις|ένα|ένας|μια', skip: 'και|ή|με|για|από|σε|στο|στη|στην|στα|του|της|των|το|τα|την|τον|τη|η|ο|οι' },
  bg: { ask: 'намери|намери ми|търси|потърси|покажи|покажи ми|отвори|отиди на|отиди в|къде е|къде са|къде мога да намеря', about: 'статия за|статията за|статии за|новини за|новината за', button: 'бутон|бутона', link: 'връзка|връзката', field: 'поле|полето', skip: 'и|или|в|във|с|със|на|за|от|по|до|се' },
  sr: { ask: 'пронађи|нађи|тражи|потражи|прикажи|покажи|покажи ми|отвори|иди на|где је|где су|pronađi|nađi|traži|potraži|prikaži|pokaži|pokaži mi|otvori|idi na|gde je|gde su', about: 'чланак о|чланке о|вести о|вест о|članak o|članke o|vesti o|vest o',
    button: 'дугме|dugme', link: 'линк|везу|link|vezu', field: 'поље|polje', skip: 'и|или|у|са|на|за|од|по|до|се|о|i|ili|u|sa|na|za|od|po|do|se|o' },
  hr: { ask: 'pronađi|nađi|traži|potraži|prikaži|pokaži|pokaži mi|otvori|idi na|gdje je|gdje su|gdje mogu naći', about: 'članak o|članke o|vijesti o|vijest o', button: 'gumb|dugme', link: 'poveznicu|poveznica|link', field: 'polje', skip: 'i|ili|u|s|sa|na|za|od|po|do|se|o' },
  sl: { ask: 'najdi|poišči|išči|pokaži|pokaži mi|prikaži|odpri|pojdi na|kje je|kje so', about: 'članek o|članke o|novice o|novico o', button: 'gumb', link: 'povezavo|povezava', field: 'polje', skip: 'in|ali|v|s|z|na|za|od|po|do|se|o' },
  mk: { ask: 'најди|најди ми|барај|побарај|покажи|покажи ми|прикажи|отвори|оди на|каде е|каде се', about: 'статија за|статијата за|вести за|веста за', button: 'копче|копчето', link: 'врска|врската|линк', field: 'поле|полето', skip: 'и|или|во|со|на|за|од|по|до|се' },
  be: { ask: 'знайдзі|знайдзіце|шукай|пакажы|пакажы мне|адкрый|перайдзі на|дзе', about: 'артыкул пра|артыкулы пра|навіны пра|навіну пра', button: 'кнопку|кнопка', link: 'спасылку|спасылка', field: 'поле', skip: 'і|ці|у|ў|з|на|да|пра|ад|для|па' },
  tr: { ask: 'bana', asked: 'bul|bulur musun|göster|gösterir misin|aç|açar mısın|ara|nerede|nerde|nerededir|vurgula|nasıl bulurum|görmek istiyorum',
    on: 'hakkında haber|hakkında haberi|hakkındaki haber|hakkındaki haberi|hakkında haberler|hakkındaki haberleri|hakkında yazı|hakkında yazıyı|hakkındaki yazıyı|hakkında makale|hakkında makaleyi|hakkındaki makaleyi|ile ilgili haber|ile ilgili haberi|ile ilgili haberleri|ile ilgili yazıyı|ile ilgili makaleyi|haberi|haberini|haberlerini|makalesini|yazısını',
    button: 'düğmesi|düğmesini|butonu|butonunu|tuşunu', link: 'bağlantısı|bağlantısını|linki|linkini', field: 'alanı|alanını|kutusunu', suffix: true, skip: 've|veya|ile|için|bir|bu|da|de|mi' },
  az: { ask: 'mənə', asked: 'tap|göstər|aç|axtar|haradadır|hardadır|vurğula', on: 'haqqında məqalə|haqqında məqaləni|haqqında xəbər|haqqında xəbəri|haqqında xəbərləri', button: 'düyməsi|düyməsini', link: 'keçidi|keçidini|linkini', field: 'sahəsi|sahəsini', suffix: true, skip: 'və|və ya|ilə|üçün|bir|bu|da|də' },
  id: { ask: 'cari|carikan|temukan|tampilkan|tunjukkan|buka|pergi ke|sorot|di mana|dimana|saya ingin melihat', about: 'artikel tentang|berita tentang|cerita tentang|artikel mengenai|berita mengenai', button: 'tombol', link: 'tautan|link', field: 'kolom|bidang', skip: 'dan|atau|di|ke|dari|yang|untuk|dengan|ini|itu' },
  ms: { ask: 'cari|carikan|tunjukkan|paparkan|buka|pergi ke|serlahkan|di mana|dimana|saya mahu lihat', about: 'artikel tentang|berita tentang|cerita tentang|artikel mengenai|berita mengenai', button: 'butang', link: 'pautan', field: 'medan|ruangan', skip: 'dan|atau|di|ke|dari|yang|untuk|dengan|ini|itu' },
  vi: { ask: 'tìm|tìm kiếm|tìm cho tôi|hiển thị|cho tôi xem|cho xem|mở|đi đến|đi tới|đánh dấu', asked: 'ở đâu|nằm ở đâu', about: 'bài viết về|bài báo về|tin tức về|tin về|bài về', button: 'nút', link: 'liên kết|đường dẫn', field: 'ô|trường', skip: 'và|hoặc|của|cho|với|các|những|một|là|ở|trong' },
  ar: { ask: 'ابحث عن|ابحث|اعثر على|جد|أظهر|اعرض|أرني|ارني|افتح|اذهب إلى|انتقل إلى|أين|اين|أين أجد|وين|فين', about: 'مقال عن|مقالا عن|مقالة عن|المقال عن|مقالات عن|خبر عن|خبرا عن|أخبار عن|الأخبار عن|قصة عن', button: 'زر', link: 'رابط', field: 'حقل|خانة', skip: 'و|أو|في|من|على|إلى|عن|مع|هذا|هذه|هو|هي' },
  fa: { ask: 'پیدا کن|نشان بده|نشانم بده|باز کن|برو به|جستجو کن|کجاست', asked: 'را پیدا کن|رو پیدا کن|پیدا کن|را نشان بده|رو نشون بده|نشان بده|را باز کن|رو باز کن|باز کن|را جستجو کن|جستجو کن|کجاست|کجا است', about: 'مقاله درباره|مقاله‌ای درباره|مقاله ای درباره|مقاله‌ای در مورد|خبر درباره|خبری درباره|اخبار درباره|مقاله در مورد|اخبار', button: 'دکمه', link: 'لینک|پیوند', field: 'فیلد|کادر', skip: 'و|یا|در|از|به|با|را|که|این|آن|برای' },
  he: { ask: 'חפש|חפשי|מצא|מצאי|תמצא|תמצאי|תמצא לי|הראה|הראה לי|תראה לי|פתח|תפתח|תפתחי|לך אל|עבור אל|איפה|היכן|איפה נמצא', about: 'כתבה על|כתבות על|מאמר על|מאמרים על|חדשות על|ידיעה על', button: 'כפתור|לחצן', link: 'קישור', field: 'שדה', skip: 'של|או|עם|על|את|זה|זו|הוא|היא|אל' },
  hi: { ask: 'मुझे|कृपया', asked: 'को खोजो|को ढूंढो|को ढूँढो|को दिखाओ|को खोलो|खोजो|खोजें|खोजिए|ढूंढो|ढूँढो|ढूंढें|ढूँढें|ढूंढिए|दिखाओ|दिखाएं|दिखाएँ|दिखाइए|खोलो|खोलें|खोलिए|कहां है|कहाँ है|कहां हैं|कहाँ हैं', on: 'के बारे में लेख|के बारे में खबर|के बारे में ख़बर|के बारे में समाचार|के बारे में आर्टिकल|पर लेख|की खबर|की ख़बर',
    button: 'बटन', link: 'लिंक', field: 'फ़ील्ड|फील्ड', skip: 'का|की|के|को|में|से|पर|और|या|है|हैं|एक|यह|वह|ने|लिए' },
  ur: { ask: 'مجھے|براہ کرم', asked: 'کو تلاش کرو|تلاش کرو|تلاش کریں|ڈھونڈو|ڈھونڈیں|دکھاؤ|دکھائیں|کھولو|کھولیں|کہاں ہے|کہاں ہیں', on: 'کے بارے میں مضمون|کے بارے میں خبر|کے بارے میں خبریں', button: 'بٹن', link: 'لنک', field: 'فیلڈ', skip: 'کا|کی|کے|کو|میں|سے|پر|اور|یا|ہے|ہیں|ایک|یہ|وہ|نے' },
  bn: { ask: 'আমাকে', asked: 'খুঁজে দাও|খুঁজে বের করো|খুঁজুন|খোঁজো|খোঁজ|দেখাও|দেখান|খোলো|খুলুন|কোথায়|কোথায় আছে', on: 'সম্পর্কে নিবন্ধ|সম্পর্কে খবর|নিয়ে খবর|নিয়ে নিবন্ধ', button: 'বোতাম|বাটন', link: 'লিংক|লিঙ্ক', field: 'ঘর|ফিল্ড', skip: 'ও|এবং|বা|এর|এই|একটি|থেকে|জন্য' },
  zh: { ask: '请|帮我|找一下|找到|查找|搜索|寻找|找|显示|打开|给我看|前往|哪里有|哪里是|請|幫我|尋找|搜尋|顯示|打開|開啟|給我看|哪裡有', asked: '在哪里|在哪儿|在哪裡|在哪|怎么找|怎麼找', about: '关于|有关|關於|有關', on: '的文章|的新闻|的新聞|的报道|的報導|的消息',
    button: '按钮|按鈕', link: '链接|連結|鏈接', field: '输入框|輸入框|欄位|字段', skip: '的|了|和|与|與|在|是|一|个|個|篇|有|这|這|那', joined: true },
  yue: { ask: '唔該|幫我|搵一下|搵吓|搵下|搵|顯示|打開|開|畀我睇|俾我睇|去', asked: '喺邊度|喺邊|在哪裡', about: '關於|有關', on: '嘅文章|嘅新聞|的文章|的新聞|嘅報導', button: '按鈕|掣', link: '連結', field: '輸入框|欄位', skip: '嘅|咗|同|喺|係|一|個|篇|的|和|在|是|有', joined: true },
  ja: { asked: 'を探してください|を探して|を見つけて|を検索して|を検索|を見せて|を表示して|を表示|を開いてください|を開いて|を開く|はどこですか|はどこにありますか|はどこ|どこ|を教えて|を強調して', on: 'についての記事|に関する記事|についてのニュース|に関するニュース|の記事|のニュース',
    button: 'ボタン', link: 'リンク', field: '欄|フィールド|入力欄', skip: 'の|を|は|が|に|へ|と|で|も|や|から|まで|する|した|です|ます|こと', joined: true },
  ko: { ask: '제발', asked: '찾아줘|찾아 줘|찾아주세요|찾아 주세요|찾아|찾기|보여줘|보여 줘|보여주세요|보여 주세요|열어줘|열어 줘|열어주세요|열어 주세요|검색해줘|검색해 줘|검색|어디 있어|어디 있어요|어디에 있어|어디에 있어요|어디야|어디예요|어디', on: '에 대한 기사|에 관한 기사|에 대한 뉴스|에 관한 뉴스|관련 기사|관련 뉴스|기사|뉴스',
    button: '버튼', link: '링크', field: '필드|입력란', particles: '을|를|은|는|이|가', skip: '그|이|저|및|또는', joined: true },
  th: { ask: 'ช่วย|ค้นหา|หา|แสดง|เปิด|ไปที่|ขอดู', asked: 'อยู่ที่ไหน|อยู่ไหน|ให้หน่อย|หน่อย|ที่ไหน', about: 'บทความเกี่ยวกับ|ข่าวเกี่ยวกับ|เรื่องเกี่ยวกับ', button: 'ปุ่ม', link: 'ลิงก์', field: 'ช่อง', skip: 'ที่|และ|หรือ|ของ|ใน|การ|เป็น|มี|ได้|จะ|ให้|กับ', joined: true },
};
phrases.bs = phrases.hr;

const punctuation = /[\s.!?…,،؟؛。！？、।۔።]+$/u;
const list = value => value ? value.split('|').map(foldLabel).sort((a, b) => b.length - a.length) : [];
const compiled = new Map();
function profile(language) {
  const base = String(language || '').split(/[-_]/)[0].toLowerCase();
  if (!compiled.has(base)) {
    const source = Object.hasOwn(phrases, base) ? phrases[base] : null;
    compiled.set(base, source && {
      ...Object.fromEntries(['ask', 'asked', 'about', 'on', 'button', 'link', 'field', 'the', 'particles'].map(key => [key, list(source[key])])),
      skip: new Set(list(source.skip)), joined: !!source.joined, suffix: !!source.suffix,
    });
  }
  return compiled.get(base);
}

const none = new Set();
export const skipWords = language => profile(language)?.skip || none;
export const hasPhrases = language => !!profile(language);

// Always leave a subject. A page can have a button called just “Buscar”.
// “goster” typed without Turkish letters still means “göster”.
function before(text, options, joined) {
  const plain = withoutAccents(text);
  const found = options.find(p => plain.startsWith(withoutAccents(p)) && text.length > p.length && (joined || p.endsWith("'") || text[p.length] === ' '));
  return found === undefined ? null : text.slice(found.length).trim() || null;
}
function after(text, options, joined) {
  const plain = withoutAccents(text);
  const found = options.find(p => plain.endsWith(withoutAccents(p)) && text.length > p.length && (joined || text.at(-p.length - 1) === ' '));
  return found === undefined ? null : text.slice(0, -found.length).trim() || null;
}

// Rewrite a request in the spoken language as the English search Tiny already
// understands. Keep the subject in the original language: Tiny never translates.
export function searchRequest(text, language) {
  const p = profile(language);
  if (!p) return text;
  let subject = foldLabel(text).trim().replace(punctuation, '').replace(/^[¿¡\s]+/, '').replace(/\s+/g, ' ');
  const plain = subject;
  let asked = false, kind;
  for (let i = 0; i < 3; i++) {
    const next = before(subject, p.ask, p.joined) ?? after(subject, p.asked, p.joined);
    if (next === null) break;
    subject = next.replace(punctuation, '');
    asked = true;
  }
  const article = () => before(subject, p.the, false) ?? subject;
  if (asked && p.particles.length) subject = after(subject, p.particles, true) ?? subject;
  if (asked) subject = article();
  const topic = before(subject, p.about, p.joined) ?? after(subject, p.on, p.joined);
  if (topic !== null) {
    subject = topic;
    // “关于电动车的文章” marks the topic on both sides.
    subject = after(subject, p.on, p.joined) ?? subject;
    return 'find an article about ' + article();
  }
  for (const name of ['button', 'link', 'field']) {
    const label = before(subject, p[name], p.joined) ?? after(subject, p[name], p.joined);
    if (label !== null) { subject = label; kind = name; break; }
  }
  if (!asked && !kind) return plain || text;
  // Turkish and Azerbaijani separate case endings from a name: “Ayarlar'ı aç”.
  if (p.suffix) subject = subject.replace(/'\p{L}{1,4}$/u, '');
  return kind ? 'highlight ' + subject + ' ' + kind : 'find ' + subject;
}

// “Where is …” and “show …” ask for something on the page. They never fill it.
const asking = { ru: 'где|найди|найти|покажи|открой|что такое|что|кто|как|когда|почему', uk: 'де|знайди|знайти|покажи|відкрий|що таке|що|хто|як|коли|чому' };
// Polite or shared words in `ask` that a form command can also start with.
const shared = new Set('bana|mənə|मुझे|कृपया|مجھے|براہ کرم|আমাকে|请|請|帮我|幫我|唔該|幫我|去|제발|ช่วย|ไปที่|đi đến|đi tới|ve a|ir a|vai para|vá para|ir para|vai a|vai al|vai alla|vai alle|va à|va sur|aller à|gehe zu|geh zu|ga naar|gå til|gå till|przejdź do|idź do|přejdi na|jdi na|prejdi na|choď na|mergi la|du-te la|siirry|πήγαινε|πήγαινε στο|πήγαινε στη|отиди на|отиди в|иди на|idi na|pojdi na|оди на|перайдзі на|pergi ke|اذهب إلى|انتقل إلى|برو به|לך אל|עבור אל|ich möchte|ik wil'.split('|').map(foldLabel));
const finders = new Map();
export function asksToFind(text, language) {
  const base = String(language || '').split(/[-_]/)[0].toLowerCase(), p = profile(language);
  if (!finders.has(base)) finders.set(base, (asking[base] ? list(asking[base]) : p?.ask || []).filter(w => !shared.has(w)));
  const plain = foldLabel(text).trim().replace(punctuation, '').replace(/^[¿¡\s]+/, '');
  return before(plain, finders.get(base), p?.joined) !== null ||
    after(plain, [...p?.asked || [], ...p?.on || []], p?.joined) !== null;
}
