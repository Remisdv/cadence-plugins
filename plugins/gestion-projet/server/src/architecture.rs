//! Architecture du projet, dessinée comme un canvas : des cartes (services, bases, files… chacune
//! avec sa techno principale et ses technos secondaires) posées librement et reliées entre elles,
//! des zones pour les regrouper et des notes. On entre dans une carte pour sa micro-architecture :
//! l'arborescence cible de son dossier (où vont les contrôleurs, les DTO…, avec le rôle de chaque
//! dossier ou fichier), comparée au vrai dossier du dépôt.
//!
//! Elle vit dans le dépôt, versionnée avec le code : `architecture/architecture.json` (source) et
//! `architecture/ARCHITECTURE.md` (généré, lisible, schéma Mermaid et arborescences). Les IA la
//! lisent avant de coder ; l'écran Architecture la modifie par une branche `archi/…` et une PR.
//! Le format 1 (couches `layers` avec `uses`) est relu et converti en arborescence.

use std::collections::HashSet;

use anyhow::{Context, Result, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

pub const JSON_PATH: &str = "architecture/architecture.json";
pub const MD_PATH: &str = "architecture/ARCHITECTURE.md";
/// Préfixe des branches de modification de l'architecture.
pub const BRANCH_PREFIX: &str = "archi/";
/// Version courante du format.
pub const VERSION: u32 = 2;
const MAX_TREE: usize = 400;

/// Natures de carte reconnues (couleur et rangement par défaut).
pub const KINDS: [&str; 9] = [
    "proxy", "frontend", "backend", "worker", "database", "cache", "queue", "external", "autre",
];

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Architecture {
    /// Version du format (2).
    #[serde(default = "version")]
    pub version: u32,
    /// Cartes du canvas.
    #[serde(default)]
    pub services: Vec<Service>,
    /// Flèches entre cartes.
    #[serde(default)]
    pub links: Vec<Link>,
    /// Zones (cadres) qui regroupent des cartes : « Cloud AWS », « Réseau privé »…
    #[serde(default)]
    pub zones: Vec<Zone>,
    /// Notes libres posées sur le canvas.
    #[serde(default)]
    pub notes: Vec<Note>,
    /// Règles valables pour tout le projet.
    #[serde(default)]
    pub rules: Vec<String>,
    /// Scénarios (diagrammes de séquence) dessinés sur les liens du canvas.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sequences: Vec<Sequence>,
}

fn version() -> u32 {
    VERSION
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Service {
    /// Identifiant court (`api`, `web`, `nginx`, `db`).
    pub id: String,
    pub name: String,
    /// proxy, frontend, backend, worker, database, cache, queue, external ou autre.
    #[serde(default = "autre")]
    pub kind: String,
    /// Techno principale, en clair (« NestJS », « PostgreSQL 16 »).
    #[serde(default)]
    pub tech: String,
    /// Identifiant de la techno principale dans le catalogue de Cadence (`nestjs`, `postgresql`) ;
    /// absent pour une carte personnalisée.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub techno: Option<String>,
    /// Technos secondaires : identifiants du catalogue ou libellés libres (`typeorm`, `jest`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stack: Vec<String>,
    /// Couleur d'une carte personnalisée (`#rrggbb`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// Dossier du service dans le dépôt (`apps/api`), vide s'il n'y a pas de code (base, SaaS).
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub description: String,
    /// Modèle d'arborescence appliqué (`nestjs`, `rest-couches`…), pour mémoire.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<String>,
    /// Arborescence cible du dossier `path` : dossiers (terminés par `/`) et fichiers, avec leur
    /// rôle. Motifs permis : `<nom>` (un dossier quelconque), `*` dans un nom, `**` (profondeur
    /// quelconque).
    #[serde(default)]
    pub tree: Vec<TreeEntry>,
    /// Règles propres au service (« pas de logique métier dans les controllers »).
    #[serde(default)]
    pub rules: Vec<String>,
    /// Conventions de nommage et d'organisation (« un fichier par DTO, suffixe .dto.ts »).
    #[serde(default)]
    pub conventions: Vec<String>,
    /// Position sur le canvas (pixels, coin haut gauche).
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    /// Groupes de la carte : modules d'une API, domaines de tables d'une base, groupes d'écrans
    /// d'un front. Les routes, tables, classes et écrans s'y rangent par `group`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub groups: Vec<Group>,
    /// Routes exposées (API).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub routes: Vec<Route>,
    /// Tables (base de données), avec leurs colonnes et clés.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tables: Vec<Table>,
    /// Classes principales (contrôleurs, services, entités…).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub classes: Vec<Class>,
    /// Écrans (front), avec les routes qu'ils appellent.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub screens: Vec<Screen>,
    /// Format 1 : couches, converties en `tree` et `rules` à la lecture (ne plus les écrire).
    #[serde(default, skip_serializing)]
    #[schemars(skip)]
    pub layers: Vec<Layer>,
}

/// Écart avec le code, tenu à jour par l'IA (« Comparer au code ») : `manque` (prévu, absent du
/// code) ou `hors_plan` (dans le code, absent du plan). Absent : conforme ou pas encore vérifié.
pub const STATUSES: [&str; 2] = ["manque", "hors_plan"];
/// Méthodes HTTP d'une route.
pub const METHODS: [&str; 7] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
/// Natures de lien reconnues.
pub const LINK_KINDS: [&str; 11] = [
    "rest",
    "graphql",
    "grpc",
    "websocket",
    "sql",
    "cache",
    "file",
    "evenement",
    "oauth",
    "fichiers",
    "autre",
];
/// Éléments (routes + tables + classes + écrans) au plus par carte.
const MAX_ITEMS: usize = 3000;

/// Module, domaine de tables ou groupe d'écrans d'une carte.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Group {
    /// Identifiant court, unique dans la carte (`commandes`).
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
}

/// Route d'une API.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Route {
    /// GET, POST, PUT, PATCH, DELETE…
    pub method: String,
    /// Chemin (`/commandes/:id`).
    pub path: String,
    /// Module (identifiant d'un groupe de la carte), vide : sans module.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub group: String,
    /// Ce que fait la route, en une phrase.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub summary: String,
    /// Tables lues ou écrites (noms de tables d'une base reliée).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tables: Vec<String>,
    /// Écart avec le code : `manque` ou `hors_plan`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

/// Table d'une base de données.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Table {
    pub name: String,
    /// Domaine (identifiant d'un groupe de la carte).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub group: String,
    #[serde(default)]
    pub columns: Vec<Column>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

/// Colonne d'une table.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Column {
    pub name: String,
    /// Type SQL (`uuid`, `text`, `numeric(10,2)`).
    #[serde(rename = "type", default, skip_serializing_if = "String::is_empty")]
    pub kind: String,
    /// Clé primaire.
    #[serde(default, skip_serializing_if = "is_false")]
    pub pk: bool,
    /// Clé étrangère : nom de la table visée.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fk: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub nullable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

fn is_false(b: &bool) -> bool {
    !*b
}

/// Classe (diagramme de classes).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Class {
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub group: String,
    /// `controller`, `service`, `entity`, `dto`, `interface`…
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub stereotype: String,
    /// Attributs (`id: string`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attributes: Vec<String>,
    /// Méthodes (`create(dto): Commande`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub methods: Vec<String>,
    /// Classes utilisées (noms d'autres classes de la carte).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub uses: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

/// Écran d'un front.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Screen {
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub group: String,
    /// Routes appelées, `MÉTHODE /chemin` (`GET /commandes`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub calls: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

/// Dépendance précise portée par un lien : un groupe de la carte de départ utilise un groupe de
/// la carte d'arrivée (en plus de celles déduites des écrans et des routes).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Dep {
    pub from: String,
    pub to: String,
}

/// Scénario dessiné sur le canvas : étapes numérotées le long des liens.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Sequence {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(default)]
    pub steps: Vec<Step>,
}

