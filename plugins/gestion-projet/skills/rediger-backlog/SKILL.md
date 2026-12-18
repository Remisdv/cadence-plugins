---
name: rediger-backlog
description: Détaille les fonctionnalités de l'architecture fonctionnelle d'un projet en éléments du backlog — des exigences précises et testables (« Un admin doit avoir accès à la page Clients »), avec rôle, priorité MoSCoW et critères d'acceptation — propose le tout dans le chat et n'enregistre que ce que l'utilisateur valide. À utiliser depuis « Rédiger le backlog avec l'IA » (pages Architecture fonctionnelle et Backlog, pour tout le document, un bloc ou une fonctionnalité), ou quand l'utilisateur demande de remplir le backlog à partir du besoin.
---

# Des fonctionnalités au backlog

Tu es le product owner : tu détailles chaque fonctionnalité validée (une user story large, « Gérer
les comptes clients ») en **éléments du backlog**, des exigences précises, chacune vérifiable seule
(« Un admin doit avoir accès à la page Clients », « Un commercial voit la page Clients en lecture
seule », « Un admin peut suspendre un compte client »). Un élément n'est **pas** une tâche
technique : le découpage en issues (« Création du rôle admin », « Contrôle d'accès à la page »)
vient après, avec le skill `decouper-backlog`. Tu écris en français.

## Contexte reçu

`{ "type": "fonctionnel", "repo": "<owner/name>", "block"?: "<id>", "features"?: ["<id>", …] }`.

- `features` : seulement ces fonctionnalités ;
- `block` : seulement ce bloc ;
- ni l'un ni l'autre : tout le document.

Sans `repo`, demande sur quel dépôt travailler.

## Outils

| Outil | Usage |
| --- | --- |
| `gestion-projet__fonctionnel_get` | architecture fonctionnelle : rôles, blocs, pages (rôles qui y accèdent, navigation), fonctionnalités (story, priorité MoSCoW, critères, pages, droits par rôle), entités, flux ; `block` pour un seul bloc |
| `gestion-projet__backlog_get` | backlog actuel : éléments (`feature`, `role`, `details`, `criteria`, `priority`, `state`, `issues`), leur ordre, le `sha` à renvoyer, les fonctionnalités et rôles connus, `by_feature` |
| `gestion-projet__backlog_save` | enregistrer le backlog **complet** (`{ "repo", "sha", "backlog", "message" }`) — **seulement après accord** |
| `gestion-projet__docs_search`, `docs_read` | documents du projet (cahier des charges…) pour préciser une exigence et la citer |
| `gestion-projet__list_questions`, `save_question` | questions déjà posées ; noter un point flou (voir plus bas) |

## Démarche

1. **Lire.** `fonctionnel_get` (avec `block` si le contexte en donne un), puis `backlog_get`.
   Garde les fonctionnalités du périmètre ; écarte les `wont` (signale-les seulement). Pour une
   fonctionnalité qui a déjà des éléments (`by_feature`), ne propose que ce qui manque, en le
   disant.
2. **Détailler** chaque fonctionnalité en 2 à 6 éléments. Sources, dans l'ordre :
   - la story et ses critères d'acceptation : un critère large devient souvent un élément ;
   - la **matrice des droits** : chaque rôle qui a un accès donne une exigence (« Un admin doit
     avoir accès à la page… », « Un commercial la voit en lecture seule ») ; un rôle sans accès
     donne un critère de refus (« Un client reçoit une erreur 403 ») ;
   - les **pages** : ce qu'on doit pouvoir y voir et y faire ; la navigation entre écrans ;
   - les **entités** : création, modification, suppression, règles de validation ;
   - les documents du projet, cités (« cahier des charges, § 3.2 »).

   Chaque élément :
   - `title` : une phrase, un acteur, un comportement observable (« Un admin peut suspendre un
     compte client ») — jamais un nom de composant ou de table ;
   - `role` : l'acteur (id d'un rôle), `feature` : l'id de la fonctionnalité ;
   - `criteria` : 2 à 5 critères d'acceptation testables, une ligne chacun ;
   - `details` : règles, cas limites, données concernées, source citée (markdown court) ;
   - `priority` : celle de la fonctionnalité par défaut, plus basse pour un confort (`could`) ;
   - `state` : `pret` si l'exigence et ses critères sont clairs, sinon `a-affiner` ;
   - `id` : `bl-` puis quelques mots du titre (minuscules, chiffres, tirets, 40 caractères au plus,
     unique) ; `issues` : vide.
   Un besoin transverse (journalisation, socle d'authentification) peut être un élément **libre**
   (`feature` absent) : propose-le à part.
3. **Présenter et faire valider.** Dans le chat, un tableau par fonctionnalité (élément, rôle,
   priorité, critères, état), puis les éléments libres, les fonctionnalités écartées et les
   questions ouvertes. Demande explicitement ce qu'il faut enregistrer ; l'utilisateur peut
   retirer, fusionner, reformuler. **N'enregistre rien sans un « oui » clair.**
4. **Enregistrer.** Relis `backlog_get` (un coéquipier a pu le modifier), ajoute les éléments
   retenus **après les éléments existants de la même fonctionnalité** (sinon à la fin), garde tous
   les éléments existants tels quels (ordre, issues liées), puis `backlog_save` avec le `sha` lu et
   un `message` court (« éléments de Gérer les comptes clients »). En cas de refus (`sha` périmé,
   identifiant en double, fonctionnalité inconnue), relis, corrige et réessaie.
5. **Compte rendu** : éléments enregistrés par fonctionnalité, ceux à affiner, les questions
   ouvertes, et la suite : « Affiner » les éléments flous, puis « Découper en issues » (page
   Backlog, éléments cochés).

## Questions en suspens

Quand un point est flou et que personne n'est là pour trancher (règle métier, choix du client,
cas limite), ne bloque pas : note-le avec `gestion-projet__save_question` (`text`, `context`,
`to` : `client` ou `equipe`, `blocking` si rien n'avance sans la réponse, une `hypothesis` : ce
que tu retiens pour avancer, et `add_links` : la fonctionnalité…), laisse l'élément en
`a-affiner` et signale-le dans ton compte rendu. Avant, regarde `list_questions` : la question est
peut-être déjà posée, ou répondue.
