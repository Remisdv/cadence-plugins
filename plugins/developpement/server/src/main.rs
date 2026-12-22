//! `cadence-developpement` : serveur MCP (stdio) du plugin Cadence « Développement ».
//!
//! Espaces de travail par issue, registre des revues en plusieurs passes et runner de CI locale.
//! Lancé par Cadence avec `CADENCE_DATA_DIR` (état du plugin), `CADENCE_TOOLS` (chemin de git),
//! et, par le service `repos`, `CADENCE_GITHUB_TOKEN` (statut `cadence/ci`). Journal sur stderr.

mod github;
mod plan;
mod review;
mod runner;
mod server;
mod store;

use std::{collections::HashMap, path::PathBuf};

use anyhow::{Result, bail};
use rmcp::{ServiceExt, transport::stdio};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("info".parse()?))
        .with_writer(std::io::stderr)
        .with_ansi(false)
        .init();
    let var = |k: &str| std::env::var(k).ok().filter(|v| !v.trim().is_empty());
    if let Some(api) = var("CADENCE_API")
        && api != "1"
    {
        tracing::warn!("Cadence annonce l'API {api}, ce serveur implémente l'API 1");
    }
    let Some(data_dir) = var("CADENCE_DATA_DIR").map(PathBuf::from) else {
        bail!("CADENCE_DATA_DIR absent : ce serveur est lancé par Cadence.");
    };
    let git = var("CADENCE_TOOLS")
        .and_then(|json| serde_json::from_str::<HashMap<String, String>>(&json).ok())
        .and_then(|tools| tools.get("git").filter(|p| !p.is_empty()).map(PathBuf::from));
    let api = var("GITHUB_API_URL").unwrap_or_else(|| "https://api.github.com".into());
    let gh = github::GitHub::new(&api, var("CADENCE_GITHUB_TOKEN"))?;
    tracing::info!(data = %data_dir.display(), git = ?git, "serveur développement prêt");
    let service = server::Developpement::new(data_dir, git, gh)
        .serve(stdio())
        .await?;
    service.waiting().await?;
    Ok(())
}
