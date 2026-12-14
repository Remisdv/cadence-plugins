//! Outils MCP des réunions : `list_reunions`, `get_reunion` (lectures), `save_reunion` (créer ou
//! mettre à jour une fiche, un commit) et `delete_reunion` (réservé à l'écran). Les fichiers sont
//! rangés avec les documents, sous `<documents_dir>/Réunions` (voir `crate::reunions`).

use super::*;
use crate::reunions::{self, Reunion};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ListReunionsParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Mots à chercher (sans casse) dans le titre, l'ordre du jour, les notes, les décisions et les actions.
    pub query: Option<String>,
    /// Personne (`@login` GitHub ou nom) : ses réunions (participant ou responsable d'une action)
    /// et ses actions ouvertes.
    pub person: Option<String>,
    /// Premier jour retenu, `AAAA-MM-JJ`.
    pub from: Option<String>,
    /// Dernier jour retenu, `AAAA-MM-JJ`.
    pub to: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct GetReunionParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant de la réunion (nom du fichier sans `.md`, tel que rendu par `list_reunions`).
    pub id: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SaveReunionParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Réunion à mettre à jour ; absent : nouvelle réunion.
    pub id: Option<String>,
    /// `sha` rendu par `get_reunion` : refusé si la fiche a changé depuis (modifiée par un autre).
    pub sha: Option<String>,
    /// Fiche complète, qui remplace la précédente.
    pub reunion: Reunion,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DeleteReunionParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant de la réunion.
    pub id: String,
}

/// Réunion lue dans le dépôt.
struct Stored {
    id: String,
    /// Chemin relatif au dossier des documents.
    path: String,
    sha: String,
    reunion: Reunion,
}

fn summary(s: &Stored, today: &str) -> Value {
    let r = &s.reunion;
    json!({
        "id": s.id,
        "path": s.path,
        "sha": s.sha,
        "title": r.title,
        "date": r.date,
        "time": r.time,
        "duration": r.duration,
        "kind": r.kind,
        "kind_label": reunions::kind_label(&r.kind),
        "participants": r.participants,
        "decisions": r.decisions,
        "actions": r.actions,
        "documents": r.documents,
        "upcoming": r.date.as_str() >= today,
        "written": reunions::written(r),
        "open_actions": r.actions.iter().filter(|a| !a.done).count(),
    })
}

fn kinds() -> Value {
    Value::Array(
        reunions::KINDS
            .iter()
            .map(|(id, label)| json!({ "id": id, "label": label }))
            .collect(),
    )
}

impl GestionProjet {
    /// Réunions du dépôt (fichiers `.md` du dossier `Réunions`), triées par date, et fichiers
    /// illisibles.
    async fn load_reunions(&self, repo: &str, branch: &str, root: &str) -> Result<(Vec<Stored>, Vec<Value>)> {
        let prefix = format!("{}/", reunions::FOLDER);
        let entries = docs::list(&self.gh, repo, branch, root).await?;
        let mut out = Vec::new();
        let mut unreadable = Vec::new();
        for e in entries.iter().filter(|e| !e.folder) {
            let Some(name) = e.path.strip_prefix(&prefix) else {
                continue;
            };
            let Some(id) = name.strip_suffix(".md") else {
                continue;
            };
            if id.contains('/') {
                continue;
            }
            match docs::blob(&self.gh, repo, &e.sha).await {
                Ok(bytes) => out.push(Stored {
                    id: id.to_string(),
                    path: e.path.clone(),
                    sha: e.sha.clone(),
                    reunion: reunions::parse(id, &String::from_utf8_lossy(&bytes)),
                }),
                Err(err) => unreadable.push(json!({ "path": e.path, "message": format!("{err:#}") })),
            }
        }
        out.sort_by_key(|s| (reunions::sort_key(&s.reunion), s.id.clone()));
        Ok((out, unreadable))
    }

    async fn find_reunion(&self, repo: &str, branch: &str, root: &str, id: &str) -> Result<Stored> {
        let id = reunions::clean_id(id)?;
        let (all, _) = self.load_reunions(repo, branch, root).await?;
        all.into_iter()
            .find(|s| s.id == id)
            .ok_or_else(|| anyhow!("Réunion introuvable : « {id} ». Appelez list_reunions pour la liste."))
    }
}

