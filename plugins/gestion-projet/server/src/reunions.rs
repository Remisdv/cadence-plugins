//! Réunions du projet : un compte-rendu par réunion, passée ou à venir, rangé dans le dépôt comme
//! un document (`<documents_dir>/Réunions/AAAA-MM-JJ-titre.md`, commit direct sur la branche par
//! défaut). Le fichier est du Markdown lisible sur GitHub et modifiable à la main :
//!
//! ```markdown
//! ---
//! titre: "Point client"
//! date: "2026-12-14"
//! heure: "14:00"
//! duree: 60
//! type: "client"
//! participants: ["@octocat", "Mme Dupont (client)"]
//! documents: ["Sujet et cahier des charges/cdc.pdf"]
//! ---
//!
//! # Point client
//!
//! ## Ordre du jour
//! …
//! ## Notes
//! …
//! ## Décisions
//! - On garde PostgreSQL.
//!
//! ## Actions
//! - [ ] **@octocat** : envoyer le devis — échéance 2026-12-20
//! ```
//!
//! L'en-tête (front matter) porte une valeur JSON par ligne, ce qui reste du YAML valide. Les
//! participants et responsables sont des logins GitHub (`@login`) ou des noms libres. Les actions
//! ne sont pas liées aux issues : on les coche dans la fiche.

use anyhow::{Result, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::sprint;

/// Sous-dossier des réunions, dans le dossier des documents.
pub const FOLDER: &str = "Réunions";

/// Types de réunion : identifiant enregistré, libellé.
pub const KINDS: &[(&str, &str)] = &[
    ("interne", "Réunion interne"),
    ("client", "Réunion client"),
    ("copil", "COPIL"),
    ("sprint", "Point de sprint"),
    ("atelier", "Atelier"),
    ("autre", "Autre"),
];

/// Action décidée en réunion : qui fait quoi, pour quand.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Action {
    /// Ce qu'il faut faire (une ligne).
    pub text: String,
    /// Responsable : `@login` GitHub d'un membre du dépôt, ou nom libre (« Mme Dupont »).
    #[serde(default)]
    pub owner: Option<String>,
    /// Échéance `AAAA-MM-JJ`.
    #[serde(default)]
    pub due: Option<String>,
    /// Faite (cochée).
    #[serde(default)]
    pub done: bool,
}

/// Fiche d'une réunion (telle qu'enregistrée).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Reunion {
    /// Titre (« Point client », « Revue de sprint 0.3.0 »).
    pub title: String,
    /// Jour `AAAA-MM-JJ`.
    pub date: String,
    /// Heure de début `HH:MM`.
    #[serde(default)]
    pub time: Option<String>,
    /// Durée en minutes.
    #[serde(default)]
    pub duration: Option<u32>,
    /// Type : `interne`, `client`, `copil`, `sprint`, `atelier` ou `autre`.
    #[serde(default = "default_kind")]
    pub kind: String,
    /// Participants : `@login` GitHub ou noms libres.
    #[serde(default)]
    pub participants: Vec<String>,
    /// Ordre du jour (Markdown).
    #[serde(default)]
    pub agenda: String,
    /// Notes, déroulé de la réunion (Markdown).
    #[serde(default)]
    pub notes: String,
    /// Décisions prises (une par élément).
    #[serde(default)]
    pub decisions: Vec<String>,
    /// Actions : qui fait quoi, pour quand.
    #[serde(default)]
    pub actions: Vec<Action>,
    /// Documents liés : chemins relatifs au dossier des documents (tels que rendus par `docs_list`).
    #[serde(default)]
    pub documents: Vec<String>,
}

fn default_kind() -> String {
    "interne".into()
}

/// Libellé d'un type de réunion.
pub fn kind_label(kind: &str) -> &str {
    KINDS
        .iter()
        .find(|(id, _)| *id == kind)
        .map(|(_, label)| *label)
        .unwrap_or("Autre")
}

/* ---------- Validation ---------- */

fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn is_time(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5
        && b[2] == b':'
        && s[..2].parse::<u32>().is_ok_and(|h| h < 24)
        && s[3..].parse::<u32>().is_ok_and(|m| m < 60)
}

