//! Conventions de Cadence sur GitHub et forme des données rendues aux IA et à l'UI.
//!
//! - Type d'issue : label `type/feat|fix|chore|perf|docs`.
//! - État : `status/todo|doing|review` ; une issue fermée est « done ».
//! - Estimation : story points `sp/1|2|3|5|8|13` (suite de Fibonacci ; au-delà, on découpe).
//!   L'ancienne estimation en tailles `estimate/S|M|L|XL` est encore lue, plus jamais écrite.
//! - Priorité : `priority/0` (le socle : à faire avant tout, d'autres issues en dépendent), puis
//!   `priority/1` (la plus urgente) à `priority/5` (la moins urgente).
//! - Catégorie : `cat/<id>` (domaine › catégorie, voir `categories`) ; étape d'un pipeline :
//!   `etape/<id>`.
//! - Version : milestone semver (`0.1.2`) ; daté = sprint, sans date = palier de roadmap. La
//!   description du milestone donne son nom (premier titre `# Nom`) et ses thèmes (éléments de
//!   liste).
//! - Release : tag `<préfixe><version>` (`v0.1.2`), brouillon par défaut.

use anyhow::{Result, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const ISSUE_TYPES: [&str; 5] = ["feat", "fix", "chore", "perf", "docs"];
pub const ESTIMATES: [&str; 4] = ["S", "M", "L", "XL"];
/// Story points admis (suite de Fibonacci).
pub const STORY_POINTS: [u32; 6] = [1, 2, 3, 5, 8, 13];
/// Priorité la plus basse (0 = socle, 1 = la plus urgente).
pub const LOWEST_PRIORITY: u8 = 5;

/// Label `sp/<n>` d'une estimation, refusée hors de la suite de Fibonacci.
pub fn points_label(points: u32) -> Result<String> {
    if !STORY_POINTS.contains(&points) {
        bail!("{points} story points : valeurs admises 1, 2, 3, 5, 8 ou 13 (au-delà, découper l'issue).");
    }
    Ok(format!("sp/{points}"))
}

/// Label `priority/<n>`, de 0 (socle) à 5.
pub fn priority_label(priority: u8) -> Result<String> {
    if priority > LOWEST_PRIORITY {
        bail!("Priorité {priority} : de 0 (socle) à 5 (la moins urgente).");
    }
    Ok(format!("priority/{priority}"))
}

/// Remplace les labels de même préfixe (`sp/`, `priority/`, et l'ancien `estimate/` pour une
/// estimation) par `label`.
pub fn with_unique(labels: &[String], label: &str) -> Vec<String> {
    let prefix = label.split_once('/').map(|(p, _)| p).unwrap_or(label);
    let estimate = prefix == "sp";
    let mut out: Vec<String> = labels
        .iter()
        .filter(|l| {
            let other = l.split_once('/').map(|(p, _)| p).unwrap_or(l);
            other != prefix && !(estimate && other == "estimate")
        })
        .cloned()
        .collect();
    out.push(label.to_string());
    out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum IssueType {
    Feat,
    Fix,
    Chore,
    Perf,
    Docs,
}

impl IssueType {
    pub fn label(self) -> String {
        let slug = match self {
            IssueType::Feat => "feat",
            IssueType::Fix => "fix",
            IssueType::Chore => "chore",
            IssueType::Perf => "perf",
            IssueType::Docs => "docs",
        };
        format!("type/{slug}")
    }
}

/// État modifiable par label (« done » = fermer l'issue).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Todo,
    Doing,
    Review,
}

impl Status {
    pub fn label(self) -> &'static str {
        match self {
            Status::Todo => "status/todo",
            Status::Doing => "status/doing",
            Status::Review => "status/review",
        }
    }
}

