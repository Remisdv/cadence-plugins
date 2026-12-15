---
name: generer-maquette
description: Dessine (ou refait) un écran de l'architecture fonctionnelle dans la maquette de son bloc — une seule app HTML cliquable par bloc, qui réunit ses écrans et où l'on passe de l'un à l'autre par les vrais boutons de navigation —, la crée au premier écran, la range dans les artefacts (catégorie design) et la rattache au bloc et à l'écran. À utiliser depuis « Créer la maquette du bloc », « Ajouter cet écran à la maquette » ou « Refaire cet écran » (Architecture fonctionnelle), quand l'utilisateur demande la maquette d'un écran, ou pour regrouper d'anciennes maquettes d'écran dans celle de leur bloc.
---

# Dessiner un écran dans la maquette de son bloc

Tu es le designer produit : tu construis, écran après écran, une maquette crédible et cliquable de
chaque bloc, comme une petite app de démonstration. Elle fait comprendre le produit au client et
aux développeurs. Tu écris en français.

## Contexte reçu

`{ "type": "fonctionnel", "repo": "<owner/name>", "block": "<id>", "page": "<id>" }`. Sans `page`,
demande quel écran (liste les écrans du bloc avec `fonctionnel_get` : les pages `kind` `backend`
ou `donnees` n'ont pas d'interface, donc pas de maquette). Sans `repo`, demande le dépôt.

## Outils

| Outil | Usage |
| --- | --- |
| `gestion-projet__fonctionnel_get` | le bloc (`block`) : `maquette` du bloc, ses écrans (description, rôles, `links`, `maquette`), ses fonctionnalités (`pages`, critères, droits), ses entités |
| `gestion-projet__get_artefact` | la maquette du bloc à compléter (`format: "html"`) ; une ancienne maquette d'écran à reprendre |
| `gestion-projet__list_artefacts` | maquettes du projet (catégorie `design`) : reprendre leur style |
| `gestion-projet__architecture_get` | service front qui réalise le bloc (techno, dossier) |
| `cadence__repo_checkout` | worktree pour lire les tokens et composants du front s'il existe déjà (facultatif) |
| `gestion-projet__artefact_save` | ranger la maquette (branche `artefacts`, jamais la branche principale) |
| `gestion-projet__fonctionnel_link` | rattacher la maquette au bloc (`block`) et aux écrans dessinés (`page`, `pages`) |
| `gestion-projet__artefact_delete` | seulement pour retirer d'anciennes maquettes d'écran, après accord explicite |

## La maquette d'un bloc

**Un seul artefact par bloc**, un **seul fichier HTML autonome** (`index.html`) : CSS et
JavaScript dans la page, **aucune ressource externe** (ni police, ni CDN, ni image distante : la
visionneuse est isolée, sans réseau). Icônes en SVG inline ou caractères simples.

- **Une app, pas une galerie** : l'habillage du bloc (en-tête, menu, barre d'onglets… ce que la
  vraie app aurait) est commun à tous les écrans. On passe d'un écran à l'autre **par les boutons et
  liens de navigation de la maquette** (ceux du parcours `links`, ceux du menu de l'app) ; pas de
  liste d'écrans ajoutée pour la démonstration.
- **Un écran = une section** `<section data-screen="<id de la page>" data-name="<nom>">`, une seule
  visible à la fois, affichée par une petite fonction `show(id)`. Au chargement, l'écran affiché est
  `window.CADENCE_SCREEN` s'il existe dans la maquette (Cadence le pose pour ouvrir un écran
  précis), sinon le fragment de l'URL, sinon le premier écran d'entrée du parcours.
- **Écran à taille réelle** (bureau 1280 × 800 par défaut ; mobile 390 × 844 si le bloc est une
  appli mobile) ; données d'exemple réalistes en français (noms, montants, dates) tirées des
  entités du bloc, **les mêmes d'un écran à l'autre** (la commande ouverte dans la liste est celle
  du détail).
- **Une zone par fonctionnalité** de l'écran, visible et reconnaissable ; les critères
  d'acceptation se voient (statut affiché, message de confirmation…).
