//! Backlog du projet : des **éléments** (user stories précises) entre les fonctionnalités de
//! l'architecture fonctionnelle et les issues GitHub. Une fonctionnalité (« Gérer le catalogue »)
//! se détaille en éléments (« Un admin doit avoir accès à la page Catalogue »), et chaque élément
//! se découpe en une ou plusieurs issues (« Création du rôle admin », « Contrôle d'accès à la
//! page »).
//!
//! Un élément est rattaché à une fonctionnalité en général, mais pas forcément (socle, dette
//! technique, demande hors maquette). Son état est choisi à la main tant qu'il n'a pas d'issue
//! (`a-affiner`, `pret`) ; ensuite l'écran le déduit de ses issues (découpé, en cours, fait).
//! L'ordre des éléments est l'ordre du backlog (le plus prioritaire d'abord).
//!
//! Le document vit sur la branche par défaut, à côté de l'architecture fonctionnelle :
//! `architecture/backlog.json` (source) et `architecture/BACKLOG.md` (généré, lisible sur GitHub).
//! Les écritures vérifient le `sha` du JSON (modifié entre-temps : refus).

use std::collections::{BTreeMap, HashSet};

use anyhow::{Context, Result, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::fonctionnel::{self, Fonctionnel, Priority, cell, check_id, clean_list, one_line};

/// Source, relative à `fonctionnel::DIR`.
pub const JSON_FILE: &str = "backlog.json";
/// Version lisible, relative à `fonctionnel::DIR`.
pub const MD_FILE: &str = "BACKLOG.md";
pub const VERSION: u32 = 1;
const MAX_ITEMS: usize = 1000;

/// États choisis à la main (avant le découpage en issues) : identifiant, libellé.
pub const STATES: [(&str, &str); 2] = [("a-affiner", "À affiner"), ("pret", "Prêt")];

pub fn json_path() -> String {
    format!("{}/{JSON_FILE}", fonctionnel::DIR)
}

pub fn md_path() -> String {
    format!("{}/{MD_FILE}", fonctionnel::DIR)
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Backlog {
    /// Version du format (1).
    #[serde(default = "version")]
    pub version: u32,
    /// Éléments, dans l'ordre du backlog (le plus prioritaire d'abord).
    #[serde(default)]
    pub items: Vec<Item>,
}

fn version() -> u32 {
    VERSION
}

/// État choisi à la main tant que l'élément n'a pas d'issue.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
pub enum ItemState {
    /// À préciser avant de le découper (critères, périmètre).
    #[default]
    #[serde(rename = "a-affiner")]
    AAffiner,
    /// Clair et prêt à être découpé en issues.
    #[serde(rename = "pret")]
    Pret,
}

impl ItemState {
    pub fn label(self) -> &'static str {
        match self {
            ItemState::AAffiner => STATES[0].1,
            ItemState::Pret => STATES[1].1,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Item {
    /// Identifiant court, unique (`bl-admin-acces-catalogue`).
    pub id: String,
    /// L'exigence précise, en une phrase (« Un admin doit avoir accès à la page Catalogue »).
    pub title: String,
    /// Fonctionnalité de l'architecture fonctionnelle détaillée (`id`) ; absente : élément libre
    /// (socle, dette technique, demande hors maquette).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub feature: Option<String>,
    /// Rôle concerné (`id` des rôles de l'architecture fonctionnelle), s'il y en a un.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    /// Précisions en markdown : contexte, règles, cas limites, questions ouvertes.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub details: String,
    /// Critères d'acceptation courts (une ligne chacun).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub criteria: Vec<String>,
    /// Priorité MoSCoW : `must`, `should` (défaut), `could` ou `wont`.
    #[serde(default)]
    pub priority: Priority,
    /// État choisi à la main tant qu'il n'y a pas d'issue : `a-affiner` (défaut) ou `pret`.
    #[serde(default)]
    pub state: ItemState,
    /// Issues GitHub qui réalisent l'élément (numéros) : son découpage.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub issues: Vec<u32>,
}

/// Nettoie le document (espaces, doublons, issues triées). Idempotent.
pub fn normalize(b: &mut Backlog) {
    b.version = VERSION;
    for x in &mut b.items {
        x.id = x.id.trim().to_string();
        x.title = one_line(&x.title);
        for opt in [&mut x.feature, &mut x.role] {
            *opt = opt.take().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        }
        x.details = x.details.trim().to_string();
        x.criteria = clean_list(&x.criteria);
        x.issues.retain(|n| *n > 0);
        x.issues.sort_unstable();
        x.issues.dedup();
    }
}

/// Vérifie le document (après `normalize`). Avec l'architecture fonctionnelle, vérifie aussi
/// que les fonctionnalités et les rôles cités existent.
pub fn validate(b: &Backlog, f: Option<&Fonctionnel>) -> Result<()> {
    if b.items.len() > MAX_ITEMS {
        bail!("Trop d'éléments ({} ; {MAX_ITEMS} au plus).", b.items.len());
    }
    let features: Option<HashSet<&str>> = f.map(|f| {
        f.blocks
            .iter()
            .flat_map(|bl| bl.features.iter())
            .map(|x| x.id.as_str())
            .collect()
    });
    let roles: Option<HashSet<&str>> = f.map(|f| f.roles.iter().map(|r| r.id.as_str()).collect());
    let mut ids = HashSet::new();
    for x in &b.items {
        check_id("élément", &x.id)?;
        if !ids.insert(x.id.as_str()) {
            bail!("Élément en double : « {} ».", x.id);
        }
        if x.title.is_empty() {
            bail!("L'élément « {} » n'a pas de titre.", x.id);
        }
        if let (Some(feature), Some(known)) = (&x.feature, &features)
            && !known.contains(feature.as_str())
        {
            bail!(
                "Élément « {} » : fonctionnalité inconnue « {feature} » (fonctionnel_get donne la liste ; laisser `feature` absent pour un élément libre).",
                x.title
            );
        }
        if let (Some(role), Some(known)) = (&x.role, &roles)
            && !known.contains(role.as_str())
        {
            bail!("Élément « {} » : rôle inconnu « {role} ».", x.title);
        }
    }
    Ok(())
}

/// Lit `backlog.json`.
pub fn parse(json: &str) -> Result<Backlog> {
    let mut b: Backlog = serde_json::from_str(json).context("architecture/backlog.json illisible")?;
    normalize(&mut b);
    Ok(b)
}

/// JSON écrit dans le dépôt (indenté, stable).
pub fn to_json(b: &Backlog) -> String {
    let mut out = serde_json::to_string_pretty(b).unwrap_or_else(|_| "{}".into());
    out.push('\n');
    out
}

/// Tous les numéros d'issues liés (triés, sans doublon).
pub fn linked_issues(b: &Backlog) -> Vec<u32> {
    let mut all: Vec<u32> = b.items.iter().flat_map(|x| x.issues.iter().copied()).collect();
    all.sort_unstable();
    all.dedup();
    all
}

/// Nombre d'éléments par fonctionnalité (ceux qui en ont une).
pub fn count_by_feature(b: &Backlog) -> BTreeMap<String, usize> {
    let mut out = BTreeMap::new();
    for f in b.items.iter().filter_map(|x| x.feature.clone()) {
        *out.entry(f).or_insert(0) += 1;
    }
    out
}

/// Compteurs (vue d'ensemble pour l'IA et l'écran).
pub fn stats(b: &Backlog) -> serde_json::Value {
    let split = b.items.iter().filter(|x| !x.issues.is_empty()).count();
    let ready = b
        .items
        .iter()
        .filter(|x| x.issues.is_empty() && x.state == ItemState::Pret)
        .count();
    serde_json::json!({
        "items": b.items.len(),
        "a_affiner": b.items.len() - split - ready,
        "prets": ready,
        "decoupes": split,
        "libres": b.items.iter().filter(|x| x.feature.is_none()).count(),
        "issues": linked_issues(b).len(),
    })
}

/// BACKLOG.md : éléments rangés par bloc et fonctionnalité, dans l'ordre du backlog.
pub fn render_markdown(b: &Backlog, f: Option<&Fonctionnel>, repo: &str) -> String {
    let mut md = format!(
        "# Backlog — {repo}\n\n> Généré par Cadence depuis `{}` : ne pas modifier à la main.\n\n",
        json_path()
    );
    if b.items.is_empty() {
        md.push_str("_Backlog vide._\n");
        return md;
    }
    let feature_of = |id: &str| {
        f.and_then(|f| {
            f.blocks.iter().find_map(|bl| {
                bl.features
                    .iter()
                    .find(|x| x.id == id)
                    .map(|x| (bl.name.as_str(), x.title.as_str()))
            })
        })
    };
    // Groupes dans l'ordre de première apparition.
    let mut groups: Vec<(Option<&str>, Vec<&Item>)> = Vec::new();
    for x in &b.items {
        let key = x.feature.as_deref();
        match groups.iter_mut().find(|(k, _)| *k == key) {
            Some((_, list)) => list.push(x),
            None => groups.push((key, vec![x])),
        }
    }
    groups.sort_by_key(|(k, _)| k.is_none());
    for (key, items) in groups {
        let heading = match key {
            Some(id) => match feature_of(id) {
                Some((block, title)) => format!("{block} › {title}"),
                None => format!("Fonctionnalité `{id}`"),
            },
            None => "Sans fonctionnalité".into(),
        };
        md.push_str(&format!(
            "## {heading}\n\n| Élément | Priorité | État | Critères | Issues |\n| --- | --- | --- | --- | --- |\n"
        ));
        for x in items {
            let issues: Vec<String> = x.issues.iter().map(|n| format!("#{n}")).collect();
            md.push_str(&format!(
                "| **{}** (`{}`) | {} | {} | {} | {} |\n",
                cell(&x.title),
                x.id,
                x.priority.label(),
                if x.issues.is_empty() {
                    x.state.label()
                } else {
                    "Découpé"
                },
                if x.criteria.is_empty() {
                    "—".into()
                } else {
                    x.criteria
                        .iter()
                        .map(|c| cell(c))
                        .collect::<Vec<_>>()
                        .join("<br>")
                },
                if issues.is_empty() {
                    "—".into()
                } else {
                    issues.join(", ")
                }
            ));
        }
        md.push('\n');
    }
    md
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fonctionnel::{Block, Feature, Role};

    fn fonctionnel() -> Fonctionnel {
        Fonctionnel {
            roles: vec![Role {
                id: "admin".into(),
                name: "Administrateur".into(),
                description: String::new(),
            }],
            blocks: vec![Block {
                id: "bo".into(),
                name: "Back-office".into(),
                features: vec![Feature {
                    id: "bo-catalogue".into(),
                    title: "Gérer le catalogue".into(),
                    ..Feature::default()
                }],
                ..Block::default()
            }],
            ..Fonctionnel::default()
        }
    }

    fn backlog() -> Backlog {
        Backlog {
            version: 1,
            items: vec![
                Item {
                    id: "bl-admin-acces".into(),
                    title: "  Un admin doit avoir accès à la page Catalogue ".into(),
                    feature: Some("bo-catalogue".into()),
                    role: Some("admin".into()),
                    criteria: vec!["Un client reçoit 403".into(), " ".into()],
                    issues: vec![12, 11, 12],
                    ..Item::default()
                },
                Item {
                    id: "bl-socle".into(),
                    title: "Journaliser les accès refusés".into(),
                    state: ItemState::Pret,
                    feature: Some(" ".into()),
                    ..Item::default()
                },
            ],
        }
    }

    #[test]
    fn normalizes_and_validates() {
        let mut b = backlog();
        normalize(&mut b);
        assert_eq!(b.items[0].title, "Un admin doit avoir accès à la page Catalogue");
        assert_eq!(b.items[0].issues, vec![11, 12]);
        assert_eq!(b.items[0].criteria, vec!["Un client reçoit 403"]);
        assert_eq!(b.items[1].feature, None);
        validate(&b, Some(&fonctionnel())).unwrap();
        validate(&b, None).unwrap();

        let bad = |f: &dyn Fn(&mut Backlog), want: &str| {
            let mut b = backlog();
            normalize(&mut b);
            f(&mut b);
            let e = validate(&b, Some(&fonctionnel())).unwrap_err().to_string();
            assert!(e.contains(want), "{e}");
        };
        bad(&|b| b.items[1].id = "bl-admin-acces".into(), "en double");
        bad(
            &|b| b.items[0].feature = Some("rien".into()),
            "fonctionnalité inconnue",
        );
        bad(&|b| b.items[0].role = Some("client".into()), "rôle inconnu");
        bad(&|b| b.items[0].title.clear(), "pas de titre");
        bad(&|b| b.items[0].id = "Avec Espace".into(), "invalide");
    }

    #[test]
    fn round_trips_and_renders() {
        let mut b = backlog();
        normalize(&mut b);
        let json = to_json(&b);
        assert!(json.contains(r#""state": "a-affiner""#), "{json}");
        assert!(json.contains(r#""state": "pret""#), "{json}");
        assert_eq!(parse(&json).unwrap(), b);
        let md = render_markdown(&b, Some(&fonctionnel()), "me/app");
        assert!(md.contains("## Back-office › Gérer le catalogue"), "{md}");
        assert!(md.contains("## Sans fonctionnalité"), "{md}");
        assert!(md.contains("#11, #12"), "{md}");
        assert_eq!(count_by_feature(&b)["bo-catalogue"], 1);
        assert_eq!(stats(&b)["decoupes"], 1);
        assert_eq!(stats(&b)["prets"], 1);
    }
}
