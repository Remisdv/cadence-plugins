//! Faux GitHub pour les tests : un petit serveur HTTP/1.1 local qui imite, sur un état en mémoire,
//! les routes REST dont se servent les issues, les milestones et le moteur des sprints
//! automatiques (issues, milestones, branches, releases, pull requests).

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// État du faux dépôt.
pub struct Repo {
    pub name: String,
    pub default_branch: String,
    /// Issues brutes (forme de l'API, pull requests comprises).
    pub issues: Vec<Value>,
    pub milestones: Vec<Value>,
    /// Branches et leur commit.
    pub branches: HashMap<String, String>,
    /// Pull requests brutes (forme REST de `GET /pulls/{n}`), voir `add_pull`.
    pub pulls: Vec<Value>,
    /// Revues publiées : `{ number, event, body, comments }`.
    pub reviews: Vec<Value>,
    /// Commentaires d'issue postés : `{ number, body }`.
    pub comments: Vec<Value>,
    /// Compte connecté : GitHub refuse qu'il approuve (ou bloque) ses propres PR.
    pub login: String,
    /// Requêtes reçues : « MÉTHODE /chemin ».
    pub requests: Vec<String>,
    /// Nombre de workflows GitHub Actions (`GET /actions/workflows`) ; aucun check n'est jamais
    /// rendu sur un commit (dépôt sans CI tant que la valeur est 0).
    pub workflows: u32,
    /// Listes en retard (comme GitHub, quelques secondes) : `GET /issues` rend encore le
    /// milestone d'avant pour les issues déplacées depuis que ce drapeau est levé.
    pub listing_lag: bool,
    /// Lectures `GET /pulls/{n}` d'une PR toute neuve qui rendent encore `mergeable: null`
    /// (GitHub calcule la fusionnabilité en arrière-plan) ; 0 : connue tout de suite.
    pub mergeable_lag: u32,
    /// Lectures restantes avant que `mergeable` soit calculé, par PR créée.
    computing: HashMap<u64, u32>,
    /// Milestone d'avant des issues déplacées pendant `listing_lag`.
    lagging: HashMap<u64, Value>,
    /// Écritures d'issues reçues : horodatage `updated_at` croissant.
    writes: u32,
    /// API Git (documents du projet) : blobs par sha, arbres (chemin → sha de blob), commits
    /// (sha → arbre). Un commit inconnu (« c0ffee ») a un arbre vide.
    pub blobs: HashMap<String, Vec<u8>>,
    trees: HashMap<String, std::collections::BTreeMap<String, String>>,
    commits: HashMap<String, String>,
    git_seq: u32,
    /// Sous-issues natives : numéro du parent → numéros des enfants.
    pub sub_issues: HashMap<u64, Vec<u64>>,
    /// Dépendances natives : numéro → numéros des issues qui la bloquent.
    pub blocked_by: HashMap<u64, Vec<u64>>,
    /// Événements d'issue (`labeled`, `unlabeled`), par numéro, dans l'ordre.
    pub events: HashMap<u64, Vec<Value>>,
    /// CI rouge : chaque commit porte un check « tests » terminé en échec.
    pub failing_checks: bool,
}

impl Repo {
    pub fn new(name: &str, issues: Vec<Value>) -> Self {
        let issues = issues
            .into_iter()
            .map(|mut i| {
                let n = i["number"].as_u64().unwrap_or(0);
                i["html_url"] = json!(format!("https://github.com/{name}/issues/{n}"));
                i
            })
            .collect();
        Repo {
            name: name.to_string(),
            default_branch: "main".into(),
            issues,
            milestones: Vec::new(),
            branches: HashMap::from([("main".to_string(), "c0ffee".to_string())]),
            pulls: Vec::new(),
            reviews: Vec::new(),
            comments: Vec::new(),
            login: "cadence-bot".into(),
            requests: Vec::new(),
            workflows: 0,
            listing_lag: false,
            mergeable_lag: 0,
            computing: HashMap::new(),
            lagging: HashMap::new(),
            writes: 0,
            blobs: HashMap::new(),
            trees: HashMap::new(),
            commits: HashMap::new(),
            git_seq: 0,
            sub_issues: HashMap::new(),
            blocked_by: HashMap::new(),
            events: HashMap::new(),
            failing_checks: false,
        }
    }

    /// Identifiant interne d'une issue (l'API des relations natives l'utilise) : 1000 + numéro.
    fn id_of(number: u64) -> u64 {
        1000 + number
    }

    fn number_of_id(id: &Value) -> u64 {
        id.as_u64().unwrap_or(0).saturating_sub(1000)
    }

