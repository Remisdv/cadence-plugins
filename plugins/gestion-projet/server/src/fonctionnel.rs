//! Architecture fonctionnelle du projet (recueil du besoin) : de gros **blocs fonctionnels**
//! (« Front espace client », « Back-office », « API », « Stockage des données »…) posés sur une
//! carte et reliés par des **flux** (libellé, sens, données transportées). On entre dans un bloc
//! pour détailler :
//!
//! - ses **pages**, sous-catégories qui rangent ses fonctionnalités : des écrans (rôles qui y
//!   accèdent, navigation vers d'autres écrans, maquette : identifiant d'un artefact design, voir
//!   `crate::artefacts`), ou des parties sans interface (`kind` : `backend`, `donnees`) ;
//! - ses **fonctionnalités**, façon user stories (« En tant que <rôle>, je veux… afin de… »),
//!   priorité MoSCoW, critères d'acceptation, pages où elles vivent, droits par rôle (matrice
//!   rôles × fonctionnalités : aucun, lecture, écriture) et issues GitHub qui les réalisent ;
//! - ses **données** : entités manipulées (nom et champs principaux).
//!
//! Les **rôles** (client, admin, opérateur…) sont définis au niveau du projet. Un bloc peut
//! pointer vers un ou plusieurs services de l'architecture technique (`architecture.json`).
//!
//! Le document vit dans le dépôt, sur la branche par défaut (document de recueil vivant, sans PR,
//! comme les Documents et les Réunions) : `architecture/fonctionnel.json` (source) et
//! `architecture/FONCTIONNEL.md` (généré, lisible sur GitHub, schéma Mermaid). Les écritures
//! vérifient le `sha` du JSON (modifié entre-temps : refus).

use std::collections::{BTreeMap, HashSet};

