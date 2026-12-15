//! Outils MCP des questions du projet : `list_questions` (lecture), `save_question` (poser ou
//! compléter une question, poser une hypothèse), `answer_question` (répondre, valider
//! l'hypothèse), `comment_question` (discussion, remise en cause) et `delete_question` (réservé à
//! l'écran). Chaque écriture est un commit de questions.json et du QUESTIONS.md généré, sur la
//! branche par défaut, toujours sur la dernière version (pas de `sha` à gérer). Modèle :
//! `crate::questions`.

use super::*;
use crate::questions::{self, Author, AuthorKind, Entry, Links, Question, Questions};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ListQuestionsParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// État : `ouverte`, `a_valider`, `a_revoir`, `repondue`, ou `en_attente` (tout sauf répondue). Absent : toutes.
    pub state: Option<String>,
    /// Mots à chercher (sans casse) dans la question, le contexte, l'hypothèse, la réponse, la discussion et les noms.
    pub query: Option<String>,
    /// Seulement les questions liées à ce bloc fonctionnel (`id`).
    pub block: Option<String>,
    /// Seulement les questions liées à cette fonctionnalité (`id`).
    pub feature: Option<String>,
    /// Seulement les questions liées à cette issue (numéro).
    pub issue: Option<u32>,
    /// Seulement les questions liées à cette réunion (`id`).
    pub reunion: Option<String>,
    /// Seulement les questions liées à ce document (chemin).
    pub document: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SaveQuestionParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Question à compléter ; absent : nouvelle question (`text` obligatoire).
    pub number: Option<u32>,
    /// La question, en une phrase claire, posée comme on la poserait à la personne.
    pub text: Option<String>,
    /// Contexte : pourquoi on se la pose, options envisagées, conséquences (Markdown). Remplace l'existant.
    pub context: Option<String>,
    /// À qui la poser : `client`, `equipe`, un `@login` GitHub ou un nom. Chaîne vide : personne en particulier.
    pub to: Option<String>,
    /// Bloque l'avancement tant qu'elle n'est pas tranchée.
    pub blocking: Option<bool>,
    /// Hypothèse retenue pour avancer sans attendre (ce que tu as décidé faute de réponse). Chaîne vide : la retirer.
    pub hypothesis: Option<String>,
    /// Auteur de la question (à la création) et de l'hypothèse. Absent : toi, l'IA, au nom du compte connecté.
    pub by: Option<Author>,
    /// Liens à ajouter (blocs, fonctionnalités, pages, issues, réunions, documents).
    pub add_links: Option<Links>,
    /// Liens à retirer.
    pub remove_links: Option<Links>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct AnswerQuestionParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de la question.
    pub number: u32,
    /// Réponse. Absent avec `validate_hypothesis` : l'hypothèse devient la réponse. Chaîne vide : retirer la réponse.
    pub answer: Option<String>,
    /// L'hypothèse est validée telle quelle et devient la réponse (signée par `by`).
    pub validate_hypothesis: Option<bool>,
    /// Qui a répondu : `{kind: "client", name: "Mme Dupont"}`, `{kind: "membre", name: "@login"}`. Absent : toi, l'IA, au nom du compte connecté.
    pub by: Option<Author>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CommentQuestionParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de la question.
    pub number: u32,
    /// Message (« pourquoi ce choix ? », précision, objection).
    pub text: String,
    /// Remettre la réponse en cause : la question repasse « à revoir ». `false` : la réponse est de nouveau acquise.
    pub reopen: Option<bool>,
    /// Auteur du message. Absent : toi, l'IA, au nom du compte connecté.
    pub by: Option<Author>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DeleteQuestionParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Numéro de la question.
    pub number: u32,
}

struct Stored {
    branch: String,
    root: String,
    sha: Option<String>,
    doc: Questions,
}

fn view(q: &Question) -> Value {
    let mut v = serde_json::to_value(q).unwrap_or(Value::Null);
    let state = questions::state(q);
    v["state"] = json!(state);
    v["state_label"] = json!(questions::state_label(state));
    v
}

fn states() -> Value {
    json!(
        questions::STATES
            .iter()
            .map(|(id, label)| json!({ "id": id, "label": label }))
            .collect::<Vec<_>>()
    )
}