    fn is_open(&self, number: u64) -> bool {
        self.issue(number).is_some_and(|i| i["state"] == "open")
    }

    /// Issue telle que l'API la rend : identifiant, parent, résumés des sous-issues et des
    /// dépendances calculés sur l'état courant.
    fn decorate(&self, mut issue: Value) -> Value {
        let Some(n) = issue["number"].as_u64() else {
            return issue;
        };
        issue["id"] = json!(Self::id_of(n));
        issue["repository_url"] = json!(format!("https://api.github.com/repos/{}", self.name));
        if let Some(parent) = self
            .sub_issues
            .iter()
            .find(|(_, kids)| kids.contains(&n))
            .map(|(p, _)| *p)
        {
            issue["parent_issue_url"] = json!(format!(
                "https://api.github.com/repos/{}/issues/{parent}",
                self.name
            ));
        }
        if let Some(kids) = self.sub_issues.get(&n).filter(|k| !k.is_empty()) {
            let done = kids.iter().filter(|k| !self.is_open(**k)).count();
            issue["sub_issues_summary"] = json!({ "total": kids.len(), "completed": done });
        }
        if let Some(blockers) = self.blocked_by.get(&n).filter(|b| !b.is_empty()) {
            let open = blockers.iter().filter(|b| self.is_open(**b)).count();
            issue["issue_dependencies_summary"] =
                json!({ "blocked_by": open, "total_blocked_by": blockers.len(), "blocking": 0 });
        }
        issue
    }

    /// Événements `labeled` / `unlabeled` entre deux listes de labels.
    fn label_events(&mut self, number: u64, before: &[String], after: &[String], at: &str) {
        let events = self.events.entry(number).or_default();
        for l in after.iter().filter(|l| !before.contains(l)) {
            events.push(json!({ "event": "labeled", "label": { "name": l }, "created_at": at }));
        }
        for l in before.iter().filter(|l| !after.contains(l)) {
            events.push(json!({ "event": "unlabeled", "label": { "name": l }, "created_at": at }));
        }
    }

    fn label_names(issue: &Value) -> Vec<String> {
        issue["labels"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|l| l["name"].as_str().map(str::to_string))
            .collect()
    }

    fn next_sha(&mut self, prefix: char) -> String {
        self.git_seq += 1;
        format!("{prefix}{:039x}", self.git_seq)
    }

    /// Fichiers de la branche par défaut : chemin → contenu.
    pub fn files(&self) -> std::collections::BTreeMap<String, Vec<u8>> {
        let head = self
            .branches
            .get(&self.default_branch)
            .cloned()
            .unwrap_or_default();
        self.tree_of_commit(&head)
            .into_iter()
            .map(|(path, sha)| (path, self.blobs.get(&sha).cloned().unwrap_or_default()))
            .collect()
    }

    fn tree_of_commit(&self, commit: &str) -> std::collections::BTreeMap<String, String> {
        self.commits
            .get(commit)
            .and_then(|t| self.trees.get(t))
            .cloned()
            .unwrap_or_default()
    }

    /// Écrit des fichiers sur la branche par défaut (un commit), comme un push.
    pub fn push_files(&mut self, files: &[(&str, &[u8])]) {
        let head = self
            .branches
            .get(&self.default_branch)
            .cloned()
            .unwrap_or_default();
        let mut tree = self.tree_of_commit(&head);
        for (path, content) in files {
            let sha = blob_sha(content);
            self.blobs.insert(sha.clone(), content.to_vec());
            tree.insert(path.to_string(), sha);
        }
        let tree_sha = self.next_sha('t');
        self.trees.insert(tree_sha.clone(), tree);
        let commit = self.next_sha('c');
        self.commits.insert(commit.clone(), tree_sha);
        self.branches.insert(self.default_branch.clone(), commit);
    }

