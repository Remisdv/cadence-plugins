//! Outils MCP du bloc-notes : `list_notes` (lecture), `save_note` (créer ou modifier une note) et
//! `delete_note`. Chaque écriture est un commit de notes.json et du NOTES.md généré, sur la branche
//! par défaut, sur la dernière version ; une note modifiée ailleurs entre-temps est refusée quand
//! l'appelant donne la date de la version qu'il modifie (`base_updated_at`). Modèle :
//! `crate::notes`.

use super::*;
use crate::notes::{self, Note, Notes};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ListNotesParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Mots à chercher (sans casse) dans le titre, le texte et les étiquettes.
    pub query: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SaveNoteParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Note à modifier ; absent : nouvelle note.
    pub id: Option<String>,
    /// Titre (facultatif : la première ligne du texte en tient lieu).
    pub title: Option<String>,
    /// Texte complet en Markdown (remplace l'existant).
    pub body: Option<String>,
    /// Épingler (ou non) la note en haut de la liste.
    pub pinned: Option<bool>,
    /// Étiquettes (remplacent les existantes).
    pub tags: Option<Vec<String>>,
    /// `updated_at` de la version modifiée : refus si la note a changé depuis (écran).
    pub base_updated_at: Option<String>,
    /// Auteur d'une nouvelle note. Absent : le compte connecté (`@login`) ; une IA signe « IA ».
    pub by: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DeleteNoteParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Note à supprimer.
    pub id: String,
}

struct StoredNotes {
    branch: String,
    root: String,
    doc: Notes,
}

impl GestionProjet {
    async fn load_notes(&self, wanted: &str) -> Result<(String, StoredNotes)> {
        let (repo, branch, root) = self.docs_ctx(wanted).await?;
        let dir = format!("{root}/{}", notes::FOLDER);
        let entry = docs::list(&self.gh, &repo, &branch, &dir)
            .await?
            .into_iter()
            .find(|e| !e.folder && e.path == notes::JSON_FILE);
        let doc = match entry {
            Some(e) => notes::parse(&String::from_utf8_lossy(
                &docs::blob(&self.gh, &repo, &e.sha).await?,
            ))?,
            None => Notes {
                version: notes::VERSION,
                notes: Vec::new(),
            },
        };
        Ok((repo, StoredNotes { branch, root, doc }))
    }

    async fn write_notes(&self, repo: &str, s: &StoredNotes, doc: &Notes, message: &str) -> Result<String> {
        let changes = vec![
            docs::Change::Put {
                path: notes::json_path(&s.root),
                content: notes::to_json(doc).into_bytes(),
            },
            docs::Change::Put {
                path: notes::md_path(&s.root),
                content: notes::render_markdown(doc).into_bytes(),
            },
        ];
        docs::commit(&self.gh, repo, &s.branch, changes, &format!("notes : {message}")).await
    }

    async fn login(&self) -> Option<String> {
        self.gh
            .get("/user", &[])
            .await
            .ok()
            .and_then(|u| u["login"].as_str().map(|l| format!("@{l}")))
    }
}

