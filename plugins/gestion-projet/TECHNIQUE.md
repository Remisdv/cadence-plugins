# Gestion de projet

> **Mode d'emploi** : [guide d'utilisation](../../docs/utilisation.md#2-gestion-de-projet). Présentation et cas d'usage : [README](README.md).
> Ce document est la référence technique du plugin (écrans, actions, outils, données).

Plugin officiel de Cadence (catégorie **Projet**) : issues GitHub, kanban, roadmap, sprints,
versions et pull requests de vos **dépôts suivis**, et des **skills** qui remplacent les anciens
agents de Cadence.

## Configuration

Le plugin déclare `services = ["repos"]` : Cadence fournit la connexion GitHub, la liste des dépôts
suivis et le sélecteur de dépôt en tête de la barre du plugin. Le plugin n'a plus de secret propre.

- **Connexion GitHub** (gh CLI, navigateur, code d'appairage ou jeton personnel) : gérée par Cadence,
  dans l'onboarding ou les réglages ; le jeton reste au trousseau et arrive au serveur en
  `CADENCE_GITHUB_TOKEN`.
- **Dépôts suivis** : choisis à l'onboarding par l'étape du service `repos` de Cadence (le plugin
  n'ajoute pas d'étape `[[setup]]`, qui faisait doublon), puis dans Réglages › Dépôts. Sans dépôt
  suivi, « Choisir des dépôts » ouvre la route cachée `setup-depots`, qui propose les dépôts du
  compte et ajoute ou retire des dépôts avec `cadence.repos.follow` / `unfollow`. Le serveur reçoit la liste en
  `CADENCE_REPOS`, puis `notifications/cadence/repos` à chaque changement.
- **Réglages globaux** (`settings.schema.json`, reçus en `CADENCE_SETTINGS` puis
  `notifications/cadence/settings`) :

  | Clé                  | Défaut   | Rôle                                                                                  |
  | -------------------- | -------- | ------------------------------------------------------------------------------------- |
  | `tag_prefix`         | `v`      | préfixe des tags de version (`v0.1.2`)                                                |
  | `sprint_length_days` | `14`     | durée d'un nouveau sprint                                                             |
  | `merge_method`       | `squash` | fusion des PR par l'IA (`squash`, `merge` ou `rebase`), « Relire et valider » compris |

- **Dépendances externes** : celles du service `repos`, que le plugin ne redéclare pas — `git`
  (requis, pour cloner et préparer les worktrees) et `gh` (optionnel, connecté, pour réutiliser
  une connexion GitHub existante). Cadence les détecte et propose de les installer. Le serveur ne
  lance aucun outil externe (il passe par l'API GitHub) ; s'il devait lancer `git`, il en lirait
  le chemin dans `CADENCE_TOOLS`.

Conventions GitHub reprises de Cadence : labels `type/feat|fix|chore|perf|docs`,
`status/todo|doing|review` (une issue fermée est « faite »), story points `sp/1|2|3|5|8|13` (Fibonacci ;
l'ancien `estimate/S|M|L|XL` est encore lu), priorité `priority/0` (socle) puis `priority/1` (la plus
urgente) à `priority/5`, catégorie `cat/<id>` (domaine › catégorie, voir « Catégories ») et,
pour les domaines à pipeline, étape `etape/<id>` ; une version est
un milestone semver, **daté = sprint**, **sans date = palier** de roadmap dont les thèmes sont les
éléments de liste de la description.

## Écrans

Les vues suivent le sélecteur de Cadence (`cadence.repos.selection()` / `onChange`) : un dépôt, ou
« Tous les dépôts » pour une vue agrégée avec une colonne dépôt.

| Vue                                        | Section       | État                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sprint en cours (`sprint`)                 | Pilotage      | « Démarrer le projet », barre des sprints automatiques (pause, durée confirmée — prochain sprint ou sprint en cours —, « Clore le sprint » en avance, capacité), KPI, kanban par état (cartes modifiables : état par menu ou en glissant d'une colonne à l'autre — « Fait » ferme l'issue —, story points, assignés ; `update_issue`), burndown et progression **en story points**, sprints terminés et leur livraison (`sprint_summary`, `project_*`) ; « Ajouter des issues » (carnet dans l'ordre de la roadmap, cases ou glisser sur le tableau) et retrait d'une carte « À faire » (`sprint_backlog`, `sprint_issues`) ; colonne « En revue » sélectionnable (« Relire », « Relire la sélection (n) »), PR de chaque tâche retrouvée même vers `release/x` ; **Conversations du sprint** ; un sprint par dépôt en mode « Tous les dépôts » (un seul dépôt suivi : il est pris d'office) |
| Issues (`issues`)                          | Pilotage      | table groupée façon Monday / Jira : arbre des catégories à gauche (domaine › catégorie, compteurs, filtre, « Gérer les catégories »), groupes repliables à la couleur du domaine (nombre, story points, répartition des états), regroupement par domaine, catégorie, état, version ou priorité et tri (priorité, roadmap, numéro, activité) dans le menu « Affichage », colonnes à afficher, recherche ; catégorie, état, étape et priorité modifiables dans la cellule (`update_issue`), un changement d'étape demandant une note historisée en commentaire ; mode « Tous les dépôts », « Nouvelle issue » (catégorie comprise, préremplie depuis « Ajouter une issue » d'un groupe), « Depuis un document », « Compléter » et « Implémenter » au survol                                                                                                                                    |
| Réunions (`reunions`)                      | Pilotage      | réunions passées et à venir (liste « À venir » puis par mois, recherche, filtre par type) ; fiche : titre, date, heure, durée, type, participants (membres du dépôt `@login` ou noms libres), ordre du jour, notes, décisions, actions (responsable, échéance, faite), documents liés (ouverts dans Documents) ; accueil « Actions ouvertes » de toutes les réunions, à cocher ; « Planifier la suivante », « Rédiger avec l'IA », « Compte-rendu depuis des notes » (`list_reunions`, `get_reunion`, `save_reunion`, `delete_reunion`)                                                                                                                                                                                                                                                                                                                                                      |
| Catégories (`categories`)                  | Pilotage      | taxonomie du dépôt : domaines, catégories et pipelines livrés (masquables), catégories et domaines ajoutés par l'équipe (couleur, pipeline facultatif), enregistrés dans l'état partagé (`save_categories`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Issue (`issue`, cachée)                    | —             | détail ouvert depuis les listes, le kanban, la Roadmap et les Versions : titre et description (markdown) modifiables, commentaires et ajout d'un commentaire (`add_comment`), état, version, type, estimation, priorité, catégorie et assignés modifiables (`update_issue`, affichés tout de suite, rétablis si GitHub refuse), jalon et labels, PR liées ; « Implémenter », « Relire », « Compléter », « Ouvrir sur GitHub »                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Roadmap (`roadmap`)                        | Planification | Gantt des **projets** (un projet = un jalon côté données) : une ligne par projet, échelle jours / semaines / mois, barre du début à l'échéance (estimées en pointillé) remplie selon les issues faites, ligne « Sans projet » ; clic sur une ligne → détail à droite : dates, échéance dans N jours, avancement, fin estimée, issues (état, assignés, points, sprint), « Modifier », « Ranger des issues », « Proposer des issues », « Mettre dans le sprint en cours » (`sprint_issues`), ordre des projets ; « Nouveau projet »                                                                                                                                                                                                                                                                                                                                                            |
| Planning (`planning`)                      | Planification | Gantt libre (étude, conception, développement, recette…) : phases, personnes, dépendances, avancement, jalons-dates ; glisser une barre ou ses bords, glisser une ligne par sa poignée pour réordonner tâches (changement de phase compris) et phases (l'ordre du tableau `tasks` et de `phases` fait foi), « Trier par date », « Planifier avec l'IA »                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Versions (`versions`)                      | Planification | liste des versions ouvertes et livrées ; détail : KPI, portée, notes de version, PR, release, burndown, conditions de clôture, « Clôturer la version » (`update_milestone`) et « Préparer la release »                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Architecture fonctionnelle (`fonctionnel`) | Conception    | carte des grands blocs fonctionnels (React Flow) reliés par des flux (libellé, sens, données) ; bloc : rôle, couleur, services techniques, compteurs et avancement des issues liées ; en entrant dans un bloc : **Fonctionnalités** (user stories MoSCoW, critères, pages, droits par rôle, issues liées), **Pages** (parcours de navigation, filtre « Voir en tant que », maquette), **Rôles et droits** (matrice rôles × fonctionnalités aucun / lecture / écriture, accès aux pages), **Données** (entités, flux du bloc) ; enregistrement direct sur la branche par défaut (`fonctionnel_get`, `fonctionnel_save`, `fonctionnel_link`) ; « Rédiger avec l'IA », « Rédiger le backlog avec l'IA », « Générer la maquette avec l'IA » ; nombre et statut des éléments du backlog de chaque fonctionnalité, son avancement comptant leurs issues                                            |
| Bloc-notes (`notes`)                       | Conception    | idées, brouillons et pense-bêtes de l'équipe en Markdown (titre, étiquettes, épinglées d'abord, auteur) ; liste avec recherche et étiquettes, éditeur « Écrire » / « Aperçu » ; enregistrement automatique (2,5 s sans frappe, en changeant de note, Ctrl+S) dans `<documents>/Notes/notes.json` et `NOTES.md` sur la branche par défaut (`list_notes`, `save_note` refusé si la note a changé ailleurs — `base_updated_at` —, `delete_note`) ; « Créer des issues » (`extraire-issues`)                                                                                                                                                                                                                                                                                                                                                                                                     |
| Backlog (`backlog`)                        | Conception    | éléments (exigences précises) entre fonctionnalités et issues, rangés par bloc › fonctionnalité (toutes les fonctionnalités, même sans élément, réglable ; éléments libres à la fin) dans l'ordre du backlog (↑ ↓) ; filtres texte, statut, fonctionnalité ; ajout rapide par groupe ; panneau : exigence, fonctionnalité, rôle, priorité MoSCoW, état « À affiner » / « Prêt » (puis déduit des issues : découpé, en cours, fait), précisions, critères, issues liées (« Créer une issue » préremplie et liée, lier une issue existante, détacher) ; « Rédiger avec l'IA », « Affiner », « Découper en issues » sur un élément ou les éléments cochés ; enregistrement direct sur la branche par défaut (`backlog_get`, `backlog_save`, `backlog_link`) ; route `{ "feature"?, "item"? }`                                                                                                   |
| Architecture technique (`architecture`)    | Conception    | canvas (React Flow) : cartes de services avec logo de techno et technos secondaires, zones, notes, liens libres — tracés à angles droits qui contournent les cartes et évitent les autres liens (par défaut), ou guidés par des points de passage posés à la souris, en angles droits, courbe ou droit (`route`, `waypoints` du lien) ; palette de technos ; en entrant dans une carte, arborescence cible du service comparée au dépôt (`architecture_files`), règles, conventions ; modèles prêts ; enregistrement par PR ; « Adapter le code »                                                                                                                                                                                                                                                                                                                                            |
| Artefacts (`designs`)                      | Conception    | études, docs et designs HTML de Claude rangés sur la branche `artefacts` : galerie par service de l'architecture, filtres (catégorie, service, recherche), ajout par fichier, ZIP, dossier, HTML collé ou lien claude.ai (import par l'IA), visionneuse en page ou sur plan de travail, « Créer des issues depuis cet artefact », migration des anciens designs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Pull requests (`pull-requests`)            | Code          | PR ouvertes / fermées, CI, revues, version (milestone ou branche cible `release/<version>`), +/−, issue liée (« Closes » ou branche `<type>/<n>-…`) ; détail (description, checks, revues, fichiers) et « Prête pour la revue » (`mark_pull_request_ready`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Dépôts suivis (`setup-depots`, cachée)     | —             | dépôts suivis, dépôts du compte à suivre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

Paramètres de route de `versions` : `{ "repo", "version" }` ouvre le détail d'une version (liens
depuis la Roadmap et le Sprint en cours). Route `issue` : `{ "repo", "number", "from"? }`
(`from` : vue où ramène « Retour »). Les routes cachées sont déclarées `hidden = true` dans
`[[ui.views]]` : Cadence les affiche sans les mettre dans la barre du plugin.

```sh
pnpm --dir plugins/gestion-projet/ui dev   # hors de Cadence, avec des données d'exemple
# ?view=sprint|roadmap|versions|pull-requests|setup-depots ; &version=0.1.2 : détail d'une version
# ?view=issue&number=156 : détail d'une issue
# ?repo=all : « Tous les dépôts »
```

## Actions et skills

Le contexte d'une action porte toujours le dépôt concerné (`repo`, celui de l'issue ou de la
version) et `type`, égal au type de contexte que l'action déclare (`issue`, `version`, `jalon`,
`artefact`, `review`, `document`, `sprint`, `pulls`, `architecture`, `planning`, `demande-design`,
`reunion`, `fonctionnel`) :
Cadence refuse sinon de la lancer. **Toutes les actions déclarent un type** : Cadence ne met dans la
barre du plugin que les actions sans contexte, qui partiraient d'un clic sans dépôt ni choix (un
tour d'IA lancé par erreur). Chacune part donc de sa vue, après une boîte de choix quand il faut
choisir quelque chose (demande de design, document).

