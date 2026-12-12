# FindBack AI — Functional Specification

**Version:** 1.2 — MVP  
**Status:** Revised baseline incorporating approved scope changes  
**Development budget:** 20 hours (target, not guarantee)

## 1. Problem Statement

Lost and found announcements are scattered across messaging groups, social networks and traditional platforms. Manual searches are time-consuming, and differences in wording or missing photos make relevant reports difficult to identify.

FindBack AI centralizes reports and identifies potential matches using textual meaning, visual attributes when available, approximate location and date. It assists recovery without claiming to establish ownership.

## 2. Value Proposition

Help people recover lost belongings through automatic, explainable matching of lost and found reports, followed by a privacy-conscious contact process.

## 3. Target Users

- Primary audience: students and campus communities, with possible expansion to the general public.
- A single account can report both lost and found objects. LOST and FOUND are report types, not account roles.
- Ordinary users manage their own reports and contact requests. Administrative moderation is a future extension; public self-registration must never grant administrative privileges.

## 4. Project Objectives

- OBJ01: Centralize lost and found reports.
- OBJ02: Reduce manual search through automatic matching.
- OBJ03: Explain match scores and show evidence availability.
- OBJ04: Facilitate private, consent-based contact.
- OBJ05: Protect personal information and prevent unauthorized changes.
- OBJ06: Deliver a responsive, deployed, demonstrable prototype with tests and documentation.

## 5. Functional Requirements

| ID | Requirement | Priority |
|---|---|---|
| FR01 | Register, log in and log out using a single user account. | Must |
| FR02 | Create LOST and FOUND reports. | Must |
| FR03 | Accept title, description, category, approximate location and event date; allow one optional photo. | Must |
| FR04 | Upload, display and remove one optional image per report. Strip image metadata on the server before storage, display or AI analysis. | Must |
| FR05 | Browse active reports with text search, LOST/FOUND filtering and pagination. | Must |
| FR06 | View, edit, close and delete one's own reports. | Must |
| FR07 | Generate and cache semantic embeddings of the title and description. Invalidate the cached embedding when either field changes. | Must |
| FR08 | Automatically rank eligible matches using configurable minimum text and overall scores. Refresh matches after relevant changes or successful analysis. | Must |
| FR09 | Display criterion scores, explanations and evidence completeness. | Must |
| FR10 | Send a private contact request with a short message and non-public ownership evidence when appropriate. | Must |
| FR11 | View incoming/outgoing requests and their status. The recipient may accept or reject pending requests. Cancel pending requests when an associated report closes or is deleted. | Must |
| FR12 | After acceptance, reveal each contact detail only to the involved parties and only with explicit consent from the person sharing it for that request. | Must |
| FR13 | Show text and photo analysis status separately. Let the report author retry failed analysis without repeating successful work. | Must |
| FR14 | Provide a responsive home/catalog, report form, report details, personal reports, matches and contact requests views. | Must |
| FR15 | Email notifications, advanced moderation, interactive map and real-time chat. | Later |
| FR16 | Extract structured visual attributes from each uploaded photo using a multimodal AI API. Cache the attributes and compare them deterministically. | Must |

### 5.1 Report fields

Required: title, description, category, type (LOST/FOUND), approximate location and event date. Optional: one photo and private distinguishing details. Contact details for sharing and consent belong to the contact request. System-managed: report ID, author, timestamps, report status and analysis status.

Event dates are civil dates from `2020-01-01` through the current day in `Europe/Paris`, inclusive. The minimum accommodates historical campus reports while rejecting implausible dates. The type is fixed at publication. Existing reports retain their stored event date for display and must meet the current date rule when edited.

Use a small controlled list of locations with known approximate coordinates for the campus/nearby pilot. Do not require GPS or display a precise home address. Do not publish serial numbers, identity documents, wallet contents or other ownership secrets. Photos should not expose personal information.

#### SophiaTech pilot zones

| Stable ID | French label | Latitude | Longitude |
|---|---|---:|---:|
| `LUCIOLES` | Site des Lucioles | 43.61714 | 7.06451 |
| `TEMPLIERS` | Campus des Templiers — zone centrale | 43.61517 | 7.07151 |
| `LEARNING_CENTRE` | Learning Centre — Bibliothèque | 43.61477 | 7.07171 |
| `POLYTECH_A` | Polytech — Bâtiment A | 43.61594 | 7.07233 |
| `POLYTECH_C` | Polytech — Bâtiment C | 43.61579 | 7.07189 |
| `EURECOM` | EURECOM | 43.614376 | 7.070450 |
| `PARKING_P4` | Parking P4 Bas | 43.61490 | 7.07065 |