/// Étape d'un scénario : un message d'une carte (et d'un de ses groupes) vers une autre.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Step {
    pub from: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub from_group: String,
    pub to: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub to_group: String,
    /// Message (`POST /commandes`, `INSERT commandes`).
    #[serde(default)]
    pub label: String,
    /// Réponse (flèche de retour).
    #[serde(default, skip_serializing_if = "is_false")]
    pub back: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

fn autre() -> String {
    "autre".into()
}

/// Dossier ou fichier de l'arborescence cible d'un service.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct TreeEntry {
    /// Chemin relatif au dossier du service ; un dossier se termine par `/`
    /// (`src/<domaine>/dto/`, `src/<domaine>/<domaine>.controller.ts`).
    pub path: String,
    /// Ce qui va là, en une phrase (« DTO d'entrée et de sortie, validés »).
    #[serde(default)]
    pub role: String,
}

/// Couche du format 1.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Layer {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub uses: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Link {
    /// Carte de départ.
    pub from: String,
    /// Carte d'arrivée.
    pub to: String,
    /// Protocole ou nature (« HTTPS », « REST /api », « SQL », « WebSocket »).
    #[serde(default)]
    pub label: String,
    /// Nature : rest, graphql, grpc, websocket, sql, cache, file, evenement, oauth, fichiers, autre.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    /// Détails techniques (« HTTPS, JSON, jeton JWT », « pool de 10 connexions »).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub details: String,
    /// Dépendances précises de groupe à groupe, en plus de celles déduites.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub deps: Vec<Dep>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    /// Tracé sur le canvas : `auto` (par défaut : angles droits qui contournent les cartes et
    /// évitent les autres liens), `angles` (angles droits par les points de passage), `courbe`
    /// ou `droit`. Laisser absent sauf demande de l'utilisateur.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub route: Option<String>,
    /// Points de passage posés à la main (coordonnées du canvas), dans l'ordre du lien. À garder
    /// tels quels quand on réenregistre l'architecture.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub waypoints: Vec<Point>,
}

/// Point du canvas.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// Tracés de lien reconnus.
pub const LINK_ROUTES: [&str; 4] = ["auto", "angles", "courbe", "droit"];
/// Points de passage au plus, par lien.
const MAX_WAYPOINTS: usize = 64;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Zone {
    pub id: String,
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    /// Couleur (`#rrggbb`), facultative.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Note {
    pub id: String,
    pub text: String,
    pub x: f64,
    pub y: f64,
}