use anyhow::{Context, Result, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Dossier des fichiers, à la racine du dépôt (le même que l'architecture technique).
pub const DIR: &str = "architecture";
/// Source, relative à `DIR`.
pub const JSON_FILE: &str = "fonctionnel.json";
/// Version lisible, relative à `DIR`.
pub const MD_FILE: &str = "FONCTIONNEL.md";
/// Version courante du format.
pub const VERSION: u32 = 1;

const MAX_BLOCKS: usize = 80;
const MAX_ITEMS: usize = 400;

/// Priorités MoSCoW : identifiant enregistré, libellé.
pub const PRIORITIES: [(&str, &str); 4] = [
    ("must", "Indispensable (must)"),
    ("should", "Important (should)"),
    ("could", "Souhaitable (could)"),
    ("wont", "Pas maintenant (won't)"),
];

/// Niveaux d'accès d'un rôle à une fonctionnalité (absent : aucun).
pub const ACCESS_LEVELS: [(&str, &str); 2] = [("lecture", "Lecture"), ("ecriture", "Écriture")];

pub fn json_path() -> String {
    format!("{DIR}/{JSON_FILE}")
}

pub fn md_path() -> String {
    format!("{DIR}/{MD_FILE}")
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Fonctionnel {
    /// Version du format (1).
    #[serde(default = "version")]
    pub version: u32,
    /// Rôles (profils d'utilisateurs) du projet : client, administrateur, opérateur…
    #[serde(default)]
    pub roles: Vec<Role>,
    /// Blocs fonctionnels posés sur la carte.
    #[serde(default)]
    pub blocks: Vec<Block>,
    /// Flux entre blocs (liens de la carte).
    #[serde(default)]
    pub flows: Vec<Flow>,
}

fn version() -> u32 {
    VERSION
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Role {
    /// Identifiant court (`client`, `admin`, `operateur`).
    pub id: String,
    /// Nom affiché (« Client », « Administrateur »).
    pub name: String,
    /// Qui c'est, ce qu'il fait (une phrase).
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Block {
    /// Identifiant court (`espace-client`, `back-office`, `api`).
    pub id: String,
    /// Nom (« Front espace client »).
    pub name: String,
    /// Rôle du bloc en une ou deux phrases.
    #[serde(default)]
    pub description: String,
    /// Couleur du bloc (`#rrggbb`), choisie par l'utilisateur ; absente : couleur par défaut.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// Services de l'architecture technique qui réalisent le bloc (`id` des cartes de
    /// `architecture_get`).
    #[serde(default)]
    pub services: Vec<String>,
    /// Maquette du bloc : `id` d'un artefact design, une app HTML cliquable qui réunit ses écrans
    /// (un écran dessiné y renvoie par sa `maquette`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub maquette: Option<String>,
    /// Position sur la carte (pixels, coin haut gauche).
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    /// Pages du bloc : écrans, traitements back-end et données (sous-catégories).
    #[serde(default)]
    pub pages: Vec<Page>,
    /// Fonctionnalités (user stories) du bloc.
    #[serde(default)]
    pub features: Vec<Feature>,
    /// Entités de données manipulées par le bloc.
    #[serde(default)]
    pub entities: Vec<Entity>,
}

/// Type d'une page : écran (interface) ou partie sans interface.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum PageKind {
    /// Écran de l'interface : rôles, navigation, maquette.
    #[default]
    Ecran,
    /// Traitement back-end sans interface (API, tâche planifiée, règle métier).
    Backend,
    /// Stockage ou mise en forme de données, sans interface.
    Donnees,
}

impl PageKind {
    pub fn is_ecran(&self) -> bool {
        *self == PageKind::Ecran
    }

    pub fn label(self) -> &'static str {
        match self {
            PageKind::Ecran => "Écran",
            PageKind::Backend => "Back-end",
            PageKind::Donnees => "Données",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Page {
    /// Identifiant unique dans tout le document (`ec-accueil`, `bo-commandes`).
    pub id: String,
    /// Nom de la page (« Tableau de bord », « Import EDI nocturne »).
    pub name: String,
    /// `ecran` (défaut), `backend` ou `donnees` : seuls les écrans ont rôles, navigation et
    /// maquette.
    #[serde(default, skip_serializing_if = "PageKind::is_ecran")]
    pub kind: PageKind,
    /// Ce qu'on y voit et ce qu'on y fait.
    #[serde(default)]
    pub description: String,
    /// Rôles qui accèdent à la page (`id` de `roles`).
    #[serde(default)]
    pub roles: Vec<String>,
    /// Navigation : écrans atteints depuis celui-ci (`id` de pages, de n'importe quel bloc).
    #[serde(default)]
    pub links: Vec<String>,
    /// Maquette de l'écran : `id` de l'artefact design où il est dessiné, en principe la maquette
    /// de son bloc (ancienne maquette d'un seul écran sinon).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub maquette: Option<String>,
}

/// Priorité MoSCoW.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Priority {
    /// Indispensable.
    Must,
    /// Important.
    #[default]
    Should,
    /// Souhaitable.
    Could,
    /// Pas maintenant (won't have this time).
    Wont,
}

impl Priority {
    pub fn id(self) -> &'static str {
        match self {
            Priority::Must => "must",
            Priority::Should => "should",
            Priority::Could => "could",
            Priority::Wont => "wont",
        }
    }

    pub fn label(self) -> &'static str {
        PRIORITIES
            .iter()
            .find(|(id, _)| *id == self.id())
            .map(|(_, l)| *l)
            .unwrap_or("")
    }
}

/// Droit d'un rôle sur une fonctionnalité (absent de `access` : aucun).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Access {
    /// Consulter.
    Lecture,
    /// Consulter et agir (créer, modifier, valider…).
    Ecriture,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Feature {
    /// Identifiant unique dans tout le document (`ec-suivi-commande`).
    pub id: String,
    /// Titre court (« Suivre une commande »).
    pub title: String,
    /// « En tant que » : rôle (`id` de `roles`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    /// « je veux… » (sans « je veux »).
    #[serde(default)]
    pub want: String,
    /// « afin de… » (sans « afin de »).
    #[serde(default)]
    pub benefit: String,
    /// Priorité MoSCoW : `must`, `should`, `could` ou `wont`.
    #[serde(default)]
    pub priority: Priority,
    /// Critères d'acceptation courts (une ligne chacun).
    #[serde(default)]
    pub criteria: Vec<String>,
    /// Pages où vit la fonctionnalité (`id` de pages).
    #[serde(default)]
    pub pages: Vec<String>,
    /// Matrice des droits : rôle → `lecture` ou `ecriture` (rôle absent : aucun accès).
    #[serde(default)]
    pub access: BTreeMap<String, Access>,
    /// Issues GitHub qui réalisent la fonctionnalité (numéros).
    #[serde(default)]
    pub issues: Vec<u32>,
    /// Besoin du client, noté sur 20 : à quel point il en a besoin, à quel point il la veut
    /// (20 : indispensable à ses yeux, 0 : il n'en a pas l'usage). Absent : pas encore notée.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub need: Option<u8>,
    /// Justification de la note : ce qui la fonde, sources citées (« cahier des charges § 3 »).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub need_note: String,
}

/// Note de besoin la plus haute.
pub const MAX_NEED: u8 = 20;

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Entity {
    /// Nom de l'entité (« Commande »), unique dans le bloc.
    pub name: String,
    /// Champs principaux (« numéro », « date », « montant TTC »…).
    #[serde(default)]
    pub fields: Vec<String>,
    /// Ce que représente l'entité.
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, JsonSchema)]
pub struct Flow {
    /// Bloc de départ (`id`).
    pub from: String,
    /// Bloc d'arrivée (`id`).
    pub to: String,
    /// Ce qui circule ou se passe (« Commandes passées », « Import quotidien »).
    #[serde(default)]
    pub label: String,
    /// Données transportées (noms d'entités ou libellés libres).
    #[serde(default)]
    pub data: Vec<String>,
    /// Flux dans les deux sens.
    #[serde(default)]
    pub both: bool,
}

/* ---------- Nettoyage et validation ---------- */

pub(crate) fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Liste nettoyée : espaces, éléments vides et doublons (sans casse) retirés, ordre gardé.
pub(crate) fn clean_list(items: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    items
        .iter()
        .map(|s| one_line(s))
        .filter(|s| !s.is_empty() && seen.insert(s.to_lowercase()))
        .collect()
}

/// Nettoie le document (espaces, doublons, issues triées) sans rien perdre d'utile. Idempotent.
pub fn normalize(f: &mut Fonctionnel) {
    f.version = VERSION;
    for r in &mut f.roles {
        r.id = r.id.trim().to_string();
        r.name = one_line(&r.name);
        r.description = r.description.trim().to_string();
    }
    for b in &mut f.blocks {
        b.id = b.id.trim().to_string();
        b.name = one_line(&b.name);
        b.description = b.description.trim().to_string();
        b.color = b
            .color
            .take()
            .map(|c| c.trim().to_lowercase())
            .filter(|c| !c.is_empty());
        b.services = clean_list(&b.services);
        b.maquette = b
            .maquette
            .take()
            .map(|m| m.trim().to_string())
            .filter(|m| !m.is_empty());
        for p in &mut b.pages {
            p.id = p.id.trim().to_string();
            p.name = one_line(&p.name);
            p.description = p.description.trim().to_string();
            p.roles = clean_list(&p.roles);
            p.links = clean_list(&p.links);
            p.links.retain(|l| *l != p.id);
            p.maquette = p
                .maquette
                .take()
                .map(|m| m.trim().to_string())
                .filter(|m| !m.is_empty());
            if !p.kind.is_ecran() {
                p.roles.clear();
                p.links.clear();
                p.maquette = None;
            }
        }
        for x in &mut b.features {
            x.id = x.id.trim().to_string();
            x.title = one_line(&x.title);
            x.role = x
                .role
                .take()
                .map(|r| r.trim().to_string())
                .filter(|r| !r.is_empty());
            x.want = one_line(&x.want);
            x.benefit = one_line(&x.benefit);
            x.criteria = clean_list(&x.criteria);
            x.pages = clean_list(&x.pages);
            x.access = std::mem::take(&mut x.access)
                .into_iter()
                .map(|(k, v)| (k.trim().to_string(), v))
                .filter(|(k, _)| !k.is_empty())
                .collect();
            x.issues.retain(|n| *n > 0);
            x.issues.sort_unstable();
            x.issues.dedup();
            x.need_note = x.need_note.trim().to_string();
        }
        for e in &mut b.entities {
            e.name = one_line(&e.name);
            e.fields = clean_list(&e.fields);
            e.description = e.description.trim().to_string();
        }
        b.entities.retain(|e| !e.name.is_empty());
    }
    // La navigation ne mène qu'à des écrans.
    let hidden: HashSet<String> = f
        .blocks
        .iter()
        .flat_map(|b| b.pages.iter())
        .filter(|p| !p.kind.is_ecran())
        .map(|p| p.id.clone())
        .collect();
    for p in f.blocks.iter_mut().flat_map(|b| b.pages.iter_mut()) {
        p.links.retain(|l| !hidden.contains(l));
    }
    for fl in &mut f.flows {
        fl.from = fl.from.trim().to_string();
        fl.to = fl.to.trim().to_string();
        fl.label = one_line(&fl.label);
        fl.data = clean_list(&fl.data);
    }
}

pub(crate) fn check_id(kind: &str, id: &str) -> Result<()> {
    let ok = !id.is_empty()
        && id.len() <= 40
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_');
    if !ok {
        bail!("Identifiant de {kind} invalide : « {id} » (minuscules, chiffres, - ou _, 40 au plus).");
    }
    Ok(())
}

fn check_color(owner: &str, color: &Option<String>) -> Result<()> {
    if let Some(c) = color {
        let ok = c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|ch| ch.is_ascii_hexdigit());
        if !ok {
            bail!("Couleur invalide pour « {owner} » : « {c} » (attendu #rrggbb).");
        }
    }
    Ok(())
}

/// Vérifie le document avant de l'écrire (à appeler après `normalize`) ; messages précis.
pub fn validate(f: &Fonctionnel) -> Result<()> {
    if f.blocks.len() > MAX_BLOCKS {
        bail!("Trop de blocs ({} ; {MAX_BLOCKS} au plus).", f.blocks.len());
    }
    let mut roles = HashSet::new();
    for r in &f.roles {
        check_id("rôle", &r.id)?;
        if r.name.is_empty() {
            bail!("Le rôle « {} » n'a pas de nom.", r.id);
        }
        if !roles.insert(r.id.as_str()) {
            bail!("Rôle en double : « {} ».", r.id);
        }
    }
    let role_known = |owner: &str, id: &str| -> Result<()> {
        if !roles.contains(id) {
            bail!(
                "{owner} : le rôle « {id} » n'existe pas (rôles : {}).",
                ids_of(&f.roles)
            );
        }
        Ok(())
    };
    let mut blocks = HashSet::new();
    let mut pages = HashSet::new();
    let mut features = HashSet::new();
    for b in &f.blocks {
        check_id("bloc", &b.id)?;
        if !blocks.insert(b.id.as_str()) {
            bail!("Bloc en double : « {} ».", b.id);
        }
        if b.name.is_empty() {
            bail!("Le bloc « {} » n'a pas de nom.", b.id);
        }
        check_color(&b.name, &b.color)?;
        if !b.x.is_finite() || !b.y.is_finite() {
            bail!("Position invalide pour le bloc « {} ».", b.name);
        }
        for s in &b.services {
            check_id("service", s)
                .with_context(|| format!("Bloc « {} » : service de l'architecture technique", b.name))?;
        }
        if b.pages.len() > MAX_ITEMS || b.features.len() > MAX_ITEMS || b.entities.len() > MAX_ITEMS {
            bail!(
                "Le bloc « {} » dépasse {MAX_ITEMS} pages, fonctionnalités ou entités.",
                b.name
            );
        }
        for p in &b.pages {
            check_id("page", &p.id)?;
            if !pages.insert(p.id.as_str()) {
                bail!(
                    "Page en double : « {} » (identifiant unique dans tout le document).",
                    p.id
                );
            }
            if p.name.is_empty() {
                bail!("La page « {} » n'a pas de nom.", p.id);
            }
            for r in &p.roles {
                role_known(&format!("Page « {} »", p.name), r)?;
            }
        }
        let mut entities = HashSet::new();
        for e in &b.entities {
            if !entities.insert(e.name.to_lowercase()) {
                bail!("Entité en double dans « {} » : « {} ».", b.name, e.name);
            }
        }
    }
    for b in &f.blocks {
        for p in &b.pages {
            for l in &p.links {
                if !pages.contains(l.as_str()) {
                    bail!("Page « {} » : la page liée « {l} » n'existe pas.", p.name);
                }
            }
        }
        for x in &b.features {
            check_id("fonctionnalité", &x.id)?;
            if !features.insert(x.id.as_str()) {
                bail!(
                    "Fonctionnalité en double : « {} » (identifiant unique dans tout le document).",
                    x.id
                );
            }
            if x.title.is_empty() {
                bail!("La fonctionnalité « {} » n'a pas de titre.", x.id);
            }
            if x.need.is_some_and(|n| n > MAX_NEED) {
                bail!(
                    "Fonctionnalité « {} » : besoin client noté sur {MAX_NEED} (reçu {}).",
                    x.title,
                    x.need.unwrap_or_default()
                );
            }
            let owner = format!("Fonctionnalité « {} »", x.title);
            if let Some(r) = &x.role {
                role_known(&owner, r)?;
            }
            for r in x.access.keys() {
                role_known(&format!("{owner} (droits)"), r)?;
            }
            for pg in &x.pages {
                if !b.pages.iter().any(|p| &p.id == pg) && !pages.contains(pg.as_str()) {
                    bail!("{owner} : la page « {pg} » n'existe pas.");
                }
            }
        }
    }
    for fl in &f.flows {
        for end in [&fl.from, &fl.to] {
            if !blocks.contains(end.as_str()) {
                bail!("Flux {} → {} : le bloc « {end} » n'existe pas.", fl.from, fl.to);
            }
        }
        if fl.from == fl.to {
            bail!("Flux de « {} » vers lui-même.", fl.from);
        }
    }
    Ok(())
}

fn ids_of(roles: &[Role]) -> String {
    if roles.is_empty() {
        return "aucun rôle défini".into();
    }
    roles.iter().map(|r| r.id.as_str()).collect::<Vec<_>>().join(", ")
}

/// Lit `fonctionnel.json`.
pub fn parse(json: &str) -> Result<Fonctionnel> {
    let mut f: Fonctionnel = serde_json::from_str(json).context("architecture/fonctionnel.json illisible")?;
    normalize(&mut f);
    Ok(f)
}

/// JSON écrit dans le dépôt (indenté, stable, positions arrondies).
pub fn to_json(f: &Fonctionnel) -> String {
    let mut f = f.clone();
    for b in &mut f.blocks {
        b.x = b.x.round();
        b.y = b.y.round();
    }
    let mut out = serde_json::to_string_pretty(&f).unwrap_or_else(|_| "{}".into());
    out.push('\n');
    out
}

/* ---------- Recherche ---------- */

/// Bloc et fonctionnalité d'un identifiant de fonctionnalité.
pub fn feature_mut<'a>(f: &'a mut Fonctionnel, id: &str) -> Option<(&'a str, &'a mut Feature)> {
    f.blocks.iter_mut().find_map(|b| {
        let name = b.name.as_str();
        b.features.iter_mut().find(|x| x.id == id).map(|x| (name, x))
    })
}

