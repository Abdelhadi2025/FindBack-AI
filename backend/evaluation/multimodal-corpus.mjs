// Deterministic annotations. These rows describe hypothetical views, not provider outputs.
// Candidate tuple: [title, view, text cosine, relevance, days, alternate campus zone].
const view = (objectSubtype, category, color, material, shape, feature, observability = 'clear') => ({
  objectSubtype, observability, category, colors: color.split('+'), material, shape,
  brand: null, patterns: null, features: feature ? feature.split('+') : null,
});
const blueBag = view('backpack', 'bag', 'blue', 'fabric', 'rectangular', 'strap+zipper');
const redBottle = view('bottle', 'bottle', 'red', 'metal', 'cylindrical', 'handle');
const silverKeys = view('keyring', 'keys', 'silver', 'metal', 'irregular', 'strap');
const blackUmbrella = view('umbrella', 'umbrella', 'black', 'fabric', 'irregular', 'handle');
const blackNotebook = view('notebook', 'stationery', 'black', 'paper', 'rectangular', 'sticker');
const grayPhone = view('phone', 'electronics', 'gray', 'glass', 'rectangular', 'button+scratched');
const navySleeve = view('laptop_sleeve', 'bag', 'blue', 'fabric', 'rectangular', 'zipper');
const whiteBuds = view('earbuds', 'electronics', 'white', 'plastic', 'oval', 'button');
const brownWallet = view('wallet', null, 'brown', 'leather', 'rectangular', 'zipper');
const whiteShoes = view('sneaker', 'sports', 'white+silver', 'fabric', 'irregular', null);
const purpleGlasses = view('glasses', null, 'purple', 'plastic', 'oval', 'scratched');
const tanCoat = view('coat', 'clothing', 'beige', 'fabric', 'irregular', 'button');

export const validation = [
  ['blue-campus-backpack', 'Sac à dos bleu à deux fermetures', blueBag, [
    ['Blue backpack with narrow strap', { ...blueBag, shape: null, features: ['strap'] }, .79, true, 3, true],
    ['Blue backpack with carry handle', { ...blueBag, features: ['handle'], material: 'leather' }, .86, false, 0],
    ['Sac à dos bleu', view('sneaker', 'sports', 'blue', 'fabric', 'rectangular', 'strap'), .69, false, 0],
  ]],
  ['red-bottle', 'Gourde rouge avec poignée', redBottle, [
    ['Red metal water bottle', { ...redBottle, colors: ['red', 'silver'], features: null }, .77, true, 2],
    ['Red water bottle with rubber handle', { ...redBottle, material: 'rubber' }, .79, false, 0],
    ['Bouteille rouge', view('phone', 'electronics', 'red', 'glass', 'rectangular', 'button'), .69, false, 0],
  ]],
  ['silver-keys', 'Trousseau de clés avec lanière', silverKeys, [
    ['Silver keys on a fabric loop', { ...silverKeys, shape: null, colors: ['silver', 'black'] }, .73, true, 5],
    ['Silver keyring with sticker', { ...silverKeys, features: ['sticker'] }, .77, false, 0],
    ['Clés couleur argent', { ...silverKeys, objectSubtype: 'umbrella' }, .64, false, 0],
  ]],
  ['black-umbrella', 'Parapluie noir', blackUmbrella, [
    ['Black umbrella with a curved handle', { ...blackUmbrella, observability: 'partial', shape: 'cylindrical' }, .72, true, 6, true],
    ['Parapluie noir sans poignée', { ...blackUmbrella, material: 'plastic', features: ['strap'] }, .80, false, 0],
    ['Parapluie photo sombre', null, .52, false, 0],
  ]],
  ['black-notebook', 'Carnet noir avec autocollant', blackNotebook, [
    ['Black notebook', { ...blackNotebook, observability: 'partial', features: null }, .74, true, 3],
    ['Black planner with a zipper', { ...blackNotebook, material: 'fabric', features: ['zipper'] }, .77, false, 0],
    ['Carnet noir', { ...blackNotebook, objectSubtype: 'bottle', shape: 'cylindrical' }, .68, false, 0],
  ]],
  ['no-photo-keys', 'Trousseau de clés à l’entrée', null, [
    ['Lost-property keyring found by entrance', null, .59, true, 7],
    ['Clés porte-cartes', null, .53, false, 0],
    ['Carte badge grise', null, .47, false, 0],
  ]],
  ['ambiguous-phone', 'Téléphone gris rayé', grayPhone, [
    ['Smartphone gris', { ...grayPhone, observability: 'partial', objectSubtype: 'notebook', shape: 'oval' }, .75, true, 4],
    ['Téléphone gris en plastique', { ...grayPhone, material: 'plastic', features: ['button'] }, .72, false, 0],
    ['Téléphone gris', view('shoe', 'sports', 'gray', 'fabric', 'irregular', null), .70, false, 0],
  ]],
  ['unpictured-umbrella', 'Parapluie pliant oublié', null, [
    ['Folding umbrella', { ...blackUmbrella, features: null }, .62, true, 5, true],
    ['Objet noir plié', null, .52, false, 0],
    ['Parapluie trouvé', { ...blackUmbrella, objectSubtype: 'bottle' }, .54, false, 0],
  ]],
  ['no-match-backpack', 'Sac à dos bleu à deux fermetures', blueBag, [
    ['Blue backpack', { ...blueBag, features: ['handle'], material: 'leather' }, .58, false, 0],
    ['Sac à dos bleu', null, .53, false, 0],
    ['Sac à dos bleu', view('bottle', 'bottle', 'blue', 'plastic', 'cylindrical', null), .66, false, 0],
  ]],
  ['no-match-notebook', 'Carnet noir autocollant', blackNotebook, [
    ['Carnet noir', { ...blackNotebook, objectSubtype: 'bottle' }, .68, false, 0],
    ['Petit carnet', null, .51, false, 0],
    ['Carnet noir avec fermeture', { ...blackNotebook, material: 'fabric', features: ['zipper'] }, .60, false, 0],
  ]],
];

