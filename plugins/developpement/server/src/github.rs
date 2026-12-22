//! Statut de commit `cadence/ci` sur GitHub : la CI locale annonce son résultat sur le commit de
//! la PR (API « commit statuses »), à la place des workflows GitHub. Le jeton est celui du service
//! `repos` de Cadence (`CADENCE_GITHUB_TOKEN`).

use anyhow::{Context, Result, bail};
use serde_json::json;

/// Contexte du statut, à exiger dans la protection de branche à la place des workflows.
pub const STATUS_CONTEXT: &str = "cadence/ci";

#[derive(Clone)]
pub struct GitHub {
    api: String,
    token: Option<String>,
    http: reqwest::Client,
}

impl GitHub {
    pub fn new(api: &str, token: Option<String>) -> Result<Self> {
        Ok(GitHub {
            api: api.trim_end_matches('/').to_string(),
            token,
            http: reqwest::Client::builder()
                .user_agent("cadence-developpement")
                .build()
                .context("client HTTP")?,
        })
    }

    pub fn set_token(&mut self, token: Option<String>) {
        self.token = token;
    }

    /// `state` : pending, success, failure ou error ; description de 140 caractères au plus.
    pub async fn post_status(&self, repo: &str, sha: &str, state: &str, description: &str) -> Result<()> {
        let Some(token) = &self.token else {
            bail!("GitHub n'est pas connecté dans Cadence : impossible de publier le statut de la CI.");
        };
        if !matches!(state, "pending" | "success" | "failure" | "error") {
            bail!("État de statut inconnu : « {state} ».");
        }
        let body = json!({
            "state": state,
            "context": STATUS_CONTEXT,
            "description": description.chars().take(140).collect::<String>(),
        });
        let res = self
            .http
            .post(format!("{}/repos/{repo}/statuses/{sha}", self.api))
            .bearer_auth(token)
            .header("Accept", "application/vnd.github+json")
            .json(&body)
            .send()
            .await
            .context("GitHub injoignable")?;
        if !res.status().is_success() {
            let code = res.status();
            let text = res.text().await.unwrap_or_default();
            bail!(
                "GitHub refuse le statut ({code}) : {}",
                text.chars().take(300).collect::<String>()
            );
        }
        Ok(())
    }
}
