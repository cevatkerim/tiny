import { foldLabel, withoutAccents } from './fold.js';

// Browsing commands in the chosen spoken language. Like their English
// counterparts in browsing.js, they must match everything the visitor said.
// All patterns are written without accents, because people type without them:
// “Sayfayi yukari kaydirir misin”. Add a language by adding an entry.
// Patterns also accept what TinyASR often hears instead of a word, such as
// “zon” for “zoom”, where the action is harmless: scrolling and zooming.
//   polite: ways to start a request          filler: words to ignore in actions
//   actions: whole commands                  click, open: what surrounds a name
//   nouns: “button”, “link” and so on next to a name
const number = '(\\d{1,3}) ?(?:%|PERCENT)?';
const seite = '(?:(?:auf |in )?(?:die|der|diese|dieser) )?(?:seite|webseite|bildschirm)';
const pagina = '(?:(?:la |esta |questa |cette )?(?:pagina|page|pantalla)|lo schermo|l\'ecran)';

// Turkish puts “can you” at the end: kaydır, kaydırır mısın, kaydırabilir misin.
const ask = ' ?m[iu]s[iu]n(?:[iu]z)?';
const tr = (...verbs) => '(?:' + verbs.map(verb => {
  const [stem, present, able] = verb.split('/');
  return `${stem}(?:s[ae]n[ae]|[iu]n(?:[iu]z)?|y[iu]n(?:[iu]z)?)?|${present}(?:${ask})?|${able}(?:${ask})?`;
}).join('|') + ')';
const scrollTr = tr('kaydir/kaydirir/kaydirabilir', 'kay/kayar/kayabilir', 'git/gider/gidebilir', 'cik/cikar/cikabilir', 'in/iner/inebilir',
  'don/doner/donebilir', '(?:scroll |skrol |schol )?et/(?:scroll |skrol |schol )?eder/(?:scroll |skrol |schol )?edebilir', '(?:scroll |skrol |schol )?yap/(?:scroll |skrol |schol )?yapar/(?:scroll |skrol |schol )?yapabilir');
const clickTr = tr('tikla/tiklar/tiklayabilir', 'tiklat/tiklatir/tiklatabilir', 'klikle/klikler/klikleyebilir', 'bas/basar/basabilir');
const openTr = tr('ac/acar/acabilir', 'git/gider/gidebilir', 'gir/girer/girebilir');
const doTr = tr('yap/yapar/yapabilir', 'ayarla/ayarlar/ayarlayabilir', 'getir/getirir/getirebilir', 'al/alir/alabilir', 'cikar/cikarir/cikarabilir');
const takeTr = tr('al/alir/alabilir', 'cek/ceker/cekebilir', 'yap/yapar/yapabilir');
const zoomTr = '(?:zoom|zo[a-z]{1,4}\'?[iu])';
const sayfa = '(?:bu )?(?:sayfa|ekran)(?:yi|da|i)?';

