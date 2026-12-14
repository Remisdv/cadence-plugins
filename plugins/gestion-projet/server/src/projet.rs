//! Sprints automatiques : état partagé du projet et planification (fonctions pures).
//!
//! L'état vit dans une issue GitHub du dépôt, label `cadence/sprints` : toute l'équipe le voit et
//! chaque Cadence ouvert le fait avancer. L'issue est masquée dans les listes d'issues. Son corps
//! est un texte lisible suivi d'un bloc ```json``` (`ProjectState`), seule partie lue.
//!
//! Règles :
//! - un sprint = une version (milestone daté `0.2.0`) et une branche `release/0.2.0` ; les
//!   branches `feat/…` partent de la branche de release et y sont fusionnées ;
//! - à la création, un sprint prend les issues sans version par priorité (0 = socle, puis 1 à 5,
//!   sans priorité en dernier), dans la limite de sa capacité en story points, en respectant les
//!   dépendances (« Dépend de #12 ») ; une issue sans story points compte pour `DEFAULT_POINTS` ;
//! - capacité = rythme (SP fermés par jour sur les trois derniers sprints, ou le rythme saisi au
//!   démarrage) × durée ; un sprint fini en avance tire les issues suivantes ;
//! - à l'échéance, les issues ouvertes passent en tête du sprint suivant (leur poids réduit la
//!   place des nouvelles), la branche de release est fusionnée dans la branche par défaut.
//!
//! Roadmap : des **jalons** (nom clair, description, issues) rangés dans l'état (ni branche ni
//! milestone). Leur ordre nourrit les sprints : le remplissage prend d'abord les issues du premier
//! jalon, puis du suivant…, puis les issues sans jalon, chaque groupe par priorité. La prévision
//! simule les sprints à venir de la même façon au rythme moyen, puis aux rythmes haut et bas pour
//! la fourchette : un jalon finit avec le sprint qui prend sa dernière issue ouverte.

use std::collections::{HashMap, HashSet};

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};

use crate::categories::CategoryConfig;
use crate::model::Issue;
use crate::sprint::{add_days, days_between};

