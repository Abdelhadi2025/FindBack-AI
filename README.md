# FindBack AI

## Mission 1 — Socle local

Le projet utilise Node.js 24, Angular 22 dans `frontend/` et Express 5 avec Mongoose 9 dans `backend/`. Les commandes ci-dessous partent de la racine du dépôt. Sous Windows, `npm.cmd` lance npm depuis CMD.

```bat
npm.cmd --prefix frontend ci
npm.cmd --prefix backend ci
npm.cmd --prefix frontend run build
npm.cmd --prefix backend run build
npm.cmd --prefix backend start
```

`ci` installe les versions enregistrées dans les deux fichiers `package-lock.json`. `build` produit le site Angular et compile le serveur TypeScript. `start` sert les deux à la même adresse. Ouvrir `http://localhost:3000` puis **État du service**. La vue interroge `/api/health` sur la même origine et peut être rechargée directement.

Pour connecter Atlas en local, copier `backend/.env.example` dans `backend/.env` et renseigner `MONGODB_URI` dans ce fichier ignoré par Git. `PORT` vaut 3000 par défaut. Sans URI, le socle démarre en local et l’API de santé renvoie `503`. Elle renvoie `200` après la connexion à MongoDB et la préparation des index des annonces. En production, la présence de l’URI est obligatoire.

## Tests

```bat
npm.cmd --prefix frontend test -- --watch=false
npm.cmd --prefix backend test
```

Les tests Angular couvrent les parcours et états d’interface, dont la reprise d’une saisie après expiration, les dates civiles et le focus pendant la pagination. Les tests Node couvrent Express et incluent un test d’intégration avec de vrais cookies et un replica set MongoDB 8.3.16 jetable, démarré sur la boucle locale avec ses propres fichiers temporaires pour vérifier les transactions concurrentes. Ce test n’utilise pas `MONGODB_URI`. Le premier lancement télécharge le binaire officiel et nécessite donc un accès réseau ou un binaire compatible déjà disponible via `MONGOMS_SYSTEM_BINARY`.

## Déploiement prévu sur Render

Connecter un dépôt distant accessible à Render et choisir **Web Service** à la racine du dépôt, avec Node.js 24. Configurer `NODE_ENV=production` et `MONGODB_URI` dans les variables du service. Atlas doit autoriser les connexions du service et disposer d’un utilisateur limité à la base du projet. Saisir l’URI dans le tableau de bord, sans la publier dans Git ou dans le chat.

- **Build Command** — `npm --prefix frontend ci --include=dev && npm --prefix backend ci --include=dev && npm --prefix frontend run build && npm --prefix backend run build`
- **Start Command** — `npm --prefix backend start`
- **Health Check Path** — `/api/health`

Après déploiement, ouvrir la page HTTPS, recharger `/etat-du-service` et vérifier que `/api/health` renvoie `200`. L’état de ces vérifications est consigné dans [REPORT.md](REPORT.md).

## Mission 2.1 — Authentification Express

- Définir `JWT_SECRET` dans `backend/.env` en local ou dans les variables du service Render. Utiliser un secret aléatoire d’au moins 32 octets sans espaces. En local, une valeur vide laisse le socle accessible et désactive les routes d’authentification.
- Définir `APP_ORIGIN` si l’origine diffère de `http://localhost:3000` en local ou de `RENDER_EXTERNAL_URL` sur Render. Fournir l’origine exacte, sans chemin ni barre oblique finale. La production exige HTTPS.
- Le compte MongoDB doit pouvoir créer l’index unique sur `users.email`. L’authentification renvoie `503` tant que cet index ou la base est indisponible.

Toutes les écritures sous `/api`, notamment `POST`, `PUT`, `PATCH` et `DELETE`, exigent un en-tête `Origin` égal à l’origine configurée. L’inscription et la connexion acceptent un corps JSON avec `email` et `password`. L’inscription exige un mot de passe d’au moins 12 caractères et d’au plus 72 octets UTF-8.

| Route | Succès | Erreurs courantes |
|---|---|---|
| `POST /api/auth/register` | `201`, objet `user` et cookie | `400` données invalides, `409` e-mail déjà inscrit |
| `POST /api/auth/login` | `200`, objet `user` et cookie | `400` données invalides, `401` identifiants invalides |
| `POST /api/auth/logout` | `204`, révocation de la session et suppression du cookie | `403` origine refusée, `503` cookie supprimé avec révocation non confirmée |
| `GET /api/auth/me` | `200`, objet `user` | `401` session absente, invalide ou expirée |
| `POST /api/auth/renew` | `200`, objet `user` et cookie renouvelé si nécessaire | `401` session expirée ou révoquée, `403` origine refusée, `429` quota dépassé |