const languages = {
  de: {
    percent: 'prozent',
    polite: 'kannst du|konntest du|konnen sie|konnten sie|wurdest du|wurden sie|ich(?: mochte)?|ich will|ich wurde gern',
    filler: 'bitte|mal|doch|jetzt|etwas|ein bisschen|ein stuck|ein wenig|weiter|noch|wieder|gern|gerne|einmal',
    actions: (() => {
      const go = '(?:s[ck]h?roll(?:e|en|t)?|geh(?:e|en|t)?|blatter(?:e|n)?|beweg(?:e|en)?|spring(?:e|en)?|navigier(?:e|en)?|fahr(?:e|en)?)';
      const move = to => [`${go} (?:${seite} )?${to}`, `(?:${seite} )?${to} ?${go}`, `${go} ${to} ${seite}`];
      return {
        top: move('(?:ganz (?:nach oben|hoch|rauf)|(?:zum|an den) (?:seiten)?anfang(?: der (?:seite|webseite))?)'),
        bottom: move('(?:ganz (?:nach unten|runter)|(?:zum|ans) (?:seiten)?ende(?: der (?:seite|webseite))?)'),
        up: move('(?:nach oben|hoch|rauf|herauf|hinauf|aufwarts)'),
        down: move('(?:nach unten|runter|unter|herunter|hinunter|abwarts)'),
        context: ['rechtsklick(?:e|en)?', '(?:mach(?:e|en)? )?(?:einen )?rechtsklick(?: machen)?', '(?:mit )?(?:der )?rechte[nr]?(?: maustaste)? klick(?:e|en)?', 'klick(?:e|en)? (?:(?:darauf|drauf|es|das) )?(?:mit der )?rechte[nr]?(?: maustaste)?', 'rechts klick(?:e|en)?'],
        click: ['k?lick(?:e|en)?(?: (?:es|das|ihn|sie|darauf|drauf|hier))?(?: an)?', '(?:es|das|ihn|sie|darauf|drauf|hier(?:auf)?) ?(?:an)?k?licken', 'anklicken', 'linksklick'],
        back: ['(?:geh(?:e|en|t)? )?(?:eine seite )?zurue?ck(?: ?gehen)?', '(?:geh(?:e|en)? )?(?:zurue?ck )?zur (?:vorherigen|letzten|vorigen) seite(?: zurue?ck)?(?: ?gehen)?'],
        forward: ['(?:geh|gehe|gehen) (?:eine seite )?(?:vor|vorwarts|nach vorne?)', '(?:eine seite )?(?:vorwarts|nach vorne?)(?: ?gehen)?', 'eine seite vor'],
        reload: [`(?:lad|lade|laden) ${seite} neu`, `(?:${seite} )?neu ?laden`, 'neu laden', `aktualisier(?:e|en)? ${seite}`, `${seite} (?:aktualisieren|neuladen|refreshen)`],
        'zoom in': ['(?:rein|hinein|heran|ran|ein) ?zoom(?:e|en)?', '(?:rein|ran) ?zu(?:m|mm)en', 'zum rh?ein', 'zoom(?:e|en)? (?:rein|hinein|heran|ran|ein)', `vergro(?:ss|ß)er(?:e|n)? ${seite}`, `${seite} vergro(?:ss|ß)ern`],
        'zoom out': ['(?:raus|heraus|hinaus|aus|weg) ?zoom(?:e|en)?', 'zoom(?:e|en)? (?:raus|heraus|hinaus|aus|weg)', `verkleiner(?:e|n)? ${seite}`, `${seite} verkleinern`],
        'zoom reset': ['(?:den )?(?:zoom|zum) zurue?ck ?setzen', 'setz(?:e|en)? (?:den )?zoom zurue?ck', '(?:zoom(?:e|en)? )?(?:auf |zur )?normale[nr]? (?:gro(?:ss|ß)e|zoom)(?: zoomen)?', 'zoom(?:e|en)? (?:auf )?(?:normal|standard)'],
        zoom: [`(?:zoom(?:e|en)?|zum|(?:setz|stell)(?:e|en)? (?:den )?zoom) auf ${number}`, `(?:(?:den )?zoom )auf ${number} (?:setzen|stellen)`, `auf ${number} (?:zoomen|summen)`, 'zoom (\\d{1,3}) ?(?:%|prozent)'],
        screenshot: ['(?:(?:mach|nimm|nehm|erstell)(?:e|en)? )?(?:einen |ein )?(?:screen ?shots?|bildschirmfoto|bildschirmaufnahme)(?: (?:machen|erstellen|aufnehmen|auf))?'],
      };
    })(),
    click: ['k?lick(?:e|en)? (?:(?:bitte|mal|jetzt) )*(?:auf |bei )?(.+) an', 'k?lick(?:e|en)? (?:(?:bitte|mal|jetzt) )*(?:auf |bei )?(.+)', '(?:kicker?|kriege?) auf (.+)', 'drue?ck(?:e|en)? (?:(?:bitte|mal|jetzt) )*(?:auf )?(.+)', 'auf (.+) (?:k?licken|drue?cken)', '(.+) (?:an ?k?licken|k?licken|drue?cken)'],
    never: /(?:^| )(?:nicht|niemals|nie) /,
    open: ['oe?ffn(?:e|en) (?:(?:bitte|mal|jetzt|mir) )*(.+)', '(?:geh|gehe|gehen) (?:zu[rm]?|auf|in) (.+)', '(?:mach|mache) (.+) auf', '(.+) oe?ffnen', '(?:zu[rm]?|auf|in) (.+) gehen'],
    the: 'der|die|das|den|dem|mein|meine|meinen',
    nouns: { button: 'schaltflache|button|knopf|taste', link: 'link', tab: 'tab|reiter', menu: 'menu', icon: 'symbol|icon' },
  },
  fr: {
    percent: 'pour ?cents?|pourcents?',
    polite: '(?:est ce que )?(?:tu peux|vous pouvez)|peux tu|pourrais tu|pouvez vous|pourriez vous|je veux|je voudrais|j\'aimerais',
    filler: 's\'il te plait|s\'il vous plait|stp|svp|un peu|encore|maintenant|plus',
    actions: (() => {
      const go = '(?:(?:fais|faire|faites|fait) (?:defil?er|scroller)|(?:de[sz]? ?fil|s[ck]roll)(?:e|er|ez|es|s)?|scroll|va|vas|aller|allez|(?:re)?mont(?:e|er|ez)?|(?:re)?descend(?:s|re|ez)?|retourn(?:e|er|ez)|reviens|revenir)';
      const wheel = '(?:(?:fais|faire|faites|fait) (?:defil?er|scroller)|(?:de[sz]? ?fil|s[ck]roll)(?:e|er|ez|es|s)?|scroll|(?:re)?mont(?:e|er|ez)?|(?:re)?descend(?:s|re|ez)?)';
      return {
        top: [`${go} (?:${pagina} )?(?:tout en haut|jusqu'en haut|(?:jusqu')?au (?:tout )?(?:debut|sommet))(?: de ${pagina})?`, `${go} en haut de ${pagina}`, 'tout en haut'],
        bottom: [`${go} (?:${pagina} )?(?:tout en bas|jusqu'en bas|jusqu'a la fin|a la fin)(?: de ${pagina})?`, `${go} (?:en|au) bas de ${pagina}`, 'tout en bas', `vers la fin de ${pagina}`],
        up: [`${wheel} (?:${pagina} )?(?:vers le |en |de )?haut(?: de ${pagina})?`, `${wheel} vers le haut ${pagina}`, `(?:va|vas|aller|allez) vers le haut`, `(?:re)?mont(?:e|er|ez)?(?: (?:${pagina}|dans ${pagina}|sur ${pagina}))?`],
        down: [`${wheel} (?:${pagina} )?(?:vers le |en )?bas(?: de ${pagina})?`, `${wheel} vers le bas ${pagina}`, `(?:va|vas|aller|allez) vers le bas`, `(?:re)?descend(?:s|re|ez)?(?: (?:${pagina}|dans ${pagina}|sur ${pagina}))?`],
        context: ['(?:(?:fais|faire|faites) )?(?:un )?cli(?:c|que|quer|ck) (?:de )?droit(?: dessus)?', 'cliqu(?:e|er|ez) (?:dessus )?(?:avec le (?:bouton )?|a )droite?'],
        click: ['cliqu(?:e|er|ez|es)(?: (?:dessus|la|ici|la dessus|sur ca))?', '(?:fais|faire|faites) (?:un )?clic(?: (?:dessus|ici|la))?', 'clic(?: gauche)?'],
        back: ['(?:page )?retour(?: en arriere)?', '(?:va|vas|aller|allez|reviens|revenir|revenez|retourn(?:e|er|ez)) (?:en )?arriere', 'reviens|revenir|en arriere', '(?:reviens|revenir|revenez|retourn(?:e|er|ez)|retour) a (?:la )?page (?:precedente|d\'avant)'],
        forward: ['(?:va|vas|aller|allez) en avant', 'avanc(?:e|er|ez)(?: d\'une page)?', 'en avant'],
        reload: [`(?:re)?actualis(?:e|er|ez) ${pagina}`, `recharg(?:e|er|ez)(?: ${pagina})?`, `rafraichi(?:s|t|r|ssez)(?: ${pagina})?`],
        'zoom in': ['(?:(?:fais|faire) (?:un )?)?[zs]ou?o?m(?: avant| in)', 'zoom(?:e|er|ez)', 'fais un zoom', `agrandi(?:s|t|r|ssez) ${pagina}`],
        'zoom out': ['(?:(?:fais|faire) (?:un )?)?[zs]ou?o?m (?:arriere|out)', 'de[sz]? ?zoom(?:e|er|ez|s)?', `(?:redui(?:s|t|re|sez)|retreci(?:s|t|r)) ${pagina}`],
        'zoom reset': ['(?:re)?initialis(?:e|er|ez) le zoom', '[zs]ou?o?m (?:par defaut|normal)', '(?:remets|remettre|retabli[sr]|remet) (?:le )?zoom(?: (?:a la |a )?normale?)?', '(?:taille|zoom) normale?'],
        zoom: [`(?:zoom(?:e|er|ez)?|(?:mets|mettre|regle|regler|met|mais) (?:le )?zoom) (?:a|sur) ${number}`, 'zoom (\\d{1,3}) ?(?:%|pour ?cents?)'],
        screenshot: ['(?:(?:fais|faire|faites|prends|prendre|prenez) )?(?:une? )?(?:capture(?: d\'ecran| ecran)|copie d\'ecran|screen ?shot)', '(?:fais|faire|prends|prendre) une capture', 'captur(?:e|er|ez) (?:l\'ecran|la page)'],
      };
    })(),
    click: ['(?:cliqu(?:e|er|ez|es)|clic|(?:fais|faire|faites) (?:un )?clic) (?:sur |dans )?(.+)', 'appui(?:e|es|ez)? (?:sur )?(.+)', 'appuyer (?:sur )?(.+)'],
    open: ['ouvr(?:e|ir|ez|es) (?:moi )?(.+)', '(?:va|vas|aller|allez) (?:a|au|aux|sur|dans|vers) (.+)'],
    the: 'le|la|les|l\'|mon|ma|mes',
    nouns: { button: 'bouton', link: 'lien', tab: 'onglet', menu: 'menu', icon: 'icone' },
  },
  es: {
    percent: 'por ?cientos?',
    polite: 'puedes|podrias|puede|podria|quiero|quisiera|me gustaria',
    filler: 'por favor|un poco|un poquito|mas|ahora|otra vez',
    actions: (() => {
      const wheel = '(?:(?:des)?plaz(?:a|ar|ate|atela|arte|arse|ame|ala)|desplac(?:e|ese|ete)|(?:haz|hacer|haga|as) ?(?:un )?s?[ck]ro(?:l|ll)?|e?s[ck]rol(?:l|ea|lea|lear|ear)?|muev(?:e|ete|ela)|mover(?:te)?|desliza|deslizar)';
      const rise = '(?:sub(?:e|ir|a|ela))', fall = '(?:baj(?:a|ad|ar|e|ala))', go = '(?:ve|vea|vete|ir|vaya|vuelve|volver)';
      const start = '(?:al |hasta el |a el )(?:principio|inicio|comienzo|tope)', finish = '(?:al |hasta el |a el )(?:final|fin|fondo)';
      const top = `(?:${start}|(?:a|hasta) la parte (?:superior|de arriba)|hasta arriba(?: del todo)?|(?:hacia )?arriba del todo)`;
      const bottom = `(?:${finish}|(?:a|hasta) la parte (?:inferior|de abajo)|hasta abajo(?: del todo)?|(?:hacia )?abajo del todo)`;
      return {
        // “Ve al inicio” is a request for the Home link on many sites.
        top: [`(?:${wheel}|${rise}) (?:${pagina} )?${top}(?: de ${pagina})?`, `${go} ${top} de ${pagina}`, `${go} (?:hasta arriba|arriba del todo)`],
        bottom: [`(?:${wheel}|${fall}) (?:${pagina} )?${bottom}(?: de ${pagina})?`, `${go} ${bottom}(?: de ${pagina})?`],
        up: [`(?:${wheel}|${rise}|${go}) (?:(?:por |en )?${pagina} )?(?:hacia |para |pa )?arriba(?: (?:en |de )?${pagina})?`, `${rise}(?: (?:por |en )?${pagina})?`],
        down: [`(?:${wheel}|${fall}|${go}) (?:(?:por |en )?${pagina} )?(?:hacia |para |pa )?abajo(?: (?:en |de )?${pagina})?`, `${fall}(?: (?:por |en )?${pagina})?`],
        context: ['(?:(?:haz|hacer|haga|da|dale|dar) )?(?:un )?cli(?:c|ck|que) (?:con el (?:boton )?)?derecho'],
        click: ['(?:(?:haz|hacer|haga|hazle|da|dale|dar|as|az) )?(?:un )?cli(?:c|ck|que)(?: (?:ahi|aqui|en eso|en el|en ella|izquierdo))?', 'puls(?:a|ar|alo|ala)', 'clique(?:a|ar|alo)'],
        back: ['(?:hacia |para )?atras', `(?:${go}|regresa|regresar|vuelva) (?:(?:hacia |para |una pagina )?atras|a la (?:pagina )?anterior|a la pagina anterior)`, 'vuelve|volver|regresa|regresar|retrocede|retroceder'],
        forward: [`${go} (?:hacia |para )?adelante`, 'hacia adelante', 'avanza|avanzar'],
        reload: [`(?:recarg(?:a|ar|ue)|refresc(?:a|ar))(?: ${pagina})?`, `carg(?:a|ar|ue) ${pagina}`, `actualiz(?:a|ar) ${pagina}`, `(?:vuelve|volver) a cargar(?: ${pagina})?`],
        'zoom in': ['acerca(?:r|te)?(?: (?:el zoom|el zon|la imagen))?', `(?:acerc|ampli|agrand)(?:a|ar) ${pagina}`, '(?:aument|ampli)(?:a|ar) (?:el )?(?:zoom|zon|som|son|soma)', '(?:haz|hacer) zoom(?: in)?'],
        'zoom out': ['alej(?:a|ar|ate)(?: el (?:zoom|zon|som|son|soma))?', `(?:alej(?:a|ar)|reduc(?:e|ir)|achic(?:a|ar)) ${pagina}`, '(?:reduc(?:e|ir)|de ?duce|de luce|disminu(?:ye|ir)|quit(?:a|ar)) (?:el )?(?:zoom|zon|som|son|soma)'],
        'zoom reset': ['(?:restablec(?:e|er)|restaur(?:a|ar)|resete(?:a|ar)|reinici(?:a|ar)) (?:el )?(?:zoom|zon|som|son|soma)', '(?:zoom|tamano) (?:normal|predeterminado)'],
        zoom: [`(?:(?:pon|poner|ajust(?:a|ar)|establec(?:e|er)|haz|hacer|cambi(?:a|ar)) (?:el )?)?(?:zoom|zon|som|son|soma) (?:al|a|en|del|de) ${number}`, `ampli(?:a|ar) (?:${pagina} )?al ${number}`, 'zoom (\\d{1,3}) ?(?:%|por ?ciento)'],
        screenshot: ['(?:(?:haz|hacer|haga|tom(?:a|ar|e)|sac(?:a|ar|e)|tona|realiza) )?(?:una? )?(?:(?:capturas?|capsula) de (?:la )?pantalla|pantallazo|screen ?shot)', '(?:haz|hacer|tom(?:a|ar)|sac(?:a|ar)) una captura', 'captur(?:a|ar) (?:la )?pantalla'],
      };
    })(),
    click: ['(?:haz|hacer|haga|hazle|da|dale|dar|as|az) (?:un )?cli(?:c|ck|que) (?:en|sobre|a) (.+)', '(?:cliquea|cliquear|clica|clicar|cli(?:c|ck)) (?:en |sobre )?(.+)', '(?:puls(?:a|ar|e)|presion(?:a|ar)) (?:en |sobre )?(.+)'],
    open: ['abr(?:e|ir|eme|a) (.+)', '(?:ve|vete|ir|vaya|llevame) (?:al?|hasta) (.+)'],
    the: 'el|la|los|las|mi|mis',
    nouns: { button: 'boton', link: 'enlace|link|vinculo', tab: 'pestana', menu: 'menu', icon: 'icono' },
  },
  it: {
    percent: 'per ?cento',
    polite: 'puoi|potresti|puo|potrebbe|vorrei|voglio|mi',
    filler: 'per favore|per piacere|per cortesia|un po\'?|un pochino|ancora|adesso|ora|piu',
    actions: (() => {
      const wheel = '(?:s?[ck]orr(?:i|ere|a|imento)|s[ck]roll?(?:a|are)?|(?:fai|fare|far) (?:s?correre|scroll)|spost(?:a|ati|are|arti)|muov(?:i|iti|ere))';
      const rise = '(?:sal(?:i|ire|ga))', fall = '(?:scend(?:i|ere|a))', go = '(?:vai|va|mai|andare|torna|tornare)';
      const top = '(?:all\'inizio|fino (?:in cima|all\'inizio|in alto)|in cima|tutto (?:in alto|su)|(?:al|alla) (?:parte superiore|principio))';
      const bottom = '(?:alla fine|fino (?:in fondo|alla fine|in basso)|in fondo|tutto (?:in basso|giu)|al fondo)';
      const of = `(?: (?:della |alla |di )?${pagina}| della pagina| alla pagina)?`;
      return {
        top: [`(?:${wheel}|${rise}|${go}) (?:${pagina} )?${top}${of}`],
        bottom: [`(?:${wheel}|${fall}|${go}) (?:${pagina} )?${bottom}${of}`],
        up: [`(?:${wheel}|${rise}|${go}) (?:${pagina} )?(?:(?:verso |in |verso l'|all')?alto|(?:in |verso )?su)(?: ${pagina})?`, `${rise}(?: (?:nella )?${pagina})?`],
        down: [`(?:${wheel}|${fall}|${go}) (?:${pagina} )?(?:(?:verso |in |verso il )?basso|(?:in |verso (?:il )?)?giu)(?: ${pagina})?`, `${fall}(?: (?:nella )?${pagina})?`],
        context: ['(?:(?:fai|fare) )?(?:un )?cli(?:c|cca|ccare|ck) (?:(?:con il|col) )?(?:(?:tasto|pulsante) )?destro', 'tasto destro'],
        click: ['clicc(?:a|are|alo|ala|aci)(?: (?:qui|li|sopra|su questo|sinistro))?', '(?:(?:fai|fare) )?(?:un )?cli(?:c|ck)(?: (?:qui|li|sopra))?', 'prem(?:i|ilo|ere)'],
        back: ['(?:(?:vai|va|andare|torna|tornare|ritorna|ritornare) )?(?:all\'|l\')?indietro', '(?:torna|tornare|ritorna|ritornare|vai)(?: indietro)? alla pagina (?:precedente|prima)'],
        forward: ['(?:vai|va|andare) avanti'],
        reload: [`ricaric(?:a|are)(?: ${pagina})?`, `(?:e )?caric(?:a|are) ${pagina}`, `(?:aggiorn|rinfresc)(?:a|are) ${pagina}`],
        'zoom in': ['(?:(?:fai|fare) )?(?:uno )?zoom (?:avanti|in)', 'zoom(?:a|are)', 'fai (?:uno )?zoom', 'aument(?:a|are) lo zoom', `ingrandi(?:sci|re) (?:${pagina}|lo zoom)`, `avvicin(?:a|are) ${pagina}`],
        'zoom out': ['(?:(?:fai|fare) )?(?:uno )?zoom (?:indietro|out)', '(?:riduc(?:i)|ridurre|diminui(?:sci|re)) lo zoom', `(?:r?impi[a-z]{2,4}oli(?:sci|re)|ridu(?:ci|rre)|allontan(?:a|are)) ${pagina}`],
        'zoom reset': ['(?:ripristin(?:a|are)|reimpost(?:a|are)|azzer(?:a|are)|resett(?:a|are)) lo zoom', '(?:zoom|dimensioni?) (?:normal[ei]|predefinit[oae])'],
        zoom: [`(?:(?:impost(?:a|are)|mett(?:i|ere)|port(?:a|are)|regol(?:a|are)|fai) (?:lo )?)?zoom (?:al|a|all'|del) ?${number}`, `ingrandi(?:sci|re) (?:${pagina} )?(?:al|all') ?${number}`, 'zoom (\\d{1,3}) ?(?:%|per ?cento)'],
        screenshot: ['(?:(?:fai|fare|cattur(?:a|are)|scatt(?:a|are)|prend(?:i|ere)) )?(?:uno |una |un )?(?:screen ?shot|schermata|cattura (?:dello |di |lo )?schermo|istantanea dello schermo)', 'cattur(?:a|are) (?:lo schermo|la pagina)'],
      };
    })(),
    click: ['(?:clicc(?:a|are|hi)|(?:fai |fare )?(?:un )?cli(?:c|ck)) (?:su(?:l|llo|lla|i|gli|lle)? |sull\'|in )?(.+)', '(?:prem(?:i|ere)|schiaccia|tocca) (?:su(?:l|llo|lla|i|gli|lle)? |sull\')?(.+)'],
    open: ['apr?(?:i|ire|imi|a) (.+)', '(?:vai|va|andare|portami) (?:(?:a|al|allo|alla|ai|agli|alle|su|sul|sulla|in|nei|nelle|nella) |all\')(.+)'],
    the: 'il|lo|la|i|gli|le|l\'|mio|mia|miei|mie',
    nouns: { button: 'pulsante|bottone|tasto', link: 'link|collegamento', tab: 'scheda', menu: 'menu', icon: 'icona' },
  },
  tr: {
    percent: 'yuzde',
    polite: 'hadi|haydi|simdi',
    filler: 'lutfen|biraz|birazcik|azicik|bir az|daha|tekrar|simdi|hemen|bana',
    suffix: true,
    actions: (() => {
      const move = to => [`(?:${sayfa} )?${to} (?:${sayfa} )?${scrollTr}`, `(?:${sayfa} )?${scrollTr} ${to}`];
      return {
        top: move('(?:(?:bu )?(?:sayfanin|ekranin) (?:en )?(?:basina|ustune|tepesine)|sayfa basina|en (?:uste|basa|tepeye|yukari|yukariya)|en yukariya kadar)'),
        bottom: move('(?:(?:bu )?(?:sayfanin|ekranin) (?:en )?(?:sonuna|altina|dibine)|sayfa sonuna|en (?:alta|sona|dibe|asagi|asagiya))'),
        up: move('(?:yukari(?:ya|da|yi)?|uste?)(?: dogru)?'),
        down: move('(?:as[aei](?:g[iu](?:ya|da|yi)?)?|alta?)(?: dogru)?'),
        context: [`(?:(?:ona|buna|suna|uzerine) )?sag ?(?:tusa |tusla |tus |tik(?:la)? )?(?:${clickTr}|${doTr})`, 'sag ?tik(?:la)?'],
        click: [`(?:(?:ona|buna|suna|uzerine|buraya|oraya|sol) )?${clickTr}`, 'sol ?tik(?:la)?'],
        back: ['geri(?:ye)?(?: dogru)?', `(?:bir )?(?:sayfa )?geri(?:ye)? ${tr('git/gider/gidebilir', 'don/doner/donebilir', 'gel/gelir/gelebilir', 'al/alir/alabilir')}`, `(?:bir )?onceki sayfaya (?:geri )?${tr('git/gider/gidebilir', 'don/doner/donebilir', 'gec/gecer/gecebilir')}`],
        forward: [`(?:bir )?(?:sayfa )?ileri(?:ye)? ${tr('git/gider/gidebilir', 'al/alir/alabilir')}`],
        reload: [`(?:${sayfa} )?${tr('yenile/yeniler/yenileyebilir')}`, `(?:${sayfa} )?(?:yeniden|bastan)? ?${tr('yukle/yukler/yukleyebilir')}`],
        'zoom in': [`(?:${sayfa} )?${tr('yakinlastir/yakinlastirir/yakinlastirabilir', 'yaklastir/yaklastirir/yaklastirabilir')}`, `${sayfa} ${tr('buyut/buyutur/buyutebilir')}`, `zoom ${tr('yap/yapar/yapabilir')}`, `${zoomTr} ${tr('artir/artirir/artirabilir', 'arttir/arttirir/arttirabilir')}`],
        'zoom out': [`(?:${sayfa} )?${tr('uzaklastir/uzaklastirir/uzaklastirabilir')}`, `${sayfa} ${tr('kucult/kucultur/kucultebilir')}`, `${zoomTr} ${tr('azalt/azaltir/azaltabilir', 'kucult/kucultur/kucultebilir')}`],
        'zoom reset': [`(?:${zoomTr}|yakinlastirmayi|yakinlastirma) ${tr('sifirla/sifirlar/sifirlayabilir')}`, `(?:${zoomTr} |${sayfa} )?normal (?:boyuta|boyutuna|hale|haline) ${tr('getir/getirir/getirebilir', 'don/doner/donebilir', 'dondur/dondurur/dondurebilir')}`],
        zoom: [`(?:${zoomTr}|yakinlastirma(?:yi)?|${sayfa}) (?:yuzde |%)?(\\d{1,3}) ?%?(?:'? ?y?[aei])? ${doTr}`, `(?:${sayfa} )?(?:yuzde |%)(\\d{1,3})(?:'? ?y?[aei]| oraninda)? ${tr('yakinlastir/yakinlastirir/yakinlastirabilir', 'buyut/buyutur/buyutebilir', 'zoom yap/zoom yapar/zoom yapabilir')}`, 'zoom (?:yuzde |%)(\\d{1,3})'],
        screenshot: [`(?:bir )?(?:ekran(?:in)? (?:goruntu|resmi|fotografi|alinti)(?:su|sunu|n[iu]|si|sini)?|ss|screen ?shot)(?: ${takeTr})?`, `ekranin (?:resmini|fotografini) ${takeTr}`],
      };
    })(),
    click: [`(.+?)(?: uzerine)? ${clickTr}`, `${clickTr} (.+)`],
    open: [`(.+) ${openTr}`],
    the: '',
    nouns: { button: 'dugme|buton|tus', link: 'baglanti|link', tab: 'sekme', menu: 'menu', icon: 'simge|ikon', page: 'sayfa' },
  },
};

