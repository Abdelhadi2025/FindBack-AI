// Hand annotations of publicly documented photographs. Some scenarios mask attributes
// to model occlusion or unknown extraction. No values are multimodal API predictions.
const commons = 'https://commons.wikimedia.org/wiki/File:';
const photo = (file, identity, attributes) => ({ url: commons + file, identity, attributes });
const fields = (category, objectSubtype, colors, material, shape, features, brand = null) =>
  ({ category, objectSubtype, observability: 'clear', colors, material, shape, features, brand, patterns: ['solid'] });
const sources = {
  nokiaFront: photo('Nokia_3310_grey_front.jpg', 'nokia3310', fields('electronics', 'phone', ['gray'], 'plastic', 'rectangular', ['button'])),
  nokiaBack: photo('Nokia_3310_grey_back.jpg', 'nokia3310', fields('electronics', 'phone', ['gray'], 'plastic', 'oval', null)),
  nokiaDecoy: photo('Nokia.3330.jpg', 'nokia3330', fields('electronics', 'phone', ['gray', 'blue'], 'plastic', 'rectangular', ['button'])),
  eastpak: photo('Eastpak_Sugarbush_backpack_black.jpg', 'eastpakSugarbush', fields('bag', 'backpack', ['black', 'beige'], 'fabric', 'irregular', ['patch', 'zipper'], 'eastpak')),
  jansport: photo('Jansport_Backpack_1_2019-03-07.jpg', 'jansportOpen', fields('bag', 'backpack', ['black', 'blue'], 'fabric', 'irregular', ['strap', 'zipper'])),
  qwstion: photo('02-QWSTION-ZIP-PACK-LIMESTONE-FRONT.jpg', 'qwstionZip', fields('bag', 'bag', ['beige'], 'fabric', 'rectangular', ['handle', 'zipper'])),
  iphoneFront: photo('Apple_iPhone_2G_8GB_(02).jpg', 'iphone2gSeries', fields('electronics', 'phone', ['black'], null, 'rectangular', ['button'])),
  iphoneBack: photo('Apple_iPhone_2G_8GB_(11).jpg', 'iphone2gSeries', fields('electronics', 'phone', ['silver', 'black'], 'metal', 'rectangular', null, 'apple')),
  iphoneDecoy: photo('IPhone_4_Black.jpg', 'iphone4', fields('electronics', 'phone', ['black', 'silver'], null, 'rectangular', null, 'apple')),
  gbaFront: photo('Game_Boy_Advance_negra_2026.jpg', 'gba2026Series', fields('electronics', null, ['black', 'gray'], 'plastic', 'irregular', ['button'])),
  gbaSide: photo('Game_Boy_Advance_negra_2026_(2).jpg', 'gba2026Series', fields('electronics', null, ['black'], 'plastic', 'irregular', null)),
  gbaDecoy: photo('Nintendo-Game-Boy-Advance-Black-FL.jpg', 'gbaEvanAmos', fields('electronics', null, ['black', 'gray'], 'plastic', 'irregular', ['button'])),
};

function item(title, photoId, cosine, expected = false, days = 0, hidden = []) {
  const picture = sources[photoId];
  const visual = picture && { ...picture.attributes };
  for (const field of hidden) visual[field] = null;
  return { title, cosine, expected, days, visual, photoId, hidden };
}
const sample = (id, identity, source, candidates) => ({ id, identity, source, candidates });

export const dataset = {
  sources,
  validation: [
    sample('nokia-alternate', 'nokia3310', item('Téléphone gris Nokia', 'nokiaFront', 1), [
      item('Grey Nokia phone', 'nokiaBack', .83, true, 1),
      item('Téléphone Nokia gris', 'nokiaDecoy', .80, false, 1, ['material', 'colors']),
      item('Vieil appareil du hall', null, .54),
    ]),
    sample('nokia-unpictured', 'nokia3310', item('Téléphone Nokia près du hall', 'nokiaBack', 1), [
      item('Grey Nokia found by entrance', null, .79, true, 2),
      item('Nokia gris', 'nokiaDecoy', .69, false, 0, ['material']),
      item('Telephone de secours', null, .55),
    ]),
    sample('eastpak-unpictured', 'eastpakSugarbush', item('Sac à dos Eastpak noir avec patch', 'eastpak', 1), [
      item('Sac Eastpak avec patch', null, .78, true, 2),
      item('Sac noir', 'jansport', .74, false, 0, ['features', 'material']),
      item('Tote bag', 'qwstion', .63, false, 0),
    ]),
    sample('eastpak-no-match', 'eastpakSugarbush', item('Sac Eastpak noir', 'eastpak', 1), [
      item('Sac à dos noir et bleu', 'jansport', .84, false, 0, ['material', 'features']),
      item('Sac beige', 'qwstion', .66, false, 1),
      item('Sac trouvé sans photo', null, .58, false, 0),
    ]),
  ],
  test: [
    sample('iphone-alternate', 'iphone2gSeries', item('Téléphone Apple noir argent', 'iphoneBack', 1), [
      item('Original iPhone in box', 'iphoneFront', .85, true, 1),
      item('iPhone noir', 'iphoneDecoy', .76, false, 0, ['brand']),
      item('Téléphone noir', null, .61, false, 0),
    ]),
    sample('gba-alternate', 'gba2026Series', item('Console Game Boy Advance noire', 'gbaFront', 1), [
      item('Black handheld, rear view', 'gbaSide', .86, true, 1),
      item('Game Boy Advance noire', 'gbaDecoy', .79, false, 1, ['material', 'colors']),
      item('Console gris foncé', null, .58, false, 0),
    ]),
    sample('gba-unpictured', 'gba2026Series', item('Console Game Boy trouvée au foyer', 'gbaSide', 1), [
      item('Console noire au foyer', null, .75, true, 2),
      item('Black Game Boy', 'gbaDecoy', .69, false, 0),
      item('Console', null, .52, false, 1),
    ]),
    sample('gba-no-match', 'gba2026Series', item('Console portable noire', 'gbaFront', 1), [
      item('Game Boy Advance noire', 'gbaDecoy', .85, false, 0, ['material']),
      item('Console noire du hall', null, .62, false, 0),
      item('Téléphone noir brillant', 'iphoneDecoy', .59, false, 0),
    ]),
  ],
};
