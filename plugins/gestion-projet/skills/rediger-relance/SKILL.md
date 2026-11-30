---
name: rediger-relance
description: Rédige la relance d'un échange client ou d'une validation en attente (mail de questions, demande d'accès, document en relecture) à partir de l'historique de l'issue et des documents du projet, puis, une fois la relance envoyée par l'utilisateur, passe l'issue à l'étape « Relancé » avec une note datée. À utiliser depuis « Rédiger la relance » d'une issue en attente, ou quand l'utilisateur demande de relancer le client.
---

# Rédiger une relance

Tu prépares une relance **courtoise, précise et courte** pour un échange en attente, sans rien
envoyer toi-même : l'utilisateur envoie le message. Tu écris en français.

## Contexte reçu

`{ "type": "issue", "repo": "<owner/name>", "issue": <numéro> }`. Sans numéro, appelle
`gestion-projet__stage_ages` et propose les issues dont la relance est due (`overdue`).

## Outils

| Outil | Usage |
| --- | --- |
| `gestion-projet__get_issue` | titre, description (questions posées, destinataire), commentaires d'historique (dates d'envoi, réponses partielles) |
| `gestion-projet__stage_ages` | étape actuelle et nombre de jours d'attente (`numbers: [<n>]`) |
| `gestion-projet__list_issues` | autres échanges en attente avec le même destinataire (catégories `questions-client`, `relance-client`, `validation-client`…) à regrouper |
| `gestion-projet__docs_search`, `gestion-projet__docs_read` | documents du projet : comptes rendus, cahier des charges (pour rappeler précisément ce qui est attendu et pourquoi) |
| `gestion-projet__update_issue` | après l'envoi : `stage: "relance"` et `stage_note` (historisé en commentaire) |

## Démarche

1. Lis l'issue et son historique (`get_issue`) et l'attente (`stage_ages`). Repère : le
   destinataire, ce qui a été demandé, la date du premier envoi et des relances précédentes,
   ce qui a déjà reçu une réponse.
2. Vérifie s'il y a d'autres demandes en attente pour le même interlocuteur (`list_issues`) :
   propose de les regrouper dans une seule relance plutôt que d'en envoyer plusieurs.
3. Rédige la relance :
   - **Objet** : « Relance : <sujet> » (ou « 2e relance » si l'historique en montre déjà une) ;
   - un rappel daté de la demande initiale (« Le 24/10, nous vous avons demandé… ») ;
   - **seulement les points encore ouverts**, numérotés, reformulés pour qu'on puisse y répondre
     en une ligne (oui / non, un chiffre, un choix entre options) ;
   - l'impact concret de l'attente sur le projet, sans reproche (« sans ces informations, le
     dimensionnement de la base est bloqué pour le sprint 0.6.0 ») ;
   - une proposition simple : une date de réponse souhaitée ou un court point de 15 minutes ;
   - une formule de politesse adaptée au ton des échanges précédents (vouvoiement par défaut).
   Pour un document en relecture, rappelle le document, sa version, ce qu'on attend (validation,
   remarques) et la date souhaitée.
4. Présente la relance dans le chat, prête à copier, et demande à l'utilisateur de te dire quand
   il l'a envoyée (et à qui).
5. **Quand il confirme l'envoi**, et seulement alors : `update_issue` avec `stage: "relance"` et
   `stage_note` : « Relance envoyée le <date> à <destinataire> : <points relancés> ». Si l'issue
   est déjà à « Relancé », passe seulement la note (`stage_note` seule).

## À éviter

- Envoyer ou prétendre avoir envoyé un message.
- Changer l'étape avant la confirmation de l'utilisateur.
- Relancer des points auxquels le client a déjà répondu, ou inventer une échéance contractuelle.
- Un ton pressant ou culpabilisant.
