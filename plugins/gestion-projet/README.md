# Gestion de projet

**Vos dépôts GitHub pilotés depuis Cadence : issues rangées par catégorie, sprints automatiques,
roadmap, planning, versions et pull requests, avec l'IA pour compléter, développer et relire.**

<img src="../../docs/captures/gestion-projet-issues.png" alt="Vue Issues : table groupée par domaine" width="840">

Plugin officiel, groupe **Projet** du rail. Version 0.12.0. Il travaille directement sur vos dépôts
GitHub : les issues, labels, milestones et pull requests restent la source de vérité, et toute
l'équipe voit la même chose, dans Cadence comme sur GitHub.

## Un cas réel : une app de listes de courses pour un client

Les captures de cette page viennent du dépôt d'essai `Remisdv/linear-test`. On y mène un petit
projet client : une application web de listes de courses partagées (listes, articles, membres
invités, synchronisation en temps réel, mode hors ligne au magasin). Le projet couvre tout ce qu'on
fait pour un client, pas seulement le code : cadrage, questions au client, documents à rédiger,
sprints de développement et mise en production.

### 1. Tout le projet dans une seule table

La vue **Issues** range les 31 issues ouvertes par **domaine**, avec une couleur par domaine. Chaque
groupe affiche son nombre d'issues, ses story points et la répartition des états (barre à droite
du titre). La catégorie, l'état, l'étape et la priorité se changent directement dans la cellule ;
Cadence met à jour les labels de l'issue sur GitHub.

| Domaine                       | Exemples du projet                                                       |
| ----------------------------- | ------------------------------------------------------------------------ |
| **Développement**             | #2 Modéliser listes, articles et membres · #3 Connexion par lien magique |
| **Qualité et tests**          | #52 Tests E2E : créer une liste et inviter un membre                     |
| **Études et cadrage**         | #31 Analyser le cahier des charges · #34 Cadrer la V1 : ce qu'on descope |
| **Échanges client**           | #37 Mail de questions au client · #38 Relance sur les maquettes          |
| **Documentation**             | #42 Rédiger le DAT · #43 Spécifications fonctionnelles (SFD)             |
| **Gestion de projet**         | #46 Recaler le Gantt · #47 Préparer le COPIL de novembre                 |
| **Design et UX**              | #54 Maquettes des écrans liste et article                                |
| **Livraison et exploitation** | #55 Mise en production de la V1                                          |

Le menu **Affichage** change le regroupement (domaine, catégorie, état, version, priorité ou aucun),
le tri (priorité, roadmap, numéro, activité) et les colonnes affichées.

<img src="../../docs/captures/gestion-projet-affichage.png" alt="Menu Affichage : regroupement, tri et colonnes" width="840">

### 2. Les échanges client suivent un pipeline

L'arbre des catégories, à gauche, filtre la table : un clic sur **Échanges client** n'affiche plus
que les mails, relances, demandes et comptes rendus. Ces issues suivent un **pipeline d'étapes** :
À préparer → Envoyé → En attente de réponse → Relancé → Réponse reçue → Traité. Les petites barres
sous l'étape montrent l'avancement. Les documents suivent le leur : À rédiger → En rédaction → En
relecture → Validé → Diffusé.

<img src="../../docs/captures/gestion-projet-issues-categories.png" alt="Échanges client filtrés, avec leurs étapes" width="840">

Chaque passage d'étape est **historisé en commentaire** sur l'issue. Le mail de questions #37 (sur la
volumétrie, le nombre de membres par liste et l'authentification) garde ainsi la trace de son envoi
le 24/10, puis de l'accusé de réception :

<img src="../../docs/captures/gestion-projet-issue.png" alt="Issue #37 et l'historique de ses étapes" width="840">

### 3. Les catégories sont celles de l'équipe

