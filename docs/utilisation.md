# Guide d'utilisation des plugins

Ce guide explique comment installer les plugins dans Cadence et s'en servir au quotidien.
Présentation : [README](../README.md). Utilisation de l'app elle-même :
[guide de Cadence](https://github.com/RemiSDV/cadence/blob/master/docs/utilisation.md).

1. [Installer, mettre à jour, retirer](#1-installer-mettre-à-jour-retirer)
2. [Gestion de projet](#2-gestion-de-projet)
3. [Documents](#3-documents)
4. [Exemple](#4-exemple)

## 1. Installer, mettre à jour, retirer

<img src="captures/catalogue.png" alt="Catalogue de plugins" width="840">

- **Installer** : dans Cadence, ouvrez le **catalogue** (icône en grille en bas du rail), cliquez
  sur un plugin puis sur **Installer**. Cadence télécharge le plugin, vérifie son empreinte et
  l'active : il prend place dans le rail, dans le groupe de sa catégorie (Projet, Études, Outils…).
  Vous pouvez aussi cocher les plugins voulus pendant l'onboarding.
- **Configurer** : si le plugin a besoin de quelque chose (un compte GitHub, un dossier, un outil
  comme Git), Cadence l'indique et propose de l'installer ou de le connecter.
- **Mettre à jour** : la vue « Mises à jour » du catalogue liste les nouvelles versions ; elles
  peuvent aussi s'installer seules (Réglages › Général › « Mettre à jour les plugins
  automatiquement »).
- **Désactiver ou désinstaller** : depuis la fiche du plugin dans le catalogue. Ses données sont
  conservées.
- **Installer une archive** : un plugin reçu sous forme de `.zip` s'installe avec « Installer une
  archive… », en haut du catalogue.

> **Linux** : Gestion de projet et Documents ne sont pas encore publiés pour Linux, et le catalogue
> les marque « Incompatible ». En attendant, construisez-les depuis ce dépôt (Node 20+, pnpm,
> Rust) :
>
> ```bash
> pnpm install && pnpm build && cargo build --release
> mkdir -p bins/linux-x86_64 && cp target/release/cadence-gestion-projet target/release/cadence-documents bins/linux-x86_64/
> pnpm package gestion-projet --bins bins --allow-missing-targets
> pnpm package documents --bins bins --allow-missing-targets
> ```
>
> puis installez les archives de `out/` avec « Installer une archive… ».

## 2. Gestion de projet

Gestion de projet pilote le dépôt GitHub de votre projet : tout ce qu'il gère (catégories,
sprints, roadmap, documents) est enregistré dans ce dépôt et partagé par l'équipe. Il apparaît dans
le groupe **Projet** du rail.

### Démarrer

1. **Connecter GitHub** : Réglages › Dépôts GitHub › « Se connecter avec GitHub » (compte de la
   CLI `gh`, navigateur, code d'appairage ou jeton personnel).
2. **Choisir le dépôt** : le **sélecteur** en haut de la barre du plugin liste vos dépôts GitHub ;
   choisissez celui du projet, ou créez-en un depuis ce même sélecteur.
3. **Dépôt et équipe** : invitez les membres de l'équipe par leur login GitHub et indiquez la
   capacité de chacun par sprint (en story points), pour suivre la charge sur l'écran Sprint.

<img src="captures/gestion-projet-depots.png" alt="Dépôt et équipe" width="840">

### Les écrans

| Écran               | À quoi il sert                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Sprint en cours** | « Démarrer le projet » (durée et capacité des sprints), tableau des tâches par état, burndown, charge de l'équipe, tâches à relire, conversations du sprint, « Depuis votre dernière visite », « Rapport d'avancement » |
| **Issues**          | table groupée par catégorie, état, version ou priorité ; modification en ligne ou par lot ; filtres « À trier », « Mes issues », « Relances dues » ; « Nouvelle issue », « Depuis un document » |
| **Catégories**      | domaines et catégories qui rangent les issues                                                                                           |
| **Roadmap**         | jalons, avancement et date de fin estimée, « Proposer des issues »                                                                      |
| **Planning**        | diagramme de Gantt libre (phases, personnes, dépendances), avec les sprints et la fin estimée des jalons ; « Planifier avec l'IA »      |
| **Versions**        | versions ouvertes et livrées, notes de version, « Préparer la release »                                                                 |
| **Documents**       | documents du projet rangés dans le dépôt (cahier des charges, comptes rendus, bilans…), lus par l'IA                                   |
| **Architecture**    | services et couches du projet, « Adapter le code à l'architecture »                                                                     |
| **Designs**         | maquettes Claude Design, « Créer des issues depuis ce design »                                                                          |
| **Pull requests**   | PR ouvertes et fermées, CI, revues, « Relire les PR »                                                                                   |

| Sprint en cours                                                                  | Roadmap                                                                   |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| <img src="captures/gestion-projet-sprint.png" alt="Sprint en cours" width="420"> | <img src="captures/gestion-projet-roadmap.png" alt="Roadmap" width="420"> |

### Sprints automatiques

« Démarrer le projet » (écran Sprint en cours) demande la durée d'un sprint (un jour à quatre
semaines), sa capacité en story points et la première version. Ensuite, Cadence enchaîne seul :
un sprint correspond à une version, il se remplit dans l'ordre de la roadmap et des priorités, et la
capacité s'ajuste au rythme réel. Vous pouvez mettre en pause, changer la durée ou clore un sprint
en avance.

Une issue bloquée par une autre (relation « Bloquée par » de GitHub, ou « Dépend de #12 » dans sa
description) attend que celle-ci soit faite ou dans le même sprint. Une issue sans story points
compte pour 3 : l'écran Sprint le signale et propose de les estimer avec l'IA.

### Suivre le projet au quotidien

- **Depuis votre dernière visite** (écran Sprint) : releases livrées, issues terminées, PR
  fusionnées, réponses du client reçues, nouvelles issues, PR à la CI rouge ou en attente de revue.
  « Marquer comme vu » repart de maintenant.
- **Charge de l'équipe** (écran Sprint) : points assignés à chacun face à sa capacité ; un clic sur
  une personne filtre le tableau du sprint.
- **Relances** : les échanges client et les documents en relecture affichent depuis combien de
  jours ils attendent ; au-delà du délai (5 jours par défaut, réglable), le filtre « Relances
  dues » les regroupe et la fiche de l'issue propose « Rédiger la relance ».
- **Modifications par lot** (écran Issues) : cochez des issues pour changer leur catégorie, leur
  état, leur priorité, leurs story points ou leur version, vous les assigner, ou les trier avec
  l'IA.
- **Planning** : liez une échéance du Gantt à un jalon de la Roadmap ; si la fin estimée du jalon
  la dépasse, l'écran le signale.

### Les actions de l'IA

Les boutons lancent l'IA sur une tâche précise. Certaines actions ouvrent une conversation dans le
chat, d'autres travaillent en fond.

- **Compléter l'issue** et **Découper l'issue** : précisent ou découpent une issue.
- **Implémenter** (en fond) : l'IA code l'issue dans une copie de travail dédiée et ouvre une pull
  request.
- **Développer le sprint** : implémente les issues du sprint.
- **Relire et valider** : depuis la colonne « En revue » du sprint, relit une ou plusieurs tâches
  cochées, rend un verdict, puis, **après votre confirmation**, approuve, fusionne et ferme
  l'issue. Une PR dont la CI est rouge n'est jamais fusionnée.
- **Proposer des issues** (Roadmap), **Planifier avec l'IA** (Planning), **Préparer la release**
  (Versions), **Créer des issues depuis un document** ou **depuis un design**.
- **Trier avec l'IA** (Issues) et **Estimer avec l'IA** (Sprint) : propose catégorie, story points,
  priorité et type des issues incomplètes, puis les applique après votre accord.
- **Rédiger le bilan** (sprint terminé) et **Rapport d'avancement** (Sprint) : rédigent le bilan
  d'un sprint ou le rapport pour un comité de pilotage, puis le rangent dans les documents du projet
  après votre accord.
- **Rédiger la relance** (fiche d'une issue en attente) : prépare le message à envoyer ; une fois
  envoyé, l'issue passe à « Relancé » avec une note datée.

L'IA ne pousse jamais sur la branche par défaut ; les pull requests et les releases sont créées en
brouillon. Les conversations lancées depuis un sprint se retrouvent dans « Conversations du
sprint ».

Un projet complet en captures : [page du plugin](../plugins/gestion-projet/README.md). Détails
(outils de l'IA, réglages, catégories, sprints) : [référence technique](../plugins/gestion-projet/TECHNIQUE.md).

## 3. Documents

Documents range vos cours et vos notes. Il apparaît dans le groupe **Études** du rail.

### Ranger ses cours

Dans **Bibliothèque**, « Importer » ajoute des fichiers PDF, Word (.docx), PowerPoint (.pptx),
Markdown ou texte, rangés en **Matière → Chapitre**. Un clic sur un document l'ouvre page par page.

<img src="captures/documents-bibliotheque.png" alt="Bibliothèque" width="840">

### Prendre des notes

« Nouvelle note » demande une matière, un chapitre et un titre, puis ouvre l'éditeur :

- tapez **`/`** pour insérer un titre, une liste, une case à cocher, un tableau, un bloc de code ou
  un **lien vers un cours** (une page précise ou une autre note) ;
- les raccourcis Markdown marchent à la frappe (`# `, `- `, `[] `, `**gras**`…) ;
- glissez la poignée **⋮⋮** à gauche d'un bloc pour le déplacer ;
- l'enregistrement est automatique (ou `Ctrl+S`). Les notes sont de simples fichiers Markdown,
  modifiables aussi hors de Cadence.

Sur une note vide, « Résumer le chapitre » demande à l'IA de la rédiger.

<img src="captures/documents-note.png" alt="Éditeur de notes" width="840">

### Réviser avec l'IA

Depuis un chapitre :

- **Poser une question** : l'IA répond dans le chat en citant le document et la page ; les
  citations sont cliquables ;
- **Générer un QCM** et **Flashcards** (en fond) : l'entraînement apparaît dans **Entraînement**.
  QCM : touches 1 à 9, correction avec explication et source. Flashcards : espace pour retourner,
  1 « À revoir », 2 « Je savais » ;
- **Questions ouvertes** : l'IA pose les questions et corrige vos réponses dans le chat.

L'historique des scores est dans **Entraînement**.

<img src="captures/documents-entrainement.png" alt="Entraînement" width="840">

Présentation : [page du plugin](../plugins/documents/README.md). Détails : [référence
technique](../plugins/documents/TECHNIQUE.md).

## 4. Exemple

Exemple est le plugin modèle pour les auteurs : un compteur à incrémenter, un prénom à régler et
une action « Saluer » qui ouvre le chat. Il ne sert qu'à montrer comment un plugin s'intègre à
Cadence ; pour en écrire un, voir la [documentation technique](technique.md), la [page du
plugin](../plugins/exemple/README.md) et sa [visite commentée](../plugins/exemple/TECHNIQUE.md).

<img src="captures/exemple.png" alt="Plugin Exemple" width="840">
