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
| `POST /api/auth/register` | `202`, confirmation générique, puis connexion explicite | `400` données invalides, `429` quota dépassé |
| `POST /api/auth/login` | `200`, objet `user` et cookie | `400` données invalides, `401` identifiants invalides |
| `POST /api/auth/logout` | `204`, révocation de la session et suppression du cookie | `403` origine refusée, `503` cookie supprimé avec révocation non confirmée |
| `GET /api/auth/me` | `200`, objet `user` | `401` session absente, invalide ou expirée |
| `POST /api/auth/renew` | `200`, objet `user` et cookie renouvelé si nécessaire | `401` session expirée ou révoquée, `403` origine refusée, `429` quota dépassé |

L’objet `user` contient `id` et `email`. Lorsque les e-mails de compte sont activés, les réponses authentifiées indiquent aussi `emailVerified` et `emailVerificationAvailable`. Les erreurs utilisent `{ "error": "…" }`, avec un code additionnel pour certaines erreurs fonctionnelles. Une origine refusée donne `403` et un dépassement de débit donne `429`. Les réponses de session valides fournissent le temps restant, en secondes, dans `X-Session-Ttl`.

Le cookie est `HttpOnly`, `SameSite=Lax` et `Secure` en production. Render active la configuration sécurisée même si `NODE_ENV` est mal renseigné. La session dure 15 minutes sans renouvellement et expire au plus tard 8 heures après sa création. Une interaction dans les cinq dernières minutes déclenche une demande de renouvellement depuis la même origine. Le renouvellement conserve l’identifiant révocable de la session et le cookie précédent conserve son délai d’origine. Une nouvelle connexion remplace la session précédente du compte.

La connexion est limitée à 8 échecs par compte sur 5 minutes, avec un plafond réseau de 120 échecs par minute. Les connexions réussies libèrent leur place dans les compteurs. La consultation de session est limitée à 30 requêtes par compte et 300 par réseau par minute. Les compteurs restent en mémoire dans le processus Express, ce qui convient à l’instance unique de la démo.

## Mission 2.2 — Espace personnel Angular

L’interface en français propose l’inscription à `/inscription`, la connexion à `/connexion`, le tableau de bord à `/tableau-de-bord` et le profil à `/profil`. Les routes protégées vérifient la session via `/api/auth/me`. Après connexion, `returnTo` accepte une liste contrôlée de pages internes, dont les demandes de contact et le détail d’une annonce. Un formulaire d’annonce conserve les saisies en mémoire sur la page en cas d’expiration ou de révocation. L’auteur peut se reconnecter au compte d’origine et relancer l’enregistrement. Recharger ou quitter la page efface le brouillon. Le cookie, le mot de passe et les détails privés sont exclus du stockage Web.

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

## Mission 4 — Photos persistantes

L’éditeur accepte une image JPEG, PNG ou WebP fixe de **5 Mio** maximum, de **6 000 pixels** par côté et de **20 mégapixels** au décodage. Express limite le tampon de pixels estimé à **48 Mio** en prévoyant quatre canaux de travail, refuse les profondeurs non prises en charge avant le décodage et admet un seul envoi photo à la fois par instance. Sharp utilise un seul fil de traitement par image et son cache est désactivé. Express applique l’orientation, redimensionne dans un cadre de 1 600 pixels et réencode en WebP sans EXIF, GPS, XMP ni profil ICC. Seul le fichier réencodé est transmis à S3. MongoDB conserve sa référence, ses dimensions et l’empreinte SHA-256 de ses octets. Les réponses publiques contiennent uniquement les dimensions, le nombre d’octets et la version de photo.

| Route | Accès et résultat |
|---|---|
| `PUT /api/listings/:id/photo` | Auteur, annonce active. Corps binaire d’une seule image. Renvoie `200` et l’annonce mise à jour, ou `503` avec `PHOTO_BUSY` et `Retry-After` si un envoi est déjà en cours. |
| `DELETE /api/listings/:id/photo` | Auteur, annonce active. Retrait idempotent, renvoie `200` et l’annonce mise à jour. |
| `GET /api/listings/:id/photo` | Photo d’une annonce active, servie sur la même origine. Une annonce clôturée ou une photo absente renvoie `404`. |
| `GET /api/listings/mine/:id/photo` | Auteur connecté, y compris pour ses annonces clôturées. |

