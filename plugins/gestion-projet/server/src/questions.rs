//! Questions du projet : tout ce qui attend une réponse (à poser au client, à trancher entre nous,
//! relevé par une IA pendant une tâche) et tout ce qui a été répondu, avec qui a répondu. Un seul
//! fichier JSON dans le dépôt, à côté des documents (`<documents_dir>/Questions/questions.json`),
//! et un `QUESTIONS.md` généré, lisible sur GitHub. Commit direct sur la branche par défaut.
//!
//! Une question peut porter une **hypothèse** : ce qu'une IA (ou quelqu'un) a retenu pour avancer
//! sans attendre. Elle reste « à valider » tant que personne n'a répondu. La **réponse** est
//! attribuée (un membre, le client ou une IA) pour pouvoir demander « pourquoi ? » à la bonne
//! personne ; la **discussion** garde ces échanges, et une réponse contestée est « à revoir ».

use anyhow::{Result, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Sous-dossier des questions, dans le dossier des documents.
pub const FOLDER: &str = "Questions";
pub const JSON_FILE: &str = "questions.json";
pub const MD_FILE: &str = "QUESTIONS.md";
pub const VERSION: u32 = 1;

/// États d'une question : identifiant, libellé.
pub const STATES: [(&str, &str); 4] = [
    ("ouverte", "En attente de réponse"),
    ("a_valider", "Hypothèse à valider"),
    ("a_revoir", "Réponse à revoir"),
    ("repondue", "Répondue"),
];

/// Qui a posé, supposé, répondu ou commenté.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum AuthorKind {
    /// Membre de l'équipe (`name` = `@login` GitHub ou nom).
    #[default]
    Membre,
    /// Le client (`name` = la personne côté client, ex. « Mme Dupont »).
    Client,
    /// Une IA (`name` = son nom ; `requested_by` = qui la faisait travailler).
    Ia,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Author {
    /// `membre`, `client` ou `ia`.
    pub kind: AuthorKind,
    /// `@login` GitHub d'un membre, nom de la personne côté client, ou nom de l'IA (« Claude »).
    #[serde(default)]
    pub name: String,
    /// Pour une IA : `@login` de la personne qui lui a demandé (rempli automatiquement).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requested_by: Option<String>,
}

/// Texte daté et signé : hypothèse, réponse ou message de discussion.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Entry {
    pub text: String,
    pub by: Author,
    /// Jour `AAAA-MM-JJ`.
    pub at: String,
}

/// Ce à quoi la question se rapporte.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Links {
    /// Blocs de l'architecture fonctionnelle (`id`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub blocks: Vec<String>,
    /// Fonctionnalités de l'architecture fonctionnelle (`id`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub features: Vec<String>,
    /// Pages de l'architecture fonctionnelle (`id`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pages: Vec<String>,
    /// Issues GitHub (numéros).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub issues: Vec<u32>,
    /// Réunions (`id` rendu par list_reunions).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub reunions: Vec<String>,
    /// Documents du projet (chemins rendus par docs_list).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub documents: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Question {
    /// Numéro (Q1, Q2…), attribué à la création.
    pub number: u32,
    /// La question, en une phrase.
    pub text: String,
    /// Contexte : pourquoi on se la pose, options envisagées (Markdown).
    #[serde(default)]
    pub context: String,
    pub asked_by: Author,
    /// Jour de la question `AAAA-MM-JJ`.
    pub asked_at: String,
    /// À qui la poser : `client`, `equipe`, un `@login` ou un nom.
    #[serde(default)]
    pub to: Option<String>,
    /// Bloque l'avancement tant qu'elle n'est pas tranchée.
    #[serde(default)]
    pub blocking: bool,
    /// Ce qui a été retenu pour avancer en attendant la réponse.
    #[serde(default)]
    pub hypothesis: Option<Entry>,
    #[serde(default)]
    pub answer: Option<Entry>,
    /// Réponse remise en cause : à revoir.
    #[serde(default)]
    pub reopened: bool,
    /// Échanges sur la question (« pourquoi tu as mis ça ? »).
    #[serde(default)]
    pub discussion: Vec<Entry>,
    #[serde(default)]
    pub links: Links,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Questions {
    #[serde(default = "version")]
    pub version: u32,
    #[serde(default)]
    pub questions: Vec<Question>,
}