fn check_id(kind: &str, id: &str) -> Result<()> {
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

/// Vérifie un chemin d'arborescence : relatif, sans `..`, segments non vides.
fn check_tree_path(service: &str, path: &str) -> Result<()> {
    let p = path.trim();
    let bad = p.is_empty()
        || p.len() > 200
        || p.starts_with('/')
        || p.contains('\\')
        || p.trim_end_matches('/')
            .split('/')
            .any(|s| s.is_empty() || s == "." || s == "..");
    if bad {
        bail!(
            "Chemin invalide dans l'arborescence de « {service} » : « {path} » (chemin relatif au dossier du service, sans .. ni barre initiale)."
        );
    }
    Ok(())
}

/// Convertit le format 1 (couches) : chaque couche devient une entrée de l'arborescence, ses
/// dépendances autorisées une règle du service. Idempotent.
pub fn normalize(a: &mut Architecture) {
    a.version = VERSION;
    for s in &mut a.services {
        if s.kind.trim().is_empty() {
            s.kind = autre();
        }
        let layers = std::mem::take(&mut s.layers);
        for l in &layers {
            if !l.path.trim().is_empty() && !s.tree.iter().any(|t| t.path == l.path) {
                let role = if l.role.is_empty() {
                    l.name.clone()
                } else {
                    format!("{} : {}", l.name, l.role)
                };
                s.tree.push(TreeEntry {
                    path: l.path.trim().to_string(),
                    role,
                });
            }
            let uses: Vec<String> = l
                .uses
                .iter()
                .filter_map(|u| layers.iter().find(|x| &x.id == u).map(|x| x.name.clone()))
                .collect();
            let rule = if uses.is_empty() {
                format!("{} n'utilise aucune autre couche.", l.name)
            } else {
                format!("{} n'utilise que : {}.", l.name, uses.join(", "))
            };
            if !s.rules.contains(&rule) {
                s.rules.push(rule);
            }
        }
    }
}

/// Vérifie une architecture avant de l'écrire ; messages précis en français.
pub fn validate(a: &Architecture) -> Result<()> {
    let mut ids = HashSet::new();
    for s in &a.services {
        check_id("carte", &s.id)?;
        if !ids.insert(s.id.as_str()) {
            bail!("Carte en double : « {} ».", s.id);
        }
        if s.name.trim().is_empty() {
            bail!("La carte « {} » n'a pas de nom.", s.id);
        }
        if !KINDS.contains(&s.kind.as_str()) {
            bail!(
                "Nature inconnue pour « {} » : « {} » (attendu : {}).",
                s.name,
                s.kind,
                KINDS.join(", ")
            );
        }
        check_color(&s.name, &s.color)?;
        if s.tree.len() > MAX_TREE {
            bail!("L'arborescence de « {} » dépasse {MAX_TREE} entrées.", s.name);
        }
        let mut paths = HashSet::new();
        for t in &s.tree {
            check_tree_path(&s.name, &t.path)?;
            if !paths.insert(t.path.trim()) {
                bail!(
                    "Chemin en double dans l'arborescence de « {} » : « {} ».",
                    s.name,
                    t.path
                );
            }
        }
        if !s.x.is_finite() || !s.y.is_finite() {
            bail!("Position invalide pour « {} ».", s.name);
        }
        validate_schemas(s)?;
    }
    for z in &a.zones {
        check_id("zone", &z.id)?;
        if !ids.insert(z.id.as_str()) {
            bail!("Identifiant déjà pris : « {} ».", z.id);
        }
        if !(z.w > 0.0 && z.h > 0.0 && z.x.is_finite() && z.y.is_finite()) {
            bail!("Zone « {} » : taille ou position invalide.", z.name);
        }
        check_color(&z.name, &z.color)?;
    }
    for n in &a.notes {
        check_id("note", &n.id)?;
        if !ids.insert(n.id.as_str()) {
            bail!("Identifiant déjà pris : « {} ».", n.id);
        }
    }
    let cards: HashSet<&str> = a.services.iter().map(|s| s.id.as_str()).collect();
    for link in &a.links {
        for end in [&link.from, &link.to] {
            if !cards.contains(end.as_str()) {
                bail!(
                    "Lien {} → {} : la carte « {end} » n'existe pas.",
                    link.from,
                    link.to
                );
            }
        }
        if link.from == link.to {
            bail!("Lien de « {} » vers elle-même.", link.from);
        }
        if let Some(k) = &link.kind
            && !LINK_KINDS.contains(&k.as_str())
        {
            bail!(
                "Lien {} → {} : nature inconnue « {k} » (attendu : {}).",
                link.from,
                link.to,
                LINK_KINDS.join(", ")
            );
        }
        check_status(&format!("lien {} → {}", link.from, link.to), &link.status)?;
        if let Some(r) = &link.route
            && !LINK_ROUTES.contains(&r.as_str())
        {
            bail!(
                "Lien {} → {} : tracé inconnu « {r} » (attendu : {}).",
                link.from,
                link.to,
                LINK_ROUTES.join(", ")
            );
        }
        if link.waypoints.len() > MAX_WAYPOINTS {
            bail!(
                "Lien {} → {} : {} points de passage (au plus {MAX_WAYPOINTS}).",
                link.from,
                link.to,
                link.waypoints.len()
            );
        }
        if link
            .waypoints
            .iter()
            .any(|p| !p.x.is_finite() || !p.y.is_finite())
        {
            bail!("Lien {} → {} : point de passage invalide.", link.from, link.to);
        }
        let groups_of = |id: &str| -> HashSet<String> {
            a.services
                .iter()
                .find(|s| s.id == id)
                .map(|s| s.groups.iter().map(|g| g.id.clone()).collect())
                .unwrap_or_default()
        };
        let (gf, gt) = (groups_of(&link.from), groups_of(&link.to));
        for d in &link.deps {
            if !gf.contains(&d.from) || !gt.contains(&d.to) {
                bail!(
                    "Lien {} → {} : dépendance {} → {} sur un groupe inconnu.",
                    link.from,
                    link.to,
                    d.from,
                    d.to
                );
            }
        }
    }
    let mut seq_ids = HashSet::new();
    for q in &a.sequences {
        check_id("scénario", &q.id)?;
        if !seq_ids.insert(q.id.as_str()) {
            bail!("Scénario en double : « {} ».", q.id);
        }
        if q.name.trim().is_empty() {
            bail!("Le scénario « {} » n'a pas de nom.", q.id);
        }
        for (i, st) in q.steps.iter().enumerate() {
            for (card, group) in [(&st.from, &st.from_group), (&st.to, &st.to_group)] {
                let Some(s) = a.services.iter().find(|s| &s.id == card) else {
                    bail!(
                        "Scénario « {} », étape {} : la carte « {card} » n'existe pas.",
                        q.name,
                        i + 1
                    );
                };
                if !group.is_empty() && !s.groups.iter().any(|g| &g.id == group) {
                    bail!(
                        "Scénario « {} », étape {} : « {} » n'a pas de groupe « {group} ».",
                        q.name,
                        i + 1,
                        s.name
                    );
                }
            }
            check_status(&format!("scénario « {} »", q.name), &st.status)?;
        }
    }
    Ok(())
}

fn check_status(owner: &str, status: &Option<String>) -> Result<()> {
    if let Some(st) = status
        && !STATUSES.contains(&st.as_str())
    {
        bail!("Écart inconnu pour {owner} : « {st} » (attendu : manque ou hors_plan).");
    }
    Ok(())
}

/// Groupes, routes, tables, classes et écrans d'une carte.
fn validate_schemas(s: &Service) -> Result<()> {
    let mut groups = HashSet::new();
    for g in &s.groups {
        check_id("groupe", &g.id)?;
        if !groups.insert(g.id.as_str()) {
            bail!("Groupe en double dans « {} » : « {} ».", s.name, g.id);
        }
        if g.name.trim().is_empty() {
            bail!("Le groupe « {} » de « {} » n'a pas de nom.", g.id, s.name);
        }
    }
    let total = s.routes.len() + s.tables.len() + s.classes.len() + s.screens.len();
    if total > MAX_ITEMS {
        bail!(
            "« {} » dépasse {MAX_ITEMS} routes, tables, classes et écrans.",
            s.name
        );
    }
    let in_group = |what: &str, name: &str, g: &str| -> Result<()> {
        if !g.is_empty() && !groups.contains(g) {
            bail!("{what} « {name} » de « {} » : groupe inconnu « {g} ».", s.name);
        }
        Ok(())
    };
    let mut routes = HashSet::new();
    for r in &s.routes {
        let key = format!("{} {}", r.method, r.path);
        if !METHODS.contains(&r.method.as_str()) {
            bail!("Route « {key} » de « {} » : méthode inconnue.", s.name);
        }
        if !r.path.starts_with('/') || r.path.len() > 300 {
            bail!(
                "Route « {key} » de « {} » : le chemin doit commencer par /.",
                s.name
            );
        }
        if !routes.insert(key.clone()) {
            bail!("Route en double dans « {} » : « {key} ».", s.name);
        }
        in_group("Route", &key, &r.group)?;
        check_status(&format!("la route « {key} »"), &r.status)?;
    }
    let mut tables = HashSet::new();
    for t in &s.tables {
        if t.name.trim().is_empty() || t.name.len() > 100 {
            bail!("Table sans nom (ou trop long) dans « {} ».", s.name);
        }
        if !tables.insert(t.name.as_str()) {
            bail!("Table en double dans « {} » : « {} ».", s.name, t.name);
        }
        in_group("Table", &t.name, &t.group)?;
        check_status(&format!("la table « {} »", t.name), &t.status)?;
        let mut cols = HashSet::new();
        for c in &t.columns {
            if c.name.trim().is_empty() || !cols.insert(c.name.as_str()) {
                bail!(
                    "Table « {} » : colonne vide ou en double (« {} »).",
                    t.name,
                    c.name
                );
            }
            check_status(&format!("la colonne « {}.{} »", t.name, c.name), &c.status)?;
        }
    }
    let mut classes = HashSet::new();
    for c in &s.classes {
        if c.name.trim().is_empty() || !classes.insert(c.name.as_str()) {
            bail!("Classe vide ou en double dans « {} » : « {} ».", s.name, c.name);
        }
        in_group("Classe", &c.name, &c.group)?;
        check_status(&format!("la classe « {} »", c.name), &c.status)?;
    }
    let mut screens = HashSet::new();
    for e in &s.screens {
        if e.name.trim().is_empty() || !screens.insert(e.name.as_str()) {
            bail!("Écran vide ou en double dans « {} » : « {} ».", s.name, e.name);
        }
        in_group("Écran", &e.name, &e.group)?;
        check_status(&format!("l'écran « {} »", e.name), &e.status)?;
    }
    Ok(())
}

/// Lit `architecture.json` (format 1 ou 2), converti au format courant.
pub fn parse(json: &str) -> Result<Architecture> {
    let mut a: Architecture =
        serde_json::from_str(json).context("architecture/architecture.json illisible")?;
    normalize(&mut a);
    Ok(a)
}

/// JSON écrit dans le dépôt (indenté, stable, positions arrondies).
pub fn to_json(a: &Architecture) -> String {
    let mut a = a.clone();
    for s in &mut a.services {
        s.x = s.x.round();
        s.y = s.y.round();
    }
    for z in &mut a.zones {
        (z.x, z.y, z.w, z.h) = (z.x.round(), z.y.round(), z.w.round(), z.h.round());
    }
    for n in &mut a.notes {
        (n.x, n.y) = (n.x.round(), n.y.round());
    }
    let mut out = serde_json::to_string_pretty(&a).unwrap_or_else(|_| "{}".into());
    out.push('\n');
    out
}

fn kind_label(kind: &str) -> &'static str {
    match kind {
        "proxy" => "Proxy / entrée",
        "frontend" => "Front-end",
        "backend" => "Back-end",
        "worker" => "Tâches de fond",
        "database" => "Base de données",
        "cache" => "Cache",
        "queue" => "File de messages",
        "external" => "Service externe",
        _ => "Autre",
    }
}

fn mermaid_id(id: &str) -> String {
    id.replace('-', "_")
}

fn cell(s: &str) -> String {
    s.replace('|', "\\|").replace('\n', " ")
}

/// Zone qui contient le centre d'une carte (la plus petite si elles s'emboîtent).
pub fn zone_of<'a>(a: &'a Architecture, s: &Service) -> Option<&'a Zone> {
    let (cx, cy) = (s.x + 110.0, s.y + 40.0);
    a.zones
        .iter()
        .filter(|z| cx >= z.x && cx <= z.x + z.w && cy >= z.y && cy <= z.y + z.h)
        .min_by(|p, q| (p.w * p.h).total_cmp(&(q.w * q.h)))
}

struct TreeNode {
    name: String,
    dir: bool,
    role: String,
    children: Vec<TreeNode>,
}

fn insert(nodes: &mut Vec<TreeNode>, segments: &[&str], dir: bool, role: &str) {
    let Some((first, rest)) = segments.split_first() else {
        return;
    };
    let last = rest.is_empty();
    let index = match nodes.iter().position(|n| n.name == *first && (n.dir || last)) {
        Some(i) => i,
        None => {
            nodes.push(TreeNode {
                name: first.to_string(),
                dir: !last || dir,
                role: String::new(),
                children: vec![],
            });
            nodes.len() - 1
        }
    };
    if last {
        nodes[index].role = role.to_string();
        nodes[index].dir |= dir;
    } else {
        insert(&mut nodes[index].children, rest, dir, role);
    }
}