/// Fiche nettoyée (espaces, lignes vides, doublons) et vérifiée (titre, dates, heure, type).
pub fn validate(mut r: Reunion) -> Result<Reunion> {
    r.title = one_line(&r.title);
    if r.title.is_empty() {
        bail!("Donnez un titre à la réunion.");
    }
    if r.title.chars().count() > 150 {
        bail!("Titre trop long (150 caractères au plus).");
    }
    r.date = r.date.trim().to_string();
    if r.date.len() != 10 || !sprint::is_date(&r.date) {
        bail!("Date invalide : « {} » (attendu AAAA-MM-JJ).", r.date);
    }
    r.time = r.time.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    if let Some(t) = &r.time
        && !is_time(t)
    {
        bail!("Heure invalide : « {t} » (attendu HH:MM).");
    }
    r.duration = r.duration.filter(|d| *d > 0);
    if r.duration.is_some_and(|d| d > 24 * 60) {
        bail!("Durée invalide (24 h au plus).");
    }
    r.kind = r.kind.trim().to_lowercase();
    if r.kind.is_empty() {
        r.kind = default_kind();
    }
    if !KINDS.iter().any(|(id, _)| *id == r.kind) {
        let ids: Vec<&str> = KINDS.iter().map(|(id, _)| *id).collect();
        bail!("Type de réunion inconnu : « {} » ({}).", r.kind, ids.join(", "));
    }
    let mut seen = Vec::<String>::new();
    r.participants = r
        .participants
        .iter()
        .map(|p| one_line(p))
        .filter(|p| !p.is_empty() && p != "@")
        .filter(|p| {
            let key = p.to_lowercase();
            let new = !seen.contains(&key);
            seen.push(key);
            new
        })
        .collect();
    r.agenda = r.agenda.trim().to_string();
    r.notes = r.notes.trim().to_string();
    r.decisions = r
        .decisions
        .iter()
        .map(|d| one_line(d))
        .filter(|d| !d.is_empty())
        .collect();
    let mut actions = Vec::new();
    for a in r.actions {
        let text = one_line(&a.text);
        if text.is_empty() {
            continue;
        }
        let owner = a
            .owner
            .map(|o| one_line(&o))
            .filter(|o| !o.is_empty() && o != "@");
        let due = a.due.map(|d| d.trim().to_string()).filter(|d| !d.is_empty());
        if let Some(d) = &due
            && (d.len() != 10 || !sprint::is_date(d))
        {
            bail!("Échéance invalide pour « {text} » : « {d} » (attendu AAAA-MM-JJ).");
        }
        actions.push(Action {
            text,
            owner,
            due,
            done: a.done,
        });
    }
    r.actions = actions;
    let mut docs = Vec::<String>::new();
    for d in &r.documents {
        let d = crate::docs::clean_rel(d)?;
        if !docs.contains(&d) {
            docs.push(d);
        }
    }
    r.documents = docs;
    Ok(r)
}

/// Identifiant (nom du fichier sans `.md`) : `2026-12-14-point-client`.
pub fn base_id(r: &Reunion) -> String {
    let slug = crate::projet::slug(&r.title);
    if slug.is_empty() {
        format!("{}-reunion", r.date)
    } else {
        format!("{}-{slug}", r.date)
    }
}

/// Identifiant valide (nom de fichier sans extension, sans dossier).
pub fn clean_id(id: &str) -> Result<String> {
    let id = id.trim().trim_end_matches(".md");
    if id.is_empty() || id.contains(['/', '\\']) || id.starts_with('.') {
        bail!("Réunion invalide : « {id} ».");
    }
    crate::docs::clean_rel(id)
}

/* ---------- Markdown ---------- */

fn quote(s: &str) -> String {
    Value::String(s.to_string()).to_string()
}

fn list(items: &[String]) -> String {
    Value::Array(items.iter().map(|s| Value::String(s.clone())).collect()).to_string()
}

