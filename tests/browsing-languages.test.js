import test from 'node:test';
import assert from 'node:assert/strict';
import { spokenAction, spokenTarget } from '../engine/browsing-languages.js';
import { matchControls, nearControl, uniqueLink } from '../engine/selection.js';

// Everyday phrasings, with and without accents. “none” must not act.
const commands = {
  tr: {
    up: ['Sayfayi yukari kaydirir misin', 'Sayfayı yukarı kaydırır mısın?', 'yukarı kaydır', 'Sayfayı yukarı doğru kaydırabilir misin lütfen', 'Lütfen biraz yukarı çık', 'yukarı çıkar mısın', 'Sayfada yukarı git', 'sayfayı biraz daha yukarı kaydır'],
    down: ['aşağı kaydır', 'Sayfayı aşağı kaydırır mısınız', 'asagi in', 'aşağıya kaydır', 'kaydır aşağı', 'Aşağı scroll yap'],
    top: ['En üste çık', 'sayfanın başına git', 'En yukarı kaydır'],
    bottom: ['en alta in', 'sayfanın sonuna git', 'sayfanın en altına kaydır'],
    click: ['tıkla', 'tikla', 'Ona tıkla', 'üzerine tıklar mısın'],
    context: ['sağ tıkla', 'sağ tık', 'sağ tuşa tıkla'],
    back: ['geri', 'geri git', 'Geri dön', 'önceki sayfaya dön', 'geri döner misin'],
    forward: ['ileri git'],
    reload: ['sayfayı yenile', 'yenile', 'Sayfayı yeniler misin', 'yeniden yükle'],
    'zoom in': ['yakınlaştır', 'sayfayı büyüt', 'Yakınlaştırır mısın'],
    'zoom out': ['uzaklaştır', 'sayfayı küçült'],
    'zoom reset': ['zoomu sıfırla', 'normal boyuta dön'],
    'zoom 150': ['yüzde 150 yakınlaştır', 'zoomu yüzde 150 yap', "Zoomu %150'ye ayarla"],
    screenshot: ['ekran görüntüsü al', 'Ekran görüntüsünü alır mısın', 'ekran resmi çek'],
    none: ['yukarı', 'Yukarı kaydırma', 'tıklama', 'sayfayı aşağı kaydırma', 'ayarlar', 'Ekran görüntüsü alma', 'ekran görüntüsü nasıl alınır', 'geri bildirim', 'ileri', 'al', 'yenilikler'],
  },
  de: {
    up: ['Scrolle nach oben', 'Nach oben scrollen', 'Kannst du bitte nach oben scrollen?', 'scroll die Seite nach oben', 'Scroll mal ein bisschen hoch', 'hochscrollen'],
    down: ['Runter scrollen', 'scroll runter', 'Könntest du die Seite nach unten scrollen', 'Scrolle bitte weiter nach unten'],
    top: ['ganz nach oben scrollen', 'Geh zum Seitenanfang', 'scrolle zum Anfang der Seite'],
    bottom: ['Scrolle ganz nach unten', 'scrolle ans Ende der Seite'],
    click: ['Klick', 'Klicke darauf', 'anklicken', 'klick es an'],
    context: ['Rechtsklick', 'Klicke mit der rechten Maustaste'],
    back: ['Zurück', 'geh zurück', 'Gehe bitte zurück', 'zurueck', 'Zurück zur vorherigen Seite'],
    forward: ['Geh vorwärts', 'geh vor'],
    reload: ['Lade die Seite neu', 'Seite neu laden', 'Kannst du die Seite aktualisieren'],
    'zoom in': ['Zoom rein', 'reinzoomen', 'Vergrößere die Seite'],
    'zoom out': ['rauszoomen', 'Seite verkleinern'],
    'zoom reset': ['Zoom zurücksetzen', 'normale Größe'],
    'zoom 150': ['Zoom auf 150 Prozent', 'auf 150% zoomen', 'Setze den Zoom auf 150'],
    screenshot: ['Mach einen Screenshot', 'Bitte mache ein Bildschirmfoto', 'Screenshot'],
    none: ['nach oben', 'Nicht nach oben scrollen', 'scrolle nicht nach unten', 'Aktualisieren', 'Weiter', 'Zurück zum Warenkorb', 'Oben', 'ein'],
  },
  fr: {
    up: ['Fais défiler la page vers le haut', 'Défile vers le haut', 'Remonte un peu', "Peux-tu faire défiler la page vers le haut s'il te plaît ?", 'scrolle en haut', 'monte'],
    down: ['Descends', 'Fais défiler vers le bas', 'Descends un peu plus bas', 'Faites défiler la page vers le bas', 'Est-ce que tu peux descendre la page'],
    top: ['Va tout en haut', 'Va en haut de la page', 'remonte tout en haut', 'Retourne au début de la page'],
    bottom: ['Va en bas de la page', 'Descends tout en bas', 'Va à la fin de la page'],
    click: ['Clique', 'Clique dessus'],
    context: ['Clic droit', 'Fais un clic droit'],
    back: ['Retour', 'Reviens en arrière', 'Retourne à la page précédente', 'Va en arrière'],
    forward: ['Va en avant', 'Avance'],
    reload: ['Recharge la page', 'Actualise la page', 'rafraîchis la page'],
    'zoom in': ['Zoome', 'Zoom avant', 'Agrandis la page'],
    'zoom out': ['Dézoome', 'Zoom arrière'],
    'zoom reset': ['Réinitialise le zoom', 'zoom normal'],
    'zoom 150': ['Zoome à 150 %', 'Mets le zoom à 150 pour cent'],
    screenshot: ["Fais une capture d'écran", "Prends une capture d'écran"],
    none: ['Ne clique pas', 'Ne descends pas', 'en haut', 'Suivant', 'Page précédente', 'Actualiser'],
  },
  es: {
    up: ['Desplázate hacia arriba', 'Sube', '¿Puedes subir la página?', 'Desplaza la página hacia arriba', 'Haz scroll hacia arriba', 'sube un poco más'],
    down: ['Baja', 'Baja un poco', 'Desplázate hacia abajo por favor', '¿Puedes desplazarte hacia abajo?'],
    top: ['Ve al principio de la página', 'Sube hasta arriba', 'sube al inicio'],
    bottom: ['Ve al final de la página', 'Baja hasta abajo', 'Baja al final'],
    click: ['Haz clic', 'Clic', 'Haz clic ahí'],
    context: ['Clic derecho', 'Haz clic derecho'],
    back: ['Atrás', 'Vuelve atrás', 'Ve atrás', 'Vuelve a la página anterior'],
    forward: ['Ve adelante', 'avanza'],
    reload: ['Recarga la página', 'Actualiza la página', 'recargar'],
    'zoom in': ['Acerca', 'Aumenta el zoom', 'Amplía la página'],
    'zoom out': ['Aleja', 'Reduce el zoom'],
    'zoom reset': ['Restablece el zoom'],
    'zoom 150': ['Pon el zoom al 150%', 'Zoom al 150 por ciento'],
    screenshot: ['Haz una captura de pantalla', 'Toma una captura de pantalla', 'Captura de pantalla'],
    none: ['No hagas clic', 'Ve al inicio', 'arriba', 'no bajes', 'Actualizar', 'Adelante'],
  },
  it: {
    up: ["Scorri verso l'alto", 'Scorri in alto', 'Sali', 'Puoi scorrere la pagina verso l’alto?', 'Scorri la pagina in su'],
    down: ['Scorri verso il basso', 'Scendi', 'Scorri in basso per favore', 'scorri giù', "Scendi un po'"],
    top: ["Vai all'inizio della pagina", 'Torna in cima', 'Vai in cima alla pagina'],
    bottom: ['Vai in fondo alla pagina', 'Scorri fino in fondo', 'Vai alla fine della pagina'],
    click: ['Clicca', 'Fai clic', 'Cliccalo'],
    context: ['Clic destro', 'Clicca con il tasto destro'],
    back: ['Indietro', 'Torna indietro', 'Vai indietro', 'Torna alla pagina precedente'],
    forward: ['Vai avanti'],
    reload: ['Ricarica la pagina', 'Aggiorna la pagina', 'ricarica'],
    'zoom in': ['Ingrandisci la pagina', 'Aumenta lo zoom', 'Fai zoom'],
    'zoom out': ['Riduci lo zoom', 'Rimpicciolisci la pagina'],
    'zoom reset': ['Ripristina lo zoom'],
    'zoom 150': ['Imposta lo zoom al 150%', 'Zoom al 150 per cento'],
    screenshot: ['Fai uno screenshot', 'Cattura lo schermo', 'Fai una schermata'],
    none: ['Non cliccare', 'Non scorrere', 'Avanti', 'Aggiorna', 'in alto'],
  },
};