    fn git(
        &mut self,
        method: &str,
        segs: &[&str],
        q: &HashMap<String, String>,
        body: &Value,
    ) -> Option<(u16, Value)> {
        use base64::Engine as _;
        let b64 = base64::engine::general_purpose::STANDARD;
        Some(match (method, segs) {
            ("GET", ["git", "trees", rest @ ..]) => {
                let r = rest.join("/");
                let tree = match self.branches.get(&r).cloned() {
                    Some(commit) => self.tree_of_commit(&commit),
                    None => self.trees.get(&r).cloned().unwrap_or_default(),
                };
                let recursive = q.get("recursive").is_some();
                let mut entries = Vec::new();
                let mut dirs = std::collections::BTreeSet::new();
                for (path, sha) in &tree {
                    let mut parts: Vec<&str> = path.split('/').collect();
                    parts.pop();
                    for i in 1..=parts.len() {
                        dirs.insert(parts[..i].join("/"));
                    }
                    if recursive || !path.contains('/') {
                        let size = self.blobs.get(sha).map(Vec::len).unwrap_or(0);
                        entries.push(json!({ "path": path, "type": "blob", "sha": sha, "size": size, "mode": "100644" }));
                    }
                }
                for d in dirs {
                    entries.push(json!({ "path": d, "type": "tree", "sha": format!("d{:039x}", d.len()), "mode": "040000" }));
                }
                (200, json!({ "sha": r, "tree": entries, "truncated": false }))
            }
            ("GET", ["git", "commits", sha]) => {
                let tree = self.commits.get(*sha).cloned().unwrap_or_else(|| "t-vide".into());
                (200, json!({ "sha": sha, "tree": { "sha": tree } }))
            }
            ("GET", ["git", "blobs", sha]) => match self.blobs.get(*sha) {
                Some(bytes) => (
                    200,
                    json!({ "sha": sha, "encoding": "base64", "content": b64.encode(bytes), "size": bytes.len() }),
                ),
                None => not_found(sha),
            },
            ("POST", ["git", "blobs"]) => {
                let bytes = b64
                    .decode(body["content"].as_str().unwrap_or_default())
                    .unwrap_or_default();
                let sha = blob_sha(&bytes);
                self.blobs.insert(sha.clone(), bytes);
                (201, json!({ "sha": sha }))
            }
            ("POST", ["git", "trees"]) => {
                let base = body["base_tree"].as_str().unwrap_or_default();
                let mut tree = self.trees.get(base).cloned().unwrap_or_default();
                for item in body["tree"].as_array().into_iter().flatten() {
                    let path = item["path"].as_str().unwrap_or_default().to_string();
                    match item["sha"].as_str() {
                        Some(sha) => {
                            tree.insert(path, sha.to_string());
                        }
                        None => {
                            tree.remove(&path);
                        }
                    }
                }
                let sha = self.next_sha('t');
                self.trees.insert(sha.clone(), tree);
                (201, json!({ "sha": sha }))
            }
            ("POST", ["git", "commits"]) => {
                let sha = self.next_sha('c');
                self.commits
                    .insert(sha.clone(), body["tree"].as_str().unwrap_or_default().to_string());
                (201, json!({ "sha": sha, "message": body["message"] }))
            }
            ("PATCH", ["git", "refs", "heads", branch @ ..]) => {
                let name = branch.join("/");
                let sha = body["sha"].as_str().unwrap_or_default().to_string();
                self.branches.insert(name.clone(), sha.clone());
                (
                    200,
                    json!({ "ref": format!("refs/heads/{name}"), "object": { "sha": sha } }),
                )
            }
            _ => return None,
        })
    }

    pub fn issue(&self, number: u64) -> Option<&Value> {
        self.issues.iter().find(|i| i["number"].as_u64() == Some(number))
    }

    /// Numéros que rendrait `GET /issues?<query>` (ex. `milestone=1`), retard compris.
    pub fn listed(&self, query: &str) -> Vec<u64> {
        let q: HashMap<String, String> = query
            .split('&')
            .filter_map(|kv| kv.split_once('='))
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        self.list_issues(&q)
            .iter()
            .filter_map(|i| i["number"].as_u64())
            .collect()
    }

    pub fn pull(&self, number: u64) -> Option<&Value> {
        self.pulls.iter().find(|p| p["number"].as_u64() == Some(number))
    }

    /// Ajoute une PR ouverte de `head` vers `base` (branche créée au besoin), écrite par `author`.
    pub fn add_pull(&mut self, number: u64, head: &str, base: &str, body: &str, author: &str) {
        self.branches
            .entry(head.to_string())
            .or_insert_with(|| format!("sha-{head}"));
        let sha = self.branches[head].clone();
        self.pulls.push(json!({
            "number": number, "state": "open", "draft": false, "merged_at": null, "mergeable": true,
            "title": format!("PR #{number}"), "body": body, "user": { "login": author },
            "html_url": format!("https://github.com/{}/pull/{number}", self.name),
            "head": { "ref": head, "sha": sha, "repo": { "full_name": self.name } },
            "base": { "ref": base, "repo": { "full_name": self.name, "default_branch": self.default_branch } },
        }));
    }

    fn pull_mut(&mut self, n: &str) -> Option<&mut Value> {
        self.pulls.iter_mut().find(|p| number_is(&p["number"], n))
    }