#[tool_router(router = reunions_router, vis = "pub(crate)")]
impl GestionProjet {
    #[tool(
        description = "Réunions du projet (passées et à venir) avec leurs comptes-rendus : date, type, participants, décisions et actions (qui fait quoi, pour quand, faite ou non), plus la liste des actions ouvertes de toutes les réunions (`open_actions`, `late` si l'échéance est passée). À consulter pour savoir ce qui a été décidé, qui doit faire quoi, ou préparer une réunion. `person` filtre sur un participant ou un responsable ; ordre du jour et notes complets avec get_reunion. Les fichiers sont aussi des documents (docs_search les trouve).",
        annotations(read_only_hint = true)
    )]
    async fn list_reunions(&self, Parameters(p): Parameters<ListReunionsParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let (all, unreadable) = self.load_reunions(&repo, &branch, &root).await?;
                let today = sprint::today();
                let query = p
                    .query
                    .as_deref()
                    .map(|q| q.trim().to_lowercase())
                    .unwrap_or_default();
                let person = p.person.as_deref().map(str::trim).unwrap_or_default();
                let from = p.from.as_deref().map(str::trim).unwrap_or_default();
                let to = p.to.as_deref().map(str::trim).unwrap_or_default();
                let kept: Vec<&Stored> = all
                    .iter()
                    .filter(|s| {
                        let r = &s.reunion;
                        (from.is_empty() || r.date.as_str() >= from)
                            && (to.is_empty() || r.date.as_str() <= to)
                            && (query.is_empty() || reunions::haystack(r).contains(&query))
                            && (person.is_empty()
                                || r.participants.iter().any(|x| reunions::same_person(x, person))
                                || r.actions.iter().any(|a| {
                                    a.owner
                                        .as_deref()
                                        .is_some_and(|o| reunions::same_person(o, person))
                                }))
                    })
                    .collect();
                let mut open = Vec::new();
                for s in &kept {
                    for (index, a) in s.reunion.actions.iter().enumerate() {
                        if a.done
                            || (!person.is_empty()
                                && !a
                                    .owner
                                    .as_deref()
                                    .is_some_and(|o| reunions::same_person(o, person)))
                        {
                            continue;
                        }
                        open.push(json!({
                            "reunion": s.id,
                            "reunion_title": s.reunion.title,
                            "reunion_date": s.reunion.date,
                            "index": index,
                            "text": a.text,
                            "owner": a.owner,
                            "due": a.due,
                            "late": a.due.as_deref().is_some_and(|d| d < today.as_str()),
                        }));
                    }
                }
                open.sort_by_key(|a| a["due"].as_str().unwrap_or("9999").to_string());
                Ok(json!({
                    "repo": repo,
                    "branch": branch,
                    "dir": format!("{root}/{}", reunions::FOLDER),
                    "url": format!("https://github.com/{repo}/tree/{branch}/{root}/{}", reunions::FOLDER),
                    "today": today,
                    "kinds": kinds(),
                    "total": all.len(),
                    "reunions": kept.iter().map(|s| summary(s, &today)).collect::<Vec<_>>(),
                    "open_actions": open,
                    "unreadable": unreadable,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Fiche complète d'une réunion : ordre du jour, notes, décisions, actions, participants, documents liés, et son `sha` (à renvoyer à save_reunion pour la modifier) ; `markdown` est le fichier tel qu'il est rangé dans le dépôt.",
        annotations(read_only_hint = true)
    )]
    async fn get_reunion(&self, Parameters(p): Parameters<GetReunionParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let s = self.find_reunion(&repo, &branch, &root, &p.id).await?;
                let today = sprint::today();
                Ok(json!({
                    "repo": repo,
                    "id": s.id,
                    "path": s.path,
                    "sha": s.sha,
                    "url": format!("https://github.com/{repo}/blob/{branch}/{root}/{}", s.path),
                    "kind_label": reunions::kind_label(&s.reunion.kind),
                    "upcoming": s.reunion.date.as_str() >= today.as_str(),
                    "written": reunions::written(&s.reunion),
                    "markdown": reunions::render(&s.reunion),
                    "reunion": s.reunion,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Crée une réunion (sans `id`) ou remplace la fiche d'une réunion (`id` et `sha` rendus par get_reunion) : un fichier Markdown commité sur la branche par défaut, sous le dossier des documents (`Réunions/AAAA-MM-JJ-titre.md`, renommé si la date ou le titre change). Participants et responsables : `@login` d'un membre du dépôt (list_assignees) ou nom libre. Une IA ne l'appelle qu'après avoir montré la fiche et obtenu l'accord explicite de l'utilisateur.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn save_reunion(&self, Parameters(p): Parameters<SaveReunionParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let reunion = reunions::validate(p.reunion)?;
                let (all, _) = self.load_reunions(&repo, &branch, &root).await?;
                let current = match p.id.as_deref().map(str::trim).filter(|i| !i.is_empty()) {
                    Some(id) => {
                        let id = reunions::clean_id(id)?;
                        let found = all.iter().find(|s| s.id == id).ok_or_else(|| {
                            anyhow!("Réunion introuvable : « {id} ». Appelez list_reunions pour la liste.")
                        })?;
                        if let Some(sha) = p.sha.as_deref().filter(|s| !s.is_empty())
                            && sha != found.sha
                        {
                            bail!(
                                "La réunion « {} » a été modifiée entre-temps (par un coéquipier ?) : relisez-la avec get_reunion avant de l'enregistrer.",
                                found.reunion.title
                            );
                        }
                        Some(found)
                    }
                    None => None,
                };
                let base = reunions::base_id(&reunion);
                let taken = |id: &str| all.iter().any(|s| s.id == id && current.is_none_or(|c| c.id != s.id));
                let mut id = base.clone();
                let mut n = 2;
                while taken(&id) {
                    id = format!("{base}-{n}");
                    n += 1;
                }
                let dir = format!("{root}/{}", reunions::FOLDER);
                let mut changes = vec![docs::Change::Put {
                    path: format!("{dir}/{id}.md"),
                    content: reunions::render(&reunion).into_bytes(),
                }];
                if let Some(c) = current
                    && c.id != id
                {
                    changes.push(docs::Change::Delete { path: format!("{root}/{}", c.path) });
                }
                let verb = if current.is_some() { "met à jour" } else { "ajoute" };
                let message = format!("réunions : {verb} « {} » ({})", reunion.title, reunion.date);
                let commit = docs::commit(&self.gh, &repo, &branch, changes, &message).await?;
                let path = format!("{}/{id}.md", reunions::FOLDER);
                let sha = docs::list(&self.gh, &repo, &branch, &root)
                    .await?
                    .into_iter()
                    .find(|e| e.path == path)
                    .map(|e| e.sha)
                    .unwrap_or_default();
                Ok(json!({
                    "repo": repo,
                    "id": id,
                    "path": path,
                    "sha": sha,
                    "created": current.is_none(),
                    "renamed_from": current.filter(|c| c.id != id).map(|c| c.id.clone()),
                    "commit": commit,
                    "reunion": reunion,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Supprime une réunion (son fichier, un commit). Sert à l'écran « Réunions ».",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = false)
    )]
    async fn delete_reunion(&self, Parameters(p): Parameters<DeleteReunionParams>) -> ToolResult {
        respond(
            async {
                let (repo, branch, root) = self.docs_ctx(&p.repo).await?;
                let s = self.find_reunion(&repo, &branch, &root, &p.id).await?;
                let message = format!("réunions : supprime « {} » ({})", s.reunion.title, s.reunion.date);
                docs::commit(
                    &self.gh,
                    &repo,
                    &branch,
                    vec![docs::Change::Delete {
                        path: format!("{root}/{}", s.path),
                    }],
                    &message,
                )
                .await?;
                Ok(json!({ "repo": repo, "id": s.id, "deleted": true }))
            }
            .await,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::reunions::Action;

    const CRM: &str = super::super::tests::CRM;

    fn data(r: &CallToolResult) -> Value {
        assert_ne!(r.is_error, Some(true), "{:?}", r.content);
        r.structured_content.clone().expect("résultat structuré")
    }

    fn error(r: &CallToolResult) -> String {
        assert_eq!(r.is_error, Some(true), "erreur attendue");
        format!("{:?}", r.content)
    }

    fn fiche(title: &str, date: &str) -> Reunion {
        Reunion {
            title: title.into(),
            date: date.into(),
            kind: "client".into(),
            participants: vec!["@remisdv".into(), "Mme Dupont".into()],
            ..Reunion::default()
        }
    }

    async fn save(s: &GestionProjet, id: Option<&str>, sha: Option<&str>, r: Reunion) -> CallToolResult {
        s.save_reunion(Parameters(SaveReunionParams {
            repo: CRM.into(),
            id: id.map(str::to_string),
            sha: sha.map(str::to_string),
            reunion: r,
        }))
        .await
        .unwrap()
    }

    async fn list(s: &GestionProjet, person: Option<&str>, query: Option<&str>) -> Value {
        data(
            &s.list_reunions(Parameters(ListReunionsParams {
                repo: CRM.into(),
                query: query.map(str::to_string),
                person: person.map(str::to_string),
                from: None,
                to: None,
            }))
            .await
            .unwrap(),
        )
    }

    #[tokio::test]
    async fn reunions_live_with_the_documents() {
        let (s, fake) = super::super::tests::crm().await;
        assert_eq!(list(&s, None, None).await["total"], 0);

        // Réunion à venir : un fichier Markdown dans docs/intern/Réunions.
        let upcoming = data(&save(&s, None, None, fiche("Point client", "2999-01-15")).await);
        assert_eq!(upcoming["id"], "2999-01-15-point-client");
        assert_eq!(upcoming["created"], true);
        let files = fake.lock().unwrap().files();
        let md = String::from_utf8(files["docs/intern/Réunions/2999-01-15-point-client.md"].clone()).unwrap();
        assert!(md.contains("type: \"client\""), "{md}");

        // Compte-rendu d'une réunion passée.
        let mut past = fiche("Lancement", "2020-03-02");
        past.notes = "Présentation du sujet.".into();
        past.decisions = vec!["Sprints d'une semaine.".into()];
        past.actions = vec![
            Action {
                text: "Envoyer le devis".into(),
                owner: Some("@remisdv".into()),
                due: Some("2020-03-09".into()),
                done: false,
            },
            Action {
                text: "Relire le sujet".into(),
                owner: Some("Mme Dupont".into()),
                ..Action::default()
            },
            Action {
                text: "Créer le dépôt".into(),
                owner: Some("@remisdv".into()),
                done: true,
                ..Action::default()
            },
        ];
        let saved = data(&save(&s, None, None, past.clone()).await);
        let id = saved["id"].as_str().unwrap().to_string();

        let all = list(&s, None, None).await;
        assert_eq!(all["total"], 2);
        assert_eq!(all["reunions"][0]["id"], id, "triées par date");
        assert_eq!(all["reunions"][0]["upcoming"], false);
        assert_eq!(all["reunions"][0]["written"], true);
        assert_eq!(all["reunions"][1]["upcoming"], true);
        assert_eq!(all["reunions"][1]["written"], false);
        assert_eq!(all["open_actions"].as_array().unwrap().len(), 2);
        // Triées par échéance (sans échéance en dernier) ; échéance passée : en retard.
        assert_eq!(all["open_actions"][0]["text"], "Envoyer le devis");
        assert_eq!(all["open_actions"][0]["late"], true);
        assert_eq!(all["open_actions"][1]["late"], false);

        // Qui fait quoi : actions ouvertes d'une personne.
        let mine = list(&s, Some("remisdv"), None).await;
        let open = mine["open_actions"].as_array().unwrap();
        assert_eq!(open.len(), 1);
        assert_eq!(open[0]["text"], "Envoyer le devis");
        assert_eq!(
            list(&s, None, Some("SPRINTS D'UNE")).await["reunions"]
                .as_array()
                .unwrap()
                .len(),
            1
        );

        // Fiche complète, puis mise à jour avec son sha ; le titre change : fichier renommé.
        let got = data(
            &s.get_reunion(Parameters(GetReunionParams {
                repo: CRM.into(),
                id: id.clone(),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(got["reunion"]["notes"], "Présentation du sujet.");
        let sha = got["sha"].as_str().unwrap().to_string();
        let mut renamed = past.clone();
        renamed.title = "Réunion de lancement".into();
        renamed.actions[0].done = true;
        let updated = data(&save(&s, Some(&id), Some(&sha), renamed).await);
        assert_eq!(updated["id"], "2020-03-02-reunion-de-lancement");
        assert_eq!(updated["renamed_from"], id);
        assert_ne!(updated["sha"], "");
        let files = fake.lock().unwrap().files();
        assert!(!files.contains_key(&format!("docs/intern/Réunions/{id}.md")));
        assert!(files.contains_key("docs/intern/Réunions/2020-03-02-reunion-de-lancement.md"));

        // Un sha dépassé est refusé (modifiée entre-temps).
        let stale = save(
            &s,
            Some("2020-03-02-reunion-de-lancement"),
            Some(&sha),
            past.clone(),
        )
        .await;
        assert!(error(&stale).contains("modifiée entre-temps"));

        // Même date et même titre : identifiant suffixé.
        let twin = data(&save(&s, None, None, fiche("Point client", "2999-01-15")).await);
        assert_eq!(twin["id"], "2999-01-15-point-client-2");

        // Les réunions sont aussi des documents.
        let docs = data(
            &s.docs_search(Parameters(DocsSearchParams {
                repo: CRM.into(),
                query: "devis".into(),
                folder: None,
            }))
            .await
            .unwrap(),
        );
        assert!(!docs["hits"].as_array().unwrap().is_empty());

        // Suppression.
        data(
            &s.delete_reunion(Parameters(DeleteReunionParams {
                repo: CRM.into(),
                id: "2999-01-15-point-client-2".into(),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(list(&s, None, None).await["total"], 2);
        let missing = s
            .get_reunion(Parameters(GetReunionParams {
                repo: CRM.into(),
                id: "absente".into(),
            }))
            .await
            .unwrap();
        assert!(error(&missing).contains("introuvable"));
    }
}
