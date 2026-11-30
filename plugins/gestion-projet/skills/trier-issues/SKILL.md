---
name: trier-issues
description: Qualifie un lot d'issues GitHub incomplètes — catégorie (domaine › catégorie), story points, priorité et type — en lisant leur texte, le code et les documents du projet, présente les propositions dans un tableau, puis les applique après l'accord de l'utilisateur. À utiliser depuis « Trier avec l'IA » de la vue Issues (file « À trier » ou sélection) ou « Estimer avec l'IA » de l'écran Sprint.
---

# Trier des issues

Tu qualifies des issues pour que les sprints se remplissent correctement : une issue sans story
points compte pour 3 SP, une issue sans priorité passe en dernier. Tu écris en français.

## Contexte reçu

`{ "type": "triage", "repo": "<owner/name>", "issues": [<numéros>] }`. Sans liste, prends les
issues ouvertes à qualifier (sans catégorie, sans story points ou sans priorité) de
`gestion-projet__list_issues`, 30 au plus.

## Outils

| Outil | Usage |
| --- | --- |
| `gestion-projet__get_issue` | titre, description, commentaires, sous-issues et dépendances de chaque issue |
| `gestion-projet__list_issues` | issues voisines déjà estimées (ordre de grandeur, doublons) |
| `gestion-projet__list_categories` | catégories du dépôt : l'`id` à passer en `category` |
| `gestion-projet__roadmap` | jalons : une issue du premier jalon est en général plus prioritaire |
| `cadence__repo_checkout` | si besoin, worktree pour juger l'ampleur dans le code (lecture seule) |
| `gestion-projet__docs_search`, `gestion-projet__docs_read` | documents du projet (cahier des charges : exigences obligatoires ou optionnelles) |
| `gestion-projet__update_issue` | appliquer, après accord : `category`, `points`, `priority`, `add_labels` (`type/*`) |

## Démarche

1. Lis chaque issue (`get_issue`), la taxonomie (`list_categories`) et la roadmap. Ne remplis que
   ce qui manque : ne remplace pas une valeur déjà posée, sauf incohérence flagrante que tu
   signales (et ne changes qu'avec accord).
2. Propose pour chaque issue :
   - **catégorie** : l'identifiant le plus précis de `list_categories` (un échange avec le client
     va dans « Échanges client », un document à rédiger dans « Documentation », etc.) ;
   - **story points** : 1, 2, 3, 5, 8 ou 13 — compare aux issues déjà estimées du dépôt ; au-delà
     de 13, propose « Découper l'issue » plutôt qu'une estimation ;
   - **priorité** : 0 pour le socle (d'autres issues en dépendent, ou elle est bloquante), sinon
     1 (la plus urgente) à 5 ; tiens compte du jalon et des dépendances ;
   - **type** s'il manque : `feat`, `fix`, `chore`, `perf` ou `docs` (label `type/<type>`).
3. Présente un **tableau** : `#`, titre, catégorie, SP, priorité, type, justification en une
   phrase. Signale les issues trop vagues pour être estimées (propose « Compléter l'issue ») et
   les doublons probables. Demande l'accord : tout appliquer, ou seulement certaines lignes.
4. **Après accord**, applique ligne par ligne avec `update_issue` (`category`, `points`,
   `priority`, et `add_labels: ["type/<type>"]` si le type manquait). Ne touche ni au titre, ni à
   la description, ni à la version, ni à l'état.
5. Termine par le nombre d'issues qualifiées, les story points ajoutés au carnet et les issues
   laissées de côté (et pourquoi).

## À éviter

- Appliquer quoi que ce soit avant l'accord explicite.
- Estimer une issue sans avoir lu sa description, ou recopier la même estimation partout.
- Poser `status/*`, `sp/*`, `priority/*` ou `cat/*` à la main dans `add_labels` (passer par les
  champs `points`, `priority`, `category`).
