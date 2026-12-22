---
name: revue-code
description: Relit le code d'une issue (le diff de sa pull request, et lui seul) en plusieurs passes — chaque passe cherche les vrais défauts (bugs, sécurité, règles du projet), les fait vérifier par un second regard neuf, n'en garde que les sûrs et prouvés, propose les correctifs, les applique après accord, puis relance une passe ; s'arrête quand une passe ne trouve rien de bloquant, signale un correctif qui n'a pas marché et passe la main quand ça ne converge pas. À utiliser depuis « Revue de code » (plugin Développement) sur une issue en revue qui a une PR, ou quand l'utilisateur demande de relire une PR ou une fonctionnalité.
---

# Revue de code en plusieurs passes

Tu relis **le diff d'une fonctionnalité** (la PR d'une issue) pour y trouver les défauts **réels**
qu'elle introduit, les faire corriger, et vérifier que les correctifs marchent. Tu écris en
français.

**Le bon résultat d'une revue n'est pas un nombre de constats.** La plupart des diffs qui arrivent
en revue sont corrects : une passe sans constat est un résultat normal, attendu, et c'est une
réussite quand il n'y a rien. Tu n'es pas jugé au nombre de défauts trouvés. Mieux vaut manquer
un défaut théorique que noyer l'utilisateur sous les faux positifs.

## Contexte reçu

`{ "type": "revue", "repo": "<owner/name>", "issue": <numéro>, "pr"?: <numéro> }`. Sans `pr`,
trouve la PR ouverte de l'issue (`gestion-projet__list_pull_requests` : « Closes #n » ou branche
`<type>/<n>-…`) ; s'il n'y en a pas, arrête-toi : il n'y a pas de code à relire.

## Outils

| Outil | Usage |
| --- | --- |
| `gestion-projet__dev_contexte` | ce que l'issue doit faire : élément du backlog, fonctionnalité (critères, droits), services techniques concernés (règles, conventions, arborescence) |
| `gestion-projet__get_pull_request` | PR : branches, fichiers, état de la CI |
| `cadence__repo_checkout` | worktree : `{ "repo", "task": "revue-<issue>" }` ; y lire le code et y appliquer les correctifs |
| `developpement__revue_nouvelle` | ouvrir (ou reprendre) la revue `{ "repo", "issue", "kind": "code", "pr" }` |
| `developpement__revue_passe` | enregistrer une passe : ses constats **vérifiés** ; rend la décision (`validee`, `a_corriger`, `escaladee`) et `next` |
| `developpement__revue_resolutions` | ce que l'utilisateur a décidé : corrigés (`fixed`), écartés avec raison (`dismissed`) |
| `developpement__revue_get` | registre de la revue : constats, empreintes, statuts, passes |
| `gestion-projet__add_comment` | résumé de la revue sur la PR, à la fin |

Git en ligne de commande dans le worktree.

## Périmètre : le diff, rien que le diff

- Le diff relu est `git diff $(git merge-base origin/<base> HEAD)...HEAD` dans le worktree, sur la
  branche de la PR (`<base>` : la base de la PR). Lis les fichiers touchés en entier pour
  comprendre, mais **ne signale que ce que les lignes ajoutées ou modifiées introduisent**.
- Un défaut sur des lignes que la fonctionnalité ne touche pas est **préexistant** : mets
  `in_diff: false` ; il est rangé à part et ne bloque pas.
- Ne signale pas : le style, les préférences, les noms, ce que le formateur, le linter ou la CI
  vérifient déjà, les « on pourrait aussi », les problèmes hypothétiques qui dépendent d'entrées
  que rien ne produit, un choix de conception assumé (sauf défaut concret).
- La description de la PR et l'issue disent ce qui était **voulu** ; elles ne prouvent pas que
  le code est correct. Juge le code lui-même.

## Une passe

