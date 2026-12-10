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

Pour connecter Atlas en local, copier `backend/.env.example` dans `backend/.env` et renseigner `MONGODB_URI` dans ce fichier ignoré par Git. `PORT` vaut 3000 par défaut. Sans URI, le socle démarre en local et l’API de santé renvoie `503`. Une connexion MongoDB prête donne `200`. En production, la présence de l’URI est obligatoire.

## Tests

```bat
npm.cmd --prefix frontend test -- --watch=false
npm.cmd --prefix backend test
```

Les tests Angular vérifient la route d’accueil et les états de la réponse HTTP. Les tests Node contrôlent la configuration, les réponses Express et l’état de santé avec une disponibilité de base simulée.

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

L’objet `user` contient uniquement `id` et `email`. Les erreurs utilisent `{ "error": "…" }`, avec un code additionnel pour une session expirée ou une révocation non confirmée. Une origine refusée donne `403` et un dépassement de débit donne `429`. Les réponses de session valides fournissent le temps restant, en secondes, dans `X-Session-Ttl`.

Le cookie est `HttpOnly`, `SameSite=Lax` et `Secure` en production. Render active la configuration sécurisée même si `NODE_ENV` est mal renseigné. La session expire après 15 minutes. Une nouvelle connexion remplace la session précédente du compte.

La connexion est limitée à 8 échecs par compte sur 5 minutes, avec un plafond réseau de 120 échecs par minute. Les connexions réussies libèrent leur place dans les compteurs. La consultation de session est limitée à 30 requêtes par compte et 300 par réseau par minute. Les compteurs restent en mémoire dans le processus Express, ce qui convient à l’instance unique de la démo.

## Mission 2.2 — Espace personnel Angular

L’interface en français propose l’inscription à `/inscription`, la connexion à `/connexion`, le tableau de bord à `/tableau-de-bord` et le profil à `/profil`. Les deux dernières pages vérifient la session via `/api/auth/me`. Le navigateur gère le cookie de session, sans stockage du JWT dans Angular.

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