pub fn page_mut<'a>(f: &'a mut Fonctionnel, id: &str) -> Option<&'a mut Page> {
    f.blocks
        .iter_mut()
        .find_map(|b| b.pages.iter_mut().find(|p| p.id == id))
}

/// Tous les numéros d'issues liés (triés, sans doublon).
pub fn linked_issues(f: &Fonctionnel) -> Vec<u32> {
    let mut all: Vec<u32> = f
        .blocks
        .iter()
        .flat_map(|b| b.features.iter().flat_map(|x| x.issues.iter().copied()))
        .collect();
    all.sort_unstable();
    all.dedup();
    all
}

/// Le bloc seul, avec les rôles et les flux qui le touchent (lecture ciblée par l'IA).
pub fn only_block(f: &Fonctionnel, id: &str) -> Option<Fonctionnel> {
    let block = f.blocks.iter().find(|b| b.id == id)?.clone();
    Some(Fonctionnel {
        version: f.version,
        roles: f.roles.clone(),
        flows: f
            .flows
            .iter()
            .filter(|fl| fl.from == id || fl.to == id)
            .cloned()
            .collect(),
        blocks: vec![block],
    })
}

/// Compteurs du document (vue d'ensemble pour l'IA et l'écran).
pub fn stats(f: &Fonctionnel) -> serde_json::Value {
    let features = f.blocks.iter().flat_map(|b| b.features.iter());
    let pages = f.blocks.iter().flat_map(|b| b.pages.iter());
    let by_priority: BTreeMap<&str, usize> = PRIORITIES
        .iter()
        .map(|(id, _)| {
            (
                *id,
                f.blocks
                    .iter()
                    .flat_map(|b| b.features.iter())
                    .filter(|x| x.priority.id() == *id)
                    .count(),
            )
        })
        .collect();
    serde_json::json!({
        "blocks": f.blocks.len(),
        "roles": f.roles.len(),
        "flows": f.flows.len(),
        "pages": pages.clone().count(),
        "pages_with_maquette": pages.filter(|p| p.maquette.is_some()).count(),
        "features": features.clone().count(),
        "features_with_issues": features.clone().filter(|x| !x.issues.is_empty()).count(),
        "features_scored": features.filter(|x| x.need.is_some()).count(),
        "features_by_priority": by_priority,
        "entities": f.blocks.iter().map(|b| b.entities.len()).sum::<usize>(),
    })
}