#[tool_router(router = notes_router, vis = "pub(crate)")]
impl GestionProjet {
    #[tool(
        description = "Bloc-notes du projet : idées, brouillons et pense-bêtes de l'équipe, en Markdown libre (titre, texte, auteur, dates, étiquettes, épinglées d'abord). À lire pour connaître les idées en cours avant de proposer des fonctionnalités, un backlog ou des issues : une note n'est ni une décision ni une exigence. `query` : recherche dans le titre, le texte et les étiquettes. Fichiers : <documents>/Notes/notes.json et NOTES.md de la branche par défaut.",
        annotations(read_only_hint = true)
    )]
    async fn list_notes(&self, Parameters(p): Parameters<ListNotesParams>) -> ToolResult {
        respond(
            async {
                let (repo, stored) = self.load_notes(&p.repo).await?;
                let words: Vec<String> = p
                    .query
                    .as_deref()
                    .unwrap_or("")
                    .split_whitespace()
                    .map(str::to_lowercase)
                    .collect();
                let total = stored.doc.notes.len();
                let shown: Vec<&Note> = stored
                    .doc
                    .notes
                    .iter()
                    .filter(|n| {
                        let text = format!("{} {} {}", n.title, n.body, n.tags.join(" ")).to_lowercase();
                        words.iter().all(|w| text.contains(w))
                    })
                    .collect();
                Ok(json!({
                    "repo": repo,
                    "branch": stored.branch,
                    "path": notes::json_path(&stored.root),
                    "url": format!("https://github.com/{repo}/blob/{}/{}", stored.branch, notes::md_path(&stored.root)),
                    "total": total,
                    "notes": shown,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Crée une note du bloc-notes (sans `id`) ou modifie une note (`id` : seuls les champs donnés changent ; `body` remplace tout le texte). Un commit sur la branche par défaut. Une IA n'y écrit que si l'utilisateur le demande (noter une idée, un brouillon), et signe `by: \"IA\"`.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn save_note(&self, Parameters(p): Parameters<SaveNoteParams>) -> ToolResult {
        respond(
            async {
                let (repo, stored) = self.load_notes(&p.repo).await?;
                let mut doc = stored.doc.clone();
                let now = crate::sprint::now_iso();
                let id = match p.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    Some(id) => {
                        let n = doc
                            .notes
                            .iter_mut()
                            .find(|n| n.id == id)
                            .ok_or_else(|| anyhow!("Note introuvable : « {id} » (supprimée entre-temps ?)."))?;
                        if let Some(base) = p.base_updated_at.as_deref()
                            && base != n.updated_at
                        {
                            bail!(
                                "La note « {} » a été modifiée ailleurs entre-temps (par un coéquipier ou une IA) : relisez-la avant de la modifier.",
                                notes::display_title(n)
                            );
                        }
                        if let Some(t) = p.title {
                            n.title = t;
                        }
                        if let Some(b) = p.body {
                            n.body = b;
                        }
                        if let Some(pin) = p.pinned {
                            n.pinned = pin;
                        }
                        if let Some(tags) = p.tags {
                            n.tags = tags;
                        }
                        n.updated_at = now.clone();
                        id.to_string()
                    }
                    None => {
                        let login = self.login().await;
                        let author = match p.by.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                            Some(b) if b.eq_ignore_ascii_case("ia") => match &login {
                                Some(l) => format!("IA ({l})"),
                                None => "IA".into(),
                            },
                            Some(b) => b.to_string(),
                            None => login.unwrap_or_default(),
                        };
                        let id = notes::new_id(&doc, &now);
                        doc.notes.push(Note {
                            id: id.clone(),
                            title: p.title.unwrap_or_default(),
                            body: p.body.unwrap_or_default(),
                            author,
                            created_at: now.clone(),
                            updated_at: now.clone(),
                            pinned: p.pinned.unwrap_or(false),
                            tags: p.tags.unwrap_or_default(),
                        });
                        id
                    }
                };
                notes::normalize(&mut doc);
                notes::validate(&doc)?;
                let note = doc.notes.iter().find(|n| n.id == id).cloned();
                let title = note.as_ref().map(notes::display_title).unwrap_or_default();
                let commit = self.write_notes(&repo, &stored, &doc, &title).await?;
                Ok(json!({ "repo": repo, "commit": commit, "note": note }))
            }
            .await,
        )
    }

    #[tool(
        description = "Supprime une note du bloc-notes (réservé à l'écran : une IA ne supprime pas de note). Un commit sur la branche par défaut.",
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn delete_note(&self, Parameters(p): Parameters<DeleteNoteParams>) -> ToolResult {
        respond(
            async {
                let (repo, stored) = self.load_notes(&p.repo).await?;
                let mut doc = stored.doc.clone();
                let Some(at) = doc.notes.iter().position(|n| n.id == p.id.trim()) else {
                    return Ok(json!({ "repo": repo, "deleted": false }));
                };
                let gone = doc.notes.remove(at);
                let commit = self
                    .write_notes(
                        &repo,
                        &stored,
                        &doc,
                        &format!("suppression de « {} »", notes::display_title(&gone)),
                    )
                    .await?;
                Ok(json!({ "repo": repo, "commit": commit, "deleted": true }))
            }
            .await,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CRM: &str = super::super::tests::CRM;

    fn data(r: &CallToolResult) -> Value {
        assert_ne!(r.is_error, Some(true), "{:?}", r.content);
        r.structured_content.clone().expect("résultat structuré")
    }

    fn save(id: Option<&str>, body: Option<&str>, base: Option<&str>) -> SaveNoteParams {
        SaveNoteParams {
            repo: CRM.into(),
            id: id.map(str::to_string),
            title: None,
            body: body.map(str::to_string),
            pinned: None,
            tags: None,
            base_updated_at: base.map(str::to_string),
            by: None,
        }
    }

    #[tokio::test]
    async fn notes_are_written_one_at_a_time() {
        let (s, fake) = super::super::tests::crm().await;
        let created = data(
            &s.save_note(Parameters(save(
                None,
                Some("# Idée\n\nUn mode hors ligne."),
                None,
            )))
            .await
            .unwrap(),
        );
        let id = created["note"]["id"].as_str().unwrap().to_string();
        let updated_at = created["note"]["updated_at"].as_str().unwrap().to_string();
        assert!(id.starts_with("n-"));
        let files = fake.lock().unwrap().files();
        assert!(
            files.keys().any(|k| k.ends_with("Notes/notes.json")),
            "{:?}",
            files.keys()
        );
        assert!(files.keys().any(|k| k.ends_with("Notes/NOTES.md")));

        // Modification sur la bonne version, puis refus sur une version périmée.
        let edited = s
            .save_note(Parameters(save(Some(&id), Some("Texte revu"), Some(&updated_at))))
            .await
            .unwrap();
        assert_eq!(data(&edited)["note"]["body"], "Texte revu");
        let stale = s
            .save_note(Parameters(save(
                Some(&id),
                Some("Autre"),
                Some("2000-01-01T00:00:00Z"),
            )))
            .await
            .unwrap();
        assert_eq!(stale.is_error, Some(true));

        let list = data(
            &s.list_notes(Parameters(ListNotesParams {
                repo: CRM.into(),
                query: Some("revu".into()),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(list["notes"].as_array().unwrap().len(), 1);

        let deleted = data(
            &s.delete_note(Parameters(DeleteNoteParams {
                repo: CRM.into(),
                id: id.clone(),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(deleted["deleted"], true);
    }
}
