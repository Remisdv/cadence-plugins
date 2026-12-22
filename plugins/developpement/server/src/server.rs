//! Outils MCP du plugin Développement.
//!
//! - Espaces de travail (écran) : `espaces_list`, `espace_add`, `espace_archive`, `espace_remove`.
//!   Les conversations d'un espace sont celles du groupe `ws:<repo>:<issue>` côté Cadence.
//! - Revues (IA et écran) : `revue_get`, `revue_nouvelle`, `revue_passe`, `revue_resolutions` ;
//!   `revues_list` pour l'écran.
//! - CI locale (écran seulement : elle lance des commandes, sur une action de l'utilisateur) :
//!   `ci_plan`, `ci_run`, `ci_status`, `ci_runs`, `ci_cancel`, `ci_log`, `ci_publish`.

use std::{collections::HashMap, path::PathBuf, sync::Arc};

use anyhow::{Result, anyhow, bail};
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
use tokio::sync::{Mutex, watch};

use crate::{
    github::{GitHub, STATUS_CONTEXT},
    review::{NewFinding, Review, ReviewKind, ReviewStatus},
    runner::{self, Handle, RunView, State, Target},
    store::{self, Paths, Reviews, Workspace},
};

type ToolResult = Result<CallToolResult, McpError>;

/// Cadence → serveur : dépôts suivis ou jeton GitHub changés.
const REPOS_NOTIFICATION: &str = "notifications/cadence/repos";
/// Exécutions gardées dans l'historique.
const HISTORY: usize = 30;

fn ui_only() -> MetaObject {
    let mut meta = MetaObject::new();
    meta.0.insert("cadence/visibility".into(), json!("ui"));
    meta
}

fn respond(result: Result<Value>) -> ToolResult {
    Ok(match result {
        Ok(value) => CallToolResult::structured(value),
        Err(err) => CallToolResult::error(vec![ContentBlock::text(format!("{err:#}"))]),
    })
}

/// Instant présent (UTC), `AAAA-MM-JJTHH:MM:SSZ`.
pub fn now_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    // Jours → date civile (Howard Hinnant).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    let t = secs.rem_euclid(86_400);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        t / 3_600,
        t % 3_600 / 60,
        t % 60
    )
}

fn check_repo(repo: &str) -> Result<String> {
    let r = repo.trim();
    let ok = r.split('/').count() == 2
        && r.split('/')
            .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)));
    if !ok {
        bail!("Dépôt invalide : « {repo} » (attendu owner/name).");
    }
    Ok(r.to_string())
}

