//! Suivi du projet : âge des étapes d'attente (relances), équipe et charge, « Quoi de neuf »
//! depuis la dernière visite.

use super::*;

/// Pages d'issues lues au plus par les synthèses (100 issues par page).
const SUMMARY_PAGES: u32 = 3;

/// Date `AAAA-MM-JJ` d'un horodatage ISO.
fn day_of(ts: &str) -> &str {
    ts.get(..10).unwrap_or(ts)
}

/// Horodatage ISO complet d'une date ou d'un instant donné par l'écran.
pub(crate) fn since_iso(since: &str) -> Result<String> {
    let since = since.trim();
    if sprint::days_between(day_of(since), day_of(since)).is_none() {
        bail!("Date invalide : « {since} ». Attendu : AAAA-MM-JJ ou un horodatage ISO 8601.");
    }
    Ok(if since.len() == 10 {
        format!("{since}T00:00:00Z")
    } else {
        since.to_string()
    })
}

/// Étape de l'issue dans le pipeline de son domaine, avec son libellé et son drapeau d'attente.
fn stage_def<'a>(
    domains: &'a [categories::DomainView],
    issue: &model::Issue,
) -> Option<&'a categories::Stage> {
    let stage = issue.stage.as_deref()?;
    let (domain, _) = categories::find(domains, issue.category.as_deref()?)?;
    domain.pipeline.as_ref()?.iter().find(|s| s.id == stage)
}