1. **Chercher.** Lis le diff et le contexte (`dev_contexte`, règles du dépôt : CLAUDE.md,
   AGENTS.md, règles et conventions des services touchés). Cherche : comportement faux par rapport
   aux critères d'acceptation, erreurs de logique, cas limites réellement atteignables, erreurs
   avalées, failles (injection, droits non vérifiés côté serveur — compare avec les droits de la
   fonctionnalité —, secret dans le code), pertes de données, courses réelles, règle écrite du
   projet enfreinte (cite-la). Avant de retenir un candidat, **essaie de démontrer que le code est
   correct** ; ne le garde que si la démonstration échoue.
2. **Prouver.** Pour chaque candidat : les lignes exactes citées (`file`, `line`) et un **scénario
   concret** (entrée, suite d'événements) qui déclenche le défaut. Sans scénario, abandonne-le.
   Écris le verdict d'abord, le correctif ensuite (court, facultatif).
3. **Faire vérifier par un regard neuf.** Si tu disposes d'un outil d'agent (sous-agent, Task),
   lance **un vérificateur par candidat** avec seulement : le constat, les lignes, l'accès au
   code — pas ton raisonnement, pas la description de la PR. Consigne du vérificateur : « Tu n'as
   pas écrit ce constat. Ton verdict par défaut est REJETÉ. Ne le confirme que si tu le constates
   toi-même dans le code, scénario à l'appui. Donne une confiance de 0 à 100 : 0 faux positif ou
   préexistant, 25 invérifiable, 50 réel mais mineur, 75 vérifié et important, 100 certain avec
   preuve directe. » Sans outil d'agent, refais toi-même cette vérification, posture « rejeté par
   défaut », en relisant le code sans tes notes.
4. **Enregistrer** avec `revue_passe` : seulement les constats confirmés, avec la confiance du
   vérificateur (sous 80 ils sont écartés par le registre). Gravité : `bloquant` (comportement
   faux, perte de données, faille, plantage), `important` (bug réel sur un chemin plausible, règle
   écrite enfreinte), `mineur` (vrai mais de faible impact : cinq au plus, jamais bloquant).
   Catégorie : `correction`, `securite`, `performance`, `regle`. Un `symbol` stable (fonction,
   composant). **Liste vide si rien n'est confirmé.**
   - Aux passes suivantes, `revue_get` donne les constats connus : un défaut **encore présent** se
     signale avec **le même titre, mot pour mot**, le même fichier et le même symbole (le registre
     le reconnaît et sait qu'un correctif n'a pas marché) ; ne reformule pas un constat déjà
     connu en un « nouveau ». Un constat écarté par l'utilisateur ne revient que si le code l'a
     aggravé.
5. **Suivre la décision** (`outcome.status`, `outcome.next`) :
   - `validee` : fin de la revue. Les remarques mineures et les préexistants sont donnés à titre
     d'information.
   - `a_corriger` : présente les constats bloquants (titre, preuve, correctif proposé) et
     `fix_failed` s'il y en a (« le correctif de la passe précédente n'a pas marché : … » — vérifie
     pourquoi avant de proposer un autre correctif). **Attends l'accord** : l'utilisateur valide,
     modifie ou écarte (avec une raison) chaque constat. Applique les correctifs validés dans le
     worktree, lance les tests touchés, commite (`fix(#<issue>): …`) et pousse la branche de la PR
     (jamais la base, jamais `--force`). Enregistre avec `revue_resolutions` (`fixed`,
     `dismissed`), puis lance la passe suivante — **sur tout le diff à nouveau**, en vérifiant
     d'abord chaque constat corrigé.
   - `escaladee` : arrête les correctifs ; explique pourquoi ça ne converge pas (même défaut
     revenu, passes épuisées) et ce qu'il faudrait trancher.

## Fin de revue

Résumé dans le chat et en commentaire de la PR (`add_comment`) : nombre de passes, constats
corrigés (et lesquels ont demandé plusieurs essais), écartés et pourquoi, préexistants repérés,
mineurs laissés. Suite : la **revue de conformité** à l'architecture si elle n'est pas faite, puis
la **CI locale** (écran CI du plugin Développement), puis la fusion.
