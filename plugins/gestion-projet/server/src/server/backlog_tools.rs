//! Outils MCP du backlog : `backlog_get` (lecture, avec les fonctionnalités et l'état des issues
//! liées), `backlog_save` (document complet, un commit sur la branche par défaut, contrôle par
//! `sha`) et `backlog_link` (lier des issues à un élément : son découpage).
//! Modèle et rendu Markdown : `crate::backlog`.

use super::*;
use crate::backlog::{self, Backlog};
use crate::fonctionnel::{self, Fonctionnel};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct BacklogGetParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Ne rendre que les éléments de cette fonctionnalité (`id`).
    pub feature: Option<String>,
    /// Ne rendre que ces éléments (`id`).
    #[serde(default)]
    pub items: Vec<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct BacklogSaveParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// `sha` rendu par backlog_get (obligatoire si le backlog existe déjà) : refusé s'il a changé
    /// depuis.
    pub sha: Option<String>,
    /// Backlog complet, qui remplace le précédent (l'ordre des éléments est celui du backlog ;
    /// garder les issues déjà liées).
    pub backlog: Backlog,
    /// Résumé de la modification (message de commit), facultatif.
    pub message: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct BacklogLinkParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Élément du backlog (`id`).
    pub item: String,
    /// Numéros d'issues à lier à l'élément.
    #[serde(default)]
    pub add_issues: Vec<u32>,
    /// Numéros d'issues à détacher de l'élément.
    #[serde(default)]
    pub remove_issues: Vec<u32>,
}

pub(super) struct StoredBacklog {
    pub(super) branch: String,
    pub(super) sha: Option<String>,
    pub(super) doc: Option<Backlog>,
    /// Architecture fonctionnelle, si elle existe (fonctionnalités et rôles cités).
    pub(super) fonctionnel: Option<Fonctionnel>,
}

impl GestionProjet {
    pub(super) async fn load_backlog(&self, repo: &str) -> Result<StoredBacklog> {
        let branch = docs::default_branch(&self.gh, repo).await?;
        let entries = docs::list(&self.gh, repo, &branch, fonctionnel::DIR).await?;
        let blob = |name: &str| {
            entries
                .iter()
                .find(|e| !e.folder && e.path == name)
                .map(|e| e.sha.clone())
        };
        let (json_sha, fonc_sha) = (blob(backlog::JSON_FILE), blob(fonctionnel::JSON_FILE));
        let doc = match &json_sha {
            Some(sha) => Some(backlog::parse(&String::from_utf8_lossy(
                &docs::blob(&self.gh, repo, sha).await?,
            ))?),
            None => None,
        };
        let fonctionnel = match &fonc_sha {
            Some(sha) => Some(fonctionnel::parse(&String::from_utf8_lossy(
                &docs::blob(&self.gh, repo, sha).await?,
            ))?),
            None => None,
        };
        Ok(StoredBacklog {
            branch,
            sha: json_sha,
            doc,
            fonctionnel,
        })
    }

    /// Commit du JSON et du Markdown généré ; rend (commit, nouveau `sha` du JSON).
    async fn write_backlog(
        &self,
        repo: &str,
        stored: &StoredBacklog,
        doc: &Backlog,
        message: &str,
    ) -> Result<(String, String)> {
        let changes = vec![
            docs::Change::Put {
                path: backlog::json_path(),
                content: backlog::to_json(doc).into_bytes(),
            },
            docs::Change::Put {
                path: backlog::md_path(),
                content: backlog::render_markdown(doc, stored.fonctionnel.as_ref(), repo).into_bytes(),
            },
        ];
        let commit = docs::commit(
            &self.gh,
            repo,
            &stored.branch,
            changes,
            &format!("backlog : {message}"),
        )
        .await?;
        let sha = docs::list(&self.gh, repo, &stored.branch, fonctionnel::DIR)
            .await?
            .into_iter()
            .find(|e| e.path == backlog::JSON_FILE)
            .map(|e| e.sha)
            .unwrap_or_default();
        Ok((commit, sha))
    }
}

/// Fonctionnalités de l'architecture fonctionnelle, à plat (pour rattacher un élément).
fn features_of(f: Option<&Fonctionnel>) -> Vec<Value> {
    f.map(|f| {
        f.blocks
            .iter()
            .flat_map(|b| {
                b.features.iter().map(move |x| {
                    json!({
                        "id": x.id,
                        "title": x.title,
                        "block": b.id,
                        "block_name": b.name,
                        "role": x.role,
                        "want": x.want,
                        "benefit": x.benefit,
                        "priority": x.priority.id(),
                        "criteria": x.criteria,
                        "pages": x.pages,
                        "issues": x.issues,
                        "need": x.need,
                        "need_note": x.need_note,
                    })
                })
            })
            .collect()
    })
    .unwrap_or_default()
}

fn roles_of(f: Option<&Fonctionnel>) -> Vec<Value> {
    f.map(|f| {
        f.roles
            .iter()
            .map(|r| json!({ "id": r.id, "name": r.name }))
            .collect()
    })
    .unwrap_or_default()
}

