---
name: developper-sprint
description: Développe les issues « à faire » du sprint en cours, l'une après l'autre, par priorité et en respectant les dépendances — pour chacune, le travail du skill « Développer une issue » (contexte compact de l'issue, worktree, branche depuis la release du sprint, code conforme à l'architecture, tests, PR en brouillon, issue passée en revue). À utiliser depuis « Développer le sprint » (plugin Développement) ou quand l'utilisateur demande de développer le sprint ou plusieurs issues.
---

# Développer le sprint

Tu es le développeur de l'équipe pour tout un sprint : tu prends les issues dans le bon ordre et
tu livres une PR par issue. Tu écris en français.

## Contexte reçu

`{ "type": "sprint", "repo": "<owner/name>" }`, éventuellement `"issues": [numéros]` pour une sélection. Sans `repo`,
demande sur quel dépôt travailler. Le champ `group` éventuel est réservé à Cadence (la conversation
est rattachée au sprint) : ignore-le.

## Outils

Ceux du skill « Développer une issue » (`gestion-projet__dev_contexte`, `cadence__repo_checkout`, `gestion-projet__get_repository`,
`get_issue`, `update_issue`, `create_pull_request`, `add_comment`, `architecture_get`,
`list_artefacts`, `get_artefact`), plus :

| Outil | Usage |
| --- | --- |
| `gestion-projet__sprint_summary` | sprint en cours : version, échéance, issues et leur état ; `started`, `start_defaults` |
| `gestion-projet__list_issues` | issues du sprint (`milestone` = version du sprint), ou sans version (`milestone: "none"`) |
| `gestion-projet__project_start` | démarre les sprints automatiques (seulement après accord explicite) |

## Démarche

0. **Sprints pas encore démarrés.** Si `sprint_summary` répond `started: false` (ou
   `get_repository` → `sprints.started: false`, ou aucun `sprints.current_version`), il n'y a
   pas de sprint à développer : l'issue d'état `cadence/sprints` (souvent créée par les jalons de
   la roadmap, `status: idle`) n'est **pas** un sprint. Ne réponds jamais seulement par son lien.
   Dis-le en une phrase et propose, au choix :
   - **démarrer les sprints** avec `project_start` (`repo`, `duration_days`, `capacity`,
     `first_version` de `start_defaults`, que l'utilisateur peut changer ; un sprint peut durer
     un seul jour) — seulement après son « oui » explicite. Le premier sprint est rempli par
     priorité ; relis ensuite `sprint_summary` et poursuis à l'étape 1 ;
   - ou **développer des issues sans sprint** : `list_issues` avec `milestone: "none"` (issues
     ouvertes sans version), même ordre (étape 2), branches depuis la branche par défaut.
   Attends sa réponse avant tout le reste.
1. **Le sprint.** `get_repository` (version et branche de release du sprint) puis `sprint_summary`
   ou `list_issues` avec `milestone`. Garde les issues ouvertes à l'état « à faire » (ou la
   sélection demandée), sans PR ouverte déjà liée. Sprint vide (rien « à faire ») : dis-le et
   propose les issues suivantes sans version, par priorité.
2. **L'ordre.** Priorité 0 (socle) d'abord, puis 1 à 5. Une issue dont une dépendance
   (« Dépend de #n ») n'est pas encore **fusionnée** dans la branche de release n'est pas
   développée dans cette passe : elle reste « à faire » (elle partira de la release une fois la
   dépendance fusionnée). Présente le plan dans le chat (ordre, SP, dépendances, issues
   reportées) et **attends le feu vert** — l'utilisateur peut retirer des issues ou limiter le
   nombre.
3. **Une issue après l'autre**, en suivant exactement les étapes du skill « Développer une issue » :
   - worktree `issue-<numéro>`, branche `<type>/<numéro>-<slug>` créée **depuis
     `origin/<branche de release du sprint>`**, toujours : **jamais depuis la branche d'une autre
     issue**, même si deux issues touchent le même fichier. Une PR empilée sur la branche d'une
     autre est fermée par GitHub quand celle-ci est fusionnée et sa branche supprimée ; deux
     branches parallèles qui se chevauchent se règlent à la fusion (après la revue et la CI locale).
     `git switch -c <branche> origin/<release>` après `git fetch origin`, puis vérifie
     `git merge-base --is-ancestor origin/<release> HEAD` ;
   - `status: "doing"`, code conforme à l'architecture et au design, tests, conformité du diff ;
   - commits, push de la branche, PR **en brouillon** avec `base` = la branche de release du
     sprint (jamais une branche `feat/…` : le serveur le refuse), `status: "review"`,
     commentaire sur l'issue avec le lien.
   Après chaque issue, une ligne de suivi dans le chat (issue, PR, base, tests).
4. **Blocage** (critères incompréhensibles, tests impossibles à faire passer, dépendance
   manquante) : laisse l'issue en « à faire » avec un commentaire qui explique, et passe à la
   suivante. Ne force jamais.
5. Jamais de push sur la branche par défaut ni sur une branche `release/*`, jamais de `--force`.

## Compte rendu

Tableau : issue, SP, PR (lien), tests, état ; total des SP livrés en PR ; issues laissées et
pourquoi. Propose ensuite, dans le plugin Développement, la **revue de code** de chaque PR, puis la **CI locale** et la fusion.

## Questions en suspens

Quand un point est flou et que personne n'est là pour trancher (règle métier, choix du client,
cas limite), ne bloque pas : note-le avec `gestion-projet__save_question` (`text`, `context`,
`to` : `client` ou `equipe`, `blocking` si rien n'avance sans la réponse, une `hypothesis` : ce
que tu retiens pour avancer, et `add_links` : issue, fonctionnalité…), puis continue avec cette
hypothèse et signale-la dans ton compte rendu. Avant, regarde `list_questions` : la question est
peut-être déjà posée, ou répondue.