test('whole browsing commands work in the spoken language and nothing else authorizes an action', () => {
  for (const [language, actions] of Object.entries(commands)) {
    for (const [action, texts] of Object.entries(actions)) {
      for (const text of texts) assert.equal(spokenAction(text, language), action === 'none' ? null : action, language + ': ' + text);
    }
  }
  assert.equal(spokenAction('yukarı kaydır', 'de'), null);
  assert.equal(spokenAction('yukarı kaydır', 'en'), null);
  assert.equal(spokenAction('Scroll up', 'pl'), null);
  assert.equal(spokenAction('tıkla', undefined), null);
});

test('common TinyASR spellings still scroll and zoom', () => {
  for (const [language, text, action] of [
    ['tr', 'Aşığı kaydır.', 'down'], ['tr', "Zoom'u %150'ye ayarla.", 'zoom 150'], ['tr', 'Yüzde yüz elli yakınlaştır.', 'zoom 150'],
    ['tr', 'Zomu yüzde yetmiş beş yap', 'zoom 75'], ['de', 'Unterscrollen.', 'down'], ['de', 'Zum auf 150%.', 'zoom 150'],
    ['fr', 'Des fils vers le haut.', 'up'], ['es', 'Restablece el zon.', 'zoom reset'], ['it', 'Mai alla fine della pagina.', 'bottom'],
  ]) assert.equal(spokenAction(text, language), action, text);
});

