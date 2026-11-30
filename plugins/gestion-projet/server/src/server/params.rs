//! Paramètres des outils MCP (schémas JSON exposés aux IA et à l'UI).

use super::*;

#[derive(Debug, Clone, Copy, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum StateFilter {
    #[default]
    Open,
    Closed,
    All,
}

impl StateFilter {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            StateFilter::Open => "open",
            StateFilter::Closed => "closed",
            StateFilter::All => "all",
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
pub struct ListIssuesParams {
    /// Dépôt `owner/name` parmi les dépôts suivis ; absent : tous les dépôts suivis.
    pub repo: Option<String>,
    /// open (défaut), closed ou all.
    #[serde(default)]
    pub state: StateFilter,
    /// Version (titre du milestone, ex. « 0.1.2 »), « none » pour les issues sans version, « * » pour toutes.
    pub milestone: Option<String>,
    /// Labels exigés (tous), ex. ["type/fix", "area/api"].
    #[serde(default)]
    pub labels: Vec<String>,
    /// Login assigné, « none » ou « * ».
    pub assignee: Option<String>,
    /// 1 à 100, 50 par défaut (par dépôt).
    pub per_page: Option<u32>,
    /// Page, à partir de 1 (par dépôt).
    pub page: Option<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RepoParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct GetIssueParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de l'issue.
    pub number: u32,
    /// Inclure les commentaires (vrai par défaut).
    pub comments: Option<bool>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct CreateIssueParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    pub title: String,
    /// Description en markdown.
    pub body: Option<String>,
    /// Type conventionnel, posé en label `type/<type>`.
    #[serde(rename = "type")]
    pub issue_type: Option<IssueType>,
    /// État initial, posé en label `status/<état>`.
    pub status: Option<Status>,
    /// Story points, suite de Fibonacci : 1, 2, 3, 5, 8 ou 13 (label `sp/<n>`). Au-delà de
    /// 13, découper l'issue.
    pub points: Option<u32>,
    /// Priorité (label `priority/<n>`) : 0 = socle (à faire avant tout, d'autres issues en
    /// dépendent), puis 1 (la plus urgente) à 5 (la moins urgente).
    pub priority: Option<u8>,
    /// Catégorie : identifiant de `list_categories` (label `cat/<id>`), ex. `back-end`,
    /// `questions-client`, `dat`, `gantt`. Un domaine à pipeline démarre à sa première étape.
    pub category: Option<String>,
    /// Labels supplémentaires (ex. `area/api`).
    #[serde(default)]
    pub labels: Vec<String>,
    /// Version : titre du milestone (ex. « 0.2.0 »).
    pub milestone: Option<String>,
    /// Logins à assigner.
    #[serde(default)]
    pub assignees: Vec<String>,
    /// Issue parente : la nouvelle issue devient sa sous-issue native (découpage d'une issue).
    pub parent: Option<u32>,
    /// Issues qui bloquent celle-ci (dépendances natives « blocked by » de GitHub).
    #[serde(default)]
    pub blocked_by: Vec<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SaveCategoriesParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Personnalisation complète, qui remplace l'existante : le `config` de `list_categories`
    /// modifié.
    pub config: CategoryConfig,
}

#[derive(Debug, Clone, Copy, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum IssueState {
    Open,
    Closed,
}

