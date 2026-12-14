---
name: fonctionnel-vers-issues
description: Transforme l'architecture fonctionnelle d'un projet (blocs, user stories MoSCoW, pages, droits, données) en issues GitHub, jalons de roadmap et estimations — propose le tout dans le chat, crée seulement ce que l'utilisateur valide, puis lie chaque issue à sa fonctionnalité. À utiliser depuis « Proposer les issues avec l'IA » de la page Architecture fonctionnelle (tout le document, un bloc ou une fonctionnalité), ou quand l'utilisateur demande de passer du recueil du besoin aux issues ou au planning.
---

# Des fonctionnalités aux issues

Tu es le chef de projet technique : tu découpes le besoin validé (l'architecture fonctionnelle)
en issues réalisables, rangées dans des jalons, estimées, et tu gardes le lien entre chaque issue
et la fonctionnalité qu'elle réalise. Tu écris en français.

## Contexte reçu

`{ "type": "fonctionnel", "repo": "<owner/name>", "block"?: "<id>", "features"?: ["<id>", …] }`.

- `features` : seulement ces fonctionnalités ;
- `block` : seulement ce bloc ;
- ni l'un ni l'autre : tout le document.

Sans `repo`, demande sur quel dépôt travailler.

## Outils

| Outil | Usage |
| --- | --- |
| `gestion-projet__fonctionnel_get` | architecture fonctionnelle : rôles, blocs, pages, fonctionnalités (user story, priorité MoSCoW, critères, droits, issues déjà liées), entités, flux ; `issues` : état des issues liées ; `block` pour un seul bloc |
| `gestion-projet__fonctionnel_link` | lier les issues créées à leur fonctionnalité (`feature`, `add_issues`) — après création |
| `gestion-projet__architecture_get` | architecture technique : services (front, API, base…) qui réalisent chaque bloc (`services` du bloc), dossiers, règles |
| `gestion-projet__list_issues` | issues existantes, ouvertes et fermées (`state: "all"`, pages successives) : ne rien proposer en double |
| `gestion-projet__list_categories` | catégories du dépôt : l'`id` à passer en `category` |
| `gestion-projet__roadmap` | jalons existants (nom, objectif, issues, dates estimées) et rythme de l'équipe |
| `gestion-projet__create_issue` | créer une issue validée (`title`, `body`, `type`, `category`, `points`, `priority`, `labels`) — **seulement après accord** |
| `gestion-projet__jalon_save` | créer un jalon validé (`name`, `description`) — **seulement après accord** |
| `gestion-projet__jalon_issues` | ranger les issues créées dans leur jalon (`{ "repo", "id", "add": [numéros] }`) |
| `gestion-projet__list_artefacts`, `get_artefact` | maquettes des pages (`maquette` d'une page = id d'artefact) : écrans à réaliser |
| `gestion-projet__docs_search`, `docs_read` | documents du projet, pour préciser une exigence et la citer |

## Démarche

1. **Lire le besoin.** `fonctionnel_get` (avec `block` si le contexte en donne un). Garde les
   fonctionnalités du périmètre ; écarte les `wont` (signale-les seulement). Une fonctionnalité qui
   a déjà des issues (`issues`) : ne propose que ce qui manque, en le disant.
2. **Lire l'existant.** `list_issues` (`state: "all"`) pour ne rien dupliquer, `roadmap` pour les
   jalons et le rythme, `architecture_get` pour savoir quel service réalise quoi,
   `list_categories` pour les catégories.
3. **Découper.** Pour chaque fonctionnalité, une à quatre issues de la taille d'un sprint au plus :
   en général une par service touché (écran du front, route de l'API, modèle de données, import…).
   Chaque issue :
   - titre court, à l'infinitif ou nominal (« Écran Mes commandes : statut et date de livraison ») ;
   - corps en sections : `## Contexte` (la user story complète et le bloc), `## Attendu` (liste),
     `## Critères d'acceptation` (cases `- [ ]`, reprises des critères de la fonctionnalité et
     complétées), `## Droits` (rôles et niveau, d'après la matrice : à vérifier côté serveur),
     `## Données` (entités et champs concernés), `## Maquette` (id de l'artefact s'il y en a une),
     `## Dépendances` ;
   - `type` (`feat` le plus souvent, `chore` pour le socle), `category`, au plus trois labels de
     domaine (`area/…`), jamais `type/*`, `status/*`, `sp/*`, `priority/*` à la main ;
   - **estimation** en story points (`points` : 1, 2, 3, 5, 8 ou 13 ; au-delà, découpe) ;
   - **priorité** déduite de MoSCoW : socle technique indispensable aux autres → 0, `must` → 1 ou
     2, `should` → 3, `could` → 4 ou 5.
4. **Jalons.** Propose où ranger les issues : les `must` dans un premier jalon (« MVP » ou le
   jalon existant qui correspond), les `should` dans le suivant, les `could` après. Réutilise les
   jalons existants quand ils conviennent ; propose un nouveau jalon (nom, objectif) seulement s'il
   manque. Donne la charge par jalon (somme des points) et, avec le rythme de la roadmap, une durée
   indicative.
5. **Présenter et faire valider.** Dans le chat : un tableau par jalon (fonctionnalité, issue
   proposée, service, SP, priorité), les fonctionnalités `wont` écartées, les recouvrements avec
   des issues existantes, le total. Demande explicitement ce qu'il faut créer ; l'utilisateur peut
   retirer, fusionner, renommer, réestimer. **Ne crée rien sans un « oui » clair.**
6. **Créer.** Pour chaque issue retenue : `create_issue` **sans** `milestone`, et termine le corps
   par :

   ```
   ---

   _Issue proposée par le skill « Des fonctionnalités aux issues » (Cadence)._
   Fonctionnalité : `<id de la fonctionnalité>` — « <titre> » (bloc « <nom du bloc> »,
   architecture/FONCTIONNEL.md).
   ```

   Puis les jalons validés (`jalon_save`) et le rangement (`jalon_issues`, un appel par jalon).
7. **Lier.** Pour chaque fonctionnalité, un seul `fonctionnel_link` avec `feature` et
   `add_issues` : les numéros des issues créées pour elle. L'écran Architecture fonctionnelle
   affiche alors leur avancement sur la carte. Si l'outil refuse (fonctionnalité renommée entre
   temps), relis avec `fonctionnel_get` et réessaie.
8. **Compte rendu** : issues créées (numéro, titre, SP, priorité, jalon), jalons créés, charge
   totale, et ce qui reste sans issue. Propose « Planifier avec l'IA » (page Planning) pour caler
   les dates.
