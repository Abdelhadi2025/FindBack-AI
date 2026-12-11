const campusDate = '2026-03-16';

export const cases = [
  {
    id: 'cles', title: 'Trousseau de clés avec ruban mauve',
    description: 'Trois clés et un petit badge rond sur un anneau, avec un ruban en tissu violet.',
    candidates: [
      ['vrai', 'paraphrase', 'Clés attachées à une lanière violette', 'Un anneau porte trois clés et une pastille d’accès ronde. Une bande mauve est nouée dessus.'],
      ['similaire', 'objet proche différent', 'Clé de voiture avec dragonne violette', 'Télécommande automobile noire avec une lanière mauve, sans badge ni autre clé.'],
      ['autre', 'sans rapport', 'Gourde bleue', 'Bouteille isotherme bleue avec un bouchon à vis.'],
      ['date', 'date incompatible', 'Trousseau de clés avec ruban mauve', 'Trois clés et un petit badge rond sur un anneau, avec un ruban en tissu violet.', { eventDate: '2026-03-15' }],
      ['loin', 'distance', 'Trousseau de clés avec ruban mauve', 'Trois clés et un petit badge rond sur un anneau, avec un ruban en tissu violet.', { distant: true }],
    ],
  },
  {
    id: 'ecouteurs', title: 'Écouteurs sans fil dans leur boîtier blanc',
    description: 'Paire d’oreillettes avec étui de recharge ovale, couvercle rayé sur le côté.',
    candidates: [
      ['vrai', 'paraphrase', 'Oreillettes Bluetooth et étui clair', 'Deux petits écouteurs avec une coque de charge blanche et arrondie, marquée d’une rayure latérale.'],
      ['similaire', 'objet proche différent', 'Boîtier blanc vide pour écouteurs', 'Étui de charge rectangulaire blanc, retrouvé sans oreillettes, extérieur sans rayure.'],
      ['autre', 'sans rapport', 'Cahier de travaux dirigés', 'Cahier quadrillé à spirale avec couverture rouge et quelques feuilles volantes.'],
      ['tard', 'grand écart de dates', 'Écouteurs sans fil dans leur boîtier blanc', 'Paire d’oreillettes avec étui de recharge ovale, couvercle rayé sur le côté.', { eventDate: '2026-04-20' }],
    ],
  },
  {
    id: 'sac', title: 'Sacoche grise pour ordinateur',
    description: 'Housse souple à bandoulière avec deux fermetures, adaptée à un portable de treize pouces.',
    candidates: [
      ['vrai', 'paraphrase', 'Pochette anthracite pour petit portable', 'Étui gris rembourré muni d’une sangle d’épaule et de deux tirettes zippées.'],
      ['similaire', 'objet proche différent', 'Sac à dos gris avec poche PC', 'Grand sac de randonnée à deux bretelles et sangles de compression.'],
      ['autre', 'sans rapport', 'Stylo-plume bordeaux', 'Stylo à plume avec capuchon rouge foncé posé sur un banc.'],
      ['loin', 'distance', 'Sacoche grise pour ordinateur', 'Housse souple à bandoulière avec deux fermetures, adaptée à un portable de treize pouces.', { distant: true }],
    ],
  },
  {
    id: 'montre', title: 'Montre de sport avec bracelet vert',
    description: 'Montre numérique rectangulaire et bracelet en silicone vert foncé. Écran fendu près du coin droit.',
    candidates: [
      ['vrai', 'paraphrase', 'Montre connectée à l’écran craquelé', 'Boîtier rectangulaire avec une fissure à droite, fixé sur un bracelet caoutchouc vert sombre.'],
      ['similaire', 'objet proche différent', 'Bracelet de montre vert', 'Sangle en silicone verte détachée, aucun écran ni montre.'],
      ['autre', 'sans rapport', 'Carnet de croquis A5', 'Bloc de dessin avec une couverture kraft et un élastique noir.'],
      ['meme-auteur', 'même auteur', 'Montre de sport avec bracelet vert', 'Montre numérique rectangulaire et bracelet en silicone vert foncé. Écran fendu près du coin droit.', { sameOwner: true }],
      ['fermee', 'annonce clôturée', 'Montre de sport avec bracelet vert', 'Montre numérique rectangulaire et bracelet en silicone vert foncé. Écran fendu près du coin droit.', { closed: true }],
    ],
  },
  {
    id: 'echarpe', title: 'Écharpe à carreaux en laine',
    description: 'Écharpe longue avec un motif écossais orange et noir et des franges aux extrémités.',
    candidates: [
      ['similaire', 'objet proche différent', 'Écharpe noire unie en maille', 'Tube court en coton sans motifs, sans franges.'],
      ['autre', 'sans rapport', 'Casque audio pliable', 'Casque filaire avec coussinets noirs et adaptateur.'],
      ['autre2', 'sans rapport', 'Calculatrice scientifique', 'Calculatrice grise avec cache de protection coulissant.'],
    ],
  },
];

const campus = { latitude: 43.61714, longitude: 7.06451 };
const nearby = { latitude: 43.61517, longitude: 7.07151 };

export function evaluationCases() {
  return cases.map(({ id, title, description, candidates }) => ({
    id,
    source: { id: `${id}-perdu`, owner: 'source', type: 'LOST', status: 'ACTIVE', eventDate: campusDate, location: campus, title, description },
    candidates: candidates.map(([label, scenario, title, description, options = {}]) => ({
      id: `${id}-${label}`, expected: label === 'vrai', scenario, title, description,
      owner: options.sameOwner ? 'source' : `${label}-author`, type: 'FOUND', status: options.closed ? 'CLOSED' : 'ACTIVE',
      eventDate: options.eventDate ?? campusDate,
      // The remote point is a synthetic offset used only to exercise distance decay.
      location: options.distant ? { latitude: campus.latitude + 6, longitude: campus.longitude } : nearby,
    })),
  }));
}