/* ---------- Markdown ---------- */

fn mermaid_id(id: &str) -> String {
    format!("b_{}", id.replace('-', "_"))
}

pub(crate) fn cell(s: &str) -> String {
    s.replace('|', "\\|").replace('\n', " ")
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n > 1 { many } else { one })
}

fn role_name<'a>(f: &'a Fonctionnel, id: &'a str) -> &'a str {
    f.roles
        .iter()
        .find(|r| r.id == id)
        .map(|r| r.name.as_str())
        .unwrap_or(id)
}

fn page_name<'a>(f: &'a Fonctionnel, id: &'a str) -> &'a str {
    f.blocks
        .iter()
        .flat_map(|b| b.pages.iter())
        .find(|p| p.id == id)
        .map(|p| p.name.as_str())
        .unwrap_or(id)
}

fn block_name<'a>(f: &'a Fonctionnel, id: &'a str) -> &'a str {
    f.blocks
        .iter()
        .find(|b| b.id == id)
        .map(|b| b.name.as_str())
        .unwrap_or(id)
}

/// Phrase de la user story : « En tant que Client, je veux … afin de … ».
pub fn story(f: &Fonctionnel, x: &Feature) -> String {
    let mut s = String::new();
    if let Some(r) = &x.role {
        s.push_str(&format!("En tant que {}, ", role_name(f, r)));
    }
    if !x.want.is_empty() {
        s.push_str(if s.is_empty() { "Je veux " } else { "je veux " });
        s.push_str(&x.want);
    }
    if !x.benefit.is_empty() {
        s.push_str(if s.is_empty() { "Afin de " } else { " afin de " });
        s.push_str(&x.benefit);
    }
    let s = s.trim().trim_end_matches(',').to_string();
    if s.is_empty() || s.ends_with('.') {
        s
    } else {
        format!("{s}.")
    }
}

