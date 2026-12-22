# Contribuer

Merci de proposer un plugin ou une amélioration. Cadence fait **entièrement confiance** aux
plugins installés (pas de système de permissions) : le seul filtre est la revue des pull requests
de ce dépôt. Chaque PR est relue et validée par le mainteneur, **@RemiSDV** (voir `CODEOWNERS`),
avant la fusion sur `main` qui déclenche la publication.

## Proposer un plugin

1. Forkez le dépôt et créez une branche.
2. Ajoutez un dossier `plugins/<id>/` (`id` : minuscules, chiffres et tirets, unique dans le
   catalogue) avec au minimum :
   - `plugin.toml` — manifeste API 1, décrit par `schema/plugin.schema.json`, avec sa `category`
     (`projet`, `etudes`, `code`, `donnees` ou `outils`) et, au besoin, les `services` de Cadence
     qu'il active (`repos`) et les outils externes dont il dépend (`[[requires]]`) ;
   - `README.md` — ce que fait le plugin, ses réglages, ses outils, les services réseau qu'il
     contacte (le détail technique peut aller dans un `TECHNIQUE.md` à côté) ;
   - selon les besoins : `icon.svg`, `ui/` (écrans), `skills/<skill>/SKILL.md`, `server/`
     (sources du serveur MCP), un schéma de réglages.
3. Vérifiez en local :
   ```sh
   pnpm install
   pnpm validate <id>
   pnpm typecheck && pnpm test && pnpm build
   cargo test --workspace          # si le plugin a un serveur Rust
   ```
4. Ouvrez une pull request en remplissant le modèle. La CI valide le manifeste, construit les UI
   et compile les serveurs.

Les mêmes règles valent pour modifier un plugin existant, officiel ou non.

## Règles

- **Manifeste valide** : `pnpm validate` passe. Il vérifie le schéma, que l'`id` est celui du
  dossier, que chaque skill d'une action existe (`skills/<skill>/SKILL.md` avec un frontmatter
  `name` égal au dossier et une `description`), que chaque vue et étape de setup est gérée par
  `ui/src`, que les icônes existent dans le kit (`@cadence/ui/icons`), que la catégorie, les
  services et les outils de `[[requires]]` sont connus de l'API et que le schéma de réglages reste
  dans le sous-ensemble rendu par Cadence.
- **Outils MCP annotés** : chaque outil exposé aux IA déclare `readOnlyHint` explicitement (rmcp :
  `#[tool(…, annotations(read_only_hint = true))]` pour une lecture ; pour une écriture
  `read_only_hint = false` avec `destructive_hint` — fusion, suppression, fermeture, remplacement —
  et `idempotent_hint` quand le rappel avec les mêmes arguments ne change plus rien). En mode
  « Demander », Cadence demande l'accord de l'utilisateur avant chaque outil qui n'est pas déclaré
  en lecture seule : un outil de lecture sans annotation multiplie les cartes d'accord.
  `pnpm validate` avertit d'un outil exposé sans `read_only_hint` (serveurs Rust rmcp, lecture
  statique des attributs `#[tool]`) ; pour un autre langage, renseignez `annotations.readOnlyHint`
  dans la réponse à `tools/list`.
- **Pas d'espace de travail** : un plugin est activé globalement et n'a qu'un processus serveur.
  Ses données vont dans `CADENCE_DATA_DIR`, ses réglages sont globaux (`CADENCE_SETTINGS`) et il
  gère lui-même son contexte (dépôts suivis, matières…). `CADENCE_WORKSPACE` et
  `CADENCE_GLOBAL_DIR` n'existent plus.
- **Services plutôt que secrets maison** : un plugin qui travaille sur des dépôts GitHub déclare
  `services = ["repos"]` et lit `CADENCE_GITHUB_TOKEN` et `CADENCE_REPOS` ; il ne demande pas son
  propre jeton. Pour toucher au code, ses skills appellent `cadence__repo_checkout`, qui renvoie
  le worktree ouvert à l'IA pour la session : l'IA n'est jamais lancée dans un dépôt. La
  validation avertit d'un usage du service sans déclaration.
