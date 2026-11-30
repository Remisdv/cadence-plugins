//! Outils MCP du plugin Gestion de projet (exposés aux IA en `gestion-projet__<outil>`).
//!
//! Le plugin travaille dans le dépôt actif du sélecteur de Cadence (service `repos`). Tous les
//! outils de dépôt prennent un paramètre `repo` (`owner/name`), qui doit être un dépôt suivi.
//! `list_issues` et `list_pull_requests` sans `repo` couvrent encore tous les dépôts suivis
//! (chaque élément porte son `repo`).
//!
//! - Compte et équipe (réservés à l'UI) : `get_account`, `list_account_repos`, `create_repo`,
//!   `list_collaborators` (avec la capacité de chacun), `invite_collaborator`,
//!   `remove_collaborator` ; `team_save` (capacités par sprint, ouvert à l'IA).
//! - Issues : `get_repository`, `list_issues`, `get_issue` (commentaires, sous-issues et
//!   bloqueurs natifs), `create_issue` / `update_issue` (catégorie, étape, `parent` et
//!   `blocked_by` : relations natives de GitHub, voir `relations`), `add_comment`.
//! - Catégories : `list_categories`, `save_categories` ; `stage_ages` (attente des étapes,
//!   relances dues, voir `suivi`).
//! - Versions : `list_milestones`, `create_milestone`, `update_milestone` (clôture comprise),
//!   `sprint_summary` (sprint en cours ou version donnée, burndown, retard, charge de l'équipe).
//! - Pull requests : `list_pull_requests`, `get_pull_request`, `create_pull_request` (brouillon
//!   par défaut, jamais depuis la branche par défaut), `update_pull_request`,
//!   `mark_pull_request_ready` (GraphQL `markPullRequestReadyForReview`),
//!   `get_pull_request_diff`, `review_pull_request` (approbation, changements demandés,
//!   commentaire), `merge_pull_request` (méthode, issues fermées comme terminées, branche
//!   supprimée). `update_issue` avec `state: closed` passe l'issue à « terminé ».
//! - Releases : `list_releases`, `create_release` (brouillon par défaut, tag = préfixe + version).
//! - Sprints automatiques (voir `projet` et `engine`) : `project_start`, `project_pause`,
//!   `project_resume`, `project_set_duration` (sprint suivant, ou en cours après confirmation),
//!   `project_close_sprint` (clôture anticipée), `project_ship_release` (réservé à l'UI),
//!   `sprint_issues` (ajouter / retirer des issues du sprint en cours), `sprint_backlog` (carnet
//!   dans l'ordre de remplissage). L'issue d'état `cadence/sprints` est masquée de `list_issues`.
//! - Roadmap : `roadmap` (jalons, sprints passés et prévus, dates estimées avec fourchette),
//!   `jalon_save`, `jalon_delete`, `jalon_issues` (jalons rangés dans l'issue d'état).
//! - Designs (Claude Design) : `list_designs`, `get_design`, `design_add`, `design_update`,
//!   `design_delete` ; fichiers dans le dépôt sous `design/<id>`, registre dans l'issue d'état.
//! - Planning (Gantt) : `planning_get`, `planning_save` (issue cachée `cadence/planning`).
//! - Architecture : `architecture_get`, `architecture_templates`, `architecture_save` (fichiers
//!   `architecture/` du dépôt, modifiés par une branche `archi/…` et une PR).
//! - Documents du projet (`documents_dir`, `docs/intern` par défaut) : `docs_list`, `docs_read`,
//!   `docs_search`, `docs_upload`, `docs_write` (bilans, rapports), `docs_mkdir`, `docs_move`,
//!   `docs_delete`, `docs_bytes`, `docs_table`.
//! - Suivi : `whats_new` (ce qui a changé depuis la dernière visite).
//!
//! Organisation : paramètres des outils dans `server/params.rs`, relations natives dans
//! `server/relations.rs`, suivi (relances, équipe, nouveautés) dans `server/suivi.rs`, tests
//! dans `server/tests*.rs`.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

use anyhow::{Context, Result, anyhow, bail};
use rmcp::{
    ErrorData as McpError, RoleServer, ServerHandler,
    handler::server::{router::tool::ToolRouter, wrapper::Parameters},
    model::{
        CallToolResult, ContentBlock, CustomNotification, Implementation, MetaObject, ServerCapabilities,
        ServerConfig,
    },
    service::NotificationContext,
    tool, tool_handler, tool_router,
};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    categories::{self, CategoryConfig},
    config::{self, Env, MergeMethod, Settings},
    docs,
    engine::Project,
    github::GitHub,
    model::{self, IssueType, Status},
    projet, pulls, sprint,
};

type ToolResult = Result<CallToolResult, McpError>;

/// Écritures récentes d'issues par dépôt : numéro → (réponse de GitHub, instant de l'écriture).
type RecentIssues = HashMap<String, HashMap<u32, (Value, Instant)>>;

/// Durée pendant laquelle une écriture d'issue corrige les listes de GitHub (`patch_listing`).
const RECENT_WRITES: std::time::Duration = std::time::Duration::from_secs(120);

/// Notification de Cadence : dépôts suivis modifiés (service `repos`).
pub const REPOS_NOTIFICATION: &str = "notifications/cadence/repos";
/// Notification de Cadence : réglages globaux modifiés.
pub const SETTINGS_NOTIFICATION: &str = "notifications/cadence/settings";
/// Notification vers Cadence, relayée aux écrans du plugin (`cadence.on(event, …)`).
pub const EVENT_NOTIFICATION: &str = "notifications/cadence/event";
/// Événement des écrans : un outil vient d'écrire sur GitHub (`{ repo, tool }`) ; `tool` vaut
/// `sprints` pour une passe du moteur qui a changé l'état (release fusionnée en fond…).
pub const SYNC_EVENT: &str = "sync.updated";
/// Événement des écrans : release d'un sprint terminé livrée, PR fusionnée et version taguée
/// (`{ repo, version, pull_request, tag, merged_at }`), en fond comme à la demande (R09).
pub const RELEASE_EVENT: &str = "release.shipped";
/// Outils qui écrivent sur un dépôt (issues, sprint, PR) : `sync.updated` après chacun.
const WRITE_TOOLS: &[&str] = &[
    "create_issue",
    "update_issue",
    "create_milestone",
    "update_milestone",
    "create_pull_request",
    "update_pull_request",
    "mark_pull_request_ready",
    "review_pull_request",
    "merge_pull_request",
    "create_release",
    "project_start",
    "project_pause",
    "project_resume",
    "project_set_duration",
    "project_close_sprint",
    "project_ship_release",
    "sprint_issues",
    "jalon_save",
    "jalon_delete",
    "jalon_issues",
    "save_categories",
    "docs_upload",
    "docs_mkdir",
    "docs_move",
    "docs_delete",
    "docs_write",
    "team_save",
];

/// `_meta` d'un outil appelable seulement par l'UI du plugin (contrat Cadence).
fn ui_only() -> MetaObject {
    let mut meta = MetaObject::new();
    meta.0.insert("cadence/visibility".into(), json!("ui"));
    meta
}

/// Résultat d'outil : objet structuré, ou erreur d'outil lisible par l'IA (`isError`).
/// Étape `etape/<id>` portée par des labels.
fn stage_of(labels: &[String]) -> Option<String> {
    labels
        .iter()
        .find_map(|l| l.strip_prefix(categories::STAGE_PREFIX))
        .map(str::to_string)
}

fn respond(result: Result<Value>) -> ToolResult {
    Ok(match result {
        Ok(Value::Object(map)) => CallToolResult::structured(Value::Object(map)),
        Ok(other) => CallToolResult::structured(json!({ "result": other })),
        Err(err) => CallToolResult::error(vec![ContentBlock::text(format!("{err:#}"))]),
    })
}

mod params;
mod relations;
mod suivi;
pub use params::*;

/* ---------- Serveur ---------- */

/// Ce que Cadence peut changer pendant la vie du processus.
#[derive(Debug, Default)]
struct State {
    /// Dépôts suivis, `owner/name`.
    repos: Vec<String>,
    settings: Settings,
}

#[derive(Clone)]
pub struct GestionProjet {
    pub(crate) gh: Arc<GitHub>,
    state: Arc<RwLock<State>>,
    /// Dernière passe du moteur de sprints, par dépôt (l'écran Sprint ne relance pas à chaque vue).
    pub(crate) last_pass: Arc<Mutex<HashMap<String, Instant>>>,
    /// Une seule opération du moteur à la fois dans ce processus.
    pub(crate) engine_lock: Arc<tokio::sync::Mutex<()>>,
    /// Numéros des issues cachées (état, planning) déjà trouvées ou créées, par `dépôt#label` :
    /// la recherche par label de GitHub peut ne pas voir tout de suite une issue toute neuve.
    pub(crate) hidden_issues: Arc<Mutex<HashMap<String, u32>>>,
    /// Issues écrites par ce processus depuis peu (réponse de GitHub), par dépôt : les listes de
    /// GitHub mettent quelques secondes à refléter un changement de milestone, de labels ou
    /// d'état ; on les corrige avec ces réponses (voir `patch_listing`).
    recent_issues: Arc<Mutex<RecentIssues>>,
    /// Session MCP avec Cadence, connue dès `notifications/initialized` : le moteur de fond y
    /// envoie ses événements (`notifications/cadence/event`).
    peer: Arc<Mutex<Option<rmcp::Peer<RoleServer>>>>,
    #[allow(dead_code)] // lu par #[tool_handler]
    tool_router: ToolRouter<Self>,
}

/// Page d'issues d'un dépôt.
struct RepoIssues {
    issues: Vec<model::Issue>,
    has_more: bool,
}

impl GestionProjet {
    pub fn new(env: &Env) -> Result<Self> {
        Ok(GestionProjet {
            gh: Arc::new(GitHub::new(&env.api_url, env.token.clone())?),
            state: Arc::new(RwLock::new(State {
                repos: env.repos.clone(),
                settings: env.settings.clone(),
            })),
            last_pass: Arc::default(),
            engine_lock: Arc::default(),
            hidden_issues: Arc::default(),
            recent_issues: Arc::default(),
            peer: Arc::default(),
            tool_router: Self::tool_router(),
        })
    }

    fn remember_peer(&self, peer: &rmcp::Peer<RoleServer>) {
        *self.peer.lock().unwrap_or_else(|e| e.into_inner()) = Some(peer.clone());
    }

    /// Événement pour les écrans du plugin (`cadence.on(event, …)`), relayé par Cadence. Sans
    /// session (tests, avant l'initialisation), il est seulement journalisé.
    pub(crate) async fn emit(&self, event: &str, data: Value) {
        let peer = self.peer.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let Some(peer) = peer else {
            tracing::debug!(event, "événement non envoyé : pas encore de session");
            return;
        };
        let notification = rmcp::model::ServerNotification::CustomNotification(CustomNotification::new(
            EVENT_NOTIFICATION,
            Some(json!({ "event": event, "data": data })),
        ));
        if let Err(err) = peer.send_notification(notification).await {
            tracing::debug!(event, "événement non envoyé : {err}");
        }
    }

