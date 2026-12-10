# Rapport de développement

## Mission 1 — Socle et premier déploiement

**État** — Mission 1 terminée. Socle publié et vérifié sur [Render](https://findback-ai-tgu4.onrender.com).

### Réalisé

- Commit initial `d57e6e1` avec uniquement `SPEC.md` et `AGENTS.md`, créé avant la génération de l’application.
- Socle applicatif publié sur `origin/main` au commit `33bb77f`.
- Application Angular 22.3.2 et serveur Express 5.3.0 avec Mongoose 9.13.3. TypeScript 6.0.3 des deux côtés, avec Node.js 24.18.0 et npm 11.3.0.
- Express sert le site Angular compilé et l’API `/api` sur la même origine. La route Angular `/etat-du-service` lit l’API de santé. Le serveur tente de se reconnecter à MongoDB après un échec de connexion initial.
- La configuration MongoDB vient de l’environnement du serveur. Git ignore les fichiers `.env` locaux, les dépendances installées et les compilations. Seul un exemple sans valeur secrète est fourni.

### Vérifications effectuées

| Vérification | Résultat |
|---|---|
| Compilation Angular de production | Réussie. Le premier essai sous bac à sable a échoué sur des permissions de lecture. La relance autorisée a compilé le site. |
| Tests Angular | 4 réussis, 0 échec. La vue appelle `/api/health` et affiche les réponses 200 et 503 simulées. |
| Compilation TypeScript et tests Express | Compilation réussie. 2 tests réussis, 0 échec. Configuration invalide, santé 200/503 simulée, route Angular et réponses 404 testées. |
| Communication Angular → Express en local | Le serveur réel renvoie 200 sur `/etat-du-service` et sur le bundle. Le bundle compilé, exécuté avec jsdom, appelle l’API Express réelle et affiche le message d’indisponibilité après le 503 attendu sans URI. |
| Protection de la configuration locale (10 décembre 2026) | `backend/.env` est ignoré et absent de l’index Git. |
| MongoDB Atlas (10 décembre 2026) | Express a démarré avec `backend/.env` et `NODE_ENV=production`. L’URI cible la base `findback` et le compte Atlas attendu. Le contrôle direct via Mongoose a échoué à l’authentification et `GET /api/health` a renvoyé HTTP 503. Le statut HTTP 200 avec Atlas reste à valider. |
| Nouvelle vérification Atlas (10 décembre 2026) | Après la mise à jour des identifiants locaux, Mongoose s’est connecté à la base `findback` et la commande `ping` a renvoyé `ok: 1`. Express a répondu HTTP 200 sur `GET /api/health` avec `{"status":"ok","database":"connected"}`. |
| Relance des tests (10 décembre 2026) | Angular : 4 réussis, 0 échec. Express : compilation TypeScript réussie, 2 tests réussis, 0 échec. La disponibilité de la base est simulée dans ces tests. |
| Déploiement Render (10 décembre 2026) | La page d’accueil et l’accès direct à `/etat-du-service` ont répondu HTTP 200 avec l’index Angular. `/api/health` a répondu HTTP 200 avec `{"status":"ok","database":"connected"}`. |
| Préparation de la production (10 décembre 2026) | Installation depuis les deux fichiers de verrouillage sous Node.js 24.18.0 avec `NODE_ENV=production` et `--include=dev`. Compilations Angular et Express réussies. Tests : 4 Angular et 2 Express réussis, aucun échec. |
| Vérification locale du service de production (10 décembre 2026) | Avec `PORT=10000`, le processus Express écoute sur `0.0.0.0:10000`. Les requêtes directes vers `/` et `/etat-du-service` renvoient le même index Angular avec HTTP 200. Les fichiers JavaScript et CSS compilés renvoient HTTP 200 avec les types de contenu attendus. `/api/health` renvoie HTTP 200 avec Atlas connecté. |

### Configuration du déploiement

Le [README](README.md) documente la configuration du service Web Render depuis la branche `main`. Le contrôle de santé vérifié sur Render utilise `/api/health`.

## Mission 2.1 — Authentification Express

L’API implémente l’inscription, la connexion, la déconnexion et la lecture de la session. MongoDB garantit l’unicité de l’e-mail normalisé. Express hache les mots de passe avec bcrypt, contrôle l’origine des écritures et limite le débit par IP. Le JWT de 15 minutes est fourni uniquement dans un cookie HTTP-only. Une connexion remplace la session antérieure et la déconnexion révoque la session active.

- Vérification du 10 décembre 2026 : 6 tests Express et 4 tests Angular réussis, aucun échec. La compilation TypeScript et la compilation Angular de production ont réussi.
- Le contrôle réel Atlas a confirmé le ping, l’index unique sur `users.email`, une seule inscription sous concurrence (`201` et `409`), le refus d’identifiants invalides et d’une origine tierce, la consultation de session, le remplacement du cookie précédent et la révocation à la déconnexion. La suppression du compte synthétique a été vérifiée.
- La revue de sécurité a corrigé une différence de temps possible lors du premier échec de connexion sur un compte inexistant. Le calcul du hash de comparaison de secours est lancé au démarrage et attendu aussi pour les comptes existants.

## Mission 2.2 — Espace personnel Angular

L’interface comprend les pages d’inscription et de connexion, le tableau de bord, le profil et la déconnexion. Les routes privées interrogent Express pour valider la session. Le proxy de développement conserve l’origine du navigateur et transfère les appels API à Express. Les composants partagent les mêmes styles, champs, messages de validation et états de chargement.

- Vérification automatisée : 6 tests Express et 8 tests Angular réussis. Compilation TypeScript et compilation Angular de production réussies. Un premier essai Angular a échoué sur une déclaration de champs TypeScript invalide, corrigée avant la relance.
- Chrome, format mobile : redirection sans session, inscription via le proxy, cookie HTTP-only, profil après rechargement, mot de passe invalide, connexion et déconnexion vérifiés avec Atlas. Les premiers essais du contrôle ont nécessité de fixer le port Angular à 4200 et de corriger l’encodage des sélecteurs français dans le script Windows.
- Chrome, format bureau : connexion, accès direct au profil et déconnexion vérifiés avec la compilation Angular servie par Express. Le compte synthétique de ce parcours a été supprimé et son absence vérifiée.
- Les valeurs de configuration sensibles vérifiées sont absentes de l’historique Git et des fichiers de travail non ignorés.

### Acceptation de Mission 2 en production

**État** — Mission 2 terminée le 10 décembre 2026. Le nouveau bundle Angular et les routes d’authentification du commit `5a99d4b` ont été vérifiés sur [Render](https://findback-ai-tgu4.onrender.com).

- Chrome sur HTTPS : inscription (`201`), connexion (`200`), refus d’un mot de passe invalide (`401`), accès direct au profil et rechargement du profil avec une session active. Le tableau de bord et le profil redirigent vers la connexion sans session.
- Le cookie de session porte le préfixe `__Host-`, les attributs `Secure`, `HttpOnly`, `SameSite=Lax` et `Path=/`, sans attribut `Domain`, avec une durée de 15 minutes. La valeur du cookie est inaccessible à JavaScript.
- La connexion invalide le cookie précédent. La déconnexion renvoie `204`, supprime le cookie et la réutilisation de la session révoquée renvoie `401`. Une écriture sans en-tête `Origin` ou avec une origine tierce renvoie `403`.
- `GET /api/health` a renvoyé HTTP 200 avec Atlas connecté avant et après le parcours. La suppression des seuls comptes synthétiques créés pour ces contrôles a été confirmée dans Atlas. Un premier essai a été interrompu par une erreur du script d’inspection du cookie. L’essai complet a réussi après correction du script.

## Refonte visuelle — interface Angular

- L’accueil, l’inscription, la connexion, le tableau de bord, le profil et l’état du service partagent la nouvelle identité et les conventions du [système de design](DESIGN_SYSTEM.md). L’aperçu du rapprochement utilise un exemple fictif identifié comme démonstration.
- Validation locale : 9 tests Angular et 6 tests Express réussis, avec compilation Angular de production et compilation TypeScript réussies. Les contrats et le code du serveur Express sont inchangés.
- Revue Chrome à 375, 768 et 1440 px, avec inspection des captures sur mobile et ordinateur. Vérification du lien d’évitement, du contrôle clavier de visibilité du mot de passe, du chargement d’Inter et de l’absence de débordement horizontal. Le texte secondaire atteint 4,55:1 sur le fond principal. Le texte des boutons principaux atteint 6,29:1.
- Avec Atlas : inscription, garde des pages privées, rechargement du profil, refus d’un mot de passe invalide, connexion, déconnexion et refus de réutilisation du cookie révoqué. La première exécution du contrôle Chrome a échoué sur une vérification trop précoce du changement de type du champ. La relance avec attente de l’état du navigateur a réussi. Les comptes synthétiques ont été supprimés.

### Itération Midnight Violet

- La palette sombre, le symbole de convergence et les surfaces violettes sont documentés dans le [système de design](DESIGN_SYSTEM.md). L’atelier de rapprochement compare deux jeux de données fictifs, avec des critères visibles et un résultat annoncé aux technologies d’assistance. Il ne fait aucun appel au serveur.
- Chrome à 375, 768 et 1440 px : revue de l’accueil, de l’inscription, de la connexion, de l’espace personnel, du profil et de l’état du service. La revue a conduit à équilibrer les titres et à adoucir la transition lumineuse sous la navigation. Vérification du clavier, du pointeur et de la préférence de mouvement réduit.
- Les 10 tests Angular et les 6 tests Express ont réussi, ainsi que les compilations de production. Le parcours réel avec Atlas a validé l’inscription, la connexion, l’accès privé, le rechargement du profil et la révocation de session après déconnexion. Les comptes synthétiques ont été supprimés. Aucun changement de contrat API.

### Acceptation finale de Mission 2 — Midnight Violet

**État** — Mission 2 terminée et vérifiée le 10 décembre 2026. La version `d327b86` est déployée sur [Render](https://findback-ai-tgu4.onrender.com). Les fichiers JavaScript et CSS servis correspondent octet pour octet à la compilation locale de production.

- Vérification avant déploiement : 10 tests Angular et 6 tests Express réussis, aucune erreur. Les deux compilations de production ont réussi. Chrome a validé le parcours local à 375, 768 et 1440 px. L’analyse Git des fichiers suivis, de l’historique et du diff indexé n’a trouvé aucune valeur de configuration sensible.
- Parcours HTTPS : atelier de démonstration interactif, inscription et refus du doublon (`409`), connexion et refus du mot de passe invalide (`401`), tableau de bord protégé, profil rechargé sur mobile et déconnexion (`204`). Les deux routes privées redirigent vers la connexion sans session.
- Le cookie `__Host-` utilise `Secure`, `HttpOnly`, `SameSite=Lax` et `Path=/`, sans attribut `Domain`, pour une durée de 15 minutes. Une écriture sans origine ou depuis une origine tierce renvoie `403`. Un cookie remplacé ou révoqué renvoie `401` lorsqu’il est réutilisé.
- `/api/health` a renvoyé HTTP 200 avec Atlas connecté avant et après le parcours. La suppression des seuls comptes synthétiques créés pour les vérifications locale et de production a été confirmée.

### Corrections de la revue de sécurité de Mission 2

**État** — Mission 2 terminée. Les corrections du commit `627efc6` ont passé l’acceptation HTTPS sur [Render](https://findback-ai-tgu4.onrender.com) le 10 décembre 2026.

- Express applique une CSP limitée à la même origine, sans scripts ni styles en ligne, interdit l’intégration en cadre, interdit la détection MIME et configure la politique de référent. HSTS s’applique en production. La présence de `RENDER=true` impose la configuration sécurisée même si `NODE_ENV` est mal renseigné.
- Le contrôle d’origine intervient avant le routage pour toutes les écritures sous `/api`. Le proxy n’est approuvé que sur Render, dans la limite de trois sauts pour l’entrée publique. Les journaux d’erreurs de requête contiennent un identifiant de corrélation et un événement prédéfini. Les corps, en-têtes et détails bruts des erreurs sont exclus.
- La connexion applique une limite réseau et un plafond d’échecs par compte normalisé. Les succès ne consomment pas ces quotas. La lecture de session est limitée par réseau et par compte authentifié. Angular annonce la fin de session et renvoie vers la connexion. Le lien d’évitement déplace le focus sans changer de route.
- La déconnexion supprime le cookie même si la révocation serveur ne peut pas être confirmée. L’API renvoie alors un statut `503` distinct et l’interface indique que seule la fermeture dans le navigateur est confirmée.
- Le [système de design](DESIGN_SYSTEM.md) et la [spécification](SPEC.md) utilisent l’identité Midnight Violet et documentent les couleurs accessibles des types de signalement. Aucun écran de signalement n’a été ajouté.

**Résultats** — 14 tests Angular et 11 tests Express réussis, avec les deux compilations de production réussies. Chrome a validé localement le parcours réel sous CSP avec Atlas et le retour à la connexion avec un délai de session raccourci dans le test. La déconnexion pendant une panne de base a été vérifiée par un test de régression, sans provoquer de panne sur Render.

En production, les fichiers JavaScript et CSS servis ont correspondu octet pour octet à la compilation locale. Chrome a validé le déplacement du focus sans navigation, l’inscription, le refus du doublon, la connexion, le tableau de bord, le profil mobile après rechargement et le refus d’un cookie révoqué. Les en-têtes CSP, protection contre les cadres, nosniff, politique de référent et HSTS ont été contrôlés. Les écritures sans origine ou d’une origine tierce ont reçu `403` pour les quatre méthodes testées.

Le compartiment de débit Render correspond à l’adresse du client remontée par le point d’entrée public. Un préfixe transmis par l’appelant n’a pas changé ce compartiment. Le plafond de connexion a renvoyé `429` uniquement pour le compte synthétique utilisé pour ce contrôle. `/api/health` a renvoyé `200` avec Atlas connecté, et la suppression des comptes synthétiques locaux et de production a été confirmée.

Limites non bloquantes : les compteurs d’authentification sont propres à une instance et repartent à zéro au redémarrage. Un déploiement multi-instance nécessiterait un stockage partagé. Une panne de la base peut laisser un cookie déjà copié utilisable jusqu’à son expiration ou au remplacement de la session. Le nombre de sauts doit être revérifié si la topologie d’entrée Render change. Le détail des autres observations de la revue indépendante n’a pas été fourni.

## Mission 3 — Annonces et catalogue

**État** — Implémentation et validation locales terminées le 10 décembre 2026. La revue et le déploiement restent à faire.

- Les sept zones SophiaTech approuvées sont documentées dans [SPEC.md](SPEC.md) et centralisées dans `backend/src/listing-options.ts`. MongoDB conserve l’identifiant stable de la zone. La configuration serveur contient les coordonnées de référence et le catalogue présente les libellés français.
- Express assure la validation, l’index de recherche textuelle et la pagination. Les opérations de gestion filtrent sur l’identifiant de l’annonce et celui du propriétaire dans la même requête. Le catalogue et le détail publics excluent les annonces clôturées, le propriétaire et les détails privés.
- Angular intègre le catalogue à l’accueil et fournit la publication, la modification, les détails et l’espace « Mes annonces ». L’interface Midnight Violet comprend des états de chargement, de résultats vides et d’erreur, des confirmations de clôture et de suppression, et des notifications après enregistrement.
- Vérification automatisée : 14 tests Express et 17 tests Angular réussis. Les deux compilations de production ont réussi. Les premiers essais ont signalé des types Mongoose et RxJS incompatibles et la présence du dialogue de confirmation dans le DOM public. Ces points ont été corrigés avant la relance.
- Atlas a validé les index, les deux types d’annonce, la recherche publique, la pagination, la confidentialité et les refus de lecture privée, de modification, de clôture et de suppression par un autre compte. Chrome a validé le parcours complet à 1440 et 375 px. La revue visuelle a corrigé la largeur du visuel de remplacement et le placement de l’accès à l’état du service sur mobile. Les comptes et annonces synthétiques ont été supprimés après chaque vérification.

### Corrections de la revue indépendante

- Les dates d’événement s’affichent comme des dates civiles. La pagination déplace le focus vers une région de résultats qui reste présente pendant le chargement.
- `/api/health` vérifie la connexion MongoDB et la préparation des index des annonces, en conservant les champs `status` et `database`. Le catalogue et les détails publics partagent un quota de 300 consultations par minute par réseau client. Les requêtes de lecture et de comptage MongoDB ont un délai serveur de deux secondes.
- 18 tests Express et 19 tests Angular réussis. La suite Angular a été exécutée dans les fuseaux `Europe/Paris`, `America/Los_Angeles` et `Pacific/Auckland`. Les deux compilations de production ont réussi. L’intégration Express utilise les vrais cookies de session et une instance MongoDB locale jetable. Elle vérifie les projections, la recherche publique, les délais de requête et l’autorisation côté serveur avec deux comptes.
- L’API reliée à Atlas a validé les deux types d’annonce, la recherche, la pagination, la modification, la clôture, la suppression et les refus intercomptes. Chrome a validé le parcours à 1440 et 375 px ainsi que l’affichage du jour civil à Paris. Les enregistrements synthétiques ont été supprimés et leur absence a été vérifiée.

### Acceptation en production — 10 décembre 2026

**Mission 3 terminée.** Le déploiement Render de `1c24274` sert les fichiers JavaScript et CSS identiques à ceux de la compilation validée. La page HTTPS, les en-têtes HSTS et CSP, les options du catalogue et `/api/health` ont passé les vérifications. Le point de santé a renvoyé HTTP `200` avec `status: ok` et `database: connected`. [Application sur Render](https://findback-ai-tgu4.onrender.com)

- Deux comptes synthétiques ont vérifié la publication LOST et FOUND, la recherche, le filtre et la pagination, le détail, l’espace « Mes annonces », la modification, la clôture et la suppression. Chrome a validé le parcours à 1440 et 375 px et le jour affiché à Paris.
- Le catalogue et le détail publics n’ont renvoyé ni propriétaire ni détail privé. Le deuxième compte a reçu `404` lors des tentatives de lecture privée, de modification, de clôture et de suppression d’une annonce étrangère. Une écriture d’origine étrangère a reçu `403`. Le cookie HTTPS a conservé les attributs `Secure`, `HttpOnly`, `SameSite=Lax` et le préfixe `__Host-`. Après déconnexion, le cookie supprimé du navigateur a reçu `401` lors de sa réutilisation.
- Les deux comptes synthétiques et leurs annonces ont été supprimés. Une lecture Atlas a confirmé leur absence.

Le [README](README.md) documente les contrats et les prérequis des tests. Le quota est conservé en mémoire par instance. Le test d’intégration nécessite un binaire MongoDB compatible et la vérification Atlas complète cette couverture avec le service distant réel. La vérification de propriété de l’adresse e-mail reste prévue dans la mission 6.1.

## Durcissement transversal des missions 1 à 3 — 10 décembre 2026

- **Sessions.** Renouvellement sur la même origine dans les cinq dernières minutes d’une session de 15 minutes, avec une échéance absolue de huit heures. La nouvelle connexion remplace la session précédente et la déconnexion révoque tous les cookies issus de la même session. Après expiration, l’éditeur conserve ses valeurs en mémoire et permet de se reconnecter au compte d’origine. Les écritures du formulaire vérifient également le compte attendu.
- **Quotas et intégrité.** Une transaction sérialise les écritures par compte et applique les plafonds configurables de 20 écritures effectives par heure glissante et 10 annonces actives. Les dates civiles valides vont du 1er janvier 2020 au jour courant en Europe/Paris. Toute tentative de changer le type ou de modifier une annonce clôturée reçoit `409` pour son auteur.
- **Architecture.** `listing-service.ts` centralise les mutations, les quotas et les versions atomiques du texte et du rapprochement. Le filtre de version et d’état actif empêche un résultat périmé d’être accepté par une future écriture conditionnelle. Deux index additifs couvrent le comptage actif et la sélection de candidats. Les points d’intégration et la procédure de migration figurent dans le [README](README.md).
- **Ergonomie et diagnostic.** Les destinations après connexion sont validées, les paramètres du catalogue sont restaurés depuis l’URL, et l’action de modification disparaît pour une annonce clôturée. Les erreurs serveur émettent un identifiant de corrélation et des champs prédéfinis. L’éditeur utilise les composants et jetons Midnight Violet existants.
- **Vérification.** 21 tests Express et 24 tests Angular réussis. Les deux compilations de production réussies. Le premier lancement de la suite Express s’est arrêté sur l’inférence TypeScript du tableau de dates Mongoose. Après typage explicite du modèle utilisateur, la suite complète a réussi. Le replica set local jetable a confirmé le quota concurrent, l’autorisation intercomptes, les projections privées et la version des entrées.
- **Atlas et Chrome.** Les vérifications locales ont confirmé les deux types d’annonce, les recherches et la pagination, les refus d’accès entre comptes, la clôture et la suppression, le renouvellement et la révocation. Chrome a reproduit une expiration pendant une sauvegarde et vérifié la reconnexion intégrée, la conservation de la saisie et le partage des filtres. Tous les comptes et toutes les annonces synthétiques créés ont été supprimés. Les nouveaux index ont été vérifiés sur le replica set de test. L’installation des index sur Atlas est liée au futur déploiement de cette révision.

### Suivi des constats de faible gravité

| Constat | État | Justification |
|---|---|---|
| **L1** — Destination perdue après connexion | Résolu | La garde conserve `returnTo` pour les routes protégées. La connexion valide la destination relative et Angular teste la reprise ainsi que le rejet des valeurs externes. |
| **L2** — Recherche et pagination absentes de l’URL | Résolu | `q`, `type` et `page` pilotent le catalogue. Les tests vérifient l’accès direct, la navigation et la stabilité du focus. |
| **L3** — Aperçus `blob:` bloqués par la CSP | Différé à M4 | Les annonces actuelles utilisent un visuel de remplacement local. M4 pourra autoriser `blob:` dans `img-src` et tester les aperçus avec la CSP. |
| **L4** — Mappage JSON dupliqué | Différé | Les deux routeurs conservent leurs mappages des erreurs de lecture JSON et leurs tailles de corps propres. La réponse générique et son journal sont déjà partagés. Harmoniser le parsing lors de la prochaine évolution de cette couche. |
| **L5** — Index des candidats et migration de l’index texte | Résolu | Le schéma déclare l’index `{ status, type, eventDate, _id }`. Le README décrit la création additive, la limite d’un index texte par collection et la procédure de remplacement et de retour arrière. |
| **L6** — Validation e-mail, annonces accessibles, cache, arrêt, version Node et Unicode | Partiellement résolu | Les formulaires associent les erreurs aux champs et annoncent des erreurs et des états de session. La revue d’annonces avec lecteur d’écran est reportée à M8. L’alignement de la validation de l’e-mail et la normalisation Unicode relèvent de M6.1, avec examen de l’unicité des comptes existants. Le cache des fichiers statiques, l’arrêt `SIGTERM` et le champ npm `engines` sont reportés à M8. La version Node du déploiement est documentée et l’index unique conserve son comportement actuel. |
| **L7** — Couleurs CSS hors des jetons | Différé à M8 | Certaines nuances d’illustration et de surfaces sont déclarées directement. Leur extraction peut être faite lors de la revue visuelle globale. |
| **L8** — Téléchargement de MongoDB au premier test | Partiellement résolu | Le binaire officiel est téléchargé au premier lancement par défaut. Le README documente `MONGOMS_SYSTEM_BINARY` pour utiliser un binaire compatible préinstallé. Le test conserve un replica set isolé pour exercer les transactions. |

**Suite du plan.** La mutualisation des limites réseau et d’authentification reste pertinente si le service est répliqué. Le stockage de brouillons au-delà du cycle de vie de la page demanderait une décision de confidentialité. Le budget partagé des appels IA et la déduplication seront nécessaires avant les premiers appels fournisseur en M5. Les numéros et dépendances de [SPEC.md](SPEC.md) restent la référence.

### Vérification avant déploiement

- 21 tests Express et 24 tests Angular réussis à nouveau. Les deux compilations de production ont réussi. Les tests à horloge contrôlée ont vérifié le plafond absolu, la révocation et la prise en compte de l’échéance renouvelée. Le quota concurrent a été vérifié sur le replica set de test.
- Chrome et Atlas ont confirmé qu’une interaction renouvelle la session et permet de dépasser l’échéance d’origine. Après l’expiration suivante, le formulaire est resté ouvert avec le brouillon, puis la reconnexion au même compte a permis de l’enregistrer. L’absence des données synthétiques a été vérifiée.
- Le contrôle Atlas en lecture seule confirme la compatibilité des index existants. L’index e-mail unique et l’index texte français correspondent au schéma. Les deux nouveaux index peuvent être ajoutés au démarrage sans remplacement.

### Acceptation du durcissement en production — 10 décembre 2026

**Vérifications réussies.** Render sert les fichiers JavaScript et CSS du commit `dc76df6`. `/api/health` a renvoyé HTTP `200` avec Atlas connecté, et le catalogue a renvoyé les options de la révision. Atlas a confirmé les index `{ owner: 1, status: 1 }` et `{ status: 1, type: 1, eventDate: 1, _id: 1 }`. L’index texte français et l’index e-mail unique ont été conservés. [Application sur Render](https://findback-ai-tgu4.onrender.com)

- Chrome a vérifié l’inscription, la connexion avec destination de retour, l’accès privé, les attributs du cookie HTTPS et la rotation à la connexion. Un deuxième accès a révoqué la session de l’éditeur. Le formulaire a conservé le brouillon, puis la reconnexion intégrée au même compte a permis de l’enregistrer. L’appel de renouvellement anticipé a renvoyé la session sans prolonger le cookie. La déconnexion a supprimé le cookie et sa réutilisation a reçu `401`.
- Deux comptes synthétiques ont vérifié la publication LOST et FOUND, la recherche, la pagination, les filtres restaurés depuis l’URL, la modification, la clôture et la suppression. Les contrôles ont confirmé la confidentialité des signes distinctifs, les refus entre comptes, le contrôle d’origine, les dates valides, le type immuable et le refus de modifier une annonce clôturée.
- Les comptes et annonces créés pour la vérification ont été supprimés. Leur absence a été vérifiée dans Atlas. Les limites d’expiration ont été testées avec des horloges contrôlées avant déploiement, et les quotas concurrents avec le replica set de test isolé.
