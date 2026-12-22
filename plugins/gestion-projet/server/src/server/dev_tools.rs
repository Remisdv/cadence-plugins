//! `dev_contexte` : le contexte de développement d'une issue, réduit à ce qui la concerne, pour
//! démarrer une conversation de développement sans tout charger (plugin Développement, skills
//! d'implémentation et de revue). On remonte de l'issue à l'élément du backlog qui la cite, à sa
//! fonctionnalité et à son bloc de l'architecture fonctionnelle, puis aux services de
//! l'architecture technique qui réalisent ce bloc : leurs dossiers, règles, conventions,
//! arborescence cible et groupes, et les liens qui les touchent. Le reste se lit à la demande
//! (`fonctionnel_get`, `architecture_get`).

use std::collections::HashSet;

use super::*;
use crate::architecture::{Architecture, Service};
use crate::fonctionnel::{Block, Feature, Fonctionnel};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DevContexteParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de l'issue à développer ou à relire.
    pub issue: u32,
}

/// Corps d'issue au plus (caractères) : au-delà, tronqué (lire l'issue entière avec get_issue).
const MAX_BODY: usize = 8000;
/// Entrées d'arborescence au plus, par service.
const MAX_TREE: usize = 60;

fn truncate(s: &str, max: usize) -> (String, bool) {
    if s.chars().count() <= max {
        return (s.to_string(), false);
    }
    (s.chars().take(max).collect::<String>() + "…", true)
}

/// Story d'une fonctionnalité en une phrase.
fn story(f: &Fonctionnel, x: &Feature) -> String {
    let who = x
        .role
        .as_deref()
        .and_then(|r| f.roles.iter().find(|ro| ro.id == r))
        .map(|r| format!("En tant que {}, ", r.name))
        .unwrap_or_default();
    let mut s = String::new();
    if !x.want.is_empty() {
        s = format!("{who}je veux {}", x.want);
        if !x.benefit.is_empty() {
            s.push_str(&format!(" afin de {}", x.benefit));
        }
        s.push('.');
    }
    s
}

/// Fonctionnalités de l'issue : citées par ses éléments du backlog, ou liées directement.
fn features_of<'a>(
    f: &'a Fonctionnel,
    issue: u32,
    from_backlog: &HashSet<String>,
) -> Vec<(&'a Block, &'a Feature)> {
    f.blocks
        .iter()
        .flat_map(|b| b.features.iter().map(move |x| (b, x)))
        .filter(|(_, x)| from_backlog.contains(&x.id) || x.issues.contains(&issue))
        .collect()
}

/// Vue compacte d'un service : de quoi coder au bon endroit sans relire toute l'architecture.
fn service_view(s: &Service) -> Value {
    let tree: Vec<Value> = s
        .tree
        .iter()
        .take(MAX_TREE)
        .map(|e| {
            if e.role.is_empty() {
                json!(e.path)
            } else {
                json!(format!("{} — {}", e.path, e.role))
            }
        })
        .collect();
    json!({
        "id": s.id,
        "name": s.name,
        "kind": s.kind,
        "tech": s.tech,
        "stack": s.stack,
        "path": s.path,
        "description": s.description,
        "rules": s.rules,
        "conventions": s.conventions,
        "tree": tree,
        "tree_truncated": s.tree.len() > MAX_TREE,
        "groups": s.groups.iter().map(|g| json!({ "id": g.id, "name": g.name })).collect::<Vec<_>>(),
    })
}

/// Services de l'architecture technique concernés : ceux des blocs, et leurs voisins directs
/// (liens) en résumé.
fn technique(a: &Architecture, blocks: &[&Block]) -> Value {
    let wanted: HashSet<&str> = blocks
        .iter()
        .flat_map(|b| b.services.iter().map(String::as_str))
        .collect();
    let main: Vec<&Service> = a
        .services
        .iter()
        .filter(|s| wanted.contains(s.id.as_str()))
        .collect();
    let links: Vec<Value> = a
        .links
        .iter()
        .filter(|l| wanted.contains(l.from.as_str()) || wanted.contains(l.to.as_str()))
        .map(
            |l| json!({ "from": l.from, "to": l.to, "kind": l.kind, "label": l.label, "details": l.details }),
        )
        .collect();
    let neighbours: HashSet<&str> = a
        .links
        .iter()
        .filter(|l| wanted.contains(l.from.as_str()) || wanted.contains(l.to.as_str()))
        .flat_map(|l| [l.from.as_str(), l.to.as_str()])
        .filter(|id| !wanted.contains(id))
        .collect();
    json!({
        "services": main.iter().map(|s| service_view(s)).collect::<Vec<_>>(),
        "neighbours": a
            .services
            .iter()
            .filter(|s| neighbours.contains(s.id.as_str()))
            .map(|s| json!({ "id": s.id, "name": s.name, "kind": s.kind, "tech": s.tech, "path": s.path }))
            .collect::<Vec<_>>(),
        "links": links,
        "rules": a.rules,
        "other_services": a
            .services
            .iter()
            .filter(|s| !wanted.contains(s.id.as_str()) && !neighbours.contains(s.id.as_str()))
            .map(|s| s.id.as_str())
            .collect::<Vec<_>>(),
    })
}