    fn handle(&mut self, method: &str, target: &str, body: Value) -> (u16, Value) {
        let (path, query) = target.split_once('?').unwrap_or((target, ""));
        self.requests.push(format!("{method} {path}"));
        let q: HashMap<String, String> = query
            .split('&')
            .filter_map(|kv| kv.split_once('='))
            .map(|(k, v)| (decode(k), decode(v)))
            .collect();
        if method == "POST" && path == "/graphql" {
            return (200, self.graphql(&body));
        }
        let prefix = format!("/repos/{}", self.name);
        let Some(rest) = path.strip_prefix(&prefix) else {
            return not_found(path);
        };
        let segs: Vec<String> = rest.split('/').filter(|s| !s.is_empty()).map(decode).collect();
        let segs: Vec<&str> = segs.iter().map(String::as_str).collect();
        if let Some(res) = self.git(method, segs.as_slice(), &q, &body) {
            return res;
        }
        match (method, segs.as_slice()) {
            ("GET", []) => (
                200,
                json!({
                    "full_name": self.name, "default_branch": self.default_branch, "private": true,
                    "html_url": format!("https://github.com/{}", self.name),
                    "open_issues_count": self.issues.iter().filter(|i| i["state"] == "open").count(),
                }),
            ),
            ("GET", ["issues"]) => (200, Value::Array(self.list_issues(&q))),
            ("POST", ["issues"]) => {
                let number = self
                    .issues
                    .iter()
                    .filter_map(|i| i["number"].as_u64())
                    .max()
                    .unwrap_or(0)
                    + 1;
                let labels: Vec<Value> = body["labels"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|l| json!({ "name": l }))
                    .collect();
                let assignees: Vec<Value> = body["assignees"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|a| json!({ "login": a }))
                    .collect();
                let issue = json!({
                    "number": number, "title": body["title"], "body": body["body"], "state": "open",
                    "labels": labels, "milestone": null, "assignees": assignees,
                    "created_at": "2026-10-20T09:00:00Z",
                    "html_url": format!("https://github.com/{}/issues/{number}", self.name),
                });
                let names = Self::label_names(&issue);
                self.label_events(number, &[], &names, "2026-10-20T09:00:00Z");
                self.issues.push(issue.clone());
                (201, self.decorate(issue))
            }
            ("GET", ["issues", n]) => match self.issue_mut(n).map(|i| i.clone()) {
                Some(i) => (200, self.decorate(i)),
                None => not_found(path),
            },
            ("GET", ["issues", n, "sub_issues"]) => {
                let n: u64 = n.parse().unwrap_or(0);
                let kids = self.sub_issues.get(&n).cloned().unwrap_or_default();
                let list: Vec<Value> = kids
                    .iter()
                    .filter_map(|k| self.issue(*k).cloned())
                    .map(|i| self.decorate(i))
                    .collect();
                (200, Value::Array(list))
            }
            ("POST", ["issues", n, "sub_issues"]) => {
                let parent: u64 = n.parse().unwrap_or(0);
                let child = Self::number_of_id(&body["sub_issue_id"]);
                if self.issue(parent).is_none() || self.issue(child).is_none() {
                    return (422, json!({ "message": "Validation Failed" }));
                }
                if body["replace_parent"].as_bool() == Some(true) {
                    for kids in self.sub_issues.values_mut() {
                        kids.retain(|k| *k != child);
                    }
                }
                self.sub_issues.entry(parent).or_default().push(child);
                let issue = self.issue(parent).cloned().unwrap_or(Value::Null);
                (201, self.decorate(issue))
            }
            ("GET", ["issues", n, "dependencies", "blocked_by"]) => {
                let n: u64 = n.parse().unwrap_or(0);
                let list: Vec<Value> = self
                    .blocked_by
                    .get(&n)
                    .cloned()
                    .unwrap_or_default()
                    .iter()
                    .filter_map(|b| self.issue(*b).cloned())
                    .map(|i| self.decorate(i))
                    .collect();
                (200, Value::Array(list))
            }
            ("POST", ["issues", n, "dependencies", "blocked_by"]) => {
                let number: u64 = n.parse().unwrap_or(0);
                let blocker = Self::number_of_id(&body["issue_id"]);
                if self.issue(number).is_none() || self.issue(blocker).is_none() {
                    return (422, json!({ "message": "Validation Failed" }));
                }
                let list = self.blocked_by.entry(number).or_default();
                if !list.contains(&blocker) {
                    list.push(blocker);
                }
                let issue = self.issue(number).cloned().unwrap_or(Value::Null);
                (201, self.decorate(issue))
            }
            ("DELETE", ["issues", n, "dependencies", "blocked_by", id]) => {
                let number: u64 = n.parse().unwrap_or(0);
                let blocker = id.parse::<u64>().unwrap_or(0).saturating_sub(1000);
                if let Some(list) = self.blocked_by.get_mut(&number) {
                    list.retain(|b| *b != blocker);
                }
                (204, Value::Null)
            }
            ("GET", ["issues", n, "events"]) => {
                let n: u64 = n.parse().unwrap_or(0);
                (200, json!(self.events.get(&n).cloned().unwrap_or_default()))
            }
            ("PATCH", ["issues", n]) => {
                let milestone = match body.get("milestone") {
                    Some(Value::Null) => Some(Value::Null),
                    Some(m) => Some(
                        self.milestones
                            .iter()
                            .find(|x| x["number"] == *m)
                            .map(|x| json!({ "number": x["number"], "title": x["title"] }))
                            .unwrap_or(Value::Null),
                    ),
                    None => None,
                };
                // Liste en retard : on retient le milestone d'avant le déplacement.
                if self.listing_lag
                    && milestone.is_some()
                    && let Some(i) = self.issue_mut(n)
                {
                    let (number, before) = (i["number"].as_u64().unwrap_or(0), i["milestone"].clone());
                    self.lagging.entry(number).or_insert(before);
                }
                self.writes += 1;
                let stamp = format!("2026-10-20T10:{:02}:{:02}Z", self.writes / 60, self.writes % 60);
                let Some(issue) = self.issue_mut(n) else {
                    return not_found(path);
                };
                issue["updated_at"] = json!(stamp);
                if let Some(m) = milestone {
                    issue["milestone"] = m;
                }
                for key in ["body", "title", "state", "state_reason"] {
                    if let Some(v) = body.get(key) {
                        issue[key] = v.clone();
                    }
                }
                if body.get("state").and_then(Value::as_str) == Some("closed") {
                    issue["closed_at"] = json!(stamp);
                }
                if let Some(assignees) = body["assignees"].as_array() {
                    issue["assignees"] = assignees.iter().map(|a| json!({ "login": a })).collect();
                }
                let before = Self::label_names(issue);
                if let Some(labels) = body["labels"].as_array() {
                    issue["labels"] = labels.iter().map(|l| json!({ "name": l })).collect();
                }
                let after = Self::label_names(issue);
                let (number, issue) = (issue["number"].as_u64().unwrap_or(0), issue.clone());
                self.label_events(number, &before, &after, &stamp);
                (200, self.decorate(issue))
            }
            ("GET", ["milestones"]) => {
                let state = q.get("state").map(String::as_str).unwrap_or("open");
                let list = self
                    .milestones
                    .iter()
                    .filter(|m| state == "all" || m["state"] == state)
                    .cloned()
                    .collect();
                (200, Value::Array(list))
            }
            ("POST", ["milestones"]) => {
                let number = self.milestones.len() + 1;
                let m = json!({
                    "number": number, "title": body["title"], "state": "open", "due_on": body["due_on"],
                    "description": body["description"], "open_issues": 0, "closed_issues": 0,
                    "html_url": format!("https://github.com/{}/milestone/{number}", self.name),
                });
                self.milestones.push(m.clone());
                (201, m)
            }
            ("PATCH", ["milestones", n]) => {
                let Some(m) = self.milestones.iter_mut().find(|m| number_is(&m["number"], n)) else {
                    return not_found(path);
                };
                if let Some(fields) = body.as_object() {
                    for (k, v) in fields {
                        m[k] = v.clone();
                    }
                }
                (200, m.clone())
            }
            ("GET", ["git", "ref", "heads", branch @ ..]) => match self.branches.get(&branch.join("/")) {
                Some(sha) => (200, json!({ "object": { "sha": sha } })),
                None => not_found(path),
            },
            ("POST", ["git", "refs"]) => {
                let name = body["ref"].as_str().unwrap_or("");
                let name = name.strip_prefix("refs/heads/").unwrap_or(name).to_string();
                if self.branches.contains_key(&name) {
                    return (422, json!({ "message": "Reference already exists" }));
                }
                let sha = body["sha"].as_str().unwrap_or("").to_string();
                self.branches.insert(name.clone(), sha.clone());
                (
                    201,
                    json!({ "ref": format!("refs/heads/{name}"), "object": { "sha": sha } }),
                )
            }
            ("DELETE", ["git", "refs", "heads", branch @ ..]) => {
                let name = branch.join("/");
                match self.branches.remove(&name) {
                    Some(_) => {
                        // Comme GitHub : les PR ouvertes qui visaient la branche sont fermées.
                        for pr in &mut self.pulls {
                            if pr["state"] == "open" && pr["base"]["ref"] == name.as_str() {
                                pr["state"] = json!("closed");
                            }
                        }
                        (204, Value::Null)
                    }
                    None => (422, json!({ "message": "Reference does not exist" })),
                }
            }
            ("GET", ["releases"]) => (200, json!([])),
            ("GET", ["pulls"]) => {
                let state = q.get("state").map(String::as_str).unwrap_or("open");
                let list = self
                    .pulls
                    .iter()
                    .filter(|p| state == "all" || p["state"] == state)
                    .filter(|p| q.get("base").is_none_or(|b| p["base"]["ref"] == b.as_str()))
                    .filter(|p| {
                        q.get("head").is_none_or(|h| {
                            let head = h.rsplit(':').next().unwrap_or(h);
                            p["head"]["ref"] == head
                        })
                    })
                    .cloned()
                    .collect();
                (200, Value::Array(list))
            }
            ("GET", ["pulls", n]) => {
                let number = n.parse::<u64>().unwrap_or(0);
                let computed = match self.computing.get_mut(&number) {
                    Some(left) if *left > 0 => {
                        *left -= 1;
                        false
                    }
                    _ => true,
                };
                match self.pull_mut(n) {
                    Some(p) => {
                        if computed && p["mergeable"].is_null() && p["state"] == "open" {
                            p["mergeable"] = json!(true);
                        }
                        (200, p.clone())
                    }
                    None => not_found(path),
                }
            }
            ("POST", ["pulls"]) => {
                let number = self
                    .pulls
                    .iter()
                    .chain(self.issues.iter())
                    .filter_map(|p| p["number"].as_u64())
                    .max()
                    .unwrap_or(0)
                    + 1;
                let (head, base) = (
                    body["head"].as_str().unwrap_or("").to_string(),
                    body["base"].as_str().unwrap_or("").to_string(),
                );
                if !self.branches.contains_key(&base) {
                    return (422, json!({ "message": format!("base {base} introuvable") }));
                }
                let login = self.login.clone();
                self.add_pull(number, &head, &base, body["body"].as_str().unwrap_or(""), &login);
                let pr = self.pulls.last_mut().unwrap();
                pr["title"] = body["title"].clone();
                pr["draft"] = json!(body["draft"].as_bool().unwrap_or(false));
                // Toute neuve (fin de journée : jamais « vieille » de plus que le délai de la CI).
                pr["created_at"] = json!(format!("{}T23:59:59Z", crate::sprint::today()));
                if self.mergeable_lag > 0 {
                    pr["mergeable"] = Value::Null;
                    let created = pr.clone();
                    self.computing.insert(number, self.mergeable_lag);
                    return (201, created);
                }
                (201, pr.clone())
            }
            ("PATCH", ["pulls", n]) => {
                let base = body["base"].as_str().map(str::to_string);
                if let Some(b) = &base
                    && !self.branches.contains_key(b)
                {
                    return (422, json!({ "message": format!("base {b} introuvable") }));
                }
                let Some(pr) = self.pull_mut(n) else {
                    return not_found(path);
                };
                if let Some(b) = base {
                    pr["base"]["ref"] = json!(b);
                }
                for key in ["title", "body"] {
                    if let Some(v) = body.get(key) {
                        pr[key] = v.clone();
                    }
                }
                (200, pr.clone())
            }
            ("GET", ["actions", "workflows"]) => {
                (200, json!({ "total_count": self.workflows, "workflows": [] }))
            }
            ("GET", ["commits", _, "check-runs"]) if self.failing_checks => (
                200,
                json!({ "total_count": 1, "check_runs": [
                    { "name": "tests", "status": "completed", "conclusion": "failure" }
                ] }),
            ),
            ("GET", ["commits", _, "check-runs"]) => (200, json!({ "total_count": 0, "check_runs": [] })),
            ("GET", ["commits", _, "status"]) => (
                200,
                json!({ "state": "pending", "total_count": 0, "statuses": [] }),
            ),
            ("GET", ["compare", range @ ..]) => {
                let range = range.join("/");
                let (base, head) = range.split_once("...").unwrap_or((&range, &range));
                let ahead = match (self.branches.get(base), self.branches.get(head)) {
                    (Some(b), Some(h)) if b != h => 1,
                    (Some(_), Some(_)) => 0,
                    _ => return not_found(path),
                };
                (200, json!({ "ahead_by": ahead, "behind_by": 0 }))
            }
            ("POST", ["issues", n, "comments"]) => {
                let number: u64 = n.parse().unwrap_or(0);
                self.comments
                    .push(json!({ "number": number, "body": body["body"] }));
                (201, json!({ "id": self.comments.len(), "body": body["body"] }))
            }
            ("POST", ["releases"]) => (201, json!({ "tag_name": body["tag_name"] })),
            ("POST", ["pulls", n, "reviews"]) => {
                let login = self.login.clone();
                let Some(pr) = self.pull_mut(n) else {
                    return not_found(path);
                };
                let event = body["event"].as_str().unwrap_or("COMMENT").to_string();
                if event != "COMMENT" && pr["user"]["login"] == login.as_str() {
                    let verb = if event == "APPROVE" {
                        "approve"
                    } else {
                        "request changes on"
                    };
                    return (
                        422,
                        json!({ "message": "Unprocessable Entity", "errors": [format!("Can not {verb} your own pull request")] }),
                    );
                }
                let number = pr["number"].clone();
                let id = self.reviews.len() + 1;
                self.reviews.push(json!({
                    "number": number, "event": event, "body": body["body"], "comments": body["comments"],
                }));
                (
                    200,
                    json!({ "id": id, "state": event, "html_url": format!("https://github.com/{}/pull/{n}#pullrequestreview-{id}", self.name) }),
                )
            }
            ("PUT", ["pulls", n, "merge"]) => {
                let Some(pr) = self.pull_mut(n) else {
                    return not_found(path);
                };
                if pr["state"] != "open" || !pr["merged_at"].is_null() {
                    return (405, json!({ "message": "Pull Request is not mergeable" }));
                }
                if !body["sha"].is_null() && body["sha"] != pr["head"]["sha"] {
                    return (409, json!({ "message": "Head branch was modified" }));
                }
                let sha = format!("merge-{n}");
                pr["state"] = json!("closed");
                pr["merged_at"] = json!("2026-10-20T12:00:00Z");
                pr["merge_commit_sha"] = json!(sha);
                // Champ du faux GitHub seulement : méthode reçue, pour les tests.
                pr["merge_method"] = body["merge_method"].clone();
                (
                    200,
                    json!({ "sha": sha, "merged": true, "message": "Pull Request successfully merged" }),
                )
            }
            _ => not_found(path),
        }
    }