fn draw(nodes: &[TreeNode], prefix: &str, out: &mut Vec<(String, String)>) {
    for (i, n) in nodes.iter().enumerate() {
        let last = i + 1 == nodes.len();
        let name = if n.dir {
            format!("{}/", n.name)
        } else {
            n.name.clone()
        };
        out.push((
            format!("{prefix}{}{name}", if last { "└── " } else { "├── " }),
            n.role.clone(),
        ));
        draw(
            &n.children,
            &format!("{prefix}{}", if last { "    " } else { "│   " }),
            out,
        );
    }
}

/// Arborescence lisible (`├──`), rôles alignés en commentaire.
pub fn render_tree(root: &str, tree: &[TreeEntry]) -> String {
    let mut nodes = vec![];
    for t in tree {
        let path = t.path.trim();
        let segments: Vec<&str> = path.trim_end_matches('/').split('/').collect();
        insert(&mut nodes, &segments, path.ends_with('/'), t.role.trim());
    }
    let mut lines = vec![];
    draw(&nodes, "", &mut lines);
    let width = lines
        .iter()
        .map(|(l, _)| l.chars().count())
        .max()
        .unwrap_or(0)
        .min(56);
    let mut out = format!(
        "{}\n",
        if root.is_empty() {
            "./".into()
        } else {
            format!("{}/", root.trim_end_matches('/'))
        }
    );
    for (line, role) in lines {
        if role.is_empty() {
            out.push_str(&format!("{line}\n"));
        } else {
            let pad = width.saturating_sub(line.chars().count()) + 2;
            out.push_str(&format!(
                "{line}{}# {}\n",
                " ".repeat(pad),
                role.replace('\n', " ")
            ));
        }
    }
    out
}

/// `ARCHITECTURE.md` : vue système (schéma Mermaid, cartes, liens), puis l'arborescence cible de
/// chaque service.
pub fn render_markdown(a: &Architecture, repo: &str) -> String {
    let mut md = String::new();
    md.push_str("# Architecture\n\n");
    md.push_str(&format!(
        "> Généré par Cadence depuis `{JSON_PATH}` ({repo}). Ne modifiez pas ce fichier à la main : \
         utilisez l'écran Architecture de Cadence (ou modifiez le JSON). Les IA de code suivent cette \
         architecture : arborescence de chaque service, règles et conventions.\n\n"
    ));
    md.push_str("## Système\n\n```mermaid\nflowchart LR\n");
    let node = |s: &Service| {
        let tech = if s.tech.is_empty() {
            String::new()
        } else {
            format!("<br/><small>{}</small>", s.tech.replace('"', "'"))
        };
        format!("{}[\"{}{}\"]", mermaid_id(&s.id), s.name.replace('"', "'"), tech)
    };
    for z in &a.zones {
        let inside: Vec<&Service> = a
            .services
            .iter()
            .filter(|s| zone_of(a, s).is_some_and(|x| x.id == z.id))
            .collect();
        if inside.is_empty() {
            continue;
        }
        md.push_str(&format!(
            "  subgraph {}[\"{}\"]\n",
            mermaid_id(&z.id),
            z.name.replace('"', "'")
        ));
        for s in inside {
            md.push_str(&format!("    {}\n", node(s)));
        }
        md.push_str("  end\n");
    }
    for s in a.services.iter().filter(|s| zone_of(a, s).is_none()) {
        md.push_str(&format!("  {}\n", node(s)));
    }
    for l in &a.links {
        if l.label.is_empty() {
            md.push_str(&format!("  {} --> {}\n", mermaid_id(&l.from), mermaid_id(&l.to)));
        } else {
            md.push_str(&format!(
                "  {} -->|{}| {}\n",
                mermaid_id(&l.from),
                l.label.replace('|', "/").replace('"', "'"),
                mermaid_id(&l.to)
            ));
        }
    }
    md.push_str("```\n\n| Carte | Nature | Technos | Dossier | Rôle |\n| --- | --- | --- | --- | --- |\n");
    for s in &a.services {
        let mut techs = vec![];
        if !s.tech.is_empty() {
            techs.push(format!("**{}**", cell(&s.tech)));
        }
        techs.extend(s.stack.iter().map(|t| cell(t)));
        md.push_str(&format!(
            "| **{}** (`{}`) | {} | {} | {} | {} |\n",
            cell(&s.name),
            s.id,
            kind_label(&s.kind),
            techs.join(", "),
            if s.path.is_empty() {
                "—".into()
            } else {
                format!("`{}`", s.path)
            },
            cell(&s.description)
        ));
    }
    let typed: Vec<&Link> = a
        .links
        .iter()
        .filter(|l| l.kind.is_some() || !l.details.is_empty() || !l.deps.is_empty())
        .collect();
    if !typed.is_empty() {
        let name = |id: &str| {
            a.services
                .iter()
                .find(|s| s.id == id)
                .map_or(id.to_string(), |s| s.name.clone())
        };
        md.push_str("\n### Liens\n\n| De | Vers | Nature | Détails | Dépendances précises |\n| --- | --- | --- | --- | --- |\n");
        for l in typed {
            let deps: Vec<String> = l.deps.iter().map(|d| format!("{} → {}", d.from, d.to)).collect();
            md.push_str(&format!(
                "| {} | {} | {} | {} | {} |\n",
                cell(&name(&l.from)),
                cell(&name(&l.to)),
                l.kind.as_deref().map_or(cell(&l.label), link_kind_label),
                cell(
                    &[l.details.as_str(), status_label(&l.status)]
                        .iter()
                        .filter(|x| !x.is_empty())
                        .cloned()
                        .collect::<Vec<_>>()
                        .join(" · ")
                ),
                if deps.is_empty() {
                    "—".into()
                } else {
                    deps.join(", ")
                }
            ));
        }
    }
    if !a.rules.is_empty() {
        md.push_str("\n### Règles du projet\n\n");
        for r in &a.rules {
            md.push_str(&format!("- {r}\n"));
        }
    }
    if !a.notes.is_empty() {
        md.push_str("\n### Notes\n\n");
        for n in &a.notes {
            md.push_str(&format!("- {}\n", n.text.replace('\n', " ")));
        }
    }
    for s in a
        .services
        .iter()
        .filter(|s| !s.tree.is_empty() || !s.rules.is_empty() || !s.conventions.is_empty() || has_schemas(s))
    {
        md.push_str(&format!("\n## {} (`{}`)\n\n", s.name, s.id));
        let mut meta = vec![kind_label(&s.kind).to_string()];
        if !s.tech.is_empty() {
            meta.push(s.tech.clone());
        }
        if !s.stack.is_empty() {
            meta.push(s.stack.join(", "));
        }
        if !s.path.is_empty() {
            meta.push(format!("`{}`", s.path));
        }
        if let Some(t) = &s.template {
            meta.push(format!("modèle « {t} »"));
        }
        md.push_str(&format!("{}\n\n", meta.join(" · ")));
        if !s.description.is_empty() {
            md.push_str(&format!("{}\n\n", s.description));
        }
        if !s.tree.is_empty() {
            md.push_str("**Arborescence cible**\n\n```text\n");
            md.push_str(&render_tree(&s.path, &s.tree));
            md.push_str("```\n\n`<nom>` : un dossier quelconque (un par domaine, par fonctionnalité…) ; `*` : n'importe quel nom ; `**` : n'importe quelle profondeur. Le code se range dans ces dossiers et fichiers ; un dossier absent du plan est un écart.\n");
        }
        if !s.rules.is_empty() {
            md.push_str("\n**Règles**\n\n");
            for r in &s.rules {
                md.push_str(&format!("- {r}\n"));
            }
        }
        if !s.conventions.is_empty() {
            md.push_str("\n**Conventions**\n\n");
            for c in &s.conventions {
                md.push_str(&format!("- {c}\n"));
            }
        }
        render_schemas(s, &mut md);
    }
    if !a.sequences.is_empty() {
        md.push_str("\n## Scénarios\n");
        for q in &a.sequences {
            md.push_str(&format!("\n### {}\n\n", q.name));
            if !q.description.is_empty() {
                md.push_str(&format!("{}\n\n", q.description));
            }
            md.push_str("```mermaid\nsequenceDiagram\n");
            let mut seen: Vec<&str> = vec![];
            for st in &q.steps {
                for c in [st.from.as_str(), st.to.as_str()] {
                    if !seen.contains(&c) {
                        seen.push(c);
                        let n = a
                            .services
                            .iter()
                            .find(|s| s.id == c)
                            .map_or(c, |s| s.name.as_str());
                        md.push_str(&format!(
                            "  participant {} as {}\n",
                            mermaid_id(c),
                            n.replace([';', '#'], " ")
                        ));
                    }
                }
            }
            for st in &q.steps {
                let mut label = st.label.replace([';', '#', '\n'], " ");
                if st.status.is_some() {
                    label = format!("{label} ({})", status_label(&st.status));
                }
                let (from, to) = (mermaid_id(&st.from), mermaid_id(&st.to));
                md.push_str(&format!(
                    "  {from}{}{to}: {label}\n",
                    if st.back { "-->>" } else { "->>" }
                ));
            }
            md.push_str("```\n");
        }
    }
    md
}

