//! Outils MCP de l'architecture fonctionnelle : `fonctionnel_get` (lecture complète, ouverte à
//! l'IA), `fonctionnel_save` (document complet, un commit sur la branche par défaut, contrôle par
//! `sha`), `fonctionnel_link` (lier des issues à une fonctionnalité, une maquette à une page) et
//! `fonctionnel_noter` (note de besoin client sur 20).
//! Modèle et rendu Markdown : `crate::fonctionnel`.

use super::*;
use crate::fonctionnel::{self, Fonctionnel};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct FonctionnelGetParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant d'un bloc : ne rendre que lui (avec tous les rôles et ses flux). Absent : tout.
    pub block: Option<String>,
    /// Rendre aussi `markdown`, le FONCTIONNEL.md tel qu'il est généré (faux par défaut).
    pub markdown: Option<bool>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct FonctionnelSaveParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// `sha` rendu par fonctionnel_get (obligatoire si le document existe déjà) : refusé si le
    /// document a changé depuis.
    pub sha: Option<String>,
    /// Document complet, qui remplace le précédent (garder les positions x, y lues).
    pub fonctionnel: Fonctionnel,
    /// Résumé de la modification (message de commit), facultatif.
    pub message: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct FonctionnelLinkParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Fonctionnalité à laquelle lier des issues (`id`).
    pub feature: Option<String>,
    /// Numéros d'issues à lier à la fonctionnalité.
    #[serde(default)]
    pub add_issues: Vec<u32>,
    /// Numéros d'issues à détacher de la fonctionnalité.
    #[serde(default)]
    pub remove_issues: Vec<u32>,
    /// Écran dont on fixe la maquette (`id`).
    pub page: Option<String>,
    /// Autres écrans qui reçoivent la même maquette (`id`), par exemple tous les écrans réunis
    /// dans la maquette du bloc.
    #[serde(default)]
    pub pages: Vec<String>,
    /// Bloc dont on fixe la maquette (`id`) : l'app cliquable qui réunit ses écrans.
    pub block: Option<String>,
    /// Maquette : `id` d'un artefact design (list_artefacts) ; chaîne vide : retirer.
    pub maquette: Option<String>,
}

/// Note de besoin client d'une fonctionnalité.
#[derive(Debug, Deserialize, JsonSchema)]
pub struct NeedScore {
    /// Fonctionnalité notée (`id`).
    pub feature: String,
    /// Besoin du client sur 20 (à quel point il en a besoin, à quel point il la veut) ; absent ou
    /// `null` : retirer la note.
    pub need: Option<u8>,
    /// Justification courte, sources citées (« cahier des charges § 3.2 », « réunion du 12/11 »).
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct FonctionnelNoterParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Notes à enregistrer, une par fonctionnalité.
    pub scores: Vec<NeedScore>,
}

/// Document lu sur la branche par défaut : (branche, sha du JSON, document) ; `None` s'il n'existe pas.
struct Stored {
    branch: String,
    sha: Option<String>,
    doc: Option<Fonctionnel>,
}

impl GestionProjet {
    async fn load_fonctionnel(&self, repo: &str) -> Result<Stored> {
        let branch = docs::default_branch(&self.gh, repo).await?;
        let entry = docs::list(&self.gh, repo, &branch, fonctionnel::DIR)
            .await?
            .into_iter()
            .find(|e| !e.folder && e.path == fonctionnel::JSON_FILE);
        let Some(entry) = entry else {
            return Ok(Stored {
                branch,
                sha: None,
                doc: None,
            });
        };
        let bytes = docs::blob(&self.gh, repo, &entry.sha).await?;
        let doc = fonctionnel::parse(&String::from_utf8_lossy(&bytes))?;
        Ok(Stored {
            branch,
            sha: Some(entry.sha),
            doc: Some(doc),
        })
    }