These are project-approved approximate reference points for the pilot, supplied from OpenStreetMap/Mapcarta and the official EURECOM website. They do not indicate where any individual object was lost or found, and the pilot carries no official university approval. Express stores the stable zone ID on each listing and resolves it against the centralized server configuration for future geographic matching. Clients submit the ID and receive the French labels. GPS and client-supplied coordinates are excluded.

### 5.2 Lifecycle and contact

Reports: ACTIVE → CLOSED; authors may delete their own reports. CLOSED and deleted reports are excluded from matching.

Only active reports can be edited. A closed report or attempted type change returns `409` to the author. The pilot starts at 20 effective listing writes per rolling hour and 10 active listings per account, both configurable. Closing or deleting releases an active slot. Validation failures, no-ops and rejected transactions leave the quota unchanged. The quota decision and write must be atomic.

Text and photo analysis each follow PENDING → PROCESSING → COMPLETED or FAILED. Photo analysis is skipped when there is no photo. The author may retry failed analysis, and abandoned processing must be recoverable. Editing the title or description invalidates the text embedding. Replacing or removing the photo invalidates its visual attributes. Queue fresh analysis for changed inputs that still exist and ignore late results for outdated inputs. Date or location changes refresh scores using cached evidence.

Contact requests: PENDING → ACCEPTED, REJECTED or CANCELLED. Only the recipient may accept or reject. The system cancels pending requests when an associated report closes or is deleted. Prevent self-requests, duplicate pending requests and new requests for closed reports. Private ownership evidence is visible only to the involved parties. Acceptance establishes permission to share only the details each party explicitly consented to share.

Mission 7 uses two active reports with distinct owners, opposite types, and a valid lost/found date order. The sender must own the source report. A recommendation is optional. The sender may cancel a pending request. All terminal states are final. Only participants can read request-specific messages and evidence, rendered as plain text. A request accepts a message of up to 500 characters and optional evidence of up to 300 characters. The form warns against sensitive personal information and uses a separate control for email sharing.

The only shareable detail is the account email displayed beside an unchecked consent checkbox. Consent is per participant and request, and only takes effect when the recipient accepts. Either participant may withhold consent. If neither shares an email, acceptance opens no communication channel. Closure or deletion clears contact sharing and cancels pending requests atomically. Participants can still read their request history.

The pilot allows five successful sends per account in a rolling hour, twenty outgoing requests pending per account, and a 24-hour cooldown for the same listing pair after rejection or cancellation. The pair is unordered for duplicate and cooldown checks. Contact routes require the existing authenticated session and follow the current email verification enforcement setting.

## 6. Business Rules

- BR01: An authenticated user can create either report type.
- BR02: Enforce report ownership and contact request access on the server. Only the report author may modify, close or delete their report.
- BR03: A photo is optional. Score visual similarity only when at least three attributes have known values in both photos. Remove image metadata, including GPS data, before storage, display or submission to the AI provider.
- BR04: Match only opposite report types, with distinct authors.
- BR05: Found event date must be on or after lost event date, using consistent calendar-date semantics. This is a hard constraint for the MVP; users may correct inaccurate dates.
- BR06: Match only active reports.
- BR07: Contact details and private ownership clues are never public. Sharing a contact detail requires both an accepted request and explicit consent from the detail's owner for that request.
- BR08: Only the recipient may accept or reject a pending request. Cancelled and rejected requests cannot be accepted or reveal contact details.
- BR09: Explanations must reflect the actual computed criteria, not invented LLM reasoning.
- BR10: Similarity is not probability, identity confirmation or proof of ownership.
- BR11: The server validates all inputs even if the frontend also validates them.
- BR12: AI failure must not prevent saving, browsing or searching reports. If visual analysis is unavailable, apply both thresholds using current text evidence and the remaining criteria.
- BR13: Recommend a match only when a current semantic text score is available and both configured thresholds are met.

## 7. AI Matching Engine

### 7.1 Hybrid design

Use semantic text embeddings from the same model for both reports. Use a multimodal AI API to extract category, dominant color, material and shape into a fixed schema. Validate the response and allow unknown values. Application code computes filtering, similarity, normalization, ranking and explanations.

### 7.2 Filtering (hard constraints)

Reject candidates that have the same report type, same author, inactive status, or a found date earlier than the lost date. Apply these filters before costly comparisons. Location remains a soft constraint, not a city-equality filter.