L’objet `user` contient uniquement `id` et `email`. Les erreurs utilisent `{ "error": "…" }`, avec un code additionnel pour une session expirée ou une révocation non confirmée. Une origine refusée donne `403` et un dépassement de débit donne `429`. Les réponses de session valides fournissent le temps restant, en secondes, dans `X-Session-Ttl`.

Le cookie est `HttpOnly`, `SameSite=Lax` et `Secure` en production. Render active la configuration sécurisée même si `NODE_ENV` est mal renseigné. La session dure 15 minutes sans renouvellement et expire au plus tard 8 heures après sa création. Une interaction dans les cinq dernières minutes déclenche une demande de renouvellement depuis la même origine. Le renouvellement conserve l’identifiant révocable de la session et le cookie précédent conserve son délai d’origine. Une nouvelle connexion remplace la session précédente du compte.

La connexion est limitée à 8 échecs par compte sur 5 minutes, avec un plafond réseau de 120 échecs par minute. Les connexions réussies libèrent leur place dans les compteurs. La consultation de session est limitée à 30 requêtes par compte et 300 par réseau par minute. Les compteurs restent en mémoire dans le processus Express, ce qui convient à l’instance unique de la démo.

## Mission 2.2 — Espace personnel Angular

L’interface en français propose l’inscription à `/inscription`, la connexion à `/connexion`, le tableau de bord à `/tableau-de-bord` et le profil à `/profil`. Les routes protégées vérifient la session via `/api/auth/me`. Après connexion, `returnTo` accepte uniquement une route protégée de l’application. Un formulaire d’annonce conserve les saisies en mémoire sur la page en cas d’expiration ou de révocation. L’auteur peut se reconnecter au compte d’origine et relancer l’enregistrement. Recharger ou quitter la page efface le brouillon. Le cookie, le mot de passe et les détails privés sont exclus du stockage Web.

Pour servir la compilation Angular depuis Express en local, utiliser les commandes de démarrage ci-dessus et ouvrir `http://localhost:3000`. L’origine de développement par défaut correspond à cette adresse.

Pour utiliser le rechargement à chaud d’Angular, régler `APP_ORIGIN=http://localhost:4200` dans le fichier local ignoré `backend/.env`, puis démarrer les deux processus depuis la racine dans des terminaux distincts.

```bat
npm.cmd --prefix backend run build
npm.cmd --prefix backend start
```

```powershell
$env:PORT = '4200'
npm.cmd --prefix frontend start
```

Ouvrir `http://localhost:4200`. Le proxy Angular transfère `/api/**` à Express sur le port 3000 et conserve l’origine du navigateur. Pour utiliser de nouveau la compilation servie par Express sur le port 3000, retirer la valeur locale `APP_ORIGIN` ou l’ajuster à `http://localhost:3000`, puis redémarrer Express.

## Mission 3 — Annonces et catalogue

Le catalogue des annonces actives est accessible depuis l’accueil et `/annonces`. `/publier` et `/mes-annonces` nécessitent une session. Un auteur peut modifier, clôturer ou supprimer ses annonces. Une annonce clôturée reste visible dans son espace et disparaît du catalogue public. Les photos et le rapprochement sont traités dans des missions distinctes.

La liste des [zones pilotes](SPEC.md) est définie dans `backend/src/listing-options.ts`. Un formulaire transmet le code de zone et la date civile au format `YYYY-MM-DD`. Les coordonnées de référence restent sur le serveur, et les détails privés sont visibles uniquement par l’auteur. Au démarrage, le compte Atlas doit pouvoir créer les index de la collection des annonces. L’API renvoie `503` tant qu’ils ne sont pas prêts.

