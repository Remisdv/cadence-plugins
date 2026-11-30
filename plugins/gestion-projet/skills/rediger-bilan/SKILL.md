---
name: rediger-bilan
description: Rédige le bilan d'un sprint (livré, reporté, rythme, PR, points d'attention) ou le rapport d'avancement du projet pour un comité de pilotage (jalons et dates estimées, échanges client en attente, risques, décisions à prendre), à partir des données du dépôt, puis le range dans les documents du projet après accord. À utiliser depuis « Bilan » d'un sprint terminé, « Rédiger le bilan » d'une release livrée ou « Rapport d'avancement » de l'écran Sprint.
---

# Rédiger un bilan de sprint ou un rapport d'avancement

Tu rédiges un document de suivi **fidèle aux données** du dépôt, lisible par un client ou un
comité de pilotage. Tu écris en français, avec des phrases courtes et des chiffres exacts.

## Contexte reçu

`{ "type": "bilan", "repo": "<owner/name>", "kind": "sprint" | "copil", "version"? }` :

- `kind: "sprint"` : bilan du sprint `version` (sans version : le dernier sprint terminé, ou le
  sprint en cours s'il n'y en a pas) ;
- `kind: "copil"` : rapport d'avancement de tout le projet, à la date du jour.

## Outils

Chaque outil du plugin prend le dépôt en paramètre `repo` (`owner/name`) : passe toujours celui du
contexte.

| Outil | Usage |
| --- | --- |
| `gestion-projet__sprint_summary` | sprint (`version`) : portée, avancement, rythme, retard, burndown, issues, charge de l'équipe ; sans `version` : sprint en cours et historique des sprints (`project.sprints`, livraisons) |
| `gestion-projet__roadmap` | jalons, avancement, dates de fin estimées et leur fourchette, sprints prévus |
| `gestion-projet__list_issues` | issues d'une version (`milestone`), issues ouvertes, fermées (`state`) |
| `gestion-projet__get_issue` | détail d'une issue reportée ou bloquée (commentaires, dépendances) |
| `gestion-projet__list_pull_requests` | PR fusionnées et ouvertes, CI, revues (`state: "all"`) |
| `gestion-projet__stage_ages` | échanges client et documents en attente, depuis combien de jours, relances dues |
| `gestion-projet__planning_get` | échéances du planning (jalons-dates, recette, mise en production) |
| `gestion-projet__list_releases` | releases publiées |
| `gestion-projet__docs_list`, `gestion-projet__docs_search`, `gestion-projet__docs_read` | documents du projet : cahier des charges, comptes rendus précédents (pour reprendre leur forme et suivre les décisions) |
| `gestion-projet__docs_write` | ranger le document validé dans les documents du projet |

Tu ne modifies **ni les issues, ni les sprints, ni le planning** : ce skill rédige seulement.

## Démarche

1. **Rassemble les données.** Bilan de sprint : `sprint_summary` avec la `version` (et sans, pour
   l'historique et la livraison de la release), `list_issues` de la version (`state: "all"`),
   `list_pull_requests` (`state: "all"`, gardes celles de la version ou de sa branche
   `release/<version>`). Rapport COPIL : `roadmap`, `sprint_summary` (sprint en cours et sprints
   terminés), `stage_ages`, `planning_get`, et les issues ouvertes de priorité 0 à 2. Dans les
   deux cas, regarde dans `docs_list` s'il existe déjà des comptes rendus (`Comptes-rendus/`) :
   reprends leur structure et vérifie le suivi des décisions qu'ils mentionnent.
2. **Rédige le document en Markdown**, sans rien inventer : chaque chiffre vient d'un outil, chaque
   affirmation d'une issue, d'une PR ou d'un document (cite les numéros `#12`, `PR #34`).

   Bilan de sprint :

   ```markdown
   # Bilan du sprint <version> — <nom de la version s'il y en a un>

   Du <début> au <fin> · <livré> SP livrés sur <portée> SP · rythme <x> SP / jour

   ## En bref
   <trois à cinq phrases : objectif, résultat, faits marquants>

   ## Livré
   - #12 Titre (5 SP) — PR #34
   ## Reporté au sprint suivant
   - #15 Titre (3 SP) — raison (bloquée par #9, revue en attente…)
   ## Livraison
   Release <tag> : PR de release #…, fusionnée le … (ou : bloquée, pourquoi)
   ## Équipe
   Charge par personne face à sa capacité (si renseignée), issues non assignées
   ## Points d'attention
   Retard, issues non estimées (comptées 3 SP), dépendances, CI rouge, risques
   ## Pour le prochain sprint
   Ce qui est prévu (issues en tête du carnet, jalon visé)
   ```

   Rapport d'avancement (COPIL) :

   ```markdown
   # Rapport d'avancement — <projet> — <date du jour>

   ## Synthèse
   <météo du projet (🟢 / 🟠 / 🔴) justifiée en deux phrases ; date de fin estimée>
   ## Avancement par jalon
   | Jalon | Avancement | Fin estimée | Fourchette | État |
   ## Réalisé depuis le dernier comité
   ## En cours
   ## Échanges client
   Questions envoyées en attente de réponse (depuis N jours), relances dues, validations attendues
   ## Risques et points de blocage
   ## Décisions à prendre
   Une liste numérotée de questions fermées, avec les options et ta recommandation
   ## Prochaines échéances
   Jalons-dates du planning, prochaine release
   ```

   Garde le vocabulaire du client (noms des jalons, des documents). Pas de jargon interne
   (labels, branches) dans un rapport COPIL ; il est permis dans un bilan de sprint.
3. **Montre le document dans le chat et demande l'accord** de l'utilisateur, avec le chemin
   proposé : `Comptes-rendus/<AAAA-MM-JJ> Bilan sprint <version>.md` ou
   `Comptes-rendus/<AAAA-MM-JJ> Rapport d'avancement.md`. Intègre ses corrections.
4. **Après son accord seulement**, écris le fichier avec `docs_write` (`path`, `content`,
   `message` : « docs : bilan du sprint <version> » ou « docs : rapport d'avancement du <date> »).
5. Termine par le chemin du document et, pour un COPIL, la liste des décisions à prendre.

## À éviter

- Arrondir ou embellir les chiffres, cacher un retard ou une release bloquée.
- Écrire le fichier sans accord explicite, ou ailleurs que dans les documents du projet.
- Modifier des issues, fermer des PR, changer le planning ou les sprints.
- Écrire en anglais.