/// Labels après changement d'état : retire tout `status/*`, ajoute le nouveau.
pub fn with_status(labels: &[String], status: Status) -> Vec<String> {
    let mut out: Vec<String> = labels
        .iter()
        .filter(|l| !l.starts_with("status/"))
        .cloned()
        .collect();
    out.push(status.label().to_string());
    out
}

/// Labels après ajout et retrait, sans doublon, dans l'ordre d'origine.
pub fn edit_labels(labels: &[String], add: &[String], remove: &[String]) -> Vec<String> {
    let mut out: Vec<String> = labels.iter().filter(|l| !remove.contains(l)).cloned().collect();
    for l in add {
        if !out.contains(l) {
            out.push(l.clone());
        }
    }
    out
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Issue {
    /// Dépôt de l'issue, `owner/name` (utile aux listes agrégées sur tous les dépôts suivis).
    pub repo: String,
    pub number: u32,
    pub title: String,
    /// `open` ou `closed`.
    pub state: String,
    /// `todo`, `doing`, `review` (labels) ou `done` (fermée).
    pub status: &'static str,
    #[serde(rename = "type")]
    pub issue_type: Option<String>,
    /// Ancienne estimation en tailles (`estimate/S|M|L|XL`), lue seulement.
    pub estimate: Option<String>,
    /// Story points (`sp/<n>`, suite de Fibonacci).
    pub points: Option<u32>,
    /// Priorité (`priority/<n>`) : 0 = socle, puis 1 (la plus urgente) à 5.
    pub priority: Option<u8>,
    /// Catégorie (`cat/<id>`, voir `list_categories`).
    pub category: Option<String>,
    /// Étape du pipeline de son domaine (`etape/<id>`), pour les domaines qui en ont un.
    pub stage: Option<String>,
    pub labels: Vec<String>,
    /// Titre du milestone (version).
    pub milestone: Option<String>,
    /// Numéro du milestone quand c'est un sprint (milestone daté) ; `None` sans version ou pour
    /// un palier. Clé stable du sprint (groupes de conversations de l'UI).
    pub sprint: Option<u32>,
    pub assignees: Vec<String>,
    pub author: Option<String>,
    pub comments: u32,
    pub url: String,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub closed_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    /// Type natif de GitHub (types d'issues d'une organisation : « Bug », « Feature », « Task »…).
    /// Sans label `type/*`, il donne aussi `type` (Bug → fix, Feature → feat, Task → chore…).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub native_type: Option<String>,
    /// Issue parente (sous-issues natives de GitHub), numéro dans le même dépôt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<u32>,
    /// Avancement des sous-issues natives de GitHub (au moins une sous-issue).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sub_issues: Option<SubIssues>,
    /// Issues ouvertes qui bloquent celle-ci (dépendances natives « blocked by » de GitHub).
    #[serde(skip_serializing_if = "is_zero")]
    pub blocked: u32,
    /// Numéros des issues qui la bloquent (dépendances natives), lus à la demande
    /// (`get_issue`, remplissage des sprints) : vide tant qu'ils n'ont pas été lus.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub blocked_by: Vec<u32>,
}

/// Avancement des sous-issues natives d'une issue.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SubIssues {
    pub total: u32,
    pub completed: u32,
}

fn is_zero(n: &u32) -> bool {
    *n == 0
}

/// Type conventionnel déduit d'un type natif de GitHub (noms anglais ou français).
pub fn type_of_native(name: &str) -> Option<&'static str> {
    match name.trim().to_lowercase().as_str() {
        "bug" | "anomalie" | "défaut" => Some("fix"),
        "feature" | "enhancement" | "fonctionnalité" | "evolution" | "évolution" => Some("feat"),
        "task" | "tâche" | "chore" => Some("chore"),
        "documentation" | "docs" => Some("docs"),
        "performance" | "perf" => Some("perf"),
        _ => None,
    }
}

/// Numéro d'issue à la fin d'une URL d'API `…/issues/<n>`.
fn number_of_issue_url(url: &str) -> Option<u32> {
    url.trim_end_matches('/').rsplit_once("/issues/")?.1.parse().ok()
}