const compiled = new Map();
function profile(language) {
  const base = String(language || '').split(/[-_]/)[0].toLowerCase();
  if (!compiled.has(base)) {
    const source = Object.hasOwn(languages, base) ? languages[base] : null;
    const whole = patterns => patterns.map(pattern => new RegExp('^(?:' + pattern.replaceAll('PERCENT', source.percent) + ')$', 'd'));
    compiled.set(base, source && {
      polite: new RegExp('^(?:' + source.polite + ') '),
      filler: new RegExp('(?<![^ ])(?:' + source.filler + ')(?![^ ])', 'g'),
      edges: new RegExp('^(?:(?:' + source.filler + ') )+|(?: (?:' + source.filler + '))+$', 'g'),
      actions: Object.entries(source.actions).map(([name, patterns]) => [name, whole(patterns)]),
      never: source.never, click: whole(source.click), open: whole(source.open), suffix: !!source.suffix,
      the: source.the && new RegExp('^(?:' + source.the.split('|').map(word => word.endsWith("'") ? word : word + ' ').join('|') + ')'),
      nouns: Object.entries(source.nouns).map(([kind, words]) => [kind, source.suffix
        // düğme, düğmesi, düğmesine, düğmesini
        ? new RegExp(` (?:${words})(?:s?[iu])?(?:n?[aeiu])?$`)
        : new RegExp(`^(?:${words})(?: (?:de|del|della|di|zu|vers|a))? (?=.)|(?<=.) (?:${words})$`)]),
    });
  }
  return compiled.get(base);
}