    /// `POST /graphql` : seulement la liste des PR (`pulls::list_query`), à partir des PR REST.
    /// Comme GitHub, `closingIssuesReferences` n'est rempli que pour une PR vers la branche par
    /// défaut ; `links` (champ du faux GitHub) donne les liens manuels du panneau Development.
    fn graphql(&self, body: &Value) -> Value {
        let vars = &body["variables"];
        let node = |p: &Value| {
            let state = if !p["merged_at"].is_null() {
                "MERGED"
            } else if p["state"] == "closed" {
                "CLOSED"
            } else {
                "OPEN"
            };
            let closing: Vec<Value> = if p["base"]["ref"] == self.default_branch.as_str() {
                crate::pulls::closing_refs(p["body"].as_str().unwrap_or(""))
                    .into_iter()
                    .map(|n| json!({ "number": n }))
                    .collect()
            } else {
                vec![]
            };
            json!({
                "id": format!("PR_{}", p["number"]), "number": p["number"], "title": p["title"],
                "body": p["body"], "state": state, "isDraft": p["draft"], "url": p["html_url"],
                "headRefName": p["head"]["ref"], "baseRefName": p["base"]["ref"],
                "author": { "login": p["user"]["login"] }, "milestone": null,
                "labels": { "nodes": [] }, "additions": 1, "deletions": 0, "changedFiles": 1,
                "comments": { "totalCount": 0 }, "createdAt": "2026-10-20T09:00:00Z",
                "updatedAt": "2026-10-20T09:00:00Z",
                "closingIssuesReferences": { "nodes": closing },
                "reviewDecision": null, "latestOpinionatedReviews": { "nodes": [] },
                "reviewRequests": { "nodes": [] }, "timelineItems": { "nodes": [] },
                "links": { "nodes": p.get("links").cloned().unwrap_or(json!([])) },
                "commits": { "nodes": [] },
            })
        };
        let list = |open: bool| -> Value {
            let nodes: Vec<Value> = self
                .pulls
                .iter()
                .filter(|p| (p["state"] == "open") == open)
                .map(node)
                .collect();
            json!({ "nodes": nodes })
        };
        let mut repository = json!({});
        if vars["open"] == true {
            repository["open"] = list(true);
        }
        if vars["done"] == true {
            repository["done"] = list(false);
        }
        json!({ "data": { "repository": repository } })
    }