/* ---------- Paramètres ---------- */

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct EspacesListParams {
    /// Seulement ce dépôt (`owner/name`).
    pub repo: Option<String>,
    /// Vrai : seulement les espaces archivés ; faux (défaut) : les espaces actifs.
    #[serde(default)]
    pub archived: bool,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct EspaceAddParams {
    pub repo: String,
    pub issue: u32,
    pub title: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct EspaceArchiveParams {
    pub repo: String,
    pub issue: u32,
    /// Vrai : archiver (conversations terminées, l'espace quitte la liste) ; faux : restaurer.
    pub archived: bool,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct EspaceRefParams {
    pub repo: String,
    pub issue: u32,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RevueRefParams {
    /// Dépôt `owner/name`.
    pub repo: String,
    /// Issue relue.
    pub issue: u32,
    /// `code` (défaut) ou `conformite`.
    #[serde(default)]
    pub kind: ReviewKind,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RevueNouvelleParams {
    pub repo: String,
    pub issue: u32,
    #[serde(default)]
    pub kind: ReviewKind,
    /// Pull request relue.
    pub pr: Option<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RevuePasseParams {
    pub repo: String,
    pub issue: u32,
    #[serde(default)]
    pub kind: ReviewKind,
    pub pr: Option<u32>,
    /// Commit relu (sha de la tête de branche).
    #[serde(default)]
    pub head: String,
    /// Constats **vérifiés** de cette passe (liste vide : rien trouvé, résultat normal d'un code correct).
    #[serde(default)]
    pub findings: Vec<NewFinding>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct Dismissal {
    /// Empreinte du constat (`revue_get`).
    pub fingerprint: String,
    /// Pourquoi l'utilisateur l'écarte (faux positif, choix assumé).
    pub reason: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RevueResolutionsParams {
    pub repo: String,
    pub issue: u32,
    #[serde(default)]
    pub kind: ReviewKind,
    /// Constats corrigés dans le code (empreintes).
    #[serde(default)]
    pub fixed: Vec<String>,
    /// Constats écartés par l'utilisateur, avec sa raison.
    #[serde(default)]
    pub dismissed: Vec<Dismissal>,
    /// Écarts à la spécification réglés en mettant à jour les maquettes (architecture
    /// fonctionnelle ou technique) plutôt que le code.
    #[serde(default)]
    pub spec_updated: Vec<String>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct RepoFilterParams {
    pub repo: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CiPlanParams {
    /// Dossier du dépôt (clone ou worktree donné par Cadence).
    pub path: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CiRunParams {
    pub repo: String,
    /// Clone local du dépôt (`cadence.repos.checkout`).
    pub path: String,
    /// Pull request à tester (son commit de tête).
    pub pr: Option<u32>,
    /// Ou une branche.
    pub branch: Option<String>,
    /// Publier le statut `cadence/ci` sur GitHub (vrai par défaut).
    pub publish: Option<bool>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CiRunRefParams {
    pub run: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CiLogParams {
    pub run: String,
    pub job: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CiPublishParams {
    pub repo: String,
    pub sha: String,
    /// pending, success, failure ou error.
    pub state: String,
    pub description: String,
}

/* ---------- Serveur ---------- */

struct Inner {
    workspaces: Vec<Workspace>,
    reviews: Reviews,
    history: Vec<RunView>,
    runs: HashMap<String, Handle>,
}

#[derive(Clone)]
pub struct Developpement {
    paths: Arc<Paths>,
    git: Option<PathBuf>,
    gh: Arc<Mutex<GitHub>>,
    inner: Arc<Mutex<Inner>>,
    #[allow(dead_code)] // lu par #[tool_handler]
    tool_router: ToolRouter<Self>,
}

#[derive(Deserialize, Default)]
struct WorkspaceFile {
    #[serde(default)]
    workspaces: Vec<Workspace>,
}

impl Developpement {
    pub fn new(data_dir: PathBuf, git: Option<PathBuf>, gh: GitHub) -> Self {
        let paths = Paths::new(&data_dir);
        let workspaces = store::read::<WorkspaceFile>(&paths.workspaces).workspaces;
        let reviews = store::read::<Reviews>(&paths.reviews);
        let history = store::read::<Vec<RunView>>(&paths.runs);
        Developpement {
            paths: Arc::new(paths),
            git,
            gh: Arc::new(Mutex::new(gh)),
            inner: Arc::new(Mutex::new(Inner {
                workspaces,
                reviews,
                history,
                runs: HashMap::new(),
            })),
            tool_router: Self::tool_router(),
        }
    }

    fn save_workspaces(&self, inner: &Inner) -> Result<()> {
        store::write(&self.paths.workspaces, &json!({ "workspaces": inner.workspaces }))
    }

    fn save_reviews(&self, inner: &Inner) -> Result<()> {
        store::write(&self.paths.reviews, &inner.reviews)
    }

    /// Revue courante d'une issue (la plus récente de ce type).
    fn review_mut<'a>(
        inner: &'a mut Inner,
        repo: &str,
        issue: u32,
        kind: ReviewKind,
    ) -> Option<&'a mut Review> {
        inner
            .reviews
            .iter_mut()
            .rev()
            .find(|r| r.repo == repo && r.issue == issue && r.kind == kind)
    }

    fn review_value(r: &Review) -> Value {
        let mut v = serde_json::to_value(r).unwrap_or(Value::Null);
        v["open_blocking"] = json!(r.open_blocking());
        v
    }

    /// Met une exécution finie dans l'historique et publie son statut.
    async fn finish_run(&self, id: String, publish: bool) {
        let view = {
            let inner = self.inner.lock().await;
            let Some(h) = inner.runs.get(&id) else { return };
            h.view.clone()
        };
        let mut v = view.lock().await.clone();
        v.finished_at = Some(now_iso());
        if publish && v.state != State::Annule {
            let state = if v.state == State::Reussi {
                "success"
            } else {
                "failure"
            };
            let gh = self.gh.lock().await.clone();
            v.published = Some(match gh.post_status(&v.repo, &v.sha, state, &v.summary()).await {
                Ok(()) => format!("{STATUS_CONTEXT} : {state}"),
                Err(err) => format!("non publié : {err:#}"),
            });
        }
        *view.lock().await = v.clone();
        let mut inner = self.inner.lock().await;
        inner.history.retain(|r| r.id != v.id);
        inner.history.insert(0, v);
        inner.history.truncate(HISTORY);
        if let Err(err) = store::write(&self.paths.runs, &inner.history) {
            tracing::warn!("historique de la CI non écrit : {err:#}");
        }
    }
}

#[tool_router]
impl Developpement {
    /* ----- Espaces de travail ----- */

    #[tool(
        description = "Espaces de travail (une issue en développement, ses conversations dans le groupe ws:<repo>:<issue>) : actifs, ou archivés.",
        annotations(read_only_hint = true),
        meta = ui_only()
    )]
    async fn espaces_list(&self, Parameters(p): Parameters<EspacesListParams>) -> ToolResult {
        let inner = self.inner.lock().await;
        let list: Vec<Value> = inner
            .workspaces
            .iter()
            .filter(|w| p.repo.as_deref().is_none_or(|r| r == w.repo) && w.archived == p.archived)
            .map(|w| {
                let mut v = serde_json::to_value(w).unwrap_or(Value::Null);
                v["group"] = json!(w.group());
                v
            })
            .collect();
        respond(Ok(json!({ "workspaces": list })))
    }

    #[tool(
        description = "Ouvre l'espace de travail d'une issue (ou le restaure s'il était archivé).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true),
        meta = ui_only()
    )]
    async fn espace_add(&self, Parameters(p): Parameters<EspaceAddParams>) -> ToolResult {
        respond(
            async {
                let repo = check_repo(&p.repo)?;
                let mut inner = self.inner.lock().await;
                let w = match inner
                    .workspaces
                    .iter_mut()
                    .find(|w| w.repo == repo && w.issue == p.issue)
                {
                    Some(w) => {
                        w.archived = false;
                        w.archived_at = None;
                        if !p.title.trim().is_empty() {
                            w.title = p.title.trim().to_string();
                        }
                        w.clone()
                    }
                    None => {
                        let w = Workspace {
                            repo: repo.clone(),
                            issue: p.issue,
                            title: p.title.trim().to_string(),
                            created_at: now_iso(),
                            archived: false,
                            archived_at: None,
                        };
                        inner.workspaces.insert(0, w.clone());
                        w
                    }
                };
                self.save_workspaces(&inner)?;
                let mut v = serde_json::to_value(&w)?;
                v["group"] = json!(w.group());
                Ok(json!({ "workspace": v }))
            }
            .await,
        )
    }

    #[tool(
        description = "Archive (travail terminé) ou restaure l'espace de travail d'une issue ; ses conversations restent consultables.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true),
        meta = ui_only()
    )]
    async fn espace_archive(&self, Parameters(p): Parameters<EspaceArchiveParams>) -> ToolResult {
        respond(
            async {
                let mut inner = self.inner.lock().await;
                let w = inner
                    .workspaces
                    .iter_mut()
                    .find(|w| w.repo == p.repo && w.issue == p.issue)
                    .ok_or_else(|| anyhow!("Pas d'espace de travail pour {}#{}.", p.repo, p.issue))?;
                w.archived = p.archived;
                w.archived_at = p.archived.then(now_iso);
                let w = w.clone();
                self.save_workspaces(&inner)?;
                Ok(json!({ "workspace": w }))
            }
            .await,
        )
    }

    #[tool(
        description = "Retire l'espace de travail d'une issue (ses conversations restent dans Cadence).",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true),
        meta = ui_only()
    )]
    async fn espace_remove(&self, Parameters(p): Parameters<EspaceRefParams>) -> ToolResult {
        respond(
            async {
                let mut inner = self.inner.lock().await;
                let before = inner.workspaces.len();
                inner
                    .workspaces
                    .retain(|w| !(w.repo == p.repo && w.issue == p.issue));
                let removed = inner.workspaces.len() < before;
                self.save_workspaces(&inner)?;
                Ok(json!({ "removed": removed }))
            }
            .await,
        )
    }

    /* ----- Revues ----- */

    #[tool(
        description = "Revue en cours d'une issue (`kind` : code ou conformite) : état (en_cours, a_corriger, validee, escaladee), passes, constats avec leur empreinte (`fingerprint`), statut (ouvert, corrige, ecarte, correctif_rate, resolu) et le nombre de constats bloquants ouverts. `review: null` s'il n'y en a pas.",
        annotations(read_only_hint = true)
    )]
    async fn revue_get(&self, Parameters(p): Parameters<RevueRefParams>) -> ToolResult {
        let mut inner = self.inner.lock().await;
        let r = Self::review_mut(&mut inner, &p.repo, p.issue, p.kind).map(|r| Self::review_value(r));
        respond(Ok(json!({ "review": r })))
    }

    #[tool(
        description = "Commence une revue (code ou conformité) d'une issue et de sa PR ; une revue terminée (validée, escaladée) reste dans l'historique. À appeler au début de la première passe ; une revue déjà en cours est rendue telle quelle.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn revue_nouvelle(&self, Parameters(p): Parameters<RevueNouvelleParams>) -> ToolResult {
        respond(
            async {
                let repo = check_repo(&p.repo)?;
                let mut inner = self.inner.lock().await;
                if let Some(r) = Self::review_mut(&mut inner, &repo, p.issue, p.kind)
                    && matches!(r.status, ReviewStatus::EnCours | ReviewStatus::ACorriger)
                {
                    if p.pr.is_some() {
                        r.pr = p.pr;
                    }
                    let v = Self::review_value(r);
                    return Ok(json!({ "review": v, "resumed": true }));
                }
                let r = Review::new(&repo, p.issue, p.kind, p.pr, &now_iso());
                let v = Self::review_value(&r);
                inner.reviews.push(r);
                self.save_reviews(&inner)?;
                Ok(json!({ "review": v, "resumed": false }))
            }
            .await,
        )
    }

    #[tool(
        description = "Enregistre une passe de revue : ses constats **déjà vérifiés** par un second regard (liste vide si rien de réel n'a été trouvé, résultat normal d'un code correct). Le registre ne garde que les constats sûrs (confiance ≥ 80) et dans le diff (le reste est « préexistant »), reconnaît un constat d'une passe à l'autre par son empreinte (catégorie, fichier, symbole, titre — garder le même titre mot pour mot), signale un constat corrigé qui revient (correctif raté) et décide : validee (rien de bloquant : fin de la revue), a_corriger (proposer les correctifs, les appliquer après accord, revue_resolutions, puis passe suivante) ou escaladee (ça ne converge pas : un humain tranche). Rend `next` : la suite à donner.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn revue_passe(&self, Parameters(p): Parameters<RevuePasseParams>) -> ToolResult {
        respond(
            async {
                let repo = check_repo(&p.repo)?;
                let mut inner = self.inner.lock().await;
                if Self::review_mut(&mut inner, &repo, p.issue, p.kind)
                    .is_none_or(|r| matches!(r.status, ReviewStatus::Validee | ReviewStatus::Escaladee))
                {
                    inner
                        .reviews
                        .push(Review::new(&repo, p.issue, p.kind, p.pr, &now_iso()));
                }
                let r = Self::review_mut(&mut inner, &repo, p.issue, p.kind).expect("revue créée");
                if p.pr.is_some() {
                    r.pr = p.pr;
                }
                let outcome = r.record_pass(&p.head, p.findings, &now_iso())?;
                let v = Self::review_value(r);
                self.save_reviews(&inner)?;
                Ok(json!({ "outcome": outcome, "review": v }))
            }
            .await,
        )
    }

    #[tool(
        description = "Enregistre ce que l'utilisateur a décidé des constats d'une revue, après la passe : corrigés dans le code (`fixed`), écartés avec leur raison (`dismissed` : ils ne reviendront plus), ou, pour un écart à la spécification, réglés en mettant à jour l'architecture fonctionnelle ou technique (`spec_updated`). À appeler avant la passe suivante.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn revue_resolutions(&self, Parameters(p): Parameters<RevueResolutionsParams>) -> ToolResult {
        respond(
            async {
                let mut inner = self.inner.lock().await;
                let r = Self::review_mut(&mut inner, &p.repo, p.issue, p.kind).ok_or_else(|| {
                    anyhow!(
                        "Pas de revue pour {}#{} : commencez par revue_nouvelle.",
                        p.repo,
                        p.issue
                    )
                })?;
                let dismissed: Vec<(String, String)> = p
                    .dismissed
                    .into_iter()
                    .map(|d| (d.fingerprint, d.reason))
                    .collect();
                r.apply(&p.fixed, &dismissed, &p.spec_updated, &now_iso())?;
                let v = Self::review_value(r);
                self.save_reviews(&inner)?;
                Ok(json!({ "review": v }))
            }
            .await,
        )
    }

    #[tool(
        description = "Revues du plugin (les plus récentes d'abord), pour l'écran : une par issue et par type.",
        annotations(read_only_hint = true),
        meta = ui_only()
    )]
    async fn revues_list(&self, Parameters(p): Parameters<RepoFilterParams>) -> ToolResult {
        let inner = self.inner.lock().await;
        let mut list: Vec<Value> = inner
            .reviews
            .iter()
            .rev()
            .filter(|r| p.repo.as_deref().is_none_or(|x| x == r.repo))
            .map(Self::review_value)
            .collect();
        // Seule la plus récente de chaque (dépôt, issue, type).
        let mut seen = std::collections::HashSet::new();
        list.retain(|v| {
            seen.insert((
                v["repo"].to_string(),
                v["issue"].to_string(),
                v["kind"].to_string(),
            ))
        });
        respond(Ok(json!({ "reviews": list })))
    }

    /* ----- CI locale ----- */

    #[tool(
        description = "Plan de la CI locale d'un dossier : .cadence/ci.yml, sinon les étapes run: des workflows GitHub déclenchés par une PR (jobs, étapes, ce qui est sauté).",
        annotations(read_only_hint = true),
        meta = ui_only()
    )]
    async fn ci_plan(&self, Parameters(p): Parameters<CiPlanParams>) -> ToolResult {
        respond(runner::read_plan(&PathBuf::from(&p.path)).map(|plan| json!({ "plan": plan })))
    }

    #[tool(
        description = "Lance la CI locale sur le commit d'une PR (ou d'une branche) : worktree réutilisé, jobs en parallèle, statut cadence/ci publié sur GitHub à la fin. Rend l'identifiant de l'exécution (suivre avec ci_status).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false),
        meta = ui_only()
    )]
    async fn ci_run(&self, Parameters(p): Parameters<CiRunParams>) -> ToolResult {
        respond(
            async {
                let repo = check_repo(&p.repo)?;
                let git = self.git.clone().ok_or_else(|| {
                    anyhow!("git introuvable : Cadence doit le détecter (Réglages › Outils).")
                })?;
                let target = match (p.pr, p.branch.as_deref().map(str::trim).filter(|b| !b.is_empty())) {
                    (Some(n), _) => Target::Pr(n),
                    (None, Some(b)) => Target::Branch(b.to_string()),
                    (None, None) => bail!("Précisez la PR (`pr`) ou la branche (`branch`) à tester."),
                };
                {
                    let inner = self.inner.lock().await;
                    if let Some((id, _)) = inner.runs.iter().find(|(_, h)| {
                        h.view
                            .try_lock()
                            .map(|v| v.repo == repo && v.state == State::EnCours)
                            .unwrap_or(true)
                    }) {
                        bail!("Une CI tourne déjà sur {repo} ({id}) : attendez-la ou annulez-la.");
                    }
                }
                let (worktree, sha) = runner::prepare(
                    &git,
                    &PathBuf::from(&p.path),
                    &self.paths.worktrees,
                    &repo,
                    &target,
                )
                .await?;
                let plan = runner::read_plan(&worktree)?;
                let id = format!("ci-{}", now_iso().replace([':', '-'], "").to_lowercase());
                let view = Arc::new(Mutex::new(runner::new_view(
                    &id,
                    &repo,
                    &target,
                    &sha,
                    &plan,
                    &now_iso(),
                )));
                let (tx, rx) = watch::channel(false);
                let publish = p.publish.unwrap_or(true);
                if publish {
                    let gh = self.gh.lock().await.clone();
                    if let Err(err) = gh
                        .post_status(&repo, &sha, "pending", "CI locale Cadence en cours")
                        .await
                    {
                        view.lock().await.published = Some(format!("non publié : {err:#}"));
                    }
                }
                self.inner.lock().await.runs.insert(
                    id.clone(),
                    Handle {
                        view: view.clone(),
                        cancel: tx,
                    },
                );
                let me = self.clone();
                let logs = self.paths.logs.join(&id);
                let run_id = id.clone();
                tokio::spawn(async move {
                    runner::execute(plan, worktree, logs, view, rx).await;
                    me.finish_run(run_id, publish).await;
                });
                let v = self.inner.lock().await.runs[&id].view.lock().await.clone();
                Ok(json!({ "run": v }))
            }
            .await,
        )
    }

    #[tool(description = "État d'une exécution de la CI locale (jobs, étapes, journal récent).", annotations(read_only_hint = true), meta = ui_only())]
    async fn ci_status(&self, Parameters(p): Parameters<CiRunRefParams>) -> ToolResult {
        let inner = self.inner.lock().await;
        let v = match inner.runs.get(&p.run) {
            Some(h) => Some(h.view.lock().await.clone()),
            None => inner.history.iter().find(|r| r.id == p.run).cloned(),
        };
        respond(
            v.map(|v| json!({ "run": v }))
                .ok_or_else(|| anyhow!("Exécution inconnue : « {} ».", p.run)),
        )
    }

    #[tool(description = "Exécutions récentes de la CI locale (en cours puis terminées).", annotations(read_only_hint = true), meta = ui_only())]
    async fn ci_runs(&self, Parameters(p): Parameters<RepoFilterParams>) -> ToolResult {
        let inner = self.inner.lock().await;
        let mut runs: Vec<RunView> = Vec::new();
        for h in inner.runs.values() {
            let v = h.view.lock().await.clone();
            if v.state == State::EnCours {
                runs.push(v);
            }
        }
        runs.extend(inner.history.iter().cloned());
        runs.retain(|r| p.repo.as_deref().is_none_or(|x| x == r.repo));
        runs.sort_by(|a, b| b.started_at.cmp(&a.started_at));
        runs.dedup_by(|a, b| a.id == b.id);
        respond(Ok(json!({ "runs": runs })))
    }

    #[tool(description = "Annule une exécution de la CI locale en cours.", annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true), meta = ui_only())]
    async fn ci_cancel(&self, Parameters(p): Parameters<CiRunRefParams>) -> ToolResult {
        let inner = self.inner.lock().await;
        let h = inner.runs.get(&p.run);
        respond(match h {
            Some(h) => {
                let _ = h.cancel.send(true);
                Ok(json!({ "cancelled": true }))
            }
            None => Err(anyhow!("Exécution inconnue : « {} ».", p.run)),
        })
    }

    #[tool(description = "Journal complet d'un job de la CI locale (fin du journal au-delà de 200 Ko).", annotations(read_only_hint = true), meta = ui_only())]
    async fn ci_log(&self, Parameters(p): Parameters<CiLogParams>) -> ToolResult {
        respond(
            async {
                if p.run.contains(['/', '\\', '.']) || p.job.contains(['\\', '.']) {
                    bail!("Identifiant invalide.");
                }
                let path = self
                    .paths
                    .logs
                    .join(&p.run)
                    .join(format!("{}.log", p.job.replace('/', "__")));
                let bytes = tokio::fs::read(&path)
                    .await
                    .map_err(|_| anyhow!("Pas de journal pour ce job."))?;
                let max = 200 * 1024;
                let start = bytes.len().saturating_sub(max);
                Ok(json!({ "log": String::from_utf8_lossy(&bytes[start..]), "truncated": start > 0 }))
            }
            .await,
        )
    }

    #[tool(description = "Publie (ou republie) le statut cadence/ci d'un commit sur GitHub.", annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true), meta = ui_only())]
    async fn ci_publish(&self, Parameters(p): Parameters<CiPublishParams>) -> ToolResult {
        respond(
            async {
                let repo = check_repo(&p.repo)?;
                let gh = self.gh.lock().await.clone();
                gh.post_status(&repo, &p.sha, &p.state, &p.description).await?;
                Ok(json!({ "published": format!("{STATUS_CONTEXT} : {}", p.state) }))
            }
            .await,
        )
    }
}