La vue **Catégories** présente les huit domaines livrés et leurs catégories : back-end, CI/CD,
note de cadrage, DAT, relance, COPIL… Chaque catégorie correspond à un label `cat/…`. On peut masquer
celles qui ne servent pas, et ajouter ses propres catégories et domaines, avec une couleur et un
pipeline facultatif. Ces réglages sont enregistrés dans le dépôt : toute l'équipe partage les
mêmes.

<img src="../../docs/captures/gestion-projet-categories.png" alt="Vue Catégories" width="840">

### 4. Des sprints qui s'enchaînent seuls

« Démarrer le projet » fixe la durée des sprints (ici deux semaines), leur capacité en story points
et la première version. Ensuite, Cadence enchaîne seul : chaque sprint est une version (milestone
GitHub) avec sa branche `release/x.y.z`, et se remplit dans l'ordre de la roadmap et des
priorités. Le sprint **0.6.0 « Listes et membres »** du projet montre l'avancement, le reste à faire,
le rythme réel et le retard, avec le kanban, le burndown et les conversations de l'IA de ce sprint.
Le kanban se modifie sur place : on glisse une carte d'une colonne à l'autre (ou on choisit son état
sur la carte), on l'estime, on l'attribue ; la fiche d'une issue modifie titre, description,
version, type, priorité et catégorie, et reçoit des commentaires.

<img src="../../docs/captures/gestion-projet-sprint.png" alt="Sprint en cours 0.6.0" width="840">

Sur ce sprint, l'IA implémente #2 en fond. #3 « Connexion par lien magique » attend sa revue : la PR
#58 est verte (4/4), et **Relire** lance la relecture. Après votre accord, l'IA approuve, fusionne et
ferme l'issue. Une PR dont la CI est rouge n'est jamais fusionnée.

### 5. Roadmap, planning et pull requests

La **Roadmap** regroupe les issues en jalons (« Socle et données », « Listes partagées », « V1 mobile et
hors ligne ») : un Gantt avec une ligne par projet, en jours, semaines ou mois. Chaque barre va du
début à l'échéance du projet et se remplit selon les issues faites. Un clic sur un projet ouvre son
détail : ses issues, à qui elles sont assignées, lesquelles sont faites, et la fin estimée d'après
le rythme réel de l'équipe.

<img src="../../docs/captures/gestion-projet-roadmap.png" alt="Roadmap par jalons" width="840">

| Planning (Gantt du projet)                                                             | Pull requests                                                                                    |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| <img src="../../docs/captures/gestion-projet-planning.png" alt="Planning" width="420"> | <img src="../../docs/captures/gestion-projet-pull-requests.png" alt="Pull requests" width="420"> |

Le **Planning** est un Gantt libre : phases d'étude, de conception, de développement, de recette et
de lancement, avec les personnes, les dépendances et l'avancement. On glisse une barre pour la
déplacer, et une ligne par sa poignée pour réordonner les tâches (ou les phases) ; « Trier par
date » remet l'ordre chronologique. « Planifier avec l'IA » le propose à partir des issues. **Pull requests** liste les PR avec leur CI, leurs revues, leur
version et l'issue liée.

### 6. L'architecture et les maquettes sont dans le dépôt

La vue **Architecture fonctionnelle** décrit le produit tel que les utilisateurs le vivent. En
arrivant, la **vue d'ensemble** montre toutes les fonctionnalités d'un coup : à gauche les blocs
en petit (cliquer un bloc filtre) et leurs flux, à droite la liste complète, une ligne par
fonctionnalité avec sa priorité, ses pages, ses rôles, son avancement et ses questions en attente ;
on cherche, on filtre par rôle ou par priorité, et un clic ouvre le détail. L'onglet « Carte des
blocs » garde la carte de grands blocs (espace client, back-office, API, stockage…) reliés par des flux, puis, dans
chaque bloc, les fonctionnalités en user stories priorisées (MoSCoW) avec leurs critères
d'acceptation, les pages et leur navigation par rôle, la matrice des droits et les données. Une
page peut recevoir sa maquette HTML cliquable, générée par l'IA et rangée dans les Artefacts ;
chaque fonctionnalité montre les éléments de son **backlog**. Tout est enregistré dans le dépôt
(`architecture/fonctionnel.json` et `FONCTIONNEL.md`, lisible sur GitHub).

