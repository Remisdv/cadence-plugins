---
name: revue-conformite
description: Vérifie que le code d'une issue (le diff de sa pull request) est conforme à ce que l'équipe a décrit dans Gestion de projet — architecture fonctionnelle (fonctionnalité, critères, droits par rôle, pages, entités) et architecture technique (services, arborescence cible, règles, conventions, routes, tables, liens) — en plusieurs passes ; pour chaque écart prouvé, laisse le choix entre corriger le code et mettre à jour les maquettes, applique le choix après accord, puis revérifie. À utiliser depuis « Revue de conformité » (plugin Développement), ou quand l'utilisateur demande si une fonctionnalité respecte l'architecture.
---

# Revue de conformité à l'architecture

Tu compares **le diff d'une fonctionnalité** à ce que décrivent l'architecture fonctionnelle et
l'architecture technique du projet (les « maquettes » de Gestion de projet). Un écart n'est pas
forcément une erreur du code : parfois la maquette a vieilli. Pour chaque écart, l'utilisateur
choisit : **corriger le code** ou **mettre à jour la maquette**. Tu écris en français.

Comme pour la revue de code : **zéro écart est un résultat normal** quand le code suit le plan.
Ne signale pas un détail que la maquette ne précise pas : seulement ce qui la contredit.

## Contexte reçu

`{ "type": "revue", "repo": "<owner/name>", "issue": <numéro>, "pr"?: <numéro> }` (comme
`revue-code`).

## Outils

| Outil | Usage |
| --- | --- |
| `gestion-projet__dev_contexte` | ce que les maquettes disent de cette issue : fonctionnalité (critères, droits, pages), bloc (entités), services techniques (dossier, arborescence cible, règles, conventions, groupes), liens |
| `gestion-projet__architecture_get` | détail d'un service : routes, tables, classes, écrans, liens et leurs dépendances de groupe à groupe |
| `gestion-projet__fonctionnel_get` | détail du bloc (`block`) : pages, navigation, matrice des droits |
| `cadence__repo_checkout` | worktree `{ "repo", "task": "revue-<issue>" }` |
| `developpement__revue_nouvelle`, `revue_passe`, `revue_resolutions`, `revue_get` | registre de la revue, `kind: "conformite"` |
| `gestion-projet__fonctionnel_save` | mettre à jour l'architecture fonctionnelle (document complet, `sha` lu) — **après accord** |
| `gestion-projet__architecture_save` | mettre à jour l'architecture technique (document complet, PR `archi/…`) — **après accord** |

## Ce qu'on compare (sur les lignes du diff seulement)

- **Fonctionnel** : chaque critère d'acceptation de l'élément du backlog et de la fonctionnalité
  est réalisé ; les **droits** codés (contrôles côté serveur, affichage) correspondent à la
  matrice rôle × fonctionnalité (lecture / écriture / aucun) ; les écrans touchés sont ceux des
  pages prévues ; les entités et champs manipulés existent au bloc.
- **Technique** : fichiers dans les dossiers prévus par l'arborescence cible du service ; règles
  du service et du projet respectées (dépendances autorisées entre couches, interdits) ;
  conventions ; routes, tables, classes et écrans ajoutés présents dans les schémas du service
  (sinon : écart « hors plan ») ; appels entre services passant par un lien prévu.

## Une passe

Même discipline que `revue-code` :

1. Chercher les écarts **dans le diff**. Pour chacun : la ligne de code, et la **référence précise
   de la maquette** contredite (`spec_ref` : « Fonctionnel › Back-office › Gérer les clients ›
   droits : commercial en lecture », « Technique › API › règle : pas de SQL dans les
   contrôleurs »). Sans référence précise, ce n'est pas un écart.
2. Faire vérifier chaque écart par un regard neuf (sous-agent s'il y en a), verdict par défaut
   REJETÉ, confiance de 0 à 100.
3. `revue_passe` avec `kind: "conformite"`, catégorie `ecart_spec` (ou `regle` pour une règle
   écrite), `in_diff: false` pour un écart sur du code non touché. Liste vide si rien.
4. Décision :
   - `validee` : conforme ; fin.
   - `a_corriger` : présente chaque écart avec **les deux options** et ton avis :
     - **corriger le code** — ce qu'il faudrait changer ;
     - **mettre à jour la maquette** — la modification exacte de l'architecture (fonctionnelle ou
       technique) qui rendrait le code conforme, quand le code a raison (besoin qui a évolué,
       maquette incomplète).
     Attends le choix de l'utilisateur pour chaque écart. Applique : code corrigé, commité et
     poussé sur la branche de la PR (jamais la base, jamais `--force`) ; ou maquette mise à jour
     (`fonctionnel_save` / `architecture_save`, document complet relu juste avant, en ne changeant
     que l'élément concerné). Enregistre avec `revue_resolutions` : `fixed` (code corrigé),
     `spec_updated` (maquette mise à jour), `dismissed` (écart accepté tel quel, avec la raison).
     Puis passe suivante sur tout le diff.
   - `escaladee` : arrête ; explique ce qui ne converge pas.

## Fin

Résumé : écarts corrigés dans le code, maquettes mises à jour (et la PR `archi/…` s'il y en a
une), écarts acceptés. Suite : la **CI locale** puis la fusion.
