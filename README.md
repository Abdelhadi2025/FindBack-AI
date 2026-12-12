# FindBack AI

Application web intelligente de recherche d'objets perdus et trouvés.

**Auteur :** Abdelhadi AIT BASSAID  
**Formation :** Master 1 Informatique — Intelligence Artificielle  
**Université :** Université Côte d'Azur

**Application en ligne :** [FindBack AI](https://findback-ai-tgu4.onrender.com)

## 1. Présentation et motivation

J'ai choisi ce projet parce que les étudiants peuvent perdre leurs affaires sur les différents campus universitaires. Mon objectif était de créer une application qui facilite la recherche et la récupération de leurs objets.

J'ai intégré l'intelligence artificielle pour rechercher automatiquement les correspondances entre les objets perdus et trouvés.

À travers ce projet, je voulais apprendre le fonctionnement des API, comprendre comment le frontend communique avec le backend, comment le backend communique avec une base de données et comment fonctionne l'authentification.

## 2. Fonctionnalités principales

- Création de comptes et authentification.
- Publication et gestion des annonces d'objets perdus et trouvés.
- Recherche et filtrage des annonces.
- Ajout et stockage des photos.
- Matching intelligent basé sur le texte et les images.
- Demandes de contact privées.
- Partage des adresses e-mail avec consentement.
- Tableau de bord personnel.
- Interface adaptée aux ordinateurs et aux téléphones.

Le frontend utilise Angular et TypeScript. Le backend utilise Node.js et Express, avec MongoDB Atlas comme base de données. Les photos sont stockées sur Amazon S3 et les analyses intelligentes utilisent les API OpenAI.

## 3. Les parties remarquables du projet

La fonctionnalité qui me plaît le plus est le matching intelligent entre les objets perdus et trouvés.

Contrairement à un simple site d'annonces, mon application utilise l'intelligence artificielle pour proposer automatiquement des correspondances.

Le matching repose sur quatre critères :

| Critère | Pondération de base |
|---|---:|
| Similarité textuelle | 25 % |
| Similarité visuelle | 30 % |
| Proximité géographique | 35 % |
| Proximité temporelle | 10 % |

Le système utilise les embeddings pour comparer les descriptions et l'analyse visuelle pour comparer les caractéristiques des objets. Il prend également en compte la distance et les dates.

Un autre aspect important est la confidentialité. Les utilisateurs peuvent envoyer des demandes de contact sans rendre leurs coordonnées publiques. Le partage de leur adresse e-mail nécessite leur consentement.

## 4. Organisation du développement

J'ai divisé le développement en plusieurs missions pour faciliter l'organisation des tâches et tester chaque fonctionnalité avant de trop avancer.

Cette méthode m'a permis de détecter les problèmes progressivement avant de passer aux fonctionnalités suivantes.

Pour réaliser ce projet, j'ai utilisé deux agents d'intelligence artificielle :

- **Codex :** principalement pour le développement, les tests et la correction des erreurs.
- **Claude Code :** pour analyser le travail réalisé, proposer des améliorations et améliorer le design.

J'ai participé à la définition des fonctionnalités, à l'organisation des missions et à la validation des résultats.

Les différentes étapes du développement sont documentées dans le fichier [REPORT.md](REPORT.md).

## 5. Difficultés rencontrées

Ma principale difficulté était la compréhension du code, car certaines technologies utilisées étaient nouvelles pour moi.

Une autre difficulté concernait le matching. Lors d'un test, l'application avait proposé une paire de baskets comme correspondance à une veste en cuir avec un score de 73,9 sur 100.

Pour corriger ce problème, nous avons ajouté une vérification de la compatibilité des catégories et de la cohérence entre le texte et les photos, ainsi qu'un seuil minimal de similarité de l'objet.

Sur un jeu de test synthétique, ces améliorations ont permis de faire passer la précision de 26,7 % à 72,7 % et de réduire le nombre de faux positifs de 22 à 3.

Ces résultats restent limités au jeu de données utilisé et ne garantissent pas les mêmes performances dans des conditions réelles.

La version finale a également été validée avec 118 tests automatisés.

## 6. Limites et améliorations futures

J'aimerais ajouter une section de messagerie privée entre la personne qui a perdu un objet et celle qui l'a trouvé. Pour le moment, la communication repose sur le partage de l'adresse e-mail après consentement.

J'aimerais également améliorer le matching pour mieux distinguer les objets similaires et réduire les mauvaises correspondances.

La vérification des adresses e-mail et la récupération des mots de passe ont été développées et testées en local, mais l'envoi d'e-mails reste désactivé en production.

---

## 7. Installation et démarrage

Le projet nécessite Node.js 24 et npm.

Depuis la racine du projet, installer les dépendances :

```bash
npm --prefix frontend ci
npm --prefix backend ci
```

Copier `backend/.env.example` vers `backend/.env` et renseigner les variables d'environnement nécessaires.

Compiler et démarrer l'application :

```bash
npm --prefix frontend run build
npm --prefix backend run build
npm --prefix backend start
```

L'application est ensuite accessible sur `http://localhost:3000`.

Pour davantage d'informations sur la configuration et les tests, consulter [TECHNICAL_GUIDE.md](TECHNICAL_GUIDE.md).

## Documentation

- [TECHNICAL_GUIDE.md](TECHNICAL_GUIDE.md) — Installation et documentation technique.
- [REPORT.md](REPORT.md) — Parcours de développement, difficultés et résultats.
- [SPEC.md](SPEC.md) — Spécifications du projet.
- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) — Design de l'application.
- [AGENTS.md](AGENTS.md) — Instructions utilisées pendant le développement.

## Démonstration

- [Application en ligne](https://findback-ai-tgu4.onrender.com)
- Vidéo YouTube de démonstration : à ajouter.
- Vidéo YouTube d'explication technique : à ajouter.