#[tool_handler]
impl ServerHandler for Developpement {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new(
                env!("CARGO_PKG_NAME"),
                env!("CARGO_PKG_VERSION"),
            ))
            .with_instructions(
                "Plugin Développement de Cadence : revues de code en plusieurs passes (revue_nouvelle, \
                 revue_passe avec des constats vérifiés, revue_resolutions, revue_get). Le contexte d'une \
                 issue se lit avec gestion-projet__dev_contexte.",
            )
    }

    async fn on_custom_notification(
        &self,
        notification: CustomNotification,
        _context: NotificationContext<RoleServer>,
    ) {
        if notification.method == REPOS_NOTIFICATION
            && let Some(token) = notification.params.as_ref().and_then(|p| p.get("token"))
        {
            self.gh.lock().await.set_token(token.as_str().map(str::to_string));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_tool_is_annotated_and_ci_stays_on_the_screen() {
        let tmp = tempfile::tempdir().unwrap();
        let s = Developpement::new(
            tmp.path().to_path_buf(),
            None,
            GitHub::new("http://localhost", None).unwrap(),
        );
        let tools = s.tool_router.list_all();
        for t in &tools {
            let a = t
                .annotations
                .as_ref()
                .unwrap_or_else(|| panic!("{} : annotations", t.name));
            assert!(a.read_only_hint.is_some(), "{} : readOnlyHint", t.name);
            let ui = t
                .meta
                .as_ref()
                .is_some_and(|m| m.0.get("cadence/visibility") == Some(&json!("ui")));
            if t.name.starts_with("ci_") || t.name.starts_with("espace") {
                assert!(ui, "{} : réservé à l'écran", t.name);
            }
            if t.name.starts_with("revue_") {
                assert!(!ui, "{} : visible des IA", t.name);
            }
        }
    }

    #[test]
    fn dates_are_iso() {
        let now = now_iso();
        assert_eq!(now.len(), 20, "{now}");
        assert!(now.ends_with('Z') && now.as_bytes()[10] == b'T', "{now}");
    }

    #[tokio::test]
    async fn workspaces_and_reviews_persist() {
        let tmp = tempfile::tempdir().unwrap();
        let gh = || GitHub::new("http://localhost", None).unwrap();
        let s = Developpement::new(tmp.path().to_path_buf(), None, gh());
        s.espace_add(Parameters(EspaceAddParams {
            repo: "me/app".into(),
            issue: 12,
            title: "Accès admin".into(),
        }))
        .await
        .unwrap();
        s.espace_archive(Parameters(EspaceArchiveParams {
            repo: "me/app".into(),
            issue: 12,
            archived: true,
        }))
        .await
        .unwrap();
        let r = s
            .revue_passe(Parameters(RevuePasseParams {
                repo: "me/app".into(),
                issue: 12,
                kind: ReviewKind::Code,
                pr: Some(30),
                head: "abc".into(),
                findings: vec![],
            }))
            .await
            .unwrap();
        assert_eq!(r.structured_content.unwrap()["outcome"]["status"], "validee");

        // Relu au redémarrage.
        let again = Developpement::new(tmp.path().to_path_buf(), None, gh());
        let archived = again
            .espaces_list(Parameters(EspacesListParams {
                repo: None,
                archived: true,
            }))
            .await
            .unwrap();
        let v = archived.structured_content.unwrap();
        assert_eq!(v["workspaces"][0]["group"], "ws:me/app:12");
        let active = again
            .espaces_list(Parameters(EspacesListParams::default()))
            .await
            .unwrap();
        assert_eq!(active.structured_content.unwrap()["workspaces"], json!([]));
        let reviews = again
            .revues_list(Parameters(RepoFilterParams {
                repo: Some("me/app".into()),
            }))
            .await
            .unwrap();
        assert_eq!(
            reviews.structured_content.unwrap()["reviews"][0]["status"],
            "validee"
        );
        assert!(check_repo("pas un dépôt").is_err());
    }
}