export const test = [
  ['sleeve-side-view', 'Housse d’ordinateur bleue', navySleeve, [
    ['Blue laptop sleeve found', { ...navySleeve, shape: null, colors: ['blue', 'gray'] }, .77, true, 3],
    ['Sacoche avec poignée', { ...navySleeve, material: 'leather', features: ['handle'] }, .81, false, 0],
    ['Housse d’ordinateur', { ...whiteShoes, colors: ['blue'] }, .68, false, 0],
  ]],
  ['earbuds-case-context', 'Écouteurs blancs', whiteBuds, [
    ['White earbuds in a charging case', { ...whiteBuds, objectSubtype: 'charging_case', shape: null }, .76, true, 5, true],
    ['Écouteurs blancs à câble', { ...whiteBuds, features: ['strap'], shape: 'irregular' }, .83, false, 0],
    ['Écouteurs blancs', { ...whiteShoes, colors: ['white'] }, .67, false, 0],
  ]],
  ['brown-wallet-view', 'Portefeuille en cuir marron', brownWallet, [
    ['Brown leather wallet', { ...brownWallet, observability: 'partial', features: null }, .78, true, 3],
    ['Porte-monnaie marron', { ...brownWallet, material: 'fabric', features: ['button'] }, .80, false, 0],
    ['Petite pochette', null, .51, false, 0],
  ]],
  ['white-sneakers', 'Baskets blanches et argentées', whiteShoes, [
    ['White trainers with silver detail', { ...whiteShoes, colors: ['white'], observability: 'partial' }, .75, true, 4],
    ['White running shoes', { ...whiteShoes, material: 'rubber', features: ['strap'] }, .77, false, 0],
    ['Baskets blanches', view('jacket', 'clothing', 'white+silver', 'fabric', 'irregular', 'zipper'), .66, false, 0],
  ]],
  ['purple-glasses', 'Lunettes violettes rayées', purpleGlasses, [
    ['Purple eyeglasses with a scratch', { ...purpleGlasses, colors: ['purple', 'black'] }, .75, true, 2],
    ['Lunettes violettes', { ...purpleGlasses, material: 'metal', features: ['strap'] }, .80, false, 0],
    ['Petites lunettes', null, .52, false, 0],
  ]],
  ['coat-back-view', 'Manteau beige à boutons', tanCoat, [
    ['Beige coat', { ...tanCoat, objectSubtype: 'jacket', observability: 'partial', features: null }, .74, true, 6],
    ['Manteau beige avec fermeture éclair', { ...tanCoat, features: ['zipper'] }, .76, false, 0],
    ['Manteau beige', { ...whiteShoes, objectSubtype: 'boot', colors: ['beige'] }, .66, false, 0],
  ]],
  ['no-photo-wallet', 'Portefeuille égaré au foyer', null, [
    ['Wallet found in common room', null, .60, true, 7, true],
    ['Objet brun au foyer', null, .52, false, 0],
    ['Porte-monnaie du hall', null, .55, false, 0],
  ]],
  ['no-photo-electronics', 'Écouteurs oubliés à la bibliothèque', whiteBuds, [
    ['Found earbuds in library', null, .63, true, 3],
    ['Boîtier blanc', null, .56, false, 0],
    ['Écouteurs blancs', { ...whiteBuds, objectSubtype: 'boot' }, .64, false, 0],
  ]],
  ['no-match-tan-coat', 'Manteau beige à boutons', tanCoat, [
    ['Coat beige', { ...whiteShoes, objectSubtype: 'boot', colors: ['beige'] }, .67, false, 0],
    ['Manteau beige', { ...tanCoat, material: 'leather', shape: 'rectangular', features: ['zipper'] }, .64, false, 0],
    ['Objet beige', null, .51, false, 0],
  ]],
  ['no-match-glasses', 'Lunettes violettes rayées', purpleGlasses, [
    ['Lunettes de soleil violettes', { ...purpleGlasses, material: 'metal', features: ['strap'] }, .63, false, 0],
    ['Lunettes au foyer', null, .55, false, 0],
    ['Lunettes et accessoires', null, .51, false, 0],
  ]],
];