fn has_schemas(s: &Service) -> bool {
    !(s.groups.is_empty()
        && s.routes.is_empty()
        && s.tables.is_empty()
        && s.classes.is_empty()
        && s.screens.is_empty())
}

fn link_kind_label(kind: &str) -> String {
    match kind {
        "rest" => "REST",
        "graphql" => "GraphQL",
        "grpc" => "gRPC",
        "websocket" => "WebSocket",
        "sql" => "SQL",
        "cache" => "Cache",
        "file" => "File de messages",
        "evenement" => "Événements",
        "oauth" => "OAuth / SSO",
        "fichiers" => "Fichiers statiques",
        _ => "Autre",
    }
    .to_string()
}

fn status_label(status: &Option<String>) -> &'static str {
    match status.as_deref() {
        Some("manque") => "à coder",
        Some("hors_plan") => "hors plan",
        _ => "",
    }
}

/// Identifiant Mermaid sûr (lettres, chiffres, `_`).
fn mermaid_word(s: &str) -> String {
    let w: String = s
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if w.is_empty() { "x".into() } else { w }
}

/// Routes, tables (Mermaid erDiagram), classes (Mermaid classDiagram) et écrans d'une carte.
fn render_schemas(s: &Service, md: &mut String) {
    let group_name = |id: &str| -> String {
        if id.is_empty() {
            "Sans groupe".into()
        } else {
            s.groups
                .iter()
                .find(|g| g.id == id)
                .map_or(id.to_string(), |g| g.name.clone())
        }
    };
    let mut order: Vec<String> = s.groups.iter().map(|g| g.id.clone()).collect();
    order.push(String::new());
    if !s.routes.is_empty() {
        md.push_str(&format!("\n**Routes** ({})\n", s.routes.len()));
        for g in &order {
            let rs: Vec<&Route> = s.routes.iter().filter(|r| &r.group == g).collect();
            if rs.is_empty() {
                continue;
            }
            md.push_str(&format!(
                "\n*{}*\n\n| Méthode | Chemin | Rôle | Tables | Écart |\n| --- | --- | --- | --- | --- |\n",
                group_name(g)
            ));
            for r in rs {
                md.push_str(&format!(
                    "| {} | `{}` | {} | {} | {} |\n",
                    r.method,
                    r.path,
                    cell(&r.summary),
                    r.tables.join(", "),
                    status_label(&r.status)
                ));
            }
        }
    }
    if !s.tables.is_empty() {
        md.push_str(&format!("\n**Tables** ({})\n", s.tables.len()));
        for g in &order {
            let ts: Vec<&Table> = s.tables.iter().filter(|t| &t.group == g).collect();
            if ts.is_empty() {
                continue;
            }
            md.push_str(&format!("\n*{}*\n\n```mermaid\nerDiagram\n", group_name(g)));
            for t in &ts {
                md.push_str(&format!("  {} {{\n", mermaid_word(&t.name)));
                for c in &t.columns {
                    let key = match (c.pk, c.fk.is_some()) {
                        (true, true) => " PK, FK",
                        (true, false) => " PK",
                        (false, true) => " FK",
                        _ => "",
                    };
                    let kind = if c.kind.is_empty() {
                        "champ".into()
                    } else {
                        mermaid_word(&c.kind)
                    };
                    md.push_str(&format!("    {kind} {}{key}\n", mermaid_word(&c.name)));
                }
                md.push_str("  }\n");
            }
            for t in &ts {
                for c in t.columns.iter().filter(|c| c.fk.is_some()) {
                    md.push_str(&format!(
                        "  {} ||--o{{ {} : \"{}\"\n",
                        mermaid_word(c.fk.as_deref().unwrap_or_default()),
                        mermaid_word(&t.name),
                        mermaid_word(&c.name)
                    ));
                }
            }
            md.push_str("```\n");
            let gaps: Vec<String> = ts
                .iter()
                .flat_map(|t| {
                    let mut v = vec![];
                    if t.status.is_some() {
                        v.push(format!("`{}` : {}", t.name, status_label(&t.status)));
                    }
                    for c in t.columns.iter().filter(|c| c.status.is_some()) {
                        v.push(format!("`{}.{}` : {}", t.name, c.name, status_label(&c.status)));
                    }
                    v
                })
                .collect();
            if !gaps.is_empty() {
                md.push_str(&format!("\nÉcarts avec le code : {}.\n", gaps.join(", ")));
            }
        }
    }
    if !s.classes.is_empty() {
        md.push_str(&format!(
            "\n**Classes** ({})\n\n```mermaid\nclassDiagram\n",
            s.classes.len()
        ));
        for c in &s.classes {
            md.push_str(&format!("  class {} {{\n", mermaid_word(&c.name)));
            if !c.stereotype.is_empty() {
                md.push_str(&format!("    <<{}>>\n", mermaid_word(&c.stereotype)));
            }
            for line in c.attributes.iter().chain(&c.methods) {
                md.push_str(&format!("    {}\n", line.replace(['{', '}'], "")));
            }
            md.push_str("  }\n");
        }
        for c in &s.classes {
            for u in &c.uses {
                md.push_str(&format!("  {} ..> {}\n", mermaid_word(&c.name), mermaid_word(u)));
            }
        }
        md.push_str("```\n");
    }
    if !s.screens.is_empty() {
        md.push_str(&format!("\n**Écrans** ({})\n\n", s.screens.len()));
        for e in &s.screens {
            let gap = status_label(&e.status);
            md.push_str(&format!(
                "- **{}** ({}){}{}\n",
                e.name,
                group_name(&e.group),
                if e.calls.is_empty() {
                    String::new()
                } else {
                    format!(" : `{}`", e.calls.join("`, `"))
                },
                if gap.is_empty() {
                    String::new()
                } else {
                    format!(" — {gap}")
                }
            ));
        }
    }
}

/* ---------- Modèles ---------- */

/// Modèle prêt à appliquer : un système complet (`scope: system`) ou l'arborescence d'un service.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Template {
    pub id: String,
    pub name: String,
    /// `system` ou `service`.
    pub scope: String,
    pub description: String,
    /// Pour un modèle de service : technos du catalogue auxquelles il convient (`nestjs`).
    #[serde(default)]
    pub technos: Vec<String>,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub tree: Vec<TreeEntry>,
    #[serde(default)]
    pub rules: Vec<String>,
    #[serde(default)]
    pub conventions: Vec<String>,
    /// Pour un modèle de système.
    #[serde(default)]
    pub services: Vec<Service>,
    #[serde(default)]
    pub links: Vec<Link>,
    #[serde(default)]
    pub zones: Vec<Zone>,
}

/// Bibliothèque de modèles livrée avec le plugin (`templates.json`).
pub fn templates() -> Vec<Template> {
    serde_json::from_str(include_str!("templates.json")).unwrap_or_default()
}

/// Dossiers jamais comparés à l'arborescence (dépendances, sorties de build, outils).
const IGNORED_DIRS: [&str; 16] = [
    ".git",
    "node_modules",
    "dist",
    "build",
    "target",
    ".next",
    ".nuxt",
    ".svelte-kit",
    "coverage",
    "__pycache__",
    ".venv",
    "venv",
    "vendor",
    ".idea",
    ".vscode",
    ".turbo",
];

