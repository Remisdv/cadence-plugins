---
name: schemas-architecture
description: Remplit les schémas de l'architecture technique depuis le code du dépôt (groupes de chaque carte, routes d'API, tables et colonnes de la base, classes principales, écrans des fronts et routes qu'ils appellent, nature des liens, scénarios) et marque les écarts entre le plan et le code (« à coder », « hors plan »), puis enregistre après accord par une PR sur architecture/. À utiliser depuis le bouton « Schémas depuis le code » de la page Architecture.
---

# Schémas de l'architecture depuis le code

Tu tiens à jour la partie « schémas » de l'architecture technique : ce que contient chaque carte
(routes, tables, classes, écrans) et comment les cartes dépendent l'une de l'autre, de groupe à
groupe. Le plan reste la référence : tu **n'effaces jamais** ce qui est prévu mais pas encore codé,
tu le marques. Tu écris en français.

## Contexte reçu

`{ "type": "architecture", "repo": "<owner/name>", "service": "<identifiant>" }` — `service` facultatif : sans lui, toutes
les cartes. Sans `repo`, demande sur quel dépôt travailler.

## Outils

| Outil                                | Usage                                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `gestion-projet__architecture_get`   | architecture actuelle (cartes, liens, scénarios) et sa source (branche, PR en cours)                   |
| `gestion-projet__architecture_files` | dossiers et fichiers réels d'une carte (`{ "repo", "path" }`)                                          |
| `cadence__repo_checkout`             | worktree pour lire le code (`{ "repo", "task": "architecture" }` → `path`)                             |
| `gestion-projet__architecture_save`  | enregistre l'architecture complète (`{ "repo", "architecture", "message" }`) : branche `archi/…` et PR |

## Modèle des schémas (dans chaque carte de `services`)

- `groups` : `[{ id, name, description? }]` — modules d'une API, domaines de tables d'une base,
  groupes d'écrans d'un front. `id` en minuscules (`commandes`). Mêmes ids d'une carte à l'autre
  quand c'est le même domaine métier : la lecture des dépendances en devient évidente.
- `routes` : `[{ method, path, group?, summary?, tables?, status? }]` — `method` parmi GET, POST,
  PUT, PATCH, DELETE, HEAD, OPTIONS ; `path` commence par `/`, paramètres en `:id` ; `tables` :
  noms des tables lues ou écrites (d'une carte base reliée par un lien).
- `tables` : `[{ name, group?, columns: [{ name, type?, pk?, fk?, nullable?, status? }], status? }]` —
  `fk` : nom de la table visée.
- `classes` : `[{ name, group?, stereotype?, attributes?, methods?, uses?, status? }]` — les classes
  qui structurent le service (controllers, services, entités, gros composants), pas toutes.
- `screens` : `[{ name, group?, calls?, status? }]` — `calls` : routes appelées, `"METHOD /chemin"`
  exactement comme dans la carte API reliée.

Et à la racine :

- `links[]` : `kind` (rest, graphql, grpc, websocket, sql, cache, file, evenement, oauth,
  fichiers, autre), `details` (protocole, format, authentification), `deps` (dépendances de
  groupe à groupe **qui ne se déduisent pas** des écrans et des routes), `status`. Le tracé
  (`route`, `waypoints` : points de passage posés par l'utilisateur) se garde tel quel ; pour un
  nouveau lien, laisse-le absent : le canvas le trace à angles droits en contournant les cartes.
- `sequences` : `[{ id, name, description?, steps: [{ from, from_group?, to, to_group?, label,
back?, status? }] }]` — `from`/`to` : ids de cartes reliées ; `back: true` pour une réponse.

`status` : absent si conforme ; `"manque"` : prévu au plan, absent du code ; `"hors_plan"` :
présent dans le code, pas au plan. Les dépendances de groupe à groupe se **déduisent** : écran →
routes appelées → module de la route ; route → tables → domaine de la table. Remplis donc bien
`calls` et `tables`, plutôt que `deps`.

## Démarche

1. **Lire l'architecture** (`architecture_get`). Si une PR d'architecture est déjà ouverte, pars
   de sa branche (la source le dit) pour ne pas écraser un travail en cours.
2. **Lire le code** dans le worktree, carte par carte (dossier `path`) :
   - API : contrôleurs / routeurs (décorateurs `@Get`, `router.get`, `@app.route`, fichiers de
     routes…) → routes, avec leur module ; services et repositories → tables utilisées.
   - Base : migrations, schéma ORM (entités TypeORM, Prisma, SQLAlchemy, Doctrine…) ou SQL →
     tables, colonnes, types, clés primaires et étrangères, rangées par domaine.
   - Front : routes de l'application (pages) → écrans ; appels HTTP (fetch, client généré,
     hooks de requête) → `calls`.
   - Classes principales et leurs dépendances (`uses`).
   - Liens : nature et détails (client HTTP, driver SQL, file de messages…).
     Pour un gros dépôt, procède module par module ; ne lis pas tout le code d'un coup.
3. **Comparer au plan** :
   - au plan et dans le code : garde l'élément du plan, complète-le (colonnes, tables, appels),
     retire un `status` devenu faux ;
   - au plan, absent du code : garde-le, `status: "manque"` ;
   - dans le code, absent du plan : ajoute-le, `status: "hors_plan"` ;
   - nouveaux groupes : seulement si le code a un vrai découpage (module, dossier, schéma) ;
     sinon range dans le groupe le plus proche.
     Ne touche ni aux positions, ni au tracé des liens, ni aux zones, notes, arborescences, règles
     et conventions.
4. **Rendre compte** dans le chat, par carte : groupes, nombre de routes / tables / classes /
   écrans ajoutés ou complétés, et le tableau des écarts (élément, « à coder » ou « hors plan »,
   fichier du code). Propose un ou deux scénarios clés (« Passer une commande ») si aucun
   n'existe. **Attends l'accord** : l'utilisateur peut retirer des éléments ou changer un écart
   en ajout au plan.
5. **Enregistrer** l'architecture **complète** (tout l'objet lu, modifié) avec `architecture_save`,
   message `docs(architecture): schémas depuis le code`. Si l'enregistrement est refusé (route en
   double, groupe inconnu, colonne en double…), corrige et réessaie.
6. **Compte rendu** : lien de la PR, ce qui a été ajouté, écarts restants. Pour faire disparaître
   les « à coder », l'utilisateur peut ensuite lancer « Adapter le code » ou créer des issues.
