// TinyASR transcribes one language at a time, using a pack shared by related
// languages. English, Russian and Ukrainian ship with Tiny. Every other pack
// is downloaded on request from this pinned Hugging Face revision.
const revision = '688bb321efd4609a4ff1378647faba0a6ce4e48e';
export const bundledPack = 'en-ru-uk';
export const speechPacks = {
  'en-ru-uk': { size: 33400935, digest: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53', languages: {
    en: 'English', ru: 'Russian', uk: 'Ukrainian',
  } },
  'en-es-it-pt': { size: 32201841, digest: '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20', languages: {
    es: 'Spanish', it: 'Italian', pt: 'Portuguese',
  } },
  'fr-de': { size: 32274593, digest: 'bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226', languages: {
    fr: 'French', de: 'German',
  } },
  'pl-cs-sk': { size: 31813763, digest: '66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd', languages: {
    pl: 'Polish', cs: 'Czech', sk: 'Slovak',
  } },
  'nl-sv-no-da-is-af': { size: 38278216, digest: 'f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234', languages: {
    nl: 'Dutch', sv: 'Swedish', 'no-Bokmål': 'Norwegian (Bokmål)', 'no-Nynorsk': 'Norwegian (Nynorsk)', da: 'Danish', is: 'Icelandic', af: 'Afrikaans',
  } },
  'ro-sq': { size: 36809390, digest: '3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91', languages: {
    ro: 'Romanian', sq: 'Albanian',
  } },
  'hu-fi-et': { size: 37774766, digest: '1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353', languages: {
    hu: 'Hungarian', fi: 'Finnish', et: 'Estonian',
  } },
  'el': { size: 35845004, digest: 'd3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361', languages: {
    el: 'Greek',
  } },
  'bg-sr-hr-bs-sl-mk': { size: 36792910, digest: '5a0818f88129b4ca15a6e5684901329a056661d9b8b8025d69ac8bb242d9d189', languages: {
    bg: 'Bulgarian', sr: 'Serbian (Cyrillic)', 'sr-Latn': 'Serbian (Latin)', hr: 'Croatian', bs: 'Bosnian', sl: 'Slovenian', mk: 'Macedonian',
  } },
  'be': { size: 36771925, digest: '550c75a2e67f7d9a8f9a294a30d174ea3d4e6823035ce7905581f034c406f744', languages: {
    be: 'Belarusian',
  } },
  'lt-lv': { size: 36807639, digest: '908d833e27a77289c20ff114b9567e45836d33eb7b79af037df649906b7d6991', languages: {
    lt: 'Lithuanian', lv: 'Latvian',
  } },
  'hi-mr-ur': { size: 31845582, digest: 'e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed', languages: {
    hi: 'Hindi', 'hi-Deva': 'Hindi (Devanagari only)', mr: 'Marathi', 'mr-Deva': 'Marathi (Devanagari only)', ur: 'Urdu',
  } },
  'bn': { size: 35834382, digest: 'acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791', languages: {
    bn: 'Bengali',
  } },
  'gu-bn-pa-si-or-as': { size: 38290793, digest: '5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d', languages: {
    gu: 'Gujarati', pa: 'Punjabi', si: 'Sinhala', or: 'Odia', as: 'Assamese',
  } },
  'ta-te-kn-ml': { size: 38749394, digest: '650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853', languages: {
    ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
  } },
  'zh': { size: 37248428, digest: '533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59', languages: {
    'zh-Hans': 'Chinese (Simplified)', 'zh-Hant': 'Chinese (Traditional)',
  } },
  'ja': { size: 38764152, digest: 'a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7', languages: {
    ja: 'Japanese', 'ja-Hira': 'Japanese (Hiragana)', 'ja-Kana': 'Japanese (Katakana)',
  } },
  'yue': { size: 39728127, digest: '8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e', languages: {
    yue: 'Cantonese',
  } },
  'ko': { size: 37771646, digest: '90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0', languages: {
    ko: 'Korean',
  } },
  'ar': { size: 31288180, digest: 'ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3', languages: {
    ar: 'Arabic', 'ar-EG': 'Arabic (Egypt)', 'ar-Levantine': 'Arabic (Levantine)', 'ar-Gulf': 'Arabic (Gulf)', 'ar-IQ': 'Arabic (Iraq)', 'ar-MA': 'Arabic (Morocco)', 'ar-DZ': 'Arabic (Algeria)', 'ar-TN': 'Arabic (Tunisia)', 'ar-LY': 'Arabic (Libya)', 'ar-SD': 'Arabic (Sudan)', 'ar-YE': 'Arabic (Yemen)', 'ar-MR': 'Arabic (Mauritania)',
  } },
  'fa': { size: 35815690, digest: '88dce8f9af55e337f325834222808017fe5764a35e5a8ac52375b4779808e71f', languages: {
    fa: 'Persian',
  } },
  'am': { size: 36730123, digest: '51a75b6df8bdc1b1d220015c5a9849499dfe63b8e1c59b7e9d4fa5777f6bb827', languages: {
    am: 'Amharic',
  } },
  'ku': { size: 36787158, digest: '142e1985f19571e75761fecd7d40d27d67f6c21090e4245cdebbb28205b08ae8', languages: {
    'ku-Kurmanji': 'Kurdish (Kurmanji)', 'ku-Sorani': 'Kurdish (Sorani)',
  } },
  'he': { size: 37799563, digest: 'dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365', languages: {
    he: 'Hebrew',
  } },
  'id-ms': { size: 31307736, digest: '5f4dc3a9a59b4ffbac3dfcef3cbd487c1859cb3967f38c1400e7a85230ae7eac', languages: {
    id: 'Indonesian', ms: 'Malay',
  } },
  'vi': { size: 36794068, digest: '57435cb0ccc03aabd571b15fe550dcb5474f7abc75d4e7f541aaa7d5cf6d25fe', languages: {
    vi: 'Vietnamese',
  } },
  'th-lo': { size: 36804870, digest: '0293cfe94a3a344c308365e348570427d6436f7bcc737da961d69eedc4c2b7d8', languages: {
    th: 'Thai', lo: 'Lao',
  } },
  'my': { size: 35838550, digest: 'd0deec7b8c745e5f66424c3b98e745d300b0c5f881372a040216dfcbdffda7ce', languages: {
    my: 'Burmese',
  } },
  'en-km': { size: 30127841, digest: '3c967ecf85208ef859f8610084df306b844f01a82f072aeda1413f960774d590', languages: {
    km: 'Khmer',
  } },
  'tr-az': { size: 31313496, digest: '8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78', languages: {
    tr: 'Turkish', az: 'Azerbaijani',
  } },
  'uz': { size: 34192838, digest: '28593eb4d94907077162a508c3953913e25ee1ae7e1c49888812e86e4a955546', languages: {
    'uz-Latn': 'Uzbek (Latin)', 'uz-Latin-Russian': 'Uzbek (Latin, Russian words in Cyrillic)', 'uz-Cyrl': 'Uzbek (Cyrillic)',
  } },
  'kk-ky': { size: 37766858, digest: '9af0bc3bb49824d7c5e02a9f81118b19d5d8984af75479a8ab18e8e0ccc7bd12', languages: {
    kk: 'Kazakh', ky: 'Kyrgyz',
  } },
  'tg': { size: 36742394, digest: '362f72d70df36b7c7dfeb78b440165d2c3035468dcb39eed0997aa371ebe2f69', languages: {
    tg: 'Tajik',
  } },
  'tk': { size: 36778359, digest: '17c8a03f92f6a80f3d20536fea81b685b8fe801f7b2226c767cf0f27fb27c967', languages: {
    tk: 'Turkmen',
  } },
  'mn': { size: 36715471, digest: '4ad0c074a4996f2e7de27a96504b5967fb53dc218b1c701c7c7b34d87f50f295', languages: {
    mn: 'Mongolian',
  } },
  'tt-ba': { size: 37754681, digest: '3417ec872ce7cd9fff0935534a01d788d05b66d5c3e1b6c84f2b46d020442052', languages: {
    tt: 'Tatar', ba: 'Bashkir',
  } },
  'ka-hy': { size: 36813389, digest: '28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b', languages: {
    ka: 'Georgian', hy: 'Armenian',
  } },
};
for (const [name, pack] of Object.entries(speechPacks)) {
  pack.name = name;
  pack.url = `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${revision}/models/${name}.tzf.gz`;
  Object.freeze(pack);
}

export const speechLanguages = Object.freeze(Object.assign({}, ...Object.values(speechPacks).map(p => p.languages)));

export function packFor(code) {
  return Object.values(speechPacks).find(pack => Object.hasOwn(pack.languages, code));
}
export const isBundled = code => packFor(code)?.name === bundledPack;
export const megabytes = bytes => Math.round(bytes / 1e6) + ' MB';

// TinyLID chooses among the built-in languages only, so detection never has to
// download or swap a pack in the middle of a command.
export function speechSettings(data) {
  const code = data?.language, autoDetect = data?.autoDetect === true;
  const known = typeof code === 'string' && Object.hasOwn(speechLanguages, code);
  return { language: known && (!autoDetect || isBundled(code)) ? code : 'en', autoDetect };
}
