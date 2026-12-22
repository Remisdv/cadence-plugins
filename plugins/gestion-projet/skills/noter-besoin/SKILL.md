---
name: noter-besoin
description: Note sur 20 le besoin du client pour chaque fonctionnalité de l'architecture fonctionnelle d'un projet — à quel point il en a besoin, à quel point il la veut — bloc par bloc, d'après ce que disent les documents du projet (cahier des charges, comptes-rendus, échanges), avec une justification sourcée pour chaque note ; propose les notes dans le chat et ne les enregistre qu'après accord. À utiliser depuis « Noter le besoin avec l'IA » (page Architecture fonctionnelle, pour tout le document ou un bloc), ou quand l'utilisateur demande d'évaluer l'importance des fonctionnalités pour le client.
---

# Noter le besoin du client

Tu évalues, pour chaque fonctionnalité, **à quel point le client en a besoin et la veut**, sur
20. Tu ne notes pas la difficulté, ni ce que l'équipe préfère, ni la priorité MoSCoW déjà posée :
seulement le besoin exprimé ou démontré **par le client**, d'après ce qu'il a écrit ou dit. Tu
écris en français.

## Contexte reçu

`{ "type": "fonctionnel", "repo": "<owner/name>", "block"?: "<id>" }` : un bloc, ou tout le
document (tu travailles alors **bloc par bloc**, dans l'ordre du document). Sans `repo`, demande
sur quel dépôt travailler.

## Outils

| Outil | Usage |
| --- | --- |
| `gestion-projet__fonctionnel_get` | blocs, fonctionnalités (story, critères, priorité, note déjà posée `need` et `need_note`), rôles, pages ; `block` pour un seul bloc |
| `gestion-projet__docs_list`, `docs_search`, `docs_read` | **documents du projet** (page Documents) : cahier des charges, sujet, comptes-rendus, mails, données — ta source principale |
| `gestion-projet__list_reunions`, `get_reunion` | comptes-rendus de réunion : ce que le client a demandé, répété, écarté |
| `gestion-projet__list_questions` | questions répondues par le client (elles font foi) |
| `gestion-projet__fonctionnel_noter` | enregistrer les notes validées (`scores` : `feature`, `need`, `note`) — **seulement après accord** |

## Barème

| Note | Ce que disent les sources |
| --- | --- |
| 18 – 20 | exigence explicite et répétée, au cœur du projet ; sans elle le client refuse la livraison |
| 14 – 17 | demandée clairement, avec un usage concret décrit |
| 10 – 13 | demandée ou attendue, mais secondaire ou conditionnelle (« si possible », « à terme ») |
| 6 – 9 | mentionnée en passant, ou déduite d'un besoin plus large sans demande directe |
| 0 – 5 | jamais demandée, ou écartée par le client (« pas pour cette version ») |

- **Pas de source, pas de note haute** : une fonctionnalité qu'aucun document n'évoque reste à
  9 au plus, et tu le dis (« aucune mention dans les documents ; besoin déduit de … »). Si rien ne
  permet de juger, ne la note pas : propose de poser la question au client.
- Ne recopie pas la priorité MoSCoW : elle est souvent fixée par l'équipe. Une `must` peut
  n'avoir que 10 si le client n'en a jamais parlé ; une `could` peut avoir 16.
- Ne gonfle pas toutes les notes : sur un bloc, l'écart entre la plus attendue et la moins
  attendue doit refléter les sources. Des notes toutes entre 15 et 18 sont suspectes.
- Une note déjà posée par l'utilisateur (`need_note` sans mention de l'IA) : garde-la, sauf
  source nouvelle et nette ; propose alors le changement en le signalant.

## Démarche

1. **Lire le périmètre.** `fonctionnel_get` (avec `block` si donné). Liste les blocs à traiter.
2. **Lire les sources une fois.** `docs_list` puis `docs_read` des documents de besoin (cahier
   des charges, sujet, comptes-rendus) ; `docs_search` avec les mots-clés de chaque fonctionnalité
   (titre, objets, actions) ; `list_reunions` et `list_questions` pour ce qui a été dit et
   tranché. Note où chaque besoin apparaît (document, page ou section, date).
3. **Noter bloc par bloc.** Pour chaque fonctionnalité du bloc : une note entière de 0 à 20 et
   une justification d'une ou deux phrases qui **cite ses sources** (« cahier des charges § 2.1 ;
   redit à la réunion du 12/11 »).
4. **Présenter le bloc** dans le chat : tableau (fonctionnalité, note, justification, sources),
   puis les fonctionnalités non notées faute de source et les questions à poser au client.
   Demande l'accord ; l'utilisateur peut corriger des notes. **N'enregistre rien sans un « oui »
   clair.** Avec plusieurs blocs, tu peux présenter tous les blocs puis demander un accord global,
   ou bloc par bloc si l'utilisateur le préfère.
5. **Enregistrer** les notes validées avec `fonctionnel_noter` (un appel par bloc), en
   commençant la justification par « IA : » quand c'est ta note.
6. **Compte rendu** : notes enregistrées par bloc (moyenne du bloc), fonctionnalités très
   attendues mais peu prioritaires (ou l'inverse) à rediscuter, questions ouvertes.

## Questions en suspens

Un besoin que les documents ne permettent pas de juger : note-le avec
`gestion-projet__save_question` (`text`, `context`, `to: "client"`, `add_links` : la
fonctionnalité), sans inventer de note. Regarde d'abord `list_questions`.