fn str_of(v: &Value) -> Option<String> {
    v.as_str().map(str::to_string)
}

fn u32_of(v: &Value) -> u32 {
    v.as_u64().and_then(|n| u32::try_from(n).ok()).unwrap_or(0)
}

/// Vrai pour l'issue d'état des sprints automatiques (label `cadence/sprints`), masquée des listes.
pub fn is_state_issue(raw: &Value) -> bool {
    raw["labels"].as_array().is_some_and(|labels| {
        labels.iter().any(|l| {
            let name = l["name"].as_str().or_else(|| l.as_str());
            name == Some(crate::projet::STATE_LABEL) || name == Some(crate::planning::PLANNING_LABEL)
        })
    })
}

/// Vrai pour une pull request renvoyée par l'API issues.
pub fn is_pull_request(raw: &Value) -> bool {
    raw.get("pull_request").is_some_and(|v| !v.is_null())
}

/// `owner/name` d'une URL d'API `…/repos/<owner>/<name>`.
fn repo_of_api_url(url: &str) -> Option<String> {
    let (_, rest) = url.rsplit_once("/repos/")?;
    crate::config::normalize_repo(rest)
}

/// Issue d'un dépôt connu → forme Cadence.
pub fn issue_in(repo: &str, raw: &Value, with_body: bool) -> Issue {
    let mut issue = issue_from(raw, with_body);
    issue.repo = repo.to_string();
    issue
}