fn version() -> u32 {
    VERSION
}

pub fn json_path(root: &str) -> String {
    format!("{root}/{FOLDER}/{JSON_FILE}")
}

pub fn md_path(root: &str) -> String {
    format!("{root}/{FOLDER}/{MD_FILE}")
}

/// État d'une question (voir `STATES`).
pub fn state(q: &Question) -> &'static str {
    match (&q.answer, q.reopened, &q.hypothesis) {
        (Some(_), true, _) => "a_revoir",
        (Some(_), false, _) => "repondue",
        (None, _, Some(_)) => "a_valider",
        (None, _, None) => "ouverte",
    }
}

pub fn state_label(id: &str) -> &'static str {
    STATES
        .iter()
        .find(|(s, _)| *s == id)
        .map(|(_, l)| *l)
        .unwrap_or("En attente de réponse")
}

/* ---------- Normalisation et validation ---------- */

fn clean(s: &str) -> String {
    s.trim().to_string()
}

fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn dedup<T: PartialEq + Clone>(v: &mut Vec<T>) {
    let mut out: Vec<T> = Vec::with_capacity(v.len());
    for x in v.drain(..) {
        if !out.contains(&x) {
            out.push(x);
        }
    }
    *v = out;
}

pub fn normalize_links(l: &mut Links) {
    for list in [
        &mut l.blocks,
        &mut l.features,
        &mut l.pages,
        &mut l.reunions,
        &mut l.documents,
    ] {
        for s in list.iter_mut() {
            *s = s.trim().to_string();
        }
        list.retain(|s| !s.is_empty());
        dedup(list);
    }
    l.issues.retain(|n| *n > 0);
    dedup(&mut l.issues);
    l.issues.sort_unstable();
}

/// Fusion de liens (ajouts) puis retraits.
pub fn merge_links(l: &mut Links, add: &Links, remove: &Links) {
    l.blocks.extend(add.blocks.iter().cloned());
    l.features.extend(add.features.iter().cloned());
    l.pages.extend(add.pages.iter().cloned());
    l.issues.extend(add.issues.iter().copied());
    l.reunions.extend(add.reunions.iter().cloned());
    l.documents.extend(add.documents.iter().cloned());
    l.blocks.retain(|x| !remove.blocks.contains(x));
    l.features.retain(|x| !remove.features.contains(x));
    l.pages.retain(|x| !remove.pages.contains(x));
    l.issues.retain(|x| !remove.issues.contains(x));
    l.reunions.retain(|x| !remove.reunions.contains(x));
    l.documents.retain(|x| !remove.documents.contains(x));
    normalize_links(l);
}

/// Auteur nettoyé ; une IA sans nom s'appelle « IA ».
pub fn normalize_author(a: &mut Author) {
    a.name = one_line(&a.name);
    a.requested_by = a.requested_by.as_deref().map(one_line).filter(|s| !s.is_empty());
    if a.kind == AuthorKind::Ia && a.name.is_empty() {
        a.name = "IA".into();
    }
    if a.kind != AuthorKind::Ia {
        a.requested_by = None;
    }
}

pub fn check_author(a: &Author, what: &str) -> Result<()> {
    if a.name.is_empty() {
        match a.kind {
            AuthorKind::Membre => bail!("{what} : précisez le membre (`@login` GitHub ou nom)."),
            AuthorKind::Client => bail!("{what} : précisez la personne côté client (ex. « Mme Dupont »)."),
            AuthorKind::Ia => {}
        }
    }
    Ok(())
}

fn check_day(d: &str, what: &str) -> Result<()> {
    let ok = d.len() == 10
        && d.chars().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                c == '-'
            } else {
                c.is_ascii_digit()
            }
        });
    if !ok {
        bail!("{what} : date attendue au format AAAA-MM-JJ, reçu « {d} ».");
    }
    Ok(())
}

fn normalize_entry(e: &mut Entry) {
    e.text = clean(&e.text);
    normalize_author(&mut e.by);
}