impl GestionProjet {
    /// Issues brutes modifiées depuis `since` (toutes, sinon), sans pull requests ni issues
    /// cachées, au plus `SUMMARY_PAGES` pages.
    async fn raw_issues(&self, repo: &str, state: &str, since: Option<&str>) -> Result<Vec<Value>> {
        let mut out = Vec::new();
        for page in 1..=SUMMARY_PAGES {
            let mut query = vec![
                ("state", state.to_string()),
                ("per_page", "100".to_string()),
                ("page", page.to_string()),
                ("sort", "updated".to_string()),
            ];
            if let Some(since) = since {
                query.push(("since", since.to_string()));
            }
            let res = self.gh.get_page(&format!("/repos/{repo}/issues"), &query).await?;
            out.extend(
                res.body
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|raw| !model::is_pull_request(raw) && !model::is_state_issue(raw))
                    .cloned(),
            );
            if !res.has_next {
                break;
            }
        }
        Ok(out)
    }

    /// Instant où le label `label` a été posé sur l'issue pour la dernière fois (événements).
    async fn labeled_at(&self, repo: &str, number: u32, label: &str) -> Result<Option<String>> {
        let mut last = None;
        for page in 1..=SUMMARY_PAGES {
            let res = self
                .gh
                .get_page(
                    &format!("/repos/{repo}/issues/{number}/events"),
                    &[("per_page", "100".into()), ("page", page.to_string())],
                )
                .await?;
            for e in res.body.as_array().into_iter().flatten() {
                if e["event"] == "labeled" && e["label"]["name"].as_str() == Some(label) {
                    last = e["created_at"].as_str().map(str::to_string);
                }
            }
            if !res.has_next {
                break;
            }
        }
        Ok(last)
    }

    /// Âge de l'étape des issues ouvertes d'un domaine à pipeline : depuis quand elles sont à leur
    /// étape et, pour une étape d'attente (`wait`), si le délai de relance est dépassé.
    pub(crate) async fn do_stage_ages(&self, p: StageAgesParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let settings = self.settings();
        let today = sprint::today();
        let config = self
            .load_project(&repo)
            .await?
            .map(|p| p.state.categories)
            .unwrap_or_default();
        let domains = categories::resolve(&config);
        let issues: Vec<model::Issue> = if p.numbers.is_empty() {
            self.raw_issues(&repo, "open", None)
                .await?
                .iter()
                .map(|raw| model::issue_in(&repo, raw, false))
                .collect()
        } else {
            let mut out = Vec::new();
            for n in &p.numbers {
                out.push(model::issue_in(&repo, &self.raw_issue(&repo, *n).await?, false));
            }
            out
        };
        let mut rows = Vec::new();
        for issue in issues.iter().filter(|i| i.state == "open") {
            let Some(stage) = stage_def(&domains, issue) else {
                continue;
            };
            // Les événements ne sont lus que pour les étapes d'attente (une requête par issue).
            let since = if stage.wait {
                let label = format!("{}{}", categories::STAGE_PREFIX, stage.id);
                self.labeled_at(&repo, issue.number, &label)
                    .await
                    .unwrap_or(None)
                    .or_else(|| issue.created_at.clone())
            } else {
                None
            };
            let days = since
                .as_deref()
                .and_then(|s| sprint::days_between(day_of(s), &today))
                .map(|d| d.max(0));
            let overdue = stage.wait && days.is_some_and(|d| d >= i64::from(settings.relance_days));
            rows.push(json!({
                "number": issue.number,
                "title": issue.title,
                "category": issue.category,
                "stage": stage.id,
                "stage_label": stage.label,
                "wait": stage.wait,
                "since": since,
                "days": days,
                "overdue": overdue,
                "assignees": issue.assignees,
            }));
        }
        // Les plus en retard d'abord.
        rows.sort_by_key(|r| std::cmp::Reverse(r["days"].as_i64().unwrap_or(-1)));
        Ok(json!({
            "repo": repo,
            "today": today,
            "relance_days": settings.relance_days,
            "overdue": rows.iter().filter(|r| r["overdue"] == true).count(),
            "issues": rows,
        }))
    }

    /// Enregistre l'équipe (capacité par personne et par sprint) dans l'issue d'état.
    pub(crate) async fn do_team_save(&self, p: TeamSaveParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let team = projet::check_team(p.members)?;
        let project = self
            .edit_state(&repo, move |state| {
                state.team = team;
                Ok(())
            })
            .await?;
        Ok(json!({ "repo": repo, "team": project.state.team }))
    }

    /// Ce qui a changé depuis `since` : issues fermées et créées, réponses du client reçues, PR
    /// fusionnées, PR à la CI rouge ou en attente de revue, releases livrées.
    pub(crate) async fn do_whats_new(&self, p: WhatsNewParams) -> Result<Value> {
        let repo = self.repo(&p.repo)?;
        let since = since_iso(&p.since)?;
        let after = |ts: &Value| ts.as_str().is_some_and(|t| t >= since.as_str());
        let raws = self.raw_issues(&repo, "all", Some(&since)).await?;
        let mut closed = Vec::new();
        let mut opened = Vec::new();
        let mut answers = Vec::new();
        for raw in &raws {
            let issue = model::issue_in(&repo, raw, false);
            let brief = json!({
                "number": issue.number,
                "title": issue.title,
                "assignees": issue.assignees,
                "author": issue.author,
            });
            if issue.state == "closed" && after(&raw["closed_at"]) {
                closed.push(brief.clone());
            }
            if after(&raw["created_at"]) {
                opened.push(brief.clone());
            }
            if issue.state == "open" && issue.stage.as_deref() == Some("reponse-recue") {
                answers.push(brief);
            }
        }
        let mut errors = Vec::new();
        let pulls = match self.pulls_in(&repo, StateFilter::All).await {
            Ok(list) => list,
            Err(err) => {
                errors.push(format!("pull requests : {err:#}"));
                Vec::new()
            }
        };
        let pr = |p: &pulls::PullRequest| json!({ "number": p.number, "title": p.title, "author": p.author, "issues": p.issues });
        let merged: Vec<Value> = pulls
            .iter()
            .filter(|p| p.state == "merged" && p.updated_at.as_deref().is_some_and(|u| u >= since.as_str()))
            .map(pr)
            .collect();
        let failing: Vec<Value> = pulls
            .iter()
            .filter(|p| matches!(p.state, "open" | "draft") && p.ci.state == "failure")
            .map(pr)
            .collect();
        let to_review: Vec<Value> = pulls
            .iter()
            .filter(|p| p.state == "open" && p.approvals == 0 && p.changes_requested == 0)
            .map(pr)
            .collect();
        let releases: Vec<Value> = self
            .load_project(&repo)
            .await
            .ok()
            .flatten()
            .map(|project| {
                project
                    .state
                    .sprints
                    .iter()
                    .filter_map(|s| {
                        let r = s.release.as_ref()?;
                        let at = r.merged_at.as_deref()?;
                        (at >= since.as_str()).then(|| {
                            json!({
                                "version": s.version,
                                "tag": r.tag,
                                "pull_request": r.pull_request,
                                "merged_at": at,
                            })
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        let total = closed.len() + opened.len() + answers.len() + merged.len() + releases.len();
        let mut out = json!({
            "repo": repo,
            "since": since,
            "now": sprint::now_iso(),
            "total": total,
            "closed": closed,
            "opened": opened,
            "answers": answers,
            "merged": merged,
            "failing": failing,
            "to_review": to_review,
            "releases": releases,
        });
        if !errors.is_empty() {
            out["errors"] = json!(errors);
        }
        Ok(out)
    }
}