Le navigateur affiche l’aperçu local avant l’enregistrement. La première publication avec photo valide le texte, puis l’image. Ce sont deux écritures distinctes. Si la photo échoue, l’annonce textuelle existe et le formulaire permet de réessayer la photo sans créer de doublon. Une mutation d’image réussie consomme une écriture, incrémente les versions visuelle et de rapprochement, et conserve la version texte. Deux remplacements qui partent de la même version ne peuvent pas réussir tous les deux. Une annonce clôturée garde sa photo dans l’espace de son auteur. La suppression de l’annonce retire immédiatement l’accès à l’image.

Express marque chaque objet en attente dans MongoDB avant l’envoi à S3. La transaction qui rattache la photo retire cette entrée et programme le nettoyage de l’ancienne photo. Les objets jamais associés deviennent nettoyables après 15 minutes. Un échec de suppression reste enregistré pour une nouvelle tentative. Les images sont servies avec `Cache-Control: no-store`; la CSP n’autorise `blob:` que pour `img-src`. Les contrôles d’origine, les quotas et la validation de session s’appliquent aux mutations.

La configuration du bucket est revérifiée chaque minute, ou après dix secondes en cas d’échec. Après un incident transitoire, les envois restent possibles jusqu’à cinq minutes après le dernier contrôle réussi. Les lectures autorisées continuent à utiliser les requêtes S3 signées. Une configuration dangereuse confirmée désactive lecture et envoi jusqu’à un nouveau contrôle réussi. Une erreur de nettoyage reste indépendante de cette disponibilité. L’interface effectue au plus deux nouvelles lectures d’une photo distante en échec.

Le futur traitement visuel devra enregistrer ses résultats dans une écriture MongoDB conditionnée par `currentVisualInput(id, version)`. Ce filtre exige une photo présente, une annonce active et la version utilisée au lancement. Les photos enregistrées avant l’ajout de SHA-256 restent lisibles. Leur empreinte est renseignée après un remplacement.

### Configurer le stockage privé