pub fn normalize(doc: &mut Questions) {
    doc.version = VERSION;
    for q in &mut doc.questions {
        q.text = one_line(&q.text);
        q.context = clean(&q.context);
        q.to = q.to.as_deref().map(one_line).filter(|s| !s.is_empty());
        normalize_author(&mut q.asked_by);
        for e in q
            .hypothesis
            .iter_mut()
            .chain(q.answer.iter_mut())
            .chain(q.discussion.iter_mut())
        {
            normalize_entry(e);
        }
        if q.hypothesis.as_ref().is_some_and(|h| h.text.is_empty()) {
            q.hypothesis = None;
        }
        if q.answer.as_ref().is_some_and(|a| a.text.is_empty()) {
            q.answer = None;
        }
        if q.answer.is_none() {
            q.reopened = false;
        }
        q.discussion.retain(|e| !e.text.is_empty());
        normalize_links(&mut q.links);
    }
    doc.questions.sort_by_key(|q| q.number);
}

pub fn validate(doc: &Questions) -> Result<()> {
    let mut seen = Vec::new();
    for q in &doc.questions {
        let label = format!("Q{}", q.number);
        if q.number == 0 {
            bail!("Question sans numéro.");
        }
        if seen.contains(&q.number) {
            bail!("Numéro en double : {label}.");
        }
        seen.push(q.number);
        if q.text.is_empty() {
            bail!("{label} : la question est vide.");
        }
        if q.text.chars().count() > 500 {
            bail!(
                "{label} : question trop longue (500 caractères au plus) ; mettez le détail dans `context`."
            );
        }
        check_author(&q.asked_by, &label)?;
        check_day(&q.asked_at, &label)?;
        for e in q
            .hypothesis
            .iter()
            .chain(q.answer.iter())
            .chain(q.discussion.iter())
        {
            check_author(&e.by, &label)?;
            check_day(&e.at, &label)?;
        }
    }
    Ok(())
}

pub fn parse(json: &str) -> Result<Questions> {
    let mut doc: Questions =
        serde_json::from_str(json).map_err(|e| anyhow::anyhow!("questions.json illisible : {e}"))?;
    normalize(&mut doc);
    Ok(doc)
}

pub fn to_json(doc: &Questions) -> String {
    let mut s = serde_json::to_string_pretty(doc).unwrap_or_else(|_| "{}".into());
    s.push('\n');
    s
}

pub fn next_number(doc: &Questions) -> u32 {
    doc.questions.iter().map(|q| q.number).max().unwrap_or(0) + 1
}

pub fn find_mut(doc: &mut Questions, number: u32) -> Result<&mut Question> {
    doc.questions
        .iter_mut()
        .find(|q| q.number == number)
        .ok_or_else(|| {
            anyhow::anyhow!("Question introuvable : Q{number}. Appelez list_questions pour la liste.")
        })
}

/// Compteurs par état, et questions bloquantes non tranchées.
pub fn counts(doc: &Questions) -> Value {
    let mut by = serde_json::Map::new();
    for (id, _) in STATES {
        by.insert(
            id.into(),
            json!(doc.questions.iter().filter(|q| state(q) == id).count()),
        );
    }
    json!({
        "total": doc.questions.len(),
        "by_state": by,
        "blocking": doc.questions.iter().filter(|q| q.blocking && state(q) != "repondue").count(),
    })
}

/// La question touche-t-elle ce lien ? (`kind` : block, feature, page, issue, reunion, document)
pub fn has_link(q: &Question, kind: &str, value: &str) -> bool {
    let l = &q.links;
    match kind {
        "block" => l.blocks.iter().any(|x| x == value),
        "feature" => l.features.iter().any(|x| x == value),
        "page" => l.pages.iter().any(|x| x == value),
        "issue" => value
            .trim_start_matches('#')
            .parse::<u32>()
            .is_ok_and(|n| l.issues.contains(&n)),
        "reunion" => l.reunions.iter().any(|x| x == value),
        "document" => l.documents.iter().any(|x| x == value),
        _ => false,
    }
}

/// Recherche sans casse dans la question, le contexte, l'hypothèse, la réponse et la discussion.
pub fn matches(q: &Question, query: &str) -> bool {
    let needle = query.to_lowercase();
    let mut hay = vec![q.text.as_str(), q.context.as_str(), q.asked_by.name.as_str()];
    hay.extend(q.to.as_deref());
    for e in q
        .hypothesis
        .iter()
        .chain(q.answer.iter())
        .chain(q.discussion.iter())
    {
        hay.push(e.text.as_str());
        hay.push(e.by.name.as_str());
    }
    hay.iter().any(|h| h.to_lowercase().contains(&needle))
}

