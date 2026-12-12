# FindBack AI — Midnight Violet

## Identité

Deux trajectoires convergent vers un losange au centre du symbole FindBack. Il relie la navigation, la favicon, l’écran d’authentification et l’atelier de rapprochement. L’atelier compare deux exemples fictifs et expose les critères du résultat. Il reste autonome, sans données personnelles ni appels réseau.

## Fondations

| Jeton CSS | Valeur | Usage |
|---|---|---|
| `--canvas` | `#050507` | Noir obsidienne pour le fond général |
| `--navy` | `#080F24` | Bleu nuit pour les surfaces illustrées |
| `--deep-violet` | `#241044` | Violet profond pour les fonds de marque et les panneaux |
| `--accent` | `#8B5CF6` | Violet électrique pour les accents et l’illumination |
| `--lavender` | `#C4B5FD` | Lavande pour les liens, le focus et les actions principales |
| `--ink` | `#F8FAFC` | Blanc perle pour le texte principal |
| `--muted` | `#94A3B8` | Texte secondaire sur fond sombre |
| `--surface` | `#0E101C` | Cartes et panneaux fonctionnels |
| `--success`, `--danger` | `#34D399`, `#FDA4AF` | Statuts et erreurs uniquement |

### Types de signalement prévus pour Mission 3

| Libellé | Jetons texte / fond | Contraste WCAG |
|---|---|---|
| Objet perdu (`LOST`) | `--lost-ink` `#C4B5FD` / `--lost-surface` `#241044` | 9,23:1 |
| Objet trouvé (`FOUND`) | `--found-ink` `#6EE7B7` / `--found-surface` `#103328` | 9,03:1 |

Afficher le libellé complet. Ces couleurs distinguent les types de signalement. Les états de succès et d’erreur conservent leurs propres jetons.

Inter est servi localement en WOFF2 variable avec une police système de secours et la licence OFL fournie. L’échelle des espacements part de 4 px. Les rayons des contrôles, cartes et surfaces illustrées sont définis séparément. Les cartes ordinaires privilégient des fonds unis et des bordures translucides. Les dégradés radiaux et le grain SVG local sont réservés aux zones éditoriales et d’authentification.

## Conventions de composants

- Utiliser `fb-brand` pour le lien de marque et `fb-icon` pour les pictogrammes. Les SVG décoratifs sont masqués aux lecteurs d’écran. Un contrôle composé uniquement d’une icône reçoit un nom accessible sur le bouton.
- Utiliser `.button.primary` pour l’action principale et `.button.secondary` pour les autres actions. Les éléments qui changent de page sont des liens. Les actions locales utilisent des boutons.
- Utiliser `.wrap` pour la largeur de lecture commune et `.panel` pour les surfaces de contenu. La navigation de l’espace personnel devient horizontale sur mobile, avec les mêmes libellés et la même indication de page courante.
- Conserver un libellé visible au-dessus de chaque champ. Associer aide et erreur avec `aria-describedby` et signaler les erreurs avec `aria-invalid`. La visibilité du mot de passe est un contrôle local du champ.
- Accompagner les états et erreurs d’un texte explicite. Pour les fonctionnalités indisponibles, afficher un état vide sans bouton inactif ni données simulées présentées comme réelles.
- Les contrôles conservent un contour de focus visible et le lien d’évitement précède la navigation. Les transitions courtes portent sur les couleurs, les bordures et les transformations. Les entrées au défilement utilisent une animation liée à la visibilité lorsque le navigateur la prend en charge. Le mouvement orbital s’arrête après son entrée. L’éclairage suit légèrement le pointeur sur ordinateur et reste fixe sur écran tactile ou en mode de mouvement réduit.
- Dans une démonstration, utiliser des boutons natifs avec l’état `aria-pressed`. Un résultat mis à jour peut être annoncé avec une région de statut. Conserver un libellé visible « Démonstration » et la mention de données fictives.

Les couleurs de texte et d’action visent WCAG AA. Vérifier également l’ordre de tabulation, les états d’erreur et les débordements horizontaux lors de l’ajout d’un composant.

## Mission 8 — Instrument de nuit

La refonte conserve les valeurs Midnight Violet ci-dessus et la seule police Inter. Elle ajoute une hiérarchie de surfaces, une échelle typographique et des composants communs. L’interface doit évoquer un instrument de précision nocturne : sobre, dense en information et lisible.

### Organisation des styles

`frontend/src/styles.css` importe quatre fichiers dans cet ordre :

| Fichier | Contenu |
|---|---|
| `styles/tokens.css` | Jetons de couleur, de typographie, d’espacement, de rayon, d’ombre et de mouvement |
| `styles/base.css` | Remise à zéro, `.wrap`, `.visually-hidden`, lien d’évitement, images clés et règle de mouvement réduit |
| `styles/components.css` | En-tête, menu mobile, pied de page, boutons, champs, puces, panneaux, états, dialogues |
| `styles/pages.css` | Accueil, catalogue, fiche, formulaire, rapprochements, tableau de bord, contacts, authentification |

### Jetons ajoutés