/// Issue de l'API REST → forme Cadence. `with_body` garde la description ; le dépôt est lu
/// dans `repository_url`.
pub fn issue_from(raw: &Value, with_body: bool) -> Issue {
    let labels: Vec<String> = raw["labels"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|l| l["name"].as_str().or_else(|| l.as_str()).map(str::to_string))
        .collect();
    let state = str_of(&raw["state"]).unwrap_or_else(|| "open".into());
    let status = if state == "closed" {
        "done"
    } else if labels.iter().any(|l| l == "status/review") {
        "review"
    } else if labels.iter().any(|l| l == "status/doing") {
        "doing"
    } else {
        "todo"
    };
    let suffix = |prefix: &str, allowed: &[&str]| {
        labels
            .iter()
            .filter_map(|l| l.strip_prefix(prefix))
            .find(|s| allowed.contains(s))
            .map(str::to_string)
    };
    let native_type = raw["type"]["name"]
        .as_str()
        .or_else(|| raw["type"].as_str())
        .map(str::to_string)
        .filter(|t| !t.trim().is_empty());
    Issue {
        repo: raw["repository_url"]
            .as_str()
            .and_then(repo_of_api_url)
            .unwrap_or_default(),
        number: u32_of(&raw["number"]),
        title: str_of(&raw["title"]).unwrap_or_default(),
        state,
        status,
        issue_type: suffix("type/", &ISSUE_TYPES).or_else(|| {
            native_type
                .as_deref()
                .and_then(type_of_native)
                .map(str::to_string)
        }),
        estimate: suffix("estimate/", &ESTIMATES),
        points: labels
            .iter()
            .filter_map(|l| l.strip_prefix("sp/")?.parse::<u32>().ok())
            .find(|n| STORY_POINTS.contains(n)),
        priority: labels
            .iter()
            .filter_map(|l| l.strip_prefix("priority/")?.parse::<u8>().ok())
            .find(|p| *p <= LOWEST_PRIORITY),
        category: labels
            .iter()
            .find_map(|l| l.strip_prefix(crate::categories::CATEGORY_PREFIX))
            .map(str::to_string),
        stage: labels
            .iter()
            .find_map(|l| l.strip_prefix(crate::categories::STAGE_PREFIX))
            .map(str::to_string),
        milestone: str_of(&raw["milestone"]["title"]),
        sprint: raw["milestone"]["due_on"]
            .as_str()
            .and_then(|_| raw["milestone"]["number"].as_u64())
            .and_then(|n| u32::try_from(n).ok()),
        assignees: raw["assignees"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|a| str_of(&a["login"]))
            .collect(),
        author: str_of(&raw["user"]["login"]),
        comments: u32_of(&raw["comments"]),
        url: str_of(&raw["html_url"]).unwrap_or_default(),
        created_at: str_of(&raw["created_at"]),
        updated_at: str_of(&raw["updated_at"]),
        closed_at: str_of(&raw["closed_at"]),
        body: with_body.then(|| str_of(&raw["body"]).unwrap_or_default()),
        native_type,
        parent: raw["parent_issue_url"].as_str().and_then(number_of_issue_url),
        sub_issues: Some(SubIssues {
            total: u32_of(&raw["sub_issues_summary"]["total"]),
            completed: u32_of(&raw["sub_issues_summary"]["completed"]),
        })
        .filter(|s| s.total > 0),
        blocked: u32_of(&raw["issue_dependencies_summary"]["blocked_by"]),
        blocked_by: Vec::new(),
        labels,
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Version {
    pub title: String,
    pub number: u32,
    /// `sprint` (milestone daté) ou `palier` (sans date).
    pub kind: &'static str,
    pub state: String,
    pub due_on: Option<String>,
    /// Nom de la version : premier titre markdown de la description (`# Cockpit Tauri`).
    pub name: Option<String>,
    /// Thèmes : éléments de liste de la description (paliers de roadmap).
    pub themes: Vec<String>,
    pub description: Option<String>,
    pub open_issues: u32,
    pub closed_issues: u32,
    pub closed_at: Option<String>,
    pub url: String,
}

pub fn version_from(raw: &Value) -> Version {
    let due_on = str_of(&raw["due_on"]);
    let description = str_of(&raw["description"]).filter(|d| !d.trim().is_empty());
    let text = description.as_deref().unwrap_or("");
    Version {
        title: str_of(&raw["title"]).unwrap_or_default(),
        number: u32_of(&raw["number"]),
        kind: if due_on.is_some() { "sprint" } else { "palier" },
        state: str_of(&raw["state"]).unwrap_or_else(|| "open".into()),
        due_on,
        name: name_of(text),
        themes: themes_of(text),
        description,
        open_issues: u32_of(&raw["open_issues"]),
        closed_issues: u32_of(&raw["closed_issues"]),
        closed_at: str_of(&raw["closed_at"]),
        url: str_of(&raw["html_url"]).unwrap_or_default(),
    }
}

/// Nom d'une version : le premier titre markdown de la description.
pub fn name_of(description: &str) -> Option<String> {
    description
        .lines()
        .map(str::trim)
        .find_map(|l| {
            l.strip_prefix('#')
                .map(|t| t.trim_start_matches('#').trim().to_string())
        })
        .filter(|t| !t.is_empty())
}

/// Thèmes d'un palier : les éléments de liste de la description (cases à cocher comprises).
pub fn themes_of(description: &str) -> Vec<String> {
    description
        .lines()
        .filter_map(|l| {
            let l = l.trim_start();
            let rest = l
                .strip_prefix("- ")
                .or_else(|| l.strip_prefix("* "))
                .or_else(|| l.strip_prefix("+ "))?;
            let rest = rest
                .trim_start_matches("[ ] ")
                .trim_start_matches("[x] ")
                .trim_start_matches("[X] ")
                .trim();
            (!rest.is_empty()).then(|| rest.to_string())
        })
        .collect()
}

/// Échéance d'un milestone pour l'API : `AAAA-MM-JJ` (ou un instant ISO) → midi UTC ce jour-là,
/// pour que GitHub (qui stocke un jour en heure du Pacifique) garde la même date. Chaîne vide :
/// `None` (retirer l'échéance, la version devient un palier).
pub fn due_on_param(value: &str) -> Result<Option<String>> {
    let value = value.trim();
    if value.is_empty() {
        return Ok(None);
    }
    if !crate::sprint::is_date(value) {
        bail!("Échéance invalide : « {value} ». Format attendu : AAAA-MM-JJ (ex. 2026-10-20).");
    }
    Ok(Some(format!("{}T12:00:00Z", &value[..10])))
}

/// Tag d'une version : `<préfixe><version>` ; la version peut déjà porter le préfixe.
pub fn tag_name(prefix: &str, version: &str) -> Result<String> {
    let v = version.trim();
    let v = if prefix.is_empty() {
        v
    } else {
        v.strip_prefix(prefix).unwrap_or(v)
    };
    if v.is_empty() || v.chars().any(|c| c.is_whitespace() || "~^:?*[\\".contains(c)) {
        bail!("Version invalide pour un tag : « {version} » (ex. 0.1.2).");
    }
    Ok(format!("{prefix}{v}"))
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Release {
    pub tag: String,
    /// Version sans le préfixe de tag (`v0.1.2` → `0.1.2`).
    pub version: String,
    pub name: Option<String>,
    pub draft: bool,
    pub prerelease: bool,
    pub url: String,
    pub created_at: Option<String>,
    pub published_at: Option<String>,
    pub author: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
}

pub fn release_from(raw: &Value, tag_prefix: &str, with_body: bool) -> Release {
    let tag = str_of(&raw["tag_name"]).unwrap_or_default();
    let version = if tag_prefix.is_empty() {
        tag.clone()
    } else {
        tag.strip_prefix(tag_prefix).unwrap_or(&tag).to_string()
    };
    Release {
        version,
        name: str_of(&raw["name"]).filter(|n| !n.trim().is_empty()),
        draft: raw["draft"].as_bool().unwrap_or(false),
        prerelease: raw["prerelease"].as_bool().unwrap_or(false),
        url: str_of(&raw["html_url"]).unwrap_or_default(),
        created_at: str_of(&raw["created_at"]),
        published_at: str_of(&raw["published_at"]),
        author: str_of(&raw["author"]["login"]),
        body: with_body.then(|| str_of(&raw["body"]).unwrap_or_default()),
        tag,
    }
}

/// Milestone désigné par son titre, avec ou sans préfixe de tag (`v0.1.2` ≡ `0.1.2`).
pub fn find_milestone<'a>(milestones: &'a [Value], wanted: &str, tag_prefix: &str) -> Option<&'a Value> {
    let norm = |s: &str| {
        let s = s.trim();
        let s = if tag_prefix.is_empty() {
            s
        } else {
            s.strip_prefix(tag_prefix).unwrap_or(s)
        };
        s.to_lowercase()
    };
    let wanted = norm(wanted);
    milestones
        .iter()
        .find(|m| m["title"].as_str().is_some_and(|t| norm(t) == wanted))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn raw() -> Value {
        json!({
            "number": 42, "title": "Connexion GitHub", "state": "open", "body": "## Contexte",
            "labels": [{"name": "type/feat"}, {"name": "status/doing"}, {"name": "estimate/M"}, {"name": "area/auth"}],
            "milestone": {"title": "0.1.2"}, "assignees": [{"login": "RemiSDV"}], "user": {"login": "RemiSDV"},
            "comments": 3, "html_url": "https://github.com/me/app/issues/42",
            "repository_url": "https://api.github.com/repos/me/app",
            "updated_at": "2026-10-01T10:00:00Z"
        })
    }

    #[test]
    fn maps_issues_with_conventions() {
        let issue = issue_from(&raw(), false);
        assert_eq!((issue.number, issue.status), (42, "doing"));
        assert_eq!(issue.issue_type.as_deref(), Some("feat"));
        assert_eq!(issue.estimate.as_deref(), Some("M"));
        assert_eq!(issue.milestone.as_deref(), Some("0.1.2"));
        assert_eq!(
            issue.sprint, None,
            "milestone sans échéance : un palier, pas un sprint"
        );
        let mut dated = raw();
        dated["milestone"] = json!({ "title": "0.1.2", "number": 3, "due_on": "2026-10-28T07:00:00Z" });
        assert_eq!(issue_from(&dated, false).sprint, Some(3));
        assert_eq!(issue.body, None);
        assert_eq!(issue.repo, "me/app");
        assert_eq!(issue_from(&raw(), true).body.as_deref(), Some("## Contexte"));
        assert_eq!(issue_in("me/autre", &raw(), false).repo, "me/autre");

        let mut closed = raw();
        closed["state"] = json!("closed");
        assert_eq!(issue_from(&closed, false).status, "done");
        assert!(!is_pull_request(&raw()));
        assert!(is_pull_request(&json!({"pull_request": {"url": "x"}})));
    }

    #[test]
    fn reads_story_points_and_priority() {
        let raw = json!({
            "number": 7, "title": "Socle", "state": "open",
            "labels": [{"name": "sp/5"}, {"name": "priority/0"}, {"name": "estimate/M"}],
        });
        let issue = issue_from(&raw, false);
        assert_eq!((issue.points, issue.priority), (Some(5), Some(0)));
        let odd = issue_from(
            &json!({ "number": 8, "labels": [{"name": "sp/4"}, {"name": "priority/9"}] }),
            false,
        );
        assert_eq!((odd.points, odd.priority), (None, None), "hors échelle : ignoré");

        assert_eq!(points_label(8).unwrap(), "sp/8");
        assert!(points_label(4).is_err() && points_label(21).is_err() && points_label(0).is_err());
        assert_eq!(priority_label(0).unwrap(), "priority/0");
        assert!(priority_label(6).is_err());

        let labels = vec![
            "type/feat".to_string(),
            "estimate/L".to_string(),
            "sp/3".to_string(),
            "priority/2".to_string(),
        ];
        assert_eq!(
            with_unique(&labels, "sp/5"),
            ["type/feat", "priority/2", "sp/5"],
            "l'ancienne taille disparaît"
        );
        assert_eq!(
            with_unique(&labels, "priority/1"),
            ["type/feat", "estimate/L", "sp/3", "priority/1"]
        );
    }

    #[test]
    fn reads_native_types_sub_issues_and_dependencies() {
        let raw = json!({
            "number": 7, "state": "open", "labels": [],
            "type": { "id": 1, "name": "Bug" },
            "parent_issue_url": "https://api.github.com/repos/me/app/issues/3",
            "sub_issues_summary": { "total": 4, "completed": 1, "percent_completed": 25 },
            "issue_dependencies_summary": { "blocked_by": 2, "total_blocked_by": 3, "blocking": 0 },
        });
        let issue = issue_from(&raw, false);
        assert_eq!(issue.native_type.as_deref(), Some("Bug"));
        assert_eq!(issue.issue_type.as_deref(), Some("fix"));
        assert_eq!(issue.parent, Some(3));
        assert_eq!(
            issue.sub_issues,
            Some(SubIssues {
                total: 4,
                completed: 1
            })
        );
        assert_eq!(issue.blocked, 2);
        // Un label `type/*` l'emporte sur le type natif.
        let labelled = issue_from(
            &json!({ "number": 8, "labels": [{ "name": "type/docs" }], "type": { "name": "Feature" } }),
            false,
        );
        assert_eq!(labelled.issue_type.as_deref(), Some("docs"));
        assert_eq!(type_of_native("Tâche"), Some("chore"));
        assert_eq!(type_of_native("Epic"), None);
        // Sans relations : rien n'est sérialisé.
        let plain = serde_json::to_value(issue_from(&json!({ "number": 9, "labels": [] }), false)).unwrap();
        for key in ["native_type", "parent", "sub_issues", "blocked", "blocked_by"] {
            assert!(plain.get(key).is_none(), "{key}");
        }
    }

    #[test]
    fn edits_labels() {
        let labels = vec!["type/fix".to_string(), "status/todo".to_string()];
        assert_eq!(
            with_status(&labels, Status::Review),
            ["type/fix", "status/review"]
        );
        let edited = edit_labels(
            &labels,
            &["area/ui".into(), "type/fix".into()],
            &["status/todo".into()],
        );
        assert_eq!(edited, ["type/fix", "area/ui"]);
        assert_eq!(IssueType::Perf.label(), "type/perf");
    }

    #[test]
    fn maps_versions_and_finds_milestones() {
        let ms = vec![
            json!({"title": "0.1.2", "number": 3, "due_on": "2026-10-20T00:00:00Z", "state": "open"}),
            json!({"title": "0.2.0", "number": 4, "due_on": null, "state": "open", "description": "- Rôles"}),
        ];
        assert_eq!(version_from(&ms[0]).kind, "sprint");
        assert_eq!(version_from(&ms[1]).kind, "palier");
        assert_eq!(
            find_milestone(&ms, "v0.2.0", "v").map(|m| m["number"].clone()),
            Some(json!(4))
        );
        assert!(find_milestone(&ms, "0.3.0", "v").is_none());
        let palier = version_from(&ms[1]);
        assert_eq!((palier.name, palier.themes), (None, vec!["Rôles".to_string()]));
    }

    #[test]
    fn reads_names_and_themes_of_versions() {
        let d = "# Travail à plusieurs\n- Rôles et permissions\n  * Revue assistée\n+ Multi-dépôts\ntexte\n- [ ] Coché";
        assert_eq!(name_of(d).as_deref(), Some("Travail à plusieurs"));
        assert_eq!(
            themes_of(d),
            ["Rôles et permissions", "Revue assistée", "Multi-dépôts", "Coché"]
        );
        assert_eq!(name_of("- seulement des thèmes"), None);
        assert_eq!(name_of("#   "), None);
    }

    #[test]
    fn normalizes_due_dates_and_tags() {
        assert_eq!(
            due_on_param("2026-10-20").unwrap().as_deref(),
            Some("2026-10-20T12:00:00Z")
        );
        assert_eq!(
            due_on_param("2026-10-20T07:00:00Z").unwrap().as_deref(),
            Some("2026-10-20T12:00:00Z")
        );
        assert_eq!(due_on_param("  ").unwrap(), None);
        assert!(
            due_on_param("20/10/2026")
                .unwrap_err()
                .to_string()
                .contains("AAAA-MM-JJ")
        );

        assert_eq!(tag_name("v", "0.1.2").unwrap(), "v0.1.2");
        assert_eq!(tag_name("v", "v0.1.2").unwrap(), "v0.1.2");
        assert_eq!(tag_name("", " 1.0.0 ").unwrap(), "1.0.0");
        assert_eq!(tag_name("release-", "2.0.0").unwrap(), "release-2.0.0");
        assert!(tag_name("v", "v").is_err());
        assert!(tag_name("v", "0.1 beta").is_err());
    }

    #[test]
    fn maps_releases() {
        let raw = json!({"tag_name": "v0.1.2", "name": "", "draft": true, "prerelease": false,
            "html_url": "https://github.com/me/app/releases/tag/v0.1.2", "author": {"login": "RemiSDV"},
            "body": "## Notes"});
        let r = release_from(&raw, "v", false);
        assert_eq!(
            (r.tag.as_str(), r.version.as_str(), r.draft, r.name),
            ("v0.1.2", "0.1.2", true, None)
        );
        assert_eq!(r.body, None);
        assert_eq!(release_from(&raw, "", true).version, "v0.1.2");
        assert_eq!(release_from(&raw, "v", true).body.as_deref(), Some("## Notes"));
    }
}