/// `FONCTIONNEL.md` : carte des blocs et des flux (Mermaid), rôles, puis chaque bloc (pages,
/// fonctionnalités, matrice des droits, données) et les flux.
pub fn render_markdown(f: &Fonctionnel, repo: &str) -> String {
    let mut md = String::from("# Architecture fonctionnelle\n\n");
    md.push_str(&format!(
        "> Généré par Cadence depuis `{}` ({repo}). Ne modifiez pas ce fichier à la main : utilisez \
         l'écran « Architecture fonctionnelle » de Cadence (ou modifiez le JSON). Recueil du besoin : \
         blocs fonctionnels, rôles, pages, fonctionnalités (user stories), droits et données ; il sert \
         à produire les issues et le planning.\n\n",
        json_path()
    ));
    md.push_str("## Vue d'ensemble\n\n```mermaid\nflowchart LR\n");
    for b in &f.blocks {
        md.push_str(&format!(
            "  {}[\"{}<br/><small>{} · {}</small>\"]\n",
            mermaid_id(&b.id),
            b.name.replace('"', "'"),
            plural(b.pages.len(), "page", "pages"),
            plural(b.features.len(), "fonctionnalité", "fonctionnalités"),
        ));
    }
    for fl in &f.flows {
        let arrow = if fl.both { "<-->" } else { "-->" };
        let mut label = fl.label.clone();
        if !fl.data.is_empty() {
            label = if label.is_empty() {
                fl.data.join(", ")
            } else {
                format!("{label} ({})", fl.data.join(", "))
            };
        }
        if label.is_empty() {
            md.push_str(&format!(
                "  {} {arrow} {}\n",
                mermaid_id(&fl.from),
                mermaid_id(&fl.to)
            ));
        } else {
            md.push_str(&format!(
                "  {} {arrow}|\"{}\"| {}\n",
                mermaid_id(&fl.from),
                label.replace(['|', '"'], "'"),
                mermaid_id(&fl.to)
            ));
        }
    }
    md.push_str("```\n\n");
    if !f.blocks.is_empty() {
        md.push_str("| Bloc | Rôle du bloc | Pages | Fonctionnalités | Services techniques |\n| --- | --- | --- | --- | --- |\n");
        for b in &f.blocks {
            md.push_str(&format!(
                "| **{}** (`{}`) | {} | {} | {} | {} |\n",
                cell(&b.name),
                b.id,
                cell(&b.description),
                b.pages.len(),
                b.features.len(),
                if b.services.is_empty() {
                    "—".into()
                } else {
                    b.services
                        .iter()
                        .map(|s| format!("`{s}`"))
                        .collect::<Vec<_>>()
                        .join(", ")
                }
            ));
        }
        md.push('\n');
    }

    md.push_str("## Rôles\n\n");
    if f.roles.is_empty() {
        md.push_str("_Aucun rôle défini._\n\n");
    } else {
        md.push_str("| Rôle | Description |\n| --- | --- |\n");
        for r in &f.roles {
            md.push_str(&format!(
                "| **{}** (`{}`) | {} |\n",
                cell(&r.name),
                r.id,
                cell(&r.description)
            ));
        }
        md.push('\n');
    }

    for b in &f.blocks {
        md.push_str(&format!("## {} (`{}`)\n\n", b.name, b.id));
        if !b.description.is_empty() {
            md.push_str(&format!("{}\n\n", b.description));
        }
        if let Some(m) = &b.maquette {
            md.push_str(&format!("Maquette du bloc : artefact `{m}`.\n\n"));
        }
        if !b.services.is_empty() {
            md.push_str(&format!(
                "Services techniques : {}.\n\n",
                b.services
                    .iter()
                    .map(|s| format!("`{s}`"))
                    .collect::<Vec<_>>()
                    .join(", ")
            ));
        }
        if b.pages.iter().any(|p| !p.kind.is_ecran()) {
            md.push_str("### Sans interface\n\n| Partie | Type |\n| --- | --- |\n");
            for p in b.pages.iter().filter(|p| !p.kind.is_ecran()) {
                let name = if p.description.is_empty() {
                    format!("**{}** (`{}`)", cell(&p.name), p.id)
                } else {
                    format!("**{}** (`{}`) : {}", cell(&p.name), p.id, cell(&p.description))
                };
                md.push_str(&format!("| {name} | {} |\n", p.kind.label()));
            }
            md.push('\n');
        }
        if b.pages.iter().any(|p| p.kind.is_ecran()) {
            md.push_str("### Pages\n\n| Page | Rôles | Mène à | Maquette |\n| --- | --- | --- | --- |\n");
            for p in b.pages.iter().filter(|p| p.kind.is_ecran()) {
                let roles: Vec<&str> = p.roles.iter().map(|r| role_name(f, r)).collect();
                let links: Vec<&str> = p.links.iter().map(|l| page_name(f, l)).collect();
                let name = if p.description.is_empty() {
                    format!("**{}** (`{}`)", cell(&p.name), p.id)
                } else {
                    format!("**{}** (`{}`) : {}", cell(&p.name), p.id, cell(&p.description))
                };
                md.push_str(&format!(
                    "| {name} | {} | {} | {} |\n",
                    if roles.is_empty() {
                        "—".into()
                    } else {
                        cell(&roles.join(", "))
                    },
                    if links.is_empty() {
                        "—".into()
                    } else {
                        cell(&links.join(", "))
                    },
                    p.maquette
                        .as_ref()
                        .map(|m| format!("artefact `{m}`"))
                        .unwrap_or_else(|| "—".into()),
                ));
            }
            md.push('\n');
        }
        if !b.features.is_empty() {
            md.push_str("### Fonctionnalités\n\n");
            for x in &b.features {
                md.push_str(&format!(
                    "- **{}** (`{}`) — _{}_{}",
                    x.title,
                    x.id,
                    x.priority.label(),
                    x.need
                        .map(|n| format!(" — besoin client **{n}/{MAX_NEED}**"))
                        .unwrap_or_default()
                ));
                let s = story(f, x);
                if !s.is_empty() {
                    md.push_str(&format!(" : {s}"));
                }
                md.push('\n');
                if !x.pages.is_empty() {
                    let names: Vec<&str> = x.pages.iter().map(|p| page_name(f, p)).collect();
                    md.push_str(&format!("  - Où : {}\n", names.join(", ")));
                }
                if !x.need_note.is_empty() {
                    md.push_str(&format!("  - Besoin : {}\n", x.need_note.replace('\n', " ")));
                }
                for c in &x.criteria {
                    md.push_str(&format!("  - [ ] {c}\n"));
                }
                if !x.issues.is_empty() {
                    md.push_str(&format!(
                        "  - Issues : {}\n",
                        x.issues
                            .iter()
                            .map(|n| format!("#{n}"))
                            .collect::<Vec<_>>()
                            .join(", ")
                    ));
                }
            }
            md.push('\n');
            if !f.roles.is_empty() && b.features.iter().any(|x| !x.access.is_empty()) {
                md.push_str(
                    "### Droits\n\n_L : lecture · É : écriture · — : aucun accès._\n\n| Fonctionnalité |",
                );
                for r in &f.roles {
                    md.push_str(&format!(" {} |", cell(&r.name)));
                }
                md.push_str("\n| --- |");
                for _ in &f.roles {
                    md.push_str(" :-: |");
                }
                md.push('\n');
                for x in &b.features {
                    md.push_str(&format!("| {} |", cell(&x.title)));
                    for r in &f.roles {
                        md.push_str(match x.access.get(&r.id) {
                            Some(Access::Ecriture) => " É |",
                            Some(Access::Lecture) => " L |",
                            None => " — |",
                        });
                    }
                    md.push('\n');
                }
                md.push('\n');
            }
        }
        if !b.entities.is_empty() {
            md.push_str("### Données\n\n| Entité | Champs principaux | Description |\n| --- | --- | --- |\n");
            for e in &b.entities {
                md.push_str(&format!(
                    "| **{}** | {} | {} |\n",
                    cell(&e.name),
                    cell(&e.fields.join(", ")),
                    cell(&e.description)
                ));
            }
            md.push('\n');
        }
    }

    if !f.flows.is_empty() {
        md.push_str("## Flux entre blocs\n\n| De | Vers | Sens | Libellé | Données |\n| --- | --- | --- | --- | --- |\n");
        for fl in &f.flows {
            md.push_str(&format!(
                "| {} | {} | {} | {} | {} |\n",
                cell(block_name(f, &fl.from)),
                cell(block_name(f, &fl.to)),
                if fl.both { "↔" } else { "→" },
                cell(&fl.label),
                cell(&fl.data.join(", "))
            ));
        }
    }
    md
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn sample() -> Fonctionnel {
        let mut access = BTreeMap::new();
        access.insert("client".to_string(), Access::Ecriture);
        access.insert("admin".to_string(), Access::Lecture);
        Fonctionnel {
            version: 1,
            roles: vec![
                Role {
                    id: "client".into(),
                    name: "Client".into(),
                    description: "Passe et suit ses commandes.".into(),
                },
                Role {
                    id: "admin".into(),
                    name: "Administrateur".into(),
                    description: String::new(),
                },
            ],
            blocks: vec![
                Block {
                    id: "espace-client".into(),
                    name: " Front  espace client ".into(),
                    description: "Site des clients.".into(),
                    color: Some("#2563EB".into()),
                    services: vec!["web".into(), "web".into()],
                    maquette: Some(" maquette-front ".into()),
                    x: 10.4,
                    y: 20.6,
                    pages: vec![
                        Page {
                            id: "ec-accueil".into(),
                            name: "Accueil".into(),
                            roles: vec!["client".into()],
                            links: vec!["ec-commandes".into(), "ec-accueil".into()],
                            ..Page::default()
                        },
                        Page {
                            id: "ec-commandes".into(),
                            name: "Mes commandes".into(),
                            roles: vec!["client".into()],
                            maquette: Some("maquette-commandes".into()),
                            ..Page::default()
                        },
                    ],
                    features: vec![Feature {
                        id: "ec-suivi".into(),
                        title: "Suivre une commande".into(),
                        role: Some("client".into()),
                        want: "voir l'état de ma commande".into(),
                        benefit: "savoir quand elle arrive".into(),
                        priority: Priority::Must,
                        criteria: vec!["Statut affiché".into(), " ".into()],
                        pages: vec!["ec-commandes".into()],
                        access,
                        issues: vec![14, 12, 14],
                        need: Some(14),
                        need_note: "  Cité au CDC ".into(),
                    }],
                    entities: vec![Entity {
                        name: "Commande".into(),
                        fields: vec!["numéro".into(), "statut".into()],
                        description: String::new(),
                    }],
                },
                Block {
                    id: "api".into(),
                    name: "API".into(),
                    ..Block::default()
                },
            ],
            flows: vec![Flow {
                from: "espace-client".into(),
                to: "api".into(),
                label: "Commandes".into(),
                data: vec!["Commande".into()],
                both: true,
            }],
        }
    }

    #[test]
    fn normalizes_and_validates() {
        let mut f = sample();
        normalize(&mut f);
        validate(&f).unwrap();
        let b = &f.blocks[0];
        assert_eq!(b.name, "Front espace client");
        assert_eq!(b.color.as_deref(), Some("#2563eb"));
        assert_eq!(b.services, vec!["web"]);
        assert_eq!(b.pages[0].links, vec!["ec-commandes"], "pas de lien vers soi");
        assert_eq!(b.features[0].criteria, vec!["Statut affiché"]);
        assert_eq!(b.features[0].issues, vec![12, 14]);
        assert_eq!(linked_issues(&f), vec![12, 14]);
        // Idempotent.
        let mut again = f.clone();
        normalize(&mut again);
        assert_eq!(again, f);
        // Aller-retour JSON, positions arrondies.
        let back = parse(&to_json(&f)).unwrap();
        assert_eq!(back.blocks[0].x, 10.0);
        assert_eq!(back.blocks[0].y, 21.0);
        assert_eq!(back.blocks[0].features[0].access["client"], Access::Ecriture);
        assert!(to_json(&f).contains("\"priority\": \"must\""));
    }

    #[test]
    fn rejects_dangling_references() {
        let check = |edit: fn(&mut Fonctionnel), needle: &str| {
            let mut f = sample();
            edit(&mut f);
            normalize(&mut f);
            let err = validate(&f).unwrap_err().to_string();
            assert!(err.contains(needle), "{err}");
        };
        check(
            |f| f.blocks[0].pages[0].roles = vec!["inconnu".into()],
            "le rôle « inconnu »",
        );
        check(
            |f| f.blocks[0].features[0].role = Some("x".into()),
            "n'existe pas",
        );
        check(
            |f| {
                f.blocks[0].features[0]
                    .access
                    .insert("operateur".into(), Access::Lecture);
            },
            "(droits)",
        );
        check(
            |f| f.blocks[0].pages[0].links = vec!["nulle-part".into()],
            "page liée",
        );
        check(
            |f| f.blocks[0].features[0].pages = vec!["absente".into()],
            "« absente »",
        );
        check(
            |f| f.flows[0].to = "ingestion".into(),
            "« ingestion » n'existe pas",
        );
        check(|f| f.flows[0].to = "espace-client".into(), "vers lui-même");
        check(|f| f.blocks[1].id = "espace-client".into(), "Bloc en double");
        check(
            |f| {
                f.blocks[1].pages.push(Page {
                    id: "ec-accueil".into(),
                    name: "x".into(),
                    ..Page::default()
                })
            },
            "Page en double",
        );
        check(|f| f.blocks[0].color = Some("bleu".into()), "Couleur invalide");
        check(
            |f| f.roles[0].id = "Client".into(),
            "Identifiant de rôle invalide",
        );
        check(
            |f| {
                f.blocks[0].entities.push(Entity {
                    name: "commande".into(),
                    ..Entity::default()
                })
            },
            "Entité en double",
        );
    }

    #[test]
    fn keeps_parts_without_interface_apart_from_screens() {
        let mut f = sample();
        // « Mes commandes » devient un traitement back-end : ni rôles, ni navigation, ni maquette,
        // et l'accueil n'y mène plus.
        let pg = page_mut(&mut f, "ec-commandes").unwrap();
        pg.kind = PageKind::Backend;
        normalize(&mut f);
        validate(&f).unwrap();
        let pg = page_mut(&mut f, "ec-commandes").unwrap().clone();
        assert!(pg.roles.is_empty() && pg.links.is_empty() && pg.maquette.is_none());
        assert!(
            f.blocks[0].pages[0].links.is_empty(),
            "plus de lien vers une partie sans écran"
        );
        // Le type n'est écrit que s'il n'est pas « écran », et relu.
        let json = serde_json::to_value(&f).unwrap();
        assert_eq!(json["blocks"][0]["pages"][1]["kind"], "backend");
        assert!(json["blocks"][0]["pages"][0].get("kind").is_none());
        let back: Fonctionnel = serde_json::from_value(json).unwrap();
        assert_eq!(back.blocks[0].pages[1].kind, PageKind::Backend);
        let md = render_markdown(&f, "o/r");
        assert!(md.contains("### Sans interface"), "{md}");
        assert!(
            md.contains("Maquette du bloc : artefact `maquette-front`."),
            "{md}"
        );
        assert!(
            md.contains("| **Mes commandes** (`ec-commandes`) | Back-end |"),
            "{md}"
        );
    }

    #[test]
    fn renders_markdown() {
        let mut f = sample();
        normalize(&mut f);
        let md = render_markdown(&f, "me/app");
        assert!(md.contains("```mermaid\nflowchart LR"), "{md}");
        assert!(
            md.contains("b_espace_client <-->|\"Commandes (Commande)\"| b_api"),
            "{md}"
        );
        assert!(
            md.contains("| **Client** (`client`) | Passe et suit ses commandes. |"),
            "{md}"
        );
        assert!(
            md.contains("- **Suivre une commande** (`ec-suivi`) — _Indispensable (must)_ — besoin client **14/20** : En tant que Client, je veux voir l'état de ma commande afin de savoir quand elle arrive."),
            "{md}"
        );
        assert!(md.contains("  - Besoin : Cité au CDC\n"), "{md}");
        assert!(md.contains("  - [ ] Statut affiché"), "{md}");
        assert!(md.contains("  - Issues : #12, #14"), "{md}");
        assert!(md.contains("| Suivre une commande | É | L |"), "{md}");
        assert!(
            md.contains(
                "| **Mes commandes** (`ec-commandes`) | Client | — | artefact `maquette-commandes` |"
            ),
            "{md}"
        );
        assert!(md.contains("| **Commande** | numéro, statut |  |"), "{md}");
        assert!(
            md.contains("| Front espace client | API | ↔ | Commandes | Commande |"),
            "{md}"
        );
    }

    #[test]
    fn finds_and_filters() {
        let mut f = sample();
        normalize(&mut f);
        let (block, x) = feature_mut(&mut f, "ec-suivi").unwrap();
        assert_eq!(block, "Front espace client");
        x.issues.push(20);
        assert!(page_mut(&mut f, "ec-commandes").is_some());
        assert!(page_mut(&mut f, "absente").is_none());
        let only = only_block(&f, "api").unwrap();
        assert_eq!(only.blocks.len(), 1);
        assert_eq!(only.flows.len(), 1);
        assert_eq!(only.roles.len(), 2);
        let s = stats(&f);
        assert_eq!(s["features_with_issues"], 1);
        assert_eq!(s["pages_with_maquette"], 1);
        assert_eq!(s["features_by_priority"]["must"], 1);
        let empty = Feature::default();
        assert_eq!(story(&f, &empty), "");
    }
}