| Action                                   | Skill                  | Mode | Contexte                                                                                                                                                            | Ex-agent    |
| ---------------------------------------- | ---------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Créer des issues depuis un document      | `extraire-issues`      | chat | `{ "type": "document", "repo", "document": { "text"?, "files"? } }` ou `{ …, "artefact": "etude-files" }` (jamais sans document : absente de la barre du plugin)    | —           |
| Compléter l'issue                        | `completer-issue`      | chat | `{ "type": "issue", "repo", "issue": 42 }`                                                                                                                          | CTO         |
| Découper l'issue                         | `decouper-issue`       | chat | `{ "type": "issue", "repo", "issue": 42 }`                                                                                                                          | —           |
| Proposer des issues                      | `proposer-issues`      | chat | `{ "type": "jalon", "repo", "jalon": "mvp" }`                                                                                                                       | CEO         |
| Importer un artefact                     | `importer-artefact`    | chat | `{ "type": "artefact", "repo", "artefact", "url", "name" }` (artefact au lien claude.ai)                                                                            | —           |
| Planifier avec l'IA                      | `planifier`            | chat | `{ "type": "planning", "repo": "me/app" }` (page Planning)                                                                                                          | —           |
| Créer un design                          | `creer-design`         | chat | `{ "type": "demande-design", "repo", "request", "design"?, "service"? }` (boîte de demande ; `design` : artefact à modifier, `service` : service de l'architecture) | —           |
| Rédiger le compte-rendu                  | `rediger-compte-rendu` | chat | `{ "type": "reunion", "repo", "reunion"?, "notes"? }` (fiche d'une réunion, ou notes seules : réunion retrouvée ou créée)                                           | —           |
| Rédiger l'architecture fonctionnelle     | `rediger-fonctionnel`  | chat | `{ "type": "fonctionnel", "repo", "block"? }` (page Architecture fonctionnelle, écran d'accueil ou bloc)                                                            | —           |
| Rédiger le backlog avec l'IA             | `rediger-backlog`      | chat | `{ "type": "fonctionnel", "repo", "block"?, "features"? }` (Architecture fonctionnelle ou Backlog : tout le document, un bloc ou une fonctionnalité)                | —           |
| Affiner les éléments du backlog          | `affiner-backlog`      | chat | `{ "type": "backlog", "repo", "items": [ids] }` (Backlog : un élément ou les éléments cochés)                                                                       | —           |
| Découper en issues                       | `decouper-backlog`     | chat | `{ "type": "backlog", "repo", "items": [ids] }` (Backlog : un élément ou les éléments cochés)                                                                       | —           |
| Générer la maquette avec l'IA            | `generer-maquette`     | chat | `{ "type": "fonctionnel", "repo", "block", "page" }` (page d'un bloc)                                                                                               | —           |
| Adapter le code à l'architecture         | `adapter-architecture` | chat | `{ "type": "architecture", "repo", "service"? }` (page Architecture)                                                                                                | —           |
| Schémas de l'architecture depuis le code | `schemas-architecture` | chat | `{ "type": "architecture", "repo" }` (page Architecture, « Schémas depuis le code »)                                                                                | —           |
| Préparer la release                      | `preparer-release`     | fond | `{ "type": "version", "repo", "version" }`                                                                                                                          | déploiement |

