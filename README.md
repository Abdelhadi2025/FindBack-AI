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