#[derive(Debug, Clone, Copy, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum StateReason {
    Completed,
    NotPlanned,
    Reopened,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct UpdateIssueParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    pub number: u32,
    pub title: Option<String>,
    /// Nouvelle description complète (markdown).
    pub body: Option<String>,
    pub state: Option<IssueState>,
    pub state_reason: Option<StateReason>,
    /// Change l'état d'avancement (remplace le label `status/*`).
    pub status: Option<Status>,
    /// Nouvelle estimation en story points : 1, 2, 3, 5, 8 ou 13 (remplace `sp/*`).
    pub points: Option<u32>,
    /// Nouvelle priorité : 0 (socle) à 5 (remplace `priority/*`).
    pub priority: Option<u8>,
    /// Remplace tous les labels.
    pub labels: Option<Vec<String>>,
    /// Labels à ajouter.
    #[serde(default)]
    pub add_labels: Vec<String>,
    /// Labels à retirer.
    #[serde(default)]
    pub remove_labels: Vec<String>,
    /// Titre du milestone ; chaîne vide pour retirer la version.
    pub milestone: Option<String>,
    /// Remplace les assignés.
    pub assignees: Option<Vec<String>>,
    /// Nouvelle catégorie (identifiant de `list_categories`) ; chaîne vide pour la retirer.
    pub category: Option<String>,
    /// Nouvelle étape du pipeline du domaine de la catégorie (ex. `envoye`, `en-attente`,
    /// `reponse-recue`) ; le changement est historisé par un commentaire.
    pub stage: Option<String>,
    /// Note jointe à ce commentaire d'historique : date d'envoi, réponse reçue, destinataire…
    /// Seule, elle est commentée sans changer d'étape.
    pub stage_note: Option<String>,
    /// Nouvelle issue parente : l'issue devient sa sous-issue native (quitte l'ancienne).
    pub parent: Option<u32>,
    /// Issues qui bloquent désormais celle-ci (dépendances natives « blocked by »).
    #[serde(default)]
    pub add_blocked_by: Vec<u32>,
    /// Dépendances natives à retirer.
    #[serde(default)]
    pub remove_blocked_by: Vec<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct AddCommentParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de l'issue ou de la pull request.
    pub number: u32,
    /// Commentaire en markdown.
    pub body: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ListMilestonesParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// open (défaut), closed ou all.
    #[serde(default)]
    pub state: StateFilter,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct ListAccountReposParams {
    /// Filtre sur le nom `owner/name` (sans casse).
    pub query: Option<String>,
}

/// Pages de 100 dépôts lues au plus par `list_account_repos`.
pub(crate) const ACCOUNT_REPO_PAGES: u32 = 5;

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CreateRepoParams {
    /// Nom du dépôt (sans propriétaire), ex. « mon-projet ».
    pub name: String,
    /// Organisation propriétaire ; le compte connecté par défaut.
    pub owner: Option<String>,
    /// Description courte.
    pub description: Option<String>,
    /// Dépôt privé (défaut : vrai).
    pub private: Option<bool>,
}

/// Rôle donné à un collaborateur invité.
#[derive(Debug, Clone, Copy, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Permission {
    Pull,
    Triage,
    #[default]
    Push,
    Maintain,
    Admin,
}

impl Permission {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Permission::Pull => "pull",
            Permission::Triage => "triage",
            Permission::Push => "push",
            Permission::Maintain => "maintain",
            Permission::Admin => "admin",
        }
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct InviteParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant GitHub de la personne à inviter.
    pub login: String,
    /// pull (lecture), triage, push (écriture, défaut), maintain ou admin.
    pub permission: Option<Permission>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RemoveCollaboratorParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Collaborateur à retirer.
    pub login: Option<String>,
    /// Invitation en attente à annuler.
    pub invitation_id: Option<u32>,
}

