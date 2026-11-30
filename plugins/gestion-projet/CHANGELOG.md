# Gestion de projet — nouveautés

## 0.10.0

**Suivi du projet**

- **Depuis votre dernière visite** (écran Sprint) : releases livrées, issues terminées, PR
  fusionnées, réponses du client reçues, nouvelles issues, PR à la CI rouge ou en attente de revue
  (outil `whats_new`).
- **Bilans et rapports d'avancement** : « Bilan » d'un sprint terminé, « Rédiger le bilan » d'une
  release livrée, « Rapport d'avancement » pour un comité de pilotage (skill `rediger-bilan`),
  rangés dans les documents du projet après accord (outil `docs_write`).
- **Relances datées** : les étapes d'attente (envoyé, en attente de réponse, relancé, en relecture)
  affichent leurs jours d'attente ; au-delà de `relance_days` (5 jours par défaut), filtre
  « Relances dues » et « Rédiger la relance » (skill `rediger-relance`, outil `stage_ages`).

**Équipe et issues**

- **Charge de l'équipe** : capacité par personne et par sprint (« Dépôt et équipe », outil
  `team_save`), carte de charge sur l'écran Sprint, filtre du tableau par personne.
- **File « À trier »**, **Mes issues** et **modifications par lot** dans la vue Issues
  (catégorie, état, priorité, story points, version, « M'assigner ») ; « Trier avec l'IA » et
  « Estimer avec l'IA » des issues non estimées (skill `trier-issues`).
- **Relations natives de GitHub** : sous-issues (`parent`) et dépendances « blocked by »
  (`blocked_by`) lues et écrites ; le remplissage des sprints et la prévision de la roadmap en
  tiennent compte ; types d'issues natifs lus en repli des labels `type/*`. « Découper l'issue »
  crée des sous-issues natives.

**Planning**

- Lignes de tête des **sprints** et des **fins estimées des jalons** dans le Gantt ; une tâche liée
  à un jalon est signalée quand le rythme réel menace son échéance.

**Sous le capot**

- Serveur découpé : paramètres (`server/params.rs`), relations natives (`server/relations.rs`),
  suivi (`server/suivi.rs`), tests (`server/tests*.rs`).
- Nouveaux scénarios sur le faux GitHub : dépendances natives au remplissage, CI rouge qui bloque
  la livraison, relances, charge de l'équipe, « Quoi de neuf », bilans écrits dans les documents.
- Documentation remise à jour pour le dépôt unique (plus de « Tous les dépôts ») ; vue Documents et
  outils `docs_*` documentés.

## 0.9.0

- Issues en table groupée, catégories domaine › catégorie avec pipelines d'étapes ; dépôt actif,
  équipe et documents du projet.