#[tool_router(router = dev_router, vis = "pub(crate)")]
impl GestionProjet {
    #[tool(
        description = "Contexte de développement d'une issue, réduit à ce qui la concerne : l'issue (titre, description, labels, version, estimation), les éléments du backlog qui la citent (exigence, critères), leur fonctionnalité (story, critères, droits, pages, besoin client) et son bloc (entités), puis, dans l'architecture technique, les services qui réalisent ce bloc (dossier, règles, conventions, arborescence cible, groupes), leurs voisins et liens, et les règles du projet. À appeler au début d'une conversation de développement ou de revue, avant de lire le code ; le reste se lit à la demande avec fonctionnel_get et architecture_get.",
        annotations(read_only_hint = true)
    )]
    async fn dev_contexte(&self, Parameters(p): Parameters<DevContexteParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let raw = self.raw_issue(&repo, p.issue).await?;
                if model::is_pull_request(&raw) {
                    bail!("#{} est une pull request, pas une issue.", p.issue);
                }
                let issue = model::issue_in(&repo, &raw, true);
                let (body, truncated) = truncate(issue.body.as_deref().unwrap_or(""), MAX_BODY);
                let backlog = self.load_backlog(&repo).await?;
                let items: Vec<&crate::backlog::Item> = backlog
                    .doc
                    .as_ref()
                    .map(|d| d.items.iter().filter(|x| x.issues.contains(&p.issue)).collect())
                    .unwrap_or_default();
                let from_backlog: HashSet<String> = items.iter().filter_map(|x| x.feature.clone()).collect();
                let f = backlog.fonctionnel.as_ref();
                let found = f.map(|f| features_of(f, p.issue, &from_backlog)).unwrap_or_default();
                let mut blocks: Vec<&Block> = Vec::new();
                for (b, _) in &found {
                    if !blocks.iter().any(|x| x.id == b.id) {
                        blocks.push(b);
                    }
                }
                let features: Vec<Value> = found
                    .iter()
                    .map(|(b, x)| {
                        let page_names: Vec<Value> = x
                            .pages
                            .iter()
                            .filter_map(|id| b.pages.iter().find(|pg| &pg.id == id))
                            .map(|pg| json!({ "id": pg.id, "name": pg.name, "kind": pg.kind, "roles": pg.roles, "maquette": pg.maquette }))
                            .collect();
                        json!({
                            "id": x.id,
                            "title": x.title,
                            "block": b.id,
                            "story": f.map(|f| story(f, x)).unwrap_or_default(),
                            "priority": x.priority.id(),
                            "need": x.need,
                            "criteria": x.criteria,
                            "access": x.access,
                            "pages": page_names,
                        })
                    })
                    .collect();
                let block_views: Vec<Value> = blocks
                    .iter()
                    .map(|b| {
                        json!({
                            "id": b.id,
                            "name": b.name,
                            "description": b.description,
                            "services": b.services,
                            "maquette": b.maquette,
                            "entities": b.entities.iter().map(|e| json!({ "name": e.name, "fields": e.fields })).collect::<Vec<_>>(),
                        })
                    })
                    .collect();
                let technique = match self.load_architecture(&repo).await {
                    Ok((Some(a), _)) => technique(&a, &blocks),
                    Ok((None, _)) => json!(null),
                    Err(e) => json!({ "error": e.to_string() }),
                };
                let mut gaps = Vec::new();
                if items.is_empty() {
                    gaps.push("Aucun élément du backlog ne cite cette issue.");
                }
                if found.is_empty() {
                    gaps.push("Aucune fonctionnalité liée : déduis le périmètre de l'issue elle-même, ou demande-le.");
                } else if blocks.iter().all(|b| b.services.is_empty()) {
                    gaps.push("Le bloc n'indique aucun service technique : lis architecture_get pour situer le code.");
                }
                Ok(json!({
                    "repo": repo,
                    "issue": {
                        "number": issue.number,
                        "title": issue.title,
                        "state": issue.state,
                        "status": issue.status,
                        "type": issue.issue_type,
                        "points": issue.points,
                        "priority": issue.priority,
                        "milestone": issue.milestone,
                        "labels": issue.labels,
                        "assignees": issue.assignees,
                        "url": issue.url,
                        "body": body,
                        "body_truncated": truncated,
                    },
                    "backlog": items.iter().map(|x| json!({
                        "id": x.id,
                        "title": x.title,
                        "feature": x.feature,
                        "role": x.role,
                        "details": x.details,
                        "criteria": x.criteria,
                        "other_issues": x.issues.iter().filter(|n| **n != p.issue).collect::<Vec<_>>(),
                    })).collect::<Vec<_>>(),
                    "features": features,
                    "blocks": block_views,
                    "technique": technique,
                    "gaps": gaps,
                    "more": "Le reste à la demande : fonctionnel_get (block), architecture_get, architecture_files, get_issue (commentaires).",
                }))
            }
            .await,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::architecture::{Link, Service, TreeEntry};
    use crate::backlog::{Backlog, Item};
    use crate::fonctionnel::{Block, Feature, Fonctionnel, Role};

    const CRM: &str = super::super::tests::CRM;

    fn data(r: &CallToolResult) -> Value {
        assert_ne!(r.is_error, Some(true), "{:?}", r.content);
        r.structured_content.clone().expect("résultat structuré")
    }

    #[tokio::test]
    async fn gathers_only_what_the_issue_touches() {
        let (s, fake) = super::super::tests::crm().await;
        let f = Fonctionnel {
            version: 1,
            roles: vec![Role {
                id: "admin".into(),
                name: "Administrateur".into(),
                description: String::new(),
            }],
            blocks: vec![
                Block {
                    id: "bo".into(),
                    name: "Back-office".into(),
                    services: vec!["api".into()],
                    features: vec![Feature {
                        id: "bo-clients".into(),
                        title: "Gérer les clients".into(),
                        role: Some("admin".into()),
                        want: "gérer les comptes".into(),
                        need: Some(15),
                        ..Feature::default()
                    }],
                    ..Block::default()
                },
                Block {
                    id: "autre".into(),
                    name: "Autre".into(),
                    x: 300.0,
                    ..Block::default()
                },
            ],
            ..Fonctionnel::default()
        };
        let b = Backlog {
            version: 1,
            items: vec![Item {
                id: "bl-acces".into(),
                title: "Un admin doit avoir accès à la page Clients".into(),
                feature: Some("bo-clients".into()),
                issues: vec![1, 2],
                ..Item::default()
            }],
        };
        let a = crate::architecture::Architecture {
            version: 2,
            services: vec![
                Service {
                    id: "api".into(),
                    name: "API".into(),
                    kind: "backend".into(),
                    path: "apps/api".into(),
                    rules: vec!["Pas de SQL dans les contrôleurs".into()],
                    tree: vec![TreeEntry {
                        path: "src/clients/".into(),
                        role: "Module clients".into(),
                    }],
                    ..Service::default()
                },
                Service {
                    id: "db".into(),
                    name: "Base".into(),
                    kind: "database".into(),
                    x: 300.0,
                    ..Service::default()
                },
                Service {
                    id: "web".into(),
                    name: "Front".into(),
                    kind: "frontend".into(),
                    x: 600.0,
                    ..Service::default()
                },
            ],
            links: vec![Link {
                from: "api".into(),
                to: "db".into(),
                label: "SQL".into(),
                ..Link::default()
            }],
            ..Default::default()
        };
        fake.lock().unwrap().push_files(&[
            (
                "architecture/fonctionnel.json",
                crate::fonctionnel::to_json(&f).as_bytes(),
            ),
            (
                "architecture/backlog.json",
                crate::backlog::to_json(&b).as_bytes(),
            ),
        ]);
        // Architecture technique : lue sur GitHub (contents), testée à part avec `technique`.
        let ctx = data(
            &s.dev_contexte(Parameters(DevContexteParams {
                repo: CRM.into(),
                issue: 1,
            }))
            .await
            .unwrap(),
        );
        assert_eq!(ctx["issue"]["number"], 1);
        assert_eq!(ctx["backlog"][0]["id"], "bl-acces");
        assert_eq!(ctx["backlog"][0]["other_issues"], json!([2]));
        assert_eq!(ctx["features"][0]["id"], "bo-clients");
        assert_eq!(
            ctx["features"][0]["story"],
            "En tant que Administrateur, je veux gérer les comptes."
        );
        assert_eq!(ctx["features"][0]["need"], 15);
        assert_eq!(
            ctx["blocks"].as_array().unwrap().len(),
            1,
            "seul le bloc concerné"
        );
        // Pas d'architecture technique lisible ici : `technique` à part, sur le bloc trouvé.
        let block = &f.blocks[0];
        let t = technique(&a, &[block]);
        assert_eq!(t["services"][0]["id"], "api");
        assert_eq!(t["services"][0]["tree"][0], "src/clients/ — Module clients");
        assert_eq!(t["services"][0]["rules"][0], "Pas de SQL dans les contrôleurs");
        assert_eq!(t["neighbours"][0]["id"], "db");
        assert_eq!(t["links"][0]["label"], "SQL");
        assert_eq!(t["other_services"], json!(["web"]));
        assert!(ctx["gaps"].as_array().unwrap().is_empty(), "{}", ctx["gaps"]);

        // Issue sans lien : le contexte le dit au lieu d'inventer un périmètre.
        let lone = data(
            &s.dev_contexte(Parameters(DevContexteParams {
                repo: CRM.into(),
                issue: 3,
            }))
            .await
            .unwrap(),
        );
        assert!(lone["features"].as_array().unwrap().is_empty());
        assert_eq!(lone["gaps"].as_array().unwrap().len(), 2);
    }
}
