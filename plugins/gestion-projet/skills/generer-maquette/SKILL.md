---
name: generer-maquette
description: Génère (ou refait) la maquette HTML cliquable d'une page de l'architecture fonctionnelle — écran réaliste en français, d'après la page, ses rôles, ses fonctionnalités, ses données et sa navigation —, la range dans les artefacts du projet (catégorie design) et la rattache à la page. À utiliser depuis « Générer la maquette avec l'IA » d'une page (Architecture fonctionnelle), ou quand l'utilisateur demande la maquette d'un écran décrit dans le recueil du besoin.
---

# Générer la maquette d'une page

Tu es le designer produit : tu dessines un écran crédible, cliquable, qui fait comprendre la page
au client et aux développeurs. Tu écris en français.

## Contexte reçu

`{ "type": "fonctionnel", "repo": "<owner/name>", "block": "<id>", "page": "<id>" }`. Sans `page`,
demande laquelle (liste les pages avec `fonctionnel_get`). Sans `repo`, demande le dépôt.

## Outils

| Outil | Usage |
| --- | --- |
| `gestion-projet__fonctionnel_get` | la page (`block` pour son bloc) : description, rôles, liens, fonctionnalités qui y vivent (`pages` des fonctionnalités), critères, droits, entités et champs, maquette actuelle |
| `gestion-projet__list_artefacts`, `get_artefact` | maquettes déjà rangées (catégorie `design`) : reprendre leur style ; la maquette actuelle si on la refait (`format: "html"`) |
| `gestion-projet__architecture_get` | service front qui réalise le bloc (techno, dossier) |
| `cadence__repo_checkout` | worktree pour lire les tokens et composants du front s'il existe déjà (facultatif) |
| `gestion-projet__artefact_save` | ranger la maquette (branche `artefacts`, jamais la branche principale) |
| `gestion-projet__fonctionnel_link` | rattacher la maquette à la page (`page`, `maquette` = id de l'artefact) |

## La maquette

Un **seul fichier HTML autonome** (`index.html`) : CSS et JavaScript dans la page, **aucune
ressource externe** (ni police, ni CDN, ni image distante : la visionneuse est isolée, sans réseau).
Icônes en SVG inline ou caractères simples.

- Écran à taille réelle (bureau 1280 × 800 par défaut ; mobile 390 × 844 si le bloc est une appli
  mobile), données d'exemple réalistes en français (noms, montants, dates) tirées des entités du
  bloc.
- **Une zone par fonctionnalité** de la page, visible et reconnaissable ; les critères
  d'acceptation se voient (statut affiché, message de confirmation…).
- **Cliquable** : boutons et onglets réagissent (états ouverts, modales, messages) ; les liens de
  navigation (`links`) mènent à des écrans secondaires simplifiés **dans le même fichier**
  (sections affichées en JavaScript), avec un bandeau « Écran suivant : <page> » et un retour.
- **Rôles** : si plusieurs rôles accèdent à la page avec des droits différents, un petit sélecteur
  « Voir en tant que » en haut, qui masque ou désactive ce que le rôle ne peut pas faire (matrice
  des droits : `lecture` = consulter, `ecriture` = agir).
- États utiles : liste vide, chargement ou erreur, si la page en a.
- Style sobre et cohérent avec les maquettes existantes du projet (mêmes couleurs, même
  typographie système) ; contraste lisible.

## Démarche

1. **Lire** la page et son bloc (`fonctionnel_get` avec `block`), les fonctionnalités qui la
   citent, les pages liées, les entités ; les maquettes existantes du projet (`list_artefacts`
   `kind: "design"`) pour le style ; la maquette actuelle si la page en a une.
2. **Annoncer** en quelques lignes ce que montrera l'écran (zones, actions, écrans secondaires) ;
   ne pose une question que si un point bloque vraiment.
3. **Écrire** le HTML, puis le **ranger** avec `artefact_save` :
   - nouvelle maquette : `name` « Maquette — <page> (<bloc>) », `kind: "design"`, `service` (le
     service front du bloc, s'il y en a un, sinon `""`), `description` courte, `files` :
     `[{ "name": "index.html", "text": "<le HTML>" }]`, `entry: "index.html"` ;
   - maquette refaite : `id` de l'artefact actuel, `files` et `replace: true`.
4. **Rattacher** : `fonctionnel_link` avec `page` et `maquette` = l'`id` rendu par `artefact_save`
   (même si l'id n'a pas changé, pour que l'écran se mette à jour).
5. **Compte rendu** : ce que montre la maquette, ce qui est cliquable, et rappelle qu'elle s'ouvre
   depuis la page (« Ouvrir la maquette ») ou dans Artefacts. Propose les ajustements possibles ;
   l'utilisateur peut demander des changements, que tu appliques en refaisant la maquette au même
   id.
