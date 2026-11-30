//! Documents du projet (dossier `docs/intern` du dépôt) : dossiers, dépôt de fichiers et de ZIP,
//! lecture par l'IA, recherche, visionneuse, renommage et suppression, sur le faux GitHub.

use super::*;
use base64::Engine as _;
use cadence_extract::tests::pdf;

const CRM: &str = "Remisdv/Go-Alternance-CRM-POC";

fn data(r: &CallToolResult) -> Value {
    assert_ne!(r.is_error, Some(true), "{:?}", r.content);
    r.structured_content.clone().expect("résultat structuré")
}

fn file(name: &str, content: &[u8]) -> DocsUploadFile {
    DocsUploadFile {
        path: None,
        name: Some(name.into()),
        content_base64: Some(base64::engine::general_purpose::STANDARD.encode(content)),
    }
}

fn zip_of(files: &[(&str, &str)]) -> Vec<u8> {
    use std::io::Write;
    let mut w = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, content) in files {
        w.start_file(*name, zip::write::SimpleFileOptions::default())
            .unwrap();
        w.write_all(content.as_bytes()).unwrap();
    }
    w.finish().unwrap().into_inner()
}

async fn list(s: &GestionProjet) -> Value {
    data(
        &s.docs_list(Parameters(DocsListParams {
            repo: CRM.into(),
            folder: None,
        }))
        .await
        .unwrap(),
    )
}

fn paths(listing: &Value) -> Vec<String> {
    listing["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| {
            let slash = if e["folder"] == true { "/" } else { "" };
            format!("{}{slash}", e["path"].as_str().unwrap())
        })
        .collect()
}

fn read(path: &str, page: Option<u32>) -> Parameters<DocsReadParams> {
    Parameters(DocsReadParams {
        repo: CRM.into(),
        path: path.into(),
        page,
        max_chars: None,
    })
}

fn search(query: &str, folder: Option<&str>) -> Parameters<DocsSearchParams> {
    Parameters(DocsSearchParams {
        repo: CRM.into(),
        query: query.into(),
        folder: folder.map(str::to_string),
    })
}