### Développement : plugin Développement

Développer une issue, la relire, lancer la CI et fusionner se fait dans le plugin **Développement**
(`plugins/developpement`), qui dépend de celui-ci (`depends = ["gestion-projet"]`). Ces écrans le
rejoignent par `cadence.navigate(vue, params, { plugin: "developpement" })` (`ui/src/devPlugin.ts`) :
« Développer » (détail d'une issue, table des issues) ouvre l'espace de travail de l'issue,
« Revue » (détail, colonne « En revue » du sprint, détail d'une PR) ses revues, « Développer le
sprint » et « Revues » (page Pull requests) les écrans correspondants. Sans le plugin, un message
dit de l'installer. Le plugin Développement lit les issues, les PR et les architectures avec les
outils de celui-ci (`gestion-projet__…`), dont `dev_contexte` : le contexte compact d'une issue
(élément du backlog qui la cite, fonctionnalité, blocs, services techniques concernés).

### Conversations du sprint

Les conversations d'un sprint portent le champ réservé de Cadence
`group: { "id": "sprint:<repo>:<n° du milestone>", "label": "Sprint <version> · <repo>" }`
(`sprintGroup`, `issueGroup` de `ui/src/domain.ts`). Cadence les masque du chat global et de
« Conversations » de la barre du plugin : l'écran « Sprint en cours » les liste dans
**Conversations du sprint** (`cadence.conversations.list({ group })`, rafraîchie à chaque événement
`conversations`) avec leur état, l'action, l'IA, les issues concernées et la date, et les ouvre dans
le chat (`conversations.open`). Le numéro du milestone sert de clé : renommer la version ne sépare
pas les conversations.

L'IA tourne toujours dans un dossier neutre de Cadence, jamais dans un dépôt. Les skills qui lisent
ou modifient le code demandent d'abord un worktree avec l'outil du cœur `cadence__repo_checkout`
(`{ "repo", "task" }` → chemin) : Cadence clone le dépôt à la demande et n'ouvre que ce worktree à
l'IA, pour la session. Les écritures GitHub sont directes (outils MCP ci-dessous) ; les garde-fous
sont dans les skills : worktree par tâche, jamais de push sur la branche par défaut, PR et release
en brouillon.

## Outils MCP (`gestion-projet__<outil>`)

Tous les outils de dépôt prennent `repo` (`owner/name`), qui doit être un dépôt suivi.

Chaque outil porte ses annotations MCP : `readOnlyHint: true` pour les lectures (`get_*`, `list_*`,
`sprint_summary`, `sprint_backlog`, `roadmap`, `planning_get`, `architecture_get`,
`architecture_templates`, `list_reunions`, `get_reunion`, `fonctionnel_get`, `backlog_get`, `list_notes`), qui passent sans carte d'accord en mode « Demander » ; les écritures
déclarent `destructiveHint` (vrai pour fusion, fermeture, suppression, clôture, remplacement du
planning) et `idempotentHint`.

| Outil                                                                                                                                                                                                                                                                            | État                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `get_account`, `list_account_repos` (réservés à l'UI)                                                                                                                                                                                                                            | ✓ compte connecté, dépôts du compte à suivre                                                                                                                                                                                                                                                                                                                                                           |
| `get_repository`                                                                                                                                                                                                                                                                 | ✓ branche par défaut, préfixe de tag, `sprint_length_days` (durée réelle des sprints automatiques une fois démarrés, sinon le réglage), `sprints` (version, branche de release, durée, échéance du sprint en cours)                                                                                                                                                                                    |
| `list_issues`                                                                                                                                                                                                                                                                    | ✓ `repo` absent : tous les dépôts suivis (chaque issue porte `repo`, erreurs par dépôt dans `errors`)                                                                                                                                                                                                                                                                                                  |
| `get_issue`, `create_issue`, `update_issue`                                                                                                                                                                                                                                      | ✓ API REST GitHub ; une issue porte `sprint` (n° du milestone daté, sinon `null`) ; `update_issue` avec `state: closed` retire le label `status/*` (terminé)                                                                                                                                                                                                                                           |
| `add_comment`                                                                                                                                                                                                                                                                    | ✓                                                                                                                                                                                                                                                                                                                                                                                                      |
| `list_categories`, `save_categories`                                                                                                                                                                                                                                             | ✓ taxonomie domaine › catégorie (défauts de `server/src/categories.json` plus la personnalisation du dépôt, rangée dans l'issue d'état) ; `create_issue` / `update_issue` prennent `category` (label `cat/<id>`), `update_issue` prend aussi `stage` (label `etape/<id>`) et `stage_note`, historisés par un commentaire                                                                               |
| `list_milestones`                                                                                                                                                                                                                                                                | ✓ versions (sprint / palier), nom (`# Nom`) et thèmes (éléments de liste) lus dans la description                                                                                                                                                                                                                                                                                                      |
| `create_milestone`                                                                                                                                                                                                                                                               | ✓ échéance `AAAA-MM-JJ` (sprint) ou aucune (palier) ; refuse un titre existant                                                                                                                                                                                                                                                                                                                         |
| `update_milestone`                                                                                                                                                                                                                                                               | ✓ titre, description, échéance (`""` la retire), `state: closed` pour clore                                                                                                                                                                                                                                                                                                                            |
| `list_pull_requests` (`repo` optionnel)                                                                                                                                                                                                                                          | ✓ GraphQL : ouvertes (50) et/ou 30 dernières fermées, CI du dernier commit, revues ; `closes` (références de GitHub, « Ferme #n » / « Closes #n » du titre ou du corps — GitHub ne les relie pas vers `release/x` —, liens manuels de la timeline) et `issues` (`closes` + issue de la branche `feat/<n>-…`) ; erreurs par dépôt dans `errors`                                                         |
| `get_pull_request`                                                                                                                                                                                                                                                               | ✓ description, checks détaillés, revues, fichiers (sans patchs)                                                                                                                                                                                                                                                                                                                                        |
| `create_pull_request`                                                                                                                                                                                                                                                            | ✓ brouillon par défaut, `base` = branche par défaut ; refuse la branche par défaut comme `head` et, comme `base`, la branche d'une autre PR ouverte (PR empilée) ; sprints démarrés : `base` = une branche `release/*` ou la branche par défaut                                                                                                                                                        |
| `update_pull_request`                                                                                                                                                                                                                                                            | ✓ `base` (même garde-fou : repointer vers la release), `title`, `body` d'une PR ouverte                                                                                                                                                                                                                                                                                                                |
| `mark_pull_request_ready`                                                                                                                                                                                                                                                        | ✓ mutation GraphQL `markPullRequestReadyForReview`                                                                                                                                                                                                                                                                                                                                                     |
| `get_pull_request_diff`                                                                                                                                                                                                                                                          | ✓ patchs par fichier (60 000 caractères au plus, ou un fichier)                                                                                                                                                                                                                                                                                                                                        |
| `review_pull_request`                                                                                                                                                                                                                                                            | ✓ `APPROVE`, `REQUEST_CHANGES` ou `COMMENT`, synthèse et remarques sur des lignes ; PR du même compte : verdict publié en commentaire                                                                                                                                                                                                                                                                  |
| `merge_pull_request`                                                                                                                                                                                                                                                             | ✓ PR prête et sans conflit ; `method` (absente : réglage `merge_method`, squash), `delete_branch` (jamais la branche par défaut, `release/*` ou un fork), `close_issues` ; issues déclarées (« Ferme #12 ») et demandées fermées comme terminées, label `status/*` retiré ; les PR empilées sur la branche fusionnée sont d'abord repointées vers sa base (`retargeted`), GitHub ne les ferme donc pas |
| `list_releases`                                                                                                                                                                                                                                                                  | ✓ publiées et brouillons                                                                                                                                                                                                                                                                                                                                                                               |
| `create_release`                                                                                                                                                                                                                                                                 | ✓ brouillon par défaut, tag = préfixe réglé + version ; refuse un tag qui a déjà une release                                                                                                                                                                                                                                                                                                           |
| `sprint_summary`                                                                                                                                                                                                                                                                 | ✓ milestone daté ouvert le plus proche (ou `version` donnée) : issues par état ; portée, avancement, burndown, rythme et retard **en story points** (3 SP par issue non estimée) ; l'échéance est le dernier jour du sprint, début = échéance − (`sprint_length_days` − 1) ; `started`, `start_defaults` tant que les sprints ne sont pas démarrés                                                     |
| `project_start`, `project_pause`, `project_resume`, `project_set_duration` (`apply` : `next` par défaut, `current` après confirmation), `project_close_sprint` (`to_backlog` : issues rendues au carnet au lieu d'être reportées ; IA : à la demande explicite de l'utilisateur) | ✓ sprints automatiques : issue d'état `cadence/sprints`, milestones, branches `release/x`, remplissage, fusion et tag, clôture anticipée (voir « Sprints automatiques »)                                                                                                                                                                                                                               |
| `project_ship_release` (réservé à l'UI)                                                                                                                                                                                                                                          | ✓ « Fusionner maintenant » la release d'un sprint terminé sans attendre une CI (refuse une CI rouge ou en cours, un conflit)                                                                                                                                                                                                                                                                           |
| `sprint_issues`, `sprint_backlog`                                                                                                                                                                                                                                                | ✓ ajouter / retirer des issues du sprint en cours ; carnet (issues sans version) dans l'ordre de remplissage, avec jalon et poids                                                                                                                                                                                                                                                                      |

## Réunions (comptes-rendus)

Les réunions ne passent plus par des issues : la vue **Réunions** note chaque réunion, passée ou à
venir, et sa fiche. Une fiche = un fichier Markdown du dépôt, rangé avec les documents :
`<documents_dir>/Réunions/AAAA-MM-JJ-titre.md` (`docs/intern` par défaut), commité directement sur
la branche par défaut (comme les documents, un commit par enregistrement). Le fichier est lisible
sur GitHub, modifiable à la main, et trouvé par `docs_search` :

```markdown
---
titre: "Point client"
date: "2026-12-14"
heure: "14:00"
duree: 60
type: "client"
participants: ["@octocat", "Mme Dupont (client)"]
documents: ["Sujet et cahier des charges/cdc.pdf"]
---

# Point client

## Ordre du jour

## Notes

## Décisions

- On garde PostgreSQL.

## Actions

- [ ] **@octocat** : envoyer le devis — échéance 2026-12-20
```

L'en-tête porte une valeur JSON par ligne (du YAML valide). Types : `interne`, `client`, `copil`,
`sprint`, `atelier`, `autre`. Personnes : `@login` d'un membre du dépôt ou nom libre. Les actions ne
sont pas liées aux issues : on les coche dans la fiche (ou dans « Actions ouvertes »). La lecture
est tolérante (fichier écrit à la main : `* ` ou `1. `, `[X]`, « (échéance : … ) », sections
inconnues gardées dans les notes) ; un titre `## ` des notes est enregistré en `### `.
L'identifiant est le nom du fichier ; changer la date ou le titre renomme le fichier.

Outils : `list_reunions` (lecture : réunions triées par date, `upcoming`, `written`, décisions et
actions, `open_actions` de toutes les réunions avec `late` ; filtres `query`, `person`, `from`,
`to`), `get_reunion` (fiche complète, `sha`, Markdown), `save_reunion` (créer sans `id`, ou
remplacer avec `id` et `sha` : refusé si la fiche a changé entre-temps ; une IA ne l'appelle
qu'après accord explicite), `delete_reunion` (réservé à l'écran). Le skill `rediger-compte-rendu`
met en forme des notes brutes ou une transcription et n'enregistre qu'après accord. Les skills qui
lisent les documents peuvent aussi lire les réunions (décisions, qui fait quoi).

## Catégories

Une issue porte au plus une **catégorie** (label `cat/<id>`) ; son **domaine** s'en déduit. La
taxonomie livrée (`server/src/categories.json`, lue aussi par l'écran de dev) couvre :

| Domaine                    | Catégories                                                                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Développement              | back-end, front-end, mobile, API, base de données, données et reprise, intégration tierce, infrastructure, CI/CD, Docker et conteneurs, sécurité, optimisation, correctif, refactoring et dette, tâche technique                            |
| Qualité et tests           | tests unitaires, d'intégration et E2E, recette fonctionnelle, revue de code, tests de charge, accessibilité, audit de sécurité                                                                                                              |
| Études et cadrage          | analyse du cahier des charges, recueil des besoins, informations manquantes, analyse des risques, périmètre (à faire / à ne pas faire), cadrage de version, descoping et arbitrages, étude technique et POC, chiffrage, benchmark et veille |
| Échanges client (pipeline) | questions au client, relance, demande du client, validation client, réunion et atelier, compte rendu, envoi d'un livrable                                                                                                                   |
| Documentation (pipeline)   | cahier des charges, note de cadrage, SFD, STD, DAT, ADR, documentation d'API, plan et cahier de tests, dossier d'exploitation, guide utilisateur, registre des risques, proposition et devis                                                |
| Gestion de projet          | planning et Gantt, roadmap, organisation de sprint, suivi d'avancement, reporting et COPIL, suivi des risques, budget et facturation, ressources et staffing, décision à prendre, contractuel, réunion interne, outillage du projet         |
| Design et UX               | recherche utilisateur, maquettes, prototype, design system, contenus et textes                                                                                                                                                              |
| Livraison et exploitation  | mise en production, release, supervision, incident et support, maintenance, formation                                                                                                                                                       |

Les domaines à **pipeline** donnent une étape à leurs issues (label `etape/<id>`) : Échanges client
(à préparer → envoyé → en attente de réponse → relancé → réponse reçue → traité), Documentation (à
rédiger → en rédaction → en relecture → validé → diffusé). Une issue qui entre dans un tel domaine
part de la première étape ; chaque changement d'étape (`update_issue` avec `stage`, et une note
facultative `stage_note`) est tracé par un commentaire de l'issue : date, passage, réponse reçue.

Chaque dépôt complète la taxonomie depuis la vue **Catégories** : catégories ajoutées à un domaine,
domaines ajoutés (couleur, pipeline facultatif), éléments livrés masqués. La personnalisation vit
dans l'issue d'état (`categories` du bloc JSON) : toute l'équipe voit les mêmes catégories.

## Sprints automatiques

L'écran « Sprint en cours » propose **Démarrer le projet** : on saisit la durée d'un sprint (d'un
jour à quatre semaines, par exemple 1 jour ou 2 semaines), la capacité du premier sprint en story
points et sa version (`0.1.0` par défaut). Un sprint de N jours couvre N jours civils, échéance
comprise : un sprint d'un jour commence et finit le même jour, le suivant part le lendemain. Le
bouton reste proposé tant que l'issue d'état n'a que des jalons (`status: idle`, créée par la
Roadmap) : le démarrage la reprend. Ensuite, Cadence fait tout seul :

- **Un sprint = une version** : milestone daté `0.2.0` et branche `release/0.2.0` (créée depuis la
  branche par défaut, ou depuis la release précédente si elle n'est pas encore fusionnée). Les
  branches `feat/…` partent de la branche de release et y sont fusionnées (skill « Implémenter »).
- **Remplissage selon la roadmap** : les issues ouvertes sans version, celles du premier jalon de
  la Roadmap d'abord, puis du suivant…, puis les issues sans jalon ; dans chaque groupe
  `priority/0` (socle) d'abord puis 1 à 5, sans priorité en dernier ; tant qu'elles tiennent dans
  la capacité (rythme × durée, jamais sous 1 SP) ; une issue dont une
  dépendance (« Dépend de #12 ») est ouverte hors du sprint attend ; une issue sans story points
  compte pour 3. Un sprint vide prend au moins une issue, même plus grosse que sa capacité
  (sprints courts), et une durée réduite n'en retire jamais la dernière.
- **Adaptation** : la capacité suit le rythme réel (story points fermés par jour sur les trois
  derniers sprints, pauses déduites). Un sprint fini en avance tire les issues suivantes. À
  l'échéance, les issues ouvertes passent en tête du sprint suivant et leurs PR visent la nouvelle
  branche de release.
- **Livraison** : à la fin du sprint, PR `release/x` → branche par défaut, fusionnée dès que la CI
  est verte (bloquée et signalée en cas d'échec ou de conflit), puis release `v0.2.0` publiée. Un
  dépôt sans workflow GitHub Actions ni vérification est fusionné tout de suite ; avec des
  workflows, Cadence laisse cinq minutes à la CI pour s'annoncer et l'écran propose « Fusionner
  maintenant ».
- **Pause** : plus de remplissage ni de clôture ; à la reprise, l'échéance est repoussée d'autant.
  La **durée** se change à tout moment, avec confirmation : par défaut à partir du prochain sprint
  (le sprint en cours garde son échéance) ; ou aussi au sprint en cours, dont l'échéance du
  milestone est recalculée et la portée ajustée (issues ajoutées, ou issues « à faire » les moins
  urgentes retirées).
- **Clore le sprint** en avance (avec confirmation) : comme à l'échéance, issues ouvertes et PR
  reportées au sprint suivant, qui commence le jour même, puis livraison de la branche de release.
  Quand le report dépasse la capacité du sprint suivant, la boîte le signale et propose de rendre
  l'excédent au carnet (les issues les moins prioritaires).
- **Sprints terminés** : story points livrés sur la portée du sprint à sa clôture, état de la
  livraison et accès aux conversations du sprint.
- **Portée à la main** : « Ajouter des issues » ouvre le carnet dans l'ordre de remplissage (on
  coche, ou on glisse une issue sur le tableau du sprint) ; une carte « À faire » se retire du
  sprint (elle repart sans version).

L'état est partagé par toute l'équipe dans une issue du dépôt, label `cadence/sprints`, masquée
dans l'écran Issues (texte lisible + bloc JSON). Chaque Cadence ouvert fait avancer les sprints :
à l'ouverture de l'écran Sprint et toutes les dix minutes (toutes les minutes tant qu'une release
attend sa fusion) ; toutes les étapes sont idempotentes.

**Livraison** : à la clôture, la PR de release (`release/x` → branche par défaut) est ouverte puis
fusionnée et la version taguée dans la foulée si rien ne l'empêche (le serveur relit la PR le
temps que GitHub calcule si elle est fusionnable) ; sinon « Fusionner maintenant » est proposé dès
qu'aucune vérification n'est requise. Toute release livrée, à la clôture, à la demande ou par une
passe de fond, est annoncée (événement `release.shipped` `{ repo, version, pull_request, tag,
merged_at }`) : toast « Release 0.2.0 livrée : PR #25 fusionnée, tag v0.2.0. », bandeau dans la vue
Sprint pendant 24 h (masquable), et « PR #25 fusionnée le … à … » dans « Sprints terminés », qui
affichent tous « fait / portée SP » (portée reconstituée pour les sprints clos avant son relevé).

L'écran Sprint se met à jour seul : après chacune de ses écritures, quand un outil écrit sur le
dépôt (événement `sync.updated` `{ repo, tool }` émis par le serveur, y compris pour les outils
appelés par l'IA et les passes du moteur qui changent l'état, `tool: "sprints"`), à la fin d'une
conversation ou d'une exécution du sprint, toutes les 20 s tant qu'une conversation du sprint est
en cours ou qu'une release attend, et au retour sur la vue. Les listes de GitHub ayant
quelques secondes de retard, le serveur corrige ses lectures avec ses propres écritures récentes.
Outils `project_start`, `project_pause`, `project_resume`, `project_set_duration`,
`project_close_sprint` (l'IA ne s'en sert qu'à la demande explicite de l'utilisateur),
`sprint_issues`, `sprint_backlog` ; `sprint_summary` porte l'état : `started`,
`project` une fois démarrés, sinon `start_defaults` (durée, capacité, version proposées).

## Roadmap par jalons

Un **jalon** est un objectif nommé (« MVP privé », « Bêta publique ») avec une description et des
issues ; il s'atteint en un ou plusieurs sprints. Les jalons vivent dans l'issue d'état (rangés dans
l'ordre de la roadmap, une issue dans un seul jalon) : ni branche ni milestone, mais leur ordre
nourrit les sprints (les issues du jalon de tête passent avant les autres, puis par priorité).

Un jalon peut avoir un **début** et une **échéance** saisis par le chef de projet (`jalon_save`,
`start` / `due`) ; sans eux, la frise prend les dates estimées et le signale (barre en pointillés).
Le **risque** est calculé par le serveur (`risk` : `level`, `reason`, `days_left`) : _en retard_
après l'échéance, _en danger_ si les story points restants dépassent ce que le rythme moyen permet
d'ici là (ou si la fin estimée tombe après), _à surveiller_ au rythme le plus bas, sinon _dans les
temps_ ; sans historique de rythme, il compare le temps écoulé à l'avancement.

L'écran Roadmap appelle les jalons des **projets** et les montre en Gantt (échelle jours, semaines
ou mois, comme le Planning) : une ligne par projet, sa barre du début à l'échéance remplie selon les
issues faites. Le risque n'y est pas affiché (il reste dans la réponse de `roadmap` pour l'IA). Un
clic sur une ligne ouvre le détail du projet à droite : ses issues (état, assignés, points,
sprint), l'avancement, l'échéance (« dans 3 jours »), la **date de fin estimée** et sa
**fourchette** (rythmes du meilleur et du moins bon des trois derniers sprints ; ±40 % sans
historique, ±25 % après un sprint). La prévision rejoue le remplissage du moteur (ordre des
jalons, priorité, dépendances, capacité) sur les issues sans version ; un jalon finit avec le sprint qui prend sa
dernière issue ouverte. Les dates se précisent à chaque sprint. On y crée, renomme, réordonne et
supprime les jalons, et on y range les issues ; le skill « Créer des issues depuis un document »
range les issues qu'il crée dans un jalon (existant ou nouveau), « Proposer des issues » complète
un jalon. Outils : `roadmap`, `jalon_save`, `jalon_delete`, `jalon_issues`.

## Artefacts (études, docs, designs)

Les **artefacts** sont les pages HTML produites par Claude — études (`etude`), documentations
(`doc`), designs (`design`, écrans de Claude Design) — avec leurs images et styles. Ils vivent dans
le dépôt sur une **branche permanente `artefacts`**, créée depuis la branche par défaut au premier
ajout et jamais fusionnée (la branche principale reste propre) : un dossier `artefacts/<id>/` par
artefact et sa fiche `artefact.json` (nom, catégorie, `service` de l'architecture ou rien pour
tout le projet, description, lien d'origine `source`, page d'entrée). Le dépôt est le registre :
chaque ajout, modification ou suppression est un commit sur cette branche (API Git de GitHub, comme
les documents), sans pull request.

La page **Artefacts** (identifiant de vue historique `designs`) range les artefacts par service,
dans l'ordre de l'architecture (N designs pour N services), avec des filtres par catégorie, par
service et une recherche. « Ajouter un artefact » propose trois sources : **fichiers** (page HTML
et ses fichiers, ZIP décompressé — un dossier racine unique est retiré —, dossier entier ;
glisser-déposer en base64 jusqu'à 25 Mo ou sélecteur de Cadence, lu par le serveur), **HTML collé**
(`index.html`) ou **lien claude.ai** : l'artefact est enregistré « à importer » et le skill
« Importer un artefact » récupère ses fichiers avec l'outil Artifact de Claude Code (ou l'export
joint au chat) puis les range avec `artefact_save` (`files[].path` : fichier, ZIP ou dossier
local). La visionneuse affiche chaque page dans une iframe isolée (`sandbox`), images, styles,
scripts et polices relatifs incorporés en `data:` par le serveur (feuilles de style comprises) :
rien ne passe par le réseau. Deux modes : **page** (études, docs : pleine largeur, défilement) et
**plan de travail** (designs : taille réelle, zoom). « Modifier » change la fiche, « Remplacer les
fichiers » réimporte (`replace: true`), « Créer des issues depuis cet artefact » lance
`extraire-issues` avec `{ artefact }`.

L'IA les lit avec `list_artefacts` (filtres `kind`, `service`) et `get_artefact` (texte lisible de
la page par défaut — titres, listes, tableaux, sans scripts ni styles —, ou `format: "html"`, par
morceaux de 20 000 caractères avec `next_offset`) : « Implémenter », « Relire les PR »,
« Développer le sprint » et « Créer des issues » s'y réfèrent, filtrés sur le service touché.
`artefact_save` est ouvert à l'IA (ranger depuis le chat un artefact qu'elle vient de produire, à
la demande) ; `artefact_delete` et `artefact_migrate_design` sont réservés à l'écran.

**Anciens designs.** Le registre des designs de Claude Design (issue d'état, fichiers sous
`design/<id>/` sur une branche `design/<id>`) n'est plus alimenté. La page Artefacts les liste en
tête (« Migrer », « Tout migrer ») : `artefact_migrate_design` copie leurs fichiers (blobs
existants, sans les retransférer) dans `artefacts/<id>/` avec la catégorie `design`, puis les
retire du registre. `list_designs` et `get_design` restent pour les lire avant migration.

## Architecture fonctionnelle

L'écran Architecture fonctionnelle décrit le produit tel que les utilisateurs le vivent, avant
l'architecture technique : une **carte** de grands blocs (front espace client, back-office, API,
stockage, ingestion…) reliés par des **flux** (libellé, sens simple ou double, données
transportées), lisible d'un coup d'œil. Un bloc porte une description, une couleur, les **services
techniques** qui le réalisent (ids de `architecture/architecture.json`), ses compteurs (rôles,
pages, fonctionnalités) et l'avancement des issues liées. En entrant dans un bloc :

- **Fonctionnalités** : user stories « En tant que <rôle>, je veux… afin de… », priorité MoSCoW
  (`must`, `should`, `could`, `wont`), critères d'acceptation courts, pages concernées, droits de
  chaque rôle, issues liées (numéros) ;
- **Pages** : pages du bloc, rôles qui y accèdent, navigation (`links`, vers une page de n'importe
  quel bloc), parcours dessiné et filtrable par rôle, **maquette** (id d'un artefact `design`) ;
- **Rôles et droits** : rôles du projet (communs à tous les blocs), matrice rôles × fonctionnalités
  (aucun / lecture / écriture, clic pour changer), accès aux pages ;
- **Données** : entités (nom, champs) et flux du bloc.

Stockage : `architecture/fonctionnel.json` (source, `version: 1`) et `architecture/FONCTIONNEL.md`
(généré : schéma Mermaid des blocs et flux, rôles, pages, fonctionnalités avec critères et issues,
matrice des droits, données), commités **directement sur la branche par défaut** (comme Documents
et Réunions, sans PR). L'écriture exige le `sha` lu : un document modifié entre-temps est refusé
(« Recharger » dans l'écran). Identifiants : minuscules, chiffres, `-`, `_` ; pages et
fonctionnalités uniques dans tout le document ; rôles, pages et blocs cités doivent exister ; la
validation est faite par le serveur (`server/src/fonctionnel.rs`).

Outils :

- `fonctionnel_get` (lecture) : document complet ou un bloc (`block`), `sha`, statistiques, état
  des issues liées (`issues`), services de l'architecture technique, Markdown sur demande ;
- `fonctionnel_save` : remplace le document (`sha` requis s'il existe) et régénère le Markdown ;
- `fonctionnel_link` : ajoute ou retire des issues d'une fonctionnalité (`feature`, `add_issues`,
  `remove_issues`) ou rattache / détache la maquette d'une page (`page`, `maquette`), sans réécrire
  le reste.

Les maquettes sont des artefacts (catégorie `design`, branche `artefacts`) : « Générer la maquette
avec l'IA » (skill `generer-maquette`) écrit un HTML autonome et cliquable, le range avec
`artefact_save` puis le rattache avec `fonctionnel_link` ; « Ouvrir la maquette » ouvre Artefacts
sur cet artefact (route `designs` avec `{ "artefact", "from": "fonctionnel" }`). Les fonctionnalités passent par le **backlog** avant les issues : « Rédiger le backlog avec
l'IA » (skill `rediger-backlog`) les détaille en éléments (exigence, rôle, critères, priorité),
enregistrés après accord (`backlog_save`, `architecture/backlog.json` et `BACKLOG.md`, branche par
défaut, contrôle par `sha`) ; « Affiner » (skill `affiner-backlog`) les précise ; « Découper en
issues » (skill `decouper-backlog`) propose issues, estimations, priorités (déduites de MoSCoW) et
jalons, crée ce qui est validé, puis lie chaque issue à son élément (`backlog_link`) ; le corps de
l'issue cite l'élément. Les issues liées directement à une fonctionnalité (avant le backlog)
restent affichées. « Rédiger avec l'IA »
(skill `rediger-fonctionnel`) complète le document depuis les documents et les réunions du projet.
En `pnpm dev`, `?view=fonctionnel` montre un exemple (`&vide` : écran d'accueil).

## Architecture

L'écran Architecture est un **canvas** (React Flow, `@xyflow/react`) : des **cartes** de services
(nature — proxy, front, back, worker, base, cache, file, service externe… —, techno principale avec
son logo, technos secondaires en pastilles, couleur, dossier), des **zones** (un serveur, un
cluster : déplacer une zone emporte ce qu'elle contient), des **notes** et des **liens** libres
entre cartes, avec un libellé. La palette propose plus de 600 technos de dev et de data par
catégorie ; les logos viennent de simple-icons (CC0) et devicon (MIT), générés dans
`ui/src/technos/logos.generated.ts` (`pnpm gen:technos`) et chargés à la demande : rien ne passe
par le réseau, la CSP de l'iframe est respectée.

En entrant dans une carte, on voit son **arborescence cible** : dossiers et fichiers avec leur rôle
(`src/<module>/controllers/` — « reçoit les requêtes HTTP »…), `<nom>` et `*` valant un segment,
`**` toute profondeur. Elle est comparée au dossier réel du service (`architecture_files`, lu sur la
branche de l'architecture) : éléments présents, manquants, et dossiers hors plan à ajouter au plan.
Des **modèles** prêts s'appliquent au système (web classique, API + cache + tâches, microservices,
data) ou à un service (REST en couches, hexagonale, NestJS, Spring Boot, ASP.NET Core, Express,
FastAPI, Django, Flask, Laravel, Symfony, Rails, Go, React, Next.js, Angular, Vue, Nuxt, SvelteKit,
Tauri, Flutter, dbt, Airflow, Python data, Spark, ML) ; le modèle proposé suit la techno de la
carte. Le format est en version 2 (`version: 2`) ; l'ancien format par couches est converti à la
lecture (couches → arborescence, `uses` → règles « X n'utilise que : … »).

L'architecture vit dans le dépôt : `architecture/architecture.json` (source) et
`architecture/ARCHITECTURE.md` (généré, schéma Mermaid lisible sur GitHub). « Enregistrer » commite
les deux fichiers sur une branche `archi/…` et ouvre la PR (réutilisée tant qu'elle est ouverte) ;
l'écran lit la PR ouverte en priorité. « Implémenter » suit l'architecture et vérifie son diff
avant la PR ; « Adapter le code » (skill `adapter-architecture`) audite le code, liste les écarts,
puis après accord refactore dans une PR ou crée des issues. Outils : `architecture_get`,
`architecture_templates`, `architecture_files`, `architecture_save`.

Schémas (champs facultatifs, absents du JSON quand ils sont vides) : chaque carte a des `groups`
(`id`, `name`, `description`), des `routes` (`method`, `path`, `group`, `summary`, `tables`), des
`tables` (`name`, `group`, `columns` : `name`, `type`, `pk`, `fk`, `nullable`), des `classes`
(`stereotype`, `attributes`, `methods`, `uses`) et des `screens` (`calls` : `"METHOD /chemin"`) ;
chaque élément peut porter un `status` d'écart avec le code (`manque` : prévu, absent du code ;
`hors_plan` : dans le code, hors du plan). Un lien a une nature `kind` (rest, graphql, grpc,
websocket, sql, cache, file, evenement, oauth, fichiers, autre), des `details`, un `status` et des
`deps` de groupe à groupe ; les autres dépendances se déduisent (écran → route appelée → module,
route → table → domaine). `sequences` : scénarios (`steps` : `from`, `from_group`, `to`,
`to_group`, `label`, `back`, `status`), posés sur les liens. La validation refuse une route en
double (`METHOD chemin`), une table, une colonne ou un groupe en double, un groupe inconnu, une
étape entre cartes inconnues et plus de 3 000 éléments par carte. `ARCHITECTURE.md` rend les
routes en tableaux par groupe, les tables en `erDiagram`, les classes en `classDiagram` et les
scénarios en `sequenceDiagram`. Le canvas dessine les groupes en lignes repliables avec des points
d'accroche invisibles de chaque côté : les fils de groupe à groupe (focus au survol ou à la
sélection, ou « Toutes les dépendances ») passent chacun dans leur voie, à la couleur du domaine
d'en face.

## Depuis le chat

Tout se demande aussi dans le chat de Cadence, sans ouvrir les écrans : les skills du plugin sont
dans le menu Skills (`/cadence:gestion-projet-…`) et ses outils sont visibles de l'IA (sauf
`get_account`, `list_account_repos`, `design_delete`, `delete_reunion`, `artefact_delete` et
`artefact_migrate_design`, réservés à l'écran). Exemples :
« ajoute une fonctionnalité d'export PDF » (issues), « développe le sprint », « relis les PR et
fusionne ce qui est bon », « décale la recette d'une semaine dans le planning », « passe les sprints
à trois semaines » (`project_set_duration`), « fais-moi le design de l'écran d'accueil », « range cette étude dans les artefacts du service API »,
« ajoute un worker à l'architecture puis adapte le code », « voici mes notes de la réunion client
de ce matin, fais-en le compte-rendu » (`rediger-compte-rendu`), « qu'a-t-on décidé au dernier
COPIL ? qui doit encore faire quoi ? » (`list_reunions`). Les outils qui écrivent (sprints,
planning, architecture, fusion) ne servent qu'à la demande explicite de l'utilisateur.

Revue des PR : `get_pull_request_diff` (patchs), `review_pull_request` (APPROVE /
REQUEST_CHANGES / COMMENT, remarques sur des lignes ; sur une PR du même compte GitHub, le verdict
est publié en commentaire) et `merge_pull_request` (méthode du réglage, squash par défaut ; ferme
comme terminées les issues liées, y compris quand la base est une branche de release, ce que
GitHub ne fait que pour la branche par défaut ; supprime la branche à la demande).

## Planning (Gantt)

Un planning libre, pas seulement du développement : tâches groupées par **phase** (étude,
conception, développement, recette, lancement…), **personnes** affectées, **dépendances**
(flèches), avancement, **jalons-dates** (losanges), issue liée facultative. On glisse une barre
pour la déplacer, ses bords pour changer ses dates ; un clic ouvre la tâche ; zoom jours /
semaines / mois, filtre par personne. « Planifier avec l'IA » (skill `planifier`) propose un
planning à partir des contraintes données et de la roadmap, et ne l'enregistre qu'après accord.
Le planning est partagé dans une seconde issue cachée, label `cadence/planning` ; chaque
enregistrement augmente sa `revision` et une écriture fondée sur une révision dépassée est refusée
(deux personnes qui modifient en même temps). Outils : `planning_get`, `planning_save`.

Les échéances sont envoyées à midi UTC pour que GitHub garde le même jour. Le burndown compte la
portée actuelle du milestone dès le premier jour (GitHub ne date pas l'entrée d'une issue).

Réseau : `api.github.com` uniquement (REST et `/graphql` ; ou `GITHUB_API_URL`, GraphQL sur
`…/api/graphql` pour GitHub Enterprise).

## Développement

```sh
cargo test -p cadence-gestion-projet
pnpm --dir plugins/gestion-projet/ui build
pnpm validate gestion-projet
```

Le serveur ne garde rien en local (`CADENCE_DATA_DIR` inutilisé) : tout est lu sur GitHub.
