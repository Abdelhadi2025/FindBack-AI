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