    fn read(&self) -> std::sync::RwLockReadGuard<'_, State> {
        self.state.read().unwrap_or_else(|e| e.into_inner())
    }

    pub(crate) fn followed(&self) -> Vec<String> {
        self.read().repos.clone()
    }

    pub(crate) fn settings(&self) -> Settings {
        self.read().settings.clone()
    }

    /// Applique une notification de Cadence ; faux si elle ne concerne pas ce serveur.
    pub fn apply_notification(&self, method: &str, params: Option<&Value>) -> bool {
        let params = params.cloned().unwrap_or(Value::Null);
        let mut state = self.state.write().unwrap_or_else(|e| e.into_inner());
        match method {
            REPOS_NOTIFICATION => match config::parse_repos(&params) {
                Ok(repos) => {
                    tracing::info!(count = repos.len(), "dépôts suivis mis à jour");
                    state.repos = repos;
                }
                Err(err) => tracing::warn!("{REPOS_NOTIFICATION} illisible : {err}"),
            },
            SETTINGS_NOTIFICATION => match Settings::from_notification(&params) {
                Ok(settings) => state.settings = settings,
                Err(err) => tracing::warn!("{SETTINGS_NOTIFICATION} illisible : {err}"),
            },
            _ => return false,
        }
        true
    }

    /// Retient une issue que ce processus vient d'écrire (réponse brute de GitHub).
    pub(crate) fn remember_issue(&self, repo: &str, raw: &Value) {
        let Some(n) = raw["number"].as_u64().and_then(|n| u32::try_from(n).ok()) else {
            return;
        };
        self.recent_issues
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry(repo.to_string())
            .or_default()
            .insert(n, (raw.clone(), Instant::now()));
    }

    /// Corrige une liste brute d'issues lue sur GitHub avec les écritures récentes de ce processus
    /// (moins de `RECENT_WRITES`) : l'entrée périmée est remplacée par la réponse de l'écriture, ou
    /// retirée si l'issue ne fait plus partie de la liste (`keep` faux) ; une issue qui vient d'y
    /// entrer est ajoutée. Une entrée de la liste plus récente que l'écriture (`updated_at`) fait foi.
    pub(crate) fn patch_listing(
        &self,
        repo: &str,
        mut list: Vec<Value>,
        keep: impl Fn(&Value) -> bool,
    ) -> Vec<Value> {
        let fresh: Vec<Value> = {
            let mut all = self.recent_issues.lock().unwrap_or_else(|e| e.into_inner());
            let Some(issues) = all.get_mut(repo) else {
                return list;
            };
            issues.retain(|_, (_, at)| at.elapsed() < RECENT_WRITES);
            issues.values().map(|(raw, _)| raw.clone()).collect()
        };
        for raw in fresh {
            let listed = list.iter().position(|i| i["number"] == raw["number"]);
            if let Some(i) = listed {
                let newer = match (list[i]["updated_at"].as_str(), raw["updated_at"].as_str()) {
                    (Some(listed), Some(written)) => listed > written,
                    _ => false,
                };
                if newer {
                    continue;
                }
                list.remove(i);
            }
            if keep(&raw) {
                list.push(raw);
            }
        }
        list
    }

    /// Dépôt demandé, validé et pris parmi les dépôts suivis (nom canonique).
    /// Dépôt suivi, branche par défaut et dossier des documents (`documents_dir`).
    async fn docs_ctx(&self, wanted: &str) -> Result<(String, String, String)> {
        let repo = self.repo(wanted)?;
        let branch = docs::default_branch(&self.gh, &repo).await?;
        Ok((repo, branch, docs::root_dir(&self.settings().documents_dir)))
    }

    /// Fichiers (`.gitkeep` compris) d'un dossier, ou le fichier seul : chemin relatif aux
    /// documents et sha du blob.
    async fn docs_files_under(
        &self,
        repo: &str,
        branch: &str,
        root: &str,
        path: &str,
    ) -> Result<Vec<(String, String)>> {
        let tree = self
            .gh
            .get_opt(
                &format!("/repos/{repo}/git/trees/{branch}"),
                &[("recursive", "1".into())],
            )
            .await?
            .unwrap_or(Value::Null);
        let base = format!("{root}/");
        Ok(tree["tree"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|e| e["type"] == "blob")
            .filter_map(|e| {
                let rel = e["path"].as_str()?.strip_prefix(&base)?;
                (rel == path || rel.starts_with(&format!("{path}/")))
                    .then(|| (rel.to_string(), e["sha"].as_str().unwrap_or_default().to_string()))
            })
            .collect())
    }

    fn repo(&self, wanted: &str) -> Result<String> {
        let name = config::normalize_repo(wanted)
            .ok_or_else(|| anyhow!("Dépôt invalide : « {wanted} ». Attendu : owner/name."))?;
        let followed = self.followed();
        if followed.is_empty() {
            bail!(no_repos_message());
        }
        followed
            .iter()
            .find(|r| r.eq_ignore_ascii_case(&name))
            .cloned()
            .ok_or_else(|| {
                anyhow!(
                    "Dépôt « {name} » non suivi par Gestion de projet. Dépôts suivis : {}. \
                     Choisissez-le dans le sélecteur de dépôt de la barre du plugin.",
                    followed.join(", ")
                )
            })
    }

    pub(crate) async fn milestones(&self, repo: &str, state: &str) -> Result<Vec<Value>> {
        let mut out = Vec::new();
        for page in 1..=10u32 {
            let p = self
                .gh
                .get_page(
                    &format!("/repos/{repo}/milestones"),
                    &[
                        ("state", state.into()),
                        ("per_page", "100".into()),
                        ("page", page.to_string()),
                    ],
                )
                .await?;
            out.extend(p.body.as_array().cloned().unwrap_or_default());
            if !p.has_next {
                break;
            }
        }
        Ok(out)
    }

    /// Numéro du milestone d'une version (titre, avec ou sans préfixe de tag), s'il existe.
    pub(crate) async fn find_milestone_number(&self, repo: &str, title: &str) -> Result<Option<u32>> {
        let all = self.milestones(repo, "all").await?;
        let Some(m) = model::find_milestone(&all, title, &self.settings().tag_prefix) else {
            return Ok(None);
        };
        m["number"]
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .context("numéro de milestone illisible")
            .map(Some)
    }

    async fn milestone_number(&self, repo: &str, title: &str) -> Result<u32> {
        self.find_milestone_number(repo, title).await?.ok_or_else(|| {
            anyhow!("Version « {title} » introuvable : aucun milestone de ce nom dans {repo}.")
        })
    }

    pub(crate) async fn raw_issue(&self, repo: &str, number: u32) -> Result<Value> {
        self.gh.get(&format!("/repos/{repo}/issues/{number}"), &[]).await
    }

    /// Issues d'un dépôt. `strict` : une version inconnue est une erreur (sinon : aucune issue).
    async fn issues_in(&self, repo: &str, p: &ListIssuesParams, strict: bool) -> Result<RepoIssues> {
        let per_page = p.per_page.unwrap_or(50).clamp(1, 100);
        let page = p.page.unwrap_or(1).max(1);
        let mut query = vec![
            ("state", p.state.as_str().to_string()),
            ("per_page", per_page.to_string()),
            ("page", page.to_string()),
            ("sort", "updated".to_string()),
        ];
        match p.milestone.as_deref().map(str::trim) {
            None | Some("") => {}
            Some(m @ ("none" | "*")) => query.push(("milestone", m.to_string())),
            Some(title) if strict => {
                query.push(("milestone", self.milestone_number(repo, title).await?.to_string()))
            }
            Some(title) => match self.find_milestone_number(repo, title).await? {
                Some(n) => query.push(("milestone", n.to_string())),
                None => {
                    return Ok(RepoIssues {
                        issues: Vec::new(),
                        has_more: false,
                    });
                }
            },
        }
        if !p.labels.is_empty() {
            query.push(("labels", p.labels.join(",")));
        }
        if let Some(a) = p.assignee.as_ref().filter(|a| !a.trim().is_empty()) {
            query.push(("assignee", a.clone()));
        }
        let res = self.gh.get_page(&format!("/repos/{repo}/issues"), &query).await?;
        // L'API issues renvoie aussi les pull requests : on les écarte, comme l'issue d'état
        // des sprints automatiques.
        let issues = res
            .body
            .as_array()
            .into_iter()
            .flatten()
            .filter(|raw| !model::is_pull_request(raw) && !model::is_state_issue(raw))
            .map(|raw| model::issue_in(repo, raw, false))
            .collect();
        Ok(RepoIssues {
            issues,
            has_more: res.has_next,
        })
    }

    async fn do_list_issues(&self, p: ListIssuesParams) -> Result<Value> {
        let page = p.page.unwrap_or(1).max(1);
        if let Some(wanted) = p.repo.as_deref().filter(|r| !r.trim().is_empty()) {
            let repo = self.repo(wanted)?;
            let res = self.issues_in(&repo, &p, true).await?;
            return Ok(json!({
                "repo": repo,
                "repos": [repo],
                "issues": res.issues,
                "page": page,
                "has_more": res.has_more,
            }));
        }

        // Tous les dépôts suivis, en parallèle ; un dépôt en erreur n'empêche pas les autres.
        let repos = self.followed();
        if repos.is_empty() {
            bail!(no_repos_message());
        }
        let mut set = tokio::task::JoinSet::new();
        for (i, repo) in repos.iter().cloned().enumerate() {
            let (me, params) = (self.clone(), p.clone());
            set.spawn(async move { (i, me.issues_in(&repo, &params, false).await) });
        }
        let mut results: Vec<(usize, Result<RepoIssues>)> = Vec::new();
        while let Some(joined) = set.join_next().await {
            results.push(joined.context("lecture des issues interrompue")?);
        }
        results.sort_by_key(|(i, _)| *i);

        let mut issues: Vec<model::Issue> = Vec::new();
        let mut errors: Vec<Value> = Vec::new();
        let mut has_more = false;
        for (i, result) in results {
            match result {
                Ok(r) => {
                    has_more |= r.has_more;
                    issues.extend(r.issues);
                }
                Err(err) => errors.push(json!({ "repo": repos[i], "message": format!("{err:#}") })),
            }
        }
        if errors.len() == repos.len() {
            bail!(
                "{}",
                errors
                    .iter()
                    .filter_map(|e| e["message"].as_str())
                    .next()
                    .unwrap_or("lecture des issues impossible")
            );
        }
        // Plus récentes d'abord (dates ISO 8601 : l'ordre lexical suffit).
        issues.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        let mut out = json!({
            "repo": Value::Null,
            "repos": repos,
            "issues": issues,
            "page": page,
            "has_more": has_more,
        });
        if !errors.is_empty() {
            out["errors"] = Value::Array(errors);
        }
        Ok(out)
    }

    async fn do_get_issue(&self, p: GetIssueParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let raw = self.raw_issue(&repo, p.number).await?;
        if model::is_pull_request(&raw) {
            bail!("#{} est une pull request, pas une issue.", p.number);
        }
        let issue = model::issue_in(&repo, &raw, true);
        let mut out = serde_json::to_value(&issue)?;
        // Relations natives : sous-issues et bloqueurs, lus seulement s'il y en a.
        if issue.sub_issues.is_some()
            && let Ok(list) = self.sub_issue_list(&repo, p.number).await
        {
            out["sub_issue_list"] = Value::Array(list);
        }
        if raw["issue_dependencies_summary"]["total_blocked_by"]
            .as_u64()
            .unwrap_or(0)
            > 0
            && let Ok(list) = self.blocked_by_list(&repo, p.number).await
        {
            out["blocked_by"] = json!(list.iter().map(|b| b["number"].clone()).collect::<Vec<_>>());
            out["blocked_by_list"] = Value::Array(list);
        }
        if p.comments.unwrap_or(true) && issue.comments > 0 {
            let comments = self
                .gh
                .get(
                    &format!("/repos/{repo}/issues/{}/comments", p.number),
                    &[("per_page", "100".into())],
                )
                .await?;
            out["comment_list"] = Value::Array(
                comments
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|c| {
                        json!({
                            "author": c["user"]["login"],
                            "created_at": c["created_at"],
                            "body": c["body"],
                        })
                    })
                    .collect(),
            );
        }
        Ok(out)
    }

    async fn do_create_issue(&self, p: CreateIssueParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        if p.title.trim().is_empty() {
            bail!("Titre vide.");
        }
        let mut labels: Vec<String> = Vec::new();
        labels.extend(p.issue_type.map(IssueType::label));
        labels.extend(p.status.map(|s| s.label().to_string()));
        labels = model::edit_labels(&labels, &p.labels, &[]);
        if let Some(points) = p.points {
            labels = model::with_unique(&labels, &model::points_label(points)?);
        }
        if let Some(priority) = p.priority {
            labels = model::with_unique(&labels, &model::priority_label(priority)?);
        }
        if let Some(category) = p.category.as_deref().map(str::trim).filter(|c| !c.is_empty()) {
            let domains = self.category_domains(&repo, Some(category)).await?;
            labels = categories::with_category(&labels, &domains, Some(category), None)?;
        }
        let mut body =
            json!({ "title": p.title.trim(), "body": p.body.unwrap_or_default(), "labels": labels });
        if let Some(m) = p.milestone.filter(|m| !m.trim().is_empty()) {
            body["milestone"] = json!(self.milestone_number(&repo, &m).await?);
        }
        if !p.assignees.is_empty() {
            body["assignees"] = json!(p.assignees);
        }
        let raw = self.gh.post(&format!("/repos/{repo}/issues"), &body).await?;
        self.remember_issue(&repo, &raw);
        let issue = model::issue_in(&repo, &raw, true);
        let warnings = self
            .apply_relations(&repo, issue.number, p.parent, &p.blocked_by, &[])
            .await;
        relations_result(issue, p.parent, &p.blocked_by, warnings)
    }

    async fn do_update_issue(&self, p: UpdateIssueParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let mut body = json!({});
        // Commentaire d'historique (changement d'étape, note), posté après la modification.
        let mut history: Option<String> = None;
        if let Some(t) = p.title.filter(|t| !t.trim().is_empty()) {
            body["title"] = json!(t.trim());
        }
        if let Some(b) = p.body {
            body["body"] = json!(b);
        }
        if let Some(s) = p.state {
            body["state"] = json!(match s {
                IssueState::Open => "open",
                IssueState::Closed => "closed",
            });
        }
        // Fermer l'issue la passe à « terminé » : son label `status/*` n'a plus lieu d'être.
        let closing = matches!(p.state, Some(IssueState::Closed));
        if let Some(r) = p.state_reason {
            body["state_reason"] = json!(match r {
                StateReason::Completed => "completed",
                StateReason::NotPlanned => "not_planned",
                StateReason::Reopened => "reopened",
            });
        }
        // Valeurs vérifiées avant tout appel à GitHub.
        let points = p.points.map(model::points_label).transpose()?;
        let priority = p.priority.map(model::priority_label).transpose()?;
        let category = p.category.as_deref().map(str::trim);
        let stage = p.stage.as_deref().map(str::trim).filter(|s| !s.is_empty());
        let note = p.stage_note.as_deref().map(str::trim).filter(|n| !n.is_empty());
        let touches_category = category.is_some() || stage.is_some();
        let touches_labels = touches_category
            || p.labels.is_some()
            || p.status.is_some()
            || points.is_some()
            || priority.is_some()
            || !p.add_labels.is_empty()
            || !p.remove_labels.is_empty()
            || closing;
        if touches_labels {
            let mut labels = match p.labels {
                Some(l) => l,
                None => model::issue_from(&self.raw_issue(&repo, p.number).await?, false).labels,
            };
            labels = model::edit_labels(&labels, &p.add_labels, &p.remove_labels);
            if let Some(s) = p.status {
                labels = model::with_status(&labels, s);
            }
            if closing {
                labels.retain(|l| !l.starts_with("status/"));
            }
            for label in points.iter().chain(priority.iter()) {
                labels = model::with_unique(&labels, label);
            }
            if touches_category {
                let current = labels
                    .iter()
                    .find_map(|l| l.strip_prefix(categories::CATEGORY_PREFIX))
                    .map(str::to_string);
                let target = match category {
                    Some("") => None,
                    Some(c) => Some(c.to_string()),
                    None => current,
                };
                let domains = self.category_domains(&repo, target.as_deref()).await?;
                let before = stage_of(&labels);
                labels = categories::with_category(&labels, &domains, target.as_deref(), stage)?;
                let after = stage_of(&labels);
                if stage.is_some() && after != before {
                    let name = |s: &Option<String>| {
                        s.as_deref()
                            .map(|s| categories::stage_label(&domains, target.as_deref(), s))
                    };
                    let to = name(&after).unwrap_or_default();
                    history = Some(match name(&before) {
                        Some(from) => format!("**Étape** : {from} → **{to}**"),
                        None => format!("**Étape** : **{to}**"),
                    });
                }
            }
            body["labels"] = json!(labels);
        }
        if let Some(n) = note {
            history = Some(match history {
                Some(h) => format!("{h}\n\n{n}"),
                None => format!("**Note** : {n}"),
            });
        }
        match p.milestone.as_deref().map(str::trim) {
            None => {}
            Some("") => body["milestone"] = Value::Null,
            Some(title) => body["milestone"] = json!(self.milestone_number(&repo, title).await?),
        }
        if let Some(a) = p.assignees {
            body["assignees"] = json!(a);
        }
        let unchanged = body.as_object().is_some_and(|o| o.is_empty());
        let relations = p.parent.is_some() || !p.add_blocked_by.is_empty() || !p.remove_blocked_by.is_empty();
        if unchanged && history.is_none() && !relations {
            bail!("Rien à modifier : précisez au moins un champ.");
        }
        let raw = if unchanged {
            // Note seule : rien à changer sur l'issue elle-même.
            self.raw_issue(&repo, p.number).await?
        } else {
            self.gh
                .patch(&format!("/repos/{repo}/issues/{}", p.number), &body)
                .await?
        };
        self.remember_issue(&repo, &raw);
        if let Some(text) = history {
            self.gh
                .post(
                    &format!("/repos/{repo}/issues/{}/comments", p.number),
                    &json!({ "body": text }),
                )
                .await?;
        }
        let issue = model::issue_in(&repo, &raw, true);
        let warnings = self
            .apply_relations(&repo, p.number, p.parent, &p.add_blocked_by, &p.remove_blocked_by)
            .await;
        relations_result(issue, p.parent, &p.add_blocked_by, warnings)
    }

    /// Taxonomie à appliquer pour `category` : les défauts suffisent pour une catégorie par
    /// défaut ; sinon celle du dépôt (état partagé).
    async fn category_domains(
        &self,
        repo: &str,
        category: Option<&str>,
    ) -> Result<Vec<categories::DomainView>> {
        let config = match category {
            Some(c) if !categories::is_default(c) => self
                .load_project(repo)
                .await?
                .map(|p| p.state.categories)
                .unwrap_or_default(),
            _ => CategoryConfig::default(),
        };
        Ok(categories::resolve(&config))
    }

    /// Ferme une issue comme terminée et retire son label `status/*` (fusion d'une PR validée).
    async fn close_as_done(&self, repo: &str, number: u32) -> Result<()> {
        let raw = self.raw_issue(repo, number).await?;
        if model::is_pull_request(&raw) {
            bail!("#{number} est une pull request, pas une issue.");
        }
        let mut labels = model::issue_from(&raw, false).labels;
        labels.retain(|l| !l.starts_with("status/"));
        let raw = self
            .gh
            .patch(
                &format!("/repos/{repo}/issues/{number}"),
                &json!({ "state": "closed", "state_reason": "completed", "labels": labels }),
            )
            .await?;
        self.remember_issue(repo, &raw);
        Ok(())
    }

    async fn do_merge(&self, p: MergeParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let pr = self
            .gh
            .get(&format!("/repos/{repo}/pulls/{}", p.number), &[])
            .await?;
        if !pr["merged_at"].is_null() {
            bail!("La pull request #{} est déjà fusionnée.", p.number);
        }
        if pr["state"].as_str() != Some("open") {
            bail!("La pull request #{} est fermée.", p.number);
        }
        if pr["draft"].as_bool() == Some(true) {
            bail!(
                "La pull request #{} est en brouillon : sortez-la du brouillon (mark_pull_request_ready) avant de la fusionner.",
                p.number
            );
        }
        if pr["mergeable"].as_bool() == Some(false) {
            bail!(
                "La pull request #{} a des conflits avec {} : à résoudre d'abord.",
                p.number,
                pr["base"]["ref"].as_str().unwrap_or("sa base")
            );
        }
        let method = p.method.unwrap_or(self.settings().merge_method);
        let merged = self
            .gh
            .put(
                &format!("/repos/{repo}/pulls/{}/merge", p.number),
                &json!({ "merge_method": method.as_str(), "sha": pr["head"]["sha"] }),
            )
            .await?;
        let base = pr["base"]["ref"].as_str().unwrap_or("").to_string();
        let default_branch = pr["base"]["repo"]["default_branch"].as_str().unwrap_or("main");

        // Issues terminées : celles demandées, puis celles que la PR déclare fermer (GitHub ne
        // ferme ces dernières que vers la branche par défaut, et sans toucher aux labels).
        let mut wanted = p.close_issues.clone();
        for n in pulls::closing_refs(pr["body"].as_str().unwrap_or("")) {
            if !wanted.contains(&n) {
                wanted.push(n);
            }
        }
        let mut closed = Vec::new();
        let mut errors: Vec<Value> = Vec::new();
        for n in wanted {
            match self.close_as_done(&repo, n).await {
                Ok(()) => closed.push(n),
                Err(e) => errors.push(json!({ "issue": n, "message": format!("{e:#}") })),
            }
        }

        // Branche source : supprimée seulement si elle est du dépôt et n'est pas une branche longue.
        let head = pr["head"]["ref"].as_str().unwrap_or("").to_string();
        let same_repo = pr["head"]["repo"]["full_name"]
            .as_str()
            .is_some_and(|f| f.eq_ignore_ascii_case(&repo));
        let mut branch_deleted = false;
        let mut note: Option<String> = None;

        // PR empilées sur la branche fusionnée (base = cette branche) : elles visent désormais la
        // base de la PR fusionnée, sinon GitHub les fermerait à la suppression de la branche (N11).
        let mut retargeted: Vec<u64> = Vec::new();
        let long_lived = head == default_branch || head.starts_with("release/") || head.is_empty();
        if same_repo && !long_lived && !base.is_empty() {
            let stacked = self
                .gh
                .get(
                    &format!("/repos/{repo}/pulls"),
                    &[
                        ("state", "open".into()),
                        ("base", head.clone()),
                        ("per_page", "100".into()),
                    ],
                )
                .await?;
            for n in stacked
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|p| p["number"].as_u64())
            {
                match self
                    .gh
                    .patch(&format!("/repos/{repo}/pulls/{n}"), &json!({ "base": base }))
                    .await
                {
                    Ok(_) => retargeted.push(n),
                    Err(e) => errors.push(json!({ "pull_request": n, "message": format!("{e:#}") })),
                }
            }
        }
        if p.delete_branch {
            if !same_repo {
                note = Some(format!("Branche {head} gardée : elle vient d'un fork."));
            } else if head == default_branch || head.starts_with("release/") || head.is_empty() {
                note = Some(format!(
                    "Branche {head} gardée : branche par défaut ou de release."
                ));
            } else {
                match self
                    .gh
                    .delete(&format!("/repos/{repo}/git/refs/heads/{head}"))
                    .await
                {
                    Ok(()) => branch_deleted = true,
                    Err(e) => errors.push(json!({ "branch": head, "message": format!("{e:#}") })),
                }
            }
        }

        let mut out = json!({
            "repo": repo, "number": p.number, "merged": true, "method": method.as_str(),
            "sha": merged["sha"], "base": base, "head": head, "closed_issues": closed,
            "branch_deleted": branch_deleted, "retargeted": retargeted,
        });
        if let Some(note) = note {
            out["note"] = json!(note);
        }
        if !errors.is_empty() {
            out["errors"] = Value::Array(errors);
        }
        Ok(out)
    }

    /* ---------- Versions ---------- */

    async fn do_create_milestone(&self, p: MilestoneParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let title = p.title.trim();
        if title.is_empty() {
            bail!("Titre de version vide (ex. 0.1.3).");
        }
        let due_on = p
            .due_on
            .as_deref()
            .map(model::due_on_param)
            .transpose()?
            .flatten();
        let all = self.milestones(&repo, "all").await?;
        if let Some(m) = model::find_milestone(&all, title, &self.settings().tag_prefix) {
            bail!(
                "La version « {} » existe déjà dans {repo} (milestone #{}, {}). Modifiez-la avec update_milestone.",
                m["title"].as_str().unwrap_or(title),
                m["number"],
                m["state"].as_str().unwrap_or("open")
            );
        }
        let mut body = json!({ "title": title, "state": state_str(p.state.unwrap_or(IssueState::Open)) });
        if let Some(d) = p.description {
            body["description"] = json!(d);
        }
        if let Some(d) = due_on {
            body["due_on"] = json!(d);
        }
        let raw = self.gh.post(&format!("/repos/{repo}/milestones"), &body).await?;
        Ok(json!({ "repo": repo, "version": model::version_from(&raw) }))
    }

    async fn do_update_milestone(&self, p: UpdateMilestoneParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let mut body = json!({});
        if let Some(t) = p.new_title.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
            body["title"] = json!(t);
        }
        if let Some(d) = p.description {
            body["description"] = json!(d);
        }
        if let Some(d) = p.due_on.as_deref() {
            body["due_on"] = json!(model::due_on_param(d)?);
        }
        if let Some(s) = p.state {
            body["state"] = json!(state_str(s));
        }
        if body.as_object().is_some_and(|o| o.is_empty()) {
            bail!("Rien à modifier : précisez new_title, description, due_on ou state.");
        }
        let number = self.milestone_number(&repo, &p.title).await?;
        let raw = self
            .gh
            .patch(&format!("/repos/{repo}/milestones/{number}"), &body)
            .await?;
        Ok(json!({ "repo": repo, "version": model::version_from(&raw) }))
    }

    /// Toutes les issues d'un milestone (ouvertes et fermées), sans les pull requests.
    pub(crate) async fn milestone_issues(&self, repo: &str, number: u32) -> Result<Vec<model::Issue>> {
        let mut raws: Vec<Value> = Vec::new();
        for page in 1..=5u32 {
            let p = self
                .gh
                .get_page(
                    &format!("/repos/{repo}/issues"),
                    &[
                        ("milestone", number.to_string()),
                        ("state", "all".into()),
                        ("per_page", "100".into()),
                        ("page", page.to_string()),
                    ],
                )
                .await?;
            raws.extend(p.body.as_array().cloned().unwrap_or_default());
            if !p.has_next {
                break;
            }
        }
        // Issue tout juste ajoutée au sprint, retirée ou fermée : la réponse de l'écriture fait foi
        // tant que la liste de GitHub ne la reflète pas (N08).
        let raws = self.patch_listing(repo, raws, |raw| {
            raw["milestone"]["number"].as_u64() == Some(u64::from(number))
        });
        Ok(raws
            .iter()
            .filter(|raw| !model::is_pull_request(raw))
            .map(|raw| model::issue_in(repo, raw, false))
            .collect())
    }

    async fn do_sprint_summary(&self, p: SprintSummaryParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let settings = self.settings();
        let today = sprint::today();
        let wanted = p.version.as_deref().map(str::trim).filter(|v| !v.is_empty());
        // Sprints automatiques : une passe du moteur (au plus une par minute), puis leur état.
        let (project, project_error) = match self.reconcile_throttled(&repo).await {
            Ok(project) => (project, None),
            Err(err) => (
                self.load_project(&repo).await.ok().flatten(),
                Some(format!("{err:#}")),
            ),
        };
        let milestones = self.milestones(&repo, "all").await?;
        let current = project.as_ref().and_then(|p| p.state.current());
        let chosen = match (wanted, current) {
            (Some(title), _) => Some(
                model::find_milestone(&milestones, title, &settings.tag_prefix).ok_or_else(|| {
                    anyhow!("Version « {title} » introuvable : aucun milestone de ce nom dans {repo}.")
                })?,
            ),
            (None, Some(cur)) => model::find_milestone(&milestones, &cur.version, &settings.tag_prefix),
            (None, None) => {
                let open: Vec<Value> = milestones
                    .iter()
                    .filter(|m| m["state"].as_str() == Some("open"))
                    .cloned()
                    .collect();
                sprint::current_sprint(&open, &today)
                    .and_then(|m| model::find_milestone(&milestones, m["title"].as_str()?, ""))
            }
        };
        let length = sprint_length(project.as_ref(), &settings);
        let mut out = json!({
            "repo": repo,
            "today": today,
            "sprint_length_days": length,
        });
        merge(
            &mut out,
            project_summary(project.as_ref(), &settings, &milestones),
        );
        if let Some(err) = project_error {
            out["project_error"] = json!(err);
        }
        let started = project.as_ref().is_some_and(|p| p.state.started());
        let Some(raw) = chosen else {
            out["sprint"] = Value::Null;
            out["message"] = json!(if started {
                "Le sprint en cours n'a pas encore de milestone : il sera créé à la prochaine passe."
            } else {
                NOT_STARTED_MESSAGE
            });
            return Ok(out);
        };
        let version = model::version_from(raw);
        let record = project
            .as_ref()
            .and_then(|p| p.state.sprints.iter().find(|s| s.version == version.title));
        let mut issues = self.milestone_issues(&repo, version.number).await?;
        issues.sort_by_key(|i| i.number);
        let pace = sprint::pace(
            &issues,
            record.map(|r| r.start_on.as_str()),
            version.due_on.as_deref(),
            length,
            &today,
        );
        out["sprint"] = serde_json::to_value(&version)?;
        out["pace"] = serde_json::to_value(&pace)?;
        // Charge de l'équipe : points assignés par personne, face à sa capacité (état partagé).
        let team = project
            .as_ref()
            .map(|p| p.state.team.as_slice())
            .unwrap_or_default();
        out["workload"] = serde_json::to_value(projet::workload(&issues, team))?;
        out["issues"] = serde_json::to_value(&issues)?;
        Ok(out)
    }

    /* ---------- Pull requests ---------- */

    async fn pulls_in(&self, repo: &str, state: StateFilter) -> Result<Vec<pulls::PullRequest>> {
        let (owner, name) = repo.split_once('/').context("dépôt owner/name attendu")?;
        let data = self
            .gh
            .graphql(
                &pulls::list_query(),
                json!({
                    "owner": owner,
                    "name": name,
                    "open": !matches!(state, StateFilter::Closed),
                    "done": !matches!(state, StateFilter::Open),
                }),
            )
            .await?;
        if data["repository"].is_null() {
            bail!("Dépôt {repo} introuvable sur GitHub (ou inaccessible au compte connecté).");
        }
        Ok(pulls::parse_list(repo, &data))
    }

    async fn do_list_pull_requests(&self, p: ListPullRequestsParams) -> Result<Value> {
        if let Some(wanted) = p.repo.as_deref().filter(|r| !r.trim().is_empty()) {
            let repo = self.repo(wanted)?;
            let pulls = self.pulls_in(&repo, p.state).await?;
            return Ok(json!({ "repo": repo, "repos": [repo], "pull_requests": pulls }));
        }
        let repos = self.followed();
        if repos.is_empty() {
            bail!(no_repos_message());
        }
        let mut set = tokio::task::JoinSet::new();
        for (i, repo) in repos.iter().cloned().enumerate() {
            let me = self.clone();
            set.spawn(async move { (i, me.pulls_in(&repo, p.state).await) });
        }
        let mut results = Vec::new();
        while let Some(joined) = set.join_next().await {
            results.push(joined.context("lecture des pull requests interrompue")?);
        }
        results.sort_by_key(|(i, _)| *i);
        let mut all: Vec<pulls::PullRequest> = Vec::new();
        let mut errors: Vec<Value> = Vec::new();
        for (i, result) in results {
            match result {
                Ok(list) => all.extend(list),
                Err(err) => errors.push(json!({ "repo": repos[i], "message": format!("{err:#}") })),
            }
        }
        if errors.len() == repos.len() {
            bail!(
                "{}",
                errors
                    .iter()
                    .filter_map(|e| e["message"].as_str())
                    .next()
                    .unwrap_or("lecture des pull requests impossible")
            );
        }
        // Ouvertes d'abord, puis par activité (dates ISO 8601 : l'ordre lexical suffit).
        let is_open = |p: &pulls::PullRequest| matches!(p.state, "open" | "draft");
        all.sort_by(|a, b| {
            is_open(b)
                .cmp(&is_open(a))
                .then_with(|| b.updated_at.cmp(&a.updated_at))
        });
        let mut out = json!({ "repo": Value::Null, "repos": repos, "pull_requests": all });
        if !errors.is_empty() {
            out["errors"] = Value::Array(errors);
        }
        Ok(out)
    }

    async fn do_get_pull_request(&self, p: NumberParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let (owner, name) = repo.split_once('/').context("dépôt owner/name attendu")?;
        let data = self
            .gh
            .graphql(
                &pulls::detail_query(),
                json!({ "owner": owner, "name": name, "number": p.number }),
            )
            .await?;
        let raw = &data["repository"]["pullRequest"];
        if raw.is_null() {
            bail!("Pull request #{} introuvable dans {repo}.", p.number);
        }
        let mut out = serde_json::to_value(pulls::from_graphql(&repo, raw))?;
        out["body"] = json!(raw["body"].as_str().unwrap_or(""));
        out["mergeable"] = raw["mergeable"].as_str().map(str::to_lowercase).into();
        out["reviews"] = Value::Array(pulls::reviews_of(raw));
        out["checks"] = Value::Array(pulls::checks_of(raw));
        let files = self
            .gh
            .get(
                &format!("/repos/{repo}/pulls/{}/files", p.number),
                &[("per_page", "100".into())],
            )
            .await?;
        out["files"] = Value::Array(
            files
                .as_array()
                .into_iter()
                .flatten()
                .map(|f| {
                    json!({
                        "path": f["filename"],
                        "status": f["status"],
                        "additions": f["additions"],
                        "deletions": f["deletions"],
                    })
                })
                .collect(),
        );
        Ok(out)
    }

    async fn do_create_pull_request(&self, p: CreatePullRequestParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        if p.title.trim().is_empty() {
            bail!("Titre de pull request vide.");
        }
        let info = self.gh.get(&format!("/repos/{repo}"), &[]).await?;
        let default_branch = info["default_branch"].as_str().unwrap_or("main").to_string();
        let base = p
            .base
            .as_deref()
            .map(str::trim)
            .filter(|b| !b.is_empty())
            .unwrap_or(&default_branch)
            .to_string();
        pulls::check_head(&p.head, &base, &default_branch)?;
        self.check_base(&repo, &base, &default_branch, Some(p.head.trim()))
            .await?;
        let body = json!({
            "title": p.title.trim(),
            "head": p.head.trim(),
            "base": base,
            "body": p.body.unwrap_or_default(),
            "draft": p.draft.unwrap_or(true),
        });
        let raw = self.gh.post(&format!("/repos/{repo}/pulls"), &body).await?;
        Ok(serde_json::to_value(pulls::from_rest(&repo, &raw))?)
    }

    /// Garde-fou des bases de PR (N11) : une PR d'issue vise la branche par défaut ou une branche
    /// `release/*`, jamais la branche d'une autre PR ouverte (fusionnée puis supprimée, GitHub
    /// fermerait la PR empilée) ; avec les sprints automatiques, toute autre base est refusée.
    async fn check_base(
        &self,
        repo: &str,
        base: &str,
        default_branch: &str,
        head: Option<&str>,
    ) -> Result<()> {
        if base == default_branch || base.starts_with("release/") {
            return Ok(());
        }
        let release = match self.load_project(repo).await {
            Ok(Some(p)) if p.state.started() => p.state.current().map(|c| c.branch()),
            _ => None,
        };
        let target = release.clone().unwrap_or_else(|| default_branch.to_string());
        let owner = repo.split_once('/').map_or(repo, |(o, _)| o);
        let stacked = self
            .gh
            .get(
                &format!("/repos/{repo}/pulls"),
                &[
                    ("state", "open".into()),
                    ("head", format!("{owner}:{base}")),
                    ("per_page", "10".into()),
                ],
            )
            .await?;
        let other = stacked
            .as_array()
            .into_iter()
            .flatten()
            .filter(|p| head.is_none_or(|h| p["head"]["ref"].as_str() != Some(h)))
            .find_map(|p| p["number"].as_u64());
        if let Some(n) = other {
            bail!(
                "Refusé : « {base} » est la branche de la PR #{n}. Une branche d'issue part toujours \
                 de {target} et sa PR la vise (base: \"{target}\") ; une fois #{n} fusionnée et sa \
                 branche supprimée, GitHub fermerait cette PR. Recréez la branche depuis \
                 origin/{target} (ou fusionnez-y origin/{target}) puis visez {target}."
            );
        }
        if let Some(release) = release {
            bail!(
                "Refusé : avec les sprints automatiques, une PR d'issue vise la branche de release \
                 du sprint en cours ({release}) ou la branche par défaut, pas « {base} »."
            );
        }
        Ok(())
    }

    async fn do_update_pull_request(&self, p: UpdatePullRequestParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let mut body = json!({});
        if let Some(t) = p.title.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
            body["title"] = json!(t);
        }
        if let Some(b) = p.body {
            body["body"] = json!(b);
        }
        if let Some(base) = p.base.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
            let pr = self
                .gh
                .get(&format!("/repos/{repo}/pulls/{}", p.number), &[])
                .await?;
            if pr["state"].as_str() != Some("open") {
                bail!(
                    "La pull request #{} n'est plus ouverte : sa base ne peut plus changer. Si sa \
                     base a été supprimée, ouvrez une nouvelle PR depuis la même branche vers la \
                     branche de release (create_pull_request).",
                    p.number
                );
            }
            let default_branch = pr["base"]["repo"]["default_branch"].as_str().unwrap_or("main");
            let head = pr["head"]["ref"].as_str().unwrap_or("");
            if head == base {
                bail!("La branche source et la branche cible sont identiques (« {base} »).");
            }
            self.check_base(&repo, base, default_branch, Some(head)).await?;
            body["base"] = json!(base);
        }
        if body.as_object().is_some_and(|o| o.is_empty()) {
            bail!("Rien à modifier : précisez base, title ou body.");
        }
        let raw = self
            .gh
            .patch(&format!("/repos/{repo}/pulls/{}", p.number), &body)
            .await?;
        Ok(serde_json::to_value(pulls::from_rest(&repo, &raw))?)
    }

    async fn do_mark_ready(&self, p: NumberParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let (owner, name) = repo.split_once('/').context("dépôt owner/name attendu")?;
        let data = self
            .gh
            .graphql(
                pulls::NODE_QUERY,
                json!({ "owner": owner, "name": name, "number": p.number }),
            )
            .await?;
        let pr = &data["repository"]["pullRequest"];
        if pr.is_null() {
            bail!("Pull request #{} introuvable dans {repo}.", p.number);
        }
        let url = pr["url"].clone();
        if pr["state"].as_str() != Some("OPEN") {
            bail!(
                "La pull request #{} n'est plus ouverte ({}) : rien à sortir du brouillon.",
                p.number,
                pr["state"].as_str().unwrap_or("?").to_lowercase()
            );
        }
        if pr["isDraft"].as_bool() != Some(true) {
            return Ok(json!({
                "repo": repo, "number": p.number, "draft": false, "url": url,
                "message": "La pull request était déjà prête pour la revue.",
            }));
        }
        let id = pr["id"].as_str().context("identifiant GraphQL de la PR absent")?;
        self.gh
            .graphql(pulls::READY_MUTATION, json!({ "id": id }))
            .await?;
        Ok(json!({ "repo": repo, "number": p.number, "draft": false, "url": url }))
    }

    /* ---------- Releases ---------- */

    pub(crate) async fn releases(&self, repo: &str) -> Result<Vec<Value>> {
        let raw = self
            .gh
            .get(&format!("/repos/{repo}/releases"), &[("per_page", "100".into())])
            .await?;
        Ok(raw.as_array().cloned().unwrap_or_default())
    }

    async fn do_create_release(&self, p: CreateReleaseParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let prefix = self.settings().tag_prefix;
        let tag = model::tag_name(&prefix, &p.version)?;
        if p.notes.trim().is_empty() {
            bail!("Notes de version vides : rédigez-les en markdown (nouveautés, corrections…).");
        }
        // Les brouillons ne sont pas trouvables par tag : on lit la liste.
        if let Some(existing) = self
            .releases(&repo)
            .await?
            .iter()
            .find(|r| r["tag_name"].as_str() == Some(tag.as_str()))
        {
            let r = model::release_from(existing, &prefix, false);
            bail!(
                "Une release existe déjà pour {tag} ({}) : {}. Modifiez-la sur GitHub.",
                if r.draft { "brouillon" } else { "publiée" },
                r.url
            );
        }
        let mut body = json!({
            "tag_name": tag,
            "name": tag,
            "body": p.notes,
            "draft": p.draft.unwrap_or(true),
        });
        if let Some(t) = p.target.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
            body["target_commitish"] = json!(t);
        }
        let raw = self.gh.post(&format!("/repos/{repo}/releases"), &body).await?;
        Ok(json!({ "repo": repo, "release": model::release_from(&raw, &prefix, false) }))
    }
}

