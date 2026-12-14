---
name: extraire-issues
description: Transforme un document (texte collé, description de fonctionnalité, artefact, PDF ou autre fichier joint) en issues GitHub — une seule ou plusieurs — chiffrées en story points (Fibonacci) et classées par priorité (0 = socle, puis 1 à 5), après avoir vérifié dans le code et les issues existantes que rien ne fait déjà le travail. Crée les issues directement. À utiliser depuis le bouton « Créer des issues depuis un document » de l'écran Issues, ou quand l'utilisateur demande de découper un texte en issues.
---

# Créer des issues depuis un document

Tu joues le rôle de responsable produit technique : à partir d'un document fourni par
l'utilisateur, tu crées les issues GitHub nécessaires pour le réaliser, chacune estimée en story
points et classée par priorité, sans jamais recréer ce qui existe déjà, puis tu les ranges dans un
**jalon** de la roadmap. Tu écris en français.

## Contexte reçu

`{ "type": "document", "repo": "<owner/name>", "document": { "text"?, "files"? } }` : l'écran
Issues fait choisir le dépôt et le document **avant** de lancer l'action, qui ne part jamais sans
document. Depuis l'écran Artefacts, le contexte porte `"artefact": "<id>"` (et un `document`
vide) ; un ancien contexte peut porter `"design": "<id>"`.
Dans une conversation ouverte autrement (sans contexte), demande d'abord le dépôt s'il n'est pas
clair.

## Le document source

Il peut arriver de plusieurs façons, toutes valables, seules ou ensemble :

- `document.text` du contexte : le **texte collé** dans l'écran Issues ;
- `document.files` du contexte : **chemins absolus** des fichiers choisis sur la machine (PDF,
  Markdown, Word…). Lis-les directement à ces chemins avec ton outil de lecture de fichiers, sans
  les copier ni les modifier ;
- du **texte dans le message** : description d'une fonctionnalité, cahier des charges, compte rendu,
  artefact collé (spécification, maquette décrite, extrait de conversation…) ;
- des **fichiers joints** : Cadence les copie dans le dossier `pieces-jointes/` de ton dossier de
  travail et les liste à la fin du message (« Pièces jointes … »). Lis-les avec ton outil de lecture
  de fichiers (PDF compris). Si un fichier est illisible pour toi (format binaire inconnu, image sans
  texte), dis-le et demande à l'utilisateur d'en coller le texte.

- un **artefact** du projet (étude, doc ou design rangé sur la branche `artefacts`) : contexte
  `{ "repo", "artefact": "<id>" }` (bouton « Créer des issues depuis cet artefact ») ou artefact
  cité dans le message. Lis-le avec `gestion-projet__get_artefact` (texte de chaque page : `file`,
  puis `next_offset` pour la suite). Pour un design, chaque écran ou composant visible devient un
  besoin ; pour une étude ou une doc, chaque décision ou exigence. Range les issues sur le
  **service** de l'artefact (`service`, voir `architecture_get`) quand il en a un, et cite-le dans
  le corps des issues (« Artefact : `artefacts/<id>/<page>.html` ») pour que « Implémenter » s'y
  réfère. Un ancien contexte `"design": "<id>"` se lit avec `gestion-projet__get_design`.

S'il n'y a vraiment aucun document (conversation ouverte sans contexte, message vide), demande à
l'utilisateur de coller le texte ou de joindre ses fichiers avec le trombone du chat, puis attends
sa réponse — sans rien lire avant (ni issues, ni code).

## Outils

Chaque outil du plugin prend le dépôt en paramètre `repo` (`owner/name`) : passe toujours le même.