    fn issue_mut(&mut self, n: &str) -> Option<&mut Value> {
        self.issues.iter_mut().find(|i| number_is(&i["number"], n))
    }

    /// `GET /issues` : filtres `state`, `labels` (tous requis) et `milestone` (numéro, `none`, `*`).
    fn list_issues(&self, q: &HashMap<String, String>) -> Vec<Value> {
        let state = q.get("state").map(String::as_str).unwrap_or("open");
        let labels: Vec<&str> = q
            .get("labels")
            .map(|l| l.split(',').filter(|s| !s.is_empty()).collect())
            .unwrap_or_default();
        self.issues
            .iter()
            .filter(|i| state == "all" || i["state"] == state)
            .filter(|i| {
                labels.iter().all(|l| {
                    i["labels"]
                        .as_array()
                        .is_some_and(|ls| ls.iter().any(|x| x["name"] == *l))
                })
            })
            .map(|i| {
                // Liste en retard : milestone d'avant le déplacement.
                let mut i = i.clone();
                if let Some(before) = i["number"].as_u64().and_then(|n| self.lagging.get(&n)) {
                    i["milestone"] = before.clone();
                }
                i
            })
            .filter(|i| match q.get("milestone").map(String::as_str) {
                None => true,
                Some("none") => i["milestone"].is_null(),
                Some("*") => !i["milestone"].is_null(),
                Some(n) => number_is(&i["milestone"]["number"], n),
            })
            // `since` : issues modifiées depuis (dates ISO, l'ordre lexical suffit).
            .filter(|i| match q.get("since") {
                None => true,
                Some(since) => i["updated_at"].as_str().is_some_and(|u| u >= since.as_str()),
            })
            .map(|i| self.decorate(i))
            .collect()
    }
}

