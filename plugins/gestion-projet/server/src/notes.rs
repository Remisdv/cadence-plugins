//! Bloc-notes du projet : idées, brouillons, pense-bêtes de l'équipe, en Markdown libre. Un seul
//! fichier JSON dans le dépôt, à côté des documents (`<documents_dir>/Notes/notes.json`), et un
//! `NOTES.md` généré, lisible sur GitHub. Commit direct sur la branche par défaut, une note à la
//! fois : une note modifiée ailleurs entre-temps est refusée (`updated_at` attendu).

use anyhow::{Context, Result, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

pub const FOLDER: &str = "Notes";
pub const JSON_FILE: &str = "notes.json";
pub const MD_FILE: &str = "NOTES.md";
pub const VERSION: u32 = 1;
const MAX_NOTES: usize = 2000;
const MAX_BODY: usize = 200_000;

pub fn json_path(root: &str) -> String {
    format!("{root}/{FOLDER}/{JSON_FILE}")
}

pub fn md_path(root: &str) -> String {
    format!("{root}/{FOLDER}/{MD_FILE}")
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Notes {
    #[serde(default = "version")]
    pub version: u32,
    #[serde(default)]
    pub notes: Vec<Note>,
}

fn version() -> u32 {
    VERSION
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Note {
    /// Identifiant stable (`n-…`).
    pub id: String,
    /// Titre (peut être vide : la première ligne du texte en tient lieu).
    #[serde(default)]
    pub title: String,
    /// Texte libre en Markdown.
    #[serde(default)]
    pub body: String,
    /// Auteur : `@login` d'un membre, ou « IA (@login) ».
    #[serde(default)]
    pub author: String,
    /// Création et dernière modification (RFC 3339, UTC).
    pub created_at: String,
    pub updated_at: String,
    /// Épinglée en haut de la liste.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
    /// Étiquettes libres (« idée », « client », « à creuser »).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
}

/// Titre affiché : le titre, sinon la première ligne non vide du texte (sans `#`), sinon « Sans titre ».
pub fn display_title(n: &Note) -> String {
    if !n.title.trim().is_empty() {
        return n.title.trim().to_string();
    }
    n.body
        .lines()
        .map(|l| l.trim().trim_start_matches('#').trim())
        .find(|l| !l.is_empty())
        .map(|l| l.chars().take(80).collect())
        .unwrap_or_else(|| "Sans titre".into())
}

/// Nettoie le document : titres sur une ligne, étiquettes sans doublon, ordre d'affichage
/// (épinglées, puis les plus récentes). Idempotent.
pub fn normalize(d: &mut Notes) {
    d.version = VERSION;
    for n in &mut d.notes {
        n.id = n.id.trim().to_string();
        n.title = n.title.split_whitespace().collect::<Vec<_>>().join(" ");
        n.body = n.body.trim_end().to_string();
        n.author = n.author.trim().to_string();
        let mut seen = std::collections::HashSet::new();
        n.tags = n
            .tags
            .iter()
            .map(|t| t.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase())
            .filter(|t| !t.is_empty() && seen.insert(t.clone()))
            .collect();
    }
    d.notes.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });
}

pub fn validate(d: &Notes) -> Result<()> {
    if d.notes.len() > MAX_NOTES {
        bail!("Trop de notes ({} ; {MAX_NOTES} au plus).", d.notes.len());
    }
    let mut ids = std::collections::HashSet::new();
    for n in &d.notes {
        if n.id.is_empty() || !ids.insert(n.id.as_str()) {
            bail!("Identifiant de note vide ou en double : « {} ».", n.id);
        }
        if n.body.len() > MAX_BODY {
            bail!(
                "La note « {} » est trop longue ({} caractères au plus).",
                display_title(n),
                MAX_BODY
            );
        }
    }
    Ok(())
}

/// Nouvel identifiant, unique parmi les notes (`n-` puis l'horodatage compact).
pub fn new_id(d: &Notes, now: &str) -> String {
    let stamp: String = now.chars().filter(|c| c.is_ascii_digit()).collect();
    let base = format!("n-{stamp}");
    let mut id = base.clone();
    for k in 2.. {
        if !d.notes.iter().any(|n| n.id == id) {
            break;
        }
        id = format!("{base}-{k}");
    }
    id
}

pub fn parse(json: &str) -> Result<Notes> {
    let mut d: Notes = serde_json::from_str(json).context("Notes/notes.json illisible")?;
    normalize(&mut d);
    Ok(d)
}

pub fn to_json(d: &Notes) -> String {
    let mut out = serde_json::to_string_pretty(d).unwrap_or_else(|_| "{}".into());
    out.push('\n');
    out
}

/// NOTES.md : les notes, épinglées d'abord, avec auteur et date.
pub fn render_markdown(d: &Notes) -> String {
    let mut md = format!(
        "# Bloc-notes\n\n> Généré par Cadence depuis `{FOLDER}/{JSON_FILE}` : ne pas modifier à la main.\n\n"
    );
    if d.notes.is_empty() {
        md.push_str("_Aucune note._\n");
        return md;
    }
    for n in &d.notes {
        md.push_str(&format!(
            "## {}{}\n\n_{}{} · {}_\n\n",
            if n.pinned { "📌 " } else { "" },
            display_title(n),
            if n.author.is_empty() { "?" } else { &n.author },
            if n.tags.is_empty() {
                String::new()
            } else {
                format!(" · {}", n.tags.join(", "))
            },
            n.updated_at.get(..10).unwrap_or(&n.updated_at),
        ));
        if !n.body.trim().is_empty() {
            md.push_str(n.body.trim());
            md.push_str("\n\n");
        }
    }
    md
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(id: &str, updated: &str, pinned: bool) -> Note {
        Note {
            id: id.into(),
            title: String::new(),
            body: format!("# Idée {id}\n\nTexte."),
            author: "@remi".into(),
            created_at: updated.into(),
            updated_at: updated.into(),
            pinned,
            tags: vec![" Idée ".into(), "idée".into(), "Client".into()],
        }
    }

    #[test]
    fn orders_titles_and_renders() {
        let mut d = Notes {
            version: 1,
            notes: vec![
                note("a", "2026-12-01T10:00:00Z", false),
                note("b", "2026-12-03T10:00:00Z", false),
                note("c", "2026-11-01T10:00:00Z", true),
            ],
        };
        normalize(&mut d);
        assert_eq!(
            d.notes.iter().map(|n| n.id.as_str()).collect::<Vec<_>>(),
            ["c", "b", "a"]
        );
        assert_eq!(d.notes[0].tags, ["idée", "client"]);
        assert_eq!(display_title(&d.notes[0]), "Idée c");
        validate(&d).unwrap();
        let md = render_markdown(&d);
        assert!(md.contains("## 📌 Idée c"), "{md}");
        assert!(md.contains("_@remi · idée, client · 2026-11-01_"), "{md}");
        assert_eq!(parse(&to_json(&d)).unwrap(), d);
        assert_eq!(new_id(&d, "2026-12-18T15:00:00Z"), "n-20261218150000");
        d.notes[1].id = "c".into();
        assert!(validate(&d).unwrap_err().to_string().contains("double"));
    }
}