Mission 6.2 adds a compatibility check before ranking. Reject a pair for object category only when both current photos provide clear subtypes from explicitly incompatible families and the public text corroborates at least one of those families. Missing, partial, ambiguous and legacy coarse visual fields cannot establish incompatibility. Flag a clear conflict between the public title and photo to the listing's owner only, with an action to edit the listing.

### 7.3 Scoring (soft constraints)

All criterion scores are bounded to [0, 100]. Use the following base weights for the MVP.

| Criterion | Weight | Proposed calculation |
|---|---:|---|
| Visual characteristics | 30% | Percentage of comparable attributes that match |
| Text semantics | 25% | 100 × max(0, cosine similarity), clipped to 100 |
| Geographic proximity | 35% | 100 × exp(-distanceKm / 20) |
| Temporal proximity | 10% | 100 × exp(-daysElapsed / 7) |

Geographic distance is straight-line distance between approximate coordinates (Haversine). Time difference is nonnegative calendar days. The 20 km and 7 day constants are proposed initial settings, not validated optimal values.

Normalize attribute values before comparing them. Compare fields with known values in both photos. With at least three comparable fields, the reference scorer gives each field equal weight. The Mission 6.2 scorer gives material weight 2, brand and distinguishing features weight 3 each, and category, shape, colors and pattern weight 1 each. The visual score is 100 × matching field weights / comparable field weights. With fewer than three comparable fields, mark visual evidence as insufficient, omit its score and normalize the remaining available weights. A separate object score uses only the available text and visual criteria with their base weights. A candidate needs at least 58/100 on this object score before geographic and temporal proximity can contribute to the overall score.

### 7.4 Missing data and normalization

Let A be the set of available criteria, w_i their original weights (fractions), and s_i their scores (0–100).

```text
matchScore = sum(w_i * s_i for i in A) / sum(w_i for i in A)
completeness = 100 * sum(w_i for i in A)
```

With all four criteria available, completeness is 100% and the base weights apply. If visual evidence is unavailable and the other three criteria are available, completeness is 70% and the effective weights are 35.71% text, 50% geography and 14.29% time. Mark unavailable evidence in the explanation. A missing current text score makes the pair ineligible for recommendation.

### 7.5 Ranking and explanations

Require both a text score of at least 50/100 and an overall normalized score of at least 60/100 by default. Configure both thresholds independently, accept values from 0 to 100 inclusive, and compare scores before rounding. Test both thresholds at their boundaries and with non-default settings.

Select up to five candidates by descending overall score, then evidence completeness, then a stable report identifier. For the returned candidates only, the ranking can discount positive visual similarity above 50 where distinctive details are lacking. Equal brand and material each contribute half support. A shared visible distinctive feature contributes full support. Multiply the unsupported share of the positive visual contribution by 0.5 and subtract it from the ranking score. Preserve the selected candidate set, overall score, eligibility thresholds, completeness and text-only fallback. Mark weak visual evidence and missing comparable photo evidence as « À vérifier ». Explain each result using the computed scores, available evidence, approximate distance and elapsed days. Keep private ownership clues out of explanations.

### 7.6 Reliability and cost

Save reports independently of AI availability. Cache successful embeddings by title, description and embedding model, and visual attributes by sanitized photo content, multimodal model and extraction schema version. Reuse the current cache entries when ranking and retry only failed analysis. Use timeouts, validate provider responses, keep API secrets server-side and limit repeated requests. Send only the public title and description for embeddings and only the sanitized photo for visual extraction. Keep contact details and private ownership evidence out of both requests.

Text changes advance the text input version atomically with the report edit. Date, location and category changes advance the matching version without invalidating the text embedding. Accept results only through a conditional write for the current relevant input version and an active report. Before enabling provider calls, reserve a separate persistent provider budget and deduplicate work by report, input identity, and model across retries and workers. Report write limits provide an additional bound on user-driven changes.

### 7.7 Evaluation

Use synthetic pairs covering paraphrases, similar-looking unrelated items, incompatible dates, distant locations, missing photos and unknown attributes. Review false positives and false negatives. Record limitations and any threshold changes in REPORT.md.

## 8. Non-functional Requirements