    /// Commit du JSON et du Markdown généré ; rend le nouveau `sha` du JSON.
    async fn write_fonctionnel(
        &self,
        repo: &str,
        branch: &str,
        doc: &Fonctionnel,
        message: &str,
    ) -> Result<(String, String)> {
        let changes = vec![
            docs::Change::Put {
                path: fonctionnel::json_path(),
                content: fonctionnel::to_json(doc).into_bytes(),
            },
            docs::Change::Put {
                path: fonctionnel::md_path(),
                content: fonctionnel::render_markdown(doc, repo).into_bytes(),
            },
        ];
        let commit = docs::commit(
            &self.gh,
            repo,
            branch,
            changes,
            &format!("fonctionnel : {message}"),
        )
        .await?;
        let sha = docs::list(&self.gh, repo, branch, fonctionnel::DIR)
            .await?
            .into_iter()
            .find(|e| e.path == fonctionnel::JSON_FILE)
            .map(|e| e.sha)
            .unwrap_or_default();
        Ok((commit, sha))
    }

    /// État des issues liées (numéro → titre, état, avancement), lu en une liste de toutes les
    /// issues du dépôt (5 pages de 100 au plus).
    pub(super) async fn linked_issue_states(&self, repo: &str, wanted: &[u32]) -> Value {
        let mut out = serde_json::Map::new();
        if wanted.is_empty() {
            return Value::Object(out);
        }
        for page in 1..=5 {
            let params = ListIssuesParams {
                repo: Some(repo.to_string()),
                state: StateFilter::All,
                per_page: Some(100),
                page: Some(page),
                ..ListIssuesParams::default()
            };
            let Ok(res) = self.issues_in(repo, &params, false).await else {
                break;
            };
            for i in res.issues.iter().filter(|i| wanted.contains(&i.number)) {
                out.insert(
                    i.number.to_string(),
                    json!({
                        "number": i.number,
                        "title": i.title,
                        "state": i.state,
                        "status": i.status,
                        "url": i.url,
                    }),
                );
            }
            if !res.has_more || out.len() == wanted.len() {
                break;
            }
        }
        Value::Object(out)
    }
}

fn levels() -> Value {
    json!({
        "priorities": fonctionnel::PRIORITIES.iter().map(|(id, label)| json!({ "id": id, "label": label })).collect::<Vec<_>>(),
        "access": fonctionnel::ACCESS_LEVELS.iter().map(|(id, label)| json!({ "id": id, "label": label })).collect::<Vec<_>>(),
    })
}