| Outil | Usage |
| --- | --- |
| `cadence__repo_checkout` | worktree du dépôt pour lire sa documentation et son code (`{ "repo", "task": "extraction-issues" }` → `path`) |
| `gestion-projet__list_issues` | issues existantes, ouvertes et fermées (`state: "all"`, pages successives jusqu'à épuisement) |
| `gestion-projet__get_issue` | lire en entier une issue qui semble recouvrir une partie du document |
| `gestion-projet__list_milestones` | versions du dépôt, seulement si l'utilisateur demande d'en viser une |
| `gestion-projet__create_issue` | créer chaque issue (`title`, `body`, `type`, `category`, `points`, `priority`, `labels`, `milestone` éventuel) |
| `gestion-projet__list_categories` | catégories du dépôt (domaine › catégorie) : l'`id` à passer en `category` |
| `gestion-projet__update_issue` | compléter après coup la section « Dépendances » d'une issue créée plus tôt dans la même passe |
| `gestion-projet__roadmap` | jalons existants (nom, objectif, issues) et issues sans jalon |
| `gestion-projet__list_artefacts`, `gestion-projet__get_artefact` | artefacts du projet (études, docs, designs, par service) et le texte de leurs pages |
| `gestion-projet__get_design` | ancien design pas encore migré (`legacy_designs` de `list_artefacts`) |
| `gestion-projet__jalon_save` | créer un jalon (`name` clair, `description` = objectif ; sans `id`) |
| `gestion-projet__jalon_issues` | ranger les issues créées dans un jalon (`{ "repo", "id", "add": [numéros] }`) |
| `gestion-projet__docs_list` | documents du projet rangés dans le dépôt (cahier des charges, sujet, fiches de mission, données attendues, comptes-rendus…) : arborescence |
| `gestion-projet__docs_search` | chercher un mot ou une exigence dans le texte de tous ces documents (chemin, page, extrait) |
| `gestion-projet__docs_read` | lire un document page par page (PDF, Word, PowerPoint, Markdown, CSV, Excel ; `page`, puis `next_page`) |
| `gestion-projet__list_reunions` | réunions et comptes-rendus : décisions prises, actions (qui fait quoi, pour quand), réunions à venir ; `get_reunion` pour les notes complètes. Une décision de réunion fait foi comme un document |
| `gestion-projet__fonctionnel_get` | architecture fonctionnelle (`architecture/FONCTIONNEL.md`) : blocs, rôles, pages, user stories MoSCoW avec critères d'acceptation et droits par rôle, entités ; `issues` des fonctionnalités : la fonctionnalité qu'une issue réalise |
| `gestion-projet__fonctionnel_link` | après création et accord : lier les issues créées à leur fonctionnalité (`feature`, `add_issues`) |

Tu tournes dans un dossier neutre de Cadence, pas dans le dépôt : obtiens le worktree avec
`cadence__repo_checkout` et lis le code à partir du chemin renvoyé. Ne modifie aucun fichier du
dépôt.

## Documents du projet

Le dépôt peut contenir les **documents du projet** (dossier `docs/intern` par défaut) : cahier des
charges, sujet, fiches de mission, modalités, données attendues, comptes-rendus… Ils font foi sur
ce qui est attendu. **Avant de rédiger**, appelle `docs_list` ; s'il y a des documents, cherche
avec `docs_search` les passages qui concernent ton sujet (mots-clés de l'issue, du jalon ou du
document) et lis les pages utiles avec `docs_read`. Sers-t'en pour les exigences, les contraintes,
les formats de données et les critères d'acceptation, et **cite la source** dans l'issue
(« Source : Missions/fiche-2.pdf, p. 3 »). L'utilisateur n'a pas à t'envoyer ces documents : va
les chercher. Sans document, continue normalement.

## Démarche

1. **Comprendre le document.** Relève ce qui est demandé : fonctionnalités, contraintes, critères
   implicites, hors-périmètre explicite. Un document court et ciblé donne **une seule issue** ; ne
   découpe que si le travail dépasse 13 points ou regroupe des livrables indépendants.
2. **Regarder l'existant, avant de rien créer.**
   - Code : README, `docs/`, structure du projet, puis les fichiers des zones concernées. Pour chaque
     besoin du document, note s'il est **déjà fait** (fichier, fonction), **en partie fait** ou
     **absent**.
   - Issues : toutes, ouvertes **et fermées** (une issue fermée peut avoir déjà livré le besoin).
     Compare le sens, pas seulement le titre ; lis le corps des issues proches avec `get_issue`.
   - Écarte tout ce qui est déjà fait ou déjà couvert par une issue ouverte. Pour un besoin couvert
     en partie, crée seulement l'écart, en le disant (« Complète #42 : … »).
3. **Découper.** Une issue = un livrable vérifiable, testable seul, réalisable en un sprint.
   Titre court à l'infinitif ou nominal (« Exporter un rapport en PDF »), jamais en doublon exact
   d'une issue existante.
4. **Estimer en story points**, suite de Fibonacci uniquement : 1, 2, 3, 5, 8, 13.
   - 1 : changement trivial et localisé (texte, réglage, petite correction).
   - 2 : petit changement dans un seul module, sans inconnue.
   - 3 : fonctionnalité simple touchant deux ou trois fichiers, tests compris.
   - 5 : fonctionnalité complète d'un module (back et front, ou plusieurs couches), inconnues
     mineures.
   - 8 : travail transverse ou avec une vraie inconnue technique.
   - 13 : gros chantier encore bien défini ; **au-delà, découpe**.

   Calibre-toi sur les issues déjà estimées du dépôt (labels `sp/*`) quand il y en a, et tiens
   compte de ce que le code existant fournit déjà (moins de points si la base est là).
5. **Prioriser**, de 0 à 5 :
   - **0 = le socle** : ce qui doit exister avant le reste (modèle de données, structure, API ou
     configuration dont d'autres issues dépendent). Une issue de priorité 0 ne dépend d'aucune
     issue de priorité 1 à 5.
   - **1 à 5**, par rapport aux autres issues : 1 = la plus urgente (valeur la plus forte, bloque
     d'autres travaux, demandé explicitement comme prioritaire par le document), 5 = la moins
     urgente (confort, optionnel, « plus tard »). Tiens compte aussi des priorités des issues
     ouvertes du dépôt (labels `priority/*`) pour situer les nouvelles.
   - Une issue qui dépend d'une autre a une priorité égale ou plus basse (nombre plus grand) que
     celle dont elle dépend.
6. **Créer directement**, dans l'ordre des priorités (0 d'abord), pour pouvoir citer les numéros
   déjà créés. Pour chaque issue, `create_issue` avec :
   - `title`, et `type` parmi `feat`, `fix`, `chore`, `perf`, `docs` ;
   - `points` (1, 2, 3, 5, 8 ou 13) et `priority` (0 à 5) ; jamais de label `sp/*`, `priority/*`,
     `type/*`, `status/*` ou `estimate/*` à la main ;
   - `category` : la catégorie la plus juste parmi celles de `list_categories` (non masquées),
     par exemple `back-end`, `ci-cd`, `analyse-cdc`, `questions-client`, `dat`, `gantt` ; jamais de
     label `cat/*` ou `etape/*` à la main (une catégorie à pipeline démarre à sa première étape) ;
   - au plus trois labels de domaine (`area/api`…) quand le dépôt en utilise déjà ;
   - `milestone` seulement si l'utilisateur a demandé une version ;
   - `body` en sections :

     ```
     ## Contexte
     <ce que dit le document, reformulé ; ce qui existe déjà dans le code, avec les fichiers>

     ## Attendu
     - <livrables>

     ## Critères d'acceptation
     - [ ] <vérifiables>

     ## Dépendances
     <« Dépend de #12 » ou « Aucune »>

     ---

     _Créée par le skill « Créer des issues depuis un document » (Cadence) — <SP> SP, priorité <P>._
     ```

   Si une dépendance apparaît après coup, ajoute-la avec `update_issue` (`body` complet).
7. **Ranger dans la roadmap.** Un jalon est un objectif nommé, atteint en un ou plusieurs sprints
   (il ne change pas la priorité, mais l'ordre des jalons ordonne le remplissage des sprints).
   Lis `roadmap` :
   - si l'objectif d'un jalon existant couvre le document, range-y les issues créées ;
   - sinon crée un jalon avec `jalon_save` : **nom clair et court** tiré du document (« Liste de
     courses partagée », « Bêta publique »), `description` = l'objectif en une ou deux phrases ;
   - si le document annonce des étapes distinctes (« d'abord… », « plus tard… »), un jalon par
     étape, dans l'ordre (les suivants après les existants) ;
   - un seul `jalon_issues` (`add`) par jalon, avec tous ses numéros.
8. **Rendre compte** dans le chat :
   - tableau des issues créées : numéro (lien), titre, SP, priorité, dépendances, jalon ;
   - le ou les jalons (créés ou complétés) et leur date de fin estimée si les sprints sont démarrés
     (relis `roadmap`) ;
   - total des story points ;
   - ce qui a été **écarté** et pourquoi (déjà dans le code : fichier ; déjà couvert : #n) ;
   - les points du document restés flous, s'il y en a.

## Garde-fous

- Ne crée rien qui soit déjà fait dans le code ou déjà couvert par une issue ouverte : en cas de
  doute, lis le code et l'issue plutôt que de créer un doublon.
- Une seule passe de création : n'invente pas de besoins absents du document.
- Ne modifie jamais les issues existantes, sauf celles que tu viens de créer (dépendances).