| Jeton | Valeur ou rôle |
|---|---|
| `--surface-sunken`, `--surface-1`, `--surface-2`, `--surface-3` | Échelle de surfaces, du plus enfoncé au plus élevé (`#090A13` → `#1A1930`) |
| `--surface-selected`, `--violet-wash` | Élément sélectionné et fond d’accent discret |
| `--success-surface`, `--danger-surface` | Fonds des retours de succès et d’erreur |
| `--ink-2` | Texte secondaire renforcé (`#CBD5E1`) |
| `--action`, `--action-hover`, `--on-action` | Bouton principal lavande et son texte (`#160B2E`) |
| `--line`, `--line-strong`, `--field-line` | Séparateurs et bordure de champ (`#6B6787`, 3,68:1 sur la surface) |
| `--criterion-visual`, `--criterion-text`, `--criterion-geography`, `--criterion-time` | Couleurs des quatre critères dans la bande de preuves |
| `--fs-2xs` à `--fs-display`, `--fw-regular` à `--fw-bold` | Échelle typographique fluide et graisses 450, 550, 650, 750 |
| `--s-1` à `--s-20`, `--gutter`, `--section` | Espacements sur une base de 4 px, marge latérale et rythme vertical des sections |
| `--r-*`, `--shadow-*`, `--glow` | Rayons, ombres et halo violet |
| `--ease-out`, `--dur-1` à `--dur-3`, `--header-h` | Courbe et durées des transitions, hauteur de l’en-tête collant |

Les 24 associations texte/fond utilisées par les composants ont été vérifiées au niveau WCAG AA. Le texte d’exemple des champs atteint 5,32:1, les bordures de champ 3,68:1 et les puces au moins 7,95:1.

### Losange de convergence

Le losange est un élément de marque, pas un motif décoratif. Il apparaît uniquement :

- dans la marque et l’illustration de l’accueil ;
- comme repère de la page courante dans la navigation ;
- comme pastille numérotée des étapes et du rang d’un rapprochement ;
- dans les badges de type : losange vide pour un objet perdu, plein pour un objet trouvé.

Ne pas l’utiliser comme puce de liste ordinaire, comme fond répété ou sur un bouton.

### Composants communs

- **En-tête.** L’en-tête collant (`.site-header`) contient la marque, la navigation et le bouton « Publier », toujours visible. Sous 48 rem, la navigation passe dans un menu (`#site-menu`) ouvert par `.menu-toggle`, avec `aria-expanded` et `aria-controls`. Échap le ferme et rend le focus au bouton. Une navigation ou le passage au mode bureau le ferme aussi.
- **Navigation de l’espace personnel.** `fb-space-nav` relie le tableau de bord, Mes annonces, les demandes de contact et le profil. Elle reste horizontale et défile sur mobile, avec un fondu sur le bord.
- **Puces de statut.** `fb-status-chip` porte la classe `.chip` et un `data-tone` : `neutral`, `progress`, `success`, `danger` ou `accent`. Le texte suffit à comprendre le statut, la couleur ne fait que le renforcer. Les statuts des demandes de contact passent par `statusTones` et ceux de l’analyse par `analysisChip()`.
- **Contrôle segmenté.** `.segmented` regroupe des boutons radio natifs (filtre par type) ou des boutons avec `aria-pressed` (reçues et envoyées). Un changement de type applique le filtre immédiatement à la recherche en cours. Le texte en cours de saisie reste dans le champ jusqu’à l’envoi du formulaire.
- **Cartes de choix.** `.choice-cards` présente le type d’annonce sous forme de deux radios de grande taille dans le formulaire.
- **Sections de formulaire.** `fieldset.form-section` regroupe les champs avec une légende visible. Les champs gardent leur libellé au-dessus, leurs aides et leurs erreurs.
- **États.** `.state` et `.state-mark` couvrent les états vides, d’erreur et de chargement. `.skeleton` affiche un chargement scintillant. `.feedback.success` et `.feedback.error` accompagnent toujours un texte explicite.
- **Formats français.** Les tubes `frNumber`, `frDay` et `calendarDate` utilisent `Intl` ou une table fixe. Ils n’ajoutent pas de données de locale Angular au bundle initial.

### Bande de preuves

`fb-evidence-strip` représente un score de rapprochement sur une échelle de 0 à 100. Elle doit rester fidèle aux valeurs de l’API :

- `completeness` est la somme des poids de base des critères disponibles (visuel 30, texte 25, géographie 35, temps 10).
- `weights` sont les poids renormalisés sur ces critères, de somme 1.
- La part d’un critère sur l’échelle vaut `weight × completeness`.
- La part hachurée vaut `100 − completeness` et nomme les critères absents.
- La contribution d’un critère au score vaut `weight × score`.

La similarité (le score) et la complétude sont affichées séparément. La barre occupe toute l’échelle. Les séparateurs sont dessinés à l’intérieur des segments. La barre est masquée aux lecteurs d’écran. La légende distingue la part de base et le poids effectif pour chaque critère, par exemple « Texte : 81 / 100, part de base 25 %, poids effectif 35,7 % ». La démonstration de l’accueil calcule ses exemples avec la même formule et porte la mention « Démonstration ».

### Mouvement

Les entrées de page, l’orbite et le tracé des trajectoires de l’illustration sont courts et ne se répètent pas. Avec `prefers-reduced-motion: reduce`, toutes les animations et transitions sont ramenées à 1 ms et à une seule itération.

### Responsive

Les mises en page sont conçues pour 375, 768, 1024 et 1440 px. Les points de rupture sont à 64, 48 et 36 rem. Sur mobile, la fiche passe sur une colonne et le détail d’une demande de contact défile jusqu’à l’écran et reçoit le focus. La pagination ne passe pas à la ligne. Aucun débordement horizontal n’est toléré.
