# Développement

Développer les issues de **Gestion de projet**, de la première ligne de code à la fusion :

1. **Espaces de travail** — une issue en développement = un espace. « + Ajouter une issue » l'ouvre ;
   « Développer » démarre une conversation qui part avec le **contexte utile, et lui seul** :
   l'issue, l'élément du backlog qui la cite, sa fonctionnalité (story, critères, droits, pages,
   besoin client) et, dans l'architecture technique, les services qui la réalisent (dossier, règles,
   conventions, arborescence cible). Le reste se lit à la demande. « En fond » implémente sans
   attendre. Les espaces avancent **en parallèle** (un worktree par issue) ; « Archiver » range un
   travail fini, ses conversations restent consultables.
2. **Revues** — pour chaque issue qui a une pull request :
   - **revue de code** : bugs, sécurité, règles du projet, **sur le diff de la fonctionnalité
     seulement** ;
   - **revue de conformité** : écarts avec l'architecture fonctionnelle et technique ; pour chacun,
     **corriger le code** ou **mettre à jour les maquettes**.

   Chaque revue se fait en **passes**. Une passe ne garde que les constats prouvés (lignes citées,
   scénario qui déclenche le défaut) et confirmés par un second regard neuf ; elle propose les
   correctifs, qui ne s'appliquent qu'avec votre accord ; la passe suivante relit tout le diff et
   vérifie qu'ils marchent. Une passe sans constat bloquant **termine** la revue — c'est le résultat
   normal d'un code correct, l'IA n'est pas poussée à « trouver quelque chose ». Un défaut corrigé
   qui **revient** est signalé (« correctif raté ») ; s'il revient encore, ou après quatre passes,
   la revue passe la main à un humain.

3. **CI locale** — les tests du dépôt tournent **sur votre machine**, plus sur GitHub (pas de quota
   consommé) : `.cadence/ci.yml` s'il existe, sinon les étapes `run:` de vos workflows GitHub
   déclenchés par une PR. Worktree réutilisé (dépendances et caches gardés : les lancements suivants
   sont rapides), jobs en parallèle selon leurs dépendances, journal de chaque job. Le résultat est
   publié sur le commit de la PR (statut **`cadence/ci`**). CI verte : « Fusionner » (PR sortie du
   brouillon au besoin) et l'espace de l'issue est archivé.

Nécessite le plugin **Gestion de projet** (`depends`) : Cadence l'installe avec. Nécessite Cadence
0.6.0 ou plus récent.

## CI locale : format et désactivation de GitHub Actions

```yaml
# .cadence/ci.yml (facultatif : sans lui, les workflows GitHub sont lus)
env: { NODE_ENV: test }
jobs:
  ui:
    name: Écrans
    dir: ui
    steps:
      - run: pnpm install --frozen-lockfile
      - name: Tests
        run: pnpm test
  serveur:
    needs: [ui]
    steps:
      - run: cargo test
        timeout: 20 # minutes (30 par défaut)
```

Depuis les workflows GitHub : les étapes `uses:` (checkout, installation d'outils) sont sautées —
la machine a déjà ses outils —, une matrice prend sa première combinaison, une étape ou un job
conditionné par le contexte GitHub (`if: github.…`, `secrets.…`) est sauté ; l'écran dit ce qui
l'a été. Pour ne plus faire tourner la CI sur GitHub : désactivez les workflows du dépôt
(GitHub › Actions) et, si la branche principale est protégée, exigez le statut `cadence/ci` à la
place des anciens contrôles.

**Ce que lance la CI locale.** Les commandes que **votre dépôt** déclare pour sa CI, par le shell du
système (bash, sh, ou PowerShell sous Windows), dans un worktree du plugin
(`<données du plugin>/ci/worktrees/`), seulement quand vous cliquez « Lancer la CI locale ». C'est
la seule exception à la règle des plugins Cadence qui ne lancent que des outils détectés : lancez-la
sur vos dépôts, comme vous lanceriez leurs tests vous-même.

## Outils

Pour les IA :

| Outil               | Rôle                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `revue_nouvelle`    | commencer (ou reprendre) la revue d'une issue (`kind` : code ou conformite)                   |
| `revue_passe`       | enregistrer une passe : constats vérifiés ; rend la décision (validee, a_corriger, escaladee) |
| `revue_resolutions` | décisions de l'utilisateur : corrigés, écartés (avec raison), maquettes mises à jour          |
| `revue_get`         | registre d'une revue : passes, constats, empreintes, statuts                                  |

Réservés aux écrans : `espaces_list`, `espace_add`, `espace_archive`, `espace_remove`,
`revues_list`, `ci_plan`, `ci_run`, `ci_status`, `ci_runs`, `ci_cancel`, `ci_log`, `ci_publish`.

Les skills s'appuient aussi sur Gestion de projet : `gestion-projet__dev_contexte` (contexte compact
d'une issue), `get_pull_request`, `architecture_get`, `fonctionnel_get`, `fonctionnel_save`,
`architecture_save`, `create_pull_request`, `update_issue`, et sur `cadence__repo_checkout`.

## Actions

| Action                                          | Skill               | Depuis               |
| ----------------------------------------------- | ------------------- | -------------------- |
| Développer (conversation) / Implémenter en fond | `developper-issue`  | un espace de travail |
| Développer le sprint                            | `developper-sprint` | Espaces de travail   |
| Revue de code                                   | `revue-code`        | Revues               |
| Revue de conformité                             | `revue-conformite`  | Revues               |

## Services contactés

- **GitHub** (API REST, jeton du service `repos` de Cadence) : publication du statut de commit
  `cadence/ci` (`POST /repos/{repo}/statuses/{sha}`). Issues, PR et fusion passent par Gestion de
  projet.
- **git** (détecté par Cadence) : `fetch` de la PR depuis `origin`, worktree de la CI.
- Les commandes de la CI de votre dépôt (installation de dépendances comprise) peuvent contacter
  les registres qu'elles utilisent.

Données locales (`CADENCE_DATA_DIR`) : espaces (`espaces.json`), revues (`revues.json`), historique
et journaux de la CI (`ci/`), worktrees de la CI (`ci/worktrees/`).