- Security: hash passwords; verify JWTs and expiration server-side; enforce object ownership and request participant access; validate inputs and image types/sizes; rate-limit sensitive and AI endpoints; keep secrets out of source control; use HTTPS in deployment.
- Sessions: expire after 15 minutes without renewal and after at most eight hours from sign-in. Allow same-origin renewal within five minutes of expiry for a valid, unrevoked session. Rotate sessions on sign-in and revoke them on logout. Recover an interrupted listing editor with same-account reauthentication and an in-memory draft.
- Privacy: minimize public data, use approximate locations, keep ownership evidence private, require explicit consent for contact sharing, strip image metadata before storage or display, and remove associated images/data on deletion according to a documented policy.
- Usability: responsive layout, clear navigation, accessible labels, keyboard-operable controls, loading/empty/error states and understandable feedback.
- Performance: paginated catalogue, bounded upload size (initially 5 MB), cached AI analysis and bounded candidate comparisons for the pilot.
- Reliability: graceful degradation during AI failures; no fake analysis; clear retry behavior; safe handling of network/storage errors.
- Maintainability: separate authentication, reports, media, matching and contact responsibilities; readable TypeScript/JavaScript; documented decisions and interfaces.
- Testability: automated tests for new features, particularly validation, authorization, matching and state transitions; run tests and record actual results.
- Cost efficiency: avoid redundant provider calls; enforce a configurable usage limit and document external-service costs and limits.
- Deployment: demonstrate the frontend and backend via HTTPS with persistent database and image storage and environment-based configuration. Use only synthetic data for the initial deployed demonstration.

### 8.1 Approved UI/UX design

- **Navigation and layout.** Use a shared header for the catalogue, publishing, personal reports, contact requests and account actions. Keep Publish visible on mobile. Show up to three card columns on desktop and one on mobile. Use a single column for forms.
- **Pages and report cards.** Combine home and catalogue. Provide sign-in and registration, a shared create/edit form, report details, personal reports, matches for the selected report and incoming/outgoing requests. Cards show a photo or labeled placeholder, a text badge for LOST or FOUND, the title, approximate location and event date.
- **Match explanations and feedback.** Show overall similarity and evidence completeness separately. Expand a match to see criterion scores, available evidence, approximate distance, elapsed days and any weight adjustments. Show distinct text and photo analysis statuses and allow the author to retry failures. Provide loading, empty, success and error states, and preserve form inputs after recoverable errors.
- **Accessibility and privacy.** Give controls clear labels, visible keyboard focus and accessible status feedback. Use text alongside color. Distinguish public fields from private evidence. Keep consent unchecked by default and let recipients accept without sharing their own contact details. Explain where photos are used and ask users to exclude personal information from images.
- **Visual identity.** Use [Midnight Violet](DESIGN_SYSTEM.md) with Inter, obsidian and midnight navy backgrounds, dark cards, pearl-white text and lavender primary actions. Display LOST as « Objet perdu » in lavender `#C4B5FD` on deep violet `#241044`. Display FOUND as « Objet trouvé » in mint `#6EE7B7` on deep green `#103328`. Always include the text label. Keep object photos fully visible in a consistent 4:3 frame.

## 9. User Stories

| ID | As a user, I want to… | So that… |
|---|---|---|
| US01 | Register and log in | I can manage my activity securely. |
| US02 | Report a lost object | Others can help me recover it. |
| US03 | Report a found object | Its owner can locate it. |
| US04 | Add an optional photo | Identification is easier. |
| US05 | Search and filter reports | I can browse relevant objects. |
| US06 | Receive ranked potential matches | I spend less time searching. |
| US07 | Understand match explanations | I can assess the evidence myself. |
| US08 | Send a private contact request | I can discuss a possible recovery. |
| US09 | Accept or reject incoming requests | I retain control over contact sharing. |
| US10 | Edit, close or delete my report | My information remains accurate. |
| US11 | Retry failed analysis | I can obtain matches without reposting. |

## 10. Acceptance Criteria

