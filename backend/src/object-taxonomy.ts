const taxonomy = {
  jacket: ['apparel', 'veste', 'vestes', 'blouson', 'blousons', 'jacket', 'jackets'],
  coat: ['apparel', 'manteau', 'manteaux', 'coat', 'coats'],
  shirt: ['apparel', 'chemise', 'chemises', 'shirt', 'shirts', 't shirt', 'tee shirt'],
  sneaker: ['footwear', 'basket', 'baskets', 'baskets de sport', 'chaussures de sport', 'sneaker', 'sneakers', 'trainer', 'trainers'],
  boot: ['footwear', 'botte', 'bottes', 'bottine', 'bottines', 'boot', 'boots'],
  shoe: ['footwear', 'chaussure', 'chaussures', 'shoe', 'shoes'],
  backpack: ['bag', 'sac à dos', 'sacs à dos', 'backpack', 'backpacks', 'rucksack'],
  laptop_sleeve: ['bag', 'housse ordinateur', 'housse d ordinateur', 'sacoche ordinateur', 'laptop sleeve', 'laptop bag'],
  bag: ['bag', 'sacoche', 'sacoches', 'sac', 'sacs', 'bag', 'bags'],
  phone: ['electronics', 'téléphone', 'téléphones', 'smartphone', 'phone', 'phones'],
  earbuds: ['electronics', 'écouteurs', 'earbuds', 'earphones'],
  charging_case: ['electronics', 'boîtier de charge', 'étui de charge', 'charging case'],
  keyring: ['keys', 'trousseau', 'trousseaux', 'clés', 'clef', 'clefs', 'keys', 'keyring', 'key ring'],
  access_badge: ['keys', 'badge accès', 'badge d accès', 'badge', 'access card', 'keycard'],
  bottle: ['bottle', 'gourde', 'gourdes', 'bouteille', 'bouteilles', 'water bottle', 'bottle', 'bottles'],
  umbrella: ['umbrella', 'parapluie', 'parapluies', 'umbrella', 'umbrellas'],
  notebook: ['stationery', 'carnet', 'carnets', 'cahier', 'notebook', 'notebooks'],
  wallet: ['personal_accessory', 'portefeuille', 'portefeuilles', 'porte monnaie', 'wallet', 'wallets'],
  glasses: ['personal_accessory', 'lunettes', 'lunettes de soleil', 'eyeglasses', 'sunglasses', 'glasses'],
} as const;

export type ObjectSubtype = keyof typeof taxonomy;
export const objectSubtypes = Object.keys(taxonomy) as ObjectSubtype[];
export const observabilityValues = ['clear', 'partial', 'multiple', 'unclear'] as const;
export type Observability = typeof observabilityValues[number];

export const normalizeObjectText = (text: string) => text.normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '')
  .replace(/\S+/g, token => /@|https?:\/\/|www\./.test(token) ? ' ' : token)
  .replace(/[^a-z0-9]+/g, ' ').trim();

const aliases = new Map<string, ObjectSubtype>();
for (const subtype of objectSubtypes) {
  for (const alias of taxonomy[subtype].slice(1)) aliases.set(normalizeObjectText(alias), subtype);
}
const maxWords = Math.max(...[...aliases.keys()].map(alias => alias.split(' ').length));
const ambiguousTitle = /\b(?:pas|sans|sauf|not|without|peut etre|maybe|probablement|perhaps)\b/;

function singleSubtype(normal: string) {
  const words = normal.split(' ');
  const ambiguousBasket = /^baskets?$/.test(normal) || /\b(?:woven|wicker|laundry|storage|picnic|shopping)\b/.test(normal);
  let subtype: ObjectSubtype | undefined;
  for (let index = 0; index < words.length;) {
    let length = Math.min(maxWords, words.length - index);
    for (; length > 0; length--) {
      const phrase = words.slice(index, index + length).join(' ');
      const found = ambiguousBasket && /^baskets?$/.test(phrase) ? undefined : aliases.get(phrase);
      if (!found) continue;
      if (subtype && subtype !== found) return undefined;
      subtype = found;
      break;
    }
    index += Math.max(1, length);
  }
  return subtype;
}

// Keep closely related or easily confused types eligible. A device, its case, and its bag can occur in the same scene.
const distinctFamilies = new Set([
  'apparel:footwear', 'apparel:electronics', 'apparel:keys', 'apparel:bottle', 'apparel:umbrella',
  'footwear:electronics', 'footwear:keys', 'footwear:bag', 'footwear:bottle', 'footwear:umbrella', 'footwear:stationery',
  'bottle:electronics', 'bottle:keys', 'bottle:stationery', 'bottle:umbrella',
  'electronics:umbrella', 'keys:umbrella', 'stationery:umbrella',
].map(pair => pair.split(':').sort().join(':')));

function incompatible(a?: ObjectSubtype, b?: ObjectSubtype) {
  return !!a && !!b && distinctFamilies.has([taxonomy[a][0], taxonomy[b][0]].sort().join(':'));
}

export type ObjectAssessment = ReturnType<typeof assessObject>;

export function assessObject(title: string, description = '', visual?: {
  objectSubtype?: ObjectSubtype | null; observability?: Observability;
}) {
  const titleText = normalizeObjectText(title);
  const descriptionText = normalizeObjectText(description);
  const titleSubtype = ambiguousTitle.test(titleText) ? undefined : singleSubtype(titleText);
  const descriptionSubtype = ambiguousTitle.test(descriptionText) ? undefined : singleSubtype(descriptionText);
  const text = titleSubtype && !incompatible(titleSubtype, descriptionSubtype) ? titleSubtype : undefined;
  const photo = visual?.observability === 'clear' ? visual.objectSubtype ?? undefined : undefined;
  return { text, photo, conflict: incompatible(text, photo), supported: !!text && !!photo && taxonomy[text][0] === taxonomy[photo][0] };
}

export function incompatibleObjects(left?: ObjectAssessment, right?: ObjectAssessment) {
  if (!left || !right) return false;
  // Two disagreeing photo predictions are insufficient on their own. Require corroboration on at least one side.
  return (left.supported || right.supported) && incompatible(left.photo, right.photo);
}
