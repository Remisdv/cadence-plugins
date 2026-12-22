//! Plan de la CI locale : les jobs et leurs commandes, lus dans le dépôt.
//!
//! - `.cadence/ci.yml` s'il existe (format ci-dessous) ;
//! - sinon les workflows GitHub (`.github/workflows/*.yml`) déclenchés par `pull_request` ou
//!   `push` : leurs étapes `run:` (les étapes `uses:` — checkout, installation d'outils — sont
//!   sautées : la machine a déjà ses outils), la première combinaison d'une matrice, les variables
//!   `env`. Une étape ou un job conditionné par le contexte GitHub (`if: github.…`) est sauté.
//!
//! ```yaml
//! # .cadence/ci.yml
//! env: { CI: "true" }
//! jobs:
//!   ui:
//!     name: Écrans
//!     dir: ui                 # dossier de travail du job
//!     steps:
//!       - run: pnpm install --frozen-lockfile
//!       - name: Tests
//!         run: pnpm test
//!   serveur:
//!     needs: [ui]
//!     steps:
//!       - run: cargo test
//!         timeout: 20         # minutes
//! ```

use std::collections::BTreeMap;

use anyhow::{Context, Result, bail};
use serde::Serialize;
use serde_yaml::Value;

/// Délai d'une étape par défaut (minutes).
pub const DEFAULT_TIMEOUT_MIN: u32 = 30;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Step {
    pub name: String,
    pub run: String,
    /// Dossier de travail, relatif à la racine du dépôt.
    pub dir: Option<String>,
    pub env: BTreeMap<String, String>,
    pub timeout_min: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Job {
    pub id: String,
    pub name: String,
    pub needs: Vec<String>,
    pub steps: Vec<Step>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
pub struct Plan {
    /// D'où vient le plan (`.cadence/ci.yml`, `.github/workflows/ci.yml`…).
    pub sources: Vec<String>,
    pub jobs: Vec<Job>,
    /// Ce qui a été sauté, et pourquoi.
    pub skipped: Vec<String>,
}

fn text(v: &Value) -> Option<String> {
    match v {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

fn env_map(v: Option<&Value>) -> BTreeMap<String, String> {
    v.and_then(Value::as_mapping)
        .map(|m| m.iter().filter_map(|(k, v)| Some((text(k)?, text(v)?))).collect())
        .unwrap_or_default()
}

fn list(v: Option<&Value>) -> Vec<String> {
    match v {
        Some(Value::Sequence(s)) => s.iter().filter_map(text).collect(),
        Some(v) => text(v).into_iter().collect(),
        None => vec![],
    }
}

/// Remplace `${{ matrix.x }}` et `${{ env.X }}` ; rend `None` si une autre expression reste (le
/// contexte GitHub n'existe pas en local).
fn expand(s: &str, matrix: &BTreeMap<String, String>, env: &BTreeMap<String, String>) -> Option<String> {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find("${{") {
        out.push_str(&rest[..i]);
        let after = &rest[i + 3..];
        let j = after.find("}}")?;
        let expr = after[..j].trim();
        let value = if let Some(k) = expr.strip_prefix("matrix.") {
            matrix.get(k).cloned()?
        } else {
            // Seules les expressions `matrix.` et `env.` se remplacent en local.
            env.get(expr.strip_prefix("env.")?).cloned().unwrap_or_default()
        };
        out.push_str(&value);
        rest = &after[j + 2..];
    }
    out.push_str(rest);
    Some(out)
}

/// Condition `if:` d'un job ou d'une étape : vraie en local sauf si elle lit le contexte GitHub
/// (`github.`, `secrets.`, `inputs.`) ou demande un échec ; `None` : à sauter.
fn runs_locally(cond: Option<&Value>) -> bool {
    let Some(c) = cond.and_then(text) else {
        return true;
    };
    let c = c.replace("${{", "").replace("}}", "");
    let c = c.trim();
    if c.is_empty() || c == "always()" || c == "success()" || c == "true" {
        return true;
    }
    !(c.contains("github.")
        || c.contains("secrets.")
        || c.contains("inputs.")
        || c.contains("failure()")
        || c.contains("cancelled()")
        || c == "false")
}

/// Première combinaison d'une matrice (`strategy.matrix`), hors `include` / `exclude`.
fn first_matrix(job: &Value) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    if let Some(m) = job
        .get("strategy")
        .and_then(|s| s.get("matrix"))
        .and_then(Value::as_mapping)
    {
        for (k, v) in m {
            let Some(k) = text(k) else { continue };
            if k == "include" || k == "exclude" {
                continue;
            }
            match v {
                Value::Sequence(s) => {
                    if let Some(first) = s.first() {
                        let value = text(first)
                            .unwrap_or_else(|| first.get("target").and_then(text).unwrap_or_default());
                        out.insert(k, value);
                    }
                }
                v => {
                    if let Some(t) = text(v) {
                        out.insert(k, t);
                    }
                }
            }
        }
        // `include` seul : sa première entrée.
        if out.is_empty()
            && let Some(Value::Sequence(inc)) = m.get(Value::String("include".into()))
            && let Some(Value::Mapping(first)) = inc.first()
        {
            for (k, v) in first {
                if let (Some(k), Some(v)) = (text(k), text(v)) {
                    out.insert(k, v);
                }
            }
        }
    }
    out
}

fn job_from(
    id: &str,
    job: &Value,
    prefix: &str,
    globals: &BTreeMap<String, String>,
    dir_key: &str,
    skipped: &mut Vec<String>,
) -> Option<Job> {
    let name = job.get("name").and_then(text).unwrap_or_else(|| id.to_string());
    if !runs_locally(job.get("if")) {
        skipped.push(format!(
            "job « {name} » : condition liée à GitHub ({})",
            job.get("if").and_then(text).unwrap_or_default()
        ));
        return None;
    }
    let matrix = first_matrix(job);
    let mut env = globals.clone();
    env.extend(env_map(job.get("env")));
    for (k, v) in &matrix {
        env.entry(format!("MATRIX_{}", k.to_uppercase().replace('-', "_")))
            .or_insert_with(|| v.clone());
    }
    let job_dir = job.get(dir_key).and_then(text).or_else(|| {
        job.get("defaults")
            .and_then(|d| d.get("run"))
            .and_then(|r| r.get("working-directory"))
            .and_then(text)
    });
    let mut steps = Vec::new();
    for (i, st) in job
        .get("steps")
        .and_then(Value::as_sequence)
        .into_iter()
        .flatten()
        .enumerate()
    {
        let label = st
            .get("name")
            .and_then(text)
            .or_else(|| st.get("uses").and_then(text))
            .unwrap_or_else(|| format!("étape {}", i + 1));
        if st.get("uses").is_some() {
            continue; // action GitHub : la machine locale a déjà ses outils
        }
        let Some(run) = st.get("run").and_then(text) else {
            continue;
        };
        if !runs_locally(st.get("if")) {
            skipped.push(format!("« {name} » › « {label} » : condition liée à GitHub"));
            continue;
        }
        let mut step_env = env.clone();
        step_env.extend(env_map(st.get("env")));
        let Some(run) = expand(&run, &matrix, &step_env) else {
            skipped.push(format!(
                "« {name} » › « {label} » : expression GitHub (secrets, contexte) sans équivalent local"
            ));
            continue;
        };
        let dir = st
            .get(if dir_key == "dir" {
                "dir"
            } else {
                "working-directory"
            })
            .and_then(text)
            .or_else(|| job_dir.clone())
            .and_then(|d| expand(&d, &matrix, &step_env));
        steps.push(Step {
            name: st
                .get("name")
                .and_then(text)
                .unwrap_or_else(|| run.lines().next().unwrap_or("").chars().take(60).collect()),
            run,
            dir,
            env: step_env,
            timeout_min: st
                .get(if dir_key == "dir" {
                    "timeout"
                } else {
                    "timeout-minutes"
                })
                .and_then(Value::as_u64)
                .map(|t| t.clamp(1, 240) as u32)
                .unwrap_or(DEFAULT_TIMEOUT_MIN),
        });
    }
    if steps.is_empty() {
        skipped.push(format!("job « {name} » : aucune commande à lancer en local"));
        return None;
    }
    Some(Job {
        id: format!("{prefix}{id}"),
        name,
        needs: list(job.get("needs"))
            .into_iter()
            .map(|n| format!("{prefix}{n}"))
            .collect(),
        steps,
    })
}

/// `.cadence/ci.yml`.
pub fn parse_cadence(yaml: &str) -> Result<Plan> {
    let doc: Value = serde_yaml::from_str(yaml).context(".cadence/ci.yml illisible")?;
    let globals = env_map(doc.get("env"));
    let mut plan = Plan {
        sources: vec![".cadence/ci.yml".into()],
        ..Plan::default()
    };
    let Some(jobs) = doc.get("jobs").and_then(Value::as_mapping) else {
        bail!(".cadence/ci.yml : section `jobs` absente.");
    };
    for (id, job) in jobs {
        let Some(id) = text(id) else { continue };
        if let Some(j) = job_from(&id, job, "", &globals, "dir", &mut plan.skipped) {
            plan.jobs.push(j);
        }
    }
    finish(plan)
}

/// Un workflow GitHub déclenché par une PR ou un push ; `None` sinon (release, planifié…).
pub fn parse_workflow(file: &str, yaml: &str, plan: &mut Plan) -> Result<()> {
    let doc: Value = serde_yaml::from_str(yaml).with_context(|| format!("{file} illisible"))?;
    // `on` est lu comme booléen par YAML 1.1 : les deux clés sont possibles.
    let on = doc.get("on").or_else(|| doc.get(Value::Bool(true)));
    let triggered = match on {
        Some(Value::String(s)) => s == "pull_request" || s == "push",
        Some(Value::Sequence(s)) => s
            .iter()
            .filter_map(text)
            .any(|t| t == "pull_request" || t == "push"),
        Some(Value::Mapping(m)) => m
            .keys()
            .filter_map(text)
            .any(|t| t == "pull_request" || t == "push"),
        _ => false,
    };
    if !triggered {
        plan.skipped.push(format!(
            "{file} : ni pull_request ni push (release, tâche planifiée…)"
        ));
        return Ok(());
    }
    let stem = file
        .rsplit('/')
        .next()
        .unwrap_or(file)
        .trim_end_matches(".yml")
        .trim_end_matches(".yaml");
    let globals = env_map(doc.get("env"));
    let before = plan.jobs.len();
    for (id, job) in doc.get("jobs").and_then(Value::as_mapping).into_iter().flatten() {
        let Some(id) = text(id) else { continue };
        if let Some(j) = job_from(
            &id,
            job,
            &format!("{stem}/"),
            &globals,
            "working-directory",
            &mut plan.skipped,
        ) {
            plan.jobs.push(j);
        }
    }
    if plan.jobs.len() > before {
        plan.sources.push(file.to_string());
    }
    Ok(())
}

/// Dépendances vérifiées : une dépendance sautée ou inconnue est retirée (le job part quand même).
pub fn finish(mut plan: Plan) -> Result<Plan> {
    let ids: Vec<String> = plan.jobs.iter().map(|j| j.id.clone()).collect();
    for j in &mut plan.jobs {
        j.needs.retain(|n| ids.contains(n));
    }
    // Pas de boucle : un ordre topologique doit exister.
    order(&plan.jobs)?;
    Ok(plan)
}

/// Ordre où lancer les jobs (Kahn) ; erreur en cas de boucle.
pub fn order(jobs: &[Job]) -> Result<Vec<String>> {
    let mut done: Vec<String> = Vec::new();
    let mut left: Vec<&Job> = jobs.iter().collect();
    while !left.is_empty() {
        let (ready, rest): (Vec<&Job>, Vec<&Job>) = left
            .into_iter()
            .partition(|j| j.needs.iter().all(|n| done.contains(n)));
        if ready.is_empty() {
            bail!(
                "Dépendances circulaires entre jobs : {}.",
                rest.iter().map(|j| j.id.as_str()).collect::<Vec<_>>().join(", ")
            );
        }
        done.extend(ready.iter().map(|j| j.id.clone()));
        left = rest;
    }
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_cadence_file() {
        let plan = parse_cadence(
            r#"
env: { CI: "true" }
jobs:
  ui:
    name: Écrans
    dir: ui
    steps:
      - run: pnpm install
      - name: Tests
        run: pnpm test
        timeout: 5
  serveur:
    needs: [ui, absent]
    steps:
      - run: cargo test
"#,
        )
        .unwrap();
        assert_eq!(plan.jobs.len(), 2);
        let ui = &plan.jobs[0];
        assert_eq!(ui.name, "Écrans");
        assert_eq!(ui.steps[0].dir.as_deref(), Some("ui"));
        assert_eq!(ui.steps[1].timeout_min, 5);
        assert_eq!(ui.steps[0].env["CI"], "true");
        assert_eq!(plan.jobs[1].needs, vec!["ui"], "dépendance inconnue retirée");
        assert_eq!(order(&plan.jobs).unwrap(), vec!["ui", "serveur"]);
    }

    #[test]
    fn reads_github_workflows_run_steps() {
        let mut plan = Plan::default();
        parse_workflow(
            ".github/workflows/ci.yml",
            r#"
name: CI
on:
  pull_request:
env:
  NODE_ENV: test
jobs:
  ui:
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: app } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
      - run: pnpm install --frozen-lockfile
      - name: Tests ${{ matrix.node }}
        run: pnpm test -- --env=${{ env.NODE_ENV }}
      - name: Publier
        if: github.event_name == 'push'
        run: pnpm publish
      - name: Avec secret
        run: echo ${{ secrets.TOKEN }}
    strategy:
      matrix:
        node: [22, 20]
  build:
    needs: ui
    if: ${{ github.ref == 'refs/heads/main' }}
    steps:
      - run: pnpm build
"#,
            &mut plan,
        )
        .unwrap();
        parse_workflow(
            ".github/workflows/release.yml",
            "on:\n  release:\njobs: {}\n",
            &mut plan,
        )
        .unwrap();
        let plan = finish(plan).unwrap();
        assert_eq!(plan.sources, vec![".github/workflows/ci.yml"]);
        assert_eq!(plan.jobs.len(), 1);
        let ui = &plan.jobs[0];
        assert_eq!(ui.id, "ci/ui");
        assert_eq!(ui.steps.len(), 2);
        assert_eq!(ui.steps[0].dir.as_deref(), Some("app"));
        assert_eq!(ui.steps[1].run, "pnpm test -- --env=test");
        assert_eq!(ui.steps[1].env["MATRIX_NODE"], "22");
        let skipped = plan.skipped.join("\n");
        assert!(skipped.contains("Publier"), "{skipped}");
        assert!(skipped.contains("Avec secret"), "{skipped}");
        assert!(skipped.contains("job « build »"), "{skipped}");
        assert!(skipped.contains("release.yml"), "{skipped}");
    }

    #[test]
    fn refuses_cycles() {
        let plan = parse_cadence(
            "jobs:\n  a: { needs: [b], steps: [{ run: x }] }\n  b: { needs: [a], steps: [{ run: y }] }\n",
        );
        assert!(plan.unwrap_err().to_string().contains("circulaires"));
    }
}