| ID | Scenario | Expected result |
|---|---|---|
| AC01 | Register/login with valid credentials | Account is created; valid login grants authenticated access; plaintext password is never stored. |
| AC02 | Invalid login or missing/invalid token on protected operation | Access denied; no protected data or mutation. |
| AC03 | Submit valid LOST or FOUND report without photo | Report saved and shown in catalogue even if AI is down. |
| AC04 | Submit missing title/description, invalid type/date/location directly to API | Server rejects invalid input; no invalid report saved. |
| AC05 | Upload a supported image with metadata, then an oversized or unsupported file | The stored, displayed and provider-bound image contains no original metadata, including GPS data. Invalid files are rejected safely. |
| AC06 | User B attempts to edit/delete User A's report | Request denied (403 or privacy-preserving 404); report unchanged. |
| AC07 | Search by text, filter by LOST/FOUND and navigate catalogue pages | Results contain only active reports that meet the search and type filter. Pagination works. |
| AC08 | Compare same-type, same-author, closed or chronologically incompatible reports | Candidate excluded regardless of similarity. |
| AC09 | Compare compatible near and distant reports with identical other scores | Near report ranks higher; distance alone does not exclude candidate. |
| AC10 | Score pairs with three, two, one and zero comparable visual attributes, and with one photo missing | With at least three comparable attributes and all criteria available, apply weights of 30/25/35/10. Below three, mark visual evidence as insufficient, omit the visual score, normalize the remaining weights and show 70% completeness when the other criteria are available. |
| AC11 | Test missing text scores, scores below each threshold, scores exactly at both thresholds and changed thresholds | Missing text and a score below either minimum exclude the pair. Equality meets the corresponding threshold. Non-default configuration changes eligibility. |
| AC12 | View ranked match | Score and explanation agree with actual calculation; no private data leaked. |
| AC13 | Simulate text and visual API failures separately, then retry as the author | The catalogue and search remain available. Text failure blocks recommendations without a current embedding. Visual failure allows matching with remaining evidence. Show the failed status and refresh matches after retry without repeating successful analysis. |
| AC14 | Send contact request | Pending request visible only to sender and recipient; public contact details remain hidden. |
| AC15 | Unauthorized user or sender attempts acceptance; recipient rejects | Unauthorized action denied; rejected request reveals no contact details. |
| AC16 | Accept a request with consent from one party only, then test access as a third party | Only the two participants can see the consenting party's shared detail. The other detail stays private. |
| AC17 | Close or delete a report with a pending request | Its matches disappear. The request becomes CANCELLED and cannot be accepted or reveal contact details. New requests are blocked. |
| AC18 | Reuse unchanged inputs, edit text, replace or remove the photo, and edit only the date or location | Unchanged analysis is reused. Text edits invalidate only embeddings. Photo changes invalidate only visual attributes. Removing a photo triggers no visual call. Stale results are ignored. Date and location edits recompute scores without an AI call. |
| AC19 | Open the deployed app on desktop and mobile | The core journey works over HTTPS using only synthetic data and includes a ranked pair with a computed visual score. |
| AC20 | Run automated tests and review documentation | Actual test outcomes recorded; known failures and limitations disclosed. |
| AC21 | Analyze a photo through the multimodal API and compare structured results with matches, differences and unknown values | Store only validated attributes. With at least three comparable fields, visual similarity equals the weighted percentage defined in section 7.3. Invalid responses enter the failed analysis state. |

## 11. MVP Scope and Delivery

The 20-hour target prioritizes a working end-to-end journey over feature breadth:

1. Register/login; create two reports with different accounts.
2. Upload and display an optional photo with metadata removed. Browse active reports with text search, type filtering and pagination.
3. Extract and cache visual attributes for uploaded photos, generate and cache text embeddings, and rank matches using visual, text, location and time evidence. Apply hard constraints and both score thresholds, explain normalized scores and support retry after AI failures.
4. Send, accept or reject private requests. Share details with explicit consent after acceptance and cancel pending requests on report closure or deletion.
5. Deliver a responsive HTTPS demo using synthetic data, with automated tests, README.md and REPORT.md.

Development method: review specifications, propose UI, define architecture, split implementation into missions, implement one approved mission at a time, add/run tests for new features, review changes and update REPORT.md. The specific technology and agent instructions belong in the architecture and agent documents, not in this specification except where necessary to express constraints.

## 12. Out of Scope

- Native mobile application, real-time chat and email/push notifications.
- Full administration/moderation dashboard and social friend network.
- Interactive maps, continuous GPS tracking and worldwide geocoding.
- Multiple images per report, direct image embeddings, custom model training or autonomous multi-agent matching.
- Guaranteed object identification, automated ownership verification or automatic disclosure of contact details.
- Production-scale infrastructure, formal security audit and unrestricted public launch.

## Approval and Open Decisions

Evaluate the specified weights, distance/time decay constants, thresholds, image limit and five-result cap using synthetic data. Confirm the storage recommendation below, the pilot location list, the OpenAI models and the retention/deletion policy before the relevant missions. Public launch requires additional moderation, abuse prevention, privacy review and operational readiness.

## 13. Architecture technique du MVP

