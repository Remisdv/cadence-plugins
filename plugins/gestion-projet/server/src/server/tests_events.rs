use super::*;
use rmcp::ServiceExt;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

/// Session MCP en mémoire, côté Cadence : envoie chaque message (une ligne JSON-RPC), attend
/// la réponse des requêtes et rend tout ce que le serveur a écrit.
async fn session(server: GestionProjet, messages: &[Value]) -> Vec<Value> {
    let (client, transport) = tokio::io::duplex(256 * 1024);
    tokio::spawn(async move {
        if let Ok(service) = server.serve(tokio::io::split(transport)).await {
            let _ = service.waiting().await;
        }
    });
    let (read, mut write) = tokio::io::split(client);
    let mut lines = BufReader::new(read).lines();
    let init = json!({
        "jsonrpc": "2.0", "id": 0, "method": "initialize",
        "params": { "protocolVersion": "2025-06-18", "capabilities": {},
                    "clientInfo": { "name": "cadence-test", "version": "0.0.0" } }
    });
    let initialized = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
    let mut received = Vec::new();
    for message in [init, initialized].iter().chain(messages) {
        write.write_all(format!("{message}\n").as_bytes()).await.unwrap();
        let Some(id) = message.get("id") else { continue };
        loop {
            let line = tokio::time::timeout(Duration::from_secs(10), lines.next_line())
                .await
                .expect("pas de réponse du serveur")
                .unwrap()
                .expect("flux fermé");
            let reply: Value = serde_json::from_str(&line).unwrap();
            let done = &reply["id"] == id;
            received.push(reply);
            if done {
                break;
            }
        }
    }
    received
}

fn call(id: u64, tool: &str, args: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": "tools/call", "params": { "name": tool, "arguments": args } })
}

/// N09 : une écriture réussie (ici par l'IA) prévient les écrans (`sync.updated`) ; ni une
/// lecture ni une écriture refusée.
#[tokio::test]
async fn notifies_screens_after_each_write() {
    const REPO: &str = "me/app";
    let issues =
        vec![json!({ "number": 1, "title": "Une issue", "state": "open", "labels": [], "milestone": null })];
    let (url, _fake) = crate::fake_github::start(crate::fake_github::Repo::new(REPO, issues)).await;
    let env = Env {
        token: Some("test".into()),
        repos: vec![REPO.into()],
        settings: Settings::default(),
        api_url: url,
    };
    let out = session(
        GestionProjet::new(&env).unwrap(),
        &[
            call(1, "list_issues", json!({ "repo": REPO })),
            call(
                2,
                "update_issue",
                json!({ "repo": "ME/App", "number": 1, "add_labels": ["area/api"] }),
            ),
            call(
                3,
                "update_issue",
                json!({ "repo": REPO, "number": 99, "add_labels": ["x"] }),
            ),
        ],
    )
    .await;
    let events: Vec<&Value> = out
        .iter()
        .filter(|m| m["method"] == EVENT_NOTIFICATION)
        .map(|m| &m["params"])
        .collect();
    assert_eq!(
        events,
        [&json!({ "event": SYNC_EVENT, "data": { "repo": REPO, "tool": "update_issue" } })],
        "{out:#?}"
    );
}

/// R09 : la release fusionnée (à la clôture, ou plus tard par une passe de fond) est annoncée
/// aux écrans (`release.shipped`), et l'historique garde l'instant de la fusion.
#[tokio::test]
async fn announces_shipped_releases() {
    use super::tests::{CRM, crm, start_one_day};
    let (s, fake) = crm().await;
    start_one_day(&s, 1).await;
    {
        let mut f = fake.lock().unwrap();
        f.branches.insert("release/0.1.0".into(), "travail".into());
        // Encore en calcul à la clôture : une passe suivante fusionne.
        f.mergeable_lag = 100;
    }
    let out = session(
        s.clone(),
        &[call(
            1,
            "project_close_sprint",
            json!({ "repo": CRM, "version": "0.1.0" }),
        )],
    )
    .await;
    let shipped = |out: &[Value]| -> Vec<Value> {
        out.iter()
            .filter(|m| m["method"] == EVENT_NOTIFICATION && m["params"]["event"] == RELEASE_EVENT)
            .map(|m| m["params"]["data"].clone())
            .collect()
    };
    assert!(shipped(&out).is_empty(), "{out:#?}");

    // GitHub a fini son calcul : la passe suivante (de fond, ou l'écran) fusionne et l'annonce.
    {
        let mut f = fake.lock().unwrap();
        f.mergeable_lag = 0;
        for p in f.pulls.iter_mut() {
            p["mergeable"] = json!(true);
        }
    }
    s.last_pass.lock().unwrap().clear();
    let out = session(s.clone(), &[call(2, "sprint_summary", json!({ "repo": CRM }))]).await;
    let events = shipped(&out);
    assert_eq!(events.len(), 1, "{out:#?}");
    let e = &events[0];
    assert_eq!(
        (&e["repo"], &e["version"], &e["tag"]),
        (&json!(CRM), &json!("0.1.0"), &json!("v0.1.0")),
        "{e}"
    );
    assert!(e["pull_request"].as_u64().is_some(), "{e}");
    assert!(e["merged_at"].as_str().is_some_and(|t| t.ends_with('Z')), "{e}");
    // Les écrans se relisent aussi (passe du moteur qui a changé l'état).
    assert!(
        out.iter().any(|m| m["method"] == EVENT_NOTIFICATION
            && m["params"]["event"] == SYNC_EVENT
            && m["params"]["data"]["tool"] == "sprints"),
        "{out:#?}"
    );
    let state = {
        let f = fake.lock().unwrap();
        projet::parse_body(f.issue(24).unwrap()["body"].as_str().unwrap()).unwrap()
    };
    let release = state.sprints[0].release.clone().unwrap();
    assert_eq!(release.status, projet::ReleaseStatus::Merged);
    assert_eq!(release.merged_at.as_deref(), e["merged_at"].as_str());
}
