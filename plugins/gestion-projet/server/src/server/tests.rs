use super::*;

fn server(repos: &[&str]) -> GestionProjet {
    let env = Env {
        token: None,
        repos: repos.iter().map(|r| r.to_string()).collect(),
        settings: Settings::default(),
        api_url: "http://127.0.0.1:9".into(),
    };
    GestionProjet::new(&env).unwrap()
}

fn text(r: &CallToolResult) -> String {
    format!("{:?}", r.content)
}

#[test]
fn validates_repo_names_and_logins() {
    assert!(valid_repo_name("mon-projet_2.web"));
    for bad in ["", ".", "..", "mon projet", "a/b", &"x".repeat(101)] {
        assert!(!valid_repo_name(bad), "{bad}");
    }
    assert!(valid_login("Remi-SDV"));
    for bad in ["", "a b", "a_b", "@x", &"x".repeat(40)] {
        assert!(!valid_login(bad), "{bad}");
    }
}

#[tokio::test]
async fn collaborators_need_a_followed_repo() {
    let s = server(&["me/app"]);
    let r = s
        .invite_collaborator(Parameters(InviteParams {
            repo: "me/other".into(),
            login: "ami".into(),
            permission: None,
        }))
        .await
        .unwrap();
    assert_eq!(r.is_error, Some(true));
    assert!(text(&r).contains("non suivi"), "{}", text(&r));
    let r = s
        .create_repo(Parameters(CreateRepoParams {
            name: "mauvais nom".into(),
            owner: None,
            description: None,
            private: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("Nom de dépôt invalide"), "{}", text(&r));
}

#[test]
fn declares_every_tool() {
    let names: Vec<String> = server(&[])
        .tool_router
        .list_all()
        .into_iter()
        .map(|t| t.name.to_string())
        .collect();
    for expected in [
        "get_account",
        "list_account_repos",
        "create_repo",
        "list_collaborators",
        "invite_collaborator",
        "remove_collaborator",
        "get_repository",
        "list_issues",
        "get_issue",
        "create_issue",
        "update_issue",
        "add_comment",
        "list_milestones",
        "create_milestone",
        "update_milestone",
        "list_pull_requests",
        "get_pull_request",
        "create_pull_request",
        "update_pull_request",
        "mark_pull_request_ready",
        "list_releases",
        "create_release",
        "sprint_summary",
        "project_start",
        "project_pause",
        "project_resume",
        "project_set_duration",
        "project_close_sprint",
        "project_ship_release",
        "sprint_issues",
        "sprint_backlog",
        "roadmap",
        "jalon_save",
        "jalon_delete",
        "jalon_issues",
        "list_designs",
        "get_design",
        "design_add",
        "design_update",
        "design_delete",
        "planning_get",
        "planning_save",
        "architecture_get",
        "architecture_templates",
        "architecture_save",
        "get_pull_request_diff",
        "review_pull_request",
        "merge_pull_request",
        "docs_list",
        "docs_read",
        "docs_search",
        "docs_upload",
        "docs_mkdir",
        "docs_move",
        "docs_delete",
        "docs_bytes",
        "docs_table",
        "docs_write",
        "stage_ages",
        "team_save",
        "whats_new",
    ] {
        assert!(names.iter().any(|n| n == expected), "outil {expected} absent");
    }
}

#[test]
fn every_repo_tool_takes_repo() {
    for tool in server(&[]).tool_router.list_all() {
        let props = tool.input_schema.get("properties").and_then(Value::as_object);
        let required: Vec<&str> = tool
            .input_schema
            .get("required")
            .and_then(Value::as_array)
            .map(|r| r.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();
        match tool.name.as_ref() {
            "get_account" | "list_account_repos" | "create_repo" | "architecture_templates" => {}
            // `repo` absent : tous les dépôts suivis.
            "list_issues" | "list_pull_requests" => {
                assert!(props.is_some_and(|p| p.contains_key("repo")), "{}", tool.name);
                assert!(!required.contains(&"repo"), "{}", tool.name);
            }
            name => assert!(required.contains(&"repo"), "{name} : `repo` obligatoire attendu"),
        }
    }
}

#[test]
fn marks_ui_only_tools() {
    let tools = server(&[]).tool_router.list_all();
    for name in [
        "get_account",
        "list_account_repos",
        "create_repo",
        "list_collaborators",
        "invite_collaborator",
        "remove_collaborator",
        "design_delete",
    ] {
        let tool = tools.iter().find(|t| t.name == name).unwrap();
        let meta = tool.meta.as_ref().expect("_meta");
        assert_eq!(meta.0.get("cadence/visibility"), Some(&json!("ui")));
    }
    // Ouverts à l'IA : on peut tout demander depuis le chat.
    for name in [
        "list_issues",
        "sprint_summary",
        "project_set_duration",
        "design_add",
        "review_pull_request",
    ] {
        let tool = tools.iter().find(|t| t.name == name).unwrap();
        assert!(tool.meta.is_none(), "{name} devrait être visible de l'IA");
    }
}

/// R01 : Cadence ne demande pas d'accord en mode « Demander » pour un outil déclaré en lecture
/// seule. Chaque outil annonce donc `readOnlyHint` ; une écriture annonce aussi
/// `destructiveHint` et `idempotentHint`.
#[test]
fn annotates_every_tool() {
    let tools = server(&[]).tool_router.list_all();
    assert!(tools.len() >= 44);
    for tool in &tools {
        let name = tool.name.as_ref();
        let a = tool
            .annotations
            .as_ref()
            .unwrap_or_else(|| panic!("{name} : annotations absentes"));
        let read_only = a
            .read_only_hint
            .unwrap_or_else(|| panic!("{name} : readOnlyHint absent"));
        // Les outils qui écrivent sur un dépôt (événement `sync.updated`) ne sont jamais en lecture seule.
        if WRITE_TOOLS.contains(&name) {
            assert!(!read_only, "{name} écrit sur le dépôt");
        }
        if read_only {
            assert!(
                name.starts_with("get_")
                    || name.starts_with("list_")
                    || name.ends_with("_get")
                    || matches!(
                        name,
                        "sprint_summary"
                            | "sprint_backlog"
                            | "roadmap"
                            | "architecture_templates"
                            | "docs_list"
                            | "docs_read"
                            | "docs_search"
                            | "docs_bytes"
                            | "docs_table"
                            | "stage_ages"
                            | "whats_new"
                    ),
                "{name} déclaré en lecture seule"
            );
        } else {
            assert!(a.destructive_hint.is_some(), "{name} : destructiveHint absent");
            assert!(a.idempotent_hint.is_some(), "{name} : idempotentHint absent");
        }
        // Le champ arrive à l'hôte sous son nom MCP.
        let wire = serde_json::to_value(tool).unwrap();
        assert_eq!(wire["annotations"]["readOnlyHint"], json!(read_only), "{name}");
    }
    let hint = |name: &str| {
        let t = tools.iter().find(|t| t.name == name).unwrap();
        t.annotations.clone().unwrap()
    };
    // Les lectures de la recette (cartes d'accord à tort en « Demander »).
    for name in [
        "get_repository",
        "sprint_summary",
        "get_issue",
        "list_pull_requests",
        "architecture_get",
        "get_pull_request",
        "get_pull_request_diff",
        "sprint_backlog",
        "roadmap",
        "planning_get",
        "architecture_templates",
    ] {
        assert_eq!(hint(name).read_only_hint, Some(true), "{name}");
    }
    for name in [
        "merge_pull_request",
        "jalon_delete",
        "design_delete",
        "update_issue",
        "update_milestone",
        "project_close_sprint",
        "project_ship_release",
    ] {
        assert_eq!(hint(name).destructive_hint, Some(true), "{name}");
    }
    for name in [
        "create_issue",
        "add_comment",
        "create_pull_request",
        "review_pull_request",
    ] {
        assert_eq!(hint(name).destructive_hint, Some(false), "{name}");
    }
}

#[tokio::test]
async fn explains_missing_repo_and_token() {
    let r = server(&[])
        .list_issues(Parameters(ListIssuesParams::default()))
        .await
        .unwrap();
    assert_eq!(r.is_error, Some(true));
    assert!(text(&r).contains("Aucun dépôt choisi"));

    let r = server(&["me/app"])
        .get_issue(Parameters(GetIssueParams {
            repo: "other/lib".into(),
            number: 1,
            comments: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("non suivi"), "{}", text(&r));

    let r = server(&["me/app"])
        .get_repository(Parameters(RepoParams {
            repo: "pas un dépôt".into(),
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("Dépôt invalide"));

    let r = server(&["me/app"])
        .list_issues(Parameters(ListIssuesParams {
            repo: Some("ME/App".into()),
            ..Default::default()
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("GitHub n'est pas connecté"), "{}", text(&r));

    // Tous les dépôts : chacun échoue, l'erreur est remontée.
    let r = server(&["me/app", "me/site"])
        .list_issues(Parameters(ListIssuesParams::default()))
        .await
        .unwrap();
    assert_eq!(r.is_error, Some(true));
    assert!(text(&r).contains("GitHub n'est pas connecté"));
}

#[test]
fn follows_cadence_notifications() {
    let s = server(&["me/app"]);
    assert!(s.apply_notification(
        REPOS_NOTIFICATION,
        Some(&json!({ "repos": ["me/site", "org/lib"] }))
    ));
    assert_eq!(s.followed(), ["me/site", "org/lib"]);
    assert!(s.repo("ORG/lib").is_ok_and(|r| r == "org/lib"));
    assert!(s.repo("me/app").is_err());

    assert!(s.apply_notification(
        SETTINGS_NOTIFICATION,
        Some(&json!({ "settings": { "tag_prefix": "" } }))
    ));
    assert_eq!(s.settings().tag_prefix, "");

    // Notification illisible : l'état ne change pas.
    assert!(s.apply_notification(REPOS_NOTIFICATION, Some(&json!(42))));
    assert_eq!(s.followed().len(), 2);
    assert!(!s.apply_notification("notifications/autre", None));
}

#[tokio::test]
async fn validates_inputs_before_calling_github() {
    let s = server(&["me/app"]);
    let r = s
        .create_milestone(Parameters(MilestoneParams {
            repo: "me/app".into(),
            title: "0.1.3".into(),
            description: None,
            due_on: Some("20/10/2026".into()),
            state: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("AAAA-MM-JJ"), "{}", text(&r));

    // Story points hors de la suite de Fibonacci, priorité hors de 0..5 : refus lisible.
    let r = s
        .create_issue(Parameters(CreateIssueParams {
            repo: "me/app".into(),
            title: "Export PDF".into(),
            body: None,
            issue_type: None,
            status: None,
            points: Some(4),
            priority: None,
            category: None,
            labels: vec![],
            milestone: None,
            assignees: vec![],
            parent: None,
            blocked_by: vec![],
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("1, 2, 3, 5, 8 ou 13"), "{}", text(&r));
    let r = s
        .update_issue(Parameters(UpdateIssueParams {
            repo: "me/app".into(),
            number: 3,
            title: None,
            body: None,
            state: None,
            state_reason: None,
            status: None,
            points: None,
            priority: Some(7),
            labels: None,
            add_labels: vec![],
            remove_labels: vec![],
            milestone: None,
            assignees: None,
            category: None,
            stage: None,
            stage_note: None,
            parent: None,
            add_blocked_by: vec![],
            remove_blocked_by: vec![],
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("de 0 (socle) à 5"), "{}", text(&r));

    let r = s
        .update_milestone(Parameters(UpdateMilestoneParams {
            repo: "me/app".into(),
            title: "0.1.3".into(),
            new_title: None,
            description: None,
            due_on: None,
            state: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("Rien à modifier"), "{}", text(&r));

    let r = s
        .create_release(Parameters(CreateReleaseParams {
            repo: "me/app".into(),
            version: "0.1 beta".into(),
            notes: "## Notes".into(),
            target: None,
            draft: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("Version invalide"), "{}", text(&r));

    let r = s
        .create_pull_request(Parameters(CreatePullRequestParams {
            repo: "me/app".into(),
            title: " ".into(),
            head: "feat/1-x".into(),
            base: None,
            body: None,
            draft: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("Titre de pull request vide"), "{}", text(&r));

    // Sprints automatiques : durée et capacité vérifiées avant GitHub.
    let r = s
        .project_start(Parameters(ProjectStartParams {
            repo: "me/app".into(),
            duration_days: 0,
            capacity: 20,
            first_version: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("de 1 à 90"), "{}", text(&r));
    let r = s
        .project_start(Parameters(ProjectStartParams {
            repo: "me/app".into(),
            duration_days: 14,
            capacity: 0,
            first_version: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("Capacité invalide"), "{}", text(&r));
    let r = s
        .project_set_duration(Parameters(ProjectDurationParams {
            repo: "me/app".into(),
            duration_days: 120,
            apply: DurationApply::Next,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("de 1 à 90"), "{}", text(&r));

    // Jalons : nom et modifications vérifiés avant GitHub.
    let r = s
        .jalon_save(Parameters(JalonSaveParams {
            repo: "me/app".into(),
            id: None,
            name: "  ".into(),
            description: None,
            position: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("Nom de jalon vide"), "{}", text(&r));
    let r = s
        .jalon_issues(Parameters(JalonIssuesParams {
            repo: "me/app".into(),
            id: "mvp".into(),
            add: vec![],
            remove: vec![],
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("Rien à modifier"), "{}", text(&r));

    // Designs : lien claude.ai exigé ; planning vérifié avant GitHub.
    let r = s
        .design_add(Parameters(DesignAddParams {
            repo: "me/app".into(),
            name: "Accueil".into(),
            url: "https://example.com/design".into(),
            description: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("lien claude.ai"), "{}", text(&r));
    let mut planning = crate::planning::Planning::default();
    planning.tasks.push(crate::planning::Task {
        id: "t1".into(),
        name: "Étude".into(),
        phase: String::new(),
        start: "2026-10-20".into(),
        end: "2026-10-01".into(),
        people: vec![],
        depends: vec![],
        progress: 0,
        milestone: false,
        issue: None,
        notes: String::new(),
    });
    let r = s
        .planning_save(Parameters(PlanningSaveParams {
            repo: "me/app".into(),
            planning,
            base_revision: 0,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("avant de commencer"), "{}", text(&r));

    // Architecture vérifiée avant GitHub.
    let mut architecture = crate::architecture::Architecture::default();
    architecture.links.push(crate::architecture::Link {
        from: "web".into(),
        to: "api".into(),
        label: String::new(),
    });
    let r = s
        .architecture_save(Parameters(ArchitectureSaveParams {
            repo: "me/app".into(),
            architecture,
            message: "test".into(),
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("n'existe pas"), "{}", text(&r));

    let r = s
        .sprint_summary(Parameters(SprintSummaryParams {
            repo: "other/lib".into(),
            version: None,
        }))
        .await
        .unwrap();
    assert!(text(&r).contains("non suivi"), "{}", text(&r));
}

#[tokio::test]
async fn lists_pull_requests_of_every_followed_repo() {
    let r = server(&[])
        .list_pull_requests(Parameters(ListPullRequestsParams::default()))
        .await
        .unwrap();
    assert!(text(&r).contains("Aucun dépôt choisi"));
    // Chaque dépôt échoue (pas de jeton) : l'erreur est remontée.
    let r = server(&["me/app", "me/site"])
        .list_pull_requests(Parameters(ListPullRequestsParams::default()))
        .await
        .unwrap();
    assert_eq!(r.is_error, Some(true));
    assert!(text(&r).contains("GitHub n'est pas connecté"), "{}", text(&r));
}

/* ---------- Sprints automatiques sur un faux GitHub ---------- */

pub(super) const CRM: &str = "Remisdv/Go-Alternance-CRM-POC";

/// Dépôt réel Remisdv/Go-Alternance-CRM-POC : 23 issues sans version (V1 et V2), une PR, et
/// l'issue d'état #24 « idle » créée par les jalons de la roadmap, sprints jamais démarrés.
pub(crate) async fn crm() -> (GestionProjet, Arc<Mutex<crate::fake_github::Repo>>) {
    let mut issues: Vec<Value> =
        serde_json::from_str(include_str!("../../fixtures/go-alternance-crm-poc/issues.json")).unwrap();
    for i in &mut issues {
        if i["number"] == 24 {
            i["body"] = json!(include_str!("../../fixtures/go-alternance-crm-poc/issue-24.md"));
        }
    }
    let (url, fake) = crate::fake_github::start(crate::fake_github::Repo::new(CRM, issues)).await;
    let env = Env {
        token: Some("test".into()),
        repos: vec![CRM.into()],
        settings: Settings::default(),
        api_url: url,
    };
    (GestionProjet::new(&env).unwrap(), fake)
}

fn data(r: &CallToolResult) -> Value {
    assert_ne!(r.is_error, Some(true), "{}", text(r));
    r.structured_content.clone().expect("résultat structuré")
}

async fn summary(s: &GestionProjet) -> Value {
    data(
        &s.sprint_summary(Parameters(SprintSummaryParams {
            repo: CRM.into(),
            version: None,
        }))
        .await
        .unwrap(),
    )
}

fn sprint_issues(fake: &Mutex<crate::fake_github::Repo>, version: &str) -> Vec<u64> {
    let f = fake.lock().unwrap();
    let mut out: Vec<u64> = f
        .issues
        .iter()
        .filter(|i| i["milestone"]["title"] == version)
        .filter_map(|i| i["number"].as_u64())
        .collect();
    out.sort();
    out
}

fn labels_of(fake: &Mutex<crate::fake_github::Repo>, number: u64) -> Vec<String> {
    let f = fake.lock().unwrap();
    f.issue(number).unwrap()["labels"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|l| l["name"].as_str().map(str::to_string))
        .collect()
}

fn review(number: u32, event: ReviewEvent, body: &str) -> Parameters<ReviewParams> {
    Parameters(ReviewParams {
        repo: CRM.into(),
        number,
        event,
        body: body.into(),
        comments: vec![],
    })
}

fn merge(
    number: u32,
    method: Option<MergeMethod>,
    delete_branch: bool,
    close_issues: Vec<u32>,
) -> Parameters<MergeParams> {
    Parameters(MergeParams {
        repo: CRM.into(),
        number,
        method,
        delete_branch,
        close_issues,
    })
}

/// « Relire et valider » : revue de chaque PR, puis fusion des validées (squash par défaut),
/// issues fermées comme terminées, branche supprimée ; changements demandés sur les autres.
#[tokio::test]
async fn reviews_then_merges_validated_tasks() {
    let (s, fake) = crm().await;
    {
        let mut f = fake.lock().unwrap();
        f.branches.insert("release/0.1.0".into(), "r010".into());
        f.add_pull(
            30,
            "chore/1-socle",
            "release/0.1.0",
            "Socle du projet.\n\nFerme #1",
            "dev",
        );
        f.add_pull(31, "feat/2-fiches", "release/0.1.0", "Ferme #2", "cadence-bot");
        f.add_pull(32, "release/0.1.0", "main", "Livraison du sprint 0.1.0", "dev");
        f.add_pull(33, "feat/4-relances", "release/0.1.0", "Ferme #4", "dev");
        f.pulls.last_mut().unwrap()["draft"] = json!(true);
        for n in [1, 2, 3] {
            let issue = f.issues.iter_mut().find(|i| i["number"] == n).unwrap();
            issue["labels"] = json!([{ "name": "type/feat" }, { "name": "status/review" }]);
        }
    }

    // Verdicts : approbation, et changements demandés sur une PR du compte connecté (GitHub
    // refuse : publiés en commentaire).
    let approved = data(
        &s.review_pull_request(review(30, ReviewEvent::Approve, "✅ Critères remplis."))
            .await
            .unwrap(),
    );
    assert_eq!(approved["event"], "APPROVE");
    let refused = data(
        &s.review_pull_request(review(31, ReviewEvent::RequestChanges, "❌ Test manquant."))
            .await
            .unwrap(),
    );
    assert_eq!(refused["event"], "COMMENT", "{refused}");
    assert!(refused["note"].as_str().unwrap().contains("même compte"));
    let empty = s
        .review_pull_request(review(30, ReviewEvent::Comment, "  "))
        .await
        .unwrap();
    assert!(text(&empty).contains("sans synthèse"), "{}", text(&empty));
    {
        let f = fake.lock().unwrap();
        let events: Vec<&str> = f.reviews.iter().filter_map(|r| r["event"].as_str()).collect();
        assert_eq!(events, ["APPROVE", "COMMENT"]);
        assert!(
            f.reviews[1]["body"]
                .as_str()
                .unwrap()
                .starts_with("**✋ Changements demandés**")
        );
    }

    // Fusion de la validée : squash (réglage par défaut), branche supprimée, issue déclarée
    // (#1) et issue de la tâche (#3) fermées comme terminées, sans label status/*.
    let merged = data(
        &s.merge_pull_request(merge(30, None, true, vec![3]))
            .await
            .unwrap(),
    );
    assert_eq!(
        (
            &merged["method"],
            &merged["base"],
            &merged["closed_issues"],
            &merged["branch_deleted"]
        ),
        (
            &json!("squash"),
            &json!("release/0.1.0"),
            &json!([3, 1]),
            &json!(true)
        ),
        "{merged}"
    );
    assert!(merged.get("errors").is_none(), "{merged}");
    {
        let f = fake.lock().unwrap();
        assert_eq!(f.pull(30).unwrap()["merge_method"], "squash");
        assert!(!f.branches.contains_key("chore/1-socle"));
        assert!(f.branches.contains_key("release/0.1.0"));
        for n in [1, 3] {
            let issue = f.issue(n).unwrap();
            assert_eq!(
                (&issue["state"], &issue["state_reason"]),
                (&json!("closed"), &json!("completed"))
            );
        }
        assert!(
            f.requests
                .contains(&format!("DELETE /repos/{CRM}/git/refs/heads/chore/1-socle"))
        );
    }
    assert_eq!(labels_of(&fake, 1), ["type/feat"]);
    let issue = data(
        &s.get_issue(Parameters(GetIssueParams {
            repo: CRM.into(),
            number: 1,
            comments: Some(false),
        }))
        .await
        .unwrap(),
    );
    assert_eq!(issue["status"], "done");

    // Déjà fusionnée, brouillon : refusés sans rien changer.
    let again = s.merge_pull_request(merge(30, None, true, vec![])).await.unwrap();
    assert!(text(&again).contains("déjà fusionnée"), "{}", text(&again));
    let draft = s
        .merge_pull_request(merge(33, None, false, vec![]))
        .await
        .unwrap();
    assert!(text(&draft).contains("brouillon"), "{}", text(&draft));

    // Méthode du réglage (rebase) ; une branche de release n'est jamais supprimée.
    assert!(s.apply_notification(
        SETTINGS_NOTIFICATION,
        Some(&json!({ "settings": { "merge_method": "rebase" } }))
    ));
    let release = data(&s.merge_pull_request(merge(32, None, true, vec![])).await.unwrap());
    assert_eq!(
        (&release["method"], &release["branch_deleted"]),
        (&json!("rebase"), &json!(false))
    );
    assert!(release["note"].as_str().unwrap().contains("gardée"), "{release}");
    assert!(fake.lock().unwrap().branches.contains_key("release/0.1.0"));
    // Méthode explicite : prioritaire sur le réglage.
    fake.lock()
        .unwrap()
        .add_pull(34, "fix/5-doublons", "release/0.1.0", "", "dev");
    let explicit = data(
        &s.merge_pull_request(merge(34, Some(MergeMethod::Merge), false, vec![99]))
            .await
            .unwrap(),
    );
    assert_eq!(explicit["method"], "merge");
    // Issue introuvable : la fusion reste faite, l'erreur est rendue.
    assert_eq!(explicit["errors"][0]["issue"], 99, "{explicit}");
    assert_eq!(explicit["closed_issues"], json!([]));

    // Fermer une issue retire son label status/* : elle passe « terminé ».
    data(
        &s.update_issue(Parameters(UpdateIssueParams {
            repo: CRM.into(),
            number: 2,
            title: None,
            body: None,
            state: Some(IssueState::Closed),
            state_reason: Some(StateReason::Completed),
            status: None,
            points: None,
            priority: None,
            labels: None,
            add_labels: vec![],
            remove_labels: vec![],
            milestone: None,
            assignees: None,
            category: None,
            stage: None,
            stage_note: None,
            parent: None,
            add_blocked_by: vec![],
            remove_blocked_by: vec![],
        }))
        .await
        .unwrap(),
    );
    assert_eq!(labels_of(&fake, 2), ["type/feat"]);
    assert_eq!(fake.lock().unwrap().issue(2).unwrap()["state"], "closed");
}

fn categorize(
    number: u32,
    category: Option<&str>,
    stage: Option<&str>,
    note: Option<&str>,
) -> Parameters<UpdateIssueParams> {
    Parameters(UpdateIssueParams {
        repo: CRM.into(),
        number,
        title: None,
        body: None,
        state: None,
        state_reason: None,
        status: None,
        points: None,
        priority: None,
        labels: None,
        add_labels: vec![],
        remove_labels: vec![],
        milestone: None,
        assignees: None,
        category: category.map(str::to_string),
        stage: stage.map(str::to_string),
        stage_note: note.map(str::to_string),
        parent: None,
        add_blocked_by: vec![],
        remove_blocked_by: vec![],
    })
}

/// Catégorie et pipeline : `cat/*` et `etape/*` posés, chaque changement d'étape historisé
/// en commentaire ; catégories ajoutées au dépôt reconnues après `save_categories`.
#[tokio::test]
async fn categories_and_pipeline_stages() {
    let (s, fake) = crm().await;
    let issue = data(
        &s.update_issue(categorize(2, Some("questions-client"), None, None))
            .await
            .unwrap(),
    );
    assert_eq!(
        (&issue["category"], &issue["stage"]),
        (&json!("questions-client"), &json!("a-preparer"))
    );
    assert!(
        fake.lock().unwrap().comments.is_empty(),
        "catégorie seule : pas d'historique"
    );

    data(
        &s.update_issue(categorize(2, None, Some("envoye"), Some("Envoyé à Paul (DSI)")))
            .await
            .unwrap(),
    );
    let labels = labels_of(&fake, 2);
    assert!(labels.contains(&"etape/envoye".to_string()), "{labels:?}");
    let body = fake.lock().unwrap().comments[0]["body"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(
        body,
        "**Étape** : À préparer → **Envoyé**

Envoyé à Paul (DSI)"
    );

    // Note seule : commentée sans toucher à l'issue.
    data(
        &s.update_issue(categorize(2, None, None, Some("Relance prévue lundi")))
            .await
            .unwrap(),
    );
    assert_eq!(
        fake.lock().unwrap().comments[1]["body"],
        "**Note** : Relance prévue lundi"
    );

    // Étape inconnue, catégorie inconnue : refus lisibles.
    assert!(
        text(
            &s.update_issue(categorize(2, None, Some("archive"), None))
                .await
                .unwrap()
        )
        .contains("inconnue")
    );
    assert!(
        text(
            &s.update_issue(categorize(2, Some("nope"), None, None))
                .await
                .unwrap()
        )
        .contains("inconnue")
    );

    // Catégorie du dépôt : enregistrée dans l'état partagé, puis utilisable.
    let saved = s
        .save_categories(Parameters(SaveCategoriesParams {
            repo: CRM.into(),
            config: serde_json::from_value(json!({
                "categories": [{ "domain": "dev", "id": "scraping", "label": "Scraping" }],
                "hidden": ["mobile"],
            }))
            .unwrap(),
        }))
        .await
        .unwrap();
    assert_eq!(data(&saved)["config"]["hidden"], json!(["mobile"]));
    let listed = data(
        &s.list_categories(Parameters(RepoParams { repo: CRM.into() }))
            .await
            .unwrap(),
    );
    let dev = listed["domains"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["id"] == "dev")
        .unwrap()
        .clone();
    assert!(
        dev["categories"]
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c["id"] == "scraping")
    );
    data(
        &s.update_issue(categorize(2, Some("scraping"), None, None))
            .await
            .unwrap(),
    );
    let labels = labels_of(&fake, 2);
    assert!(
        labels.contains(&"cat/scraping".to_string()) && !labels.iter().any(|l| l.starts_with("etape/")),
        "{labels:?}"
    );
}

#[tokio::test]
async fn starts_one_day_sprints_from_an_idle_state_issue() {
    let (s, fake) = crm().await;

    // Avant : l'issue d'état ne porte que les jalons. Pas de projet affiché (l'écran Sprint
    // propose « Démarrer le projet »), durée proposée = celle de l'issue d'état (7 jours).
    let before = summary(&s).await;
    assert_eq!(before["started"], false, "{before}");
    assert!(before["project"].is_null(), "{before}");
    assert_eq!(
        before["start_defaults"],
        json!({ "duration_days": 7, "capacity": 10, "first_version": "0.1.0" })
    );
    assert_eq!(before["state_issue"]["number"], 24);
    assert!(before["sprint"].is_null());
    assert!(before["message"].as_str().unwrap().contains("Démarrer le projet"));
    let repo = data(
        &s.get_repository(Parameters(RepoParams { repo: CRM.into() }))
            .await
            .unwrap(),
    );
    assert_eq!(repo["sprints"]["started"], false);
    // Les issues du dépôt sont bien listées (ni l'issue d'état, ni la PR).
    let list = data(
        &s.list_issues(Parameters(ListIssuesParams {
            repo: Some(CRM.into()),
            per_page: Some(100),
            ..Default::default()
        }))
        .await
        .unwrap(),
    );
    assert_eq!(list["issues"].as_array().unwrap().len(), 23);

    // Démarrage avec des sprints d'un jour.
    let started = data(
        &s.project_start(Parameters(ProjectStartParams {
            repo: CRM.into(),
            duration_days: 1,
            capacity: 1,
            first_version: None,
        }))
        .await
        .unwrap(),
    );
    let today = sprint::today();
    let project = &started["project"];
    assert_eq!(
        (
            &project["status"],
            &project["issue"],
            &project["current"],
            &project["release_branch"]
        ),
        (
            &json!("running"),
            &json!(24),
            &json!("0.1.0"),
            &json!("release/0.1.0")
        )
    );
    {
        let f = fake.lock().unwrap();
        // L'issue d'état #24 est reprise (aucune nouvelle issue), ses jalons gardés.
        assert!(!f.requests.contains(&format!("POST /repos/{CRM}/issues")));
        let state = projet::parse_body(f.issue(24).unwrap()["body"].as_str().unwrap()).unwrap();
        assert!(state.started());
        assert_eq!((state.duration_days, state.jalons.len()), (1, 2));
        let first = &state.sprints[0];
        assert_eq!(
            (first.start_on.as_str(), first.due_on.as_str()),
            (today.as_str(), today.as_str())
        );
        assert_eq!(f.milestones.len(), 1);
        assert_eq!(f.milestones[0]["due_on"], json!(format!("{today}T12:00:00Z")));
        assert!(f.branches.contains_key("release/0.1.0"));
    }
    // Remplissage : #1 (socle), même plus grosse que la capacité d'un jour.
    assert_eq!(sprint_issues(&fake, "0.1.0"), [1]);

    // Après : le sprint d'un jour et ses issues s'affichent.
    let after = summary(&s).await;
    assert_eq!(after["started"], true);
    assert!(after.get("start_defaults").is_none());
    assert_eq!(after["project"]["duration_days"], 1);
    assert_eq!(after["sprint"]["title"], "0.1.0");
    let numbers: Vec<u64> = after["issues"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|i| i["number"].as_u64())
        .collect();
    assert_eq!(numbers, [1]);
    let pace = &after["pace"];
    assert_eq!((&pace["length_days"], &pace["days_left"]), (&json!(1), &json!(0)));
    assert_eq!(pace["burndown"].as_array().unwrap().len(), 2);

    // Deux jours : l'échéance passe à demain, le sprint garde son issue (au moins une).
    let longer = data(
        &s.project_set_duration(Parameters(ProjectDurationParams {
            repo: CRM.into(),
            duration_days: 2,
            apply: DurationApply::Current,
        }))
        .await
        .unwrap(),
    );
    assert_eq!(longer["project"]["duration_days"], 2);
    let tomorrow = sprint::add_days(&today, 1).unwrap();
    assert_eq!(
        fake.lock().unwrap().milestones[0]["due_on"],
        json!(format!("{tomorrow}T12:00:00Z"))
    );
    assert_eq!(sprint_issues(&fake, "0.1.0"), [1]);

    // Déjà démarrés : un second démarrage est refusé.
    let again = s
        .project_start(Parameters(ProjectStartParams {
            repo: CRM.into(),
            duration_days: 7,
            capacity: 10,
            first_version: None,
        }))
        .await
        .unwrap();
    assert!(text(&again).contains("déjà démarrés"), "{}", text(&again));
}

/// Constat P15 : les PR de sprint visent `release/x`, pour lesquelles GitHub ne relie pas
/// « Closes #n » ; la liste les relie quand même à leur issue (corps, branche, liens manuels).
#[tokio::test]
async fn links_sprint_pull_requests_to_their_issues() {
    let (s, fake) = crm().await;
    {
        let mut f = fake.lock().unwrap();
        f.add_pull(
            18,
            "feat/2-fiches",
            "release/0.1.0",
            "Fiches.\n\nCloses #2",
            "dev",
        );
        f.add_pull(19, "feat/3-import", "release/0.1.0", "Dépend de #2.", "dev");
        f.add_pull(20, "chore/1-socle", "main", "Ferme #1", "dev");
        f.add_pull(21, "wip", "release/0.1.0", "", "dev");
        f.pulls.last_mut().unwrap()["links"] =
            json!([{ "__typename": "ConnectedEvent", "subject": { "number": 5 }, "source": {} }]);
    }
    let list = data(
        &s.list_pull_requests(Parameters(ListPullRequestsParams {
            repo: Some(CRM.into()),
            state: StateFilter::Open,
        }))
        .await
        .unwrap(),
    );
    let links: Vec<(u64, Value, Value)> = list["pull_requests"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| {
            (
                p["number"].as_u64().unwrap(),
                p["closes"].clone(),
                p["issues"].clone(),
            )
        })
        .collect();
    assert_eq!(
        links,
        [
            (18, json!([2]), json!([2])),
            (19, json!([]), json!([3])),
            (20, json!([1]), json!([1])),
            (21, json!([5]), json!([5])),
        ]
    );
}

/// Écran Sprint : carnet dans l'ordre de la roadmap, ajout et retrait d'issues, durée
/// appliquée au sprint suivant sans toucher l'échéance (P09), clôture anticipée.
#[tokio::test]
async fn manages_the_current_sprint_from_the_screen() {
    let (s, fake) = crm().await;
    data(
        &s.project_start(Parameters(ProjectStartParams {
            repo: CRM.into(),
            duration_days: 7,
            capacity: 10,
            first_version: None,
        }))
        .await
        .unwrap(),
    );
    assert_eq!(sprint_issues(&fake, "0.1.0"), [1]);
    let today = sprint::today();
    let due = format!("{}T12:00:00Z", sprint::add_days(&today, 6).unwrap());
    assert_eq!(fake.lock().unwrap().milestones[0]["due_on"], json!(due));

    // Carnet : jalon V1 d'abord (par priorité), puis V2 ; poids en SP.
    let backlog = data(
        &s.sprint_backlog(Parameters(RepoParams { repo: CRM.into() }))
            .await
            .unwrap(),
    );
    let items = backlog["issues"].as_array().unwrap();
    let numbers: Vec<u64> = items.iter().filter_map(|i| i["number"].as_u64()).collect();
    assert_eq!(numbers.len(), 22);
    assert_eq!(&numbers[..3], [2, 3, 4]);
    assert_eq!(&numbers[19..], [21, 22, 23]);
    assert_eq!(items[0]["jalon"]["id"], "v1-crm-ecoles");
    assert_eq!(items[21]["jalon"]["id"], "v2-automatisation-commerciale");
    assert_eq!((&items[0]["weight"], items[0].get("body")), (&json!(8), None));

    // Ajout et retrait (P11) ; une issue inconnue est signalée sans bloquer.
    let moved = data(
        &s.sprint_issues(Parameters(SprintIssuesParams {
            repo: CRM.into(),
            add: vec![4, 999],
            remove: vec![1],
        }))
        .await
        .unwrap(),
    );
    assert_eq!((&moved["added"], &moved["removed"]), (&json!([4]), &json!([1])));
    assert_eq!(moved["skipped"][0]["issue"], 999, "{moved}");
    assert_eq!(sprint_issues(&fake, "0.1.0"), [4]);
    let again = data(
        &s.sprint_issues(Parameters(SprintIssuesParams {
            repo: CRM.into(),
            add: vec![4],
            remove: vec![],
        }))
        .await
        .unwrap(),
    );
    assert_eq!(again["skipped"][0]["reason"], "déjà dans le sprint");

    // Durée d'un jour, au sprint suivant : l'échéance du sprint en cours ne bouge pas.
    let next = data(
        &s.project_set_duration(Parameters(ProjectDurationParams {
            repo: CRM.into(),
            duration_days: 1,
            apply: DurationApply::Next,
        }))
        .await
        .unwrap(),
    );
    assert_eq!(next["project"]["duration_days"], 1);
    assert_eq!(next["project"]["capacity"], 10);
    assert_eq!(next["project"]["next_capacity"], 1);
    assert_eq!(fake.lock().unwrap().milestones[0]["due_on"], json!(due));
    assert_eq!(sprint_issues(&fake, "0.1.0"), [4]);

    // Clôture anticipée : refusée si le sprint vu n'est plus le sprint en cours.
    let stale = s
        .project_close_sprint(Parameters(CloseSprintParams {
            repo: CRM.into(),
            to_backlog: vec![],
            version: Some("0.9.0".into()),
        }))
        .await
        .unwrap();
    assert!(text(&stale).contains("rafraîchissez"), "{}", text(&stale));
    let closed = data(
        &s.project_close_sprint(Parameters(CloseSprintParams {
            repo: CRM.into(),
            to_backlog: vec![],
            version: Some("0.1.0".into()),
        }))
        .await
        .unwrap(),
    );
    assert_eq!(
        (&closed["closed"], &closed["project"]["current"]),
        (&json!("0.1.0"), &json!("0.2.0"))
    );
    {
        let f = fake.lock().unwrap();
        assert_eq!(f.milestones[0]["state"], "closed");
        let state = projet::parse_body(f.issue(24).unwrap()["body"].as_str().unwrap()).unwrap();
        let (old, cur) = (&state.sprints[0], &state.sprints[1]);
        assert_eq!(old.ended_on.as_deref(), Some(today.as_str()));
        assert_eq!(
            (cur.start_on.as_str(), cur.due_on.as_str()),
            (today.as_str(), today.as_str())
        );
        assert_eq!(cur.carried, [4]);
        assert!(f.branches.contains_key("release/0.2.0"));
    }
    // L'issue ouverte passe au sprint suivant.
    assert_eq!(sprint_issues(&fake, "0.2.0"), [4]);
    assert_eq!(summary(&s).await["sprint"]["title"], "0.2.0");
}

/// Démarre des sprints d'un jour de capacité `capacity` (sprint 0.1.0 avec l'issue #1).
pub(super) async fn start_one_day(s: &GestionProjet, capacity: u32) {
    data(
        &s.project_start(Parameters(ProjectStartParams {
            repo: CRM.into(),
            duration_days: 1,
            capacity,
            first_version: None,
        }))
        .await
        .unwrap(),
    );
}

/// N07 : `get_repository` et `sprint_summary` donnent la durée réelle des sprints automatiques
/// (issue d'état), pas le réglage par défaut du plugin (14 jours).
#[tokio::test]
async fn reports_the_real_sprint_length() {
    let (s, _fake) = crm().await;
    start_one_day(&s, 1).await;
    let repo = data(
        &s.get_repository(Parameters(RepoParams { repo: CRM.into() }))
            .await
            .unwrap(),
    );
    assert_eq!(repo["sprint_length_days"], 1, "{repo}");
    assert_eq!(repo["sprints"]["duration_days"], 1);
    assert_eq!(repo["sprints"]["release_branch"], "release/0.1.0");
    let sum = summary(&s).await;
    assert_eq!(sum["sprint_length_days"], 1);
    assert_eq!(sum["pace"]["length_days"], 1, "{}", sum["pace"]);
}

/// N08 : juste après un ajout ou un retrait, les listes de GitHub ont quelques secondes de
/// retard ; le résumé du sprint et le carnet suivent quand même l'écriture.
#[tokio::test]
async fn sprint_and_backlog_follow_moves_despite_stale_listings() {
    let (s, fake) = crm().await;
    start_one_day(&s, 10).await;
    let before: Vec<u64> = summary(&s).await["issues"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|i| i["number"].as_u64())
        .collect();
    assert!(before.contains(&1) && !before.contains(&20), "{before:?}");

    fake.lock().unwrap().listing_lag = true;
    let moved = data(
        &s.sprint_issues(Parameters(SprintIssuesParams {
            repo: CRM.into(),
            add: vec![20],
            remove: vec![1],
        }))
        .await
        .unwrap(),
    );
    assert_eq!((&moved["added"], &moved["removed"]), (&json!([20]), &json!([1])));
    // Le faux GitHub liste encore l'ancien état…
    assert!(
        fake.lock().unwrap().listed("milestone=1").contains(&1),
        "le faux GitHub devrait être en retard"
    );
    // … mais le sprint et le carnet suivent l'écriture.
    let after: Vec<u64> = summary(&s).await["issues"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|i| i["number"].as_u64())
        .collect();
    assert!(after.contains(&20) && !after.contains(&1), "{after:?}");
    let backlog: Vec<u64> = data(
        &s.sprint_backlog(Parameters(RepoParams { repo: CRM.into() }))
            .await
            .unwrap(),
    )["issues"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|i| i["number"].as_u64())
        .collect();
    assert!(backlog.contains(&1) && !backlog.contains(&20), "{backlog:?}");
}

/// N11 : une PR d'issue ne vise jamais la branche d'une autre PR ; une PR déjà empilée est
/// repointée vers la release avant la suppression de la branche fusionnée (GitHub la
/// fermerait), et `update_pull_request` repointe une base.
#[tokio::test]
async fn never_stacks_sprint_pull_requests() {
    let (s, fake) = crm().await;
    start_one_day(&s, 10).await;
    {
        let mut f = fake.lock().unwrap();
        f.add_pull(30, "feat/20-heure", "release/0.1.0", "Ferme #20", "dev");
        f.branches.insert("feat/21-majuscules".into(), "sha-21".into());
        f.branches.insert("feat/22-autre".into(), "sha-22".into());
    }
    let create = |head: &str, base: &str| {
        Parameters(CreatePullRequestParams {
            repo: CRM.into(),
            title: format!("PR {head}"),
            head: head.into(),
            base: Some(base.into()),
            body: Some("Ferme #21".into()),
            draft: Some(true),
        })
    };
    // Base = branche de #30 : refusé, avec la branche de release à viser.
    let stacked = s
        .create_pull_request(create("feat/21-majuscules", "feat/20-heure"))
        .await
        .unwrap();
    assert_eq!(stacked.is_error, Some(true));
    assert!(
        text(&stacked).contains("#30") && text(&stacked).contains("release/0.1.0"),
        "{}",
        text(&stacked)
    );
    // Sprints démarrés : une base quelconque (ni release ni défaut) est refusée aussi.
    let odd = s
        .create_pull_request(create("feat/21-majuscules", "feat/22-autre"))
        .await
        .unwrap();
    assert!(text(&odd).contains("sprints automatiques"), "{}", text(&odd));
    let ok = data(
        &s.create_pull_request(create("feat/21-majuscules", "release/0.1.0"))
            .await
            .unwrap(),
    );
    let n = ok["number"].as_u64().unwrap() as u32;
    assert_eq!(ok["base"], "release/0.1.0", "{ok}");

    // Une PR empilée malgré tout (créée hors de Cadence) : repointée puis fusion sans perte.
    fake.lock()
        .unwrap()
        .add_pull(40, "feat/22-autre", "feat/20-heure", "Ferme #22", "dev");
    let refused = s
        .update_pull_request(Parameters(UpdatePullRequestParams {
            repo: CRM.into(),
            number: n,
            base: Some("feat/22-autre".into()),
            title: None,
            body: None,
        }))
        .await
        .unwrap();
    assert!(text(&refused).contains("#40"), "{}", text(&refused));
    let merged = data(&s.merge_pull_request(merge(30, None, true, vec![])).await.unwrap());
    assert_eq!(merged["retargeted"], json!([40]), "{merged}");
    assert_eq!(merged["branch_deleted"], true);
    {
        let f = fake.lock().unwrap();
        let pr = f.pull(40).unwrap();
        assert_eq!(
            (&pr["state"], &pr["base"]["ref"]),
            (&json!("open"), &json!("release/0.1.0"))
        );
    }
    let renamed = data(
        &s.update_pull_request(Parameters(UpdatePullRequestParams {
            repo: CRM.into(),
            number: 40,
            base: Some("release/0.1.0".into()),
            title: Some("feat(#22) : autre".into()),
            body: None,
        }))
        .await
        .unwrap(),
    );
    assert_eq!(renamed["title"], "feat(#22) : autre");
}

/// N13 / N14 : clôture avec l'excédent rendu au carnet, portée relevée (« fait / portée »),
/// numéro de milestone des sprints terminés (conversations), release fusionnée tout de suite
/// sur un dépôt sans CI ; avec des workflows, attente puis « Fusionner maintenant ».
/// N14 (recette 3) : GitHub calcule encore `mergeable` juste après la création de la PR de
/// release ; elle est relue et fusionnée dans la foulée, sinon « Fusionner maintenant » est
/// proposé tout de suite (dépôt sans vérification).
#[tokio::test]
async fn closes_a_sprint_and_ships_without_ci() {
    // (workflows, lectures de la PR avant que `mergeable` soit calculé)
    for (workflows, lag) in [(0, 0), (0, 3), (1, 0), (0, 100)] {
        let (s, fake) = crm().await;
        fake.lock().unwrap().mergeable_lag = lag;
        start_one_day(&s, 1).await;
        data(
            &s.sprint_issues(Parameters(SprintIssuesParams {
                repo: CRM.into(),
                add: vec![2, 3],
                remove: vec![],
            }))
            .await
            .unwrap(),
        );
        {
            let mut f = fake.lock().unwrap();
            f.workflows = workflows;
            // Du travail livré sur la release, et #1 fermée.
            f.branches.insert("release/0.1.0".into(), "travail".into());
            let one = f.issues.iter_mut().find(|i| i["number"] == 1).unwrap();
            one["state"] = json!("closed");
            // Fermée sur GitHub après le remplissage : la liste, plus récente, fait foi.
            one["updated_at"] = json!("2026-10-21T08:00:00Z");
        }
        let closed = data(
            &s.project_close_sprint(Parameters(CloseSprintParams {
                repo: CRM.into(),
                version: Some("0.1.0".into()),
                to_backlog: vec![3],
            }))
            .await
            .unwrap(),
        );
        assert_eq!(closed["project"]["current"], "0.2.0", "{closed}");
        assert_eq!(sprint_issues(&fake, "0.2.0"), [2]);
        assert!(fake.lock().unwrap().issue(3).unwrap()["milestone"].is_null());
        let state = {
            let f = fake.lock().unwrap();
            projet::parse_body(f.issue(24).unwrap()["body"].as_str().unwrap()).unwrap()
        };
        let old = &state.sprints[0];
        assert_eq!(old.carried, Vec::<u32>::new());
        assert_eq!(state.sprints[1].carried, [2]);
        let one = projet::weight(&model::issue_from(fake.lock().unwrap().issue(1).unwrap(), false));
        assert_eq!(old.done_points, Some(one));
        assert!(old.scope_points.unwrap() > one, "{old:?}");

        let sum = summary(&s).await;
        let ended = sum["project"]["sprints"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["version"] == "0.1.0")
            .unwrap()
            .clone();
        assert_eq!(ended["milestone"], 1, "{ended}");
        let release = &ended["release"];
        if workflows == 0 && lag < 100 {
            assert_eq!(release["status"], "merged", "{release}");
            assert_eq!(release["tag"], "v0.1.0");
        } else {
            assert_eq!(release["status"], "pending", "{release}");
            assert_eq!(
                release["no_ci"], true,
                "« Fusionner maintenant » proposé : {release}"
            );
            if lag == 100 {
                assert!(
                    release["message"].as_str().unwrap().contains("GitHub vérifie"),
                    "{release}"
                );
            }
            let shipped = data(
                &s.project_ship_release(Parameters(ShipReleaseParams {
                    repo: CRM.into(),
                    version: "0.1.0".into(),
                }))
                .await
                .unwrap(),
            );
            assert_eq!(shipped["release"]["status"], "merged", "{shipped}");
        }
    }
}

/// N14 : un sprint clos avant le relevé de la portée retrouve « fait / portée » (issues de son
/// milestone et issues reportées au sprint suivant), comme les sprints récents.
#[tokio::test]
async fn backfills_the_scope_of_old_sprints() {
    let (s, fake) = crm().await;
    start_one_day(&s, 1).await;
    data(
        &s.sprint_issues(Parameters(SprintIssuesParams {
            repo: CRM.into(),
            add: vec![2],
            remove: vec![],
        }))
        .await
        .unwrap(),
    );
    {
        let mut f = fake.lock().unwrap();
        let one = f.issues.iter_mut().find(|i| i["number"] == 1).unwrap();
        one["state"] = json!("closed");
        one["updated_at"] = json!("2026-10-21T08:00:00Z");
    }
    data(
        &s.project_close_sprint(Parameters(CloseSprintParams {
            repo: CRM.into(),
            version: Some("0.1.0".into()),
            to_backlog: vec![],
        }))
        .await
        .unwrap(),
    );
    let state_of = |fake: &Mutex<crate::fake_github::Repo>| {
        let f = fake.lock().unwrap();
        projet::parse_body(f.issue(24).unwrap()["body"].as_str().unwrap()).unwrap()
    };
    let recorded = state_of(&fake).sprints[0].scope_points.unwrap();
    // État d'un plugin d'avant le relevé : ni portée ni SP livrés.
    {
        let mut state = state_of(&fake);
        state.sprints[0].scope_points = None;
        state.sprints[0].done_points = None;
        let mut f = fake.lock().unwrap();
        let issue = f.issues.iter_mut().find(|i| i["number"] == 24).unwrap();
        issue["body"] = json!(projet::render_body(&state));
    }
    s.reconcile(CRM).await.unwrap();
    let old = state_of(&fake).sprints[0].clone();
    let weight = |n: u64| projet::weight(&model::issue_from(fake.lock().unwrap().issue(n).unwrap(), false));
    assert_eq!(old.done_points, Some(weight(1)), "{old:?}");
    assert_eq!(old.scope_points, Some(weight(1) + weight(2)), "{old:?}");
    assert_eq!(old.scope_points, Some(recorded));
}

/// Relations natives de GitHub : sous-issue créée sous son parent, dépendance « blocked by »
/// ajoutée puis retirée, relues par `get_issue` ; une relation refusée n'annule pas l'écriture.
#[tokio::test]
async fn native_sub_issues_and_dependencies() {
    let (s, fake) = crm().await;
    let created = data(
        &s.create_issue(Parameters(CreateIssueParams {
            repo: CRM.into(),
            title: "Écran de connexion".into(),
            points: Some(3),
            parent: Some(2),
            blocked_by: vec![1],
            ..Default::default()
        }))
        .await
        .unwrap(),
    );
    let n = created["number"].as_u64().unwrap();
    assert!(created.get("warnings").is_none(), "{created}");
    assert_eq!(created["parent"], json!(2));
    assert_eq!(created["blocked_by"], json!([1]));
    {
        let f = fake.lock().unwrap();
        assert_eq!(f.sub_issues[&2], [n]);
        assert_eq!(f.blocked_by[&n], [1]);
    }
    let get = |number: u64| {
        let s = s.clone();
        async move {
            data(
                &s.get_issue(Parameters(GetIssueParams {
                    repo: CRM.into(),
                    number: number as u32,
                    comments: Some(false),
                }))
                .await
                .unwrap(),
            )
        }
    };
    let parent = get(2).await;
    assert_eq!(parent["sub_issues"], json!({ "total": 1, "completed": 0 }));
    assert_eq!(parent["sub_issue_list"][0]["number"], json!(n));
    let child = get(n).await;
    assert_eq!(child["parent"], json!(2));
    assert_eq!(child["blocked"], json!(1));
    assert_eq!(child["blocked_by"], json!([1]));

    // Retrait de la dépendance seule (aucun autre champ) : accepté.
    data(
        &s.update_issue(Parameters(UpdateIssueParams {
            repo: CRM.into(),
            number: n as u32,
            remove_blocked_by: vec![1],
            ..Default::default()
        }))
        .await
        .unwrap(),
    );
    assert!(fake.lock().unwrap().blocked_by[&n].is_empty());
    // Bloqueur inconnu : avertissement lisible, l'issue est rendue quand même.
    let r = data(
        &s.update_issue(Parameters(UpdateIssueParams {
            repo: CRM.into(),
            number: n as u32,
            add_blocked_by: vec![999],
            ..Default::default()
        }))
        .await
        .unwrap(),
    );
    assert!(r["warnings"][0].as_str().unwrap().contains("#999"), "{r}");
}

/// Remplissage d'un sprint : une issue bloquée nativement (« blocked by ») par une issue ouverte
/// hors du sprint attend, comme avec « Dépend de #n » dans sa description.
#[tokio::test]
async fn fills_sprints_around_native_dependencies() {
    let (s, fake) = crm().await;
    // #2 (socle, 8 SP) est bloquée par #25 (sans priorité : prise en dernier).
    fake.lock().unwrap().blocked_by.insert(2, vec![25]);
    data(
        &s.project_start(Parameters(ProjectStartParams {
            repo: CRM.into(),
            duration_days: 14,
            capacity: 13,
            first_version: Some("0.1.0".into()),
        }))
        .await
        .unwrap(),
    );
    // Sans la dépendance : #1 (5) + #2 (8). Avec : #1 (5), #3 (3), #4 (5).
    assert_eq!(sprint_issues(&fake, "0.1.0"), [1, 3, 4]);
}

/// Relances : une issue à une étape d'attente (« Envoyé ») depuis plus de `relance_days` jours est
/// signalée ; une étape de travail (« À préparer ») n'a pas de délai.
#[tokio::test]
async fn flags_client_exchanges_waiting_too_long() {
    let (s, _fake) = crm().await;
    for step in [
        categorize(2, Some("questions-client"), None, None),
        categorize(2, None, Some("envoye"), Some("Questions envoyées à la DSI")),
    ] {
        data(&s.update_issue(step).await.unwrap());
    }
    data(
        &s.update_issue(categorize(3, Some("relance-client"), None, None))
            .await
            .unwrap(),
    );
    let ages = |s: GestionProjet| async move {
        data(
            &s.stage_ages(Parameters(StageAgesParams {
                repo: CRM.into(),
                numbers: vec![],
            }))
            .await
            .unwrap(),
        )
    };
    let r = ages(s.clone()).await;
    assert_eq!(r["relance_days"], 5);
    let row = |n: u64| {
        r["issues"]
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["number"] == n)
            .cloned()
            .unwrap_or_else(|| panic!("#{n} absente : {r}"))
    };
    // Étiquette posée le 20/10/2026 par le faux GitHub : bien plus de 5 jours.
    let sent = row(2);
    assert_eq!((&sent["stage"], &sent["wait"]), (&json!("envoye"), &json!(true)));
    assert!(
        sent["since"].as_str().unwrap().starts_with("2026-10-20"),
        "{sent}"
    );
    assert_eq!(sent["overdue"], true);
    assert_eq!(r["overdue"], 1);
    let todo = row(3);
    assert_eq!(
        (&todo["stage"], &todo["overdue"]),
        (&json!("a-preparer"), &json!(false))
    );
    assert!(todo["since"].is_null());
    // Délai allongé dans les réglages : plus de relance due.
    s.apply_notification(SETTINGS_NOTIFICATION, Some(&json!({ "relance_days": 100000 })));
    assert_eq!(ages(s.clone()).await["overdue"], 0);
}

/// Équipe : capacités enregistrées dans l'état partagé, rendues avec les collaborateurs ; la
/// charge du sprint compare les points assignés à ces capacités.
#[tokio::test]
async fn measures_team_workload_in_the_sprint() {
    let (s, _fake) = crm().await;
    let team = data(
        &s.team_save(Parameters(TeamSaveParams {
            repo: CRM.into(),
            members: vec![
                crate::projet::Member {
                    login: "alice".into(),
                    capacity: Some(3),
                },
                crate::projet::Member {
                    login: "bob".into(),
                    capacity: None,
                },
            ],
        }))
        .await
        .unwrap(),
    );
    assert_eq!(team["team"][0], json!({ "login": "alice", "capacity": 3 }));
    let refused = s
        .team_save(Parameters(TeamSaveParams {
            repo: CRM.into(),
            members: vec![crate::projet::Member {
                login: "pas valide".into(),
                capacity: None,
            }],
        }))
        .await
        .unwrap();
    assert!(
        text(&refused).contains("Login GitHub invalide"),
        "{}",
        text(&refused)
    );

    start_one_day(&s, 13).await;
    let sum = summary(&s).await;
    let first = sum["issues"][0]["number"].as_u64().unwrap() as u32;
    data(
        &s.update_issue(Parameters(UpdateIssueParams {
            repo: CRM.into(),
            number: first,
            assignees: Some(vec!["alice".into()]),
            ..Default::default()
        }))
        .await
        .unwrap(),
    );
    let sum = summary(&s).await;
    let rows = sum["workload"].as_array().unwrap();
    let alice = rows.iter().find(|r| r["login"] == "alice").unwrap();
    assert_eq!(alice["capacity"], 3);
    assert!(alice["open_points"].as_u64().unwrap() > 3, "{alice}");
    assert!(alice["over"].as_u64().unwrap() > 0, "{alice}");
    // Bob, sans issue : listé quand même ; le reste du sprint n'est pas assigné.
    assert!(rows.iter().any(|r| r["login"] == "bob" && r["points"] == 0));
    assert!(rows.last().unwrap()["login"].is_null());
}

/// « Quoi de neuf » : issues fermées et réponses du client reçues depuis la dernière visite.
#[tokio::test]
async fn summarizes_what_changed_since_the_last_visit() {
    let (s, _fake) = crm().await;
    data(
        &s.update_issue(Parameters(UpdateIssueParams {
            repo: CRM.into(),
            number: 2,
            state: Some(IssueState::Closed),
            ..Default::default()
        }))
        .await
        .unwrap(),
    );
    for step in [
        categorize(5, Some("questions-client"), None, None),
        categorize(5, None, Some("reponse-recue"), None),
    ] {
        data(&s.update_issue(step).await.unwrap());
    }
    let news = data(
        &s.whats_new(Parameters(WhatsNewParams {
            repo: CRM.into(),
            since: "2026-10-01".into(),
        }))
        .await
        .unwrap(),
    );
    assert_eq!(news["since"], "2026-10-01T00:00:00Z");
    assert_eq!(news["closed"][0]["number"], 2, "{news}");
    assert_eq!(news["answers"][0]["number"], 5, "{news}");
    assert!(news["total"].as_u64().unwrap() >= 2);
    // Rien depuis demain.
    let later = data(
        &s.whats_new(Parameters(WhatsNewParams {
            repo: CRM.into(),
            since: "2099-01-01".into(),
        }))
        .await
        .unwrap(),
    );
    assert_eq!(later["closed"], json!([]));
    let bad = s
        .whats_new(Parameters(WhatsNewParams {
            repo: CRM.into(),
            since: "hier".into(),
        }))
        .await
        .unwrap();
    assert!(text(&bad).contains("Date invalide"));
}

/// Livraison : une PR de release à la CI rouge n'est jamais fusionnée, ni à la clôture ni par
/// « Fusionner maintenant » ; la release reste bloquée avec la raison.
#[tokio::test]
async fn never_ships_a_release_with_failing_ci() {
    let (s, fake) = crm().await;
    start_one_day(&s, 1).await;
    {
        let mut f = fake.lock().unwrap();
        f.workflows = 1;
        f.failing_checks = true;
        f.branches.insert("release/0.1.0".into(), "travail".into());
    }
    data(
        &s.project_close_sprint(Parameters(CloseSprintParams {
            repo: CRM.into(),
            version: Some("0.1.0".into()),
            to_backlog: vec![],
        }))
        .await
        .unwrap(),
    );
    let release = |s: GestionProjet| async move {
        let sum = summary(&s).await;
        sum["project"]["sprints"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["version"] == "0.1.0")
            .unwrap()["release"]
            .clone()
    };
    let r = release(s.clone()).await;
    assert_eq!(r["status"], "blocked", "{r}");
    assert!(r["message"].as_str().unwrap().contains("CI en échec"), "{r}");
    // « Fusionner maintenant » ne passe pas outre.
    let _ = s
        .project_ship_release(Parameters(ShipReleaseParams {
            repo: CRM.into(),
            version: "0.1.0".into(),
        }))
        .await
        .unwrap();
    assert_eq!(release(s.clone()).await["status"], "blocked");
    let f = fake.lock().unwrap();
    assert!(
        f.pulls.iter().all(|p| p["merged_at"].is_null()),
        "aucune PR fusionnée : {:?}",
        f.pulls
    );
    assert!(
        f.requests.iter().all(|r| !r.ends_with("/merge")),
        "{:?}",
        f.requests
    );
}