/// Texte libre : un titre `## ` du texte deviendrait une section ; il passe au niveau 3.
fn free_text(s: &str) -> String {
    s.lines()
        .map(|l| {
            if l.starts_with("## ") {
                format!("#{l}")
            } else {
                l.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Fichier Markdown de la réunion.
pub fn render(r: &Reunion) -> String {
    let mut out = String::from("---\n");
    out.push_str(&format!("titre: {}\n", quote(&r.title)));
    out.push_str(&format!("date: {}\n", quote(&r.date)));
    if let Some(t) = &r.time {
        out.push_str(&format!("heure: {}\n", quote(t)));
    }
    if let Some(d) = r.duration {
        out.push_str(&format!("duree: {d}\n"));
    }
    out.push_str(&format!("type: {}\n", quote(&r.kind)));
    out.push_str(&format!("participants: {}\n", list(&r.participants)));
    if !r.documents.is_empty() {
        out.push_str(&format!("documents: {}\n", list(&r.documents)));
    }
    out.push_str("---\n\n");
    out.push_str(&format!("# {}\n\n", r.title));
    out.push_str("## Ordre du jour\n\n");
    if !r.agenda.is_empty() {
        out.push_str(&free_text(&r.agenda));
        out.push_str("\n\n");
    }
    out.push_str("## Notes\n\n");
    if !r.notes.is_empty() {
        out.push_str(&free_text(&r.notes));
        out.push_str("\n\n");
    }
    out.push_str("## Décisions\n\n");
    for d in &r.decisions {
        out.push_str(&format!("- {d}\n"));
    }
    if !r.decisions.is_empty() {
        out.push('\n');
    }
    out.push_str("## Actions\n\n");
    for a in &r.actions {
        let mut line = format!("- [{}] ", if a.done { "x" } else { " " });
        if let Some(o) = &a.owner {
            line.push_str(&format!("**{o}** : "));
        }
        line.push_str(&a.text);
        if let Some(d) = &a.due {
            line.push_str(&format!(" — échéance {d}"));
        }
        out.push_str(&line);
        out.push('\n');
    }
    out
}

#[derive(PartialEq, Clone, Copy)]
enum Section {
    Head,
    Agenda,
    Notes,
    Decisions,
    Actions,
}

fn fold(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| match c {
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'à' | 'â' => 'a',
            'ô' => 'o',
            'î' | 'ï' => 'i',
            'û' | 'ù' => 'u',
            'ç' => 'c',
            c => c,
        })
        .collect()
}

fn section_of(title: &str) -> Option<Section> {
    let t = fold(title.trim());
    if t.starts_with("ordre du jour") || t == "agenda" {
        Some(Section::Agenda)
    } else if t.starts_with("notes") || t.starts_with("compte") || t.starts_with("deroule") {
        Some(Section::Notes)
    } else if t.starts_with("decision") {
        Some(Section::Decisions)
    } else if t.starts_with("action") {
        Some(Section::Actions)
    } else {
        None
    }
}

/// Élément de liste (`- `, `* `, `1. `) : son texte.
fn list_item(line: &str) -> Option<&str> {
    let t = line.trim_start();
    if let Some(rest) = t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")) {
        return Some(rest);
    }
    let digits = t.chars().take_while(char::is_ascii_digit).count();
    if digits > 0 {
        return t[digits..]
            .strip_prefix(". ")
            .or_else(|| t[digits..].strip_prefix(") "));
    }
    None
}

/// Ligne d'action : `[ ] **qui** : quoi — échéance AAAA-MM-JJ` (case, responsable et échéance
/// facultatifs).
fn parse_action(item: &str) -> Action {
    let mut rest = item.trim();
    let mut done = false;
    for (mark, d) in [("[ ]", false), ("[x]", true), ("[X]", true)] {
        if let Some(r) = rest.strip_prefix(mark) {
            done = d;
            rest = r.trim_start();
            break;
        }
    }
    let mut owner = None;
    if let Some(r) = rest.strip_prefix("**")
        && let Some(end) = r.find("**")
    {
        owner = Some(r[..end].trim().to_string()).filter(|o| !o.is_empty());
        rest = r[end + 2..].trim_start();
        rest = rest.strip_prefix(':').unwrap_or(rest).trim_start();
    }
    let mut text = rest.to_string();
    let mut due = None;
    if let Some(at) = fold(&text).rfind("echeance") {
        // `fold` garde le nombre de caractères : on repasse en indices d'octets.
        let char_at = fold(&text)[..at].chars().count();
        let byte_at = text
            .char_indices()
            .nth(char_at)
            .map(|(i, _)| i)
            .unwrap_or(text.len());
        let after = text[byte_at..].chars().skip("echeance".len()).collect::<String>();
        let after = after.trim_start_matches([' ', ':', '\u{a0}']);
        let date: String = after.chars().take(10).collect();
        if date.len() == 10 && sprint::is_date(&date) {
            due = Some(date);
            let before = text[..byte_at]
                .trim_end()
                .trim_end_matches(['—', '-', '–', '(', ',', ';'])
                .trim_end()
                .to_string();
            text = before;
        }
    }
    Action {
        text: one_line(&text),
        owner,
        due,
        done,
    }
}

fn front_value(raw: &str) -> Value {
    let raw = raw.trim();
    serde_json::from_str(raw).unwrap_or_else(|_| Value::String(raw.trim_matches(['"', '\'']).to_string()))
}

fn strings(v: &Value) -> Vec<String> {
    match v {
        Value::Array(a) => a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect(),
        Value::String(s) => s
            .split(',')
            .map(|x| x.trim().to_string())
            .filter(|x| !x.is_empty())
            .collect(),
        _ => Vec::new(),
    }
}

/// Lit un fichier de réunion (`id` : nom du fichier, pour la date et le titre s'ils manquent).
/// Tolérant : un fichier écrit à la main garde ce qu'il a de lisible.
pub fn parse(id: &str, text: &str) -> Reunion {
    let mut r = Reunion {
        kind: default_kind(),
        ..Reunion::default()
    };
    let text = text.replace("\r\n", "\n");
    let mut body: &str = &text;
    if let Some(rest) = text.strip_prefix("---\n")
        && let Some(end) = rest.find("\n---")
    {
        for line in rest[..end].lines() {
            let Some((key, value)) = line.split_once(':') else {
                continue;
            };
            let value = front_value(value);
            match fold(key.trim()).as_str() {
                "titre" | "title" => r.title = value.as_str().unwrap_or_default().to_string(),
                "date" => {
                    r.date = value
                        .as_str()
                        .map(str::to_string)
                        .unwrap_or_else(|| value.to_string())
                }
                "heure" | "time" => r.time = value.as_str().map(str::to_string),
                "duree" | "duration" => r.duration = value.as_u64().map(|d| d as u32),
                "type" | "kind" => r.kind = value.as_str().unwrap_or("interne").to_string(),
                "participants" => r.participants = strings(&value),
                "documents" => r.documents = strings(&value),
                _ => {}
            }
        }
        let after = &rest[end + 4..];
        body = after.strip_prefix('\n').unwrap_or(after);
    }
    let mut section = Section::Head;
    let (mut agenda, mut notes, mut head) = (Vec::new(), Vec::new(), Vec::new());
    for line in body.lines() {
        if let Some(title) = line.strip_prefix("## ") {
            match section_of(title) {
                Some(s) => section = s,
                None => {
                    // Section inconnue : gardée dans les notes, avec son titre.
                    section = Section::Notes;
                    notes.push(format!("### {}", title.trim()));
                }
            }
            continue;
        }
        match section {
            Section::Head => {
                if let Some(t) = line.strip_prefix("# ") {
                    if r.title.is_empty() {
                        r.title = t.trim().to_string();
                    }
                } else {
                    head.push(line.to_string());
                }
            }
            Section::Agenda => agenda.push(line.to_string()),
            Section::Notes => notes.push(line.to_string()),
            Section::Decisions => {
                if let Some(item) = list_item(line) {
                    r.decisions.push(one_line(item));
                } else if !line.trim().is_empty() {
                    match r.decisions.last_mut() {
                        Some(last) if line.starts_with([' ', '\t']) => {
                            *last = one_line(&format!("{last} {line}"))
                        }
                        _ => r.decisions.push(one_line(line)),
                    }
                }
            }
            Section::Actions => {
                if let Some(item) = list_item(line) {
                    r.actions.push(parse_action(item));
                } else if !line.trim().is_empty() {
                    r.actions.push(parse_action(line));
                }
            }
        }
    }
    let head = head.join("\n").trim().to_string();
    let mut notes = notes.join("\n").trim().to_string();
    if !head.is_empty() {
        notes = if notes.is_empty() {
            head
        } else {
            format!("{head}\n\n{notes}")
        };
    }
    r.agenda = agenda.join("\n").trim().to_string();
    r.notes = notes;
    r.actions.retain(|a| !a.text.is_empty());
    if r.date.is_empty() || !sprint::is_date(&r.date) {
        r.date = id.chars().take(10).collect();
    }
    if r.title.is_empty() {
        r.title = id.get(11..).unwrap_or(id).replace('-', " ");
    }
    r
}

/// Fiche remplie : notes, décisions ou actions saisies.
pub fn written(r: &Reunion) -> bool {
    !r.notes.trim().is_empty() || !r.decisions.is_empty() || !r.actions.is_empty()
}

/// Clé de tri chronologique (jour puis heure).
pub fn sort_key(r: &Reunion) -> String {
    format!("{} {}", r.date, r.time.as_deref().unwrap_or("99:99"))
}

/// Personne (`@login` ou nom) qui correspond à `wanted` (sans casse, `@` facultatif).
pub fn same_person(a: &str, wanted: &str) -> bool {
    let norm = |s: &str| s.trim().trim_start_matches('@').to_lowercase();
    !wanted.trim().is_empty() && norm(a) == norm(wanted)
}

/// Texte de la réunion pour une recherche (sans casse).
pub fn haystack(r: &Reunion) -> String {
    let mut s = format!(
        "{} {} {} {}",
        r.title,
        r.agenda,
        r.notes,
        r.participants.join(" ")
    );
    for d in &r.decisions {
        s.push(' ');
        s.push_str(d);
    }
    for a in &r.actions {
        s.push_str(&format!(" {} {}", a.text, a.owner.as_deref().unwrap_or("")));
    }
    s.to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Reunion {
        Reunion {
            title: "Point client : cadrage".into(),
            date: "2026-12-14".into(),
            time: Some("14:00".into()),
            duration: Some(60),
            kind: "client".into(),
            participants: vec!["@octocat".into(), "Mme Dupont (client)".into()],
            agenda: "1. Périmètre\n2. Planning".into(),
            notes: "Le client veut une démo en janvier.\n\n## Détail\nRAS".into(),
            decisions: vec!["On garde PostgreSQL.".into()],
            actions: vec![
                Action {
                    text: "Envoyer le devis".into(),
                    owner: Some("@octocat".into()),
                    due: Some("2026-12-20".into()),
                    done: false,
                },
                Action {
                    text: "Valider les maquettes".into(),
                    owner: None,
                    due: None,
                    done: true,
                },
            ],
            documents: vec!["Sujet et cahier des charges/cdc.pdf".into()],
        }
    }

    #[test]
    fn round_trips_through_markdown() {
        let r = validate(sample()).unwrap();
        let md = render(&r);
        assert!(
            md.contains("- [ ] **@octocat** : Envoyer le devis — échéance 2026-12-20"),
            "{md}"
        );
        assert!(md.contains("- [x] Valider les maquettes"), "{md}");
        // Un titre de niveau 2 des notes passe au niveau 3 (sinon il deviendrait une section).
        assert!(md.contains("### Détail"), "{md}");
        let back = parse(&base_id(&r), &md);
        let mut expected = r.clone();
        expected.notes = "Le client veut une démo en janvier.\n\n### Détail\nRAS".into();
        assert_eq!(back, expected);
        assert_eq!(base_id(&r), "2026-12-14-point-client-cadrage");
    }

    #[test]
    fn reads_hand_written_files() {
        let md = "# Réunion de lancement\r\n\r\nIntro libre.\r\n\r\n## Décisions\r\n* Sprint de 2 semaines\r\n  le lundi\r\n\r\n## Actions\r\n- [X] **Paul** envoyer le planning (échéance : 2026-12-18)\r\n- Relancer le client\r\n\r\n## Divers\r\nÀ voir.\r\n";
        let r = parse("2026-12-10-lancement", md);
        assert_eq!(r.title, "Réunion de lancement");
        assert_eq!(r.date, "2026-12-10");
        assert_eq!(r.kind, "interne");
        assert_eq!(r.decisions, vec!["Sprint de 2 semaines le lundi"]);
        assert_eq!(
            r.actions[0],
            Action {
                text: "envoyer le planning".into(),
                owner: Some("Paul".into()),
                due: Some("2026-12-18".into()),
                done: true
            }
        );
        assert_eq!(r.actions[1].text, "Relancer le client");
        assert!(!r.actions[1].done);
        assert_eq!(r.notes, "Intro libre.\n\n### Divers\nÀ voir.");
        assert!(written(&r));
    }

    #[test]
    fn validates_fields() {
        let mut r = sample();
        r.title = "  ".into();
        assert!(validate(r).is_err());
        let mut r = sample();
        r.date = "14/12/2026".into();
        assert!(validate(r).unwrap_err().to_string().contains("Date invalide"));
        let mut r = sample();
        r.time = Some("25:00".into());
        assert!(validate(r).is_err());
        let mut r = sample();
        r.kind = "apero".into();
        assert!(
            validate(r)
                .unwrap_err()
                .to_string()
                .contains("Type de réunion inconnu")
        );
        let mut r = sample();
        r.actions[0].due = Some("demain".into());
        assert!(validate(r).is_err());
        let mut r = sample();
        r.participants = vec!["@octocat".into(), "@OctoCat".into(), " ".into()];
        r.actions.push(Action {
            text: "  ".into(),
            ..Action::default()
        });
        let r = validate(r).unwrap();
        assert_eq!(r.participants, vec!["@octocat"]);
        assert_eq!(r.actions.len(), 2);
        assert!(clean_id("../x").is_err());
        assert_eq!(clean_id("2026-12-14-a.md").unwrap(), "2026-12-14-a");
    }

    #[test]
    fn matches_people() {
        assert!(same_person("@Octocat", "octocat"));
        assert!(same_person("Mme Dupont", "mme dupont"));
        assert!(!same_person("Paul", ""));
    }
}