/// Le numéro JSON `v` vaut-il `n` (segment de chemin ou paramètre) ?
fn number_is(v: &Value, n: &str) -> bool {
    v.as_u64().is_some_and(|x| n.parse::<u64>() == Ok(x))
}

fn not_found(path: &str) -> (u16, Value) {
    (404, json!({ "message": format!("Not Found: {path}") }))
}

/// Décodage `%XX` et `+` d'une URL.
fn decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
                match hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                    Some(b) => {
                        out.push(b);
                        i += 3;
                        continue;
                    }
                    None => out.push(b'%'),
                }
            }
            b'+' => out.push(b' '),
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Lance le faux GitHub ; rend son URL de base et son état partagé.
/// Sha d'un blob d'après son contenu (comme Git) : un même contenu garde le même sha, ce qui
/// garde juste le cache local des documents d'un test à l'autre.
fn blob_sha(content: &[u8]) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    content.hash(&mut h);
    let a = h.finish();
    content.len().hash(&mut h);
    format!("{a:016x}{:016x}00000000", h.finish())
}

pub async fn start(repo: Repo) -> (String, Arc<Mutex<Repo>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("port local");
    let url = format!("http://{}", listener.local_addr().expect("adresse locale"));
    let state = Arc::new(Mutex::new(repo));
    let shared = state.clone();
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            let state = shared.clone();
            tokio::spawn(async move {
                let _ = serve(socket, state).await;
            });
        }
    });
    (url, state)
}

