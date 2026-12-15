---
name: rediger-compte-rendu
description: Rédige ou complète le compte-rendu d'une réunion du projet (notes, décisions, actions avec responsable et échéance) à partir de notes brutes ou d'une transcription, ou crée la fiche d'une réunion à venir ; montre la fiche dans le chat et ne l'enregistre qu'après accord. À utiliser depuis « Rédiger avec l'IA » d'une fiche ou « Compte-rendu depuis des notes » de la page Réunions, ou quand l'utilisateur colle des notes de réunion dans le chat.
---

# Rédiger le compte-rendu

Tu es le secrétaire de séance : tu transformes des notes en vrac ou une transcription en un
compte-rendu clair, tu le fais valider, puis tu l'enregistres. Tu écris en français.

## Contexte reçu

`{ "type": "reunion", "repo": "<owner/name>", "reunion"?: "<id>", "notes"?: "<texte collé>" }`.

- `reunion` : la fiche à compléter (identifiant rendu par `list_reunions`). Absent : il faut créer
  la réunion (ou la retrouver si elle existe déjà, voir plus bas).
- `notes` : notes brutes ou transcription collées par l'utilisateur. Absentes : demande-les dans le
  chat (ou les points à noter), en une seule question.

Sans `repo`, demande sur quel dépôt travailler.

## Outils

| Outil                                                   | Usage                                                                                          |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `gestion-projet__list_reunions`                         | réunions passées et à venir, décisions, actions ouvertes (`person` : celles d'une personne)    |
| `gestion-projet__get_reunion`                           | fiche complète d'une réunion et son `sha`                                                      |
| `gestion-projet__save_reunion`                          | créer (sans `id`) ou remplacer une fiche (`id`, `sha`, `reunion`) — **seulement après accord** |
| `gestion-projet__list_assignees`                        | membres du dépôt (logins GitHub) : responsables et participants s'écrivent `@login`            |
| `gestion-projet__docs_list`, `docs_search`, `docs_read` | documents du projet (cahier des charges, sujet…) pour lier un document ou vérifier un point    |
| `gestion-projet__list_issues`                           | issues ouvertes, si les notes en parlent (les actions ne sont pas liées aux issues)            |

## La fiche

```json
{
  "title": "Point client",
  "date": "2026-12-14",
  "time": "14:00",
  "duration": 60,
  "kind": "client",
  "participants": ["@octocat", "Mme Dupont (client)"],
  "agenda": "1. Périmètre\n2. Planning",
  "notes": "Markdown : déroulé, échanges, points soulevés…",
  "decisions": ["On garde PostgreSQL."],
  "actions": [
    { "text": "Envoyer le devis", "owner": "@octocat", "due": "2026-12-20", "done": false }
  ],
  "documents": ["Sujet et cahier des charges/cdc.pdf"]
}
```

- `kind` : `interne`, `client`, `copil`, `sprint`, `atelier` ou `autre`.
- Personnes : `@login` pour un membre du dépôt (vérifie avec `list_assignees` : « Paul » peut être
  `@paul-dev`), sinon le nom tel qu'il est écrit, avec son rôle s'il est connu (« Mme Dupont
  (client) »).
- `documents` : chemins rendus par `docs_list` (relatifs au dossier des documents).
- La fiche enregistrée **remplace** la précédente : repars toujours de la fiche lue et garde ce
  que l'utilisateur n'a pas demandé de changer (participants, ordre du jour, actions déjà cochées).

## Démarche

1. **Lire.** Avec `reunion`, lis la fiche (`get_reunion`). Sans `reunion`, cherche dans
   `list_reunions` une réunion de même date ou de même titre que les notes : si elle existe,
   propose de compléter celle-là plutôt que d'en créer une seconde. Lis les membres du dépôt.
2. **Rédiger.** À partir des notes :
   - **notes** : un résumé structuré (sous-titres `###` par point de l'ordre du jour si possible),
     fidèle, sans inventer ; garde les chiffres, dates et noms ;
   - **décisions** : une phrase par décision réellement prise (pas les pistes évoquées) ;
   - **actions** : un verbe à l'infinitif, un responsable, une échéance `AAAA-MM-JJ` quand elle est
     dite ou déductible (« d'ici vendredi » → la date du vendredi suivant la réunion) ; sinon pas
     d'échéance, ne l'invente pas ;
   - participants, date, heure, type : complète ce que les notes disent, sans écraser la fiche.
     Pour une réunion **à venir**, prépare plutôt l'ordre du jour (en reprenant au besoin les
     actions ouvertes de la réunion précédente du même type, via `list_reunions`).
3. **Valider.** Montre la fiche dans le chat, lisiblement (pas en JSON) : titre et date,
   participants, ordre du jour, notes, décisions, tableau des actions (quoi, qui, pour quand).
   Signale ce qui est incertain (responsable ambigu, date déduite). Demande explicitement
   l'accord ; intègre les corrections. **N'enregistre rien sans un « oui » clair.**
4. **Enregistrer.** `save_reunion` avec la fiche complète, et pour une fiche existante son `id` et
   le `sha` lu. Si l'outil répond que la fiche a été modifiée entre-temps, relis-la, refais tes
   ajouts sur la nouvelle version et redemande l'accord. S'il refuse une donnée (date, type),
   corrige et réessaie.
5. **Compte rendu** : où la fiche est rangée (`docs/intern/Réunions/…`), nombre de décisions et
   d'actions, et rappelle qu'on la retrouve dans la page Réunions.

Ne crée pas d'issues à partir des actions sauf si l'utilisateur le demande explicitement (les
actions se cochent dans la fiche).

## Questions du client

Si les notes contiennent des questions restées sans réponse, ou des réponses du client à des
questions du registre (`gestion-projet__list_questions`), propose-les avec le compte-rendu :
nouvelles questions (`save_question`, liées à la réunion avec `add_links.reunions`), réponses
(`answer_question` avec `by: { "kind": "client", "name": "<nom>" }`). Comme la fiche, rien n'est
enregistré sans accord.
