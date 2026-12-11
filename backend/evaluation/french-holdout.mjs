const date = '2026-03-16';
const campus = { latitude: 43.61714, longitude: 7.06451 };
const adjacent = { latitude: 43.61517, longitude: 7.07151 };
const remote = { latitude: 43.927, longitude: 7.06451 };

// Each query is independent of the original calibration corpus.
const fixtures = [
  ['manteau', 'CLOTHING', 'Parka imperméable couleur moutarde', 'Veste de pluie à capuche avec une réparation en forme de carré sur le coude.',
    [
      ['vrai', 'CLOTHING', 'Blouson de pluie jaune ocre', 'Anorak à capuche portant une pièce carrée cousue au coude.', 'adjacent'],
      ['proche', 'CLOTHING', 'Parka jaune avec capuche', 'Manteau matelassé neuf avec doublure polaire et deux boutons en bois.'],
      ['autre', 'BAGS', 'Sac étanche jaune', 'Sac marin en toile imperméable avec fermeture roulée.'],
    ]],
  ['carte', 'DOCUMENTS', 'Carte étudiante dans un porte-carte transparent', 'Coin supérieur écorné et bordure turquoise.',
    [
      ['vrai', 'OTHER', 'Badge universitaire sous plastique clair', 'Carte du campus bordée de bleu-vert avec un coin abîmé.', 'adjacent'],
      ['proche', 'DOCUMENTS', 'Carte de bibliothèque bleue', 'Carte rigide sans étui, intacte, avec bande argentée.'],
      ['autre', 'KEYS', 'Badge d’accès rond turquoise', 'Puce ronde en plastique, attachée à un crochet.'],
    ]],
  ['chargeur', 'ELECTRONICS', 'Chargeur USB-C à deux ports', 'Bloc secteur violet avec une étoile blanche dessinée sur le côté.',
    [
      ['vrai', 'ELECTRONICS', 'Adaptateur électrique mauve double sortie', 'Prise murale avec deux connecteurs USB-C et un dessin d’étoile blanche.', 'remote'],
      ['proche', 'ELECTRONICS', 'Chargeur violet USB-C', 'Bloc secteur à sortie unique, sans marquage.'],
      ['autre', 'ELECTRONICS', 'Télécommande pour projecteur', 'Boîtier blanc à boutons noirs trouvé près de la prise.'],
    ]],
  ['parapluie', 'OTHER', 'Parapluie pliable à pois argentés', 'Modèle compact rouge avec manche recourbé et housse assortie.',
    [
      ['proche', 'OTHER', 'Parapluie rouge à pois', 'Grand modèle à manche droit avec pois blancs, sans étui.'],
      ['autre', 'CLOTHING', 'Bonnet rouge en laine', 'Bonnet uni avec revers et petite étiquette grise.'],
    ]],
  ['agenda', 'DOCUMENTS', 'Petit agenda vert sapin', 'Calendrier de poche avec une couverture imitation cuir et une tranche dorée.',
    [
      ['vrai', 'OTHER', 'Carnet calendrier vert foncé', 'Planning de poche avec couverture en simili cuir et bord des pages doré.', 'adjacent'],
      ['proche', 'DOCUMENTS', 'Agenda de poche vert', 'Agenda spirale à couverture cartonnée et tranche blanche.'],
      ['autre', 'BAGS', 'Pochette vert foncé', 'Petite trousse à fermeture dorée et doublure en coton.'],
    ]],
  ['gants', 'CLOTHING', 'Gants de vélo orange sans doigts', 'Paire avec paumes rembourrées et un motif noir en zigzag.',
    [
      ['vrai', 'CLOTHING', 'Mitaines cyclistes orange vif', 'Deux gants courts avec coussinets et bande noire en dents de scie.', 'adjacent'],
      ['proche', 'CLOTHING', 'Gants de jardin orange', 'Paire à doigts longs, paume mince en latex noir.'],
      ['date', 'CLOTHING', 'Gants de vélo orange sans doigts', 'Paire avec paumes rembourrées et un motif noir en zigzag.', 'earlier'],
    ]],
];

export function holdoutCases() {
  return fixtures.map(([id, category, title, description, candidates]) => ({
    id,
    source: { id: `${id}-perdu`, owner: 'source', type: 'LOST', status: 'ACTIVE', eventDate: date,
      location: campus, category, title, description },
    candidates: candidates.map(([label, category, title, description, context]) => ({
      id: `${id}-${label}`, expected: label === 'vrai', scenario: context ?? label, owner: label, type: 'FOUND',
      status: 'ACTIVE', eventDate: context === 'earlier' ? '2026-03-15' : date, category, title, description,
      location: context === 'remote' ? remote : context === 'adjacent' ? adjacent : campus,
    })),
  }));
}