impl GestionProjet {
    async fn load_questions(&self, wanted: &str) -> Result<(String, Stored)> {
        let (repo, branch, root) = self.docs_ctx(wanted).await?;
        let dir = format!("{root}/{}", questions::FOLDER);
        let entry = docs::list(&self.gh, &repo, &branch, &dir)
            .await?
            .into_iter()
            .find(|e| !e.folder && e.path == questions::JSON_FILE);
        let (sha, doc) = match entry {
            Some(e) => {
                let bytes = docs::blob(&self.gh, &repo, &e.sha).await?;
                (Some(e.sha), questions::parse(&String::from_utf8_lossy(&bytes))?)
            }
            None => (
                None,
                Questions {
                    version: questions::VERSION,
                    questions: Vec::new(),
                },
            ),
        };
        Ok((
            repo,
            Stored {
                branch,
                root,
                sha,
                doc,
            },
        ))
    }

    async fn write_questions(
        &self,
        repo: &str,
        s: &Stored,
        doc: &Questions,
        message: &str,
    ) -> Result<String> {
        let changes = vec![
            docs::Change::Put {
                path: questions::json_path(&s.root),
                content: questions::to_json(doc).into_bytes(),
            },
            docs::Change::Put {
                path: questions::md_path(&s.root),
                content: questions::render_markdown(doc).into_bytes(),
            },
        ];
        docs::commit(
            &self.gh,
            repo,
            &s.branch,
            changes,
            &format!("questions : {message}"),
        )
        .await
    }

    /// Auteur donné, ou l'IA au nom du compte connecté ; une IA est toujours rattachée au compte.
    async fn author(&self, given: Option<Author>) -> Result<Author> {
        let mut a = given.unwrap_or(Author {
            kind: AuthorKind::Ia,
            name: String::new(),
            requested_by: None,
        });
        if a.kind == AuthorKind::Ia && a.requested_by.is_none() {
            a.requested_by = self
                .gh
                .get("/user", &[])
                .await
                .ok()
                .and_then(|u| u["login"].as_str().map(|l| format!("@{l}")));
        }
        questions::normalize_author(&mut a);
        questions::check_author(&a, "Auteur")?;
        Ok(a)
    }

    /// Lecture, modification, contrôle puis commit ; rend la question modifiée.
    async fn edit_questions(
        &self,
        wanted: &str,
        change: impl FnOnce(&mut Questions) -> Result<(u32, String)>,
    ) -> Result<Value> {
        let (repo, stored) = self.load_questions(wanted).await?;
        let mut doc = stored.doc.clone();
        let (number, message) = change(&mut doc)?;
        questions::normalize(&mut doc);
        questions::validate(&doc)?;
        let commit = self.write_questions(&repo, &stored, &doc, &message).await?;
        let question = doc.questions.iter().find(|q| q.number == number).map(view);
        Ok(json!({
            "repo": repo,
            "commit": commit,
            "path": questions::json_path(&stored.root),
            "question": question,
            "counts": questions::counts(&doc),
        }))
    }
}