/// Fichiers et dossiers réels sous `root` (relatifs), dossiers terminés par `/`, à partir des
/// chemins de fichiers d'un arbre Git. Dossiers ignorés retirés ; au plus `limit` entrées.
pub fn real_entries(blobs: &[String], root: &str, limit: usize) -> (Vec<String>, bool) {
    let root = root.trim().trim_matches('/');
    let mut seen = HashSet::new();
    let mut out = vec![];
    let mut truncated = false;
    for path in blobs {
        let rel = if root.is_empty() {
            path.as_str()
        } else {
            match path.strip_prefix(root).and_then(|r| r.strip_prefix('/')) {
                Some(r) => r,
                None => continue,
            }
        };
        let segments: Vec<&str> = rel.split('/').collect();
        if segments.iter().any(|s| IGNORED_DIRS.contains(s)) {
            continue;
        }
        for depth in 1..segments.len() {
            let dir = format!("{}/", segments[..depth].join("/"));
            if seen.insert(dir.clone()) {
                out.push(dir);
            }
        }
        if seen.insert(rel.to_string()) {
            out.push(rel.to_string());
        }
        if out.len() >= limit {
            truncated = true;
            break;
        }
    }
    out.sort();
    (out, truncated)
}

/* ---------- Lecture et écriture dans le dépôt ---------- */

/// Où l'architecture a été lue.
#[derive(Debug, Clone, Serialize)]
pub struct Source {
    pub branch: String,
    /// Pull request ouverte de la branche `archi/…`, s'il y en a une.
    pub pull_request: Option<u32>,
    pub url: Option<String>,
}

impl crate::server::GestionProjet {
    /// PR ouverte d'une branche `archi/…` du dépôt : (numéro, branche, lien).
    async fn open_archi_pr(&self, repo: &str) -> Result<Option<(u32, String, String)>> {
        let prs = self
            .gh
            .get(
                &format!("/repos/{repo}/pulls"),
                &[("state", "open".into()), ("per_page", "100".into())],
            )
            .await?;
        Ok(prs.as_array().into_iter().flatten().find_map(|p| {
            let head = p["head"]["ref"].as_str()?;
            head.starts_with(BRANCH_PREFIX).then(|| {
                (
                    p["number"].as_u64().unwrap_or(0) as u32,
                    head.to_string(),
                    p["html_url"].as_str().unwrap_or("").to_string(),
                )
            })
        }))
    }

    /// Branche de base des modifications : release du sprint en cours, sinon branche par défaut.
    pub(crate) async fn archi_base(&self, repo: &str) -> Result<String> {
        if let Some(branch) = self
            .load_project(repo)
            .await?
            .and_then(|p| p.state.current().map(|c| c.branch()))
            && self.branch_sha(repo, &branch).await?.is_some()
        {
            return Ok(branch);
        }
        self.default_branch(repo).await
    }

    /// Architecture du dépôt : celle de la PR `archi/…` ouverte (modifications en cours de revue),
    /// sinon celle de la base. `None` si le dépôt n'en a pas encore.
    pub(crate) async fn load_architecture(&self, repo: &str) -> Result<(Option<Architecture>, Source)> {
        let pr = self.open_archi_pr(repo).await?;
        let branch = match &pr {
            Some((_, head, _)) => head.clone(),
            None => self.archi_base(repo).await?,
        };
        let source = Source {
            branch: branch.clone(),
            pull_request: pr.as_ref().map(|(n, _, _)| *n),
            url: pr.map(|(_, _, url)| url),
        };
        let exists = self
            .gh
            .get_opt(
                &format!("/repos/{repo}/contents/{JSON_PATH}"),
                &[("ref", branch.clone())],
            )
            .await?
            .is_some();
        if !exists {
            return Ok((None, source));
        }
        let bytes = self.file_bytes(repo, JSON_PATH, &branch).await?;
        Ok((Some(parse(&String::from_utf8_lossy(&bytes))?), source))
    }

    /// Écrit un fichier sur une branche (création ou mise à jour), un commit par fichier.
    async fn put_file(
        &self,
        repo: &str,
        path: &str,
        branch: &str,
        content: &str,
        message: &str,
    ) -> Result<()> {
        use base64::Engine as _;
        let sha = self
            .gh
            .get_opt(
                &format!("/repos/{repo}/contents/{path}"),
                &[("ref", branch.to_string())],
            )
            .await?
            .and_then(|f| f["sha"].as_str().map(str::to_string));
        let mut body = serde_json::json!({
            "message": message,
            "branch": branch,
            "content": base64::engine::general_purpose::STANDARD.encode(content.as_bytes()),
        });
        if let Some(sha) = sha {
            body["sha"] = serde_json::json!(sha);
        }
        self.gh
            .put(&format!("/repos/{repo}/contents/{path}"), &body)
            .await?;
        Ok(())
    }

    /// Enregistre l'architecture : commit du JSON et du Markdown sur la branche `archi/…` de la PR
    /// ouverte, ou sur une nouvelle branche partant de la base, puis PR (ouverte si besoin).
    pub(crate) async fn save_architecture(
        &self,
        repo: &str,
        a: &Architecture,
        message: &str,
    ) -> Result<Source> {
        validate(a)?;
        let message = message.trim();
        let message = if message.is_empty() {
            "mise à jour"
        } else {
            message
        };
        let _guard = self.engine_lock.lock().await;
        let open = self.open_archi_pr(repo).await?;
        let base = self.archi_base(repo).await?;
        let branch = match &open {
            Some((_, head, _)) => head.clone(),
            None => {
                let mut n = 1;
                let today = crate::sprint::today();
                let mut name = format!("{BRANCH_PREFIX}{today}");
                while self.branch_sha(repo, &name).await?.is_some() {
                    n += 1;
                    name = format!("{BRANCH_PREFIX}{today}-{n}");
                }
                self.ensure_branch(repo, &name, &base).await?;
                name
            }
        };
        let commit = format!("architecture: {message}");
        self.put_file(repo, JSON_PATH, &branch, &to_json(a), &commit)
            .await?;
        self.put_file(repo, MD_PATH, &branch, &render_markdown(a, repo), &commit)
            .await?;
        let (number, url) = match open {
            Some((n, _, url)) => (n, url),
            None => {
                let pr = self
                    .gh
                    .post(
                        &format!("/repos/{repo}/pulls"),
                        &serde_json::json!({
                            "title": format!("architecture : {message}"),
                            "head": branch,
                            "base": base,
                            "draft": false,
                            "body": "Modification de l'architecture du projet depuis l'écran Architecture de Cadence.\n\n\
                                     - `architecture/architecture.json` : la source, lue par les IA de code ;\n\
                                     - `architecture/ARCHITECTURE.md` : la version lisible (schéma Mermaid).\n\n\
                                     Les modifications suivantes s'ajoutent à cette PR tant qu'elle est ouverte.\n\n\
                                     _PR ouverte par Cadence (plugin Gestion de projet)._",
                        }),
                    )
                    .await?;
                (
                    pr["number"].as_u64().unwrap_or(0) as u32,
                    pr["html_url"].as_str().unwrap_or("").to_string(),
                )
            }
        };
        Ok(Source {
            branch,
            pull_request: Some(number),
            url: Some(url),
        })
    }
}