1. Utiliser un bucket **S3 General purpose** dédié à l’environnement, dans une région AWS choisie. Activer les quatre options **Block all public access**, sélectionner **Bucket owner enforced** et le chiffrement par défaut **SSE-S3**. Garder la version des objets désactivée sur un bucket qui n’a jamais été versionné. N’ajouter ni règle d’expiration aux photos actives ni accès public ou distribution directe. Le serveur vérifie le blocage public, la propriété et le versionnement avant d’activer l’envoi. [Blocage de l’accès public](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html) · [Propriété et ACL](https://docs.aws.amazon.com/AmazonS3/latest/userguide/about-object-ownership.html)
2. Associer à une identité AWS dédiée la politique ci-dessous en remplaçant `BUCKET_NAME`. Remplacer les autorisations S3 plus larges de cette identité, y compris les autorisations héritées. Le serveur requiert trois lectures de configuration et trois opérations objet sur le seul préfixe des photos. `s3:ListBucket` et `s3:GetEncryptionConfiguration` sont réservés aux contrôles opérateur si nécessaire. Avec cette politique, S3 peut répondre `403` pour une clé absente. Express traite ce résultat ambigu comme une indisponibilité, et renvoie `404` lorsqu’il reçoit `NoSuchKey`. [Actions S3 dans IAM](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-with-s3-policy-actions.html) · [Lecture d’un objet](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html)

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetBucketPublicAccessBlock", "s3:GetBucketOwnershipControls", "s3:GetBucketVersioning"],
      "Resource": "arn:aws:s3:::BUCKET_NAME"
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::BUCKET_NAME/findback/listing-photos/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:PutObject",
      "Resource": "arn:aws:s3:::BUCKET_NAME/findback/listing-photos/*",
      "Condition": { "StringEquals": { "s3:x-amz-server-side-encryption": "AES256" } }
    }
  ]
}
```

3. Renseigner `S3_BUCKET` avec le nom du bucket, `S3_BUCKET_OWNER` avec l’identifiant AWS à 12 chiffres du propriétaire et `AWS_REGION` avec sa région. En local, configurer `backend/.env`, ignoré par Git, et utiliser un profil AWS (`AWS_PROFILE`) ou un fournisseur d’identifiants valide. Sur Render, définir les variables dans **Environment**. Si l’identité dédiée utilise des clés, saisir `AWS_ACCESS_KEY_ID` et `AWS_SECRET_ACCESS_KEY` dans les secrets du service, et `AWS_SESSION_TOKEN` pour les identifiants temporaires qui en requièrent un. Le SDK résout ces identifiants côté serveur. [Chaîne de fournisseurs AWS SDK](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/setting-credentials-node.html)
4. Redémarrer avec `npm.cmd --prefix backend start`, vérifier `photosEnabled: true` sur `/api/listings/options` et publier une photo synthétique. Vérifier la lecture après redémarrage, l’absence d’accès direct anonyme, le nettoyage après remplacement ou suppression et la santé du catalogue. Tant que le bucket reste indisponible, la publication textuelle fonctionne et l’éditeur signale l’indisponibilité des envois. Le disque Render ne reçoit aucun fichier photo.

### Nettoyer un objet orphelin

Vérifier en priorité la file MongoDB `photocleanups` et laisser le service reprendre les suppressions après rétablissement de S3. Pour une intervention manuelle, utiliser une identité opérateur et traiter une clé précise. Mettre les écritures photo en pause pour un inventaire manuel et laisser expirer les baux d’envoi de 15 minutes. Avant une suppression, vérifier dans la base du bon environnement que la clé exacte n’apparaît dans aucune annonce, y compris les annonces clôturées, et qu’aucun envoi en cours ne peut la rattacher. Supprimer uniquement cette clé, vérifier le résultat, puis terminer son entrée de file. Conserver l’entrée si la suppression échoue. Une seconde tentative de suppression de la même clé est sans effet lorsqu’elle a déjà disparu.

## Mission 5 — Embeddings et premier classement

Depuis une annonce active dans **Mes annonces**, ouvrir **Voir les rapprochements**. La page affiche l’état de l’analyse textuelle et jusqu’à cinq annonces de type opposé, avec les scores réellement calculés, les poids effectifs et la complétude. Le lien du résultat ouvre l’annonce publique. Le score indique une similarité et la propriété reste à confirmer.

| API d’auteur | Réponse |
| --- | --- |
| `GET /api/listings/mine/:id/matches` | `200` avec `source`, `analysis` et `matches`. L’état peut être `NOT_REQUESTED`, `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`, `UNAVAILABLE` ou `CLOSED`. Si le quota reporte une analyse `PENDING`, `analysis` inclut `deferredReason: 'QUOTA'` et `nextEligibleAt` en UTC. |
| `POST /api/listings/mine/:id/analysis/retry` | `202` pour une analyse remise en attente. `409` si elle est en cours, déjà terminée sur l’entrée courante ou si sa limite de relances est atteinte. `503` si le fournisseur est désactivé. |

Les deux routes exigent une session et répondent `404` à un autre compte. Le `POST` exige l’origine de l’application. Ces réponses et celles du catalogue excluent les vecteurs et les détails privés.

### Activer OpenAI

Après autorisation de la dépense, créer une clé API de projet OpenAI et la saisir dans `backend/.env` en local ou comme secret du service sur Render. Définir `AI_EMBEDDINGS_ENABLED=true` et `OPENAI_API_KEY` dans le même environnement, puis redémarrer. Le modèle utilisé est `text-embedding-3-small` en 512 dimensions. Le prix affiché pour l’API standard est de **0,02 USD par million de jetons d’entrée**. Le modèle multilingue et les vecteurs raccourcis conviennent à un premier essai en français. [Modèle et prix OpenAI](https://developers.openai.com/api/docs/models/text-embedding-3-small) · [Guide des embeddings](https://developers.openai.com/api/docs/guides/embeddings)

| Variable facultative | Valeur initiale |
| --- | --- |
| `AI_EMBEDDING_CALLS_PER_DAY` | `150` tentatives fournisseur par jour UTC, tous comptes confondus |
| `AI_EMBEDDING_CALLS_PER_ACCOUNT_PER_DAY` | `30` tentatives par compte et par jour UTC |
| `MATCH_MIN_TEXT_SCORE` | `50` sur 100 |
| `MATCH_MIN_OVERALL_SCORE` | `60` sur 100 |

Les nouvelles annonces et les modifications de titre ou de description mettent l’analyse en attente. L’auteur peut lancer l’analyse d’une annonce antérieure à Mission 5 depuis sa page. Le catalogue reste disponible si la clé manque ou si OpenAI est en panne. Seuls le titre et la description publics sont envoyés, après retrait des URL HTTP(S), des adresses e-mail et des suites de chiffres de type téléphone. Ne pas saisir d’informations personnelles dans ces champs. Les données de compte et les détails privés sont exclus de la requête.

MongoDB conserve l’état, le bail de traitement, la version du texte et un compteur de consommation séparé. Le cache expire après 30 jours. Sa clé dépend du texte envoyé et de l’identité d’embedding, qui comprend le modèle, les dimensions et `embeddingPreprocessingVersion`. Toute modification de normalisation, de masquage ou de sérialisation doit avancer cette version. Après ce changement, les anciens vecteurs sont exclus du classement et l’auteur peut demander une nouvelle analyse. Une annonce conserve son vecteur courant après l’expiration du cache partagé. Un changement de texte ou une clôture empêche le rattachement d’un ancien résultat. Un changement de lieu, de date ou de catégorie réutilise le vecteur.

Le worker contrôle la version et le bail avant de réserver une tentative dans MongoDB, puis à nouveau avant l’appel. Si le travail devient obsolète entre les deux contrôles, la réservation reste décomptée. Chaque appel dure au plus huit secondes, avec trois tentatives automatiques par cycle et deux relances manuelles par version. Quand le quota quotidien est atteint, la page indique la première reprise possible après le prochain minuit UTC. Le worker reprend automatiquement selon la file et le quota restant. L’index partiel `active_text_analysis_queue` et les index TTL des caches et compteurs s’ajoutent aux index existants. La disponibilité du catalogue est indépendante de leur initialisation.

Le serveur présélectionne **150 candidats au maximum** après les filtres de type, d’auteur, de statut, d’ordre des dates et d’identité d’embedding. Pour une perte, il prend les découvertes les plus anciennes parmi celles qui suivent la perte. Pour une découverte, il prend les pertes admissibles les plus récentes. L’identifiant départage les dates égales. Cette limite s’applique avant le calcul des scores. Une annonce admissible au-delà de la fenêtre peut être absente même si son score aurait été élevé. Les cinq meilleurs résultats admissibles sont ensuite affichés.

Le texte utilise le cosinus positif, la géographie `100 × exp(−distanceKm/20)` et le temps `100 × exp(−jours/7)`. Avec ces trois critères, les poids effectifs sont `25/70`, `35/70` et `10/70`, pour 70 % de complétude. Les seuils sont appliqués avant l’arrondi. Les égalités de score sont départagées par complétude puis identifiant. Les deux zones les plus éloignées du pilote sont à 0,644 km. Après 14 jours, au seuil textuel de 50, une paire à cette distance obtient encore environ 68,21 au total. Même avec un score temporel nul, elle obtient environ 66,27. Le seuil global de 60 ne filtre donc aucune paire textuellement admissible qui dispose de coordonnées dans ces sept zones, dans la configuration sans visuel. Le serveur exécute un appel fournisseur et au plus quatre lectures de classement simultanées par instance.

### Évaluation reproductible

Compiler le backend avec `npm.cmd --prefix backend run build`. Le banc pilote de référence contient 60 requêtes synthétiques en français, réparties en deux jeux de 30, avec uniquement les sept zones du campus et des écarts de 0 à 14 jours. `backend/evaluation/pilot-freeze.json` fixe les empreintes des jeux et du protocole. Les 108 variantes sont classées sur la validation par F1, puis MRR, rappel, nombre de paramètres modifiés et ordre prévu. Seuls le modèle de référence et le meilleur réglage de validation sont évalués sur le test. Les intervalles bootstrap à 95 % rééchantillonnent les requêtes par présence de correspondance et apparient les deux réglages. Ils décrivent la variabilité au sein de ce corpus synthétique. Le rapport présente les résultats et leurs limites.

- Vérification gratuite des fixtures et des métriques après compilation avec `node --test backend/evaluation/*.test.mjs`.
- Évaluation OpenAI avec `node --env-file=backend/.env backend/evaluation/run-pilot.mjs --openai`, après approbation du coût. Le script prévoit jusqu’à 240 appels sans relance automatique et affiche les jetons d’entrée déclarés par OpenAI.
- Évaluation locale avec `node backend/evaluation/run-pilot.mjs --offline <chemin absolu vers transformers.node.mjs>`. Le mode local utilise Transformers.js `3.8.1` et le modèle E5 installé séparément. Les deux modes utilisent le même JSON public prétraité que le serveur. Les dimensions et le comportement du modèle E5 diffèrent de ceux d’OpenAI. [Modèle de comparaison E5](https://huggingface.co/Xenova/multilingual-e5-small)

Les scripts des petits corpus historiques restent disponibles pour reproduire les essais exploratoires. Les variantes du nouveau banc servent à évaluer le classement textuel. Toute modification permanente du score attend l’évaluation hybride avec le visuel.

Le test figé a mesuré un F1 de 44,4 % pour la référence et de 57,9 % pour le réglage choisi en validation. Celui-ci a divisé les faux positifs par deux, manqué deux correspondances et laissé le Top-1 à 20,8 %. Le test compare un réglage combiné à la référence. Il ne valide pas un effet propre du poids géographique. Voir les intervalles, les erreurs et la consommation dans [REPORT.md](REPORT.md#corrections-de-laudit-mission-5--11-décembre-2026).

## Mission 6 — Analyse visuelle et rapprochement hybride

L’analyse visuelle est **désactivée par défaut**. Activer `AI_VISUAL_ENABLED=true` uniquement après validation des appels réels et de leur budget. Ajouter alors `OPENAI_VISUAL_API_KEY` comme secret serveur, avec accès en écriture à `/v1/responses` et au modèle `gpt-5.4-mini-2026-03-17`. La clé des embeddings reste distincte. Un délai de 12 secondes borne l’appel, avec raisonnement désactivé, sortie JSON stricte et maximum de 512 jetons de sortie. Aucun fichier n’est téléversé dans l’API Files. [Modèle OpenAI](https://developers.openai.com/api/docs/models/gpt-5.4-mini)

Le formulaire avertit que la photo peut être envoyée à OpenAI et demande de cadrer uniquement l’objet. La page des rapprochements affiche aussi l’avis avant une analyse demandée par l’auteur. Le serveur lit le WebP nettoyé dans S3 privé, vérifie son empreinte lorsqu’elle est disponible et envoie une copie d’au plus 768 pixels par côté, avec `store: false`. Cette option désactive le stockage de l’état de réponse. Les règles OpenAI de conservation pour la surveillance des abus restent applicables. Seuls des attributs bornés sont conservés. Une marque doit être visible et figurer dans la liste autorisée. Le texte présent dans l’image ne constitue jamais une instruction et sa transcription est exclue. [Politique de conservation OpenAI](https://developers.openai.com/api/docs/guides/your-data)

| Paramètre | Valeur initiale |
|---|---:|
| `AI_VISUAL_CALLS_PER_DAY` | 20 tentatives par jour UTC |
| `AI_VISUAL_CALLS_PER_ACCOUNT_PER_DAY` | 4 tentatives par compte et par jour UTC |
| `AI_VISUAL_DAILY_BUDGET_MICROS` | 80 000 millionièmes de dollar, soit 0,08 USD de réservations estimées par jour UTC |

Chaque tentative réserve 4 000 millionièmes de dollar avant l’envoi. Ce montant est une estimation conservatrice à comparer aux jetons réels lors de l’acceptation. Les quotas, le cache et le traitement sont indépendants des embeddings. Les réponses réussies sont mises en cache 30 jours par empreinte de la photo nettoyée, modèle et version d’extraction. Le remplacement et le retrait effacent l’analyse courante dans la même écriture que la modification de la photo. Un bail et une vérification conditionnelle empêchent une ancienne tâche de rattacher un résultat obsolète. La photo existante d’une annonce peut être analysée depuis la page de rapprochements. L’application ne lance aucun traitement rétroactif en masse.

La réponse de `GET /api/listings/mine/:id/matches` contient `photoAnalysis` séparément de l’analyse textuelle. `POST /api/listings/mine/:id/photo-analysis/retry` permet au seul auteur de lancer une première analyse éligible ou de relancer un échec. La page précise le report par quota et garde les résultats textuels consultables pendant l’attente.

Le score visuel de référence de la Mission 6 compare à poids égaux la catégorie, les couleurs, la marque, la forme, le matériau, le motif et les signes distinctifs connus dans les deux photos. La Mission 6.2 applique la pondération décrite plus bas. Les listes sont comparées comme des ensembles. Il faut au moins trois attributs comparables. En dessous de ce minimum, les éléments visuels sont insuffisants, le score visuel est omis et les poids disponibles sont renormalisés. Avec le texte, la distance et le temps disponibles, la complétude est alors de 70 %. Un score visuel égal à zéro indique au moins trois attributs comparables et aucune concordance. Avec les quatre critères, les poids sont de 30 % pour le visuel, 25 % pour le texte, 35 % pour la distance et 10 % pour le temps. Une analyse textuelle courante reste obligatoire. La présélection à 150 candidats et les seuils de 50 en texte et 60 au total sont conservés.

Après compilation du backend, exécuter `node backend/evaluation/run-hybrid-fixture.mjs` depuis la racine pour reproduire le test de classement gratuit. Un argument de répertoire facultatif exporte les illustrations PNG. Les deux modes utilisent exactement les mêmes candidats, cosinus textuels et seuils. Les attributs sont annotés à la main. Le test vérifie l’effet du score et du traitement des données manquantes. La qualité d’extraction par OpenAI reste à valider avec des photos d’objets de démonstration après approbation des appels.
## Mission 6.1 — Vérification d’e-mail et récupération

Par défaut, `ACCOUNT_EMAIL_ENABLED=false` et `EMAIL_VERIFICATION_REQUIRED=false`. Aucun e-mail de compte n’est envoyé. Les comptes existants restent utilisables et la publication reste accessible. L’inscription renvoie une confirmation générique sans cookie, même si l’adresse existe déjà. L’utilisateur peut ensuite se connecter. Une adresse ne devient vérifiée qu’après confirmation de son lien depuis la session du même compte.

| Route POST sous `/api/auth` | Résultat |
|---|---|
| `/verification/resend` | Confirmation générique `202` pour la session en cours |
| `/verification/confirm` | `200` et compte vérifié si la session et le jeton correspondent |
| `/password/forgot` | Même `202` pour toute adresse valide, inscrite ou inconnue |
| `/password/reset` | `204` après changement du mot de passe et révocation de la session existante |

Les liens portent leur jeton dans le fragment et une action explicite déclenche le POST. MongoDB conserve uniquement l’empreinte du jeton, l’adresse liée et les dates. Les liens de vérification expirent après 24 heures et ceux de récupération après 30 minutes. Un nouvel envoi remplace le lien précédent de même usage. Les compteurs réseau et par compte ou adresse complètent un délai d’une minute par type d’envoi et un quota MongoDB de 80 tentatives globales et 5 par compte par jour UTC. Les envois passent par une file bornée en mémoire. Un redémarrage ou une panne de livraison peut nécessiter une nouvelle demande après le délai. Les messages et les jetons ne figurent pas dans les journaux du serveur.

### Configuration pour une acceptation réelle ultérieure

1. Utiliser Resend en offre gratuite et un domaine ou sous-domaine déjà contrôlé. Vérifier les enregistrements DNS fournis par Resend et désactiver le suivi des clics et des ouvertures. Aucun achat ni abonnement n’est requis pour les tests simulés. Pour des destinataires réels arbitraires, Resend exige un domaine d’envoi vérifié. Le domaine de test du fournisseur permet uniquement les envois à l’adresse associée au compte Resend. [Offre gratuite](https://resend.com/pricing?product=transactional) · [Domaines vérifiés](https://resend.com/docs/dashboard/domains/introduction) · [Restriction du domaine de test](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)
2. Sur Render, renseigner `RESEND_API_KEY` comme secret avec permission d’envoi et `EMAIL_FROM` avec une adresse d’expédition du domaine vérifié, sans nom d’affichage. Pour un essai limité à la boîte du compte Resend, utiliser `EMAIL_FROM=onboarding@resend.dev`. Garder `APP_ORIGIN` égal à l’origine HTTPS exacte de l’application, ou utiliser la valeur `RENDER_EXTERNAL_URL` déjà prise en charge. Le serveur contacte `https://api.resend.com/emails` via HTTPS.
3. Après autorisation, activer `ACCOUNT_EMAIL_ENABLED=true` avec `EMAIL_VERIFICATION_REQUIRED=false`. Vérifier la réception des deux messages sur une boîte contrôlée, le renvoi, les liens et la révocation de session. Activer `EMAIL_VERIFICATION_REQUIRED=true` uniquement après cette validation. Le contrôle réutilisable des comptes vérifiés sera appliqué aux routes de contact lors de leur mise en œuvre.
## Mission 6.2 — Cohérence multimodale et classement

Le moteur normalise les noms d’objets français et anglais. Une incompatibilité de catégories exige deux sous-types issus de photos courantes et claires, deux familles déclarées incompatibles et le texte de l’annonce qui corrobore au moins une des familles. Un état partiel, plusieurs objets, une ambiguïté ou un sous-type absent ne suffisent pas à exclure une paire pour incompatibilité. Un conflit entre le titre et la photo est signalé uniquement à l’auteur sur la page des rapprochements, avec un lien de correction.

Les nouveaux résultats utilisent `attributes-v2` et ajoutent `objectSubtype` avec `observability` (`clear`, `partial`, `multiple`, `unclear`). Les analyses `attributes-v1` déjà associées aux photos courantes restent utilisables. Le bouton « Préciser le type d’objet » demande une mise à niveau individuelle en réutilisant la route et les quotas d’analyse photo. Cette demande passe par l’état d’attente habituel. Il n’y a aucune réanalyse automatique de masse. Les résultats des deux schémas ont des clés de cache distinctes.

La similarité de l’objet renormalise uniquement le texte et le visuel disponibles, avec leurs poids de base de 25 et 30, et impose un minimum de 58/100 avant le classement global. Sans score visuel, ce plancher s’applique au texte seul. Le visuel exige toujours trois champs comparables. Les poids internes du visuel sont de 3 pour la marque et les signes distinctifs, 2 pour le matériau et 1 pour la catégorie, la forme, les couleurs et le motif. Le score global garde les poids 30/25/35/10 et les seuils texte et global 50/60. La complétude reste une mesure des critères disponibles.

Après compilation du backend, `node backend/evaluation/run-multimodal.mjs` reproduit le choix sur validation. Ajouter `--frozen-test` pour reproduire l’évaluation du profil figé sur le test. `--exploratory` affiche deux analyses de sensibilité sur validation uniquement. La commande ne contacte aucun fournisseur. Les attributs sont hypothétiques et les cosinus sont contrôlés, donc les résultats décrivent uniquement le comportement du classement sur ces cas.

Le classement final conserve les cinq candidats de référence et réordonne uniquement ces résultats. Si le score visuel dépasse 50, une réduction s’applique à l’excédent selon le manque de détails distinctifs. Une marque ou un matériau connu et concordant fournit un demi-appui. Une particularité visible en commun, par exemple une rayure ou un autocollant, fournit un appui complet. La réduction vaut la moitié de la part non étayée de la contribution visuelle au-dessus de 50. Une poignée ou une fermeture courante ne suffit pas à fournir cet appui. Les résultats sans visuel gardent leur score de classement initial. L’interface sépare la similarité, la complétude et le score de classement ajusté, et indique « À vérifier » quand les détails distinctifs ou les preuves visuelles comparables manquent.

`node backend/evaluation/run-detail-ranking.mjs --frozen-test` compare l’ajustement au moteur Mission 6.2 sans modifier le corpus multimodal initial. Le nouveau corpus contient des annotations manuelles de photographies publiques et des variantes de champs masqués. Les cosinus sont contrôlés et aucune requête fournisseur n’est effectuée.

## Mission 7 — Demandes de contact privées

Depuis une annonce publique ou un rapprochement, choisir une annonce personnelle active de type opposé avec une date compatible, puis rédiger un court message. L’option de partage indique l’adresse du compte et reste décochée par défaut. Le destinataire peut lire le message et l’indice éventuel, puis accepter sans partager son adresse, accepter en la partageant, ou refuser. L’expéditeur peut annuler une demande en attente. Le tableau « Demandes de contact » regroupe les demandes reçues et envoyées.

L’adresse d’un participant est communiquée à l’autre uniquement si la demande est acceptée et si le propriétaire de l’adresse a coché son propre consentement. Si aucun ne le fait, la demande acceptée ne fournit aucun canal de conversation. Le message et l’indice sont limités à 500 et 300 caractères, affichés en texte brut et réservés aux participants. Éviter les renseignements sensibles. Le serveur bloque le caractère arobase dans ces champs et réserve le partage d’e-mail au contrôle de consentement. Le contrôle n’identifie pas des coordonnées déguisées.

| Route relative à /api/contact-requests | Usage |
|---|---|
| GET /?direction=incoming ou outgoing | Liste privée paginée de 20 demandes, avec curseur before |
| GET /sources/:id | Annonces personnelles compatibles avec la cible |
| POST / | Envoi avec les deux annonces, message, indice facultatif et consentement facultatif |
| GET /:id | Détail privé, y compris les informations auxquelles le participant a consenti à donner accès |
| POST /:id/accept ou /:id/reject | Décision du destinataire |
| POST /:id/cancel | Annulation de l’expéditeur |

MongoDB crée les index de contact au démarrage. Aucun service supplémentaire ni notification e-mail n’est nécessaire. Les écritures utilisent la session et l’origine existantes. Lorsque EMAIL_VERIFICATION_REQUIRED reste à false, les comptes existants peuvent utiliser le contact sans changer leur statut de vérification. La limite est de cinq envois réussis par heure glissante, vingt demandes sortantes en attente et 24 heures avant un renvoi sur la même paire après un refus ou une annulation. Une clôture ou une suppression annule les demandes en attente et interrompt le partage d’e-mail des demandes acceptées. L’historique privé reste accessible aux participants. Une adresse déjà lue peut avoir été copiée.

## Mission 8 — Refonte de l’interface

L’interface garde l’identité Midnight Violet, la police Inter et l’ensemble des parcours existants. Aucune route, API ni logique serveur n’a changé. Les styles globaux sont répartis dans `frontend/src/styles/` (jetons, base, composants, pages) et importés par `frontend/src/styles.css`. Les règles, les jetons et la sémantique de la bande de preuves sont décrits dans `DESIGN_SYSTEM.md`.

- **Navigation.** L’en-tête collant affiche le bouton « Publier » sur toutes les tailles d’écran. Sous 768 px, les liens passent dans un menu accessible au clavier. Le pied de page est commun à toutes les pages. Les pages personnelles partagent la navigation « Mon espace ».
- **Rapprochements.** Chaque résultat affiche séparément la similarité sur 100 et la complétude. La bande de preuves répartit l’échelle selon les parts de base et hachure la part des critères absents. La légende indique aussi les poids effectifs utilisés pour calculer la similarité. Ces valeurs proviennent des scores, des poids et de la complétude renvoyés par l’API. Les photos des annonces candidates ne sont pas affichées, car l’API de rapprochement ne les fournit pas.
- **Tableau de bord.** Il réutilise les routes de lecture existantes (`GET /api/listings/mine` et `GET /api/contact-requests?direction=incoming`). Il affiche le total renvoyé par le serveur et les quatre éléments les plus récents. En cas d’erreur, il propose de réessayer.
- **Formats.** Les nombres et les dates utilisent `Intl` en français à travers les tubes `frNumber`, `frDay` et `calendarDate`, sans données de locale Angular.

Le seuil d’avertissement du budget initial dans `frontend/angular.json` est de 540 kB. Le seuil d’erreur reste à 1 MB. Le bundle initial pèse environ 526 kB bruts et 135 kB transférés.