/// Une connexion (requêtes successives, connexion gardée ouverte par le client).
async fn serve(mut socket: TcpStream, state: Arc<Mutex<Repo>>) -> std::io::Result<()> {
    let mut buf: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        let head_end = loop {
            if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                break i;
            }
            let n = socket.read(&mut chunk).await?;
            if n == 0 {
                return Ok(());
            }
            buf.extend_from_slice(&chunk[..n]);
        };
        let head = String::from_utf8_lossy(&buf[..head_end]).into_owned();
        let mut lines = head.split("\r\n");
        let mut request = lines.next().unwrap_or("").split(' ');
        let (method, target) = (
            request.next().unwrap_or("").to_string(),
            request.next().unwrap_or("").to_string(),
        );
        let length = lines
            .filter_map(|l| l.split_once(':'))
            .find(|(k, _)| k.trim().eq_ignore_ascii_case("content-length"))
            .and_then(|(_, v)| v.trim().parse::<usize>().ok())
            .unwrap_or(0);
        let start = head_end + 4;
        while buf.len() < start + length {
            let n = socket.read(&mut chunk).await?;
            if n == 0 {
                return Ok(());
            }
            buf.extend_from_slice(&chunk[..n]);
        }
        let body = serde_json::from_slice(&buf[start..start + length]).unwrap_or(Value::Null);
        buf.drain(..start + length);
        let (status, json) = state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .handle(&method, &target, body);
        // 204 : pas de corps (le client garde la connexion pour la requête suivante).
        let text = if status == 204 {
            String::new()
        } else {
            json.to_string()
        };
        let response = format!(
            "HTTP/1.1 {status} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{text}",
            if status < 300 { "OK" } else { "Error" },
            text.len()
        );
        socket.write_all(response.as_bytes()).await?;
    }
}