/* ---------- Markdown ---------- */

pub fn author_label(a: &Author) -> String {
    match a.kind {
        AuthorKind::Membre => a.name.clone(),
        AuthorKind::Client => format!("{} (client)", a.name),
        AuthorKind::Ia => match &a.requested_by {
            Some(r) => format!("{} (IA, pour {r})", a.name),
            None => format!("{} (IA)", a.name),
        },
    }
}

fn to_label(to: &str) -> String {
    match to {
        "client" => "le client".into(),
        "equipe" => "l'équipe".into(),
        other => other.to_string(),
    }
}

fn quote(text: &str) -> String {
    text.lines()
        .map(|l| format!("> {l}"))
        .collect::<Vec<_>>()
        .join("\n")
}

fn render_question(out: &mut String, q: &Question) {
    out.push_str(&format!("### Q{} — {}\n\n", q.number, q.text));
    let mut meta = vec![format!(
        "Posée par {} le {}",
        author_label(&q.asked_by),
        q.asked_at
    )];
    if let Some(to) = &q.to {
        meta.push(format!("à {}", to_label(to)));
    }
    if q.blocking {
        meta.push("**bloquante**".into());
    }
    meta.push(state_label(state(q)).to_lowercase());
    out.push_str(&format!("_{}_\n\n", meta.join(" · ")));
    if !q.context.is_empty() {
        out.push_str(&q.context);
        out.push_str("\n\n");
    }
    if let Some(h) = &q.hypothesis {
        out.push_str(&format!(
            "**Hypothèse** ({}, {}) :\n\n{}\n\n",
            author_label(&h.by),
            h.at,
            quote(&h.text)
        ));
    }
    if let Some(a) = &q.answer {
        let flag = if q.reopened { " — **à revoir**" } else { "" };
        out.push_str(&format!(
            "**Réponse** ({}, {}){flag} :\n\n{}\n\n",
            author_label(&a.by),
            a.at,
            quote(&a.text)
        ));
    }
    if !q.discussion.is_empty() {
        out.push_str("Discussion :\n\n");
        for e in &q.discussion {
            out.push_str(&format!(
                "- {} ({}) : {}\n",
                author_label(&e.by),
                e.at,
                one_line(&e.text)
            ));
        }
        out.push('\n');
    }
    let l = &q.links;
    let mut links = Vec::new();
    if !l.issues.is_empty() {
        links.push(format!(
            "issues {}",
            l.issues
                .iter()
                .map(|n| format!("#{n}"))
                .collect::<Vec<_>>()
                .join(", ")
        ));
    }
    for (label, list) in [
        ("blocs", &l.blocks),
        ("fonctionnalités", &l.features),
        ("pages", &l.pages),
        ("réunions", &l.reunions),
        ("documents", &l.documents),
    ] {
        if !list.is_empty() {
            links.push(format!(
                "{label} {}",
                list.iter()
                    .map(|x| format!("`{x}`"))
                    .collect::<Vec<_>>()
                    .join(", ")
            ));
        }
    }
    if !links.is_empty() {
        out.push_str(&format!("Liens : {}\n\n", links.join(" · ")));
    }
}