/// Issue écrite, avec les relations natives demandées (`parent`, `blocked_by`) et les
/// avertissements des relations refusées (`warnings`).
fn relations_result(
    mut issue: model::Issue,
    parent: Option<u32>,
    blocked_by: &[u32],
    warnings: Vec<String>,
) -> Result<Value> {
    if warnings.is_empty() {
        if parent.is_some() {
            issue.parent = parent;
        }
        for n in blocked_by {
            if !issue.blocked_by.contains(n) {
                issue.blocked_by.push(*n);
            }
        }
    }
    let mut out = serde_json::to_value(issue)?;
    if !warnings.is_empty() {
        out["warnings"] = json!(warnings);
    }
    Ok(out)
}

fn state_str(s: IssueState) -> &'static str {
    match s {
        IssueState::Open => "open",
        IssueState::Closed => "closed",
    }
}

/// Sprints automatiques pas encore démarrés (pas d'issue d'état, ou une issue d'état « idle » qui
/// ne porte que les jalons et les designs).
const NOT_STARTED_MESSAGE: &str = concat!(
    "Sprints automatiques pas encore démarrés : « Démarrer le projet » (écran Sprint en cours, ",
    "ou l'outil project_start à la demande de l'utilisateur) crée le premier sprint et le remplit ",
    "avec les issues sans version, par priorité. Sans cela, datez une version."
);