#[tool_router(router = questions_router, vis = "pub(crate)")]
impl GestionProjet {
    #[tool(
        description = "Questions du projet : tout ce qui attend une réponse (à poser au client, à trancher dans l'équipe, relevé par une IA) et tout ce qui a été répondu, avec qui a répondu (membre, client ou IA), l'hypothèse retenue en attendant, la discussion et les liens (blocs, fonctionnalités et pages de l'architecture fonctionnelle, issues, réunions, documents). À lire avant de rédiger des issues, une spec ou du code : une question répondue fait foi, une hypothèse est provisoire. États : ouverte, a_valider (hypothèse posée), a_revoir (réponse contestée), repondue. Filtres : state (ou `en_attente`), query, block, feature, issue, reunion, document.",
        annotations(read_only_hint = true)
    )]
    async fn list_questions(&self, Parameters(p): Parameters<ListQuestionsParams>) -> ToolResult {
        respond(
            async {
                let (repo, stored) = self.load_questions(&p.repo).await?;
                let state = p.state.as_deref().map(str::trim).filter(|s| !s.is_empty());
                if let Some(s) = state
                    && s != "en_attente"
                    && !questions::STATES.iter().any(|(id, _)| *id == s)
                {
                    bail!("État inconnu : « {s} » (ouverte, a_valider, a_revoir, repondue ou en_attente).");
                }
                let query = p.query.as_deref().map(str::trim).filter(|s| !s.is_empty());
                let filters: Vec<(&str, String)> = [
                    ("block", p.block.clone()),
                    ("feature", p.feature.clone()),
                    ("issue", p.issue.map(|n| n.to_string())),
                    ("reunion", p.reunion.clone()),
                    ("document", p.document.clone()),
                ]
                .into_iter()
                .filter_map(|(k, v)| v.map(|v| (k, v.trim().to_string())).filter(|(_, v)| !v.is_empty()))
                .collect();
                let kept: Vec<Value> = stored
                    .doc
                    .questions
                    .iter()
                    .filter(|q| match state {
                        Some("en_attente") => questions::state(q) != "repondue",
                        Some(s) => questions::state(q) == s,
                        None => true,
                    })
                    .filter(|q| query.is_none_or(|t| questions::matches(q, t)))
                    .filter(|q| filters.iter().all(|(k, v)| questions::has_link(q, k, v)))
                    .map(view)
                    .collect();
                Ok(json!({
                    "repo": repo,
                    "branch": stored.branch,
                    "path": questions::json_path(&stored.root),
                    "markdown_path": questions::md_path(&stored.root),
                    "url": format!("https://github.com/{repo}/blob/{}/{}", stored.branch, questions::md_path(&stored.root)),
                    "exists": stored.sha.is_some(),
                    "counts": questions::counts(&stored.doc),
                    "states": states(),
                    "today": sprint::today(),
                    "questions": kept,
                }))
            }
            .await,
        )
    }

    #[tool(
        description = "Pose une nouvelle question (sans `number` ; `text` obligatoire) ou complète une question existante (`number`) : texte, contexte, destinataire (`to` : client, equipe, @login ou nom), bloquante, liens à ajouter ou retirer, et **hypothèse**. Quand tu tombes sur un point à trancher pendant une tâche (besoin flou, choix produit, donnée manquante) : ajoute la question ici d'office, sans demander, avec l'hypothèse que tu retiens pour continuer, puis poursuis ta tâche en t'y tenant et signale-la à l'utilisateur. Vérifie d'abord avec list_questions (query) qu'elle n'existe pas déjà : complète-la plutôt. `by` absent : la question et l'hypothèse sont signées par toi (IA) au nom du compte connecté.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn save_question(&self, Parameters(p): Parameters<SaveQuestionParams>) -> ToolResult {
        respond(
            async {
                let by = self.author(p.by.clone()).await?;
                let today = sprint::today();
                self.edit_questions(&p.repo, move |doc| {
                    let creating = p.number.is_none();
                    let number = match p.number {
                        Some(n) => n,
                        None => {
                            let text = p.text.as_deref().map(str::trim).unwrap_or_default();
                            if text.is_empty() {
                                bail!("Nouvelle question : précisez `text`.");
                            }
                            let n = questions::next_number(doc);
                            doc.questions.push(Question {
                                number: n,
                                text: text.to_string(),
                                asked_by: by.clone(),
                                asked_at: today.clone(),
                                ..Question::default()
                            });
                            n
                        }
                    };
                    let q = questions::find_mut(doc, number)?;
                    if let Some(t) = p.text.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
                        q.text = t.to_string();
                    }
                    if let Some(c) = &p.context {
                        q.context = c.clone();
                    }
                    if let Some(to) = &p.to {
                        q.to = Some(to.clone());
                    }
                    if let Some(b) = p.blocking {
                        q.blocking = b;
                    }
                    if let Some(h) = &p.hypothesis {
                        q.hypothesis = Some(Entry {
                            text: h.clone(),
                            by: by.clone(),
                            at: today.clone(),
                        });
                    }
                    questions::merge_links(
                        &mut q.links,
                        &p.add_links.clone().unwrap_or_default(),
                        &p.remove_links.clone().unwrap_or_default(),
                    );
                    let verb = if creating { "pose" } else { "complète" };
                    Ok((number, format!("{verb} Q{number}")))
                })
                .await
            }
            .await,
        )
    }

    #[tool(
        description = "Enregistre la réponse à une question, attribuée à qui l'a donnée : `by` = {kind: \"client\", name: \"Mme Dupont\"} pour une réponse du client (relevée en réunion, par mail…), {kind: \"membre\", name: \"@login\"} pour un membre, absent pour toi (IA). Ne réponds toi-même que si l'utilisateur te l'a demandé ; sinon pose une hypothèse avec save_question. `validate_hypothesis: true` (sans `answer`) : l'hypothèse devient la réponse. Une réponse rend la question « répondue » (et lève une remise en cause).",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn answer_question(&self, Parameters(p): Parameters<AnswerQuestionParams>) -> ToolResult {
        respond(
            async {
                let by = self.author(p.by.clone()).await?;
                let today = sprint::today();
                self.edit_questions(&p.repo, move |doc| {
                    let q = questions::find_mut(doc, p.number)?;
                    let text = match (&p.answer, p.validate_hypothesis.unwrap_or(false)) {
                        (Some(a), _) => a.trim().to_string(),
                        (None, true) => q
                            .hypothesis
                            .as_ref()
                            .map(|h| h.text.clone())
                            .ok_or_else(|| anyhow!("Q{} n'a pas d'hypothèse à valider.", p.number))?,
                        (None, false) => bail!("Précisez `answer`, ou `validate_hypothesis: true`."),
                    };
                    let message = if text.is_empty() {
                        q.answer = None;
                        format!("retire la réponse de Q{}", p.number)
                    } else {
                        q.answer = Some(Entry { text, by, at: today });
                        format!("répond à Q{}", p.number)
                    };
                    q.reopened = false;
                    Ok((p.number, message))
                })
                .await
            }
            .await,
        )
    }

    #[tool(
        description = "Ajoute un message à la discussion d'une question (« pourquoi ce choix ? », précision, objection), signé par `by` (absent : toi, l'IA). `reopen: true` remet la réponse en cause (question « à revoir ») ; `reopen: false` la rend de nouveau acquise.",
        annotations(read_only_hint = false, destructive_hint = false, idempotent_hint = false)
    )]
    async fn comment_question(&self, Parameters(p): Parameters<CommentQuestionParams>) -> ToolResult {
        respond(
            async {
                let by = self.author(p.by.clone()).await?;
                let today = sprint::today();
                self.edit_questions(&p.repo, move |doc| {
                    let q = questions::find_mut(doc, p.number)?;
                    let text = p.text.trim();
                    if text.is_empty() {
                        bail!("Message vide.");
                    }
                    q.discussion.push(Entry {
                        text: text.to_string(),
                        by,
                        at: today,
                    });
                    if let Some(r) = p.reopen {
                        if r && q.answer.is_none() {
                            bail!("Q{} n'a pas encore de réponse à remettre en cause.", p.number);
                        }
                        q.reopened = r;
                    }
                    Ok((p.number, format!("discussion de Q{}", p.number)))
                })
                .await
            }
            .await,
        )
    }

    #[tool(
        description = "Supprime une question (écran Questions).",
        meta = ui_only(),
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = true)
    )]
    async fn delete_question(&self, Parameters(p): Parameters<DeleteQuestionParams>) -> ToolResult {
        respond(
            async {
                self.edit_questions(&p.repo, move |doc| {
                    let before = doc.questions.len();
                    doc.questions.retain(|q| q.number != p.number);
                    if doc.questions.len() == before {
                        bail!("Question introuvable : Q{}.", p.number);
                    }
                    Ok((p.number, format!("supprime Q{}", p.number)))
                })
                .await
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

    fn error(r: &CallToolResult) -> String {
        assert_eq!(r.is_error, Some(true), "erreur attendue");
        format!("{:?}", r.content)
    }

    fn client(name: &str) -> Option<Author> {
        Some(Author {
            kind: AuthorKind::Client,
            name: name.into(),
            requested_by: None,
        })
    }

    fn ask(text: &str) -> SaveQuestionParams {
        SaveQuestionParams {
            repo: CRM.into(),
            number: None,
            text: Some(text.into()),
            context: None,
            to: None,
            blocking: None,
            hypothesis: None,
            by: None,
            add_links: None,
            remove_links: None,
        }
    }

    async fn list(s: &GestionProjet, state: Option<&str>, feature: Option<&str>) -> Value {
        data(
            &s.list_questions(Parameters(ListQuestionsParams {
                repo: CRM.into(),
                state: state.map(str::to_string),
                query: None,
                block: None,
                feature: feature.map(str::to_string),
                issue: None,
                reunion: None,
                document: None,
            }))
            .await
            .unwrap(),
        )
    }

    #[tokio::test]
    async fn questions_go_from_hypothesis_to_answer_and_back() {
        let (s, fake) = super::super::tests::crm().await;
        let empty = list(&s, None, None).await;
        assert_eq!(empty["exists"], false);
        assert_eq!(empty["counts"]["total"], 0);

        // L'IA pose une question avec son hypothèse, liée à une fonctionnalité et une issue.
        let asked = data(
            &s.save_question(Parameters(SaveQuestionParams {
                to: Some("client".into()),
                blocking: Some(true),
                hypothesis: Some("Carte bancaire seulement en V1.".into()),
                add_links: Some(Links {
                    features: vec!["ec-paiement".into()],
                    issues: vec![2],
                    ..Links::default()
                }),
                ..ask("Le client veut-il payer par virement ?")
            }))
            .await
            .unwrap(),
        );
        let q = &asked["question"];
        assert_eq!(q["number"], 1);
        assert_eq!(q["state"], "a_valider");
        assert_eq!(q["asked_by"]["kind"], "ia");
        assert_eq!(q["hypothesis"]["by"]["name"], "IA");
        assert_eq!(asked["counts"]["blocking"], 1);
        let files = fake.lock().unwrap().files();
        let md = String::from_utf8(files["docs/intern/Questions/QUESTIONS.md"].clone()).unwrap();
        assert!(
            md.contains("### Q1 — Le client veut-il payer par virement ?"),
            "{md}"
        );
        assert!(files.contains_key("docs/intern/Questions/questions.json"));

        // Deuxième question ; filtres par état et par lien.
        data(
            &s.save_question(Parameters(ask("Logo fourni en SVG ?")))
                .await
                .unwrap(),
        );
        assert_eq!(
            list(&s, Some("ouverte"), None).await["questions"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            list(&s, None, Some("ec-paiement")).await["questions"][0]["number"],
            1
        );
        assert_eq!(
            list(&s, Some("en_attente"), None).await["questions"]
                .as_array()
                .unwrap()
                .len(),
            2
        );

        // Réponse du client, puis remise en cause et nouvelle réponse d'un membre.
        let answered = data(
            &s.answer_question(Parameters(AnswerQuestionParams {
                repo: CRM.into(),
                number: 1,
                answer: Some("Oui, virement à 30 jours pour les comptes pro.".into()),
                validate_hypothesis: None,
                by: client("Mme Dupont"),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(answered["question"]["state"], "repondue");
        assert_eq!(answered["question"]["answer"]["by"]["kind"], "client");
        assert_eq!(answered["counts"]["blocking"], 0);
        let reopened = data(
            &s.comment_question(Parameters(CommentQuestionParams {
                repo: CRM.into(),
                number: 1,
                text: "Pourquoi 30 jours ? Le devis dit 45.".into(),
                reopen: Some(true),
                by: Some(Author {
                    kind: AuthorKind::Membre,
                    name: "@remi".into(),
                    requested_by: None,
                }),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(reopened["question"]["state"], "a_revoir");
        assert_eq!(reopened["question"]["discussion"][0]["by"]["name"], "@remi");

        // Valider une hypothèse ; en refuser une absente.
        let none = s
            .answer_question(Parameters(AnswerQuestionParams {
                repo: CRM.into(),
                number: 2,
                answer: None,
                validate_hypothesis: Some(true),
                by: None,
            }))
            .await
            .unwrap();
        assert!(error(&none).contains("pas d'hypothèse"));
        data(
            &s.save_question(Parameters(SaveQuestionParams {
                number: Some(2),
                text: None,
                hypothesis: Some("On vectorise le PNG.".into()),
                ..ask("")
            }))
            .await
            .unwrap(),
        );
        let validated = data(
            &s.answer_question(Parameters(AnswerQuestionParams {
                repo: CRM.into(),
                number: 2,
                answer: None,
                validate_hypothesis: Some(true),
                by: Some(Author {
                    kind: AuthorKind::Membre,
                    name: "@camille".into(),
                    requested_by: None,
                }),
            }))
            .await
            .unwrap(),
        );
        assert_eq!(validated["question"]["answer"]["text"], "On vectorise le PNG.");
        assert_eq!(validated["question"]["answer"]["by"]["name"], "@camille");

        // Erreurs lisibles ; suppression.
        assert!(error(&s.save_question(Parameters(ask("  "))).await.unwrap()).contains("précisez `text`"));
        let bad = s
            .answer_question(Parameters(AnswerQuestionParams {
                repo: CRM.into(),
                number: 9,
                answer: Some("x".into()),
                validate_hypothesis: None,
                by: client("Mme Dupont"),
            }))
            .await
            .unwrap();
        assert!(error(&bad).contains("Q9"));
        let deleted = data(
            &s.delete_question(Parameters(DeleteQuestionParams {
                repo: CRM.into(),
                number: 2,
            }))
            .await
            .unwrap(),
        );
        assert_eq!(deleted["counts"]["total"], 1);
    }
}