/// Label de l'issue d'état.
pub const STATE_LABEL: &str = "cadence/sprints";
/// Titre de l'issue d'état.
pub const STATE_TITLE: &str = "Sprints automatiques (Cadence)";
/// Poids d'une issue sans story points.
pub const DEFAULT_POINTS: u32 = 3;
/// Bornes de la durée d'un sprint, en jours (un sprint d'un jour commence et finit le même jour).
pub const MIN_DAYS: u32 = 1;
pub const MAX_DAYS: u32 = 90;
/// Rythme proposé tant qu'aucun sprint n'est terminé : 10 story points par semaine.
pub const START_POINTS_PER_DAY: f32 = 10.0 / 7.0;
/// Sprints terminés pris en compte dans le rythme.
const RATE_WINDOW: usize = 3;
const MARKER: &str = "<!-- cadence:sprints -->";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RunStatus {
    /// Pas encore démarrés : l'état ne porte que les jalons de la roadmap.
    Idle,
    Running,
    Paused,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReleaseStatus {
    /// Fusion de `release/x` dans la branche par défaut à faire (CI en cours, PR à créer…).
    Pending,
    /// Fusionnée et taguée.
    Merged,
    /// Rien à livrer : la branche n'a aucun commit de plus que la branche par défaut.
    Empty,
    /// Bloquée (CI en échec, conflit, PR encore ouvertes vers la branche) : nouvel essai à chaque passe.
    Blocked,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ReleaseRecord {
    pub status: ReleaseStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pull_request: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    /// Aucune vérification (checks, statuts) sur la PR de release : l'écran propose de la
    /// fusionner tout de suite plutôt que d'attendre une CI qui ne viendra pas.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub no_ci: bool,
    /// Instant (ISO, UTC) où Cadence a constaté la fusion de la PR de release : historique des
    /// sprints terminés et bandeau « Release livrée » de l'écran (R09).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub merged_at: Option<String>,
}

impl ReleaseRecord {
    pub fn pending() -> Self {
        ReleaseRecord {
            status: ReleaseStatus::Pending,
            pull_request: None,
            tag: None,
            message: None,
            no_ci: false,
            merged_at: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SprintRecord {
    /// Version semver, titre du milestone.
    pub version: String,
    pub start_on: String,
    pub due_on: String,
    /// Jours de pause pendant ce sprint (l'échéance a été repoussée d'autant).
    #[serde(default)]
    pub paused_days: u32,
    /// Capacité visée, en story points.
    pub capacity: u32,
    /// Remplissage initial fait (les issues reportées y sont déjà).
    #[serde(default)]
    pub filled: bool,
    /// Issues reportées depuis le sprint précédent.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub carried: Vec<u32>,
    /// Story points fermés, relevés à la fin du sprint.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub done_points: Option<u32>,
    /// Portée du sprint à sa clôture (story points de toutes ses issues, ouvertes et fermées) :
    /// le « fait / portée » des sprints terminés (la capacité visée peut valoir 0 sur un vieux
    /// sprint).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope_points: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended_on: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub release: Option<ReleaseRecord>,
}

impl SprintRecord {
    pub fn branch(&self) -> String {
        release_branch(&self.version)
    }

    /// Jours de travail effectifs (pauses retirées), au moins un. La clôture (`ended_on`) a lieu
    /// le lendemain du dernier jour ; sans clôture, le sprint court jusqu'à son échéance incluse.
    pub fn working_days(&self) -> u32 {
        let end = match &self.ended_on {
            Some(ended) => ended.clone(),
            None => add_days(&self.due_on, 1).unwrap_or_else(|| self.due_on.clone()),
        };
        let days = days_between(&self.start_on, &end).unwrap_or(0) - i64::from(self.paused_days);
        days.max(1) as u32
    }
}

/// Jalon de la roadmap : un objectif nommé, atteint en un ou plusieurs sprints.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Jalon {
    /// Identifiant stable (`mvp`, `beta-publique`), tiré du nom à la création.
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    /// Issues du jalon (une issue appartient à un seul jalon).
    #[serde(default)]
    pub issues: Vec<u32>,
    /// Début fixé par la cheffe de projet (AAAA-MM-JJ) ; absent : estimé par les sprints.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<String>,
    /// Échéance fixée (AAAA-MM-JJ, dernier jour inclus) ; absente : fin estimée au rythme.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesignStatus {
    /// Lien enregistré, fichiers pas encore dans le dépôt.
    Pending,
    /// Fichiers commités sous `path` (branche `ref`).
    Imported,
}

/// Design de Claude Design : lien d'origine et, une fois importé, ses fichiers dans le dépôt.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Design {
    pub id: String,
    pub name: String,
    /// Lien claude.ai du design.
    pub url: String,
    pub status: DesignStatus,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// Dossier des fichiers dans le dépôt (`design/<id>`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Branche où les fichiers ont été commités (avant fusion dans la base).
    #[serde(default, rename = "ref", skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    /// Fichier à afficher d'abord (`index.html`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry: Option<String>,
    pub added_on: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub imported_on: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProjectState {
    pub status: RunStatus,
    pub duration_days: u32,
    /// Rythme de départ (capacité saisie / durée), utilisé tant qu'aucun sprint n'est terminé.
    pub initial_points_per_day: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paused_since: Option<String>,
    /// Sprints, du plus ancien au sprint en cours (le dernier).
    #[serde(default)]
    pub sprints: Vec<SprintRecord>,
    /// Jalons de la roadmap, dans l'ordre d'affichage.
    #[serde(default)]
    pub jalons: Vec<Jalon>,
    /// Designs (Claude Design) du projet.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub designs: Vec<Design>,
    /// Catégories d'issues propres au dépôt (ajouts et masquages ; voir `categories`).
    #[serde(default, skip_serializing_if = "CategoryConfig::is_empty")]
    pub categories: CategoryConfig,
}

impl ProjectState {
    pub fn current(&self) -> Option<&SprintRecord> {
        self.sprints.last()
    }

    pub fn current_mut(&mut self) -> Option<&mut SprintRecord> {
        self.sprints.last_mut()
    }

    /// Sprints démarrés (« Démarrer le projet » fait) ; une issue d'état « idle » ne porte que
    /// les jalons et les designs.
    pub fn started(&self) -> bool {
        self.status != RunStatus::Idle && !self.sprints.is_empty()
    }

    /// Story points par jour : trois derniers sprints terminés, sinon le rythme de départ.
    pub fn points_per_day(&self) -> f32 {
        let ended: Vec<&SprintRecord> = self
            .sprints
            .iter()
            .filter(|s| s.done_points.is_some())
            .rev()
            .take(RATE_WINDOW)
            .collect();
        if ended.is_empty() {
            return self.initial_points_per_day;
        }
        let done: u32 = ended.iter().filter_map(|s| s.done_points).sum();
        let days: u32 = ended.iter().map(|s| s.working_days()).sum();
        done as f32 / days.max(1) as f32
    }

    /// Capacité d'un sprint de la durée réglée, au rythme actuel.
    pub fn next_capacity(&self) -> u32 {
        capacity_for(self.points_per_day(), self.duration_days)
    }

    /// Rythmes (bas, moyen, haut) de la fourchette des dates : le moins bon et le meilleur des
    /// trois derniers sprints ; sans historique, ±40 % puis ±25 % après un premier sprint.
    pub fn rate_range(&self) -> (f32, f32, f32) {
        let avg = self.points_per_day();
        let rates: Vec<f32> = self
            .sprints
            .iter()
            .filter_map(|s| s.done_points.map(|d| d as f32 / s.working_days() as f32))
            .rev()
            .take(RATE_WINDOW)
            .collect();
        match rates.len() {
            0 => (avg * 0.6, avg, avg * 1.4),
            1 => (avg * 0.75, avg, avg * 1.25),
            _ => {
                let low = rates.iter().copied().fold(f32::INFINITY, f32::min);
                let high = rates.iter().copied().fold(0.0, f32::max);
                (low.min(avg), avg, high.max(avg))
            }
        }
    }

    /// Rang de jalon de chaque issue rangée dans un jalon (0 = premier jalon de la roadmap).
    pub fn jalon_order(&self) -> HashMap<u32, usize> {
        let mut out = HashMap::new();
        for (k, j) in self.jalons.iter().enumerate() {
            for n in &j.issues {
                out.entry(*n).or_insert(k);
            }
        }
        out
    }

    pub fn jalon(&self, id: &str) -> Option<&Jalon> {
        self.jalons.iter().find(|j| j.id == id)
    }

    /// Identifiant libre tiré d'un nom (`MVP privé` → `mvp-prive`, puis `mvp-prive-2`…).
    pub fn new_jalon_id(&self, name: &str) -> String {
        unique_id(name, "jalon", |id| self.jalon(id).is_some())
    }

    pub fn design(&self, id: &str) -> Option<&Design> {
        self.designs.iter().find(|d| d.id == id)
    }

    pub fn new_design_id(&self, name: &str) -> String {
        unique_id(name, "design", |id| self.design(id).is_some())
    }

    /// Range des issues dans un jalon (et les retire de tout autre jalon), en retire d'autres.
    pub fn assign(&mut self, id: &str, add: &[u32], remove: &[u32]) -> Result<()> {
        if self.jalon(id).is_none() {
            bail!("Jalon « {id} » introuvable.");
        }
        for j in &mut self.jalons {
            if j.id == id {
                j.issues.retain(|n| !remove.contains(n));
                for n in add {
                    if !j.issues.contains(n) {
                        j.issues.push(*n);
                    }
                }
            } else {
                j.issues.retain(|n| !add.contains(n));
            }
        }
        Ok(())
    }
}

/// Identifiant tiré d'un nom, suffixé (`-2`, `-3`…) tant que `taken` le refuse.
fn unique_id(name: &str, fallback: &str, taken: impl Fn(&str) -> bool) -> String {
    let base = slug(name);
    let base = if base.is_empty() {
        fallback.to_string()
    } else {
        base
    };
    let mut id = base.clone();
    let mut n = 2;
    while taken(&id) {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}

/// `MVP privé : l'essentiel` → `mvp-prive-l-essentiel`.
pub fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.to_lowercase().chars() {
        let c = match c {
            'à' | 'â' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' => 'i',
            'ô' | 'ö' => 'o',
            'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            c => c,
        };
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    out.trim_end_matches('-').chars().take(40).collect()
}

/// Capacité d'un sprint : rythme × jours, arrondie, jamais sous un story point (un rythme lent
/// sur un sprint d'un jour donnait 0 SP). Le remplissage prend de toute façon au moins une issue.
pub fn capacity_for(points_per_day: f32, days: u32) -> u32 {
    (points_per_day * days as f32).round().max(1.0) as u32
}

pub fn release_branch(version: &str) -> String {
    format!("release/{version}")
}

pub fn check_duration(days: u32) -> Result<u32> {
    if !(MIN_DAYS..=MAX_DAYS).contains(&days) {
        bail!("Durée de sprint invalide : {days} jours (de {MIN_DAYS} à {MAX_DAYS}).");
    }
    Ok(days)
}

/// Capacité proposée pour un premier sprint de `days` jours (au moins un story point).
pub fn start_capacity(days: u32) -> u32 {
    capacity_for(START_POINTS_PER_DAY, days)
}

/// Échéance d'un sprint : son dernier jour, inclus (début + durée − 1, plus les pauses), jamais
/// avant `today`. Un sprint d'un jour finit le jour où il commence ; le suivant part le lendemain.
pub fn due_for(start_on: &str, duration_days: u32, paused_days: u32, today: &str) -> String {
    let last = i64::from(duration_days.max(1)) - 1 + i64::from(paused_days);
    let due = add_days(start_on, last).unwrap_or_else(|| today.into());
    if due.as_str() < today {
        today.to_string()
    } else {
        due
    }
}

/* ---------- Issue d'état ---------- */

/// Corps de l'issue d'état : explication lisible, résumé, puis l'état en JSON.
pub fn render_body(state: &ProjectState) -> String {
    let status = match (&state.status, &state.paused_since) {
        (RunStatus::Paused, Some(since)) => format!("en pause depuis le {since}"),
        (RunStatus::Paused, None) => "en pause".into(),
        (RunStatus::Running, _) => "en cours".into(),
        (RunStatus::Idle, _) => "pas encore démarrés".into(),
    };
    let jalons = if state.jalons.is_empty() {
        "aucun".to_string()
    } else {
        state
            .jalons
            .iter()
            .map(|j| format!("{} ({} issues)", j.name, j.issues.len()))
            .collect::<Vec<_>>()
            .join(", ")
    };
    let current = state
        .current()
        .map(|s| {
            format!(
                "{} (du {} au {}, branche `{}`)",
                s.version,
                s.start_on,
                s.due_on,
                s.branch()
            )
        })
        .unwrap_or_else(|| "aucun".into());
    let json = serde_json::to_string_pretty(state).unwrap_or_else(|_| "{}".into());
    format!(
        "{MARKER}\n\
         Cette issue est gérée par le plugin **Gestion de projet** de Cadence : elle garde, pour toute \
         l'équipe, l'état des sprints automatiques de ce dépôt. Elle est masquée dans l'écran Issues. \
         Ne la fermez pas et ne modifiez pas le bloc JSON à la main : utilisez l'écran « Sprint en \
         cours » de Cadence (démarrer, mettre en pause, changer la durée) et l'écran « Roadmap » \
         (jalons).\n\n\
         - Sprints : {status}\n\
         - Durée d'un sprint : {} jours\n\
         - Sprint en cours : {current}\n\
         - Jalons : {jalons}\n\
         - Designs : {}\n\n\
         ```json\n{json}\n```\n",
        state.duration_days,
        state.designs.len()
    )
}

/// État lu dans le corps de l'issue (le bloc ```json``` après le marqueur).
pub fn parse_body(body: &str) -> Result<ProjectState> {
    let start = body
        .find("```json")
        .context("bloc JSON des sprints absent de l'issue d'état")?;
    let rest = &body[start + "```json".len()..];
    let end = rest.find("```").context("bloc JSON des sprints non terminé")?;
    serde_json::from_str(rest[..end].trim()).context("état des sprints illisible dans l'issue d'état")
}

/* ---------- Planification ---------- */

/// Issues dont celle-ci dépend : les `#n` des lignes qui mentionnent une dépendance, ou de la
/// section « Dépendances ».
pub fn dependencies(body: &str) -> Vec<u32> {
    let mut out = Vec::new();
    let mut in_section = false;
    for line in body.lines() {
        let trimmed = line.trim();
        if let Some(title) = trimmed.strip_prefix("##") {
            in_section = title
                .trim_start_matches('#')
                .trim()
                .to_lowercase()
                .starts_with("dépendance");
            continue;
        }
        let lower = trimmed.to_lowercase();
        if in_section || lower.contains("dépend de") || lower.contains("depends on") {
            for n in issue_refs(trimmed) {
                if !out.contains(&n) {
                    out.push(n);
                }
            }
        }
    }
    out
}

/// `#12` d'une ligne de texte (pas les ancres `owner/repo#12` d'autres dépôts).
fn issue_refs(line: &str) -> Vec<u32> {
    let bytes = line.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'#' && (i == 0 || !(bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'/')) {
            let digits: String = line[i + 1..].chars().take_while(char::is_ascii_digit).collect();
            if let Ok(n) = digits.parse::<u32>() {
                out.push(n);
            }
            i += 1 + digits.len();
        } else {
            i += 1;
        }
    }
    out
}

/// Poids d'une issue dans la capacité.
pub fn weight(issue: &Issue) -> u32 {
    issue.points.unwrap_or(DEFAULT_POINTS)
}

/// Rang de remplissage : ordre des jalons de la roadmap (`order`, issue → rang du jalon ; sans
/// jalon après tous les jalons), puis priorité (0 = socle d'abord, sans priorité en dernier), puis
/// numéro.
pub fn rank(issue: &Issue, order: &HashMap<u32, usize>) -> (usize, u8, u32) {
    (
        order.get(&issue.number).copied().unwrap_or(usize::MAX),
        issue.priority.unwrap_or(crate::model::LOWEST_PRIORITY + 1),
        issue.number,
    )
}

/// Issues à ajouter au sprint, dans l'ordre de `rank` (jalons, priorité, numéro), tant qu'elles tiennent
/// dans `budget` story points. Une issue dont une dépendance est ouverte hors du sprint attend.
/// `at_least_one` : une issue plus grosse que le budget est prise si rien d'autre n'entre.
///
/// - `backlog` : candidates (issues ouvertes sans version, avec leur description) ;
/// - `open` : numéros de toutes les issues ouvertes du dépôt ;
/// - `in_sprint` : numéros des issues déjà dans le sprint ;
/// - `order` : rang du jalon de chaque issue (`ProjectState::jalon_order`).
pub fn select(
    backlog: &[Issue],
    budget: u32,
    open: &HashSet<u32>,
    in_sprint: &HashSet<u32>,
    at_least_one: bool,
    order: &HashMap<u32, usize>,
) -> Vec<u32> {
    let mut ordered: Vec<&Issue> = backlog.iter().collect();
    ordered.sort_by_key(|i| rank(i, order));
    let mut chosen: Vec<u32> = Vec::new();
    let mut used = 0u32;
    // Plusieurs passes : une issue débloquée par une dépendance choisie plus loin entre ensuite.
    for _ in 0..3 {
        let before = chosen.len();
        for issue in &ordered {
            if chosen.contains(&issue.number) {
                continue;
            }
            let deps = dependencies(issue.body.as_deref().unwrap_or(""));
            let blocked = deps.iter().any(|d| {
                *d != issue.number && open.contains(d) && !in_sprint.contains(d) && !chosen.contains(d)
            });
            if blocked {
                continue;
            }
            let w = weight(issue);
            if used + w <= budget || (at_least_one && chosen.is_empty() && used == 0) {
                used += w;
                chosen.push(issue.number);
            }
        }
        if chosen.len() == before {
            break;
        }
    }
    chosen
}

/// Issues à retirer d'un sprint trop chargé (durée réduite) : celles « à faire », non reportées,
/// de la moins prioritaire à la plus prioritaire, jusqu'à revenir sous `target`. Le sprint garde
/// toujours au moins une issue ouverte, même plus grosse que la capacité (sprints courts), comme
/// au remplissage.
pub fn trim(sprint: &[Issue], carried: &[u32], target: u32, order: &HashMap<u32, usize>) -> Vec<u32> {
    let mut load: u32 = sprint.iter().map(weight).sum();
    let mut open_left = sprint.iter().filter(|i| i.state == "open").count();
    let mut removable: Vec<&Issue> = sprint
        .iter()
        .filter(|i| i.state == "open" && i.status == "todo" && i.assignees.is_empty())
        .filter(|i| !carried.contains(&i.number))
        .collect();
    removable.sort_by_key(|i| std::cmp::Reverse(rank(i, order)));
    let mut out = Vec::new();
    for issue in removable {
        if load <= target || open_left <= 1 {
            break;
        }
        load -= weight(issue);
        open_left -= 1;
        out.push(issue.number);
    }
    out
}

/* ---------- Prévision ---------- */

/// Sprint de la prévision : le sprint en cours (ses issues ouvertes finissent à son échéance)
/// puis les sprints simulés.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlannedSprint {
    pub version: String,
    pub start_on: String,
    pub due_on: String,
    pub issues: Vec<u32>,
    pub points: u32,
}

/// Sprints à venir au rythme `rate` (SP par jour) : après le sprint `current` (issues ouvertes
/// `current_open`), des sprints de `duration` jours prennent `backlog` comme le
/// moteur (ordre des jalons, puis priorité). Une issue dont une dépendance n'est planifiée nulle
/// part reste hors prévision.
#[allow(clippy::too_many_arguments)]
pub fn forecast(
    current: &SprintRecord,
    current_open: &[Issue],
    backlog: &[Issue],
    open: &HashSet<u32>,
    rate: f32,
    duration: u32,
    taken: &[String],
    prefix: &str,
    max_sprints: usize,
    order: &HashMap<u32, usize>,
) -> Vec<PlannedSprint> {
    let mut out = vec![PlannedSprint {
        version: current.version.clone(),
        start_on: current.start_on.clone(),
        due_on: current.due_on.clone(),
        issues: current_open.iter().map(|i| i.number).collect(),
        points: current_open.iter().map(weight).sum(),
    }];
    let mut scheduled: HashSet<u32> = current_open.iter().map(|i| i.number).collect();
    let mut remaining: Vec<Issue> = backlog
        .iter()
        .filter(|i| !scheduled.contains(&i.number))
        .cloned()
        .collect();
    let capacity = capacity_for(rate, duration);
    while !remaining.is_empty() && out.len() < max_sprints {
        let last = out.last().cloned().unwrap_or_else(|| out[0].clone());
        // Les issues planifiées plus tôt sont faites quand ce sprint commence.
        let open_now: HashSet<u32> = open.difference(&scheduled).copied().collect();
        let picks = select(&remaining, capacity, &open_now, &HashSet::new(), true, order);
        if picks.is_empty() {
            break;
        }
        let points = remaining
            .iter()
            .filter(|i| picks.contains(&i.number))
            .map(weight)
            .sum();
        scheduled.extend(picks.iter().copied());
        remaining.retain(|i| !picks.contains(&i.number));
        // Le sprint suivant part le lendemain de l'échéance (dernier jour inclus) du précédent.
        let start_on = add_days(&last.due_on, 1).unwrap_or_else(|| last.due_on.clone());
        out.push(PlannedSprint {
            version: version_after(&last.version, taken, prefix),
            due_on: due_for(&start_on, duration, 0, &start_on),
            start_on,
            issues: picks,
            points,
        });
    }
    out
}

/// Échéance du sprint qui prend chaque issue, dans une prévision.
pub fn due_by_issue(plan: &[PlannedSprint]) -> std::collections::HashMap<u32, (String, String)> {
    plan.iter()
        .flat_map(|s| {
            s.issues
                .iter()
                .map(move |n| (*n, (s.version.clone(), s.due_on.clone())))
        })
        .collect()
}

/* ---------- Versions ---------- */

fn semver(title: &str, prefix: &str) -> Option<(u64, u64, u64)> {
    let t = title.trim();
    let t = if prefix.is_empty() {
        t
    } else {
        t.strip_prefix(prefix).unwrap_or(t)
    };
    let t = t.strip_prefix('v').unwrap_or(t);
    let mut parts = t.split('.');
    let v = (
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    );
    parts.next().is_none().then_some(v)
}

pub fn is_semver(title: &str) -> bool {
    semver(title, "").is_some()
}

/// Version suivante : mineure +1 de la plus haute version connue, `0.1.0` sans historique.
/// `taken` : titres de milestones et tags existants (jamais réutilisés).
pub fn next_version(taken: &[String], prefix: &str) -> String {
    let max = taken.iter().filter_map(|t| semver(t, prefix)).max();
    let (major, minor) = match max {
        Some((ma, mi, _)) => (ma, mi + 1),
        None => (0, 1),
    };
    format!("{major}.{minor}.0")
}

/// Version qui suit `current` (mineure +1), en sautant celles déjà prises.
pub fn version_after(current: &str, taken: &[String], prefix: &str) -> String {
    let mut all: Vec<String> = taken.to_vec();
    all.push(current.to_string());
    next_version(&all, prefix)
}

/* ---------- Risque des jalons ---------- */

/// Risque d'un jalon : niveau et explication en une phrase.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct JalonRisk {
    /// `vide`, `termine`, `sans_echeance`, `dans_les_temps`, `a_surveiller`, `en_danger`,
    /// `en_retard`.
    pub level: &'static str,
    pub reason: String,
    /// Jours avant l'échéance (0 : c'est aujourd'hui ; négatif : dépassée).
    pub days_left: Option<i64>,
}

/// Ce qu'il faut pour juger un jalon.
#[derive(Debug, Clone, Default)]
pub struct RiskInput<'a> {
    pub today: &'a str,
    pub start: Option<&'a str>,
    pub due: Option<&'a str>,
    pub issues: usize,
    pub points_total: u32,
    pub points_done: u32,
    /// Dernière issue fermée le…, quand tout est fait.
    pub finished_on: Option<&'a str>,
    /// Rythme de l'équipe en SP par jour : (bas, moyen), si les sprints tournent.
    pub rates: Option<(f32, f32)>,
    /// Fin estimée au rythme moyen et au rythme bas.
    pub end_avg: Option<&'a str>,
    pub end_late: Option<&'a str>,
}

fn fr_date(d: &str) -> String {
    const MONTHS: [&str; 12] = [
        "janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc.",
    ];
    let mut parts = d.split('-');
    let (_, m, day) = (parts.next(), parts.next(), parts.next());
    match (
        m.and_then(|m| m.parse::<usize>().ok()),
        day.and_then(|d| d.parse::<u32>().ok()),
    ) {
        (Some(m @ 1..=12), Some(day)) => format!("{day} {}", MONTHS[m - 1]),
        _ => d.to_string(),
    }
}

fn days_label(n: i64) -> String {
    if n.abs() > 1 {
        format!("{n} jours")
    } else {
        format!("{n} jour")
    }
}

/// Risque d'un jalon d'après ses story points et le rythme réel de l'équipe : peut-on faire ce
/// qui reste d'ici l'échéance (en donnant au jalon tout le rythme de l'équipe), et la fin estimée
/// par les sprints tombe-t-elle avant ? Sans rythme connu, l'avancement est comparé au temps
/// écoulé.
pub fn jalon_risk(r: &RiskInput) -> JalonRisk {
    let days_left = r.due.and_then(|d| days_between(r.today, d));
    let risk = |level, reason: String| JalonRisk {
        level,
        reason,
        days_left,
    };
    if r.issues == 0 {
        return risk("vide", "Aucune issue reliée à ce jalon.".into());
    }
    let remaining = r.points_total.saturating_sub(r.points_done);
    if remaining == 0 && r.points_total > 0 {
        let late = match (r.finished_on, r.due) {
            (Some(f), Some(d)) => days_between(d, f).filter(|n| *n > 0),
            _ => None,
        };
        let when = r
            .finished_on
            .map(|f| format!(" le {}", fr_date(f)))
            .unwrap_or_default();
        return risk(
            "termine",
            match late {
                Some(n) => format!("Terminé{when}, {} après l'échéance.", days_label(n)),
                None => format!("Terminé{when}."),
            },
        );
    }
    let Some(due) = r.due else {
        return risk(
            "sans_echeance",
            match r.end_avg {
                Some(e) => format!(
                    "Pas d'échéance fixée ; fin estimée le {} au rythme de l'équipe.",
                    fr_date(e)
                ),
                None => "Pas d'échéance fixée.".into(),
            },
        );
    };
    let left = days_left.unwrap_or(0);
    if left < 0 {
        return risk(
            "en_retard",
            format!(
                "Échéance dépassée de {} : {} SP faits sur {}.",
                days_label(-left),
                r.points_done,
                r.points_total
            ),
        );
    }
    let days = (left + 1) as f32;
    let after = |end: Option<&str>| end.is_some_and(|e| e > due);
    if let Some((low, avg)) = r.rates.filter(|(_, avg)| *avg > 0.0) {
        let can_avg = (avg * days).floor() as u32;
        let can_low = (low * days).floor() as u32;
        if remaining > can_avg {
            return risk(
                "en_danger",
                format!(
                    "Il reste {remaining} SP en {} : au rythme de l'équipe ({:.1} SP/jour), environ {can_avg} SP peuvent être faits d'ici le {}.",
                    days_label(left + 1),
                    avg,
                    fr_date(due)
                ),
            );
        }
        if after(r.end_avg) {
            return risk(
                "en_danger",
                format!(
                    "Fin estimée le {}, après l'échéance du {} (sprints déjà remplis avant lui).",
                    fr_date(r.end_avg.unwrap_or(due)),
                    fr_date(due)
                ),
            );
        }
        if remaining > can_low || after(r.end_late) {
            return risk(
                "a_surveiller",
                format!(
                    "Il reste {remaining} SP en {} : faisable au rythme moyen, pas au plus bas récent ({:.1} SP/jour).",
                    days_label(left + 1),
                    low
                ),
            );
        }
        return risk(
            "dans_les_temps",
            format!(
                "Il reste {remaining} SP en {} : dans le rythme de l'équipe.",
                days_label(left + 1)
            ),
        );
    }
    // Rythme inconnu : avancement comparé au temps écoulé.
    let progress = r.points_done as f32 / r.points_total.max(1) as f32;
    let elapsed = match r
        .start
        .and_then(|s| Some((days_between(s, r.today)?, days_between(s, due)?)))
    {
        Some((spent, total)) if total >= 0 => ((spent + 1) as f32 / (total + 1) as f32).clamp(0.0, 1.0),
        _ => 0.0,
    };
    let reason = format!(
        "{} % du temps écoulé, {} % des points faits (rythme de l'équipe encore inconnu).",
        (elapsed * 100.0).round(),
        (progress * 100.0).round()
    );
    let level = if progress + 0.35 < elapsed {
        "en_danger"
    } else if progress + 0.15 < elapsed {
        "a_surveiller"
    } else {
        "dans_les_temps"
    };
    risk(level, reason)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::issue_from;
    use serde_json::json;

    fn issue(number: u32, priority: Option<u8>, points: Option<u32>, body: &str) -> Issue {
        let mut labels = vec![];
        if let Some(p) = priority {
            labels.push(json!({ "name": format!("priority/{p}") }));
        }
        if let Some(sp) = points {
            labels.push(json!({ "name": format!("sp/{sp}") }));
        }
        issue_from(
            &json!({ "number": number, "state": "open", "labels": labels, "body": body }),
            true,
        )
    }

    fn no_order() -> HashMap<u32, usize> {
        HashMap::new()
    }

    fn state() -> ProjectState {
        ProjectState {
            status: RunStatus::Running,
            duration_days: 14,
            initial_points_per_day: 1.5,
            paused_since: None,
            sprints: vec![SprintRecord {
                version: "0.1.0".into(),
                start_on: "2026-10-19".into(),
                due_on: "2026-11-02".into(),
                paused_days: 0,
                capacity: 21,
                filled: true,
                carried: vec![],
                done_points: None,
                scope_points: None,
                ended_on: None,
                release: None,
            }],
            jalons: vec![],
            designs: vec![],
            categories: Default::default(),
        }
    }

    #[test]
    fn round_trips_the_state_issue() {
        let s = state();
        let body = render_body(&s);
        assert!(body.starts_with(MARKER));
        assert!(
            body.contains("Sprint en cours : 0.1.0 (du 2026-10-19 au 2026-11-02, branche `release/0.1.0`)")
        );
        assert_eq!(parse_body(&body).unwrap(), s);
        assert!(parse_body("pas d'état").is_err());
        assert!(parse_body("```json\n{ cassé\n```").is_err());
    }

    #[test]
    fn reads_dependencies() {
        let body = "## Contexte\nVoir #3.\n\n## Dépendances\nDépend de #1, #2\n\n## Autre\n#9";
        assert_eq!(dependencies(body), [1, 2]);
        assert_eq!(dependencies("Dépend de #4 et de me/lib#7"), [4]);
        assert_eq!(dependencies("## Dépendances\nAucune"), Vec::<u32>::new());
    }

    #[test]
    fn fills_by_priority_within_capacity() {
        let backlog = vec![
            issue(1, Some(0), Some(5), ""),
            issue(2, Some(0), Some(8), "## Dépendances\nDépend de #1"),
            issue(3, Some(1), Some(8), "## Dépendances\nDépend de #1, #2"),
            issue(4, Some(1), Some(5), "## Dépendances\nDépend de #2, #3"),
            issue(5, None, None, ""),
            issue(6, Some(5), Some(2), ""),
        ];
        let open: HashSet<u32> = (1..=6).collect();
        let none = HashSet::new();
        // 21 SP : #1 (5) + #2 (8) + #3 (8) ; #4 attend #3, déjà pris : 21 + 5 > 21.
        assert_eq!(select(&backlog, 21, &open, &none, true, &no_order()), [1, 2, 3]);
        // 15 SP : #3 ne tient pas, #4 dépend de #3 : place pour #6 (2) puis rien (#5 = 3 SP par défaut → 15+3).
        assert_eq!(select(&backlog, 15, &open, &none, true, &no_order()), [1, 2, 6]);
        // Dépendance hors du sprint et ouverte : l'issue attend.
        let only_3 = vec![backlog[2].clone()];
        assert!(select(&only_3, 50, &open, &none, true, &no_order()).is_empty());
        // Dépendances déjà dans le sprint : elle entre.
        let in_sprint: HashSet<u32> = [1, 2].into();
        assert_eq!(select(&only_3, 50, &open, &in_sprint, true, &no_order()), [3]);
        // Budget trop petit : au moins une issue si demandé.
        assert_eq!(select(&backlog, 1, &open, &none, true, &no_order()), [1]);
        assert!(select(&backlog, 1, &open, &none, false, &no_order()).is_empty());
    }

    /// Constat P08 : un petit jalon placé en tête de la roadmap passe avant les grosses issues
    /// prioritaires sans jalon, au remplissage comme dans la prévision.
    #[test]
    fn fills_by_roadmap_order_first() {
        let mut s = state();
        s.jalons = vec![
            Jalon {
                id: "bonjour".into(),
                name: "Mini-projet bonjour".into(),
                description: String::new(),
                issues: vec![17, 15, 16],
                start: None,
                due: None,
            },
            Jalon {
                id: "courses".into(),
                name: "Liste de courses".into(),
                description: String::new(),
                issues: vec![3],
                start: None,
                due: None,
            },
        ];
        let order = s.jalon_order();
        assert_eq!((order[&15], order[&3], order.get(&2)), (0, 1, None));
        let backlog = vec![
            issue(2, Some(0), Some(8), ""),
            issue(3, Some(1), Some(8), ""),
            issue(15, Some(0), Some(1), ""),
            issue(16, Some(1), Some(1), ""),
            issue(17, Some(2), Some(1), ""),
        ];
        let open: HashSet<u32> = [2, 3, 15, 16, 17].into();
        // Le jalon de tête d'abord (par priorité), puis le jalon suivant ; #2 ne tient plus.
        assert_eq!(
            select(&backlog, 11, &open, &HashSet::new(), true, &order),
            [15, 16, 17, 3]
        );
        // Sans jalons : priorité seule, comme avant.
        assert_eq!(
            select(&backlog, 11, &open, &HashSet::new(), true, &no_order()),
            [2, 15, 16, 17]
        );
        // Prévision : le jalon de 3 SP part dans le premier sprint simulé.
        let mut current = s.sprints[0].clone();
        current.due_on = "2026-10-21".into();
        let plan = forecast(&current, &[], &backlog, &open, 0.4, 7, &[], "v", 20, &order);
        assert_eq!(plan[1].issues, [15, 16, 17]);
        assert_eq!(plan[1].due_on, "2026-10-28");
        // Durée réduite : on retire d'abord ce qui n'est dans aucun jalon.
        let mut sprint = backlog.clone();
        sprint.truncate(3);
        assert_eq!(trim(&sprint, &[], 9, &order), [2]);
    }

    #[test]
    fn trims_the_least_urgent_todo_issues() {
        let mut sprint = vec![
            issue(1, Some(0), Some(5), ""),
            issue(2, Some(1), Some(8), ""),
            issue(3, Some(3), Some(3), ""),
            issue(4, Some(2), Some(5), ""),
        ];
        sprint[0].status = "doing";
        assert_eq!(trim(&sprint, &[], 21, &no_order()), Vec::<u32>::new());
        assert_eq!(trim(&sprint, &[], 15, &no_order()), [3, 4]);
        // Reportée : jamais retirée.
        assert_eq!(trim(&sprint, &[3], 15, &no_order()), [4, 2]);
        // Durée réduite à un jour (1 SP) : au moins une issue ouverte reste dans le sprint.
        let todo: Vec<Issue> = sprint[1..].to_vec();
        assert_eq!(trim(&todo, &[], 1, &no_order()), [3, 4]);
        assert_eq!(trim(&todo[..1], &[], 1, &no_order()), Vec::<u32>::new());
    }

    #[test]
    fn measures_the_pace_and_capacity() {
        let mut s = state();
        assert_eq!((s.points_per_day(), s.next_capacity()), (1.5, 21));
        s.sprints[0].done_points = Some(14);
        s.sprints[0].ended_on = Some("2026-11-02".into());
        s.sprints[0].paused_days = 4;
        // 14 SP en 10 jours effectifs.
        assert_eq!(s.points_per_day(), 1.4);
        assert_eq!(s.next_capacity(), 20);
        s.duration_days = 21;
        assert_eq!(s.next_capacity(), 29);
        // Constat P09 : 0,4 SP/jour sur un sprint d'un jour donnait 0 SP ; au moins 1.
        assert_eq!(
            (capacity_for(0.4, 1), capacity_for(0.0, 7), capacity_for(0.4, 5)),
            (1, 1, 2)
        );
    }

    #[test]
    fn manages_jalons() {
        let mut s = state();
        assert_eq!(slug("MVP privé : l'essentiel"), "mvp-prive-l-essentiel");
        assert_eq!(s.new_jalon_id("MVP"), "mvp");
        s.jalons.push(Jalon {
            id: "mvp".into(),
            name: "MVP".into(),
            description: String::new(),
            issues: vec![1, 2],
            start: None,
            due: None,
        });
        s.jalons.push(Jalon {
            id: "beta".into(),
            name: "Bêta".into(),
            description: String::new(),
            issues: vec![3],
            start: None,
            due: None,
        });
        assert_eq!(s.new_jalon_id("MVP"), "mvp-2");
        // Une issue n'appartient qu'à un jalon.
        s.assign("beta", &[2, 4], &[3]).unwrap();
        assert_eq!(
            (s.jalons[0].issues.clone(), s.jalons[1].issues.clone()),
            (vec![1], vec![2, 4])
        );
        assert!(s.assign("inconnu", &[1], &[]).is_err());
        // Anciens états sans jalons : lus quand même.
        let old = r#"{"status":"running","duration_days":14,"initial_points_per_day":1.5,"sprints":[]}"#;
        let parsed: ProjectState = serde_json::from_str(old).unwrap();
        assert!(parsed.jalons.is_empty());
        assert!(render_body(&s).contains("- Jalons : MVP (1 issues), Bêta (2 issues)"));
    }

    #[test]
    fn widens_then_narrows_the_rate_range() {
        let mut s = state();
        assert_eq!(s.rate_range(), (1.5 * 0.6, 1.5, 1.5 * 1.4));
        s.sprints[0].done_points = Some(14);
        s.sprints[0].ended_on = Some("2026-11-02".into());
        let (low, avg, high) = s.rate_range();
        assert_eq!((low, avg, high), (0.75, 1.0, 1.25));
        let mut next = s.sprints[0].clone();
        next.version = "0.2.0".into();
        next.done_points = Some(28);
        s.sprints.push(next);
        // 1 SP/j puis 2 SP/j : fourchette = les deux sprints.
        assert_eq!(s.rate_range(), (1.0, 1.5, 2.0));
    }

    #[test]
    fn judges_jalon_risk() {
        let base = RiskInput {
            today: "2026-12-14",
            start: Some("2026-12-08"),
            due: Some("2026-12-15"),
            issues: 7,
            points_total: 21,
            points_done: 6,
            rates: Some((1.5, 2.0)),
            ..Default::default()
        };
        // L'exemple de la cheffe de projet : 2 issues sur 7, il reste un jour.
        let r = jalon_risk(&base);
        assert_eq!(r.level, "en_danger", "{}", r.reason);
        assert_eq!(r.days_left, Some(1));
        assert!(r.reason.contains("Il reste 15 SP en 2 jours"), "{}", r.reason);
        // Assez de temps.
        let r = jalon_risk(&RiskInput {
            due: Some("2026-12-31"),
            ..base.clone()
        });
        assert_eq!(r.level, "dans_les_temps", "{}", r.reason);
        // Faisable au rythme moyen seulement.
        let r = jalon_risk(&RiskInput {
            due: Some("2026-12-21"),
            ..base.clone()
        });
        assert_eq!(r.level, "a_surveiller", "{}", r.reason);
        // La prévision des sprints le place après l'échéance.
        let r = jalon_risk(&RiskInput {
            due: Some("2026-12-31"),
            end_avg: Some("2027-01-05"),
            ..base.clone()
        });
        assert_eq!(r.level, "en_danger");
        assert!(r.reason.contains("5 janv."), "{}", r.reason);
        // Échéance passée.
        let r = jalon_risk(&RiskInput {
            today: "2026-12-17",
            ..base.clone()
        });
        assert_eq!(r.level, "en_retard");
        assert!(r.reason.contains("2 jours"), "{}", r.reason);
        // Terminé, en retard.
        let r = jalon_risk(&RiskInput {
            points_done: 21,
            finished_on: Some("2026-12-16"),
            ..base.clone()
        });
        assert_eq!(r.level, "termine");
        assert!(r.reason.contains("1 jour après"), "{}", r.reason);
        // Sans échéance, sans issue.
        assert_eq!(
            jalon_risk(&RiskInput {
                due: None,
                ..base.clone()
            })
            .level,
            "sans_echeance"
        );
        assert_eq!(
            jalon_risk(&RiskInput {
                issues: 0,
                ..base.clone()
            })
            .level,
            "vide"
        );
        // Sans rythme : temps écoulé (7 jours sur 8) contre 29 % des points.
        let r = jalon_risk(&RiskInput {
            rates: None,
            ..base.clone()
        });
        assert_eq!(r.level, "en_danger", "{}", r.reason);
        let r = jalon_risk(&RiskInput {
            rates: None,
            today: "2026-12-09",
            ..base
        });
        assert_eq!(r.level, "dans_les_temps", "{}", r.reason);
    }

    #[test]
    fn forecasts_the_next_sprints() {
        let current = state().sprints[0].clone();
        let in_sprint = vec![issue(1, Some(0), Some(5), "")];
        let backlog = vec![
            issue(2, Some(1), Some(8), "## Dépendances\nDépend de #1"),
            issue(3, Some(1), Some(8), ""),
            issue(4, Some(2), Some(5), "## Dépendances\nDépend de #2"),
            issue(5, Some(3), Some(3), "## Dépendances\nDépend de #99"),
        ];
        let open: HashSet<u32> = [1, 2, 3, 4, 5, 99].into();
        // 1 SP/j × 14 j = 14 SP par sprint.
        let plan = forecast(
            &current,
            &in_sprint,
            &backlog,
            &open,
            1.0,
            14,
            &[],
            "v",
            20,
            &no_order(),
        );
        let sprints: Vec<(&str, &str, Vec<u32>)> = plan
            .iter()
            .map(|s| (s.version.as_str(), s.due_on.as_str(), s.issues.clone()))
            .collect();
        assert_eq!(
            sprints,
            [
                ("0.1.0", "2026-11-02", vec![1]),
                ("0.2.0", "2026-11-16", vec![2, 4]),
                ("0.3.0", "2026-11-30", vec![3]),
            ]
        );
        // #5 attend #99, planifiée nulle part : hors prévision.
        assert!(!due_by_issue(&plan).contains_key(&5));
        assert_eq!(
            due_by_issue(&plan)[&4],
            ("0.2.0".to_string(), "2026-11-16".to_string())
        );
    }

    #[test]
    fn computes_due_dates_and_versions() {
        // L'échéance est le dernier jour du sprint : 14 jours du lundi 19 au dimanche 1er.
        assert_eq!(due_for("2026-10-19", 14, 0, "2026-10-20"), "2026-11-01");
        assert_eq!(due_for("2026-10-19", 14, 3, "2026-10-20"), "2026-11-04");
        // Sprint d'un jour : il finit le jour où il commence.
        assert_eq!(due_for("2026-10-20", 1, 0, "2026-10-20"), "2026-10-20");
        assert_eq!(due_for("2026-10-20", 2, 0, "2026-10-20"), "2026-10-21");
        assert_eq!(due_for("2026-10-20", 1, 2, "2026-10-20"), "2026-10-22");
        // Durée raccourcie sous la date du jour : fin aujourd'hui.
        assert_eq!(due_for("2026-10-01", 7, 0, "2026-10-20"), "2026-10-20");
        assert!(check_duration(0).is_err() && check_duration(91).is_err());
        assert!(check_duration(1).is_ok() && check_duration(2).is_ok());
        assert_eq!(
            (start_capacity(1), start_capacity(3), start_capacity(7)),
            (1, 4, 10)
        );
        assert_eq!(next_version(&[], "v"), "0.1.0");
        let taken = vec!["0.2.0".to_string(), "v0.3.1".into(), "Cockpit".into()];
        assert_eq!(next_version(&taken, "v"), "0.4.0");
        assert_eq!(version_after("0.1.0", &["0.2.0".into()], "v"), "0.3.0");
        assert!(is_semver("1.2.3") && !is_semver("1.2"));
    }

    #[test]
    fn counts_the_working_days_of_short_sprints() {
        let mut one = state().sprints[0].clone();
        (one.start_on, one.due_on) = ("2026-10-20".into(), "2026-10-20".into());
        // En cours : le seul jour compte ; clos le lendemain : toujours un jour.
        assert_eq!(one.working_days(), 1);
        one.ended_on = Some("2026-10-21".into());
        assert_eq!(one.working_days(), 1);
        let mut s = state();
        s.duration_days = 1;
        s.initial_points_per_day = 3.0;
        assert_eq!(s.next_capacity(), 3);
        one.done_points = Some(5);
        s.sprints = vec![one];
        assert_eq!(s.points_per_day(), 5.0);
    }

    #[test]
    fn forecasts_one_day_sprints() {
        let mut current = state().sprints[0].clone();
        (current.start_on, current.due_on) = ("2026-10-20".into(), "2026-10-20".into());
        let backlog = vec![issue(2, Some(1), Some(3), ""), issue(3, Some(2), Some(3), "")];
        let open: HashSet<u32> = [1, 2, 3].into();
        let plan = forecast(&current, &[], &backlog, &open, 3.0, 1, &[], "v", 20, &no_order());
        let sprints: Vec<(&str, &str, &str, Vec<u32>)> = plan
            .iter()
            .map(|s| {
                (
                    s.version.as_str(),
                    s.start_on.as_str(),
                    s.due_on.as_str(),
                    s.issues.clone(),
                )
            })
            .collect();
        // Un sprint par jour, chacun commence le lendemain du précédent.
        assert_eq!(
            sprints,
            [
                ("0.1.0", "2026-10-20", "2026-10-20", vec![]),
                ("0.2.0", "2026-10-21", "2026-10-21", vec![2]),
                ("0.3.0", "2026-10-22", "2026-10-22", vec![3]),
            ]
        );
    }

    /// Issue d'état réelle (Remisdv/Go-Alternance-CRM-POC#24) : créée par les jalons de la
    /// roadmap avant tout démarrage, elle porte `status: idle` et aucun sprint.
    const IDLE_STATE_ISSUE: &str = include_str!("../fixtures/go-alternance-crm-poc/issue-24.md");

    #[test]
    fn reads_an_idle_state_issue_as_not_started() {
        let s = parse_body(IDLE_STATE_ISSUE).unwrap();
        assert_eq!(
            (s.status, s.duration_days, s.sprints.len()),
            (RunStatus::Idle, 7, 0)
        );
        assert!(!s.started() && s.current().is_none());
        let jalons: Vec<(&str, usize)> = s.jalons.iter().map(|j| (j.id.as_str(), j.issues.len())).collect();
        assert_eq!(
            jalons,
            [("v1-crm-ecoles", 20), ("v2-automatisation-commerciale", 3)]
        );
        assert!(state().started());
        // Relu puis réécrit à l'identique.
        assert_eq!(parse_body(&render_body(&s)).unwrap(), s);
    }

    /// Issues réelles du même dépôt (dépendances « Dépend de #n » comprises).
    fn fixture_issues() -> Vec<Issue> {
        let raw: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("../fixtures/go-alternance-crm-poc/issues.json")).unwrap();
        raw.iter()
            .filter(|r| !crate::model::is_pull_request(r) && !crate::model::is_state_issue(r))
            .map(|r| issue_from(r, true))
            .collect()
    }

    #[test]
    fn fills_the_first_sprint_of_the_fixture() {
        let backlog = fixture_issues();
        assert_eq!(backlog.len(), 23);
        let open: HashSet<u32> = backlog.iter().map(|i| i.number).collect();
        let none = HashSet::new();
        // 7 jours à 10 SP : #1 (socle, 5 SP) ; #2 (8 SP) ne tient plus, les autres en dépendent.
        assert_eq!(
            select(&backlog, start_capacity(7), &open, &none, true, &no_order()),
            [1]
        );
        // 14 jours à 20 SP : #1 puis #2 ; #3 (3 SP, dépend de #1 et #2) aussi.
        assert_eq!(
            select(&backlog, start_capacity(14), &open, &none, true, &no_order()),
            [1, 2, 3]
        );
        // Sprint d'un jour (1 SP) : la première issue quand même, plus grosse que la capacité.
        assert_eq!(
            select(&backlog, start_capacity(1), &open, &none, true, &no_order()),
            [1]
        );
    }
}