La vue **Backlog** se place entre les fonctionnalités et les issues : chaque fonctionnalité s'y
détaille en exigences précises (« Un admin doit avoir accès à la page Clients »), avec rôle,
priorité et critères, puis chaque élément se découpe en issues (« Création du rôle admin »,
« Contrôle d'accès à la page »). On peut tout faire à la main, un élément à la fois — y compris
« Créer une issue » préremplie et liée d'office — ou demander à l'IA de rédiger le backlog,
d'affiner des éléments ou de les découper en issues estimées, après votre accord. L'état d'un
élément se choisit (« À affiner », « Prêt »), puis se déduit de ses issues (découpé, en cours,
fait). Toutes les fonctionnalités de l'architecture fonctionnelle y figurent, rangées par bloc,
même celles qui n'ont pas encore d'élément. Il est enregistré dans `architecture/backlog.json` et
`BACKLOG.md`.

Le **Bloc-notes** garde les idées, brouillons et pense-bêtes de l'équipe, en Markdown libre, avec
des étiquettes et des notes épinglées. Chaque note s'enregistre toute seule dans le dépôt
(`docs/intern/Notes/notes.json` et `NOTES.md`) ; « Créer des issues » transforme une idée mûre en
issues, après votre accord.

La vue **Architecture technique** est un canvas : on y pose des cartes de services avec le logo de leur
techno (plus de 600 technos de dev et de data, embarquées), des zones (« Serveur OVH », « Cluster
Kubernetes ») et des notes, puis on les relie librement (REST, WebSocket, SQL…). Les liens se tracent
à angles droits en contournant les cartes ; pour les guider, on pose des points de passage sur un
lien sélectionné (glisser un « + », double-clic pour retirer), en angles droits, courbe ou droit. En entrant dans une
carte, on voit sa **micro-architecture** : l'arborescence cible du service (où vont les
controllers, les DTO, les entités…), préremplie par un modèle selon la techno et comparée au
dossier réel du dépôt (dossiers manquants et hors plan signalés). L'architecture est enregistrée
dans le dépôt par une pull request (ici #14). « Adapter le code » demande à l'IA de corriger les
écarts.

Chaque carte porte aussi ses **schémas**, sur le même canvas : routes d'une API, tables d'une base
(en UML, avec clés et colonnes), classes principales, écrans d'un front et routes qu'ils appellent,
rangés en groupes repliables (modules, domaines de tables) pour tenir une centaine de routes et
quarante tables. Au repos, un seul trait par paire de cartes, avec sa nature (REST, SQL, OAuth…) ;
au survol ou au clic d'un groupe, d'une route ou d'une table, le reste s'estompe et seuls ses fils
de groupe à groupe apparaissent, chacun dans sa voie et à la couleur de son domaine. Des calques
(Données, Routes, Classes, Écrans), une recherche, des **scénarios** numérotés sur les liens
(diagrammes de séquence) et les **écarts avec le code** (« à coder », « hors plan ») complètent la
vue ; « Schémas depuis le code » demande à l'IA de tout remplir depuis le code. Le fichier
`ARCHITECTURE.md` en donne la version Mermaid (`erDiagram`, `classDiagram`, `sequenceDiagram`).

| Système                                                                                                  | Couches de l'API                                                                                                          |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| <img src="../../docs/captures/gestion-projet-architecture.png" alt="Architecture : système" width="420"> | <img src="../../docs/captures/gestion-projet-architecture-couches.png" alt="Architecture : couches de l'API" width="420"> |

La vue **Artefacts** range les pages produites par Claude : études, documentations et designs
(maquettes de Claude Design). Déposez le fichier HTML (ou un ZIP, ou un dossier), collez le code,
ou donnez le lien claude.ai et l'IA les récupère : ils sont enregistrés dans le dépôt, sur une
branche `artefacts` à part (la branche principale reste propre), et se consultent ici par toute
l'équipe, sans Claude et sans lien à partager. Chaque artefact peut être rattaché à un service de
l'architecture (un design pour le front, un autre pour le back-office…) : la galerie se range par
service et se filtre par catégorie. L'IA les lit quand elle cadre, crée, implémente ou relit.
« Créer des issues depuis cet artefact » transforme les écrans ou les décisions en issues ;
« Créer un design » en commande un nouveau à l'IA, pour le service choisi.

<img src="../../docs/captures/gestion-projet-designs.png" alt="Visionneuse d'artefacts" width="840">

La vue **Documents** range les documents du projet : cahier des charges, sujet, fiches de mission,
données attendues (CSV, Excel), comptes-rendus… Ils sont enregistrés dans le dépôt (dossier
`docs/intern`, réglable), donc partagés avec toute l'équipe, en dossiers et sous-dossiers libres
(un modèle est proposé). On les dépose par le bouton ou par glisser-déposer ; un ZIP est
décompressé. Les PDF, tableaux, images, Markdown et textes s'affichent directement dans l'app. L'IA
y pioche d'elle-même (liste, recherche, lecture page par page) quand elle crée, complète, découpe ou
propose des issues, et cite ses sources.

La vue **Réunions** remplace les réunions rangées dans des issues : on y note chaque réunion,
même à venir (date, heure, type, participants de l'équipe ou extérieurs, ordre du jour), puis on
remplit sa fiche après coup : notes, décisions, et actions avec responsable et échéance, cochées
quand elles sont faites. L'accueil de la vue liste les **actions ouvertes** de toutes les réunions
(qui fait quoi, en retard ou non). « Planifier la suivante » reprend titre, participants et actions
ouvertes ; « Rédiger avec l'IA » met en forme des notes brutes ou une transcription et n'enregistre
qu'après votre accord. Chaque fiche est un fichier Markdown du dépôt (`docs/intern/Réunions`),
lisible sur GitHub et dans Documents, et les IA la consultent pour savoir ce qui a été décidé.

La vue **Questions** réunit tout ce qui attend une réponse : ce qu'il faut demander au client, ce
que l'équipe doit trancher, et ce qu'une IA a relevé en travaillant (elle note d'elle-même le point
flou, avec l'**hypothèse** qu'elle retient pour avancer, à valider). Chaque réponse garde **qui l'a
donnée** : vous, un membre, le client (avec son nom) ou une IA à la demande de quelqu'un ; « Demander
pourquoi » ouvre la discussion avec cette personne et peut remettre la réponse « à revoir ». Une
question se lie à des fonctionnalités, des issues, des réunions et des documents ; « Répondre avec
l'IA » et « Faire le point avec l'IA » cherchent les réponses dans le projet et n'enregistrent
qu'après votre accord. Le registre est un fichier du dépôt (`docs/intern/Questions`, JSON et
`QUESTIONS.md` lisible sur GitHub).

### 7. Livrer une version

La vue **Versions** suit chaque version : avancement en story points, PR fusionnées, jours restants,
rythme requis, portée, notes de version et burndown. Elle indique aussi ce qui bloque encore la
clôture (issues ouvertes, PR non fusionnées, CI). « Préparer la release » rédige les notes et crée
la PR de release et la release en brouillon.

<img src="../../docs/captures/gestion-projet-version.png" alt="Détail de la version 0.6.0" width="840">

## Ce que fait l'IA

Les boutons lancent l'IA de code que vous avez choisie (Claude Code, Codex CLI ou OpenCode) sur une
tâche précise :

| Action                                                                                      | Où                           | Ce qu'elle fait                                                                                                        |
| ------------------------------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Compléter l'issue**, **Découper l'issue**                                                 | Issues, fiche d'issue        | précise le contexte et les critères d'acceptation, ou découpe en tâches                                                |
| **Implémenter**                                                                             | Issues, sprint               | code l'issue dans une copie de travail dédiée et ouvre une PR                                                          |
| **Développer le sprint**                                                                    | Sprint en cours              | enchaîne les issues du sprint                                                                                          |
| **Relire et valider**                                                                       | Sprint, colonne « En revue » | relit une ou plusieurs PR, puis approuve et fusionne après votre accord                                                |
| **Depuis un document**                                                                      | Issues                       | crée des issues chiffrées depuis un cahier des charges ou un compte rendu                                              |
| **Proposer des issues**                                                                     | Roadmap                      | complète un jalon                                                                                                      |
| **Planifier avec l'IA**                                                                     | Planning                     | construit le Gantt                                                                                                     |
| **Rédiger avec l'IA**, **Compte-rendu depuis des notes**                                    | Réunions                     | tire notes, décisions et actions de notes brutes, enregistre après accord                                              |
| **Répondre avec l'IA**, **Faire le point avec l'IA**                                        | Questions                    | cherche les réponses dans le projet, propose réponses ou hypothèses sourcées, enregistre après accord                  |
| **Rédiger avec l'IA**, **Rédiger le backlog avec l'IA**, **Générer la maquette avec l'IA** | Architecture fonctionnelle   | complète blocs, user stories, pages et droits ; détaille les fonctionnalités en éléments du backlog ; dessine la maquette d'une page |
| **Rédiger avec l'IA**, **Affiner**, **Découper en issues**                                  | Backlog                      | propose les éléments d'une fonctionnalité ; précise critères et cas limites ; propose issues, estimations et jalons, crée et lie après accord |
| **Adapter le code à l'architecture**                                                        | Architecture technique       | range le code selon l'arborescence cible et corrige les règles enfreintes                                              |
| **Schémas depuis le code**                                                                  | Architecture technique       | remplit routes, tables, classes, écrans et scénarios depuis le code, et marque les écarts avec le plan                   |
| **Créer des issues depuis cet artefact**, **Créer un design**, **Importer**                 | Artefacts                    | découpe un design ou une étude en issues, commande un design à l'IA, ou récupère un artefact claude.ai                 |
| **Préparer la release**                                                                     | Versions                     | notes de version, PR de release et release en brouillon                                                                |

L'IA ne pousse jamais sur la branche par défaut. Les pull requests et les releases sont créées en
brouillon.

## Démarrer

1. Dans Cadence, ouvrez le **catalogue** (icône en grille en bas du rail) et installez
   **Gestion de projet**.
2. Connectez GitHub : Réglages › Dépôts GitHub › « Se connecter avec GitHub » (avec le compte de la
   CLI `gh`, par le navigateur, avec un code d'appairage ou un jeton personnel).
3. Choisissez le dépôt du projet dans le sélecteur en haut de la barre du plugin (vos dépôts GitHub
   y sont listés), ou créez-le depuis ce même sélecteur. Invitez l'équipe depuis « Dépôt et équipe ».
4. Sur **Sprint en cours**, « Démarrer le projet » lance les sprints automatiques.

## Données et réseau

Le plugin ne contacte que l'API GitHub (`api.github.com`), avec la connexion GitHub de Cadence.
Votre jeton reste au trousseau du système. Tout est enregistré dans le dépôt : catégories, sprints
et jalons (labels, milestones, issue d'état), documents du projet et comptes-rendus de réunion
(`docs/intern`), artefacts (branche `artefacts`). Seul un cache des
documents déjà lus est gardé en local.

## Pour aller plus loin

- [Guide d'utilisation](../../docs/utilisation.md#2-gestion-de-projet) : écrans, sprints, actions.
- [Référence technique](TECHNIQUE.md) : écrans, actions et skills, outils MCP, catégories, sprints
  automatiques, développement du plugin.

<sub>Captures : Cadence 0.3.4 et Gestion de projet 0.9.0, avec les issues, catégories, étapes et
commentaires du dépôt d'essai `Remisdv/linear-test`, et son architecture (PR #14). Le sprint 0.6.0,
ses PR, ses conversations et les écrans du design ont été complétés pour l'exemple.</sub>