/// Nom de dépôt accepté par GitHub : `[A-Za-z0-9._-]`, 100 caractères au plus, ni « . » ni « .. ».
pub(crate) fn valid_repo_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && name != "."
        && name != ".."
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// Login GitHub : alphanumérique et « - », 39 caractères au plus.
pub(crate) fn valid_login(login: &str) -> bool {
    !login.is_empty() && login.len() <= 39 && login.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Dépôt du compte tel que l'écran « Dépôt » l'affiche.
pub(crate) fn account_repo(r: &Value, followed: &[String]) -> Value {
    let name = r["full_name"].as_str().unwrap_or_default();
    json!({
        "full_name": name,
        "private": r["private"],
        "description": r["description"],
        "updated_at": r["updated_at"],
        "admin": r["permissions"]["admin"].as_bool().unwrap_or(false),
        "followed": followed.iter().any(|f| f.eq_ignore_ascii_case(name)),
    })
}

/* ---------- Documents du projet ---------- */

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsListParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Sous-dossier à lister (relatif au dossier des documents) ; tous les documents sinon.
    pub folder: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsReadParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Chemin du document, relatif au dossier des documents (tel que rendu par `docs_list`).
    pub path: String,
    /// Première page à lire (1 par défaut) : page d'un PDF, diapositive, feuille d'un classeur ou
    /// bloc d'environ 3000 caractères.
    pub page: Option<u32>,
    /// Caractères au plus (12000 par défaut, 40000 au plus).
    pub max_chars: Option<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsSearchParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Mots ou expression à chercher (sans casse) dans le texte de tous les documents.
    pub query: String,
    /// Restreint la recherche à un sous-dossier.
    pub folder: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsUploadFile {
    /// Fichier local à déposer (chemin choisi dans Cadence).
    pub path: Option<String>,
    /// Nom du fichier, si `content_base64` est fourni (glisser-déposer).
    pub name: Option<String>,
    /// Contenu en base64 (glisser-déposer), à la place de `path`.
    pub content_base64: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsUploadParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Dossier de destination, relatif au dossier des documents (racine sinon).
    pub folder: Option<String>,
    /// Fichiers à déposer ; un ZIP est décompressé dans un sous-dossier à son nom.
    pub files: Vec<DocsUploadFile>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsMkdirParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Dossiers à créer, relatifs au dossier des documents (« Missions/2025 »).
    pub paths: Vec<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsMoveParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Document ou dossier à déplacer ou renommer.
    pub from: String,
    /// Nouveau chemin.
    pub to: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsPathParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Document ou dossier, relatif au dossier des documents.
    pub path: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsBytesParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Document, relatif au dossier des documents.
    pub path: String,
    /// Position du morceau à lire (octets).
    pub offset: Option<u64>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsTableParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// CSV ou classeur Excel, relatif au dossier des documents.
    pub path: String,
    /// Feuille du classeur (la première sinon).
    pub sheet: Option<String>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct Empty {}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct MilestoneParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Version semver, ex. « 0.1.3 ».
    pub title: String,
    /// Description markdown : un titre `# Nom` donne le nom de la version, les éléments de liste
    /// sont les thèmes d'un palier.
    pub description: Option<String>,
    /// Échéance (AAAA-MM-JJ) : un milestone daté est un sprint, sans date un palier.
    pub due_on: Option<String>,
    pub state: Option<IssueState>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct UpdateMilestoneParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Version à modifier : titre actuel du milestone (avec ou sans préfixe de tag).
    pub title: String,
    /// Nouveau titre (renommer la version).
    pub new_title: Option<String>,
    /// Nouvelle description complète (markdown).
    pub description: Option<String>,
    /// Nouvelle échéance (AAAA-MM-JJ) ; chaîne vide pour la retirer (la version devient un palier).
    pub due_on: Option<String>,
    /// `closed` pour clore la version, `open` pour la rouvrir.
    pub state: Option<IssueState>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct NumberParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de la pull request.
    pub number: u32,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ProjectStartParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Durée d'un sprint en jours (1 à 90 ; 1 = un sprint par jour), modifiable ensuite.
    pub duration_days: u32,
    /// Story points du premier sprint ; ensuite, la capacité suit le rythme réel.
    pub capacity: u32,
    /// Version du premier sprint (ex. 0.1.0) ; absente : mineure suivante de la plus haute version.
    pub first_version: Option<String>,
}

/// Sprint concerné par un changement de durée.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum DurationApply {
    /// À partir du sprint suivant : le sprint en cours garde son échéance et sa portée.
    #[default]
    Next,
    /// Aussi au sprint en cours : échéance de son milestone recalculée, portée ajustée.
    Current,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ProjectDurationParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Nouvelle durée d'un sprint en jours (1 à 90).
    pub duration_days: u32,
    /// `next` (défaut) : à partir du sprint suivant ; `current` : aussi au sprint en cours (son
    /// échéance sur GitHub change), seulement si l'utilisateur l'a confirmé.
    #[serde(default)]
    pub apply: DurationApply,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CloseSprintParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Version du sprint à clore, telle que l'utilisateur l'a vue (refus si le sprint en cours a
    /// changé entre-temps) ; absente : le sprint en cours.
    pub version: Option<String>,
    /// Issues ouvertes du sprint à rendre au carnet (sans version) au lieu de les reporter au
    /// sprint suivant : l'excédent sur sa capacité, au choix de l'utilisateur.
    #[serde(default)]
    pub to_backlog: Vec<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ShipReleaseParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Version du sprint terminé dont la branche de release est à fusionner.
    pub version: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SprintIssuesParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Issues à ajouter au sprint en cours (elles prennent sa version).
    #[serde(default)]
    pub add: Vec<u32>,
    /// Issues à retirer du sprint en cours (elles repartent au carnet, sans version).
    #[serde(default)]
    pub remove: Vec<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct JalonSaveParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Jalon à modifier ; absent : nouveau jalon (identifiant tiré du nom).
    pub id: Option<String>,
    /// Nom clair (ex. « MVP privé », « Bêta publique »).
    pub name: String,
    /// Objectif du jalon en une ou deux phrases (markdown).
    pub description: Option<String>,
    /// Rang dans la roadmap, à partir de 0 ; absent : à la fin (nouveau) ou inchangé.
    pub position: Option<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct JalonParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant du jalon (voir `roadmap`).
    pub id: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct JalonIssuesParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant du jalon (voir `roadmap`).
    pub id: String,
    /// Issues à ranger dans ce jalon (retirées de leur jalon précédent).
    #[serde(default)]
    pub add: Vec<u32>,
    /// Issues à retirer de ce jalon.
    #[serde(default)]
    pub remove: Vec<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DesignAddParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Nom clair du design (« Écran d'accueil », « Maquettes V2 »).
    pub name: String,
    /// Lien claude.ai du design.
    pub url: String,
    pub description: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DesignUpdateParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant du design (voir `list_designs`).
    pub id: String,
    pub name: Option<String>,
    pub description: Option<String>,
    /// `true` une fois les fichiers commités et poussés : le design passe « importé ».
    pub imported: Option<bool>,
    /// Branche où les fichiers ont été poussés (`design/<id>`).
    #[serde(rename = "ref")]
    pub branch: Option<String>,
    /// Dossier des fichiers dans le dépôt (`design/<id>` par défaut).
    pub path: Option<String>,
    /// Fichier à afficher d'abord, relatif au dossier (`index.html`).
    pub entry: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DesignParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant du design (voir `list_designs`).
    pub id: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct GetDesignParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant du design (voir `list_designs`).
    pub id: String,
    /// Fichier à lire, relatif au dossier du design ; absent : le fichier d'entrée.
    pub file: Option<String>,
    /// Réservé à l'écran Designs : incorpore images et styles relatifs en `data:`.
    #[serde(default)]
    pub inline: bool,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct PlanningSaveParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Planning complet (personnes, phases, tâches) : il remplace le précédent.
    pub planning: crate::planning::Planning,
    /// Révision lue avec `planning_get` : refus si le planning a changé depuis.
    pub base_revision: u32,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ArchitectureSaveParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Architecture complète (services, liens, couches, règles) : elle remplace la précédente.
    pub architecture: crate::architecture::Architecture,
    /// Résumé de la modification (message de commit et titre de PR).
    pub message: String,
}

#[derive(Debug, Clone, Copy, Deserialize, JsonSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReviewEvent {
    /// Approuver (impossible sur sa propre PR : la revue est alors publiée en commentaire).
    Approve,
    /// Demander des changements.
    RequestChanges,
    /// Commenter sans verdict.
    Comment,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ReviewComment {
    /// Fichier, chemin relatif au dépôt.
    pub path: String,
    /// Ligne du fichier dans la nouvelle version (côté droit du diff).
    pub line: u32,
    /// Remarque en markdown.
    pub body: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ReviewParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de la pull request.
    pub number: u32,
    /// APPROVE, REQUEST_CHANGES ou COMMENT.
    pub event: ReviewEvent,
    /// Synthèse de la revue (markdown).
    pub body: String,
    /// Remarques sur des lignes du diff.
    #[serde(default)]
    pub comments: Vec<ReviewComment>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DiffParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de la pull request.
    pub number: u32,
    /// Un seul fichier (chemin) ; absent : tous, tronqués à 60 000 caractères.
    pub file: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct MergeParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de la pull request.
    pub number: u32,
    /// squash, merge ou rebase ; absente : réglage `merge_method` du plugin (squash par défaut).
    pub method: Option<MergeMethod>,
    /// Supprimer la branche source une fois fusionnée (jamais la branche par défaut, une branche
    /// `release/*` ou la branche d'un fork).
    #[serde(default)]
    pub delete_branch: bool,
    /// Issues à fermer comme terminées après la fusion, en plus de celles que la PR déclare
    /// fermer (« Ferme #12 ») ; leur label `status/*` est retiré.
    #[serde(default)]
    pub close_issues: Vec<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SprintSummaryParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Version à résumer (titre du milestone) ; absente : le milestone daté ouvert le plus proche.
    pub version: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
pub struct ListPullRequestsParams {
    /// Dépôt `owner/name` parmi les dépôts suivis ; absent : tous les dépôts suivis.
    pub repo: Option<String>,
    /// open (défaut), closed ou all.
    #[serde(default)]
    pub state: StateFilter,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CreatePullRequestParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    pub title: String,
    /// Branche source (jamais la branche par défaut).
    pub head: String,
    /// Branche cible ; la branche par défaut du dépôt si absente.
    pub base: Option<String>,
    pub body: Option<String>,
    /// Ouvrir en brouillon (vrai par défaut).
    pub draft: Option<bool>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct UpdatePullRequestParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de la pull request (ouverte).
    pub number: u32,
    /// Nouvelle branche cible : la branche de release du sprint ou la branche par défaut (jamais
    /// la branche d'une autre PR).
    pub base: Option<String>,
    pub title: Option<String>,
    pub body: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CreateReleaseParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Version semver ; le tag est `<préfixe><version>`.
    pub version: String,
    /// Notes de version en markdown.
    pub notes: String,
    /// Commit ou branche à taguer si le tag n'existe pas encore.
    pub target: Option<String>,
    /// Créer en brouillon (vrai par défaut).
    pub draft: Option<bool>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DocsWriteParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Chemin du document, relatif au dossier des documents (« Comptes-rendus/2026-11-30 Bilan
    /// sprint 0.6.0.md ») ; les dossiers manquants sont créés.
    pub path: String,
    /// Contenu texte complet (Markdown de préférence) : il remplace le document s'il existe.
    pub content: String,
    /// Message de commit ; absent : « docs : écrit <chemin> ».
    pub message: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct StageAgesParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Issues à examiner ; absentes : toutes les issues ouvertes qui ont une étape.
    #[serde(default)]
    pub numbers: Vec<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct TeamSaveParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Équipe complète (elle remplace la précédente) : login GitHub et capacité par sprint en
    /// story points (facultative).
    pub members: Vec<crate::projet::Member>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct WhatsNewParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Date (AAAA-MM-JJ) ou instant ISO 8601 de la dernière visite.
    pub since: String,
}
