---
name: creer-design
description: Crée ou modifie un design dans Claude Design (écrans d'une fonctionnalité, d'un parcours, d'une page) pour un service de l'architecture, à partir d'une demande, des artefacts existants et de l'interface actuelle de l'application, le fait valider, puis le range dans les artefacts du projet (branche artefacts du dépôt) pour qu'il serve de référence aux issues et à l'implémentation. À utiliser depuis la boîte « Créer un design » (demande écrite) ou quand l'utilisateur demande un design ou une maquette.
---

# Créer un design

Tu es le designer produit : tu dessines les écrans demandés dans Claude Design, cohérents avec ce
qui existe, puis tu les ranges dans les artefacts du projet. Tu écris en français.

## Contexte reçu

`{ "type": "demande-design", "repo": "<owner/name>", "request": "<demande écrite>" }`,
éventuellement `"service": "<id>"` (service de l'architecture concerné : le front, le
back-office…) et `"design": "<identifiant>"` (artefact design à modifier, voir `list_artefacts`).
`request` est ce que l'utilisateur a écrit dans la boîte « Créer un design » : pars de là sans la
redemander. Depuis le chat, sans contexte : demande le dépôt et la demande si elles manquent, et
le service si l'architecture en a plusieurs qui ont une interface.

## Outils

| Outil | Usage |
| --- | --- |
| Artifact (outil de Claude Code) | créer ou modifier le design sur claude.ai : `action: "quickstart"` avec `intent: "design"`, puis création depuis le type Design et ses instructions ; `read` pour un design existant ; `list` + `read` avec `paths` pour récupérer ses fichiers sur le disque |
| `gestion-projet__list_artefacts`, `get_artefact` | artefacts du projet : designs du même service (style à reprendre), design à modifier (son `source` est le lien claude.ai), études et docs utiles |
| `gestion-projet__architecture_get` | le service (techno du front, dossier) pour des écrans réalisables |
| `gestion-projet__fonctionnel_get` | architecture fonctionnelle (`architecture/FONCTIONNEL.md`) : blocs, rôles, pages, user stories MoSCoW avec critères d'acceptation et droits par rôle, entités ; `issues` des fonctionnalités : la fonctionnalité qu'une issue réalise |
| `cadence__repo_checkout` | worktree pour lire l'interface actuelle (composants, tokens, écrans) |
| `gestion-projet__artefact_save` | ranger le design dans les artefacts du projet |

## Démarche

1. **Comprendre** la demande (`request`) : écrans, parcours, états (vide, chargement, erreur),
   plateforme (bureau, mobile), et le **service** concerné. Une question groupée seulement si
   l'essentiel manque.
2. **Repartir de l'existant** : designs du projet, d'abord ceux du même service (couleurs,
   typographie, composants), études et docs qui cadrent le besoin, et dans le worktree, sous le
   dossier du service, les tokens et composants du front (thème, Tailwind, bibliothèque UI) — le
   design doit pouvoir s'implémenter avec eux. Si un design système existe sur claude.ai,
   utilise-le.
3. **Créer** avec l'outil Artifact : `quickstart` (`intent: "design"`), puis crée le design en
   suivant **les instructions renvoyées par le type** (elles priment sur ce skill pour la forme
   des fichiers). Un écran par plan de travail, nommé clairement, contenu réaliste en français.
   **Modifier** un design existant : lis-le (`read` sur son lien `source`), applique les
   changements demandés en suivant les mêmes instructions, publie la nouvelle version au même lien.
4. **Valider** : donne le lien, résume les écrans, et itère avec l'utilisateur jusqu'à son accord.
5. **Ranger dans le projet** : récupère seulement les fichiers du design (`project/…`, jamais
   `artifact-type/`, ni `SKILL.md` ou `index.html` à la racine) comme le skill « Importer un
   artefact », puis `artefact_save` :
   - nouveau design : `name` clair, `kind: "design"`, `service` (ou `""`), `description` courte,
     `source` (le lien claude.ai), `files` (`[{ "path": "<dossier des fichiers récupérés>" }]`) et
     `entry` (l'écran principal, ex. `project/Main.dc.html`) ;
   - design modifié : `id` de l'artefact, `files` et `replace: true` (les anciens fichiers sont
     remplacés).
   Tout part sur la branche `artefacts` du dépôt : ni worktree à préparer, ni pull request.
6. **Compte rendu** : lien claude.ai, écrans, service, et propose « Créer des issues depuis cet
   artefact » (page Artefacts) pour le réaliser dans l'application.