| Méthode et route | Accès et résultat |
|---|---|
| `GET /api/listings/options` | Public, catégories et zones avec les libellés français |
| `GET /api/listings` | Public, catalogue actif, `q`, `type`, `page`, `limit` |
| `GET /api/listings/:id` | Public, détail actif sans données privées |
| `GET /api/listings/mine` | Session, annonces du compte, `type`, `page`, `limit` |
| `GET /api/listings/mine/:id` | Auteur, détail et signes distinctifs privés |
| `POST /api/listings` | Session, crée une annonce active et renvoie `201` |
| `PUT /api/listings/:id` | Auteur, remplace les champs éditables |
| `POST /api/listings/:id/close` | Auteur, clôture idempotente |
| `DELETE /api/listings/:id` | Auteur, supprime l’annonce et renvoie `204` |

La recherche indexée porte sur le titre et la description publics. La pagination commence à `1` avec 12 annonces par page, jusqu’à 24 sur demande et un maximum de 1 000 pages. Les lectures du catalogue et du détail publics partagent un quota de 300 requêtes par minute par adresse IPv4 ou préfixe IPv6 `/56`, et renvoient `429` avec `Retry-After` au-delà. Chaque requête MongoDB de lecture ou de comptage dispose d’un délai d’exécution serveur de deux secondes. Une annonce clôturée renvoie `404` sur sa route publique. Une annonce appartenant à un autre compte renvoie `404` sur les routes de gestion. Les écritures restent soumises au contrôle d’origine Express.

Les paramètres `q`, `type` et `page` de l’URL conservent l’état du catalogue. La date d’événement doit être valide et comprise entre le 1er janvier 2020 et le jour courant en Europe/Paris. Une modification du type et une modification d’annonce clôturée renvoient `409` (`LISTING_TYPE_IMMUTABLE` ou `LISTING_CLOSED`). Les anciennes annonces restent lisibles selon leur statut. Leur date doit respecter la règle lors d’une modification.

### Quotas et exploitation

- `LISTING_WRITES_PER_HOUR` vaut 20 par défaut et `LISTING_ACTIVE_LIMIT` vaut 10. Les deux variables acceptent des entiers de 1 à 1 000. Les créations, modifications effectives, clôtures et suppressions sont comptées sur une fenêtre glissante par compte. Une écriture sans changement, refusée ou annulée ne consomme aucun quota. La limite d’écriture renvoie `429` avec `Retry-After`. Le plafond d’annonces actives renvoie `409` et une clôture ou une suppression libère une place.
- Le quota et la mutation partagent une transaction MongoDB. Le serveur requiert Atlas ou un replica set local avec prise en charge des transactions. Les erreurs serveur enregistrent un identifiant `X-Request-Id`, une zone, une méthode, un statut et une cause prédéfinie. Le journal exclut identifiants de compte, URL, données de saisie et erreurs brutes. [Transactions MongoDB](https://www.mongodb.com/docs/drivers/node/current/crud/transactions/)

### Index et extensions des annonces

Le démarrage ajoute les index manquants, notamment `{ owner: 1, status: 1 }` pour le quota et `{ status: 1, type: 1, eventDate: 1, _id: 1 }` pour les futurs candidats. Pour une évolution, relever les index existants et la taille de la collection, construire l’index additif, puis vérifier sa présence et le plan `explain` sur la requête cible avant toute suppression séparée d’un index devenu redondant. `/api/health` reste indisponible tant que la création des index du catalogue n’a pas réussi. [Création d’index sur une collection existante](https://www.mongodb.com/docs/manual/core/index-creation/)

L’index texte actuel filtre sur `status`, indexe `title` et `description` avec des poids de 3 et 1, et utilise le français. Ce déploiement conserve sa définition. MongoDB autorise un seul index texte par collection. Pour le modifier, relever sa définition complète, tester le remplacement et le retour arrière sur un jeu de données isolé, puis prévoir une fenêtre de maintenance pendant laquelle la recherche texte est indisponible. Retirer et recréer uniquement cet index, vérifier son plan et des recherches représentatives, et restaurer l’ancienne définition si la validation échoue. [Restrictions des index texte](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-text/text-index-restrictions/)

`listing-service.ts` concentre les mutations et leurs transactions. Les versions internes absentes sont traitées comme zéro. Le texte change `textInputVersion`. Un changement de texte, de catégorie, de date ou de zone change `matchInputVersion`. Un résultat de texte devra être enregistré dans une écriture conditionnelle sur la version attendue et l’état actif. Les futurs traitements d’image et de contact se rattachent aux opérations de remplacement, clôture ou suppression dans cette couche. Les annulations transactionnelles devront partager la session MongoDB, et le nettoyage du stockage externe devra passer par une tâche durable et rejouable après validation de la transaction.
