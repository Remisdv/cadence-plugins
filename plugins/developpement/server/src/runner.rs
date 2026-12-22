//! Runner de CI locale : prépare un worktree du commit à tester, lance les jobs du plan en
//! parallèle (dans l'ordre de leurs dépendances), chaque étape par le shell du système, garde les
//! journaux et rend l'état au fil de l'eau.
//!
//! Rapide par construction : un worktree **réutilisé** par dépôt (`git checkout --detach` puis
//! `git clean -fd`, qui garde les fichiers ignorés : `node_modules`, `target`, caches), des jobs
//! indépendants lancés ensemble, l'arrêt d'un job dès sa première étape en échec.
//!
//! Exception aux règles du dépôt (CONTRIBUTING) : le runner lance les commandes que le dépôt de
//! l'utilisateur déclare pour sa CI, par le shell du système, sur son action explicite.

use std::{
    collections::{BTreeMap, VecDeque},
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::{Duration, Instant},
};

use anyhow::{Context, Result, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
    sync::{Mutex, watch},
};

use crate::plan::{self, Job, Plan};

/// Lignes de journal gardées en mémoire par job (le journal complet est sur disque).
const TAIL: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Attente,
    EnCours,
    Reussi,
    Echec,
    Saute,
    Annule,
}

impl State {
    fn done(self) -> bool {
        !matches!(self, State::Attente | State::EnCours)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct StepView {
    pub name: String,
    pub state: State,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i32>,
    #[serde(default)]
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct JobView {
    pub id: String,
    pub name: String,
    pub needs: Vec<String>,
    pub state: State,
    pub steps: Vec<StepView>,
    #[serde(default)]
    pub duration_ms: u64,
    /// Dernières lignes du journal (le journal complet : `ci_log`).
    #[serde(default)]
    pub tail: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct RunView {
    pub id: String,
    pub repo: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pr: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    pub sha: String,
    pub state: State,
    pub started_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finished_at: Option<String>,
    #[serde(default)]
    pub duration_ms: u64,
    pub sources: Vec<String>,
    pub skipped: Vec<String>,
    pub jobs: Vec<JobView>,
    /// Statut publié sur GitHub (`cadence/ci`), ou l'erreur de publication.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl RunView {
    pub fn summary(&self) -> String {
        let ok = self.jobs.iter().filter(|j| j.state == State::Reussi).count();
        let secs = self.duration_ms / 1000;
        let time = if secs >= 60 {
            format!("{} min {} s", secs / 60, secs % 60)
        } else {
            format!("{secs} s")
        };
        match self.state {
            State::Reussi => format!("CI locale réussie : {ok}/{} jobs en {time}", self.jobs.len()),
            State::Annule => "CI locale annulée".into(),
            _ => {
                let failed: Vec<&str> = self
                    .jobs
                    .iter()
                    .filter(|j| j.state == State::Echec)
                    .map(|j| j.name.as_str())
                    .collect();
                format!("CI locale en échec : {} ({time})", failed.join(", "))
            }
        }
    }
}

/// Exécution suivie : son état partagé et son signal d'annulation.
pub struct Handle {
    pub view: Arc<Mutex<RunView>>,
    pub cancel: watch::Sender<bool>,
}

/// Commande git (chemin donné par `CADENCE_TOOLS`).
async fn git(git: &Path, dir: &Path, args: &[&str]) -> Result<String> {
    let out = Command::new(git)
        .arg("-C")
        .arg(dir)
        .args(args)
        .stdin(Stdio::null())
        .output()
        .await
        .with_context(|| format!("git {}", args.join(" ")))?;
    if !out.status.success() {
        bail!(
            "git {} : {}",
            args.join(" "),
            String::from_utf8_lossy(&out.stderr)
                .trim()
                .chars()
                .take(400)
                .collect::<String>()
        );
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// Commit à tester : une PR (`pull/<n>/head`) ou une branche.
pub enum Target {
    Pr(u32),
    Branch(String),
}

/// Récupère le commit et prépare le worktree réutilisé du dépôt ; rend (worktree, sha).
pub async fn prepare(
    git_bin: &Path,
    clone: &Path,
    worktrees: &Path,
    repo: &str,
    target: &Target,
) -> Result<(PathBuf, String)> {
    let refspec = match target {
        Target::Pr(n) => format!("pull/{n}/head"),
        Target::Branch(b) => b.clone(),
    };
    git(git_bin, clone, &["fetch", "--no-tags", "origin", &refspec]).await?;
    let sha = git(git_bin, clone, &["rev-parse", "FETCH_HEAD"]).await?;
    let wt = worktrees.join(repo.replace('/', "__"));
    if wt.join(".git").exists() {
        git(git_bin, &wt, &["checkout", "--detach", "--force", &sha]).await?;
        // Sans -x : les fichiers ignorés (dépendances, caches de build) restent, pour aller vite.
        git(git_bin, &wt, &["clean", "-fd"]).await?;
    } else {
        if wt.exists() {
            std::fs::remove_dir_all(&wt).with_context(|| format!("nettoyage de {}", wt.display()))?;
            let _ = git(git_bin, clone, &["worktree", "prune"]).await;
        }
        std::fs::create_dir_all(worktrees)?;
        let path = wt.to_string_lossy().to_string();
        git(
            git_bin,
            clone,
            &["worktree", "add", "--detach", "--force", &path, &sha],
        )
        .await?;
    }
    Ok((wt, sha))
}

/// Plan de la CI d'un dossier : `.cadence/ci.yml`, sinon les workflows GitHub.
pub fn read_plan(root: &Path) -> Result<Plan> {
    let own = root.join(".cadence").join("ci.yml");
    if own.exists() {
        return plan::parse_cadence(&std::fs::read_to_string(&own)?);
    }
    let mut p = Plan::default();
    let dir = root.join(".github").join("workflows");
    let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
        .map(|it| it.filter_map(|e| e.ok().map(|e| e.path())).collect())
        .unwrap_or_default();
    files.sort();
    for f in files
        .iter()
        .filter(|f| matches!(f.extension().and_then(|e| e.to_str()), Some("yml" | "yaml")))
    {
        let name = format!(
            ".github/workflows/{}",
            f.file_name().unwrap_or_default().to_string_lossy()
        );
        if let Err(err) = plan::parse_workflow(&name, &std::fs::read_to_string(f)?, &mut p) {
            p.skipped.push(format!("{name} : {err:#}"));
        }
    }
    if p.jobs.is_empty() {
        bail!(
            "Aucune CI à lancer : ni .cadence/ci.yml, ni workflow GitHub avec des étapes `run:` déclenché par une PR.{}",
            if p.skipped.is_empty() {
                String::new()
            } else {
                format!(" ({})", p.skipped.join(" ; "))
            }
        );
    }
    plan::finish(p)
}

/// Shell du système pour une étape (comme GitHub : bash, sinon sh ; PowerShell sous Windows).
fn shell(run: &str) -> Command {
    if cfg!(windows) {
        let mut c = Command::new("powershell");
        c.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!("$ErrorActionPreference='Stop'; {run}"),
        ]);
        c
    } else if Path::new("/bin/bash").exists() {
        let mut c = Command::new("/bin/bash");
        c.args(["--noprofile", "--norc", "-eo", "pipefail", "-c", run]);
        c
    } else {
        let mut c = Command::new("/bin/sh");
        c.args(["-ec", run]);
        c
    }
}

fn push_tail(tail: &mut VecDeque<String>, line: String) {
    if tail.len() == TAIL {
        tail.pop_front();
    }
    tail.push_back(line);
}

/// Lance une étape ; rend son code de sortie (`None` : délai dépassé ou annulée).
async fn run_step(
    step: &plan::Step,
    root: &Path,
    log: &mut tokio::fs::File,
    tail: &Arc<Mutex<VecDeque<String>>>,
    view: &Arc<Mutex<RunView>>,
    job_index: usize,
    cancel: &mut watch::Receiver<bool>,
) -> Result<Option<i32>> {
    let dir = step
        .dir
        .as_deref()
        .map(|d| root.join(d))
        .unwrap_or_else(|| root.to_path_buf());
    let header = format!("▶ {} ({})", step.name, step.dir.as_deref().unwrap_or("."));
    log.write_all(format!("{header}\n$ {}\n", step.run).as_bytes())
        .await?;
    push_tail(&mut *tail.lock().await, header);
    let mut cmd = shell(&step.run);
    cmd.current_dir(&dir)
        .envs(&step.env)
        .env("CI", "true")
        .env("CADENCE_CI", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = cmd
        .spawn()
        .with_context(|| format!("lancement de « {} » dans {}", step.name, dir.display()))?;
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
    for stream in [
        child
            .stdout
            .take()
            .map(|s| Box::new(s) as Box<dyn tokio::io::AsyncRead + Unpin + Send>),
        child.stderr.take().map(|s| Box::new(s) as _),
    ]
    .into_iter()
    .flatten()
    {
        let tx = tx.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stream).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
    }
    drop(tx);
    let deadline = tokio::time::sleep(Duration::from_secs(u64::from(step.timeout_min) * 60));
    tokio::pin!(deadline);
    let mut exit = None;
    let mut output_open = true;
    loop {
        tokio::select! {
            line = rx.recv(), if output_open => match line {
                Some(line) => {
                    log.write_all(line.as_bytes()).await?;
                    log.write_all(b"\n").await?;
                    push_tail(&mut *tail.lock().await, line);
                }
                None => output_open = false,
            },
            status = child.wait(), if exit.is_none() => {
                exit = Some(status?.code().unwrap_or(-1));
            },
            _ = &mut deadline => {
                let _ = child.kill().await;
                log.write_all(format!("✕ délai dépassé ({} min)\n", step.timeout_min).as_bytes()).await?;
                return Ok(None);
            },
            _ = cancel.changed() => {
                if *cancel.borrow() {
                    let _ = child.kill().await;
                    log.write_all("✕ annulé\n".as_bytes()).await?;
                    return Ok(None);
                }
            },
        }
        if exit.is_some() && !output_open {
            break;
        }
        // Mise à jour de la vue (journal récent) sans bloquer l'exécution.
        if let Ok(mut v) = view.try_lock()
            && let Ok(t) = tail.try_lock()
        {
            v.jobs[job_index].tail = t.iter().cloned().collect();
        }
    }
    Ok(exit)
}

async fn run_job(
    job: Job,
    index: usize,
    root: PathBuf,
    logs: PathBuf,
    view: Arc<Mutex<RunView>>,
    mut cancel: watch::Receiver<bool>,
) -> State {
    let started = Instant::now();
    let log_path = logs.join(format!("{}.log", job.id.replace('/', "__")));
    let mut log = match tokio::fs::File::create(&log_path).await {
        Ok(f) => f,
        Err(err) => {
            view.lock().await.jobs[index].tail = vec![format!("journal impossible : {err}")];
            return State::Echec;
        }
    };
    view.lock().await.jobs[index].state = State::EnCours;
    let tail = Arc::new(Mutex::new(VecDeque::new()));
    let mut state = State::Reussi;
    for (i, step) in job.steps.iter().enumerate() {
        if state != State::Reussi {
            view.lock().await.jobs[index].steps[i].state = State::Saute;
            continue;
        }
        view.lock().await.jobs[index].steps[i].state = State::EnCours;
        let t = Instant::now();
        let result = run_step(step, &root, &mut log, &tail, &view, index, &mut cancel).await;
        let mut v = view.lock().await;
        let sv = &mut v.jobs[index].steps[i];
        sv.duration_ms = t.elapsed().as_millis() as u64;
        match result {
            Ok(Some(0)) => sv.state = State::Reussi,
            Ok(Some(code)) => {
                sv.state = State::Echec;
                sv.exit_code = Some(code);
                state = State::Echec;
            }
            Ok(None) => {
                let cancelled = *cancel.borrow();
                sv.state = if cancelled { State::Annule } else { State::Echec };
                state = sv.state;
            }
            Err(err) => {
                sv.state = State::Echec;
                state = State::Echec;
                drop(v);
                push_tail(&mut *tail.lock().await, format!("✕ {err:#}"));
                let _ = log.write_all(format!("✕ {err:#}\n").as_bytes()).await;
            }
        }
    }
    let _ = log.flush().await;
    let mut v = view.lock().await;
    let j = &mut v.jobs[index];
    j.state = state;
    j.duration_ms = started.elapsed().as_millis() as u64;
    j.tail = tail.lock().await.iter().cloned().collect();
    state
}

/// Jobs lancés ensemble au plus.
fn parallelism() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get().div_ceil(2).max(2))
        .unwrap_or(2)
}

/// Exécute tout le plan ; rend quand tout est fini (succès, échec ou annulation).
pub async fn execute(
    plan: Plan,
    root: PathBuf,
    logs: PathBuf,
    view: Arc<Mutex<RunView>>,
    cancel: watch::Receiver<bool>,
) {
    let started = Instant::now();
    if let Err(err) = tokio::fs::create_dir_all(&logs).await {
        let mut v = view.lock().await;
        v.state = State::Echec;
        v.error = Some(format!("journaux impossibles : {err}"));
        return;
    }
    let jobs = plan.jobs.clone();
    let mut running = tokio::task::JoinSet::new();
    let mut states: BTreeMap<String, State> = jobs.iter().map(|j| (j.id.clone(), State::Attente)).collect();
    loop {
        if *cancel.borrow() {
            break;
        }
        // Jobs dont une dépendance a échoué : sautés.
        for j in &jobs {
            if states[&j.id] == State::Attente
                && j.needs
                    .iter()
                    .any(|n| matches!(states[n], State::Echec | State::Saute | State::Annule))
            {
                states.insert(j.id.clone(), State::Saute);
                let i = jobs.iter().position(|x| x.id == j.id).unwrap_or(0);
                let mut v = view.lock().await;
                v.jobs[i].state = State::Saute;
                for s in &mut v.jobs[i].steps {
                    s.state = State::Saute;
                }
            }
        }
        // Jobs prêts : lancés tant qu'il reste de la place.
        for (i, j) in jobs.iter().enumerate() {
            if running.len() >= parallelism() {
                break;
            }
            if states[&j.id] == State::Attente && j.needs.iter().all(|n| states[n] == State::Reussi) {
                states.insert(j.id.clone(), State::EnCours);
                running.spawn({
                    let (job, root, logs, view, cancel) = (
                        j.clone(),
                        root.clone(),
                        logs.clone(),
                        view.clone(),
                        cancel.clone(),
                    );
                    async move { (job.id.clone(), run_job(job, i, root, logs, view, cancel).await) }
                });
            }
        }
        if running.is_empty() {
            break;
        }
        if let Some(Ok((id, state))) = running.join_next().await {
            states.insert(id, state);
        }
    }
    while running.join_next().await.is_some() {}
    let mut v = view.lock().await;
    let cancelled = *cancel.borrow();
    for (i, j) in jobs.iter().enumerate() {
        if !states[&j.id].done() {
            v.jobs[i].state = if cancelled { State::Annule } else { State::Saute };
        }
    }
    v.state = if cancelled {
        State::Annule
    } else if v.jobs.iter().all(|j| j.state == State::Reussi) {
        State::Reussi
    } else {
        State::Echec
    };
    v.duration_ms = started.elapsed().as_millis() as u64;
}

/// Vue initiale d'une exécution (tout en attente).
pub fn new_view(id: &str, repo: &str, target: &Target, sha: &str, plan: &Plan, now: &str) -> RunView {
    RunView {
        id: id.to_string(),
        repo: repo.to_string(),
        pr: match target {
            Target::Pr(n) => Some(*n),
            Target::Branch(_) => None,
        },
        branch: match target {
            Target::Branch(b) => Some(b.clone()),
            Target::Pr(_) => None,
        },
        sha: sha.to_string(),
        state: State::EnCours,
        started_at: now.to_string(),
        finished_at: None,
        duration_ms: 0,
        sources: plan.sources.clone(),
        skipped: plan.skipped.clone(),
        jobs: plan
            .jobs
            .iter()
            .map(|j| JobView {
                id: j.id.clone(),
                name: j.name.clone(),
                needs: j.needs.clone(),
                state: State::Attente,
                steps: j
                    .steps
                    .iter()
                    .map(|s| StepView {
                        name: s.name.clone(),
                        state: State::Attente,
                        exit_code: None,
                        duration_ms: 0,
                    })
                    .collect(),
                duration_ms: 0,
                tail: vec![],
            })
            .collect(),
        published: None,
        error: None,
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn plan(yaml: &str) -> Plan {
        plan::parse_cadence(yaml).unwrap()
    }

    async fn run(p: Plan) -> RunView {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(tmp.path().join("app")).unwrap();
        let view = Arc::new(Mutex::new(new_view(
            "r1",
            "me/app",
            &Target::Pr(3),
            "abc",
            &p,
            "t0",
        )));
        let (_tx, rx) = watch::channel(false);
        execute(
            p,
            tmp.path().to_path_buf(),
            tmp.path().join("logs"),
            view.clone(),
            rx,
        )
        .await;
        view.lock().await.clone()
    }

    #[tokio::test]
    async fn runs_jobs_in_dependency_order_and_stops_on_failure() {
        let v = run(plan(
            r#"
jobs:
  a:
    dir: app
    steps:
      - run: echo "dans $(basename "$PWD") avec CI=$CI" && echo deux
  b:
    needs: [a]
    steps:
      - run: exit 3
      - run: echo jamais
  c:
    needs: [b]
    steps: [{ run: echo non }]
  d:
    steps: [{ run: echo libre }]
"#,
        ))
        .await;
        assert_eq!(v.state, State::Echec);
        let job = |id: &str| v.jobs.iter().find(|j| j.id == id).unwrap();
        assert_eq!(job("a").state, State::Reussi);
        assert!(
            job("a").tail.iter().any(|l| l == "dans app avec CI=true"),
            "{:?}",
            job("a").tail
        );
        assert_eq!(job("b").state, State::Echec);
        assert_eq!(job("b").steps[0].exit_code, Some(3));
        assert_eq!(job("b").steps[1].state, State::Saute);
        assert_eq!(job("c").state, State::Saute, "dépend d'un job en échec");
        assert_eq!(job("d").state, State::Reussi);
        assert!(v.summary().contains("en échec : b"), "{}", v.summary());
    }

    #[tokio::test]
    async fn succeeds() {
        let ok = run(plan(
            "jobs:\n  a: { steps: [{ run: 'true' }] }\n  b: { steps: [{ run: 'echo ok' }] }\n",
        ))
        .await;
        assert_eq!(ok.state, State::Reussi);
        assert!(
            ok.summary().starts_with("CI locale réussie : 2/2 jobs"),
            "{}",
            ok.summary()
        );
    }

    #[tokio::test]
    async fn reads_the_plan_from_a_folder() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(
            read_plan(tmp.path())
                .unwrap_err()
                .to_string()
                .contains("Aucune CI")
        );
        std::fs::create_dir_all(tmp.path().join(".github/workflows")).unwrap();
        std::fs::write(
            tmp.path().join(".github/workflows/ci.yml"),
            "on: [pull_request]\njobs:\n  t:\n    steps:\n      - uses: actions/checkout@v4\n      - run: echo test\n",
        )
        .unwrap();
        assert_eq!(read_plan(tmp.path()).unwrap().jobs[0].id, "ci/t");
        std::fs::create_dir_all(tmp.path().join(".cadence")).unwrap();
        std::fs::write(
            tmp.path().join(".cadence/ci.yml"),
            "jobs:\n  local: { steps: [{ run: echo x }] }\n",
        )
        .unwrap();
        assert_eq!(
            read_plan(tmp.path()).unwrap().jobs[0].id,
            "local",
            "le fichier Cadence passe d'abord"
        );
    }

    #[tokio::test]
    async fn prepares_and_reuses_a_worktree() {
        let git_bin = PathBuf::from("git");
        let tmp = tempfile::tempdir().unwrap();
        let sh = |dir: &Path, cmd: &str| {
            let ok = std::process::Command::new("sh")
                .arg("-c")
                .arg(cmd)
                .current_dir(dir)
                .status()
                .unwrap()
                .success();
            assert!(ok, "{cmd}");
        };
        let origin = tmp.path().join("origin");
        std::fs::create_dir_all(&origin).unwrap();
        sh(
            &origin,
            "git init -q -b main && git config user.email t@t && git config user.name t && printf 'node_modules/\n' > .gitignore && echo un > a.txt && git add . && git commit -qm un && git checkout -qb feat && echo deux > a.txt && git commit -qam deux",
        );
        sh(tmp.path(), "git clone -q origin clone");
        let clone = tmp.path().join("clone");
        let wts = tmp.path().join("wt");
        let (wt, sha) = prepare(&git_bin, &clone, &wts, "me/app", &Target::Branch("feat".into()))
            .await
            .unwrap();
        assert_eq!(std::fs::read_to_string(wt.join("a.txt")).unwrap().trim(), "deux");
        assert_eq!(sha.len(), 40);
        // Un cache ignoré survit au lancement suivant, un fichier non suivi non.
        std::fs::create_dir_all(wt.join("node_modules")).unwrap();
        std::fs::write(wt.join("node_modules/cache"), "x").unwrap();
        std::fs::write(wt.join("brouillon.txt"), "x").unwrap();
        let (wt2, sha2) = prepare(&git_bin, &clone, &wts, "me/app", &Target::Branch("main".into()))
            .await
            .unwrap();
        assert_eq!(wt, wt2);
        assert_ne!(sha, sha2);
        assert_eq!(std::fs::read_to_string(wt.join("a.txt")).unwrap().trim(), "un");
        assert!(wt.join("node_modules/cache").exists(), "cache gardé");
        assert!(!wt.join("brouillon.txt").exists(), "non suivi nettoyé");
    }
}