#[tool_router(router = backlog_router, vis = "pub(crate)")]
impl GestionProjet {
    #[tool(
        description = "Backlog du projet : éléments (user stories précises) entre les fonctionnalités de l'architecture fonctionnelle et les issues. Un élément (« Un admin doit avoir accès à la page Catalogue ») détaille une fonctionnalité (`feature`, facultatif : absent pour un élément libre — socle, dette technique), a un rôle facultatif, des précisions (`details`, markdown), des critères d'acceptation, une priorité MoSCoW, un état choisi à la main tant qu'il n'est pas découpé (`a-affiner` ou `pret`) et les issues qui le réalisent (`issues` : son découpage). L'ordre des éléments est l'ordre du backlog. Rend aussi le `sha` (à renvoyer à backlog_save), les fonctionnalités et rôles de l'architecture fonctionnelle (`features`, `roles`), l'état des issues liées (`issues`), le nombre d'éléments par fonctionnalité (`by_feature`) et des compteurs (`stats`). `feature` ou `items` : seulement ces éléments. Fichiers : architecture/backlog.json et architecture/BACKLOG.md de la branche par défaut.",
        annotations(read_only_hint = true)
    )]
    async fn backlog_get(&self, Parameters(p): Parameters<BacklogGetParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let stored = self.load_backlog(&repo).await?;
                let doc = stored.doc.clone().unwrap_or_default();
                let feature = p.feature.as_deref().map(str::trim).filter(|f| !f.is_empty());
                let wanted: Vec<&str> = p.items.iter().map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
                let mut shown = doc.clone();
                shown.items.retain(|x| {
                    feature.is_none_or(|f| x.feature.as_deref() == Some(f))
                        && (wanted.is_empty() || wanted.contains(&x.id.as_str()))
                });
                let issues = self.linked_issue_states(&repo, &backlog::linked_issues(&shown)).await;
                Ok(json!({
                    "repo": repo,
                    "branch": stored.branch,
                    "path": backlog::json_path(),
                    "url": format!("https://github.com/{repo}/blob/{}/{}", stored.branch, backlog::md_path()),
                    "exists": stored.doc.is_some(),
                    "sha": stored.sha,
                    "stats": backlog::stats(&doc),
                    "backlog": shown,
                    "issues": issues,
                    "by_feature": backlog::count_by_feature(&doc),
                    "features": features_of(stored.fonctionnel.as_ref()),
                    "roles": roles_of(stored.fonctionnel.as_ref()),
                    "states": backlog::STATES.iter().map(|(id, label)| json!({ "id": id, "label": label })).collect::<Vec<_>>(),
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Enregistre le backlog complet (remplace le précédent) : commit de architecture/backlog.json et du BACKLOG.md généré directement sur la branche par défaut. Renvoyer le `sha` lu avec backlog_get (refus si le backlog a changé entre-temps : relire et refaire). Vérifie les identifiants (minuscules, chiffres, - ou _, uniques), les titres, et que les fonctionnalités et rôles cités existent dans l'architecture fonctionnelle. Garder l'ordre voulu et les issues déjà liées. Une IA ne l'appelle qu'après avoir montré les éléments et obtenu l'accord explicite de l'utilisateur.",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = false)
    )]
    async fn backlog_save(&self, Parameters(p): Parameters<BacklogSaveParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let mut doc = p.backlog;
                backlog::normalize(&mut doc);
                let stored = self.load_backlog(&repo).await?;
                backlog::validate(&doc, stored.fonctionnel.as_ref())?;
                let given = p.sha.as_deref().map(str::trim).filter(|s| !s.is_empty());
                match (&stored.sha, given) {
                    (Some(current), Some(sha)) if current != sha => bail!(
                        "Le backlog a été modifié entre-temps (par un coéquipier ou une IA) : relisez-le avec backlog_get, refaites vos changements sur cette version, puis enregistrez avec son sha."
                    ),
                    (Some(_), None) => {
                        bail!("Le backlog existe déjà : lisez-le avec backlog_get et renvoyez son `sha` pour le remplacer.")
                    }
                    _ => {}
                }
                let message = p
                    .message
                    .as_deref()
                    .map(|m| m.split_whitespace().collect::<Vec<_>>().join(" "))
                    .filter(|m| !m.is_empty())
                    .unwrap_or_else(|| if stored.doc.is_some() { "mise à jour".into() } else { "création".into() });
                let (commit, sha) = self.write_backlog(&repo, &stored, &doc, &message).await?;
                Ok(json!({
                    "repo": repo,
                    "branch": stored.branch,
                    "path": backlog::json_path(),
                    "sha": sha,
                    "commit": commit,
                    "created": stored.doc.is_none(),
                    "stats": backlog::stats(&doc),
                    "by_feature": backlog::count_by_feature(&doc),
                    "backlog": doc,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Lie des issues GitHub à un élément du backlog (`item` + `add_issues` / `remove_issues`) : son découpage. Modifie seulement ce champ, sur la dernière version (un commit sur la branche par défaut). À appeler après avoir créé les issues d'un élément (skill decouper-backlog), ou pour rattacher une issue existante.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = true)
    )]
    async fn backlog_link(&self, Parameters(p): Parameters<BacklogLinkParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                if p.add_issues.is_empty() && p.remove_issues.is_empty() {
                    bail!("Précisez les issues à lier (`add_issues`) ou à détacher (`remove_issues`).");
                }
                let stored = self.load_backlog(&repo).await?;
                let mut doc = stored.doc.clone().ok_or_else(|| {
                    anyhow!("Le dépôt n'a pas encore de backlog : créez-le d'abord (backlog_save).")
                })?;
                let id = p.item.trim();
                let x = doc.items.iter_mut().find(|x| x.id == id).ok_or_else(|| {
                    anyhow!("Élément introuvable : « {id} ». Appelez backlog_get pour la liste.")
                })?;
                x.issues.extend(p.add_issues.iter().copied());
                x.issues.retain(|n| !p.remove_issues.contains(n));
                let title = x.title.clone();
                backlog::normalize(&mut doc);
                let (commit, sha) = self
                    .write_backlog(&repo, &stored, &doc, &format!("issues de « {title} »"))
                    .await?;
                let item = doc.items.iter().find(|x| x.id == id).cloned();
                Ok(json!({ "repo": repo, "sha": sha, "commit": commit, "item": item }))
            }
            .await,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backlog::{Item, ItemState};

    const CRM: &str = super::super::tests::CRM;

    fn data(r: &CallToolResult) -> Value {
        assert_ne!(r.is_error, Some(true), "{:?}", r.content);
        r.structured_content.clone().expect("résultat structuré")
    }

    fn error(r: &CallToolResult) -> String {
        assert_eq!(r.is_error, Some(true), "erreur attendue");
        format!("{:?}", r.content)
    }

    fn doc() -> Backlog {
        Backlog {
            version: 1,
            items: vec![
                Item {
                    id: "bl-admin-acces".into(),
                    title: "Un admin doit avoir accès à la page Catalogue".into(),
                    criteria: vec!["Un client reçoit 403".into()],
                    ..Item::default()
                },
                Item {
                    id: "bl-journal".into(),
                    title: "Journaliser les accès refusés".into(),
                    state: ItemState::Pret,
                    ..Item::default()
                },
            ],
        }
    }

    async fn get(s: &GestionProjet) -> Value {
        data(
            &s.backlog_get(Parameters(BacklogGetParams {
                repo: CRM.into(),
                feature: None,
                items: vec![],
            }))
            .await
            .unwrap(),
        )
    }

    async fn save(s: &GestionProjet, sha: Option<&str>, b: Backlog) -> CallToolResult {
        s.backlog_save(Parameters(BacklogSaveParams {
            repo: CRM.into(),
            sha: sha.map(str::to_string),
            backlog: b,
            message: None,
        }))
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn backlog_lives_on_the_default_branch() {
        let (s, fake) = super::super::tests::crm().await;
        let empty = get(&s).await;
        assert_eq!(empty["exists"], false);
        assert_eq!(empty["states"][0]["id"], "a-affiner");

        let created = data(&save(&s, None, doc()).await);
        assert_eq!(created["created"], true);
        let sha = created["sha"].as_str().unwrap().to_string();
        let files = fake.lock().unwrap().files();
        let md = String::from_utf8(files["architecture/BACKLOG.md"].clone()).unwrap();
        assert!(md.contains("Sans fonctionnalité"), "{md}");

        // Sans sha, ou avec un sha périmé : refus.
        assert!(error(&save(&s, None, doc()).await).contains("existe déjà"));
        assert!(error(&save(&s, Some("vieux"), doc()).await).contains("modifié entre-temps"));

        // Fonctionnalité inconnue : refus (pas d'architecture fonctionnelle → pas de vérification).
        let mut bad = doc();
        bad.items[0].id = "Mauvais Id".into();
        assert!(error(&save(&s, Some(&sha), bad).await).contains("invalide"));

        // Découpage : issues liées à un élément.
        let linked = data(
            &s.backlog_link(Parameters(BacklogLinkParams {
                repo: CRM.into(),
                item: "bl-admin-acces".into(),
                add_issues: vec![3, 1],
                remove_issues: vec![],
            }))
            .await
            .unwrap(),
        );
        assert_eq!(linked["item"]["issues"], json!([1, 3]));
        let read = get(&s).await;
        assert_eq!(read["stats"]["decoupes"], 1);
        assert_eq!(read["backlog"]["items"][0]["issues"], json!([1, 3]));
        assert_eq!(read["sha"], linked["sha"]);

        let missing = s
            .backlog_link(Parameters(BacklogLinkParams {
                repo: CRM.into(),
                item: "rien".into(),
                add_issues: vec![1],
                remove_issues: vec![],
            }))
            .await
            .unwrap();
        assert!(error(&missing).contains("introuvable"));
    }
}