- **Une seule origine HTTPS.** Un service Render exécute Express sur Node.js et sert à la fois Angular compilé et l’API REST sous `/api`. Le code est en TypeScript. `frontend/` regroupe navigation, pages et composants partagés. `backend/` regroupe les modules session, annonces, photos, rapprochement et demandes de contact. Le navigateur communique uniquement avec Express.
- **Données et accès.** MongoDB Atlas et Mongoose conservent les comptes, les annonces et les demandes. Une annonce référence son auteur, une photo facultative et deux états d’analyse avec leurs résultats en cache. Une demande référence les deux annonces et les deux participants, avec un consentement distinct pour chacun. Express hache les mots de passe avec bcrypt, vérifie le JWT de courte durée en cookie `HttpOnly`, `Secure` et `SameSite=Lax`, contrôle l’origine des écritures, valide les entrées, limite les requêtes sensibles et vérifie les droits sur chaque ressource. L’API publique expose uniquement les champs autorisés.
- **Photos persistantes.** S3 fournit le stockage d’objets et permet de bloquer l’accès public au niveau du bucket. Cloudinary ajoute des transformations et une diffusion optimisée, mais son mode `private` peut exposer par défaut des variantes transformées. Le mode `authenticated` protège aussi ces variantes et impose une diffusion signée. **Recommandation pour le MVP** — un bucket S3 privé, un seul format d’image nettoyé par Express et une route de lecture sur la même origine. Ainsi, Express applique les droits de l’annonce à chaque lecture. Ce choix demande de configurer les droits AWS et fait transiter les images par le serveur, un coût acceptable pour la démo. Le serveur réencode la photo avec Sharp avant stockage et avant envoi à OpenAI. Il reprend le nettoyage du stockage si un retrait échoue. [S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html) · [Cloudinary](https://cloudinary.com/documentation/control_access_to_media)
- **Analyse IA récupérable.** Express enregistre l’annonce et les états `PENDING` dans MongoDB. Une boucle dans le même processus prend atomiquement une analyse à traiter, avec une date d’expiration pour la reprendre après un arrêt. Les appels OpenAI ont un délai maximal et un quota. Le texte public alimente les embeddings et la photo nettoyée alimente l’extraction structurée. Les résultats validés sont enregistrés seulement si la version de l’entrée et la prise en charge sont toujours courantes. Les deux caches sont indépendants. L’auteur peut relancer une analyse en échec. MongoDB conserve le travail en attente entre les redémarrages.
- **Rapprochement et contact.** Express filtre les candidats, classe à la lecture avec les quatre poids et les deux seuils de la section 7, puis expose les scores et explications à Angular. Le catalogue reste accessible pendant une panne IA. Les opérations de contact préservent les droits, le consentement et l’annulation des demandes en attente lors de la clôture ou de la suppression d’une annonce.

## 14. Plan de missions — cible de 20 heures

Chaque mission est soumise à l’approbation du porteur du projet avant de commencer. À la fin, présenter une démonstration courte, expliquer les décisions importantes et les fichiers modifiés, exécuter les tests requis et consigner leurs résultats réels dans `REPORT.md`. Attendre les instructions avant la mission suivante. Les durées incluent les tests et la mise à jour du rapport. Les accès Render, MongoDB Atlas, S3 et OpenAI doivent être disponibles au début de la mission qui en dépend.

### M1 — Socle et premier déploiement · 2 h

- **Objectif et prérequis.** Valider le trajet navigateur → serveur → base. Approbation de la mission et accès Git, Render et Atlas.
- **Tâches.** Initialiser Angular et Express en TypeScript, connecter Mongoose, configurer les secrets par environnement, servir Angular sur la même origine et déployer une page minimale.
- **Livrables et acceptation.** Structure du dépôt, commandes documentées et URL HTTPS. La page s’ouvre, `/api/health` indique l’état du service et les routes Angular se rechargent correctement.
- **Tests requis.** Validation de la configuration, état de santé avec base disponible et indisponible, démarrage local et contrôle HTTPS sur Render.

### M2 — Comptes et session · 2 h

- **Objectif et prérequis.** Permettre l’inscription, la connexion et la déconnexion. M1 validée.
- **Tâches.** Ajouter le modèle utilisateur, le hachage bcrypt, le cookie JWT, les contrôles d’origine, les limites de connexion et les écrans Angular.
- **Livrables et acceptation.** API de session et formulaires. Un compte peut ouvrir puis fermer sa session. Une requête protégée exige une session valide.
- **Tests requis.** Validation de l’inscription, doublon d’e-mail, mot de passe invalide, JWT absent ou expiré, origine refusée et déconnexion.

### M3 — Annonces et catalogue · 3 h

- **Objectif et prérequis.** Publier et retrouver des annonces en texte. M2 validée et zones du campus confirmées.
- **Tâches.** Implémenter les annonces LOST/FOUND, les pages de création, détail et gestion, la recherche textuelle, le filtre par type, la pagination, la modification, la clôture et la suppression.
- **Livrables et acceptation.** Un utilisateur retrouve son annonce active dans le catalogue et la gère depuis son espace. Le catalogue exclut les annonces closes et les champs privés.
- **Tests requis.** Entrées invalides, recherche et pagination, exclusion des annonces inactives, accès public filtré et modifications réservées à l’auteur.

### M4 — Photos persistantes · 2 h

- **Objectif et prérequis.** Gérer une photo facultative par annonce. M3 validée et bucket S3 privé accessible au serveur.
- **Tâches.** Ajouter aperçu, envoi, remplacement et retrait. Détecter le format réel, limiter taille et dimensions, réencoder sans métadonnées et servir la photo via Express. Prévoir le nettoyage des fichiers remplacés ou retirés.
- **Livrables et acceptation.** Les cartes et les détails affichent la photo ou un emplacement de remplacement. Seul l’auteur peut modifier la photo. Le fichier stocké est nettoyé et le bucket bloque l’accès public direct.
- **Tests requis.** Image valide, métadonnées GPS retirées, fichier trop volumineux ou invalide, contrôle des droits et reprise après échec du nettoyage. Vérifier la persistance avec le bucket réel.
- **Paramètres de mise en œuvre.** Une seule image fixe JPEG, PNG ou WebP par annonce. Limites de 5 Mio, 6 000 pixels par côté et 20 mégapixels décodés. Express stocke uniquement le WebP nettoyé, limité à 1 600 pixels par côté, dans un bucket S3 privé. La photo d’une annonce active suit la visibilité du catalogue. Celle d’une annonce clôturée reste accessible à l’auteur. Les modifications d’image partagent les quotas d’écriture. Le remplacement et le retrait avancent atomiquement la version visuelle; le nettoyage des objets est repris à partir de MongoDB.

### M5 — Embeddings et premier classement · 3 h

- **Objectif et prérequis.** Obtenir une correspondance explicable entre deux comptes. M3 et M4 validées, clé et modèle OpenAI disponibles.
- **Tâches.** Ajouter la boucle d’analyse récupérable, les embeddings en cache, la relance par l’auteur et le classement déterministe. Afficher l’état et le détail du score dans Angular.
- **Livrables et acceptation.** Deux annonces synthétiques compatibles peuvent être rapprochées par texte, lieu et date. Les deux seuils s’appliquent, les poids se renormalisent en l’absence de visuel et le catalogue reste utilisable pendant une panne.
- **Tests requis.** Contraintes d’éligibilité, seuils par défaut et configurés aux valeurs limites, classement et explication, cache, modification du texte, reprise après interruption, résultat obsolète ignoré et panne d’embeddings.

### M6 — Analyse visuelle et score hybride · 2 h

- **Objectif et prérequis.** Compléter le moteur MVP avec les quatre critères. M4 et M5 validées et modèle multimodal disponible.
- **Tâches.** Réutiliser la boucle d’analyse pour extraire les attributs de la photo nettoyée. Valider et mettre en cache le résultat, comparer les champs connus et afficher séparément l’état de l’analyse photo.
- **Livrables et acceptation.** Avec au moins trois attributs visuels comparables et tous les critères disponibles, une paire affiche les poids 30/25/35/10 et une complétude de 100 %. En dessous de trois attributs comparables, l’interface indique que les éléments visuels sont insuffisants et le moteur renormalise les poids des critères disponibles.
- **Tests requis.** Attributs égaux, différents et inconnus, validation de la réponse IA, remplacement et retrait de photo, isolation des deux caches, panne visuelle et relance ciblée. Vérifier une extraction réelle sur une photo synthétique.

### M6.1 — Vérification d’e-mail et récupération de compte · À estimer

- **Vérification de la propriété de l’adresse.** Envoyer un lien de vérification à l’adresse inscrite. Marquer l’adresse comme vérifiée uniquement quand le titulaire utilise le lien avec succès. Une adresse au format valide ne constitue pas une preuve de contrôle de la boîte de réception.
- **Liens et renvoi.** Utiliser des liens HTTPS à jeton aléatoire, à durée limitée et à usage unique. Stocker uniquement l’empreinte du jeton côté serveur, le lier au compte, à l’adresse et à l’action prévue, puis le consommer de façon atomique. Permettre le renvoi de l’e-mail de vérification et invalider le lien précédent lorsqu’un nouveau lien est émis.
- **Autorisations et comptes existants.** Quand l’obligation de vérification est activée, exiger côté serveur un compte vérifié pour publier une nouvelle annonce et utiliser les fonctions de contact. Traiter les comptes existants sans preuve de vérification comme non vérifiés. Leur permettre de se connecter, de gérer leurs annonces existantes et de demander un lien. L’envoi et l’obligation de vérification sont désactivés par défaut. Activer l’obligation uniquement après avoir validé la réception des e-mails réels. Lorsque l’obligation est désactivée, la publication reste accessible sans vérification.
- **Récupération du mot de passe.** Prévoir une réinitialisation par lien HTTPS à jeton distinct, sécurisé, expirant et à usage unique. Une réinitialisation réussie révoque les sessions existantes. Les réponses aux demandes de récupération ne révèlent pas si l’adresse correspond à un compte.
- **Limitation et prévention des abus.** Limiter les envois, renvois et tentatives par compte ou adresse et par source réseau. Appliquer un délai entre les renvois et protéger les jetons contre le rejeu, la divulgation dans les journaux et l’utilisation pour une autre action. L’inscription renvoie la même confirmation pour une adresse nouvelle ou existante. La connexion explicite reste distincte.
- **Tests requis.** Vérifier les liens valides, expirés, déjà utilisés et remplacés, les droits de publication et de contact avant et après vérification, les comptes existants, la réinitialisation, la révocation des sessions et les limites anti-abus.

### M6.2 — Cohérence multimodale et classement

- **Données.** Normaliser un vocabulaire bilingue borné de types d’objets. Les nouvelles analyses photo renvoient un sous-type borné et un état d’observabilité. Les analyses de première version restent lisibles et leur catégorie reste un signal visuel général. Le propriétaire peut demander une mise à niveau ciblée dans les quotas existants.
- **Acceptation.** Rejeter une veste rapprochée de baskets lorsque les preuves suffisamment spécifiques se contredisent. Vérifier la rétention des vrais rapprochements du jeu figé, dont les cas sans photo et avec vue incertaine. Publier les métriques et les exclusions sur les jeux séparés de validation et de test.
- **Classement final.** Vérifier l’ajustement des preuves visuelles faibles sur un nouveau jeu figé d’annotations issues de photos. Conserver les candidats de référence et distinguer l’ordre du classement, la similarité et la complétude. Signaler les rapprochements à vérifier et documenter les faux positifs persistants.

### M7 — Demandes privées et consentement · 3 h

- **Objectif et prérequis.** Relier deux utilisateurs en protégeant les coordonnées. M3, M6 et M6.1 validées.
- **Tâches.** Ajouter l’envoi, les listes reçues et envoyées, l’acceptation, le refus et l’annulation. Contrôler les participants, les doublons en attente, l’état des annonces et le consentement facultatif de chaque partie.
- **Livrables et acceptation.** Deux utilisateurs réalisent le parcours de contact. L’acceptation fonctionne sans partage de coordonnées. Une demande en attente devient `CANCELLED` si une annonce liée est fermée ou supprimée.
- **Tests requis.** Accès par un tiers, auto-demande, doublon, décision réservée au destinataire, refus, consentement unilatéral et concurrence entre clôture et acceptation.

### M8 — Démo et validation finale · 3 h

- **Objectif et prérequis.** Vérifier et livrer la démo HTTPS. M1 à M7 validées et deux comptes et jeux de données synthétiques prêts.
- **Tâches.** Déployer, exécuter la suite de tests, vérifier les états d’interface et parcourir le scénario à deux comptes sur mobile et ordinateur. Documenter les commandes, les limites et les résultats.
- **Livrables et acceptation.** URL de démo, `README.md` et `REPORT.md`. La démo montre une paire classée avec photo et score visuel, puis un contact soumis au consentement. Les annonces et photos restent disponibles après redéploiement.
- **Tests requis.** Suite automatisée complète, vérification HTTPS de bout en bout avec les services réels sur données synthétiques, reprise après panne simulée, persistance après redéploiement et contrôle clavier des écrans principaux.

**Budget.** La cible initiale de 20 h couvre les missions déjà estimées. M6.1 reste à estimer avec le porteur du projet. La cible suppose des services prêts et des écrans simples. L’analyse multimodale, les protections d’accès, les tests du parcours et le déploiement font partie du MVP.
