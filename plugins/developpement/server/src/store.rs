//! État du plugin dans `CADENCE_DATA_DIR` : espaces de travail, revues, historique de la CI.
//! Fichiers JSON écrits d'un bloc (fichier temporaire puis renommage).

use std::{
    fs,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize, de::DeserializeOwned};

use crate::review::Review;

/// Espace de travail : une issue en cours de développement, avec ses conversations (groupe
/// `ws:<repo>:<issue>` côté Cadence).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Workspace {
    pub repo: String,
    pub issue: u32,
    pub title: String,
    pub created_at: String,
    #[serde(default)]
    pub archived: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archived_at: Option<String>,
}

impl Workspace {
    /// Groupe des conversations de l'espace (sans le préfixe du plugin).
    pub fn group(&self) -> String {
        format!("ws:{}:{}", self.repo, self.issue)
    }
}

pub fn read<T: DeserializeOwned + Default>(path: &Path) -> T {
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_else(|err| {
            tracing::warn!(path = %path.display(), "fichier illisible, repris à vide : {err}");
            T::default()
        }),
        Err(_) => T::default(),
    }
}

pub fn write<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).with_context(|| format!("création de {}", dir.display()))?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_vec_pretty(value)?)?;
    fs::rename(&tmp, path).with_context(|| format!("écriture de {}", path.display()))
}

pub struct Paths {
    pub workspaces: PathBuf,
    pub reviews: PathBuf,
    pub runs: PathBuf,
    pub logs: PathBuf,
    pub worktrees: PathBuf,
}

impl Paths {
    pub fn new(data: &Path) -> Self {
        Paths {
            workspaces: data.join("espaces.json"),
            reviews: data.join("revues.json"),
            runs: data.join("ci").join("runs.json"),
            logs: data.join("ci").join("logs"),
            worktrees: data.join("ci").join("worktrees"),
        }
    }
}

pub type Reviews = Vec<Review>;