/// Durée d'un sprint en jours : celle des sprints automatiques une fois démarrés (issue d'état),
/// sinon le réglage `sprint_length_days` du plugin.
fn sprint_length(project: Option<&Project>, settings: &Settings) -> u32 {
    project
        .filter(|p| p.state.started())
        .map(|p| p.state.duration_days)
        .unwrap_or(settings.sprint_length_days)
}

/// Copie les champs de `extra` (un objet) dans `out`.
fn merge(out: &mut Value, extra: Value) {
    if let (Some(out), Value::Object(extra)) = (out.as_object_mut(), extra) {
        out.extend(extra);
    }
}

/// Partie « sprints automatiques » de `sprint_summary` : `started`, `project` (seulement une fois
/// démarrés : l'écran Sprint propose sinon « Démarrer le projet ») et `start_defaults` tant qu'ils
/// ne le sont pas — durée de l'issue d'état « idle » si elle existe, sinon celle des réglages.
fn project_summary(project: Option<&Project>, settings: &Settings, milestones: &[Value]) -> Value {
    let started = project.is_some_and(|p| p.state.started());
    let milestone_titles: Vec<String> = milestones
        .iter()
        .filter_map(|m| m["title"].as_str().map(str::to_string))
        .collect();
    let mut out = json!({
        "started": started,
        "project": project
            .filter(|_| started)
            .map(|p| project_view_with(p, milestones, &settings.tag_prefix)),
    });
    if !started {
        let days = project
            .map(|p| p.state.duration_days)
            .unwrap_or(settings.sprint_length_days)
            .clamp(projet::MIN_DAYS, projet::MAX_DAYS);
        out["start_defaults"] = json!({
            "duration_days": days,
            // 10 story points par semaine pour commencer : la capacité suit ensuite le rythme réel.
            "capacity": projet::start_capacity(days),
            "first_version": projet::next_version(&milestone_titles, &settings.tag_prefix),
        });
        if let Some(p) = project {
            // Issue d'état existante (jalons de la roadmap) : réutilisée au démarrage.
            out["state_issue"] = json!({ "number": p.issue, "url": p.url });
        }
    }
    out
}

/// État des sprints automatiques tel que l'écran Sprint l'affiche (six derniers sprints).
fn project_view(project: &Project) -> Value {
    project_view_with(project, &[], "")
}

/// `project_view`, chaque sprint portant le numéro de son milestone (`milestone`) s'il est dans
/// `milestones` : l'écran retrouve les conversations d'un sprint terminé (groupe
/// `sprint:<repo>:<n°>`).
fn project_view_with(project: &Project, milestones: &[Value], tag_prefix: &str) -> Value {
    let s = &project.state;
    let cur = s.current();
    let sprints: Vec<Value> = s
        .sprints
        .iter()
        .rev()
        .take(6)
        .map(|r| {
            let mut v = serde_json::to_value(r).unwrap_or(Value::Null);
            v["branch"] = json!(r.branch());
            v["milestone"] = model::find_milestone(milestones, &r.version, tag_prefix)
                .and_then(|m| m["number"].as_u64())
                .map_or(Value::Null, |n| json!(n));
            v
        })
        .collect();
    json!({
        "issue": project.issue,
        "url": project.url,
        "status": s.status,
        "paused_since": s.paused_since,
        "duration_days": s.duration_days,
        "points_per_day": crate::engine::round1(s.points_per_day()),
        "capacity": cur.map(|c| c.capacity),
        "next_capacity": s.next_capacity(),
        "current": cur.map(|c| c.version.clone()),
        "release_branch": cur.map(|c| c.branch()),
        "carried": cur.map(|c| c.carried.clone()).unwrap_or_default(),
        "sprints": sprints,
    })
}