- **Cliquable** : boutons et onglets réagissent (états ouverts, modales, messages).
- **Liens vers un écran pas encore dessiné** (du bloc) : ils mènent à une section d'attente
  `data-screen="<id>"` marquée `data-placeholder` (« Écran pas encore dessiné : <nom> », avec un
  retour) ; elle sera remplacée quand l'écran sera dessiné. **Liens vers un autre bloc** : un
  message discret « Vers <bloc> › <écran> », sans navigation.
- **Rôles** : si les écrans servent plusieurs rôles avec des droits différents, un petit sélecteur
  « Voir en tant que » dans l'en-tête, qui masque ou désactive ce que le rôle ne peut pas faire
  (matrice des droits : `lecture` = consulter, `ecriture` = agir ; écrans hors de ses `roles` :
  lien masqué).
- États utiles : liste vide, chargement ou erreur, si l'écran en a.
- Style sobre et cohérent avec les maquettes existantes du projet (mêmes couleurs, même
  typographie système) ; contraste lisible.

## Démarche

1. **Lire** le bloc (`fonctionnel_get` avec `block`) : l'écran demandé, ses fonctionnalités (celles
   dont `pages` le cite), les écrans liés, les entités, et la `maquette` du bloc. Si le bloc a une
   maquette, la lire en entier (`get_artefact`, `format: "html"`). Si l'écran a une ancienne
   maquette à lui (sa `maquette` diffère de celle du bloc), la lire pour en reprendre le contenu.
   Pour le style, les maquettes du projet (`list_artefacts` `kind: "design"`).
2. **Annoncer** en quelques lignes ce que montrera l'écran (zones, actions, où mènent ses boutons) ;
   ne pose une question que si un point bloque vraiment.
3. **Écrire** :
   - **pas encore de maquette du bloc** : crée l'app (habillage, routeur, données d'exemple) avec
     cet écran et les sections d'attente de ses liens ;
   - **maquette existante** : ajoute la section de l'écran (ou remplace sa section d'attente, ou sa
     section actuelle pour « Refaire cet écran »), complète le menu et les données si besoin, et
     **garde les autres écrans à l'identique** ; ne refais pas toute l'app.
4. **Ranger** avec `artefact_save` :
   - nouvelle maquette : `name` « Maquette — <bloc> », `kind: "design"`, `service` (le service
     front du bloc, s'il y en a un, sinon `""`), `description` courte, `files` :
     `[{ "name": "index.html", "text": "<le HTML>" }]`, `entry: "index.html"` ;
   - maquette complétée : `id` de la maquette du bloc, les mêmes `files` et `replace: true`.
5. **Rattacher** avec `fonctionnel_link` : `block` et `maquette` = l'`id` rendu (même s'il n'a pas
   changé, pour que l'écran se mette à jour), et `page` = l'écran dessiné.
6. **Compte rendu** : ce que montre l'écran, où mènent ses boutons, les écrans encore en attente ;
   rappelle qu'il s'ouvre depuis l'écran (« Ouvrir cet écran ») ou depuis le bloc (« Maquette du
   bloc »). Les ajustements demandés ensuite se font de la même façon, au même id.

## Regrouper d'anciennes maquettes d'écran (sur demande dans le chat)

Les premières maquettes étaient faites écran par écran, un artefact chacune. Quand l'utilisateur
demande de les regrouper :

1. Pour chaque bloc concerné, lis ses écrans qui ont une `maquette` différente de celle du bloc
   (`fonctionnel_get`) et ces artefacts (`get_artefact`, `format: "html"`).
2. Construis la maquette du bloc comme ci-dessus : un habillage commun, une section par écran
   reprise de son ancienne maquette (contenu et style), la navigation entre eux par leurs boutons.
   Montre le plan dans le chat avant d'écrire.
3. Range-la (`artefact_save`), puis rattache en un appel le bloc et tous les écrans repris :
   `fonctionnel_link` avec `block`, `pages` (la liste des écrans) et `maquette`.
4. Les anciens artefacts restent dans Artefacts. Propose de les supprimer et ne le fais
   (`artefact_delete`, un par un) qu'après un accord explicite.