const tidy = value => value.replace(/\s+/g, ' ').trim();
function phrase(text) {
  return tidy(foldLabel(text).replace(/[“”«»"„¿¡,;:‐-]+/g, ' ').replace(/[\s.!?…]+$/u, ''));
}

// TinyASR writes “yüzde yüz elli” out in Turkish. Elsewhere it uses digits.
const turkish = { on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yetmis: 70, seksen: 80, doksan: 90,
  bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9 };
const digits = command => command.replace(/(?<=yuzde )(?:(?:yuz|[a-z]+)(?: |$))+/, words => {
  let total = 0;
  const parts = words.trim().split(' ');
  while (parts.length && (parts[0] === 'yuz' || Object.hasOwn(turkish, parts[0]))) {
    const word = parts.shift();
    total = word === 'yuz' ? (total || 1) * 100 : total + turkish[word];
  }
  return [...total ? [total] : [], ...parts].join(' ') + ' ';
}).trim();

// The same action names as the English parser, or null.
export function spokenAction(text, language) {
  const p = profile(language);
  if (!p) return null;
  let command = tidy(withoutAccents(phrase(text)).replace(p.filler, ' '));
  // “Kannst du bitte …” can leave one polite opening after another.
  for (let i = 0; i < 2; i++) command = command.replace(p.polite, '');
  if (!command) return null;
  if (p.suffix) command = digits(command);
  for (const [name, patterns] of p.actions) {
    for (const pattern of patterns) {
      const match = command.match(pattern);
      if (match) return name === 'zoom' ? 'zoom ' + match[1] : name;
    }
  }
  return null;
}

// Turkish adds “to” to the end of a name: Ayarlar’a, Ayarlara, or “Messaging e”
// when dictated. Any of these may be right, so offer each possible name. Callers
// compare them with whole labels on the page.
const hard = { ğ: 'k', g: 'k', b: 'p', c: 'ç', d: 't' };
function stems(name) {
  const found = [name];
  const apart = name.match(/^(.+?)(?:' ?| )(?:[yn]?[aeiuü]|[yns]?[iuü]n|[dt][ae]n?)$/u);
  if (apart) found.push(apart[1]);
  const long = name.match(/^(.{2,}?)'\p{L}{1,4}$/u);
  if (long) found.push(long[1]);
  for (const ending of [/[aeiuü]$/u, /[yn][aeiuü]$/u]) {
    const stem = name.replace(ending, '');
    if (stem === name || stem.length < 3 || / |'$/.test(stem.at(-1))) continue;
    found.push(stem);
    if (hard[stem.at(-1)]) found.push(stem.slice(0, -1) + hard[stem.at(-1)]);
  }
  return found;
}

// “Messaging e tıkla” or “Klicke auf Messaging”. Returns possible names and the
// kind of control the visitor mentioned. This finds a target. It never acts.
export function spokenTarget(text, language) {
  const p = profile(language);
  if (!p || spokenAction(text, language)) return null;
  let words = phrase(text), plain = withoutAccents(words);
  const trim = pattern => {
    // Accents never change the length, so positions agree in both strings.
    const start = plain.match(pattern);
    if (start) words = words.slice(start[0].length), plain = plain.slice(start[0].length);
  };
  const edges = () => {
    for (const match of [...plain.matchAll(p.edges)].reverse()) {
      words = words.slice(0, match.index) + words.slice(match.index + match[0].length);
      plain = plain.slice(0, match.index) + plain.slice(match.index + match[0].length);
    }
  };
  edges(); trim(p.polite); edges();
  if (p.never?.test(plain)) return null;
  for (const verb of ['click', 'open']) {
    for (const pattern of p[verb]) {
      const match = plain.match(pattern);
      if (!match) continue;
      const [from, to] = match.indices[1];
      words = words.slice(from, to); plain = plain.slice(from, to);
      edges();
      // “Mi red” can be the whole label, so keep the longer name as well.
      const whole = words;
      if (p.the) trim(p.the);
      let kind = '';
      for (const [name, noun] of p.nouns) {
        const found = plain.match(noun);
        if (!found) continue;
        kind = name;
        words = words.slice(0, found.index) + words.slice(found.index + found[0].length);
        plain = plain.slice(0, found.index) + plain.slice(found.index + found[0].length);
        break;
      }
      if (p.the && kind) trim(p.the);
      words = words.trim();
      if (!words) return null;
      const names = [...new Set(p.suffix ? stems(words) : kind ? [words] : [words, whole])];
      return { verb, kind, names, subject: p.suffix && names[1]?.length < words.length - 1 ? names[1] : words };
    }
  }
  return null;
}
