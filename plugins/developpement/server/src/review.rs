//! Revues en plusieurs passes : le registre des constats d'une revue (une issue, sa PR), passe
//! après passe, et la décision qui suit chaque passe.
//!
//! Une passe relit tout le diff de la fonctionnalité. Ses constats arrivent **déjà vérifiés** (un
//! second regard, sans le contexte du premier, a confirmé chacun) ; le registre :
//!
//! - garde seulement ce qui est sûr (confiance ≥ 80) et **dans le diff** ; un défaut sur des lignes
//!   que la fonctionnalité ne touche pas est rangé à part (« préexistant »), sans bloquer ;
//! - reconnaît un constat d'une passe à l'autre par son empreinte (catégorie, fichier, symbole,
//!   titre normalisés, sans numéro de ligne) : un constat **corrigé qui revient** signale un
//!   correctif qui n'a pas marché ; un constat écarté par l'utilisateur ne revient pas ;
//! - décide : **validée** si aucun constat bloquant (la passe sans constat est le résultat normal
//!   d'un code correct), **à corriger** sinon, **escaladée** quand ça ne converge pas (même
//!   constat revenu deux fois après correction, ou passes épuisées).

use std::collections::HashSet;

use anyhow::{Result, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Confiance minimale d'un constat vérifié pour compter.
pub const MIN_CONFIDENCE: u8 = 80;
/// Passes au plus avant d'escalader.
pub const MAX_PASSES: u32 = 4;
/// Un constat corrigé qui revient autant de fois : le correctif ne converge pas.
pub const MAX_REOPEN: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReviewKind {
    /// Revue de code : bugs, sécurité, règles du projet.
    #[default]
    Code,
    /// Conformité à l'architecture fonctionnelle et technique (maquettes de Gestion de projet).
    Conformite,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    /// Mauvais comportement, perte de données, faille, plantage, contrat cassé.
    Bloquant,
    /// Bug réel sur un chemin plausible, ou règle écrite enfreinte (citée).
    Important,
    /// Vrai mais de faible impact : jamais bloquant (cinq au plus par passe).
    Mineur,
    /// Défaut sur des lignes que la fonctionnalité ne touche pas : à part, jamais bloquant.
    Preexistant,
}

impl Severity {
    pub fn blocking(self) -> bool {
        matches!(self, Severity::Bloquant | Severity::Important)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Category {
    Correction,
    Securite,
    Performance,
    /// Règle du projet enfreinte (CLAUDE.md, règles de l'architecture technique).
    Regle,
    /// Le code s'écarte de l'architecture fonctionnelle ou technique.
    EcartSpec,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum FindingStatus {
    /// À traiter.
    Ouvert,
    /// Correctif appliqué, à confirmer par la passe suivante.
    Corrige,
    /// Écarté par l'utilisateur (faux positif, choix assumé), avec sa raison.
    Ecarte,
    /// Corrigé, puis retrouvé : le correctif n'a pas marché.
    CorrectifRate,
    /// Confirmé résolu : la passe suivante ne l'a plus trouvé.
    Resolu,
}

/// Pour un écart à la spécification : corriger le code, ou mettre à jour les maquettes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Resolution {
    CorrigerCode,
    MettreAJourSpec,
}

/// Constat proposé par une passe (déjà vérifié par un second regard).
#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct NewFinding {
    /// Titre court et stable, repris mot pour mot d'une passe à l'autre pour le même défaut.
    pub title: String,
    pub severity: Severity,
    pub category: Category,
    /// Fichier (chemin relatif au dépôt).
    pub file: String,
    /// Première ligne concernée.
    #[serde(default)]
    pub line: Option<u32>,
    /// Fonction, méthode ou composant qui contient le défaut (stable d'une passe à l'autre).
    #[serde(default)]
    pub symbol: String,
    /// Preuve : lignes citées et scénario concret qui déclenche le défaut.
    pub evidence: String,
    /// Correctif proposé (court), écrit après le verdict.
    #[serde(default)]
    pub fix: String,
    /// Confiance du vérificateur, 0 à 100.
    pub confidence: u8,
    /// Le défaut est sur des lignes ajoutées ou modifiées par la fonctionnalité.
    #[serde(default = "yes")]
    pub in_diff: bool,
    /// Pour un écart à la spécification : la règle ou la maquette concernée (citée).
    #[serde(default)]
    pub spec_ref: String,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Finding {
    pub fingerprint: String,
    pub title: String,
    pub severity: Severity,
    pub category: Category,
    pub file: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub symbol: String,
    pub evidence: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub fix: String,
    pub confidence: u8,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub spec_ref: String,
    pub status: FindingStatus,
    /// Passe qui l'a trouvé la première fois.
    pub first_pass: u32,
    /// Dernière passe qui l'a trouvé.
    pub last_pass: u32,
    /// Fois où il est revenu après correction.
    #[serde(default)]
    pub reopened: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolution: Option<Resolution>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub dismissed_because: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Pass {
    pub number: u32,
    pub at: String,
    /// Commit relu.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub head: String,
    /// Empreintes des constats retenus (bloquants et mineurs, hors préexistants).
    pub reported: Vec<String>,
    pub blocking: u32,
    /// Constats proposés mais écartés faute de confiance.
    #[serde(default)]
    pub dropped: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReviewStatus {
    /// Pas encore de passe.
    EnCours,
    /// La dernière passe a trouvé des constats bloquants : corriger, puis nouvelle passe.
    ACorriger,
    /// La dernière passe n'a rien trouvé de bloquant : la revue est terminée.
    Validee,
    /// Ça ne converge pas : un humain tranche.
    Escaladee,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Review {
    pub repo: String,
    pub issue: u32,
    pub kind: ReviewKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pr: Option<u32>,
    pub status: ReviewStatus,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub escalation: String,
    pub passes: Vec<Pass>,
    pub findings: Vec<Finding>,
    pub created_at: String,
    pub updated_at: String,
}

/// Ce que décide une passe, pour l'IA et l'écran.
#[derive(Debug, Clone, Serialize, JsonSchema)]
pub struct PassOutcome {
    pub pass: u32,
    pub status: ReviewStatus,
    /// Prochaine étape, en clair.
    pub next: String,
    pub new: Vec<String>,
    /// Constats corrigés retrouvés : le correctif n'a pas marché.
    pub fix_failed: Vec<String>,
    pub resolved: Vec<String>,
    pub blocking: Vec<String>,
    pub minor: Vec<String>,
    pub pre_existing: Vec<String>,
    pub dropped: u32,
}

/// Mots d'un texte, sans casse, accents ni ponctuation.
fn words(s: &str) -> String {
    let folded: String = s
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'à' | 'â' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' => 'i',
            'ô' | 'ö' => 'o',
            'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        })
        .collect();
    folded.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// FNV-1a 64 bits, en hexadécimal : stable d'une version à l'autre, sans dépendance.
fn fnv(s: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in s.bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// Empreinte d'un constat : catégorie, fichier, symbole et titre normalisés, sans ligne (elle
/// bouge à chaque correctif).
pub fn fingerprint(category: Category, file: &str, symbol: &str, title: &str) -> String {
    let file = file
        .trim()
        .trim_start_matches("./")
        .replace('\\', "/")
        .to_lowercase();
    let cat = serde_json::to_string(&category).unwrap_or_default();
    fnv(&format!("{cat}|{file}|{}|{}", words(symbol), words(title)))
}

impl Review {
    pub fn new(repo: &str, issue: u32, kind: ReviewKind, pr: Option<u32>, now: &str) -> Self {
        Review {
            repo: repo.to_string(),
            issue,
            kind,
            pr,
            status: ReviewStatus::EnCours,
            escalation: String::new(),
            passes: Vec::new(),
            findings: Vec::new(),
            created_at: now.to_string(),
            updated_at: now.to_string(),
        }
    }

    /// Enregistre une passe et décide de la suite.
    pub fn record_pass(&mut self, head: &str, proposed: Vec<NewFinding>, now: &str) -> Result<PassOutcome> {
        if self.status == ReviewStatus::Validee || self.status == ReviewStatus::Escaladee {
            bail!(
                "Revue déjà {} : recommencez une revue pour relire à nouveau.",
                if self.status == ReviewStatus::Validee {
                    "validée"
                } else {
                    "escaladée"
                }
            );
        }
        let n = self.passes.len() as u32 + 1;
        let mut out = PassOutcome {
            pass: n,
            status: ReviewStatus::EnCours,
            next: String::new(),
            new: vec![],
            fix_failed: vec![],
            resolved: vec![],
            blocking: vec![],
            minor: vec![],
            pre_existing: vec![],
            dropped: 0,
        };
        let mut seen: HashSet<String> = HashSet::new();
        let mut reported = Vec::new();
        let mut minors = 0;
        for f in proposed {
            if f.confidence < MIN_CONFIDENCE || f.title.trim().is_empty() || f.evidence.trim().is_empty() {
                out.dropped += 1;
                continue;
            }
            let pre_existing = !f.in_diff || f.severity == Severity::Preexistant;
            let severity = if pre_existing {
                Severity::Preexistant
            } else {
                f.severity
            };
            if severity == Severity::Mineur {
                minors += 1;
                if minors > 5 {
                    out.dropped += 1;
                    continue;
                }
            }
            let fp = fingerprint(f.category, &f.file, &f.symbol, &f.title);
            if !seen.insert(fp.clone()) {
                continue; // même constat en double dans la passe
            }
            let label = f.title.trim().to_string();
            if let Some(known) = self.findings.iter_mut().find(|x| x.fingerprint == fp) {
                known.last_pass = n;
                known.line = f.line.or(known.line);
                known.evidence = f.evidence.trim().to_string();
                if !f.fix.trim().is_empty() {
                    known.fix = f.fix.trim().to_string();
                }
                match known.status {
                    FindingStatus::Ecarte => continue, // l'utilisateur l'a écarté
                    FindingStatus::Corrige | FindingStatus::Resolu => {
                        known.status = FindingStatus::CorrectifRate;
                        known.reopened += 1;
                        out.fix_failed.push(label.clone());
                    }
                    FindingStatus::Ouvert | FindingStatus::CorrectifRate => {}
                }
            } else {
                self.findings.push(Finding {
                    fingerprint: fp.clone(),
                    title: label.clone(),
                    severity,
                    category: f.category,
                    file: f.file.trim().to_string(),
                    line: f.line,
                    symbol: f.symbol.trim().to_string(),
                    evidence: f.evidence.trim().to_string(),
                    fix: f.fix.trim().to_string(),
                    confidence: f.confidence,
                    spec_ref: f.spec_ref.trim().to_string(),
                    status: FindingStatus::Ouvert,
                    first_pass: n,
                    last_pass: n,
                    reopened: 0,
                    resolution: None,
                    dismissed_because: String::new(),
                });
                out.new.push(label.clone());
            }
            match severity {
                Severity::Preexistant => out.pre_existing.push(label),
                Severity::Mineur => {
                    out.minor.push(label);
                    reported.push(fp);
                }
                _ => {
                    out.blocking.push(label);
                    reported.push(fp);
                }
            }
        }
        // Ce qui était corrigé et que cette passe n'a pas retrouvé : résolu.
        for x in &mut self.findings {
            if x.status == FindingStatus::Corrige && !seen.contains(&x.fingerprint) {
                x.status = FindingStatus::Resolu;
                out.resolved.push(x.title.clone());
            }
        }
        let blocking = out.blocking.len() as u32;
        self.passes.push(Pass {
            number: n,
            at: now.to_string(),
            head: head.trim().to_string(),
            reported,
            blocking,
            dropped: out.dropped,
        });
        self.updated_at = now.to_string();
        let stuck = self
            .findings
            .iter()
            .find(|x| x.status == FindingStatus::CorrectifRate && x.reopened >= MAX_REOPEN);
        (self.status, self.escalation, out.next) = if blocking == 0 {
            (
                ReviewStatus::Validee,
                String::new(),
                if out.minor.is_empty() {
                    "Revue terminée : aucun constat bloquant. Passez à la CI locale.".into()
                } else {
                    "Revue terminée : rien de bloquant ; les remarques mineures sont facultatives. Passez à la CI locale.".into()
                },
            )
        } else if let Some(x) = stuck {
            let why = format!(
                "« {} » revient après {} correctifs : le correctif ne marche pas, un humain doit trancher.",
                x.title, x.reopened
            );
            (ReviewStatus::Escaladee, why.clone(), why)
        } else if n >= MAX_PASSES {
            let why = format!(
                "{n} passes sans converger ({blocking} constat(s) bloquant(s) restant(s)) : un humain doit trancher."
            );
            (ReviewStatus::Escaladee, why.clone(), why)
        } else {
            (
                ReviewStatus::ACorriger,
                String::new(),
                format!(
                    "{blocking} constat(s) bloquant(s) : proposez les correctifs, appliquez ceux que l'utilisateur valide (revue_resolutions), puis lancez la passe {}.",
                    n + 1
                ),
            )
        };
        out.status = self.status;
        Ok(out)
    }

    /// Suites données par l'utilisateur : correctifs appliqués, constats écartés (avec raison),
    /// écarts à la spécification réglés par une mise à jour des maquettes.
    pub fn apply(
        &mut self,
        fixed: &[String],
        dismissed: &[(String, String)],
        spec_updated: &[String],
        now: &str,
    ) -> Result<()> {
        let find = |fp: &str| -> Result<usize> {
            self.findings
                .iter()
                .position(|x| x.fingerprint == fp)
                .ok_or_else(|| {
                    anyhow::anyhow!("Constat inconnu : « {fp} » (revue_get donne les empreintes).")
                })
        };
        let fixed_at: Vec<usize> = fixed.iter().map(|f| find(f)).collect::<Result<_>>()?;
        let dismissed_at: Vec<(usize, String)> = dismissed
            .iter()
            .map(|(f, why)| Ok((find(f)?, why.clone())))
            .collect::<Result<_>>()?;
        let spec_at: Vec<usize> = spec_updated.iter().map(|f| find(f)).collect::<Result<_>>()?;
        for i in fixed_at {
            let x = &mut self.findings[i];
            x.status = FindingStatus::Corrige;
            if x.category == Category::EcartSpec {
                x.resolution = Some(Resolution::CorrigerCode);
            }
        }
        for (i, why) in dismissed_at {
            if why.trim().is_empty() {
                bail!("Écarter « {} » demande une raison.", self.findings[i].title);
            }
            self.findings[i].status = FindingStatus::Ecarte;
            self.findings[i].dismissed_because = why.trim().to_string();
        }
        for i in spec_at {
            let x = &mut self.findings[i];
            if x.category != Category::EcartSpec {
                bail!("« {} » n'est pas un écart à la spécification.", x.title);
            }
            x.status = FindingStatus::Resolu;
            x.resolution = Some(Resolution::MettreAJourSpec);
        }
        // Plus rien d'ouvert ni de bloquant : la passe suivante dira si c'est validé.
        self.updated_at = now.to_string();
        Ok(())
    }

    /// Constats encore à traiter (bloquants ouverts ou correctifs ratés).
    pub fn open_blocking(&self) -> usize {
        self.findings
            .iter()
            .filter(|x| {
                x.severity.blocking()
                    && matches!(x.status, FindingStatus::Ouvert | FindingStatus::CorrectifRate)
            })
            .count()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn finding(title: &str, file: &str, severity: Severity) -> NewFinding {
        NewFinding {
            title: title.into(),
            severity,
            category: Category::Correction,
            file: file.into(),
            line: Some(10),
            symbol: "save".into(),
            evidence: "`if x = 1` : affecte au lieu de comparer ; save(0) écrit 1.".into(),
            fix: "Comparer avec ==.".into(),
            confidence: 90,
            in_diff: true,
            spec_ref: String::new(),
        }
    }

    #[test]
    fn fingerprints_ignore_lines_and_wording_noise() {
        let a = fingerprint(
            Category::Correction,
            "./src/A.ts",
            "Save",
            "Affectation au lieu de comparaison !",
        );
        let b = fingerprint(
            Category::Correction,
            "src/a.ts",
            "save",
            "affectation au lieu de comparaison",
        );
        assert_eq!(a, b);
        assert_ne!(
            a,
            fingerprint(
                Category::Securite,
                "src/a.ts",
                "save",
                "affectation au lieu de comparaison"
            )
        );
    }

    #[test]
    fn a_clean_pass_validates_at_once() {
        let mut r = Review::new("me/app", 12, ReviewKind::Code, Some(30), "t0");
        let out = r.record_pass("abc", vec![], "t1").unwrap();
        assert_eq!(out.status, ReviewStatus::Validee);
        assert!(out.next.contains("CI locale"));
        assert!(r.record_pass("abc", vec![], "t2").is_err(), "revue close");
    }

    #[test]
    fn drops_unsure_findings_and_sets_pre_existing_apart() {
        let mut r = Review::new("me/app", 12, ReviewKind::Code, None, "t0");
        let mut unsure = finding("Peut-être lent", "src/a.ts", Severity::Important);
        unsure.confidence = 60;
        let mut old = finding("Fuite ancienne", "src/b.ts", Severity::Bloquant);
        old.in_diff = false;
        let minor = finding("Nom peu clair", "src/c.ts", Severity::Mineur);
        let out = r.record_pass("abc", vec![unsure, old, minor], "t1").unwrap();
        assert_eq!(out.dropped, 1);
        assert_eq!(out.pre_existing, vec!["Fuite ancienne"]);
        assert_eq!(out.minor, vec!["Nom peu clair"]);
        assert_eq!(out.status, ReviewStatus::Validee, "rien de bloquant dans le diff");
    }

    #[test]
    fn loops_until_clean_and_spots_failed_fixes() {
        let mut r = Review::new("me/app", 12, ReviewKind::Code, None, "t0");
        let bug = || {
            finding(
                "Affectation au lieu de comparaison",
                "src/a.ts",
                Severity::Bloquant,
            )
        };
        let other = || finding("Erreur avalée", "src/d.ts", Severity::Important);

        // Passe 1 : un bug.
        let p1 = r.record_pass("c1", vec![bug()], "t1").unwrap();
        assert_eq!(p1.status, ReviewStatus::ACorriger);
        assert_eq!(p1.new.len(), 1);
        let fp = r.findings[0].fingerprint.clone();
        r.apply(std::slice::from_ref(&fp), &[], &[], "t2").unwrap();

        // Passe 2 : le même bug revient (correctif raté) et un nouveau apparaît.
        let p2 = r.record_pass("c2", vec![bug(), other()], "t3").unwrap();
        assert_eq!(p2.fix_failed, vec!["Affectation au lieu de comparaison"]);
        assert_eq!(p2.new, vec!["Erreur avalée"]);
        assert_eq!(p2.status, ReviewStatus::ACorriger);
        let fp2 = r.findings[1].fingerprint.clone();
        r.apply(&[fp.clone(), fp2], &[], &[], "t4").unwrap();

        // Passe 3 : tout est corrigé, rien de nouveau : validée, les corrections confirmées.
        let p3 = r.record_pass("c3", vec![], "t5").unwrap();
        assert_eq!(p3.status, ReviewStatus::Validee);
        assert_eq!(p3.resolved.len(), 2);
        assert_eq!(r.passes.len(), 3);
    }

    #[test]
    fn escalates_when_a_fix_keeps_failing_or_passes_run_out() {
        let mut r = Review::new("me/app", 12, ReviewKind::Code, None, "t0");
        let bug = || finding("Affectation", "src/a.ts", Severity::Bloquant);
        r.record_pass("c1", vec![bug()], "t1").unwrap();
        let fp = r.findings[0].fingerprint.clone();
        r.apply(std::slice::from_ref(&fp), &[], &[], "t").unwrap();
        r.record_pass("c2", vec![bug()], "t2").unwrap();
        r.apply(std::slice::from_ref(&fp), &[], &[], "t").unwrap();
        let p3 = r.record_pass("c3", vec![bug()], "t3").unwrap();
        assert_eq!(p3.status, ReviewStatus::Escaladee);
        assert!(
            r.escalation.contains("revient après 2 correctifs"),
            "{}",
            r.escalation
        );

        // Passes épuisées : constats différents à chaque fois.
        let mut r = Review::new("me/app", 13, ReviewKind::Code, None, "t0");
        for i in 0..MAX_PASSES {
            let out = r
                .record_pass(
                    "c",
                    vec![finding(&format!("Bug {i}"), "src/a.ts", Severity::Important)],
                    "t",
                )
                .unwrap();
            if i + 1 < MAX_PASSES {
                assert_eq!(out.status, ReviewStatus::ACorriger);
                let fp = r.findings.last().unwrap().fingerprint.clone();
                r.apply(&[fp], &[], &[], "t").unwrap();
            } else {
                assert_eq!(out.status, ReviewStatus::Escaladee);
            }
        }
    }

    #[test]
    fn dismissed_findings_stay_dismissed_and_spec_drift_can_update_the_spec() {
        let mut r = Review::new("me/app", 12, ReviewKind::Conformite, None, "t0");
        let mut drift = finding(
            "Route /clients absente de la carte API",
            "apps/api/src/clients.ts",
            Severity::Important,
        );
        drift.category = Category::EcartSpec;
        drift.spec_ref = "Architecture technique › API › routes".into();
        let noise = finding("Faux positif", "src/x.ts", Severity::Important);
        r.record_pass("c1", vec![drift.clone(), noise.clone()], "t1")
            .unwrap();
        let fp_drift = r.findings[0].fingerprint.clone();
        let fp_noise = r.findings[1].fingerprint.clone();
        assert!(
            r.apply(&[], &[(fp_noise.clone(), " ".into())], &[], "t").is_err(),
            "raison exigée"
        );
        assert!(
            r.apply(&[], &[], std::slice::from_ref(&fp_noise), "t").is_err(),
            "pas un écart"
        );
        r.apply(
            &[],
            &[(fp_noise, "Voulu : cache désactivé en dev".into())],
            &[fp_drift],
            "t2",
        )
        .unwrap();
        assert_eq!(r.findings[0].resolution, Some(Resolution::MettreAJourSpec));
        assert_eq!(r.open_blocking(), 0);
        // Retrouvé à la passe suivante, l'écarté ne compte plus.
        let out = r.record_pass("c2", vec![noise], "t3").unwrap();
        assert_eq!(out.status, ReviewStatus::Validee);
    }
}