const item = (name, extra) => ({ id: name + (extra?.id || ''), name, kind: 'nav', canOpen: true, ...extra });
const page = [item('Home'), item('My Network'), item('Messaging'), item('Ayarlar'), item('Özellikler'), item('Kitaplık'),
  item('Einstellungen'), item('Réseau'), item('Mi red'), item('Notifiche'), item('Löschen', { kind: 'button' }), item('Gönder', { kind: 'button' })];
const find = (text, language) => {
  const target = spokenTarget(text, language);
  return target?.names.flatMap(name => matchControls('highlight ' + name, page).matches)[0]?.name;
};

test('click and open requests name the control, whatever surrounds it', () => {
  for (const [language, text, name] of [
    ['tr', 'Messaging e tikla', 'Messaging'], ['tr', 'Messaging’e tıkla', 'Messaging'], ['tr', 'Messaging e tıklar mısın?', 'Messaging'],
    ['tr', 'Messaginge tıkla lütfen', 'Messaging'], ['tr', 'Messaging üzerine tıkla', 'Messaging'], ['tr', 'Ayarlara tıkla', 'Ayarlar'],
    ['tr', 'Ayarlar düğmesine bas', 'Ayarlar'], ['tr', 'ozelliklere tikla', 'Özellikler'], ['tr', 'Kitaplığa git', 'Kitaplık'],
    ['tr', 'Messaging i aç', 'Messaging'], ['tr', 'Gonder butonuna tıkla', 'Gönder'],
    ['de', 'Klick bitte auf Messaging', 'Messaging'], ['de', 'Kannst du die Einstellungen öffnen?', 'Einstellungen'], ['de', 'Klicke auf den Button Löschen', 'Löschen'],
    ['fr', 'Clique sur l’onglet Réseau', 'Réseau'], ['fr', 'Peux-tu cliquer sur reseau ?', 'Réseau'],
    ['es', 'Haz clic en Mi red', 'Mi red'], ['es', 'Abre Messaging por favor', 'Messaging'],
    ['it', 'Clicca su Messaging', 'Messaging'], ['it', 'Apri le notifiche', 'Notifiche'],
  ]) assert.equal(find(text, language), name, text);
  for (const [language, text] of [['de', 'Klicke nicht auf Löschen'], ['de', 'Nicht auf Löschen klicken'], ['fr', 'Ne clique pas sur Réseau'],
    ['es', 'No hagas clic en Mi red'], ['it', 'Non cliccare su Notifiche'], ['tr', 'Ayarlara tıklama'], ['tr', 'tıkla'], ['en', 'Messaging e tikla']]) {
    assert.equal(find(text, language), undefined, text);
  }
});

test('only a unique eligible link can open, and a close spelling can only highlight', () => {
  const open = (text, language, entries = page) => uniqueLink(spokenTarget(text, language).names, entries)?.name;
  assert.equal(open("Messaging'i aç", 'tr'), 'Messaging');
  assert.equal(open('Öffne die Einstellungen', 'de'), 'Einstellungen');
  assert.equal(open('Gönder aç', 'tr'), undefined, 'Buttons never open');
  assert.equal(open('Öffne Messaging', 'de', [...page, item('Messaging', { id: 2 })]), undefined);
  assert.equal(open('Öffne Messaging', 'de', [item('Messaging', { canOpen: false })]), undefined);

  const near = (text, language, entries = page) => nearControl(spokenTarget(text, language).names, entries);
  for (const text of ["Mesai'ye tıkla.", "Mesaiing'e tıkla.", "Mesaling'e tıkla."]) {
    const match = near(text, 'tr');
    assert.equal(match?.name, 'Messaging', text);
    assert.equal(match.possible, true);
  }
  assert.equal(near('Klicke auf Messer ging.', 'de')?.name, 'Messaging');
  assert.equal(near('Klicke auf Rezepte', 'de'), null);
  assert.equal(near('Haz clic en No', 'es'), null);
  // Two different labels are equally close, so Tiny doesn't guess.
  assert.equal(near('Klicke auf Messer', 'de', [item('Messen'), item('Messes')]), null);
});