impl crate::server::GestionProjet {
    /// Fichiers et dossiers réels d'un service (`path`), sur la branche de base du code (release
    /// du sprint en cours, sinon branche par défaut) : (branche, entrées, tronqué).
    pub(crate) async fn read_service_files(
        &self,
        repo: &str,
        path: &str,
    ) -> Result<(String, Vec<String>, bool)> {
        let branch = self.archi_base(repo).await?;
        let tree = self
            .gh
            .get_opt(
                &format!("/repos/{repo}/git/trees/{branch}"),
                &[("recursive", "1".into())],
            )
            .await?
            .unwrap_or(serde_json::Value::Null);
        let blobs: Vec<String> = tree["tree"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|e| e["type"] == "blob")
            .filter_map(|e| e["path"].as_str().map(str::to_string))
            .collect();
        let (entries, mut truncated) = real_entries(&blobs, path, 4000);
        truncated |= tree["truncated"].as_bool().unwrap_or(false);
        Ok((branch, entries, truncated))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(id: &str, name: &str, kind: &str, tech: &str, path: &str) -> Service {
        Service {
            id: id.into(),
            name: name.into(),
            kind: kind.into(),
            tech: tech.into(),
            techno: None,
            stack: vec![],
            color: None,
            path: path.into(),
            description: String::new(),
            template: None,
            tree: vec![],
            rules: vec![],
            conventions: vec![],
            x: 0.0,
            y: 0.0,
            ..Default::default()
        }
    }

    fn sample() -> Architecture {
        let nest = templates().into_iter().find(|t| t.id == "nestjs").unwrap();
        let mut api = card("api", "API", "backend", "NestJS", "apps/api");
        api.techno = Some("nestjs".into());
        api.stack = vec!["typeorm".into(), "jest".into()];
        api.template = Some(nest.id.clone());
        api.tree = nest.tree.clone();
        api.rules = nest.rules.clone();
        api.x = 300.0;
        api.y = 40.0;
        let mut nginx = card("nginx", "Nginx", "proxy", "Nginx", "deploy/nginx");
        nginx.x = 0.4;
        nginx.y = 40.0;
        Architecture {
            version: VERSION,
            services: vec![nginx, api],
            links: vec![Link {
                from: "nginx".into(),
                to: "api".into(),
                label: "REST /api".into(),
                ..Default::default()
            }],
            zones: vec![Zone {
                id: "serveur".into(),
                name: "Serveur OVH".into(),
                x: 260.0,
                y: 0.0,
                w: 400.0,
                h: 200.0,
                color: Some("#3366ff".into()),
            }],
            notes: vec![Note {
                id: "n1".into(),
                text: "Tout passe par Nginx.".into(),
                x: 0.0,
                y: 300.0,
            }],
            rules: vec!["Pas de secret dans le dépôt.".into()],
            sequences: vec![],
        }
    }

    #[test]
    fn ships_valid_templates() {
        let all = templates();
        assert!(all.len() >= 20, "{} modèles", all.len());
        let mut ids = HashSet::new();
        for t in &all {
            assert!(ids.insert(t.id.clone()), "modèle en double {}", t.id);
            let a = if t.scope == "system" {
                Architecture {
                    version: VERSION,
                    services: t.services.clone(),
                    links: t.links.clone(),
                    zones: t.zones.clone(),
                    notes: vec![],
                    rules: t.rules.clone(),
                    sequences: vec![],
                }
            } else {
                assert!(!t.tree.is_empty(), "modèle {} sans arborescence", t.id);
                let mut s = card("svc", "Service", &t.kind, "", "");
                s.tree = t.tree.clone();
                s.rules = t.rules.clone();
                s.conventions = t.conventions.clone();
                Architecture {
                    version: VERSION,
                    services: vec![s],
                    ..Default::default()
                }
            };
            validate(&a).unwrap_or_else(|e| panic!("modèle {} : {e}", t.id));
        }
    }

    #[test]
    fn renders_markdown_with_zones_and_trees() {
        let a = sample();
        validate(&a).unwrap();
        let md = render_markdown(&a, "me/app");
        assert!(md.contains("flowchart LR"));
        assert!(
            md.contains("  subgraph serveur[\"Serveur OVH\"]\n    api["),
            "{md}"
        );
        assert!(md.contains("  nginx -->|REST /api| api"));
        assert!(
            md.contains("| **API** (`api`) | Back-end | **NestJS**, typeorm, jest | `apps/api` |"),
            "{md}"
        );
        assert!(md.contains("## API (`api`)"));
        assert!(md.contains("```text\napps/api/\n├── src/"), "{md}");
        assert!(md.contains("Tout passe par Nginx."));
        let back = parse(&to_json(&a)).unwrap();
        assert_eq!(back.services[0].x, 0.0, "positions arrondies");
        assert_eq!(back.services[1], a.services[1]);
    }

    #[test]
    fn draws_a_tree() {
        let tree = vec![
            TreeEntry {
                path: "src/".into(),
                role: "Code".into(),
            },
            TreeEntry {
                path: "src/<domaine>/dto/".into(),
                role: "DTO".into(),
            },
            TreeEntry {
                path: "src/main.ts".into(),
                role: String::new(),
            },
            TreeEntry {
                path: "test/".into(),
                role: "Tests e2e".into(),
            },
        ];
        let out = render_tree("apps/api/", &tree);
        let lines: Vec<&str> = out.lines().collect();
        assert_eq!(lines[0], "apps/api/");
        assert!(
            lines[1].starts_with("├── src/") && lines[1].ends_with("# Code"),
            "{out}"
        );
        assert!(lines[2].starts_with("│   ├── <domaine>/"), "{out}");
        assert!(
            lines[3].starts_with("│   │   └── dto/") && lines[3].ends_with("# DTO"),
            "{out}"
        );
        assert_eq!(lines[4], "│   └── main.ts");
        assert!(lines[5].starts_with("└── test/"), "{out}");
    }

    #[test]
    fn reads_the_first_format() {
        let v1 = r#"{ "version": 1, "services": [ { "id": "api", "name": "API", "kind": "backend",
            "layers": [
              { "id": "controller", "name": "Controller", "path": "src/controllers/", "role": "HTTP", "uses": ["service"] },
              { "id": "service", "name": "Service", "path": "src/services/", "role": "", "uses": [] }
            ] } ], "links": [] }"#;
        let a = parse(v1).unwrap();
        assert_eq!(a.version, VERSION);
        let s = &a.services[0];
        assert!(s.layers.is_empty());
        assert_eq!(s.tree[0].path, "src/controllers/");
        assert_eq!(s.tree[0].role, "Controller : HTTP");
        assert_eq!(s.tree[1].role, "Service");
        assert!(
            s.rules
                .contains(&"Controller n'utilise que : Service.".to_string())
        );
        assert!(!to_json(&a).contains("layers"));
        validate(&a).unwrap();
    }

    #[test]
    fn lists_real_entries_under_a_service() {
        let blobs: Vec<String> = [
            "apps/api/src/main.ts",
            "apps/api/src/users/users.controller.ts",
            "apps/api/node_modules/x/index.js",
            "apps/web/src/main.tsx",
            "README.md",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        let (entries, truncated) = real_entries(&blobs, "apps/api/", 100);
        assert!(!truncated);
        assert_eq!(
            entries,
            [
                "src/",
                "src/main.ts",
                "src/users/",
                "src/users/users.controller.ts"
            ]
        );
        let (all, _) = real_entries(&blobs, "", 100);
        assert!(all.contains(&"README.md".to_string()) && all.contains(&"apps/web/".to_string()));
        let (_, truncated) = real_entries(&blobs, "", 3);
        assert!(truncated);
    }

    #[test]
    fn explains_what_is_wrong() {
        let err = |a: &Architecture| validate(a).unwrap_err().to_string();
        let mut a = sample();
        a.links[0].to = "db".into();
        assert!(err(&a).contains("la carte « db » n'existe pas"));
        let mut a = sample();
        a.services[1].tree.push(TreeEntry {
            path: "../secret/".into(),
            role: String::new(),
        });
        assert!(err(&a).contains("Chemin invalide"), "{}", err(&a));
        let mut a = sample();
        let dup = a.services[1].tree[0].clone();
        a.services[1].tree.push(dup);
        assert!(err(&a).contains("Chemin en double"), "{}", err(&a));
        let mut a = sample();
        a.services[0].kind = "serveur".into();
        assert!(err(&a).contains("Nature inconnue"));
        let mut a = sample();
        a.services[1].id = "Api".into();
        assert!(err(&a).contains("Identifiant de carte invalide"));
        let mut a = sample();
        a.zones[0].color = Some("bleu".into());
        assert!(err(&a).contains("Couleur invalide"));
        let mut a = sample();
        a.notes[0].id = "api".into();
        assert!(err(&a).contains("déjà pris"));
    }

    /// API et base avec modules, routes, tables, classes ; un front avec ses écrans ; un scénario.
    fn with_schemas() -> Architecture {
        let mut web = card("web", "Front", "frontend", "React", "apps/web");
        web.groups = vec![Group {
            id: "commandes".into(),
            name: "Commandes".into(),
            ..Default::default()
        }];
        web.screens = vec![Screen {
            name: "Panier".into(),
            group: "commandes".into(),
            calls: vec!["POST /commandes".into()],
            ..Default::default()
        }];
        let mut api = card("api", "API", "backend", "NestJS", "apps/api");
        api.groups = vec![Group {
            id: "commandes".into(),
            name: "Commandes".into(),
            ..Default::default()
        }];
        api.routes = vec![
            Route {
                method: "POST".into(),
                path: "/commandes".into(),
                group: "commandes".into(),
                tables: vec!["commandes".into()],
                ..Default::default()
            },
            Route {
                method: "PATCH".into(),
                path: "/commandes/:id/statut".into(),
                group: "commandes".into(),
                status: Some("manque".into()),
                ..Default::default()
            },
        ];
        api.classes = vec![Class {
            name: "CommandesService".into(),
            group: "commandes".into(),
            stereotype: "service".into(),
            methods: vec!["create(dto): Commande".into()],
            uses: vec!["CommandesRepository".into()],
            ..Default::default()
        }];
        let mut db = card("db", "Base", "database", "PostgreSQL", "");
        db.groups = vec![Group {
            id: "ventes".into(),
            name: "Ventes".into(),
            ..Default::default()
        }];
        db.tables = vec![
            Table {
                name: "clients".into(),
                group: "ventes".into(),
                columns: vec![Column {
                    name: "id".into(),
                    kind: "uuid".into(),
                    pk: true,
                    ..Default::default()
                }],
                ..Default::default()
            },
            Table {
                name: "commandes".into(),
                group: "ventes".into(),
                columns: vec![
                    Column {
                        name: "id".into(),
                        kind: "uuid".into(),
                        pk: true,
                        ..Default::default()
                    },
                    Column {
                        name: "client_id".into(),
                        kind: "uuid".into(),
                        fk: Some("clients".into()),
                        ..Default::default()
                    },
                    Column {
                        name: "reference".into(),
                        kind: "text".into(),
                        status: Some("hors_plan".into()),
                        ..Default::default()
                    },
                ],
                ..Default::default()
            },
        ];
        Architecture {
            version: VERSION,
            services: vec![web, api, db],
            links: vec![
                Link {
                    from: "web".into(),
                    to: "api".into(),
                    kind: Some("rest".into()),
                    details: "HTTPS, JSON".into(),
                    ..Default::default()
                },
                Link {
                    from: "api".into(),
                    to: "db".into(),
                    kind: Some("sql".into()),
                    deps: vec![Dep {
                        from: "commandes".into(),
                        to: "ventes".into(),
                    }],
                    ..Default::default()
                },
            ],
            sequences: vec![Sequence {
                id: "commander".into(),
                name: "Passer une commande".into(),
                steps: vec![
                    Step {
                        from: "web".into(),
                        from_group: "commandes".into(),
                        to: "api".into(),
                        to_group: "commandes".into(),
                        label: "POST /commandes".into(),
                        ..Default::default()
                    },
                    Step {
                        from: "api".into(),
                        to: "db".into(),
                        to_group: "ventes".into(),
                        label: "INSERT commandes".into(),
                        ..Default::default()
                    },
                    Step {
                        from: "api".into(),
                        to: "web".into(),
                        label: "201".into(),
                        back: true,
                        ..Default::default()
                    },
                ],
                ..Default::default()
            }],
            ..Default::default()
        }
    }

    #[test]
    fn keeps_link_route_and_waypoints() {
        let mut a = with_schemas();
        a.links[0].route = Some("angles".into());
        a.links[0].waypoints = vec![Point { x: 120.0, y: -40.0 }, Point { x: 120.0, y: 300.0 }];
        validate(&a).unwrap();
        let json = serde_json::to_string(&a).unwrap();
        assert!(json.contains(r#""route":"angles""#), "{json}");
        let back: Architecture = serde_json::from_str(&json).unwrap();
        assert_eq!(back.links[0].waypoints, a.links[0].waypoints);
        // Sans tracé ni point : rien d'écrit (le format reste celui d'avant).
        let plain = serde_json::to_string(&a.links[1]).unwrap();
        assert!(
            !plain.contains("route") && !plain.contains("waypoints"),
            "{plain}"
        );
    }

    #[test]
    fn validates_schemas() {
        let a = with_schemas();
        validate(&a).unwrap();
        let bad = |f: &dyn Fn(&mut Architecture), want: &str| {
            let mut b = with_schemas();
            f(&mut b);
            let e = validate(&b).unwrap_err().to_string();
            assert!(e.contains(want), "{e}");
        };
        bad(
            &|b| b.services[1].routes[0].group = "inconnu".into(),
            "groupe inconnu",
        );
        bad(
            &|b| {
                b.services[1].routes[1].method = "POST".into();
                b.services[1].routes[1].path = "/commandes".into();
            },
            "Route en double",
        );
        bad(
            &|b| b.services[1].routes[1].method = "FETCH".into(),
            "méthode inconnue",
        );
        bad(
            &|b| b.services[1].routes[0].path = "commandes".into(),
            "commencer par /",
        );
        bad(
            &|b| b.services[2].tables[1].columns[2].status = Some("absent".into()),
            "Écart inconnu",
        );
        bad(&|b| b.links[0].kind = Some("ftp".into()), "nature inconnue");
        bad(&|b| b.links[0].route = Some("zigzag".into()), "tracé inconnu");
        bad(
            &|b| b.links[0].waypoints = vec![Point { x: f64::NAN, y: 0.0 }],
            "point de passage invalide",
        );
        bad(&|b| b.links[1].deps[0].to = "rien".into(), "groupe inconnu");
        bad(
            &|b| b.sequences[0].steps[1].to_group = "rien".into(),
            "n'a pas de groupe",
        );
        bad(&|b| b.sequences[0].steps[0].from = "rien".into(), "n'existe pas");
        bad(
            &|b| {
                b.services[0].groups.push(Group {
                    id: "commandes".into(),
                    name: "x".into(),
                    ..Default::default()
                })
            },
            "Groupe en double",
        );
    }

    #[test]
    fn round_trips_schemas_without_noise() {
        let a = with_schemas();
        let json = to_json(&a);
        assert_eq!(parse(&json).unwrap(), a);
        // Les champs vides ne s'écrivent pas : une architecture sans schémas reste identique.
        let plain = to_json(&sample());
        for key in [
            "groups",
            "routes",
            "tables",
            "sequences",
            "\"deps\"",
            "\"status\"",
        ] {
            assert!(!plain.contains(key), "{key} écrit pour rien");
        }
        assert!(json.contains("\"type\": \"uuid\""));
    }

    #[test]
    fn renders_schemas_in_mermaid() {
        let md = render_markdown(&with_schemas(), "me/app");
        assert!(md.contains("erDiagram"));
        assert!(md.contains("    uuid client_id FK"));
        assert!(md.contains("  clients ||--o{ commandes : \"client_id\""));
        assert!(md.contains("classDiagram"));
        assert!(md.contains("    <<service>>"));
        assert!(md.contains("  CommandesService ..> CommandesRepository"));
        assert!(md.contains("| PATCH | `/commandes/:id/statut` |  |  | à coder |"));
        assert!(md.contains("`commandes.reference` : hors plan"));
        assert!(md.contains("sequenceDiagram"));
        assert!(md.contains("  web->>api: POST /commandes"));
        assert!(md.contains("  api-->>web: 201"));
        assert!(md.contains("| Front | API | REST | HTTPS, JSON | — |"));
        assert!(md.contains("commandes → ventes"));
        assert!(md.contains("- **Panier** (Commandes) : `POST /commandes`"));
    }
}