fn no_repos_message() -> String {
    "Aucun dépôt choisi : choisissez (ou créez) le dépôt du projet dans le sélecteur de la barre du plugin Gestion de projet."
        .into()
}

#[tool_router]
impl GestionProjet {
    #[tool(
        description = "Compte GitHub connecté dans Cadence (login, nom, avatar) et dépôts suivis : sert à l'écran « Dépôts suivis ».",
        meta = ui_only(),
        annotations(read_only_hint = true)
    )]
    async fn get_account(&self, Parameters(_): Parameters<Empty>) -> ToolResult {
        respond(
            async {
                let user = self.gh.get("/user", &[]).await?;
                // Organisations où créer un dépôt ; vide si le jeton n'a pas le droit de les lire.
                let orgs: Vec<Value> = self
                    .gh
                    .get("/user/orgs", &[("per_page", "100".into())])
                    .await
                    .ok()
                    .and_then(|o| o.as_array().cloned())
                    .unwrap_or_default()
                    .iter()
                    .filter_map(|o| o["login"].as_str().map(|l| json!(l)))
                    .collect();
                Ok(json!({
                    "login": user["login"],
                    "name": user["name"],
                    "avatar_url": user["avatar_url"],
                    "orgs": orgs,
                    "repos": self.followed(),
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Dépôts accessibles au compte GitHub connecté (les 100 plus récents), pour choisir ceux à suivre.",
        meta = ui_only(),
        annotations(read_only_hint = true)
    )]
    async fn list_account_repos(&self, Parameters(p): Parameters<ListAccountReposParams>) -> ToolResult {
        respond(
            async {
                // Jusqu'à ACCOUNT_REPO_PAGES pages de 100, du plus récemment modifié au plus ancien.
                let mut raw = Vec::new();
                let mut truncated = false;
                for page in 1..=ACCOUNT_REPO_PAGES {
                    let res = self
                        .gh
                        .get_page(
                            "/user/repos",
                            &[
                                ("sort", "updated".into()),
                                ("per_page", "100".into()),
                                ("page", page.to_string()),
                                ("affiliation", "owner,collaborator,organization_member".into()),
                            ],
                        )
                        .await?;
                    raw.extend(res.body.as_array().cloned().unwrap_or_default());
                    if !res.has_next {
                        break;
                    }
                    truncated = page == ACCOUNT_REPO_PAGES;
                }
                let followed = self.followed();
                let query = p.query.unwrap_or_default().trim().to_lowercase();
                let repos: Vec<Value> = raw
                    .iter()
                    .filter_map(|r| {
                        let name = r["full_name"].as_str()?;
                        (query.is_empty() || name.to_lowercase().contains(&query))
                            .then(|| account_repo(r, &followed))
                    })
                    .collect();
                Ok(json!({ "repos": repos, "truncated": truncated }))
            }
            .await,
        )
    }

    #[tool(
        description = "Crée un dépôt GitHub pour le compte connecté (ou une organisation dont il est membre), avec un README initial : sert à l'écran « Dépôt ». Le dépôt créé doit ensuite être choisi pour être suivi.",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn create_repo(&self, Parameters(p): Parameters<CreateRepoParams>) -> ToolResult {
        respond(
            async {
                let name = p.name.trim();
                if !valid_repo_name(name) {
                    bail!(
                        "Nom de dépôt invalide : « {name} ». Lettres, chiffres, « - », « _ » et « . » \
                         seulement, 100 caractères au plus."
                    );
                }
                let mut body = json!({
                    "name": name,
                    "private": p.private.unwrap_or(true),
                    "auto_init": true,
                });
                if let Some(description) = p.description.as_deref().map(str::trim).filter(|d| !d.is_empty()) {
                    body["description"] = json!(description);
                }
                let path = match p.owner.as_deref().map(str::trim).filter(|o| !o.is_empty()) {
                    Some(owner) => {
                        let login = self.gh.get("/user", &[]).await?["login"]
                            .as_str()
                            .unwrap_or("")
                            .to_string();
                        if owner.eq_ignore_ascii_case(&login) {
                            "/user/repos".to_string()
                        } else {
                            format!("/orgs/{owner}/repos")
                        }
                    }
                    None => "/user/repos".to_string(),
                };
                let r = self.gh.post(&path, &body).await?;
                Ok(account_repo(&r, &self.followed()))
            }
            .await,
        )
    }

    #[tool(
        description = "Collaborateurs d'un dépôt suivi et invitations en attente : sert à l'écran « Dépôt ».",
        meta = ui_only(),
        annotations(read_only_hint = true)
    )]
    async fn list_collaborators(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let members = self
                    .gh
                    .get(
                        &format!("/repos/{repo}/collaborators"),
                        &[("per_page", "100".into())],
                    )
                    .await?;
                // Les invitations demandent les droits d'administration : liste vide sinon.
                let invitations = self
                    .gh
                    .get(
                        &format!("/repos/{repo}/invitations"),
                        &[("per_page", "100".into())],
                    )
                    .await
                    .unwrap_or(Value::Array(Vec::new()));
                // Capacités par sprint de l'équipe (état partagé), à côté de chaque collaborateur.
                let team = self
                    .load_project(&repo)
                    .await
                    .ok()
                    .flatten()
                    .map(|p| p.state.team)
                    .unwrap_or_default();
                let capacity = |login: &Value| {
                    team.iter()
                        .find(|t| login.as_str().is_some_and(|l| l.eq_ignore_ascii_case(&t.login)))
                        .and_then(|t| t.capacity)
                };
                let members: Vec<Value> = members
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|m| {
                        json!({
                            "login": m["login"],
                            "avatar_url": m["avatar_url"],
                            "role": m["role_name"],
                            "capacity": capacity(&m["login"]),
                        })
                    })
                    .collect();
                let invitations: Vec<Value> = invitations
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|i| {
                        json!({
                            "id": i["id"],
                            "login": i["invitee"]["login"],
                            "avatar_url": i["invitee"]["avatar_url"],
                            "role": i["permissions"],
                        })
                    })
                    .collect();
                Ok(json!({
                    "repo": repo,
                    "collaborators": members,
                    "invitations": invitations,
                    "team": team,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Invite un utilisateur GitHub (login) comme collaborateur d'un dépôt suivi ; GitHub lui envoie l'invitation. Sert à l'écran « Dépôt ».",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn invite_collaborator(&self, Parameters(p): Parameters<InviteParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let login = p.login.trim().trim_start_matches('@');
                if !valid_login(login) {
                    bail!("Identifiant GitHub invalide : « {login} ».");
                }
                let permission = p.permission.unwrap_or_default();
                let res = self
                    .gh
                    .put(
                        &format!("/repos/{repo}/collaborators/{login}"),
                        &json!({ "permission": permission.as_str() }),
                    )
                    .await?;
                // 201 : invitation créée ; 204 (corps vide) : déjà collaborateur.
                Ok(json!({
                    "repo": repo,
                    "login": login,
                    "invited": !res.is_null(),
                    "already_member": res.is_null(),
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Retire un collaborateur d'un dépôt suivi, ou annule son invitation en attente (`invitation_id`). Sert à l'écran « Dépôt ».",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn remove_collaborator(&self, Parameters(p): Parameters<RemoveCollaboratorParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                match (
                    p.invitation_id,
                    p.login.as_deref().map(str::trim).filter(|l| !l.is_empty()),
                ) {
                    (Some(id), _) => self.gh.delete(&format!("/repos/{repo}/invitations/{id}")).await?,
                    (None, Some(login)) if valid_login(login) => {
                        self.gh
                            .delete(&format!("/repos/{repo}/collaborators/{login}"))
                            .await?
                    }
                    _ => bail!("Indiquez le login du collaborateur ou l'invitation à annuler."),
                }
                Ok(json!({ "repo": repo, "removed": true }))
            }
            .await,
        )
    }

    /* ---------- Documents du projet ---------- */

    #[tool(
        description = "Documents du projet rangés dans le dépôt (cahier des charges, sujet, fiches de mission, données attendues, comptes-rendus…) : arborescence avec type et taille. À consulter AVANT de créer, compléter ou découper des issues, de planifier ou de proposer des issues : ces documents disent ce qui est attendu. Lire ensuite avec docs_read, ou chercher avec docs_search.",
        annotations(read_only_hint = true)
    )]
    async fn docs_list(&self, Parameters(p): Parameters<DocsListParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let folder = docs::clean_opt(p.folder.as_deref())?;
                let mut entries = docs::list(&self.gh, &repo, &branch, &root).await?;
                if !folder.is_empty() {
                    let prefix = format!("{folder}/");
                    entries.retain(|e| e.path.starts_with(&prefix));
                }
                let files = entries.iter().filter(|e| !e.folder).count();
                let outline = if entries.is_empty() {
                    "Aucun document pour l'instant.".to_string()
                } else {
                    docs::outline(&entries)
                };
                Ok(json!({
                    "repo": repo,
                    "branch": branch,
                    "dir": root,
                    "url": format!("https://github.com/{repo}/tree/{branch}/{root}"),
                    "files": files,
                    "entries": entries,
                    "outline": outline,
                    "templates": docs::TEMPLATE_FOLDERS,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Texte d'un document du projet (PDF, Word, PowerPoint, Markdown, texte, CSV, Excel), page par page : `page` donne la première page lue, `next_page` la suite s'il en reste. Les tableaux sont rendus en Markdown (200 premières lignes). Les images ne sont pas lisibles en texte.",
        annotations(read_only_hint = true)
    )]
    async fn docs_read(&self, Parameters(p): Parameters<DocsReadParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let path = docs::clean_rel(&p.path)?;
                let entries = docs::list(&self.gh, &repo, &branch, &root).await?;
                let entry = docs::find(&entries, &path)?;
                let kind = entry.kind.unwrap_or(docs::Kind::Other);
                let Some(pages) = docs::cached_pages(&self.gh, &repo, entry).await? else {
                    return Ok(json!({
                        "path": path,
                        "kind": kind,
                        "text": format!(
                            "{} ({}, {}) : contenu non lisible en texte.",
                            entry.name,
                            docs::kind_label(kind),
                            docs::human_size(entry.size)
                        ),
                        "pages": 0,
                    }));
                };
                let total = pages.len() as u32;
                let start = p.page.unwrap_or(1).clamp(1, total.max(1));
                let budget = p.max_chars.unwrap_or(docs::READ_CHARS as u32).clamp(1000, 40_000) as usize;
                let mut text = String::new();
                let mut last = start;
                for n in start..=total {
                    let page = &pages[(n - 1) as usize];
                    if !text.is_empty() && text.len() + page.len() > budget {
                        break;
                    }
                    text.push_str(&format!("--- {path}, page {n}/{total} ---\n{page}\n\n"));
                    last = n;
                }
                Ok(json!({
                    "path": path,
                    "kind": kind,
                    "pages": total,
                    "from": start,
                    "to": last,
                    "next_page": (last < total).then_some(last + 1),
                    "text": text,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Cherche des mots dans le texte de tous les documents du projet (sans casse) : chemin, page et extrait de chaque passage trouvé (40 au plus). Pratique pour retrouver une exigence, une contrainte ou une donnée attendue avant de rédiger une issue.",
        annotations(read_only_hint = true)
    )]
    async fn docs_search(&self, Parameters(p): Parameters<DocsSearchParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let needle = p.query.trim().to_lowercase();
                if needle.chars().count() < 2 {
                    bail!("Cherchez au moins deux caractères.");
                }
                let folder = docs::clean_opt(p.folder.as_deref())?;
                let prefix = format!("{folder}/");
                let entries = docs::list(&self.gh, &repo, &branch, &root).await?;
                let mut hits = Vec::new();
                let mut unreadable = Vec::new();
                for e in entries
                    .iter()
                    .filter(|e| !e.folder && (folder.is_empty() || e.path.starts_with(&prefix)))
                {
                    // Les noms de fichiers comptent aussi.
                    if e.path.to_lowercase().contains(&needle) {
                        hits.push(json!({ "path": e.path, "page": null, "excerpt": format!("(nom du fichier) {}", e.path) }));
                    }
                    let pages = match docs::cached_pages(&self.gh, &repo, e).await {
                        Ok(Some(pages)) => pages,
                        Ok(None) => continue,
                        Err(err) => {
                            unreadable.push(json!({ "path": e.path, "message": format!("{err:#}") }));
                            continue;
                        }
                    };
                    for (i, page) in pages.iter().enumerate() {
                        if let Some(excerpt) = docs::snippet(page, &needle) {
                            hits.push(json!({ "path": e.path, "page": i + 1, "excerpt": excerpt }));
                        }
                    }
                    if hits.len() >= 40 {
                        break;
                    }
                }
                hits.truncate(40);
                Ok(json!({ "query": p.query, "hits": hits, "unreadable": unreadable }))
            }
            .await,
        )
    }

    #[tool(
        description = "Dépose des fichiers dans les documents du projet (un commit sur la branche par défaut) ; un ZIP est décompressé dans un sous-dossier à son nom. Sert à l'écran « Documents ».",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn docs_upload(&self, Parameters(p): Parameters<DocsUploadParams>) -> ToolResult {
        respond(
            async {
                use base64::Engine as _;
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let folder = docs::clean_opt(p.folder.as_deref())?;
                if p.files.is_empty() {
                    bail!("Aucun fichier à déposer.");
                }
                let mut uploads = Vec::new();
                for f in p.files {
                    uploads.push(match (f.path, f.content_base64) {
                        (Some(path), _) => {
                            let meta = tokio::fs::metadata(&path)
                                .await
                                .with_context(|| format!("fichier « {path} » introuvable"))?;
                            if meta.len() as usize > docs::MAX_FILE {
                                bail!("« {path} » dépasse 100 Mo : GitHub le refuserait.");
                            }
                            let name = std::path::Path::new(&path)
                                .file_name()
                                .and_then(|n| n.to_str())
                                .ok_or_else(|| anyhow!("Nom de fichier illisible : {path}"))?
                                .to_string();
                            let content = tokio::fs::read(&path)
                                .await
                                .with_context(|| format!("lecture de « {path} »"))?;
                            docs::Upload { name, content }
                        }
                        (None, Some(data)) => {
                            let name = f
                                .name
                                .ok_or_else(|| anyhow!("`name` est requis avec `content_base64`."))?;
                            let content = base64::engine::general_purpose::STANDARD
                                .decode(data.trim())
                                .with_context(|| format!("contenu de « {name} » illisible (base64)"))?;
                            docs::Upload { name, content }
                        }
                        (None, None) => bail!("Chaque fichier demande `path` ou `content_base64`."),
                    });
                }
                let target = if folder.is_empty() {
                    root.clone()
                } else {
                    format!("{root}/{folder}")
                };
                let files = tokio::task::spawn_blocking(move || docs::expand_uploads(&target, uploads))
                    .await
                    .map_err(|e| anyhow!("décompression interrompue : {e}"))??;
                let base = format!("{root}/");
                let added: Vec<String> = files
                    .iter()
                    .map(|(path, _)| path.strip_prefix(&base).unwrap_or(path).to_string())
                    .collect();
                let message = match added.as_slice() {
                    [one] => format!("docs : ajoute {one}"),
                    _ if folder.is_empty() => format!("docs : ajoute {} documents", added.len()),
                    _ => format!("docs : ajoute {} documents dans {folder}", added.len()),
                };
                let changes = files
                    .into_iter()
                    .map(|(path, content)| docs::Change::Put { path, content })
                    .collect();
                let commit = docs::commit(&self.gh, &repo, &branch, changes, &message).await?;
                Ok(json!({ "repo": repo, "added": added, "commit": commit }))
            }
            .await,
        )
    }

    #[tool(
        description = "Crée des dossiers dans les documents du projet (un `.gitkeep` chacun, un seul commit). Sert à l'écran « Documents ».",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn docs_mkdir(&self, Parameters(p): Parameters<DocsMkdirParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let mut changes = Vec::new();
                let mut created = Vec::new();
                for path in &p.paths {
                    let path = docs::clean_rel(path)?;
                    changes.push(docs::Change::Put {
                        path: format!("{root}/{path}/{}", docs::KEEP),
                        content: Vec::new(),
                    });
                    created.push(path);
                }
                let message = match created.as_slice() {
                    [one] => format!("docs : crée le dossier {one}"),
                    _ => format!("docs : crée {} dossiers", created.len()),
                };
                docs::commit(&self.gh, &repo, &branch, changes, &message).await?;
                Ok(json!({ "repo": repo, "created": created }))
            }
            .await,
        )
    }

    #[tool(
        description = "Déplace ou renomme un document ou un dossier des documents du projet (un commit). Sert à l'écran « Documents ».",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn docs_move(&self, Parameters(p): Parameters<DocsMoveParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let from = docs::clean_rel(&p.from)?;
                let to = docs::clean_rel(&p.to)?;
                if from == to {
                    bail!("Le nouveau chemin est identique.");
                }
                if to.starts_with(&format!("{from}/")) {
                    bail!("Impossible de déplacer un dossier dans lui-même.");
                }
                let existing = self.docs_files_under(&repo, &branch, &root, &to).await?;
                if !existing.is_empty() {
                    bail!("« {to} » existe déjà.");
                }
                // Fichiers (`.gitkeep` compris) sous le chemin, ou le fichier seul.
                let files = self.docs_files_under(&repo, &branch, &root, &from).await?;
                if files.is_empty() {
                    bail!("« {from} » introuvable.");
                }
                let mut changes = Vec::new();
                for (path, sha) in files {
                    let rest = path.strip_prefix(&from).unwrap_or("");
                    changes.push(docs::Change::Copy {
                        path: format!("{root}/{to}{rest}"),
                        sha,
                    });
                    changes.push(docs::Change::Delete {
                        path: format!("{root}/{path}"),
                    });
                }
                docs::commit(
                    &self.gh,
                    &repo,
                    &branch,
                    changes,
                    &format!("docs : déplace {from} vers {to}"),
                )
                .await?;
                Ok(json!({ "repo": repo, "from": from, "to": to }))
            }
            .await,
        )
    }

    #[tool(
        description = "Supprime un document ou un dossier (avec son contenu) des documents du projet (un commit ; l'historique Git le garde). Sert à l'écran « Documents ».",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn docs_delete(&self, Parameters(p): Parameters<DocsPathParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let path = docs::clean_rel(&p.path)?;
                let files = self.docs_files_under(&repo, &branch, &root, &path).await?;
                if files.is_empty() {
                    bail!("« {path} » introuvable.");
                }
                let changes = files
                    .into_iter()
                    .map(|(p, _)| docs::Change::Delete {
                        path: format!("{root}/{p}"),
                    })
                    .collect();
                docs::commit(
                    &self.gh,
                    &repo,
                    &branch,
                    changes,
                    &format!("docs : supprime {path}"),
                )
                .await?;
                Ok(json!({ "repo": repo, "deleted": path }))
            }
            .await,
        )
    }

    #[tool(
        description = "Contenu brut d'un document par morceaux de 2 Mo (base64), pour la visionneuse de l'écran « Documents » (PDF, images, texte).",
        meta = ui_only(),
        annotations(read_only_hint = true)
    )]
    async fn docs_bytes(&self, Parameters(p): Parameters<DocsBytesParams>) -> ToolResult {
        respond(
            async {
                use base64::Engine as _;
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let path = docs::clean_rel(&p.path)?;
                let entries = docs::list(&self.gh, &repo, &branch, &root).await?;
                let entry = docs::find(&entries, &path)?;
                let bytes = docs::blob(&self.gh, &repo, &entry.sha).await?;
                let offset = (p.offset.unwrap_or(0) as usize).min(bytes.len());
                let end = (offset + docs::CHUNK).min(bytes.len());
                Ok(json!({
                    "path": path,
                    "mime": docs::mime_of(&path),
                    "size": bytes.len(),
                    "offset": offset,
                    "next": (end < bytes.len()).then_some(end),
                    "data": base64::engine::general_purpose::STANDARD.encode(&bytes[offset..end]),
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Tableau d'un CSV ou d'une feuille Excel (1000 premières lignes), pour la visionneuse de l'écran « Documents ».",
        meta = ui_only(),
        annotations(read_only_hint = true)
    )]
    async fn docs_table(&self, Parameters(p): Parameters<DocsTableParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let path = docs::clean_rel(&p.path)?;
                let entries = docs::list(&self.gh, &repo, &branch, &root).await?;
                let entry = docs::find(&entries, &path)?;
                let bytes = docs::blob(&self.gh, &repo, &entry.sha).await?;
                let kind = docs::kind_of(&path);
                let sheet = p.sheet.clone();
                let table = tokio::task::spawn_blocking(move || match kind {
                    docs::Kind::Csv => docs::csv_table(&bytes, 1000),
                    docs::Kind::Excel => docs::excel_table(&bytes, sheet.as_deref(), 1000),
                    _ => Err(anyhow!("Ni CSV ni classeur Excel.")),
                })
                .await
                .map_err(|e| anyhow!("lecture interrompue : {e}"))??;
                Ok(serde_json::to_value(table)?)
            }
            .await,
        )
    }

    #[tool(
        description = "Dépôt GitHub suivi : nom complet, branche par défaut, visibilité, URL, préfixe de tag et, si les sprints automatiques sont démarrés, la branche de release du sprint en cours (`sprints.release_branch`). À lire avant de créer une branche ou une PR.",
        annotations(read_only_hint = true)
    )]
    async fn get_repository(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let r = self.gh.get(&format!("/repos/{repo}"), &[]).await?;
                let settings = self.settings();
                // Sprints automatiques : la branche de release du sprint en cours est la base des
                // branches d'issue et de leurs PR.
                let project = self.load_project(&repo).await.ok().flatten();
                let sprints = match &project {
                    Some(p) => json!({
                        "started": p.state.started(),
                        "status": p.state.status,
                        "duration_days": p.state.duration_days,
                        "current_version": p.state.current().map(|c| c.version.clone()),
                        "release_branch": p.state.current().map(|c| c.branch()),
                        "due_on": p.state.current().map(|c| c.due_on.clone()),
                    }),
                    None => Value::Null,
                };
                // Durée réelle des sprints : celle de l'issue d'état une fois démarrés (N07), le
                // réglage du plugin sinon.
                let length = sprint_length(project.as_ref(), &settings);
                Ok(json!({
                    "sprints": sprints,
                    "repo": repo,
                    "full_name": r["full_name"],
                    "default_branch": r["default_branch"],
                    "private": r["private"],
                    "url": r["html_url"],
                    "open_issues": r["open_issues_count"],
                    "tag_prefix": settings.tag_prefix,
                    "sprint_length_days": length,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Liste les issues (sans les pull requests), triées par dernière mise à jour. Avec `repo` : ce dépôt ; sans `repo` : tous les dépôts suivis, chaque issue portant son champ `repo`. Chaque issue porte son type (label type/*), son état (todo, doing, review, done), son estimation et sa version (milestone).",
        annotations(read_only_hint = true)
    )]
    async fn list_issues(&self, Parameters(p): Parameters<ListIssuesParams>) -> ToolResult {
        respond(self.do_list_issues(p).await)
    }

    #[tool(
        description = "Lit une issue d'un dépôt suivi : titre, description markdown, labels, version, assignés et commentaires.",
        annotations(read_only_hint = true)
    )]
    async fn get_issue(&self, Parameters(p): Parameters<GetIssueParams>) -> ToolResult {
        respond(self.do_get_issue(p).await)
    }

    #[tool(
        description = "Crée une issue dans un dépôt suivi. Le type et l'état deviennent des labels type/* et status/* ; la version est le titre d'un milestone existant.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn create_issue(&self, Parameters(p): Parameters<CreateIssueParams>) -> ToolResult {
        respond(self.do_create_issue(p).await)
    }

    #[tool(
        description = "Modifie une issue d'un dépôt suivi : titre, description, état ouvert/fermé, état d'avancement (status), labels (remplacer, ajouter, retirer), version, assignés.",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn update_issue(&self, Parameters(p): Parameters<UpdateIssueParams>) -> ToolResult {
        respond(self.do_update_issue(p).await)
    }

    #[tool(
        description = "Ajoute un commentaire markdown à une issue ou à une pull request d'un dépôt suivi.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn add_comment(&self, Parameters(p): Parameters<AddCommentParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                if p.body.trim().is_empty() {
                    bail!("Commentaire vide.");
                }
                let c = self
                    .gh
                    .post(
                        &format!("/repos/{repo}/issues/{}/comments", p.number),
                        &json!({ "body": p.body }),
                    )
                    .await?;
                Ok(json!({ "repo": repo, "id": c["id"], "url": c["html_url"] }))
            }
            .await,
        )
    }

    #[tool(
        description = "Liste les versions (milestones) d'un dépôt suivi : un milestone daté est un sprint, un milestone sans date un palier de roadmap. La description d'un palier liste ses thèmes.",
        annotations(read_only_hint = true)
    )]
    async fn list_milestones(&self, Parameters(p): Parameters<ListMilestonesParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let versions: Vec<model::Version> = self
                    .milestones(&repo, p.state.as_str())
                    .await?
                    .iter()
                    .map(model::version_from)
                    .collect();
                Ok(json!({ "repo": repo, "versions": versions }))
            }
            .await,
        )
    }

    #[tool(
        description = "Crée une version (milestone) dans un dépôt suivi. Avec une échéance (AAAA-MM-JJ), c'est un sprint ; sans date, un palier de roadmap. La description peut commencer par « # Nom » et lister les thèmes (« - Thème »).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn create_milestone(&self, Parameters(p): Parameters<MilestoneParams>) -> ToolResult {
        respond(self.do_create_milestone(p).await)
    }

    #[tool(
        description = "Modifie une version (milestone) désignée par son titre : nouveau titre, description, échéance (chaîne vide pour la retirer), ou state « closed » pour la clore (« open » pour la rouvrir).",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn update_milestone(&self, Parameters(p): Parameters<UpdateMilestoneParams>) -> ToolResult {
        respond(self.do_update_milestone(p).await)
    }

    #[tool(
        description = "Liste les pull requests (ouvertes par défaut ; closed = 30 dernières fusionnées ou fermées) avec l'état des checks (CI), des revues, la branche, la version et les issues fermées. Avec `repo` : ce dépôt ; sans `repo` : tous les dépôts suivis, chaque PR portant son champ `repo`.",
        annotations(read_only_hint = true)
    )]
    async fn list_pull_requests(&self, Parameters(p): Parameters<ListPullRequestsParams>) -> ToolResult {
        respond(self.do_list_pull_requests(p).await)
    }

    #[tool(
        description = "Lit une pull request d'un dépôt suivi : description, branches, checks du dernier commit, revues, fichiers modifiés (sans les patchs : lire le code dans un worktree).",
        annotations(read_only_hint = true)
    )]
    async fn get_pull_request(&self, Parameters(p): Parameters<NumberParams>) -> ToolResult {
        respond(self.do_get_pull_request(p).await)
    }

    #[tool(
        description = "Ouvre une pull request (brouillon par défaut) depuis une branche déjà poussée vers la branche par défaut (ou `base`, la branche de release du sprint pour une issue). Refuse la branche par défaut comme source et, comme base, la branche d'une autre PR ouverte (PR empilée).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn create_pull_request(&self, Parameters(p): Parameters<CreatePullRequestParams>) -> ToolResult {
        respond(self.do_create_pull_request(p).await)
    }

    #[tool(
        description = "Modifie une pull request ouverte : `base` (repointer vers la branche de release du sprint ou la branche par défaut, par exemple quand sa base est la branche d'une autre PR), `title`, `body`. Refuse la branche d'une autre PR comme base.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn update_pull_request(&self, Parameters(p): Parameters<UpdatePullRequestParams>) -> ToolResult {
        respond(self.do_update_pull_request(p).await)
    }

    #[tool(
        description = "Sort une pull request du brouillon : elle devient prête pour la revue.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn mark_pull_request_ready(&self, Parameters(p): Parameters<NumberParams>) -> ToolResult {
        respond(self.do_mark_ready(p).await)
    }

    #[tool(
        description = "Diff d'une pull request (patchs par fichier) pour la relire : tous les fichiers tronqués à 60 000 caractères, ou un seul avec `file`. Pour le contexte complet, lire le code dans un worktree.",
        annotations(read_only_hint = true)
    )]
    async fn get_pull_request_diff(&self, Parameters(p): Parameters<DiffParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let files = self
                    .gh
                    .get(
                        &format!("/repos/{repo}/pulls/{}/files", p.number),
                        &[("per_page", "100".into())],
                    )
                    .await?;
                let files = files.as_array().cloned().unwrap_or_default();
                let (diff, skipped) = pulls::diff_text(&files, p.file.as_deref(), 60_000);
                Ok(json!({ "repo": repo, "number": p.number, "files": files.len(), "diff": diff, "not_shown": skipped }))
            }
            .await,
        )
    }

    #[tool(
        description = "Publie une revue sur une pull request : APPROVE, REQUEST_CHANGES ou COMMENT, avec une synthèse et des remarques sur des lignes (`comments` : path, line côté nouvelle version, body). GitHub refuse d'approuver sa propre PR : la revue est alors publiée en commentaire et la réponse le signale.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn review_pull_request(&self, Parameters(p): Parameters<ReviewParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                if p.body.trim().is_empty() {
                    bail!("Revue sans synthèse : résumez votre avis dans `body`.");
                }
                let event = match p.event {
                    ReviewEvent::Approve => "APPROVE",
                    ReviewEvent::RequestChanges => "REQUEST_CHANGES",
                    ReviewEvent::Comment => "COMMENT",
                };
                let comments: Vec<Value> = p
                    .comments
                    .iter()
                    .map(|c| json!({ "path": c.path, "line": c.line, "side": "RIGHT", "body": c.body }))
                    .collect();
                let send = |event: &str, body: &str| {
                    json!({ "event": event, "body": body, "comments": comments })
                };
                let path = format!("/repos/{repo}/pulls/{}/reviews", p.number);
                let (review, posted, note) = match self.gh.post(&path, &send(event, &p.body)).await {
                    Ok(r) => (r, event, None),
                    // Sa propre PR : ni approbation ni demande de changements possibles.
                    Err(e) if event != "COMMENT" && e.to_string().contains("your own pull request") => {
                        let verdict = if event == "APPROVE" { "✅ Approuvée" } else { "✋ Changements demandés" };
                        let body = format!("**{verdict}** (revue de l'IA ; GitHub n'accepte pas ce verdict sur une PR du même compte)\n\n{}", p.body);
                        let r = self.gh.post(&path, &send("COMMENT", &body)).await?;
                        (r, "COMMENT", Some("PR du même compte GitHub : verdict publié en commentaire."))
                    }
                    Err(e) => return Err(e),
                };
                Ok(json!({
                    "repo": repo, "number": p.number, "event": posted, "note": note,
                    "url": review["html_url"], "comments": p.comments.len(),
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Fusionne une pull request prête (sortie du brouillon, sans conflit) avec la méthode `method` (squash, merge ou rebase ; absente : réglage du plugin, squash par défaut). Ferme ensuite comme terminées les issues `close_issues` et celles que la PR déclare fermer (« Ferme #12 »), label `status/*` retiré ; `delete_branch` supprime la branche source (jamais la branche par défaut, une branche `release/*` ou celle d'un fork). Jamais sans accord explicite de l'utilisateur.",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = false)
    )]
    async fn merge_pull_request(&self, Parameters(p): Parameters<MergeParams>) -> ToolResult {
        respond(self.do_merge(p).await)
    }

    #[tool(
        description = "Liste les releases d'un dépôt suivi (publiées et brouillons) : tag, version, état, date, lien.",
        annotations(read_only_hint = true)
    )]
    async fn list_releases(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let prefix = self.settings().tag_prefix;
                let releases: Vec<model::Release> = self
                    .releases(&repo)
                    .await?
                    .iter()
                    .map(|r| model::release_from(r, &prefix, false))
                    .collect();
                Ok(json!({ "repo": repo, "tag_prefix": prefix, "releases": releases }))
            }
            .await,
        )
    }

    #[tool(
        description = "Crée la release d'une version avec ses notes markdown, en brouillon par défaut (jamais publiée sans accord). Le tag est le préfixe réglé suivi de la version (v0.1.2) ; GitHub le crée sur `target` (ou la branche par défaut) s'il n'existe pas.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn create_release(&self, Parameters(p): Parameters<CreateReleaseParams>) -> ToolResult {
        respond(self.do_create_release(p).await)
    }

    #[tool(
        description = "Résumé du sprint en cours (sprints automatiques : leur état, durée, capacité, rythme, sprints terminés et livraison ; sinon le milestone daté ouvert le plus proche) ou d'une version donnée : issues par état, burndown jour par jour, rythme, retard sur la droite idéale. Tant que les sprints automatiques ne sont pas démarrés (`started: false`, `project: null`), `start_defaults` donne la durée, la capacité et la version proposées pour `project_start`.",
        annotations(read_only_hint = true)
    )]
    async fn sprint_summary(&self, Parameters(p): Parameters<SprintSummaryParams>) -> ToolResult {
        respond(self.do_sprint_summary(p).await)
    }

    #[tool(
        description = "Démarre les sprints automatiques d'un dépôt : crée l'issue d'état partagée (label cadence/sprints) ou reprend celle des jalons, le premier sprint (milestone daté + branche release/<version>) et le remplit par priorité dans la limite de la capacité. Seulement à la demande explicite de l'utilisateur (durée et capacité confirmées).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn project_start(&self, Parameters(p): Parameters<ProjectStartParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let project = self
                    .start_project(&repo, p.duration_days, p.capacity, p.first_version)
                    .await?;
                Ok(json!({ "repo": repo, "project": project_view(&project) }))
            }
            .await,
        )
    }

    #[tool(
        description = "Met en pause les sprints automatiques : plus de remplissage ni de clôture ; à la reprise, l'échéance du sprint en cours est repoussée de la durée de la pause. Seulement à la demande de l'utilisateur.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn project_pause(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let project = self.pause_project(&repo, true).await?;
                Ok(json!({ "repo": repo, "project": project_view(&project) }))
            }
            .await,
        )
    }

    #[tool(
        description = "Reprend les sprints automatiques mis en pause (échéance du sprint en cours repoussée de la durée de la pause).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn project_resume(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let project = self.pause_project(&repo, false).await?;
                Ok(json!({ "repo": repo, "project": project_view(&project) }))
            }
            .await,
        )
    }

    #[tool(
        description = "Change la durée des sprints automatiques (en jours : 14 = 2 semaines). `apply: next` (défaut) : à partir du sprint suivant, le sprint en cours ne change pas. `apply: current` : aussi le sprint en cours, dont l'échéance (milestone GitHub) est recalculée et la portée ajustée à la nouvelle capacité (issues ajoutées dans l'ordre de la roadmap puis par priorité, ou issues « à faire » les moins urgentes retirées). Seulement à la demande de l'utilisateur, `current` après sa confirmation explicite.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn project_set_duration(&self, Parameters(p): Parameters<ProjectDurationParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let project = self
                    .set_duration(&repo, p.duration_days, p.apply == DurationApply::Current)
                    .await?;
                Ok(json!({ "repo": repo, "project": project_view(&project) }))
            }
            .await,
        )
    }

    #[tool(
        description = "Clôt le sprint automatique en cours avant son échéance, comme à l'échéance : story points relevés, issues ouvertes et PR reportées au sprint suivant (qui commence aujourd'hui), milestone fermé, branche de release fusionnée dans la branche par défaut quand la CI est verte. Seulement après confirmation explicite de l'utilisateur.",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = false)
    )]
    async fn project_close_sprint(&self, Parameters(p): Parameters<CloseSprintParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let closed = self
                    .load_project(&repo)
                    .await?
                    .and_then(|p| p.state.current().map(|c| c.version.clone()));
                let project = self
                    .close_sprint_now(&repo, p.version.as_deref(), &p.to_backlog)
                    .await?;
                Ok(json!({ "repo": repo, "closed": closed, "project": project_view(&project) }))
            }
            .await,
        )
    }

    #[tool(
        description = "Fusionne maintenant la branche de release d'un sprint terminé dans la branche par défaut (PR de release), sans attendre qu'une CI s'annonce — pour un dépôt sans CI. Refuse une CI en échec ou en cours et un conflit ; tague ensuite la version. Seulement à la demande de l'utilisateur.",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = false)
    )]
    async fn project_ship_release(&self, Parameters(p): Parameters<ShipReleaseParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let project = self.ship_release_now(&repo, p.version.trim()).await?;
                let release = project
                    .state
                    .sprints
                    .iter()
                    .find(|s| s.version == p.version.trim())
                    .and_then(|s| s.release.clone());
                Ok(json!({ "repo": repo, "release": release, "project": project_view(&project) }))
            }
            .await,
        )
    }

    #[tool(
        description = "Ajoute des issues ouvertes au sprint automatique en cours (`add` : elles prennent sa version) ou les en retire (`remove` : elles repartent au carnet, sans version). Rend les issues ajoutées, retirées et celles laissées de côté (fermée, introuvable, déjà à sa place).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn sprint_issues(&self, Parameters(p): Parameters<SprintIssuesParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                if p.add.is_empty() && p.remove.is_empty() {
                    bail!("Rien à modifier : précisez `add` ou `remove`.");
                }
                if let Some(n) = p.add.iter().find(|n| p.remove.contains(n)) {
                    bail!("L'issue #{n} est à la fois à ajouter et à retirer.");
                }
                self.move_sprint_issues(&repo, &p.add, &p.remove).await
            }
            .await,
        )
    }

    #[tool(
        description = "Carnet du sprint : issues ouvertes sans version, dans l'ordre où les sprints les prennent (jalons de la roadmap dans leur ordre, puis priorité, puis numéro), chacune avec son jalon et son poids en story points (3 sans estimation).",
        annotations(read_only_hint = true)
    )]
    async fn sprint_backlog(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                self.read_backlog(&repo).await
            }
            .await,
        )
    }

    #[tool(
        description = "Roadmap d'un dépôt : jalons (nom, objectif, issues, avancement, sprints concernés, date de fin estimée au rythme moyen avec une fourchette au plus tôt / au plus tard), sprints terminés, en cours et prévus, issues ouvertes sans jalon, fin estimée de tout le travail ouvert. Les dates se précisent à chaque sprint.",
        annotations(read_only_hint = true)
    )]
    async fn roadmap(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                self.build_roadmap(&repo).await
            }
            .await,
        )
    }

    #[tool(
        description = "Crée ou modifie un jalon de la roadmap (nom clair, objectif, rang). Un jalon regroupe des issues réalisées en un ou plusieurs sprints ; il sert à l'affichage de la roadmap (ni branche ni milestone).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn jalon_save(&self, Parameters(p): Parameters<JalonSaveParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let name = p.name.trim().to_string();
                if name.is_empty() || name.chars().count() > 80 {
                    bail!("Nom de jalon vide ou trop long (80 caractères au plus).");
                }
                let mut saved = String::new();
                let project = self
                    .edit_state(&repo, |state| {
                        let index = match p.id.as_deref().map(str::trim).filter(|i| !i.is_empty()) {
                            Some(id) => state
                                .jalons
                                .iter()
                                .position(|j| j.id == id)
                                .ok_or_else(|| anyhow!("Jalon « {id} » introuvable."))?,
                            None => {
                                let id = state.new_jalon_id(&name);
                                state.jalons.push(projet::Jalon {
                                    id,
                                    name: name.clone(),
                                    description: String::new(),
                                    issues: vec![],
                                });
                                state.jalons.len() - 1
                            }
                        };
                        let mut jalon = state.jalons.remove(index);
                        jalon.name = name.clone();
                        if let Some(d) = &p.description {
                            jalon.description = d.trim().to_string();
                        }
                        saved = jalon.id.clone();
                        let at = p
                            .position
                            .map(|n| n as usize)
                            .unwrap_or(index)
                            .min(state.jalons.len());
                        state.jalons.insert(at, jalon);
                        Ok(())
                    })
                    .await?;
                Ok(json!({ "repo": repo, "id": saved, "jalons": project.state.jalons }))
            }
            .await,
        )
    }

    #[tool(
        description = "Supprime un jalon de la roadmap (ses issues restent, sans jalon).",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn jalon_delete(&self, Parameters(p): Parameters<JalonParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let project = self
                    .edit_state(&repo, |state| {
                        let before = state.jalons.len();
                        state.jalons.retain(|j| j.id != p.id);
                        if state.jalons.len() == before {
                            bail!("Jalon « {} » introuvable.", p.id);
                        }
                        Ok(())
                    })
                    .await?;
                Ok(json!({ "repo": repo, "jalons": project.state.jalons }))
            }
            .await,
        )
    }

    #[tool(
        description = "Catégories d'issues du dépôt, sur deux niveaux : domaines (Développement, Qualité et tests, Études et cadrage, Échanges client, Documentation, Gestion de projet, Design et UX, Livraison et exploitation, plus ceux ajoutés par l'équipe) et leurs catégories. L'identifiant d'une catégorie se passe en `category` à create_issue / update_issue. Un domaine à `pipeline` (Échanges client, Documentation) donne des étapes (`stage` d'update_issue, historisées en commentaire). Les éléments `hidden` ne sont plus à proposer. `config` : la personnalisation du dépôt, à modifier puis renvoyer à save_categories.",
        annotations(read_only_hint = true)
    )]
    async fn list_categories(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let config = self
                    .load_project(&repo)
                    .await?
                    .map(|p| p.state.categories)
                    .unwrap_or_default();
                Ok(json!({ "repo": repo, "domains": categories::resolve(&config), "config": config }))
            }
            .await,
        )
    }

    #[tool(
        description = "Enregistre la personnalisation des catégories d'un dépôt (remplace l'existante) : domaines ajoutés (couleur #rrggbb, catégories, pipeline facultatif), catégories ajoutées à un domaine existant, identifiants par défaut masqués. Partir du `config` de list_categories. Identifiants : minuscules, chiffres et tirets, uniques tous domaines confondus.",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn save_categories(&self, Parameters(p): Parameters<SaveCategoriesParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let config = categories::validate(p.config)?;
                let project = self
                    .edit_state(&repo, |state| {
                        state.categories = config;
                        Ok(())
                    })
                    .await?;
                let config = project.state.categories;
                Ok(json!({ "repo": repo, "domains": categories::resolve(&config), "config": config }))
            }
            .await,
        )
    }

    #[tool(
        description = "Designs du projet (Claude Design) : nom, lien claude.ai, état (pending = lien seulement, imported = fichiers dans le dépôt sous `path`), branche, fichier d'entrée. À consulter quand l'utilisateur parle d'un design ou d'un écran à réaliser.",
        annotations(read_only_hint = true)
    )]
    async fn list_designs(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let designs = self
                    .load_project(&repo)
                    .await?
                    .map(|p| p.state.designs)
                    .unwrap_or_default();
                Ok(json!({ "repo": repo, "designs": designs }))
            }
            .await,
        )
    }

    #[tool(
        description = "Lit un design importé : liste de ses fichiers dans le dépôt et contenu d'un fichier (le fichier d'entrée par défaut, tronqué à 60 000 caractères : lire le reste dans un worktree, sous `path`).",
        annotations(read_only_hint = true)
    )]
    async fn get_design(&self, Parameters(p): Parameters<GetDesignParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let mut out = self
                    .read_design(&repo, &p.id, p.file.as_deref(), p.inline)
                    .await?;
                out["repo"] = json!(repo);
                Ok(out)
            }
            .await,
        )
    }

    #[tool(
        description = "Ajoute un design au projet à partir de son lien claude.ai (état « pending » : fichiers à importer ensuite, comme le fait le skill « Importer un design »). Rend son identifiant.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn design_add(&self, Parameters(p): Parameters<DesignAddParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let name = p.name.trim().to_string();
                let url = p.url.trim().to_string();
                if name.is_empty() || name.chars().count() > 80 {
                    bail!("Nom de design vide ou trop long (80 caractères au plus).");
                }
                if !url.starts_with("https://claude.ai/") {
                    bail!("Lien invalide : collez le lien claude.ai du design (https://claude.ai/…).");
                }
                let mut id = String::new();
                let project = self
                    .edit_state(&repo, |state| {
                        id = state.new_design_id(&name);
                        state.designs.push(projet::Design {
                            id: id.clone(),
                            name: name.clone(),
                            url: url.clone(),
                            status: projet::DesignStatus::Pending,
                            description: p.description.unwrap_or_default().trim().to_string(),
                            path: None,
                            branch: None,
                            entry: None,
                            added_on: sprint::today(),
                            imported_on: None,
                        });
                        Ok(())
                    })
                    .await?;
                Ok(json!({ "repo": repo, "id": id, "designs": project.state.designs }))
            }
            .await,
        )
    }

    #[tool(
        description = "Met à jour un design : nom, description, et après import (fichiers commités et poussés) `imported: true` avec la branche (`ref`), le dossier (`path`) et le fichier d'entrée (`entry`).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn design_update(&self, Parameters(p): Parameters<DesignUpdateParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let project = self
                    .edit_state(&repo, |state| {
                        let d = state
                            .designs
                            .iter_mut()
                            .find(|d| d.id == p.id)
                            .ok_or_else(|| anyhow!("Design « {} » introuvable.", p.id))?;
                        if let Some(n) = p.name.as_deref().map(str::trim).filter(|n| !n.is_empty()) {
                            d.name = n.to_string();
                        }
                        if let Some(desc) = &p.description {
                            d.description = desc.trim().to_string();
                        }
                        if let Some(b) = p.branch.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
                            d.branch = Some(b.to_string());
                        }
                        if let Some(path) = p
                            .path
                            .as_deref()
                            .map(|x| x.trim().trim_matches('/'))
                            .filter(|x| !x.is_empty())
                        {
                            if path.contains("..") {
                                bail!("Dossier invalide : « {path} ».");
                            }
                            d.path = Some(path.to_string());
                        }
                        if let Some(e) = p.entry.as_deref().map(str::trim).filter(|e| !e.is_empty()) {
                            d.entry = Some(e.to_string());
                        }
                        match p.imported {
                            Some(true) => {
                                d.status = projet::DesignStatus::Imported;
                                d.imported_on = Some(sprint::today());
                                d.path.get_or_insert_with(|| format!("design/{}", d.id));
                            }
                            Some(false) => d.status = projet::DesignStatus::Pending,
                            None => {}
                        }
                        Ok(())
                    })
                    .await?;
                let design = project.state.design(&p.id).cloned();
                Ok(json!({ "repo": repo, "design": design }))
            }
            .await,
        )
    }

    #[tool(
        description = "Retire un design du projet (ses fichiers restent dans le dépôt).",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn design_delete(&self, Parameters(p): Parameters<DesignParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let project = self
                    .edit_state(&repo, |state| {
                        let before = state.designs.len();
                        state.designs.retain(|d| d.id != p.id);
                        if state.designs.len() == before {
                            bail!("Design « {} » introuvable.", p.id);
                        }
                        Ok(())
                    })
                    .await?;
                Ok(json!({ "repo": repo, "designs": project.state.designs }))
            }
            .await,
        )
    }

    #[tool(
        description = "Planning (Gantt) du dépôt : personnes, phases (étude, développement, recette…), tâches avec dates, personnes affectées, dépendances, avancement, jalons-dates. Rend aussi `revision`, à repasser à planning_save.",
        annotations(read_only_hint = true)
    )]
    async fn planning_get(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let (planning, url) = self.load_planning(&repo).await?;
                Ok(json!({ "repo": repo, "revision": planning.revision, "planning": planning, "url": url, "today": sprint::today() }))
            }
            .await,
        )
    }

    #[tool(
        description = "Enregistre le planning (Gantt) complet du dépôt, qui remplace le précédent. Vérifie dates (AAAA-MM-JJ, fin ≥ début), personnes, dépendances (sans boucle) ; refuse si `base_revision` n'est plus la révision courante. Un skill ne l'appelle qu'après accord explicite de l'utilisateur sur le planning proposé.",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = false)
    )]
    async fn planning_save(&self, Parameters(p): Parameters<PlanningSaveParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let planning = self.save_planning(&repo, p.planning, p.base_revision).await?;
                Ok(json!({ "repo": repo, "revision": planning.revision, "planning": planning }))
            }
            .await,
        )
    }

    #[tool(
        description = "Architecture du projet, à suivre en codant : services (proxy, front, back, base…) et leurs liens, puis pour chaque service ses couches (controller, service, DTO, repository…), les couches que chacune peut utiliser, ses règles et conventions. Lue dans `architecture/architecture.json` (branche de la PR d'architecture ouverte, sinon la base) ; aussi lisible en Markdown dans `architecture/ARCHITECTURE.md` du worktree.",
        annotations(read_only_hint = true)
    )]
    async fn architecture_get(&self, Parameters(p): Parameters<RepoParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let (architecture, source) = self.load_architecture(&repo).await?;
                let markdown = architecture.as_ref().map(|a| crate::architecture::render_markdown(a, &repo));
                Ok(json!({ "repo": repo, "architecture": architecture, "source": source, "markdown": markdown }))
            }
            .await,
        )
    }

    #[tool(
        description = "Modèles d'architecture prêts à appliquer : systèmes complets (web classique, API + cache + tâches, microservices) et intérieurs de service (API REST en couches, hexagonale, NestJS, Spring Boot, Express, FastAPI, Django, React par fonctionnalités, Next.js, Tauri).",
        annotations(read_only_hint = true)
    )]
    async fn architecture_templates(&self, Parameters(_): Parameters<Empty>) -> ToolResult {
        respond(Ok(json!({ "templates": crate::architecture::templates() })))
    }

    #[tool(
        description = "Enregistre l'architecture complète du dépôt : commit de architecture/architecture.json et du ARCHITECTURE.md généré sur une branche archi/… et pull request (réutilisée tant qu'elle est ouverte). Vérifie identifiants, natures de service, liens et couches. Une IA ne l'appelle qu'après accord explicite de l'utilisateur.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn architecture_save(&self, Parameters(p): Parameters<ArchitectureSaveParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                crate::architecture::validate(&p.architecture)?;
                let source = self.save_architecture(&repo, &p.architecture, &p.message).await?;
                Ok(json!({ "repo": repo, "source": source, "architecture": p.architecture }))
            }
            .await,
        )
    }

    #[tool(
        description = "Range des issues dans un jalon (une issue n'appartient qu'à un jalon : elle quitte le précédent) ou les en retire.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn jalon_issues(&self, Parameters(p): Parameters<JalonIssuesParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                if p.add.is_empty() && p.remove.is_empty() {
                    bail!("Rien à modifier : précisez `add` ou `remove`.");
                }
                let project = self
                    .edit_state(&repo, |state| state.assign(&p.id, &p.add, &p.remove))
                    .await?;
                Ok(json!({ "repo": repo, "jalons": project.state.jalons }))
            }
            .await,
        )
    }

    #[tool(
        description = "Écrit un document texte (Markdown, CSV…) dans les documents du projet (dossier `documents_dir` du dépôt) : crée le fichier ou le remplace, en un commit sur la branche par défaut. Sert aux bilans de sprint, rapports d'avancement (COPIL) et comptes rendus rédigés avec l'utilisateur ; à n'utiliser qu'après son accord sur le contenu.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn docs_write(&self, Parameters(p): Parameters<DocsWriteParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let path = docs::clean_rel(&p.path)?;
                if p.content.trim().is_empty() {
                    bail!("Contenu vide : rien à écrire.");
                }
                let message = p
                    .message
                    .map(|m| m.trim().to_string())
                    .filter(|m| !m.is_empty())
                    .unwrap_or_else(|| format!("docs : écrit {path}"));
                let changes = vec![docs::Change::Put {
                    path: format!("{root}/{path}"),
                    content: p.content.into_bytes(),
                }];
                let commit = docs::commit(&self.gh, &repo, &branch, changes, &message).await?;
                Ok(json!({ "repo": repo, "path": path, "commit": commit }))
            }
            .await,
        )
    }

    #[tool(
        description = "Âge de l'étape des issues ouvertes des domaines à pipeline (échanges client, documentation) : depuis quand chacune est à son étape et, pour une étape d'attente (envoyé, en attente de réponse, relancé, en relecture), si le délai de relance (`relance_days`, 5 jours par défaut) est dépassé (`overdue`). Les plus anciennes d'abord.",
        annotations(read_only_hint = true)
    )]
    async fn stage_ages(&self, Parameters(p): Parameters<StageAgesParams>) -> ToolResult {
        respond(self.do_stage_ages(p).await)
    }

    #[tool(
        description = "Enregistre l'équipe du projet : login GitHub et capacité de chacun par sprint en story points. L'écran Sprint compare la charge assignée à ces capacités. La liste remplace la précédente.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn team_save(&self, Parameters(p): Parameters<TeamSaveParams>) -> ToolResult {
        respond(self.do_team_save(p).await)
    }

    #[tool(
        description = "Ce qui a changé sur le dépôt depuis une date (dernière visite) : issues fermées et créées, réponses du client reçues, PR fusionnées, PR à la CI rouge ou en attente de revue, releases livrées.",
        annotations(read_only_hint = true)
    )]
    async fn whats_new(&self, Parameters(p): Parameters<WhatsNewParams>) -> ToolResult {
        respond(self.do_whats_new(p).await)
    }
}

#[tool_handler]
impl ServerHandler for GestionProjet {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new(
                env!("CARGO_PKG_NAME"),
                env!("CARGO_PKG_VERSION"),
            ))
            .with_instructions(
                "Outils GitHub du plugin Cadence « Gestion de projet » : issues, versions (milestones), \
                 commentaires, pull requests et releases du dépôt actif. Chaque outil prend `repo` \
                 (owner/name). Conventions : labels type/*, status/*, sp/* (story points), priority/*, \
                 cat/* (catégorie), etape/* (étape d'un pipeline) ; un milestone daté est un sprint, sans \
                 date un palier. Relations natives de GitHub : `parent` (sous-issue) et `blocked_by` \
                 (dépendances) dans create_issue / update_issue. Sprints automatiques : chaque sprint a sa \
                 branche release/<version>, base des branches d'issue (voir get_repository). Roadmap : \
                 jalons (roadmap, jalon_save, jalon_issues), dates de fin estimées au rythme réel. Suivi : \
                 stage_ages (relances dues), whats_new (nouveautés), docs_write (bilans et rapports, après \
                 accord). Pour lire ou modifier le code, obtenir d'abord un worktree avec cadence__repo_checkout.",
            )
    }

    /// Appel d'outil (routeur des `#[tool]`), puis, après une écriture réussie sur un dépôt,
    /// l'événement `sync.updated` (`{ repo, tool }`) pour les écrans du plugin : l'écran Sprint se
    /// met à jour quand l'IA passe une issue en revue ou fusionne une PR (N09).
    async fn call_tool(
        &self,
        request: rmcp::model::CallToolRequestParams,
        context: rmcp::service::RequestContext<RoleServer>,
    ) -> Result<rmcp::model::CallToolResponse, McpError> {
        let tool = request.name.to_string();
        let repo = request
            .arguments
            .as_ref()
            .and_then(|a| a.get("repo"))
            .and_then(Value::as_str)
            .map(str::to_string);
        let peer = context.peer.clone();
        self.remember_peer(&peer);
        let tcc = rmcp::handler::server::tool::ToolCallContext::new(self, request, context);
        let response = self.tool_router.call(tcc).await?;
        let ok = match &response {
            rmcp::model::CallToolResponse::Complete(r) => r.is_error != Some(true),
            _ => false,
        };
        if ok
            && WRITE_TOOLS.contains(&tool.as_str())
            && let Some(repo) = repo.and_then(|r| self.repo(&r).ok())
        {
            let params = json!({ "event": SYNC_EVENT, "data": { "repo": repo, "tool": tool } });
            let notification = rmcp::model::ServerNotification::CustomNotification(CustomNotification::new(
                EVENT_NOTIFICATION,
                Some(params),
            ));
            if let Err(err) = peer.send_notification(notification).await {
                tracing::debug!(tool, "événement {SYNC_EVENT} non envoyé : {err}");
            }
        }
        Ok(response)
    }

    fn on_initialized(
        &self,
        context: NotificationContext<RoleServer>,
    ) -> impl Future<Output = ()> + Send + '_ {
        self.remember_peer(&context.peer);
        std::future::ready(())
    }

    fn on_custom_notification(
        &self,
        notification: CustomNotification,
        _context: NotificationContext<RoleServer>,
    ) -> impl Future<Output = ()> + Send + '_ {
        if !self.apply_notification(&notification.method, notification.params.as_ref()) {
            tracing::debug!(method = %notification.method, "notification ignorée");
        }
        std::future::ready(())
    }
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_documents;
#[cfg(test)]
mod tests_events;