pub fn render_markdown(doc: &Questions) -> String {
    let mut out = String::from(
        "# Questions du projet\n\n<!-- Généré par Cadence (Gestion de projet) depuis questions.json : modifiez les questions dans l'app ou dans le JSON. -->\n\n",
    );
    let pending: Vec<&Question> = doc.questions.iter().filter(|q| state(q) != "repondue").collect();
    let done: Vec<&Question> = doc.questions.iter().filter(|q| state(q) == "repondue").collect();
    out.push_str(&format!(
        "{} question(s) en attente, {} répondue(s).\n\n",
        pending.len(),
        done.len()
    ));
    out.push_str("## À trancher\n\n");
    if pending.is_empty() {
        out.push_str("Aucune question en attente.\n\n");
    }
    // Bloquantes d'abord, puis par numéro.
    let mut pending = pending;
    pending.sort_by_key(|q| (!q.blocking, q.number));
    for q in pending {
        render_question(&mut out, q);
    }
    out.push_str("## Répondues\n\n");
    if done.is_empty() {
        out.push_str("Aucune question répondue.\n\n");
    }
    for q in done.iter().rev() {
        render_question(&mut out, q);
    }
    out.trim_end().to_string() + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    fn member(name: &str) -> Author {
        Author {
            kind: AuthorKind::Membre,
            name: name.into(),
            requested_by: None,
        }
    }

    fn q(number: u32, text: &str) -> Question {
        Question {
            number,
            text: text.into(),
            asked_by: member("@remi"),
            asked_at: "2026-12-15".into(),
            ..Question::default()
        }
    }

    #[test]
    fn states_follow_hypothesis_answer_and_reopening() {
        let mut x = q(1, "Paiement par virement ?");
        assert_eq!(state(&x), "ouverte");
        x.hypothesis = Some(Entry {
            text: "Carte seulement en V1.".into(),
            by: Author {
                kind: AuthorKind::Ia,
                name: String::new(),
                requested_by: Some("@remi".into()),
            },
            at: "2026-12-15".into(),
        });
        assert_eq!(state(&x), "a_valider");
        x.answer = Some(Entry {
            text: "Virement aussi.".into(),
            by: Author {
                kind: AuthorKind::Client,
                name: "Mme Dupont".into(),
                requested_by: None,
            },
            at: "2026-12-16".into(),
        });
        assert_eq!(state(&x), "repondue");
        x.reopened = true;
        assert_eq!(state(&x), "a_revoir");

        let mut doc = Questions {
            version: 0,
            questions: vec![x, q(2, "  Logo   en SVG ? ")],
        };
        normalize(&mut doc);
        validate(&doc).unwrap();
        // Une IA sans nom s'appelle « IA » ; le texte tient sur une ligne.
        assert_eq!(doc.questions[0].hypothesis.as_ref().unwrap().by.name, "IA");
        assert_eq!(doc.questions[1].text, "Logo en SVG ?");
        let c = counts(&doc);
        assert_eq!(c["by_state"]["a_revoir"], 1);
        assert_eq!(c["by_state"]["ouverte"], 1);
        assert_eq!(next_number(&doc), 3);

        let md = render_markdown(&doc);
        assert!(md.contains("### Q2 — Logo en SVG ?"), "{md}");
        assert!(
            md.contains("**Hypothèse** (IA (IA, pour @remi), 2026-12-15)"),
            "{md}"
        );
        assert!(
            md.contains("**Réponse** (Mme Dupont (client), 2026-12-16) — **à revoir**"),
            "{md}"
        );
        // Une question à revoir reste dans « À trancher ».
        let (todo, _) = md.split_once("## Répondues").unwrap();
        assert!(todo.contains("Q1"));
    }

    #[test]
    fn rejects_bad_questions_and_merges_links() {
        let mut doc = Questions {
            version: 1,
            questions: vec![q(1, "A ?"), q(1, "B ?")],
        };
        assert!(validate(&doc).unwrap_err().to_string().contains("double"));
        doc.questions[1].number = 2;
        doc.questions[1].asked_at = "15/12/2026".into();
        assert!(validate(&doc).unwrap_err().to_string().contains("AAAA-MM-JJ"));
        doc.questions[1].asked_at = "2026-12-15".into();
        doc.questions[1].asked_by = Author {
            kind: AuthorKind::Client,
            name: " ".into(),
            requested_by: None,
        };
        normalize(&mut doc);
        assert!(validate(&doc).unwrap_err().to_string().contains("côté client"));

        let mut l = Links {
            issues: vec![3],
            features: vec!["ec-suivi".into()],
            ..Links::default()
        };
        merge_links(
            &mut l,
            &Links {
                issues: vec![1, 3],
                reunions: vec![" 2026-12-13-point-client ".into()],
                ..Links::default()
            },
            &Links {
                features: vec!["ec-suivi".into()],
                ..Links::default()
            },
        );
        assert_eq!(l.issues, vec![1, 3]);
        assert!(l.features.is_empty());
        assert_eq!(l.reunions, vec!["2026-12-13-point-client".to_string()]);
        let x = Question {
            links: l,
            ..q(5, "C ?")
        };
        assert!(has_link(&x, "issue", "#3"));
        assert!(has_link(&x, "reunion", "2026-12-13-point-client"));
        assert!(!has_link(&x, "feature", "ec-suivi"));
    }
}