#[tokio::test]
async fn documents_live_in_the_repository() {
    let (s, fake) = super::tests::crm().await;

    // Dépôt sans documents : liste vide, dossiers proposés.
    let empty = list(&s).await;
    assert_eq!(empty["files"], 0);
    assert_eq!(empty["dir"], "docs/intern");
    assert_eq!(empty["templates"][0], "Sujet et cahier des charges");

    // Dossiers du modèle : un commit, un .gitkeep chacun (masqué de la liste).
    data(
        &s.docs_mkdir(Parameters(DocsMkdirParams {
            repo: CRM.into(),
            paths: vec![
                "Sujet et cahier des charges".into(),
                "Missions".into(),
                "Données".into(),
            ],
        }))
        .await
        .unwrap(),
    );
    assert!(
        fake.lock()
            .unwrap()
            .files()
            .contains_key("docs/intern/Missions/.gitkeep")
    );

    // Dépôt : un PDF, un CSV, et un ZIP décompressé dans un sous-dossier à son nom.
    let zip = zip_of(&[
        ("grille.md", "# Grille\nLe livrable est noté sur 20."),
        ("__MACOSX/._x", "x"),
    ]);
    let up = data(
        &s.docs_upload(Parameters(DocsUploadParams {
            repo: CRM.into(),
            folder: Some("Missions".into()),
            files: vec![
                file(
                    "Sujet.pdf",
                    &pdf(&["Contexte : CRM pour alternants", "Livrable : une API REST"]),
                ),
                file(
                    "attendus.csv",
                    "colonne;type\nnom;texte\nemail;texte\n".as_bytes(),
                ),
                file("Modalités.zip", &zip),
            ],
        }))
        .await
        .unwrap(),
    );
    assert_eq!(
        up["added"],
        json!([
            "Missions/Sujet.pdf",
            "Missions/attendus.csv",
            "Missions/Modalités/grille.md"
        ])
    );
    let listing = list(&s).await;
    assert_eq!(listing["files"], 3);
    let all = paths(&listing);
    assert!(all.contains(&"Missions/Modalités/".to_string()), "{all:?}");
    assert!(
        all.contains(&"Données/".to_string()),
        "dossier vide gardé : {all:?}"
    );
    assert!(!all.iter().any(|p| p.ends_with(".gitkeep")), "{all:?}");
    assert!(listing["outline"].as_str().unwrap().contains("Sujet.pdf (PDF"));

    // Lecture par l'IA, page par page.
    let page2 = data(&s.docs_read(read("Missions/Sujet.pdf", Some(2))).await.unwrap());
    assert_eq!(page2["pages"], 2);
    assert!(page2["text"].as_str().unwrap().contains("API REST"), "{page2}");
    let csv = data(&s.docs_read(read("Missions/attendus.csv", None)).await.unwrap());
    assert!(
        csv["text"].as_str().unwrap().contains("| email | texte |"),
        "{csv}"
    );

    // Recherche plein texte dans tous les documents (PDF et Markdown du ZIP).
    let found = data(&s.docs_search(search("LIVRABLE", None)).await.unwrap());
    let hits: Vec<&str> = found["hits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|h| h["path"].as_str().unwrap())
        .collect();
    assert!(hits.contains(&"Missions/Sujet.pdf"), "{found}");
    assert!(hits.contains(&"Missions/Modalités/grille.md"), "{found}");

    // Visionneuse : tableau et octets.
    let table = data(
        &s.docs_table(Parameters(DocsTableParams {
            repo: CRM.into(),
            path: "Missions/attendus.csv".into(),
            sheet: None,
        }))
        .await
        .unwrap(),
    );
    assert_eq!(table["columns"], json!(["colonne", "type"]));
    assert_eq!(table["total"], 2);
    let bytes = data(
        &s.docs_bytes(Parameters(DocsBytesParams {
            repo: CRM.into(),
            path: "Missions/Sujet.pdf".into(),
            offset: None,
        }))
        .await
        .unwrap(),
    );
    assert_eq!(bytes["mime"], "application/pdf");
    assert_eq!(bytes["next"], Value::Null);
    let raw = base64::engine::general_purpose::STANDARD
        .decode(bytes["data"].as_str().unwrap())
        .unwrap();
    assert!(raw.starts_with(b"%PDF"));

    // Renommage d'un dossier (contenu compris), puis suppression d'un fichier.
    data(
        &s.docs_move(Parameters(DocsMoveParams {
            repo: CRM.into(),
            from: "Missions/Modalités".into(),
            to: "Sujet et cahier des charges/Modalités".into(),
        }))
        .await
        .unwrap(),
    );
    data(
        &s.docs_delete(Parameters(DocsPathParams {
            repo: CRM.into(),
            path: "Missions/attendus.csv".into(),
        }))
        .await
        .unwrap(),
    );
    let files: Vec<String> = fake.lock().unwrap().files().into_keys().collect();
    let moved = "docs/intern/Sujet et cahier des charges/Modalités/grille.md".to_string();
    assert!(files.contains(&moved), "{files:?}");
    assert!(
        !files.iter().any(|f| f.contains("Missions/Modalités")),
        "{files:?}"
    );
    assert!(
        !files.contains(&"docs/intern/Missions/attendus.csv".to_string()),
        "{files:?}"
    );

    // Erreurs lisibles.
    let r = s.docs_read(read("absent.pdf", None)).await.unwrap();
    assert_eq!(r.is_error, Some(true));
    let r = s
        .docs_upload(Parameters(DocsUploadParams {
            repo: CRM.into(),
            folder: Some("../hors".into()),
            files: vec![file("x.txt", b"x")],
        }))
        .await
        .unwrap();
    assert_eq!(r.is_error, Some(true));
}

#[tokio::test]
async fn sees_documents_pushed_by_a_teammate() {
    let (s, fake) = super::tests::crm().await;
    fake.lock().unwrap().push_files(&[
        (
            "docs/intern/Divers/notes.txt",
            "Point équipe : demo vendredi".as_bytes(),
        ),
        ("README.md", b"# CRM"),
    ]);
    let listing = list(&s).await;
    assert_eq!(paths(&listing), ["Divers/", "Divers/notes.txt"]);
    let found = data(&s.docs_search(search("DEMO", Some("Divers"))).await.unwrap());
    assert_eq!(found["hits"][0]["path"], "Divers/notes.txt");
    let none = data(&s.docs_search(search("demo", Some("Missions"))).await.unwrap());
    assert_eq!(none["hits"], json!([]));
}

/// Bilans et rapports rédigés par l'IA : écrits en Markdown dans les documents (un commit),
/// relisibles par `docs_read`, remplacés à la réécriture.
#[tokio::test]
async fn writes_reports_into_the_documents() {
    let (s, fake) = super::tests::crm().await;
    let write = |content: &str| {
        Parameters(DocsWriteParams {
            repo: CRM.into(),
            path: "Comptes-rendus/Bilan sprint 0.1.0.md".into(),
            content: content.into(),
            message: None,
        })
    };
    let r = data(
        &s.docs_write(write("# Bilan du sprint 0.1.0\n\n13 SP livrés."))
            .await
            .unwrap(),
    );
    assert_eq!(r["path"], "Comptes-rendus/Bilan sprint 0.1.0.md");
    let files = fake.lock().unwrap().files();
    let text = String::from_utf8(files["docs/intern/Comptes-rendus/Bilan sprint 0.1.0.md"].clone()).unwrap();
    assert!(text.contains("13 SP livrés"));
    let read_back = data(
        &s.docs_read(read("Comptes-rendus/Bilan sprint 0.1.0.md", None))
            .await
            .unwrap(),
    );
    assert!(read_back.to_string().contains("13 SP livrés"), "{read_back}");
    data(
        &s.docs_write(write("# Bilan du sprint 0.1.0\n\n21 SP livrés."))
            .await
            .unwrap(),
    );
    let files = fake.lock().unwrap().files();
    let text = String::from_utf8(files["docs/intern/Comptes-rendus/Bilan sprint 0.1.0.md"].clone()).unwrap();
    assert!(text.contains("21 SP") && !text.contains("13 SP"));
    // Contenu vide ou chemin qui sort des documents : refus.
    assert_eq!(s.docs_write(write("  ")).await.unwrap().is_error, Some(true));
    let escape = s
        .docs_write(Parameters(DocsWriteParams {
            repo: CRM.into(),
            path: "../README.md".into(),
            content: "x".into(),
            message: None,
        }))
        .await
        .unwrap();
    assert_eq!(escape.is_error, Some(true));
}