- **Dépendances entre plugins** : un plugin qui s'appuie sur un autre (ses outils, ses données)
  le déclare dans `depends = ["<id>"]` ; la dépendance doit être un plugin du dépôt.
- **Dépendances externes** : tout outil externe que le plugin utilise (`git`, `gh`, `claude`,
  `codex`, `opencode`, `node`) est déclaré dans `[[requires]]`, avec une `reason` en français
  (affichée à l'utilisateur avant l'installation), `optional = true` si le plugin s'en passe en
  mode dégradé, `auth = true` s'il doit être connecté, `min_version` au besoin. Les outils d'un
  service activé sont déjà déclarés (`repos` : `git` requis, `gh` optionnel et connecté). Le
  serveur trouve leurs exécutables dans `CADENCE_TOOLS` (id → chemin absolu) et ne les lance
  jamais par leur seul nom. Un plugin n'installe rien lui-même : Cadence propose l'installation et
  la connexion, sur un clic de l'utilisateur (`cadence.tools.ensure` côté écran). Pas de
  dépendance hors du registre : pour en ajouter une, ouvrez d'abord une issue. Seule exception :
  le **runner de CI locale** du plugin Développement lance les commandes que le dépôt de
  l'utilisateur déclare pour sa CI (`.cadence/ci.yml`, ou les étapes `run:` de ses workflows
  GitHub), par le shell du système, dans le worktree, et seulement sur une action explicite de
  l'utilisateur ; son README le dit.
- **Version incrémentée** : toute modification d'un plugin déjà publié monte sa `version`
  (semver) dans `plugin.toml`. La CI compare avec la branche cible et refuse sinon. C'est cette
  nouvelle version qui déclenche la release `<id>-v<version>` après fusion.
- **Pas de binaire commité** : ni `bin/`, ni `.exe`, `.dll`, `.so`, `.dylib`… Les serveurs sont
  construits par la CI à partir des sources de `server/`, sur `windows-x86_64`, `macos-aarch64`,
  `macos-x86_64` et `linux-x86_64`. La CI sait aujourd'hui construire les serveurs **Rust**
  (`server/Cargo.toml`, membre du workspace Cargo du dépôt, dont un binaire porte le nom de
  `server.bin`) ; pour un autre langage, ouvrez d'abord une issue.
- **Licence** : le code proposé est publié sous la licence MIT du dépôt, sauf si le dossier du
  plugin contient son propre fichier `LICENSE` (licence libre compatible). Pas de code dont vous
  n'avez pas les droits.
- **Pas d'appel réseau caché** : un plugin ne parle qu'aux services qu'il annonce dans son README,
  et ne lit ni n'exfiltre de données hors de son dossier de données, des dossiers que
  l'utilisateur lui désigne et des dépôts suivis sans le dire.
- **Secrets** : déclarés dans `[[secrets]]`, rangés par Cadence dans le trousseau de l'OS et
  passés au serveur en `CADENCE_SECRET_<ID>`. L'UI ne peut que les écrire (`cadence.secrets.set`) ;
  ne les journalisez jamais.
- **Texte d'interface et skills en français** pour les plugins officiels ; les plugins tiers
  choisissent leur langue mais restent cohérents.
- Les écrans utilisent de préférence le kit `@cadence/ui` (tokens et composants) et le SDK
  `@cadence/plugin-sdk`.

## Revue

@RemiSDV relit le manifeste, les skills (ce qu'ils demandent à l'IA de faire), le serveur et les
dépendances ajoutées. Il peut demander des changements ou refuser un plugin qui ne respecte pas
ces règles. Une fois la PR fusionnée, la CI publie la release et met à jour le catalogue ; le
plugin apparaît dans Cadence au prochain rafraîchissement du catalogue. Les plugins publiés par
le mainteneur sont marqués « Officiel » (liste `OFFICIAL_PLUGINS` de `scripts/lib/catalog.ts`) ;
les autres apparaissent dans « Communauté ».

## Paquets partagés

`packages/sdk` et `packages/ui` suivent les mêmes règles de revue. Un changement incompatible
du protocole du SDK implique une nouvelle version d'API (`api = 2`) coordonnée avec Cadence.
