//! Relations natives de GitHub entre issues : sous-issues (issue parente) et dépendances
//! (« blocked by »). Les API REST de GitHub les adressent par l'identifiant interne de l'issue
//! (`id`), pas par son numéro.
//!
//! Les dépendances écrites dans la description (« Dépend de #12 ») restent lues : elles s'ajoutent
//! aux dépendances natives pour le remplissage des sprints (`projet::blockers`).

use super::*;

impl GestionProjet {
    /// Identifiant interne (`id`) d'une issue du dépôt.
    async fn issue_id(&self, repo: &str, number: u32) -> Result<u64> {
        self.raw_issue(repo, number)
            .await
            .with_context(|| format!("issue #{number} introuvable"))?["id"]
            .as_u64()
            .ok_or_else(|| anyhow!("Identifiant de l'issue #{number} illisible."))
    }

    /// Rattache `child` à `parent` comme sous-issue native (elle quitte son ancien parent).
    pub(crate) async fn add_sub_issue(&self, repo: &str, parent: u32, child: u32) -> Result<()> {
        if parent == child {
            bail!("Une issue ne peut pas être sa propre sous-issue (#{child}).");
        }
        let id = self.issue_id(repo, child).await?;
        self.gh
            .post(
                &format!("/repos/{repo}/issues/{parent}/sub_issues"),
                &json!({ "sub_issue_id": id, "replace_parent": true }),
            )
            .await
            .with_context(|| format!("#{child} non rattachée à #{parent} comme sous-issue"))?;
        Ok(())
    }

    /// Sous-issues natives d'une issue : numéro, titre et état.
    pub(crate) async fn sub_issue_list(&self, repo: &str, number: u32) -> Result<Vec<Value>> {
        let list = self
            .gh
            .get(
                &format!("/repos/{repo}/issues/{number}/sub_issues"),
                &[("per_page", "100".into())],
            )
            .await?;
        Ok(list
            .as_array()
            .into_iter()
            .flatten()
            .map(|i| {
                json!({
                    "number": i["number"],
                    "title": i["title"],
                    "state": i["state"],
                    "points": model::issue_from(i, false).points,
                })
            })
            .collect())
    }

    /// Déclare que `number` est bloquée par `blocker` (dépendance native).
    pub(crate) async fn add_blocked_by(&self, repo: &str, number: u32, blocker: u32) -> Result<()> {
        if number == blocker {
            bail!("Une issue ne peut pas se bloquer elle-même (#{number}).");
        }
        let id = self.issue_id(repo, blocker).await?;
        self.gh
            .post(
                &format!("/repos/{repo}/issues/{number}/dependencies/blocked_by"),
                &json!({ "issue_id": id }),
            )
            .await
            .with_context(|| format!("dépendance #{number} → #{blocker} non enregistrée"))?;
        Ok(())
    }

    /// Retire la dépendance native de `number` envers `blocker`.
    pub(crate) async fn remove_blocked_by(&self, repo: &str, number: u32, blocker: u32) -> Result<()> {
        let id = self.issue_id(repo, blocker).await?;
        self.gh
            .delete(&format!(
                "/repos/{repo}/issues/{number}/dependencies/blocked_by/{id}"
            ))
            .await
            .with_context(|| format!("dépendance #{number} → #{blocker} non retirée"))
    }

    /// Issues du même dépôt qui bloquent `number` (dépendances natives, ouvertes et fermées).
    pub(crate) async fn blocked_by_list(&self, repo: &str, number: u32) -> Result<Vec<Value>> {
        let list = self
            .gh
            .get(
                &format!("/repos/{repo}/issues/{number}/dependencies/blocked_by"),
                &[("per_page", "100".into())],
            )
            .await?;
        Ok(list
            .as_array()
            .into_iter()
            .flatten()
            .filter(|i| {
                // Une dépendance vers un autre dépôt ne bloque pas le remplissage de celui-ci.
                i["repository_url"].as_str().is_none_or(|u| {
                    u.to_lowercase()
                        .ends_with(&format!("/repos/{}", repo.to_lowercase()))
                })
            })
            .map(|i| json!({ "number": i["number"], "title": i["title"], "state": i["state"] }))
            .collect())
    }

    /// Complète `blocked_by` des issues qui annoncent des bloqueurs ouverts (`blocked > 0`) : seules
    /// ces issues coûtent un appel. Une erreur (API indisponible sur GitHub Enterprise ancien…)
    /// laisse l'issue telle quelle : seules ses dépendances écrites comptent alors.
    pub(crate) async fn fill_native_blockers(&self, repo: &str, issues: &mut [model::Issue]) {
        for issue in issues
            .iter_mut()
            .filter(|i| i.blocked > 0 && i.blocked_by.is_empty())
        {
            match self.blocked_by_list(repo, issue.number).await {
                Ok(list) => {
                    issue.blocked_by = list
                        .iter()
                        .filter(|b| b["state"].as_str() != Some("closed"))
                        .filter_map(|b| b["number"].as_u64().and_then(|n| u32::try_from(n).ok()))
                        .collect();
                }
                Err(err) => tracing::debug!(issue = issue.number, "dépendances natives illisibles : {err:#}"),
            }
        }
    }

    /// Relations demandées à la création ou à la modification d'une issue : parent, bloqueurs
    /// ajoutés et retirés. Chaque échec est rendu comme avertissement : l'issue elle-même est déjà
    /// écrite, on ne la perd pas pour une relation refusée.
    pub(crate) async fn apply_relations(
        &self,
        repo: &str,
        number: u32,
        parent: Option<u32>,
        add_blocked_by: &[u32],
        remove_blocked_by: &[u32],
    ) -> Vec<String> {
        let mut warnings = Vec::new();
        if let Some(parent) = parent
            && let Err(err) = self.add_sub_issue(repo, parent, number).await
        {
            warnings.push(format!("{err:#}"));
        }
        for blocker in add_blocked_by {
            if let Err(err) = self.add_blocked_by(repo, number, *blocker).await {
                warnings.push(format!("{err:#}"));
            }
        }
        for blocker in remove_blocked_by {
            if let Err(err) = self.remove_blocked_by(repo, number, *blocker).await {
                warnings.push(format!("{err:#}"));
            }
        }
        warnings
    }
}
