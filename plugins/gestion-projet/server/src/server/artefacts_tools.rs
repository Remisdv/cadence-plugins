//! Outils MCP des artefacts : `list_artefacts`, `get_artefact` (lectures, ouvertes à l'IA),
//! `artefact_save` (ajout ou mise à jour, un commit sur la branche `artefacts`), `artefact_delete`
//! et `artefact_migrate_design` (réservés à l'écran). Modèle et stockage : `crate::artefacts`.

use super::*;
use crate::artefacts::{
    ArtefactMigrateParams, ArtefactParams, ArtefactSaveParams, BRANCH, Format, GetArtefactParams, Kind,
    ListArtefactsParams, MANIFEST, Manifest, READ_CHARS, ROOT, collect_files, html_to_text, is_html,
    pick_entry, slice_chars, summary,
};

#[tool_router(router = artefacts_router, vis = "pub(super)")]
impl GestionProjet {
    #[tool(
        description = "Artefacts du projet rangés dans le dépôt (branche `artefacts`, dossier `artefacts/<id>/`) : pages HTML produites par Claude — études (`etude`), documentations (`doc`), designs (`design`, écrans et maquettes) —, chacune rattachée ou non à un service de l'architecture (`service`). À consulter pour s'informer avant de cadrer, créer ou implémenter des issues, de relire une PR ou de dessiner un écran. Lire ensuite avec get_artefact. `legacy_designs` : anciens designs pas encore migrés (lisibles avec get_design).",
        annotations(read_only_hint = true)
    )]
    async fn list_artefacts(&self, Parameters(p): Parameters<ListArtefactsParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                self.list_artefacts_value(&repo, p.kind, p.service.as_deref())
                    .await
            }
            .await,
        )
    }

    #[tool(
        description = "Lit un artefact du projet : sa fiche, la liste de ses fichiers et le contenu d'une page (la page d'entrée par défaut, `file` pour une autre). Par défaut le texte lisible de la page (`format: \"html\"` pour le HTML), 20 000 caractères à la fois : `next_offset` donne la suite.",
        annotations(read_only_hint = true)
    )]
    async fn get_artefact(&self, Parameters(p): Parameters<GetArtefactParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let files = self.artefact_files(&repo, &p.id).await?;
                let m = self.manifest_of(&repo, &p.id, &files).await;
                let mut out = summary(&m, &files);
                out["repo"] = json!(repo);
                out["branch"] = json!(BRANCH);
                out["file_list"] = json!(files
                    .iter()
                    .filter(|f| f.rel != MANIFEST)
                    .map(|f| json!({ "path": f.rel, "size": f.size }))
                    .collect::<Vec<_>>());
                let chosen = match p.file.as_deref() {
                    Some(f) => {
                        let f = docs::clean_rel(f)?;
                        if !files.iter().any(|x| x.rel == f && f != MANIFEST) {
                            bail!("Fichier « {f} » absent de l'artefact « {} ».", p.id);
                        }
                        Some(f)
                    }
                    None => out["entry"].as_str().map(str::to_string),
                };
                let Some(chosen) = chosen else {
                    out["message"] = json!(match &m.source {
                        Some(_) => "Fichiers pas encore dans le dépôt : lancez « Importer » pour que l'IA les récupère depuis claude.ai.",
                        None => "Aucune page dans cet artefact.",
                    });
                    return Ok(out);
                };
                let file = files.iter().find(|f| f.rel == chosen).cloned().ok_or_else(|| anyhow!("fichier perdu"))?;
                let bytes = docs::blob(&self.gh, &repo, &file.sha).await?;
                out["file"] = json!(chosen);
                let format = p.format.unwrap_or_default();
                let textual = is_html(&chosen) || matches!(docs::kind_of(&chosen), docs::Kind::Text | docs::Kind::Markdown);
                if !textual {
                    out["content"] = json!(format!("(fichier binaire, {})", docs::human_size(bytes.len() as u64)));
                    return Ok(out);
                }
                let raw = String::from_utf8_lossy(&bytes).to_string();
                if format == Format::Apercu {
                    let html = if is_html(&chosen) { self.inline_page(&repo, &files, &chosen, raw).await? } else { raw };
                    out["content"] = json!(html);
                    return Ok(out);
                }
                let text = if format == Format::Texte && is_html(&chosen) { html_to_text(&raw) } else { raw };
                let max = p.max_chars.unwrap_or(READ_CHARS).clamp(1_000, 200_000);
                let (part, total, next) = slice_chars(&text, p.offset.unwrap_or(0), max);
                out["content"] = json!(part);
                out["total_chars"] = json!(total);
                out["next_offset"] = json!(next);
                Ok(out)
            }
            .await,
        )
    }

    #[tool(
        description = "Ajoute ou met à jour un artefact du projet (un commit sur la branche `artefacts`, créée au besoin ; jamais sur la branche principale). Création : `name` et `kind` (`etude`, `doc`, `design`), `service` facultatif (id d'une carte de architecture_get), `files` : pages et fichiers liés (`text` ou `content_base64` avec `name`, ou `path` d'un fichier, d'un ZIP ou d'un dossier local, par exemple les fichiers téléchargés d'un artefact claude.ai). Sans fichiers mais avec `source` (lien claude.ai) : artefact « à importer ». Mise à jour : `id`, puis les champs à changer ; `replace: true` remplace tous les fichiers. À n'utiliser qu'à la demande de l'utilisateur.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn artefact_save(&self, Parameters(p): Parameters<ArtefactSaveParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let new_files = match p.files {
                    Some(f) if !f.is_empty() => Some(
                        tokio::task::spawn_blocking(move || collect_files(f))
                            .await
                            .map_err(|e| anyhow!("lecture des fichiers interrompue : {e}"))??,
                    ),
                    _ => None,
                };
                self.ensure_artefacts_branch(&repo).await?;
                let tree = self.artefacts_tree(&repo).await?.unwrap_or_default();
                let today = sprint::today();
                let (mut m, existing, created) = match p.id.as_deref() {
                    Some(id) => {
                        let files = tree
                            .get(id)
                            .cloned()
                            .ok_or_else(|| anyhow!("Artefact « {id} » introuvable dans {repo}."))?;
                        (self.manifest_of(&repo, id, &files).await, files, false)
                    }
                    None => {
                        let name = p.name.as_deref().map(str::trim).unwrap_or("");
                        if name.is_empty() {
                            bail!("Nom de l'artefact requis.");
                        }
                        let kind = p
                            .kind
                            .ok_or_else(|| anyhow!("Catégorie requise : `etude`, `doc` ou `design`."))?;
                        let base = projet::slug(name);
                        let base = if base.is_empty() {
                            "artefact".to_string()
                        } else {
                            base
                        };
                        let mut id = base.clone();
                        let mut n = 2;
                        while tree.contains_key(&id) {
                            id = format!("{base}-{n}");
                            n += 1;
                        }
                        let m = Manifest {
                            id,
                            name: name.to_string(),
                            kind,
                            service: None,
                            description: String::new(),
                            source: None,
                            entry: None,
                            added_on: today.clone(),
                            updated_on: None,
                        };
                        (m, Vec::new(), true)
                    }
                };
                if let Some(name) = p.name.as_deref().map(str::trim) {
                    if name.is_empty() || name.chars().count() > 120 {
                        bail!("Nom d'artefact vide ou trop long (120 caractères au plus).");
                    }
                    m.name = name.to_string();
                }
                if let Some(kind) = p.kind {
                    m.kind = kind;
                }
                if let Some(service) = p.service.as_deref().map(str::trim) {
                    m.service = (!service.is_empty()).then(|| service.to_string());
                }
                if let Some(d) = p.description.as_deref() {
                    m.description = d.trim().to_string();
                }
                if let Some(src) = p.source.as_deref().map(str::trim) {
                    if !src.is_empty() && !src.starts_with("https://") {
                        bail!("Lien d'origine invalide : attendu un lien https:// (claude.ai).");
                    }
                    m.source = (!src.is_empty()).then(|| src.to_string());
                }
                if created && new_files.is_none() && m.source.is_none() {
                    bail!("Donnez les fichiers de l'artefact (`files`) ou son lien claude.ai (`source`).");
                }
                if !created {
                    m.updated_on = Some(today.clone());
                }
                let folder = format!("{ROOT}/{}", m.id);
                let replace = p.replace.unwrap_or(false);
                let mut changes = Vec::new();
                let mut names: Vec<String> = existing
                    .iter()
                    .filter(|f| f.rel != MANIFEST)
                    .map(|f| f.rel.clone())
                    .collect();
                if let Some(files) = new_files {
                    let incoming: Vec<String> = files.iter().map(|(r, _)| r.clone()).collect();
                    if replace {
                        for old in names.iter().filter(|n| !incoming.contains(n)) {
                            changes.push(docs::Change::Delete {
                                path: format!("{folder}/{old}"),
                            });
                        }
                        names.clear();
                    }
                    for (rel, content) in files {
                        if !names.contains(&rel) {
                            names.push(rel.clone());
                        }
                        changes.push(docs::Change::Put {
                            path: format!("{folder}/{rel}"),
                            content,
                        });
                    }
                }
                let wanted = match p.entry.as_deref() {
                    Some(e) => {
                        let e = docs::clean_rel(e)?;
                        if !names.contains(&e) {
                            bail!("Page d'entrée « {e} » absente de l'artefact.");
                        }
                        Some(e)
                    }
                    None => m.entry.clone(),
                };
                m.entry = pick_entry(wanted.as_deref(), &names);
                let manifest = serde_json::to_vec_pretty(&m)?;
                changes.push(docs::Change::Put {
                    path: format!("{folder}/{MANIFEST}"),
                    content: manifest,
                });
                let message = if created {
                    format!("artefact : ajoute « {} »", m.name)
                } else {
                    format!("artefact : met à jour « {} »", m.name)
                };
                let commit = docs::commit(&self.gh, &repo, BRANCH, changes, &message).await?;
                let files = self.artefact_files(&repo, &m.id).await.unwrap_or_default();
                let mut out = summary(&m, &files);
                out["repo"] = json!(repo);
                out["branch"] = json!(BRANCH);
                out["commit"] = json!(commit);
                out["created"] = json!(created);
                Ok(out)
            }
            .await,
        )
    }

    #[tool(
        description = "Supprime un artefact (ses fichiers, en un commit sur la branche `artefacts`).",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn artefact_delete(&self, Parameters(p): Parameters<ArtefactParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let files = self.artefact_files(&repo, &p.id).await?;
                let m = self.manifest_of(&repo, &p.id, &files).await;
                let changes = files
                    .iter()
                    .map(|f| docs::Change::Delete {
                        path: format!("{ROOT}/{}/{}", p.id, f.rel),
                    })
                    .collect();
                let commit = docs::commit(
                    &self.gh,
                    &repo,
                    BRANCH,
                    changes,
                    &format!("artefact : supprime « {} »", m.name),
                )
                .await?;
                Ok(json!({ "repo": repo, "id": p.id, "commit": commit }))
            }
            .await,
        )
    }

    #[tool(
        description = "Migre un ancien design (registre de l'issue d'état, fichiers sous design/<id>/) en artefact de catégorie `design` sur la branche `artefacts`, puis le retire du registre.",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn artefact_migrate_design(&self, Parameters(p): Parameters<ArtefactMigrateParams>) -> ToolResult {
        respond(
            async {
                let repo = self.repo(&p.repo)?;
                let project = self
                    .load_project(&repo)
                    .await?
                    .ok_or_else(|| anyhow!("Aucun design dans {repo}."))?;
                let design = project
                    .state
                    .design(&p.design)
                    .cloned()
                    .ok_or_else(|| anyhow!("Design « {} » introuvable dans {repo}.", p.design))?;
                let folder = design
                    .path
                    .clone()
                    .unwrap_or_else(|| format!("design/{}", design.id));
                let folder = docs::clean_rel(&folder)?;
                let mut branches: Vec<String> = design.branch.iter().cloned().collect();
                branches.extend(project.state.current().map(|c| c.branch()));
                branches.push(self.default_branch(&repo).await?);
                branches.dedup();
                let mut found = Vec::new();
                for b in &branches {
                    if self.branch_sha(&repo, b).await?.is_none() {
                        continue;
                    }
                    let entries = docs::list(&self.gh, &repo, b, &folder).await?;
                    let files: Vec<docs::Entry> = entries.into_iter().filter(|e| !e.folder).collect();
                    if !files.is_empty() {
                        found = files;
                        break;
                    }
                }
                self.ensure_artefacts_branch(&repo).await?;
                let tree = self.artefacts_tree(&repo).await?.unwrap_or_default();
                let mut id = design.id.clone();
                let mut n = 2;
                while tree.contains_key(&id) {
                    id = format!("{}-{n}", design.id);
                    n += 1;
                }
                let names: Vec<String> = found.iter().map(|e| e.path.clone()).collect();
                let m = Manifest {
                    id: id.clone(),
                    name: design.name.clone(),
                    kind: Kind::Design,
                    service: None,
                    description: design.description.clone(),
                    source: Some(design.url.clone()),
                    entry: pick_entry(design.entry.as_deref(), &names),
                    added_on: design.added_on.clone(),
                    updated_on: Some(sprint::today()),
                };
                let mut changes: Vec<docs::Change> = found
                    .iter()
                    .filter(|e| e.path != MANIFEST)
                    .map(|e| docs::Change::Copy {
                        path: format!("{ROOT}/{id}/{}", e.path),
                        sha: e.sha.clone(),
                    })
                    .collect();
                changes.push(docs::Change::Put {
                    path: format!("{ROOT}/{id}/{MANIFEST}"),
                    content: serde_json::to_vec_pretty(&m)?,
                });
                let commit = docs::commit(
                    &self.gh,
                    &repo,
                    BRANCH,
                    changes,
                    &format!("artefact : migre le design « {} »", design.name),
                )
                .await?;
                let design_id = design.id.clone();
                self.edit_state(&repo, move |state| {
                    state.designs.retain(|d| d.id != design_id);
                    Ok(())
                })
                .await?;
                Ok(json!({ "repo": repo, "id": id, "files": names.len(), "commit": commit }))
            }
            .await,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::artefacts::ArtefactFile;
    use crate::config::{Env, Settings};
    use base64::Engine as _;
    use std::sync::{Arc, Mutex};

    const REPO: &str = "me/app";

    async fn setup() -> (GestionProjet, Arc<Mutex<crate::fake_github::Repo>>) {
        let (url, fake) = crate::fake_github::start(crate::fake_github::Repo::new(REPO, vec![])).await;
        let env = Env {
            token: Some("test".into()),
            repos: vec![REPO.into()],
            settings: Settings::default(),
            api_url: url,
        };
        (GestionProjet::new(&env).unwrap(), fake)
    }

    fn data(r: &CallToolResult) -> Value {
        assert_ne!(r.is_error, Some(true), "{:?}", r.content);
        r.structured_content.clone().expect("résultat structuré")
    }

    fn error(r: &CallToolResult) -> String {
        assert_eq!(
            r.is_error,
            Some(true),
            "erreur attendue : {:?}",
            r.structured_content
        );
        format!("{:?}", r.content)
    }

    fn text_file(name: &str, text: &str) -> ArtefactFile {
        ArtefactFile {
            name: Some(name.into()),
            text: Some(text.into()),
            ..Default::default()
        }
    }

    async fn list(s: &GestionProjet) -> Value {
        data(
            &s.list_artefacts(Parameters(ListArtefactsParams {
                repo: REPO.into(),
                kind: None,
                service: None,
            }))
            .await
            .unwrap(),
        )
    }

    async fn get(s: &GestionProjet, id: &str, file: Option<&str>, format: Format) -> Value {
        data(
            &s.get_artefact(Parameters(GetArtefactParams {
                repo: REPO.into(),
                id: id.into(),
                file: file.map(str::to_string),
                format: Some(format),
                offset: None,
                max_chars: None,
            }))
            .await
            .unwrap(),
        )
    }

    /// Cycle complet sur le faux GitHub : création (branche `artefacts` créée depuis main, main
    /// intacte), lecture par l'IA (texte) et par l'écran (aperçu incorporé), filtres, mise à jour,
    /// remplacement, artefact « à importer », suppression.
    #[tokio::test]
    async fn artefacts_live_on_their_own_branch() {
        let (s, fake) = setup().await;
        let empty = list(&s).await;
        assert_eq!(empty["exists"], false);
        assert_eq!(empty["artefacts"], json!([]));

        let png = base64::engine::general_purpose::STANDARD.encode(b"\x89PNG");
        let saved = data(
            &s.artefact_save(Parameters(ArtefactSaveParams {
                repo: REPO.into(),
                name: Some("Étude des files de messages".into()),
                kind: Some(Kind::Etude),
                service: Some("api".into()),
                description: Some("Kafka ou RabbitMQ".into()),
                files: Some(vec![
                    text_file("index.html", r#"<html><head><link rel="stylesheet" href="style.css"></head><body><h1>Files</h1><img src="img/logo.png"></body></html>"#),
                    text_file("style.css", "body{background:url(img/logo.png)}"),
                    ArtefactFile { name: Some("img/logo.png".into()), content_base64: Some(png), ..Default::default() },
                ]),
                ..Default::default()
            }))
            .await
            .unwrap(),
        );
        assert_eq!(saved["id"], "etude-des-files-de-messages");
        assert_eq!(saved["status"], "imported");
        assert_eq!(saved["entry"], "index.html");
        assert_eq!(saved["files"], 3);
        {
            let f = fake.lock().unwrap();
            assert!(f.branches.contains_key(BRANCH));
            assert_eq!(f.branches["main"], "c0ffee", "la branche principale reste propre");
        }

        // Un design pour un autre service, et un artefact « à importer » (lien seulement).
        data(
            &s.artefact_save(Parameters(ArtefactSaveParams {
                repo: REPO.into(),
                name: Some("Écrans du front".into()),
                kind: Some(Kind::Design),
                service: Some("front".into()),
                files: Some(vec![text_file("project/Main.dc.html", "<p>Accueil</p>")]),
                ..Default::default()
            }))
            .await
            .unwrap(),
        );
        let pending = data(
            &s.artefact_save(Parameters(ArtefactSaveParams {
                repo: REPO.into(),
                name: Some("Guide d'installation".into()),
                kind: Some(Kind::Doc),
                source: Some("https://claude.ai/public/artifacts/abc".into()),
                ..Default::default()
            }))
            .await
            .unwrap(),
        );
        assert_eq!(pending["status"], "pending");

        let all = list(&s).await;
        assert_eq!(all["exists"], true);
        let names: Vec<&str> = all["artefacts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| a["name"].as_str().unwrap())
            .collect();
        assert_eq!(
            names,
            [
                "Écrans du front",
                "Étude des files de messages",
                "Guide d'installation"
            ]
        );
        let designs = data(
            &s.list_artefacts(Parameters(ListArtefactsParams {
                repo: REPO.into(),
                kind: Some(Kind::Design),
                service: None,
            }))
            .await
            .unwrap(),
        );
        assert_eq!(designs["artefacts"].as_array().unwrap().len(), 1);
        let projet = data(
            &s.list_artefacts(Parameters(ListArtefactsParams {
                repo: REPO.into(),
                kind: None,
                service: Some("".into()),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(projet["artefacts"][0]["id"], "guide-d-installation");

        // L'IA lit le texte ; l'écran reçoit la page avec image et style incorporés.
        let ai = get(&s, "etude-des-files-de-messages", None, Format::Texte).await;
        assert_eq!(ai["content"], "# Files");
        assert_eq!(ai["service"], "api");
        let screen = get(&s, "etude-des-files-de-messages", None, Format::Apercu).await;
        let html = screen["content"].as_str().unwrap();
        assert!(html.contains("href=\"data:text/css;base64,"), "{html}");
        assert!(html.contains("src=\"data:image/png;base64,"), "{html}");
        assert!(!html.contains("img/logo.png"), "{html}");
        let msg = get(&s, "guide-d-installation", None, Format::Texte).await;
        assert!(msg["message"].as_str().unwrap().contains("Importer"));

        // Mise à jour : métadonnées, puis remplacement des fichiers (réimport).
        let updated = data(
            &s.artefact_save(Parameters(ArtefactSaveParams {
                repo: REPO.into(),
                id: Some("etude-des-files-de-messages".into()),
                service: Some("".into()),
                files: Some(vec![text_file("v2.html", "<h2>Version 2</h2>")]),
                replace: Some(true),
                ..Default::default()
            }))
            .await
            .unwrap(),
        );
        assert_eq!(updated["service"], Value::Null);
        assert_eq!(updated["files"], 1);
        assert_eq!(updated["entry"], "v2.html");
        assert_eq!(updated["name"], "Étude des files de messages");

        // Erreurs lisibles.
        let r = s
            .artefact_save(Parameters(ArtefactSaveParams {
                repo: REPO.into(),
                name: Some("X".into()),
                kind: Some(Kind::Doc),
                ..Default::default()
            }))
            .await
            .unwrap();
        assert!(error(&r).contains("fichiers"));
        let r = s
            .artefact_save(Parameters(ArtefactSaveParams {
                repo: REPO.into(),
                name: Some("Y".into()),
                kind: Some(Kind::Doc),
                files: Some(vec![text_file(MANIFEST, "{}")]),
                ..Default::default()
            }))
            .await
            .unwrap();
        assert!(error(&r).contains("réservé"));

        data(
            &s.artefact_delete(Parameters(ArtefactParams {
                repo: REPO.into(),
                id: "ecrans-du-front".into(),
            }))
            .await
            .unwrap(),
        );
        let after = list(&s).await;
        assert_eq!(after["artefacts"].as_array().unwrap().len(), 2);
    }

    /// Un ancien design (registre de l'issue d'état, fichiers sur sa branche) devient un
    /// artefact `design` et quitte le registre.
    #[tokio::test]
    async fn migrates_legacy_designs() {
        let (s, fake) = setup().await;
        // Fichiers de l'ancien design, sur sa branche d'import.
        data(
            &s.artefact_save(Parameters(ArtefactSaveParams {
                repo: REPO.into(),
                name: Some("amorce".into()),
                kind: Some(Kind::Doc),
                files: Some(vec![text_file("a.html", "<p>a</p>")]),
                ..Default::default()
            }))
            .await
            .unwrap(),
        );
        docs::commit(
            &s.gh,
            REPO,
            "main",
            vec![
                docs::Change::Put {
                    path: "design/accueil/project/Main.dc.html".into(),
                    content: b"<p>Accueil</p>".to_vec(),
                },
                docs::Change::Put {
                    path: "design/accueil/README.md".into(),
                    content: b"# Accueil".to_vec(),
                },
            ],
            "design: Accueil",
        )
        .await
        .unwrap();
        s.edit_state(REPO, |state| {
            state.designs.push(projet::Design {
                id: "accueil".into(),
                name: "Accueil".into(),
                url: "https://claude.ai/design/accueil".into(),
                status: projet::DesignStatus::Imported,
                description: "Écran d'accueil".into(),
                path: Some("design/accueil".into()),
                branch: None,
                entry: Some("project/Main.dc.html".into()),
                added_on: "2026-11-01".into(),
                imported_on: Some("2026-11-02".into()),
            });
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(list(&s).await["legacy_designs"][0]["id"], "accueil");

        let r = data(
            &s.artefact_migrate_design(Parameters(ArtefactMigrateParams {
                repo: REPO.into(),
                design: "accueil".into(),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(r["files"], 2);
        let all = list(&s).await;
        assert_eq!(all["legacy_designs"], json!([]));
        let migrated = all["artefacts"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["id"] == "accueil")
            .unwrap()
            .clone();
        assert_eq!(migrated["kind"], "design");
        assert_eq!(migrated["entry"], "project/Main.dc.html");
        assert_eq!(migrated["source"], "https://claude.ai/design/accueil");
        assert_eq!(migrated["added_on"], "2026-11-01");
        let page = get(&s, "accueil", None, Format::Html).await;
        assert_eq!(page["content"], "<p>Accueil</p>");
        drop(fake);
    }
}