#[tool_router(router = fonctionnel_router, vis = "pub(crate)")]
impl GestionProjet {
    #[tool(
        description = "Architecture fonctionnelle du projet (recueil du besoin), à lire avant de rédiger des issues, un planning, une maquette ou du code d'interface : rôles du projet (client, admin…), blocs fonctionnels (front espace client, back-office, API, stockage, ingestion…) avec leurs services de l'architecture technique, leurs pages, sous-catégories qui rangent les fonctionnalités (`kind` : ecran par défaut, avec rôles qui y accèdent, navigation, maquette = id d'artefact ; ou backend / donnees, sans interface), leurs fonctionnalités en user stories (En tant que <rôle>, je veux… afin de…, priorité MoSCoW must/should/could/wont, critères d'acceptation, pages, droits par rôle lecture/ecriture, issues liées), leurs entités de données, et les flux entre blocs (libellé, sens, données). Rend aussi le `sha` (à renvoyer à fonctionnel_save), l'état des issues liées (`issues`), les services techniques connus (`services`) et des compteurs (`stats`). `block` : un seul bloc ; `markdown: true` : le FONCTIONNEL.md généré. Fichiers : architecture/fonctionnel.json et architecture/FONCTIONNEL.md de la branche par défaut.",
        annotations(read_only_hint = true)
    )]
    async fn fonctionnel_get(&self, Parameters(p): Parameters<FonctionnelGetParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let stored = self.load_fonctionnel(&repo).await?;
                let services: Vec<Value> = match self.load_architecture(&repo).await {
                    Ok((Some(a), _)) => a
                        .services
                        .iter()
                        .map(|s| json!({ "id": s.id, "name": s.name, "kind": s.kind, "tech": s.tech }))
                        .collect(),
                    _ => Vec::new(),
                };
                let issues = match &stored.doc {
                    Some(d) => self.linked_issue_states(&repo, &fonctionnel::linked_issues(d)).await,
                    None => json!({}),
                };
                let block = p.block.as_deref().map(str::trim).filter(|b| !b.is_empty());
                let shown = match (&stored.doc, block) {
                    (Some(d), Some(b)) => Some(fonctionnel::only_block(d, b).ok_or_else(|| {
                        anyhow!(
                            "Bloc introuvable : « {b} » (blocs : {}).",
                            d.blocks.iter().map(|x| x.id.as_str()).collect::<Vec<_>>().join(", ")
                        )
                    })?),
                    (d, _) => d.clone(),
                };
                let markdown = match (&stored.doc, p.markdown.unwrap_or(false)) {
                    (Some(d), true) => Some(fonctionnel::render_markdown(d, &repo)),
                    _ => None,
                };
                Ok(json!({
                    "repo": repo,
                    "branch": stored.branch,
                    "path": fonctionnel::json_path(),
                    "markdown_path": fonctionnel::md_path(),
                    "url": format!("https://github.com/{repo}/blob/{}/{}", stored.branch, fonctionnel::md_path()),
                    "exists": stored.doc.is_some(),
                    "sha": stored.sha,
                    "stats": stored.doc.as_ref().map(fonctionnel::stats),
                    "fonctionnel": shown,
                    "issues": issues,
                    "services": services,
                    "levels": levels(),
                    "markdown": markdown,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Enregistre l'architecture fonctionnelle complète (remplace la précédente) : commit de architecture/fonctionnel.json et du FONCTIONNEL.md généré directement sur la branche par défaut. Renvoyer le `sha` lu avec fonctionnel_get (refus si le document a changé entre-temps : relire et refaire). Vérifie identifiants (minuscules, chiffres, - ou _ ; pages et fonctionnalités uniques dans tout le document), rôles, pages liées, flux et couleurs. Garder les positions (x, y), les maquettes et les issues déjà liées. Une IA ne l'appelle qu'après avoir montré les changements et obtenu l'accord explicite de l'utilisateur.",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = false)
    )]
    async fn fonctionnel_save(&self, Parameters(p): Parameters<FonctionnelSaveParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let mut doc = p.fonctionnel;
                fonctionnel::normalize(&mut doc);
                fonctionnel::validate(&doc)?;
                let stored = self.load_fonctionnel(&repo).await?;
                let given = p.sha.as_deref().map(str::trim).filter(|s| !s.is_empty());
                match (&stored.sha, given) {
                    (Some(current), Some(sha)) if current != sha => bail!(
                        "L'architecture fonctionnelle a été modifiée entre-temps (par un coéquipier ou une IA) : relisez-la avec fonctionnel_get, refaites vos changements sur cette version, puis enregistrez avec son sha."
                    ),
                    (Some(_), None) => bail!(
                        "L'architecture fonctionnelle existe déjà : lisez-la avec fonctionnel_get et renvoyez son `sha` pour la remplacer."
                    ),
                    _ => {}
                }
                let message = p
                    .message
                    .as_deref()
                    .map(|m| m.split_whitespace().collect::<Vec<_>>().join(" "))
                    .filter(|m| !m.is_empty())
                    .unwrap_or_else(|| if stored.doc.is_some() { "mise à jour".into() } else { "création".into() });
                let (commit, sha) = self.write_fonctionnel(&repo, &stored.branch, &doc, &message).await?;
                Ok(json!({
                    "repo": repo,
                    "branch": stored.branch,
                    "path": fonctionnel::json_path(),
                    "sha": sha,
                    "commit": commit,
                    "created": stored.doc.is_none(),
                    "stats": fonctionnel::stats(&doc),
                    "fonctionnel": doc,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Lie des issues GitHub à une fonctionnalité de l'architecture fonctionnelle (`feature` + `add_issues` / `remove_issues`) et/ou fixe une maquette (`maquette` = id d'un artefact design, chaîne vide pour la retirer) : celle d'un bloc (`block`, l'app cliquable qui réunit ses écrans) et/ou celle d'écrans (`page`, `pages` : les écrans dessinés dans cette maquette). Modifie seulement ces champs, sur la dernière version (un commit sur la branche par défaut). À appeler après avoir créé les issues d'une fonctionnalité (avant le backlog), dessiné un écran dans la maquette de son bloc (skill generer-maquette), ou regroupé d'anciennes maquettes d'écran dans celle du bloc.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn fonctionnel_link(&self, Parameters(p): Parameters<FonctionnelLinkParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let feature = p.feature.as_deref().map(str::trim).filter(|f| !f.is_empty());
                let page = p.page.as_deref().map(str::trim).filter(|f| !f.is_empty());
                let mut screens: Vec<&str> = page.into_iter().collect();
                for id in p.pages.iter().map(|s| s.trim()).filter(|s| !s.is_empty()) {
                    if !screens.contains(&id) {
                        screens.push(id);
                    }
                }
                let block = p.block.as_deref().map(str::trim).filter(|f| !f.is_empty());
                if feature.is_none() && screens.is_empty() && block.is_none() {
                    bail!(
                        "Rien à lier : précisez `feature` (avec add_issues / remove_issues), ou `block` / `page` / `pages` (avec maquette)."
                    );
                }
                if feature.is_some() && p.add_issues.is_empty() && p.remove_issues.is_empty() {
                    bail!("Précisez les issues à lier (`add_issues`) ou à détacher (`remove_issues`).");
                }
                if (!screens.is_empty() || block.is_some()) && p.maquette.is_none() {
                    bail!("Précisez la maquette (`maquette` : id d'un artefact, ou \"\" pour la retirer).");
                }
                let stored = self.load_fonctionnel(&repo).await?;
                let mut doc = stored.doc.ok_or_else(|| {
                    anyhow!("Le dépôt n'a pas encore d'architecture fonctionnelle : créez-la d'abord (fonctionnel_save).")
                })?;
                let mut parts = Vec::new();
                if let Some(id) = feature {
                    let (_, x) = fonctionnel::feature_mut(&mut doc, id).ok_or_else(|| {
                        anyhow!("Fonctionnalité introuvable : « {id} ». Appelez fonctionnel_get pour la liste.")
                    })?;
                    x.issues.extend(p.add_issues.iter().copied());
                    x.issues.retain(|n| !p.remove_issues.contains(n));
                    parts.push(format!("issues de « {} »", x.title));
                }
                if let Some(id) = block {
                    let b = doc.blocks.iter_mut().find(|b| b.id == id).ok_or_else(|| {
                        anyhow!("Bloc introuvable : « {id} ». Appelez fonctionnel_get pour la liste.")
                    })?;
                    b.maquette = p.maquette.clone();
                    parts.push(format!("maquette du bloc « {} »", b.name));
                }
                for id in &screens {
                    let id = *id;
                    let pg = fonctionnel::page_mut(&mut doc, id).ok_or_else(|| {
                        anyhow!("Page introuvable : « {id} ». Appelez fonctionnel_get pour la liste.")
                    })?;
                    if !pg.kind.is_ecran() && p.maquette.as_deref().is_some_and(|m| !m.trim().is_empty()) {
                        bail!("« {} » n'est pas un écran ({}) : pas de maquette.", pg.name, pg.kind.label());
                    }
                    pg.maquette = p.maquette.clone();
                    parts.push(format!("maquette de « {} »", pg.name));
                }
                fonctionnel::normalize(&mut doc);
                fonctionnel::validate(&doc)?;
                let (commit, sha) = self
                    .write_fonctionnel(&repo, &stored.branch, &doc, &format!("lie {}", parts.join(" et ")))
                    .await?;
                let feature_value = feature.and_then(|id| {
                    doc.blocks.iter().flat_map(|b| b.features.iter()).find(|x| x.id == id).cloned()
                });
                let page_value =
                    page.and_then(|id| doc.blocks.iter().flat_map(|b| b.pages.iter()).find(|x| x.id == id).cloned());
                let block_value = block.and_then(|id| doc.blocks.iter().find(|b| b.id == id)).map(|b| {
                    json!({
                        "id": b.id,
                        "name": b.name,
                        "maquette": b.maquette,
                        "pages": b.pages.iter().filter(|p| p.maquette.is_some()).map(|p| json!({ "id": p.id, "maquette": p.maquette })).collect::<Vec<_>>(),
                    })
                });
                Ok(json!({
                    "repo": repo,
                    "sha": sha,
                    "commit": commit,
                    "feature": feature_value,
                    "page": page_value,
                    "block": block_value,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Enregistre la note de besoin client (sur 20) de fonctionnalités de l'architecture fonctionnelle : à quel point le client en a besoin, à quel point il la veut (20 : indispensable à ses yeux, 0 : il n'en a pas l'usage), avec une justification qui cite ses sources. Modifie seulement ces notes, sur la dernière version (un commit sur la branche par défaut). `need` absent : retire la note. Une IA ne l'appelle qu'après avoir montré les notes et obtenu l'accord de l'utilisateur (skill noter-besoin).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn fonctionnel_noter(&self, Parameters(p): Parameters<FonctionnelNoterParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                if p.scores.is_empty() {
                    bail!("Aucune note à enregistrer (`scores` vide).");
                }
                let stored = self.load_fonctionnel(&repo).await?;
                let mut doc = stored.doc.ok_or_else(|| {
                    anyhow!("Le dépôt n'a pas encore d'architecture fonctionnelle : créez-la d'abord (fonctionnel_save).")
                })?;
                let mut titles = Vec::new();
                for sc in &p.scores {
                    let id = sc.feature.trim();
                    if sc.need.is_some_and(|n| n > fonctionnel::MAX_NEED) {
                        bail!("« {id} » : le besoin client se note sur {} (reçu {}).", fonctionnel::MAX_NEED, sc.need.unwrap_or_default());
                    }
                    let (_, x) = fonctionnel::feature_mut(&mut doc, id).ok_or_else(|| {
                        anyhow!("Fonctionnalité introuvable : « {id} ». Appelez fonctionnel_get pour la liste.")
                    })?;
                    x.need = sc.need;
                    x.need_note = sc.note.trim().to_string();
                    titles.push(x.title.clone());
                }
                fonctionnel::normalize(&mut doc);
                fonctionnel::validate(&doc)?;
                let message = if titles.len() == 1 {
                    format!("besoin client de « {} »", titles[0])
                } else {
                    format!("besoin client de {} fonctionnalités", titles.len())
                };
                let (commit, sha) = self.write_fonctionnel(&repo, &stored.branch, &doc, &message).await?;
                let scored: Vec<Value> = p
                    .scores
                    .iter()
                    .filter_map(|sc| {
                        doc.blocks
                            .iter()
                            .flat_map(|b| b.features.iter())
                            .find(|x| x.id == sc.feature.trim())
                            .map(|x| json!({ "id": x.id, "title": x.title, "need": x.need, "need_note": x.need_note }))
                    })
                    .collect();
                Ok(json!({ "repo": repo, "sha": sha, "commit": commit, "features": scored }))
            }
            .await,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fonctionnel::{Block, Feature, Flow, Page, Priority, Role};

    const CRM: &str = super::super::tests::CRM;

    fn data(r: &CallToolResult) -> Value {
        assert_ne!(r.is_error, Some(true), "{:?}", r.content);
        r.structured_content.clone().expect("résultat structuré")
    }

    fn error(r: &CallToolResult) -> String {
        assert_eq!(r.is_error, Some(true), "erreur attendue");
        format!("{:?}", r.content)
    }

    fn doc() -> Fonctionnel {
        Fonctionnel {
            version: 1,
            roles: vec![Role {
                id: "client".into(),
                name: "Client".into(),
                description: String::new(),
            }],
            blocks: vec![
                Block {
                    id: "espace-client".into(),
                    name: "Front espace client".into(),
                    services: vec!["web".into()],
                    pages: vec![Page {
                        id: "ec-commandes".into(),
                        name: "Mes commandes".into(),
                        roles: vec!["client".into()],
                        ..Page::default()
                    }],
                    features: vec![Feature {
                        id: "ec-suivi".into(),
                        title: "Suivre une commande".into(),
                        role: Some("client".into()),
                        want: "voir l'état de ma commande".into(),
                        priority: Priority::Must,
                        pages: vec!["ec-commandes".into()],
                        ..Feature::default()
                    }],
                    ..Block::default()
                },
                Block {
                    id: "api".into(),
                    name: "API".into(),
                    x: 400.0,
                    ..Block::default()
                },
            ],
            flows: vec![Flow {
                from: "espace-client".into(),
                to: "api".into(),
                label: "Commandes".into(),
                ..Flow::default()
            }],
        }
    }

    async fn get(s: &GestionProjet, block: Option<&str>) -> CallToolResult {
        s.fonctionnel_get(Parameters(FonctionnelGetParams {
            repo: CRM.into(),
            block: block.map(str::to_string),
            markdown: Some(true),
        }))
        .await
        .unwrap()
    }

    async fn save(s: &GestionProjet, sha: Option<&str>, f: Fonctionnel) -> CallToolResult {
        s.fonctionnel_save(Parameters(FonctionnelSaveParams {
            repo: CRM.into(),
            sha: sha.map(str::to_string),
            fonctionnel: f,
            message: None,
        }))
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn scores_the_client_need_of_features() {
        let (s, fake) = super::super::tests::crm().await;
        data(&save(&s, None, doc()).await);
        let scored = data(
            &s.fonctionnel_noter(Parameters(FonctionnelNoterParams {
                repo: CRM.into(),
                scores: vec![NeedScore {
                    feature: "ec-suivi".into(),
                    need: Some(17),
                    note: "Demandé en priorité (cahier des charges § 2).".into(),
                }],
            }))
            .await
            .unwrap(),
        );
        assert_eq!(scored["features"][0]["need"], 17);
        let md =
            String::from_utf8(fake.lock().unwrap().files()["architecture/FONCTIONNEL.md"].clone()).unwrap();
        assert!(md.contains("besoin client **17/20**"), "{md}");
        assert!(md.contains("Besoin : Demandé en priorité"), "{md}");
        let read = data(&get(&s, None).await);
        assert_eq!(read["fonctionnel"]["blocks"][0]["features"][0]["need"], 17);
        assert_eq!(read["stats"]["features_scored"], 1);

        let too_high = s
            .fonctionnel_noter(Parameters(FonctionnelNoterParams {
                repo: CRM.into(),
                scores: vec![NeedScore {
                    feature: "ec-suivi".into(),
                    need: Some(21),
                    note: String::new(),
                }],
            }))
            .await
            .unwrap();
        assert!(error(&too_high).contains("sur 20"));
        let unknown = s
            .fonctionnel_noter(Parameters(FonctionnelNoterParams {
                repo: CRM.into(),
                scores: vec![NeedScore {
                    feature: "rien".into(),
                    need: Some(3),
                    note: String::new(),
                }],
            }))
            .await
            .unwrap();
        assert!(error(&unknown).contains("introuvable"));
    }

    #[tokio::test]
    async fn fonctionnel_lives_on_the_default_branch() {
        let (s, fake) = super::super::tests::crm().await;
        let empty = data(&get(&s, None).await);
        assert_eq!(empty["exists"], false);
        assert_eq!(empty["sha"], Value::Null);
        assert_eq!(empty["levels"]["priorities"][0]["id"], "must");

        // Création : JSON et Markdown commités directement sur la branche par défaut.
        let created = data(&save(&s, None, doc()).await);
        assert_eq!(created["created"], true);
        let sha = created["sha"].as_str().unwrap().to_string();
        assert!(!sha.is_empty());
        let files = fake.lock().unwrap().files();
        let md = String::from_utf8(files["architecture/FONCTIONNEL.md"].clone()).unwrap();
        assert!(md.contains("b_espace_client -->|\"Commandes\"| b_api"), "{md}");
        assert!(files.contains_key("architecture/fonctionnel.json"));

        // Lecture : document, sha, compteurs ; un bloc seul.
        let got = data(&get(&s, None).await);
        assert_eq!(got["exists"], true);
        assert_eq!(got["sha"], sha);
        assert_eq!(got["stats"]["features"], 1);
        assert_eq!(got["fonctionnel"]["blocks"][0]["features"][0]["priority"], "must");
        assert!(
            got["markdown"]
                .as_str()
                .unwrap()
                .contains("# Architecture fonctionnelle")
        );
        let api = data(&get(&s, Some("api")).await);
        assert_eq!(api["fonctionnel"]["blocks"].as_array().unwrap().len(), 1);
        assert_eq!(api["fonctionnel"]["flows"].as_array().unwrap().len(), 1);
        assert!(error(&get(&s, Some("absent")).await).contains("Bloc introuvable"));

        // Remplacer sans sha, ou avec un sha dépassé : refusé.
        assert!(error(&save(&s, None, doc()).await).contains("renvoyez son `sha`"));
        let mut next = doc();
        next.blocks[1].description = "Point d'entrée unique.".into();
        let updated = data(&save(&s, Some(&sha), next.clone()).await);
        assert_eq!(updated["created"], false);
        let sha2 = updated["sha"].as_str().unwrap().to_string();
        assert_ne!(sha2, sha);
        assert!(error(&save(&s, Some(&sha), next.clone()).await).contains("modifiée entre-temps"));

        // Document invalide : refusé avant tout commit.
        let mut bad = next.clone();
        bad.flows[0].to = "ingestion".into();
        assert!(error(&save(&s, Some(&sha2), bad).await).contains("« ingestion » n'existe pas"));

        // Lier des issues à une fonctionnalité et une maquette à une page.
        let linked = data(
            &s.fonctionnel_link(Parameters(FonctionnelLinkParams {
                repo: CRM.into(),
                feature: Some("ec-suivi".into()),
                add_issues: vec![3, 1, 3],
                remove_issues: vec![],
                page: Some("ec-commandes".into()),
                pages: vec![],
                block: None,
                maquette: Some("maquette-mes-commandes".into()),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(linked["feature"]["issues"], json!([1, 3]));
        assert_eq!(linked["page"]["maquette"], "maquette-mes-commandes");
        let got = data(&get(&s, None).await);
        assert_eq!(got["sha"], linked["sha"]);
        // État des issues liées, lu dans les issues du dépôt.
        assert_eq!(got["issues"]["1"]["number"], 1);
        assert!(got["issues"]["1"]["title"].is_string());
        assert_eq!(got["stats"]["features_with_issues"], 1);

        let unlinked = data(
            &s.fonctionnel_link(Parameters(FonctionnelLinkParams {
                repo: CRM.into(),
                feature: Some("ec-suivi".into()),
                add_issues: vec![],
                remove_issues: vec![3],
                page: Some("ec-commandes".into()),
                pages: vec![],
                block: None,
                maquette: Some(String::new()),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(unlinked["feature"]["issues"], json!([1]));
        assert_eq!(unlinked["page"]["maquette"], Value::Null);
        let missing = s
            .fonctionnel_link(Parameters(FonctionnelLinkParams {
                repo: CRM.into(),
                feature: Some("absente".into()),
                add_issues: vec![1],
                remove_issues: vec![],
                page: None,
                pages: vec![],
                block: None,
                maquette: None,
            }))
            .await
            .unwrap();
        assert!(error(&missing).contains("Fonctionnalité introuvable"));
        let nothing = s
            .fonctionnel_link(Parameters(FonctionnelLinkParams {
                repo: CRM.into(),
                feature: None,
                add_issues: vec![],
                remove_issues: vec![],
                page: None,
                pages: vec![],
                block: None,
                maquette: None,
            }))
            .await
            .unwrap();
        assert!(error(&nothing).contains("Rien à lier"));

        // Maquette d'un bloc et de ses écrans en un appel (regroupement d'anciennes maquettes).
        let grouped = data(
            &s.fonctionnel_link(Parameters(FonctionnelLinkParams {
                repo: CRM.into(),
                feature: None,
                add_issues: vec![],
                remove_issues: vec![],
                page: None,
                pages: vec!["ec-commandes".into(), " ec-commandes ".into()],
                block: Some("espace-client".into()),
                maquette: Some("maquette-espace-client".into()),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(grouped["block"]["maquette"], "maquette-espace-client");
        assert_eq!(
            grouped["block"]["pages"],
            json!([{ "id": "ec-commandes", "maquette": "maquette-espace-client" }])
        );
        let got = data(&get(&s, None).await);
        assert_eq!(
            got["fonctionnel"]["blocks"][0]["maquette"],
            "maquette-espace-client"
        );
        let no_block = s
            .fonctionnel_link(Parameters(FonctionnelLinkParams {
                repo: CRM.into(),
                feature: None,
                add_issues: vec![],
                remove_issues: vec![],
                page: None,
                pages: vec![],
                block: Some("absent".into()),
                maquette: Some("x".into()),
            }))
            .await
            .unwrap();
        assert!(error(&no_block).contains("Bloc introuvable"));
    }
}
