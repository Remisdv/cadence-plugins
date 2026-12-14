//! Artefacts du projet : pages HTML produites par Claude (études, documentations, designs), avec
//! leurs images et styles, rangées dans le dépôt pour être consultées dans Cadence par toute
//! l'équipe, avec ou sans Claude, et lues par les agents.
//!
//! - Stockage : une branche permanente `artefacts` (créée depuis la branche par défaut au premier
//!   import, jamais fusionnée : la branche principale reste propre), un dossier par artefact
//!   `artefacts/<id>/` et sa fiche `artefact.json` (nom, catégorie, service de l'architecture,
//!   description, lien d'origine, page d'entrée). Le registre est donc le dépôt lui-même.
//! - Écriture : un commit par opération avec l'API Git de GitHub (`docs::commit`) : fichiers
//!   déposés (HTML, ZIP décompressé, dossier local), HTML collé, fichiers écrits par l'IA.
//! - Lecture : arbre de la branche, blobs en cache local (`docs::blob`). L'écran reçoit la page
//!   avec ses images, styles et scripts relatifs incorporés en `data:` (iframe isolée, sans
//!   réseau) ; l'IA reçoit le texte de la page (ou son HTML), par morceaux.
//! - Anciens designs (registre dans l'issue d'état, fichiers sous `design/<id>/`) : migrés à la
//!   demande dans `artefacts/<id>/`, puis retirés du registre.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, anyhow, bail};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{docs, projet, server::GestionProjet};

/// Branche permanente des artefacts.
pub const BRANCH: &str = "artefacts";
/// Dossier des artefacts sur cette branche.
pub const ROOT: &str = "artefacts";
/// Fiche d'un artefact, à la racine de son dossier.
pub const MANIFEST: &str = "artefact.json";
/// Fichiers au plus par artefact.
const MAX_FILES: usize = 500;
/// Texte rendu au plus par `get_artefact` en une fois (par défaut).
pub(crate) const READ_CHARS: usize = 20_000;
/// Volume au plus des fichiers incorporés dans l'aperçu d'une page.
const INLINE_BUDGET: usize = 12 * 1024 * 1024;

/* ---------- Modèle ---------- */

/// Catégorie d'un artefact.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Étude : analyse, comparatif, cadrage, recherche.
    Etude,
    /// Documentation : guide, spécification, référence.
    #[default]
    Doc,
    /// Design : maquettes, écrans, prototype.
    Design,
}

/// Fiche `artefact.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Manifest {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub kind: Kind,
    /// Service de l'architecture concerné (`id` d'une carte) ; absent : tout le projet.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub service: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// Lien d'origine (claude.ai) : à importer tant que le dossier n'a pas de page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// Page affichée d'abord, relative au dossier de l'artefact.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry: Option<String>,
    pub added_on: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_on: Option<String>,
}

/// Fichier d'un artefact dans l'arbre de la branche.
#[derive(Debug, Clone)]
pub(crate) struct FileRef {
    /// Chemin relatif au dossier de l'artefact.
    pub rel: String,
    pub sha: String,
    pub size: u64,
}

pub(crate) fn is_html(path: &str) -> bool {
    let p = path.to_ascii_lowercase();
    p.ends_with(".html") || p.ends_with(".htm")
}

/// Fichiers de l'arbre (relatifs à `artefacts/`) rangés par artefact (premier segment).
pub(crate) fn group(entries: &[docs::Entry]) -> BTreeMap<String, Vec<FileRef>> {
    let mut out: BTreeMap<String, Vec<FileRef>> = BTreeMap::new();
    for e in entries {
        let Some((id, rel)) = e.path.split_once('/') else {
            if e.folder {
                out.entry(e.path.clone()).or_default();
            }
            continue;
        };
        let files = out.entry(id.to_string()).or_default();
        if !e.folder {
            files.push(FileRef {
                rel: rel.to_string(),
                sha: e.sha.clone(),
                size: e.size,
            });
        }
    }
    for files in out.values_mut() {
        files.sort_by(|a, b| a.rel.cmp(&b.rel));
    }
    out
}

/// Pages HTML d'un artefact, page d'entrée d'abord.
pub(crate) fn pages(files: &[FileRef], entry: Option<&str>) -> Vec<String> {
    let mut out: Vec<String> = files
        .iter()
        .filter(|f| is_html(&f.rel))
        .map(|f| f.rel.clone())
        .collect();
    if let Some(i) = entry.and_then(|e| out.iter().position(|p| p == e)) {
        let first = out.remove(i);
        out.insert(0, first);
    }
    out
}

/// Page d'entrée : celle demandée si elle existe, sinon `index.html`, sinon la première page
/// (la moins profonde).
pub(crate) fn pick_entry(wanted: Option<&str>, names: &[String]) -> Option<String> {
    if let Some(w) = wanted.filter(|w| names.iter().any(|n| n == w)) {
        return Some(w.to_string());
    }
    let mut html: Vec<&String> = names.iter().filter(|n| is_html(n)).collect();
    html.sort_by_key(|n| {
        (
            n.matches('/').count(),
            !n.to_ascii_lowercase().ends_with("index.html"),
            n.to_string(),
        )
    });
    html.first().map(|n| n.to_string())
}

/// Fiche lue dans le dépôt, ou fiche minimale pour un dossier sans fiche (ajouté à la main).
pub(crate) fn manifest_or_default(id: &str, raw: Option<&[u8]>) -> Manifest {
    raw.and_then(|b| serde_json::from_slice::<Manifest>(b).ok())
        .map(|mut m| {
            m.id = id.to_string();
            m
        })
        .unwrap_or_else(|| Manifest {
            id: id.to_string(),
            name: id.to_string(),
            kind: Kind::Doc,
            service: None,
            description: String::new(),
            source: None,
            entry: None,
            added_on: String::new(),
            updated_on: None,
        })
}

/// Résumé d'un artefact pour les listes.
pub(crate) fn summary(m: &Manifest, files: &[FileRef]) -> Value {
    let own: Vec<&FileRef> = files.iter().filter(|f| f.rel != MANIFEST).collect();
    let names: Vec<String> = own.iter().map(|f| f.rel.clone()).collect();
    let entry = pick_entry(m.entry.as_deref(), &names);
    let pages = pages(files, entry.as_deref());
    let mut v = serde_json::to_value(m).unwrap_or_default();
    v["path"] = json!(format!("{ROOT}/{}", m.id));
    v["entry"] = json!(entry);
    v["pages"] = json!(pages);
    v["files"] = json!(own.len());
    v["size"] = json!(own.iter().map(|f| f.size).sum::<u64>());
    v["status"] = json!(if pages.is_empty() { "pending" } else { "imported" });
    v
}

/* ---------- Texte d'une page (lecture par l'IA) ---------- */

/// Texte lisible d'une page HTML : titres (`#`), listes (`-`), cellules (`|`), sans scripts,
/// styles ni SVG ; entités courantes décodées, blancs resserrés.
pub fn html_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len() / 3);
    let lower = html.to_ascii_lowercase();
    let mut i = 0;
    let bytes = html.as_bytes();
    while i < html.len() {
        if bytes[i] == b'<' {
            // Commentaire.
            if lower[i..].starts_with("<!--") {
                i = lower[i..].find("-->").map(|e| i + e + 3).unwrap_or(html.len());
                continue;
            }
            let end = match html[i..].find('>') {
                Some(e) => i + e,
                None => break,
            };
            let tag = &lower[i + 1..end];
            let closing = tag.starts_with('/');
            let name: String = tag
                .trim_start_matches('/')
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric())
                .collect();
            i = end + 1;
            if !closing
                && matches!(
                    name.as_str(),
                    "script" | "style" | "svg" | "noscript" | "template"
                )
            {
                let close = format!("</{name}");
                i = lower[i..].find(&close).map(|e| i + e).unwrap_or(html.len());
                if let Some(e) = html[i..].find('>') {
                    i += e + 1;
                }
                continue;
            }
            match name.as_str() {
                "br" => out.push('\n'),
                "h1" | "h2" | "h3" | "h4" | "h5" | "h6" if !closing => {
                    let level = name[1..].parse::<usize>().unwrap_or(1);
                    out.push_str("\n\n");
                    out.push_str(&"#".repeat(level));
                    out.push(' ');
                }
                "li" if !closing => out.push_str("\n- "),
                "td" | "th" if !closing => out.push_str(" | "),
                "p" | "div" | "section" | "article" | "header" | "footer" | "main" | "nav" | "aside"
                | "ul" | "ol" | "table" | "tr" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote"
                | "pre" | "figure" | "figcaption" | "title" | "dt" | "dd" => out.push('\n'),
                _ => {}
            }
            continue;
        }
        let next = html[i..].find('<').map(|e| i + e).unwrap_or(html.len());
        out.push_str(&decode_entities(&html[i..next]));
        i = next;
    }
    // Blancs : une espace dans une ligne, deux sauts de ligne au plus.
    let mut clean = String::with_capacity(out.len());
    let mut blank_lines = 0;
    for line in out.lines() {
        let line = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if line.is_empty() || line == "|" {
            blank_lines += 1;
            continue;
        }
        if !clean.is_empty() {
            clean.push_str(if blank_lines > 0 { "\n\n" } else { "\n" });
        }
        blank_lines = 0;
        clean.push_str(&line);
    }
    clean
}

fn decode_entities(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(start) = rest.find('&') {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        let Some(end) = rest[..rest.len().min(12)].find(';') else {
            out.push('&');
            rest = &rest[1..];
            continue;
        };
        let ent = &rest[1..end];
        let decoded = match ent {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            "laquo" => Some('«'),
            "raquo" => Some('»'),
            "eacute" => Some('é'),
            "egrave" => Some('è'),
            "agrave" => Some('à'),
            "ccedil" => Some('ç'),
            "hellip" => Some('…'),
            "mdash" => Some('—'),
            "ndash" => Some('–'),
            "rsquo" => Some('’'),
            "middot" => Some('·'),
            _ => ent
                .strip_prefix("#x")
                .or_else(|| ent.strip_prefix("#X"))
                .and_then(|h| u32::from_str_radix(h, 16).ok())
                .or_else(|| ent.strip_prefix('#').and_then(|d| d.parse().ok()))
                .and_then(char::from_u32),
        };
        match decoded {
            Some(c) => {
                out.push(c);
                rest = &rest[end + 1..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// Morceau de `text` à partir de `offset` (en caractères), `max` caractères au plus.
pub(crate) fn slice_chars(text: &str, offset: usize, max: usize) -> (String, usize, Option<usize>) {
    let total = text.chars().count();
    let part: String = text.chars().skip(offset).take(max).collect();
    let next = (offset + max < total).then_some(offset + max);
    (part, total, next)
}

/* ---------- Aperçu (écran) ---------- */

fn data_uri(path: &str, bytes: &[u8]) -> String {
    use base64::Engine as _;
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "css" => "text/css",
        "js" | "mjs" => "text/javascript",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "json" => "application/json",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    };
    format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

/// Formes sous lesquelles un fichier relatif est cité dans une page ou une feuille de style.
fn quoted_forms(rel: &str) -> [String; 7] {
    [
        format!("\"{rel}\""),
        format!("'{rel}'"),
        format!("\"./{rel}\""),
        format!("'./{rel}'"),
        format!("({rel})"),
        format!("(./{rel})"),
        format!("=\"{rel}\""),
    ]
}

/// Remplace les citations de `rel` dans `text` par `uri` (en gardant les guillemets).
fn replace_refs(text: &str, rel: &str, uri: &str) -> String {
    let mut out = text.to_string();
    for q in quoted_forms(rel) {
        if !out.contains(q.as_str()) {
            continue;
        }
        let wrapped = match q.chars().next() {
            Some('(') => format!("({uri})"),
            Some('=') => format!("=\"{uri}\""),
            Some(c) => format!("{c}{uri}{c}"),
            None => continue,
        };
        out = out.replace(q.as_str(), &wrapped);
    }
    out
}

fn cites(text: &str, rel: &str) -> bool {
    quoted_forms(rel).iter().any(|q| text.contains(q.as_str()))
}

/// Dossier d'un chemin relatif, avec `/` final (vide à la racine).
pub(crate) fn dir_of(path: &str) -> String {
    path.rsplit_once('/')
        .map(|(d, _)| format!("{d}/"))
        .unwrap_or_default()
}

/// Chemin de `target` vu depuis le dossier `dir` (`a/b/`) : `x.css`, `img/x.png`, `../x.png`.
pub(crate) fn relative_to(dir: &str, target: &str) -> String {
    let from: Vec<&str> = dir.split('/').filter(|s| !s.is_empty()).collect();
    let to: Vec<&str> = target.split('/').collect();
    let common = from.iter().zip(&to).take_while(|(a, b)| a == b).count();
    let mut out = "../".repeat(from.len() - common);
    out.push_str(&to[common..].join("/"));
    out
}

/* ---------- Fichiers à écrire ---------- */

/// Fichier d'un artefact à écrire : contenu en base64, texte (HTML collé, page écrite par
/// l'IA) ou fichier / dossier local.
#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct ArtefactFile {
    /// Chemin dans l'artefact (« index.html », « img/logo.png »). Requis avec `text` ou
    /// `content_base64` ; avec `path`, préfixe facultatif (par défaut : le nom du fichier, ou la
    /// racine pour un dossier).
    pub name: Option<String>,
    /// Contenu texte (HTML, CSS, Markdown…).
    pub text: Option<String>,
    /// Contenu binaire en base64 (glisser-déposer de l'écran).
    pub content_base64: Option<String>,
    /// Fichier ou dossier local à déposer (dossier : tout son contenu, sous-dossiers compris ;
    /// un ZIP est décompressé).
    pub path: Option<String>,
}

fn is_zip(name: &str) -> bool {
    name.to_ascii_lowercase().ends_with(".zip")
}

/// Contenu d'un ZIP, chemins relatifs ; un dossier racine unique est retiré (`site/index.html`
/// → `index.html`).
pub(crate) fn unzip(name: &str, bytes: Vec<u8>) -> Result<Vec<(String, Vec<u8>)>> {
    let expanded = docs::expand_uploads(
        "z",
        vec![docs::Upload {
            name: name.to_string(),
            content: bytes,
        }],
    )?;
    let stem = Path::new(name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("archive");
    let prefix = format!("z/{stem}/");
    let mut files: Vec<(String, Vec<u8>)> = expanded
        .into_iter()
        .map(|(p, c)| (p.strip_prefix(&prefix).unwrap_or(&p).to_string(), c))
        .collect();
    loop {
        let first: Option<&str> = files.first().and_then(|(p, _)| p.split_once('/')).map(|(d, _)| d);
        let Some(top) = first.map(str::to_string) else {
            break;
        };
        let pre = format!("{top}/");
        if !files.iter().all(|(p, _)| p.starts_with(&pre)) {
            break;
        }
        for (p, _) in &mut files {
            *p = p[pre.len()..].to_string();
        }
    }
    Ok(files)
}

fn join_rel(prefix: &str, name: &str) -> String {
    match prefix.trim_matches('/') {
        "" => name.to_string(),
        p => format!("{p}/{name}"),
    }
}

/// Fichiers d'un dossier local, chemins relatifs à ce dossier (fichiers cachés écartés).
fn walk_dir(root: &Path) -> Result<Vec<(String, PathBuf)>> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).with_context(|| format!("lecture de « {} »", dir.display()))? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "__MACOSX" {
                continue;
            }
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else {
                let rel = path
                    .strip_prefix(root)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .replace('\\', "/");
                out.push((rel, path));
                if out.len() > MAX_FILES {
                    bail!("« {} » contient plus de {MAX_FILES} fichiers.", root.display());
                }
            }
        }
    }
    Ok(out)
}

/// Fichiers à écrire (chemins relatifs au dossier de l'artefact, validés).
pub(crate) fn collect_files(files: Vec<ArtefactFile>) -> Result<Vec<(String, Vec<u8>)>> {
    use base64::Engine as _;
    let mut out: Vec<(String, Vec<u8>)> = Vec::new();
    for f in files {
        match (f.path, f.text, f.content_base64) {
            (Some(path), None, None) => {
                let local = PathBuf::from(&path);
                let meta = std::fs::metadata(&local).with_context(|| format!("« {path} » introuvable"))?;
                let prefix = f.name.unwrap_or_default();
                if meta.is_dir() {
                    for (rel, file) in walk_dir(&local)? {
                        let bytes = std::fs::read(&file)
                            .with_context(|| format!("lecture de « {} »", file.display()))?;
                        out.push((join_rel(&prefix, &rel), bytes));
                    }
                    continue;
                }
                let file_name = local
                    .file_name()
                    .and_then(|n| n.to_str())
                    .ok_or_else(|| anyhow!("Nom de fichier illisible : {path}"))?
                    .to_string();
                if meta.len() as usize > docs::MAX_FILE {
                    bail!("« {path} » dépasse 100 Mo : GitHub le refuserait.");
                }
                let bytes = std::fs::read(&local).with_context(|| format!("lecture de « {path} »"))?;
                if is_zip(&file_name) {
                    for (rel, content) in unzip(&file_name, bytes)? {
                        out.push((join_rel(&prefix, &rel), content));
                    }
                } else {
                    let name = if prefix.is_empty() { file_name } else { prefix };
                    out.push((name, bytes));
                }
            }
            (None, Some(text), None) => {
                let name = f.name.ok_or_else(|| anyhow!("`name` est requis avec `text`."))?;
                out.push((name, text.into_bytes()));
            }
            (None, None, Some(data)) => {
                let name = f
                    .name
                    .ok_or_else(|| anyhow!("`name` est requis avec `content_base64`."))?;
                let bytes = base64::engine::general_purpose::STANDARD
                    .decode(data.trim())
                    .with_context(|| format!("contenu de « {name} » illisible (base64)"))?;
                if is_zip(&name) {
                    let prefix = dir_of(&name);
                    for (rel, content) in unzip(&name, bytes)? {
                        out.push((join_rel(&prefix, &rel), content));
                    }
                } else {
                    out.push((name, bytes));
                }
            }
            _ => bail!("Chaque fichier demande une seule source : `text`, `content_base64` ou `path`."),
        }
    }
    let mut clean: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    for (name, bytes) in out {
        let rel = docs::clean_rel(&name)?;
        if rel.is_empty() {
            bail!("Nom de fichier vide.");
        }
        if rel == MANIFEST {
            bail!("« {MANIFEST} » est réservé à la fiche de l'artefact (nom, catégorie, service…).");
        }
        if bytes.len() > docs::MAX_FILE {
            bail!("« {rel} » dépasse 100 Mo : GitHub le refuserait.");
        }
        clean.insert(rel, bytes);
    }
    if clean.len() > MAX_FILES {
        bail!(
            "Trop de fichiers ({}) : {MAX_FILES} au plus par artefact.",
            clean.len()
        );
    }
    Ok(clean.into_iter().collect())
}

/* ---------- Paramètres ---------- */

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ListArtefactsParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Seulement cette catégorie (`etude`, `doc`, `design`).
    pub kind: Option<Kind>,
    /// Seulement les artefacts de ce service de l'architecture (`id` de `architecture_get`) ;
    /// `""` : ceux de tout le projet (sans service).
    pub service: Option<String>,
}

/// Forme du contenu rendu par `get_artefact`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    /// Texte lisible de la page (titres, listes, tableaux), sans balises.
    #[default]
    Texte,
    /// HTML brut.
    Html,
    /// Réservé à l'écran : HTML complet, images et styles incorporés en `data:`.
    Apercu,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct GetArtefactParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant de l'artefact (voir `list_artefacts`).
    pub id: String,
    /// Fichier à lire, relatif au dossier de l'artefact ; absent : la page d'entrée.
    pub file: Option<String>,
    /// `texte` (défaut) ou `html`.
    pub format: Option<Format>,
    /// Caractère de départ (pour lire la suite : `next_offset` du résultat précédent).
    pub offset: Option<usize>,
    /// Caractères au plus (20 000 par défaut).
    pub max_chars: Option<usize>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct ArtefactSaveParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Artefact à modifier ; absent : nouvel artefact (identifiant tiré du nom).
    pub id: Option<String>,
    /// Nom clair (« Étude des files de messages », « Écrans du back-office »). Requis à la création.
    pub name: Option<String>,
    /// Catégorie : `etude`, `doc` ou `design`. Requise à la création.
    pub kind: Option<Kind>,
    /// Service de l'architecture concerné (`id` d'une carte de `architecture_get`) ; `""` : tout
    /// le projet.
    pub service: Option<String>,
    /// Description courte (facultative).
    pub description: Option<String>,
    /// Lien d'origine (claude.ai) ; `""` l'efface.
    pub source: Option<String>,
    /// Page affichée d'abord, relative au dossier de l'artefact (par défaut `index.html` ou la
    /// première page).
    pub entry: Option<String>,
    /// Fichiers à écrire dans le dossier de l'artefact (pages, images, styles).
    pub files: Option<Vec<ArtefactFile>>,
    /// `true` : les fichiers donnés remplacent tous ceux de l'artefact (réimport).
    pub replace: Option<bool>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ArtefactParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant de l'artefact (voir `list_artefacts`).
    pub id: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ArtefactMigrateParams {
    /// Dépôt `owner/name` parmi les dépôts suivis.
    pub repo: String,
    /// Identifiant de l'ancien design (voir `list_designs`).
    pub design: String,
}

/* ---------- Lecture et écriture ---------- */

impl GestionProjet {
    /// Arbre des artefacts (relatif à `artefacts/`) ; `None` si la branche n'existe pas encore.
    pub(crate) async fn artefacts_tree(&self, repo: &str) -> Result<Option<BTreeMap<String, Vec<FileRef>>>> {
        if self.branch_sha(repo, BRANCH).await?.is_none() {
            return Ok(None);
        }
        let entries = docs::list(&self.gh, repo, BRANCH, ROOT).await?;
        Ok(Some(group(&entries)))
    }

    pub(crate) async fn manifest_of(&self, repo: &str, id: &str, files: &[FileRef]) -> Manifest {
        let raw = match files.iter().find(|f| f.rel == MANIFEST) {
            Some(f) => docs::blob(&self.gh, repo, &f.sha).await.ok(),
            None => None,
        };
        manifest_or_default(id, raw.as_deref())
    }

    /// Crée la branche `artefacts` depuis la branche par défaut si elle n'existe pas.
    pub(crate) async fn ensure_artefacts_branch(&self, repo: &str) -> Result<()> {
        if self.branch_sha(repo, BRANCH).await?.is_some() {
            return Ok(());
        }
        let base = self.default_branch(repo).await?;
        let sha = self.branch_sha(repo, &base).await?.ok_or_else(|| {
            anyhow!("Le dépôt est vide (aucun commit) : créez-y un premier fichier (README) avant d'y ranger des artefacts.")
        })?;
        match self
            .gh
            .post(
                &format!("/repos/{repo}/git/refs"),
                &json!({ "ref": format!("refs/heads/{BRANCH}"), "sha": sha }),
            )
            .await
        {
            Ok(_) => Ok(()),
            // Créée entre-temps (un coéquipier, un autre écran).
            Err(err) if format!("{err:#}").contains("422") => Ok(()),
            Err(err) => Err(err.context(format!("création de la branche « {BRANCH} »"))),
        }
    }

    /// Anciens designs du registre (issue d'état), à migrer.
    pub(crate) async fn legacy_designs(&self, repo: &str) -> Result<Vec<projet::Design>> {
        Ok(self
            .load_project(repo)
            .await?
            .map(|p| p.state.designs)
            .unwrap_or_default())
    }

    pub(crate) async fn list_artefacts_value(
        &self,
        repo: &str,
        kind: Option<Kind>,
        service: Option<&str>,
    ) -> Result<Value> {
        let tree = self.artefacts_tree(repo).await?;
        let mut items = Vec::new();
        for (id, files) in tree.iter().flatten() {
            let m = self.manifest_of(repo, id, files).await;
            if kind.is_some_and(|k| k != m.kind) {
                continue;
            }
            if let Some(s) = service
                && m.service.as_deref().unwrap_or("") != s
            {
                continue;
            }
            items.push(summary(&m, files));
        }
        items.sort_by(|a, b| {
            // Ordre alphabétique sans accents (« Écrans » avant « Guide »).
            let key = |v: &Value| projet::slug(v["name"].as_str().unwrap_or(""));
            key(a).cmp(&key(b))
        });
        let legacy: Vec<Value> = self
            .legacy_designs(repo)
            .await?
            .into_iter()
            .map(|d| json!({ "id": d.id, "name": d.name, "url": d.url, "status": d.status, "description": d.description }))
            .collect();
        Ok(json!({
            "repo": repo,
            "branch": BRANCH,
            "exists": tree.is_some(),
            "artefacts": items,
            "legacy_designs": legacy,
        }))
    }

    /// Fichiers d'un artefact existant, ou erreur lisible.
    pub(crate) async fn artefact_files(&self, repo: &str, id: &str) -> Result<Vec<FileRef>> {
        let tree = self
            .artefacts_tree(repo)
            .await?
            .ok_or_else(|| anyhow!("Aucun artefact dans {repo} (branche « {BRANCH} » absente)."))?;
        tree.get(id).cloned().ok_or_else(|| {
            anyhow!("Artefact « {id} » introuvable dans {repo}. Appelez list_artefacts pour la liste.")
        })
    }

    /// Page avec ses fichiers relatifs (images, styles, scripts, polices) incorporés en `data:`,
    /// les feuilles de style d'abord débarrassées de leurs propres références.
    pub(crate) async fn inline_page(
        &self,
        repo: &str,
        files: &[FileRef],
        page: &str,
        html: String,
    ) -> Result<String> {
        let dir = dir_of(page);
        let mut text = html;
        let mut budget = INLINE_BUDGET;
        let mut cache: HashMap<String, Vec<u8>> = HashMap::new();
        for f in files {
            if f.rel == page || f.rel == MANIFEST || is_html(&f.rel) || f.size as usize > budget {
                continue;
            }
            let rel = relative_to(&dir, &f.rel);
            if !cites(&text, &rel) {
                continue;
            }
            let mut bytes = match cache.get(&f.rel) {
                Some(b) => b.clone(),
                None => docs::blob(&self.gh, repo, &f.sha).await?,
            };
            if f.rel.to_ascii_lowercase().ends_with(".css") {
                let mut css = String::from_utf8_lossy(&bytes).to_string();
                let css_dir = dir_of(&f.rel);
                for g in files {
                    if g.rel == f.rel || is_html(&g.rel) || g.rel == MANIFEST || g.size as usize > budget {
                        continue;
                    }
                    let inner = relative_to(&css_dir, &g.rel);
                    if !cites(&css, &inner) {
                        continue;
                    }
                    let data = docs::blob(&self.gh, repo, &g.sha).await?;
                    budget = budget.saturating_sub(data.len());
                    css = replace_refs(&css, &inner, &data_uri(&g.rel, &data));
                    cache.insert(g.rel.clone(), data);
                }
                bytes = css.into_bytes();
            }
            budget = budget.saturating_sub(bytes.len());
            text = replace_refs(&text, &rel, &data_uri(&f.rel, &bytes));
        }
        Ok(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        use std::io::Write;
        let mut w = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        for (name, content) in files {
            w.start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            w.write_all(content).unwrap();
        }
        w.finish().unwrap().into_inner()
    }

    #[test]
    fn reads_pages_as_text() {
        let html = r#"<!doctype html><html><head><title>Étude</title><style>h1{color:red}</style>
            <script>alert("x")</script></head><body><h1>Files de messages</h1>
            <p>Comparatif&nbsp;: Kafka &amp; RabbitMQ &#8212; &laquo;&#xE9;t&eacute;&raquo;</p>
            <ul><li>Débit</li><li>Coût</li></ul><table><tr><th>Outil</th><th>Note</th></tr>
            <tr><td>Kafka</td><td>4</td></tr></table><!-- caché --><svg><text>non</text></svg></body></html>"#;
        let text = html_to_text(html);
        assert!(text.starts_with("Étude"), "{text}");
        assert!(text.contains("# Files de messages"), "{text}");
        assert!(text.contains("Comparatif : Kafka & RabbitMQ — «été»"), "{text}");
        assert!(text.contains("- Débit\n- Coût"), "{text}");
        assert!(text.contains("| Kafka | 4"), "{text}");
        assert!(
            !text.contains("alert")
                && !text.contains("color")
                && !text.contains("caché")
                && !text.contains("non")
        );
    }

    #[test]
    fn computes_relative_paths_and_entries() {
        assert_eq!(relative_to("", "img/a.png"), "img/a.png");
        assert_eq!(relative_to("project/", "project/img/a.png"), "img/a.png");
        assert_eq!(relative_to("project/pages/", "project/style.css"), "../style.css");
        let names: Vec<String> = ["project/B.dc.html", "project/A.dc.html", "img/x.png"]
            .map(String::from)
            .to_vec();
        assert_eq!(pick_entry(None, &names).as_deref(), Some("project/A.dc.html"));
        assert_eq!(
            pick_entry(Some("project/B.dc.html"), &names).as_deref(),
            Some("project/B.dc.html")
        );
        assert_eq!(
            pick_entry(Some("absent.html"), &names).as_deref(),
            Some("project/A.dc.html")
        );
        let with_index: Vec<String> = ["b.html", "index.html", "a/z.html"].map(String::from).to_vec();
        assert_eq!(pick_entry(None, &with_index).as_deref(), Some("index.html"));
        let (part, total, next) = slice_chars("abcdéf", 2, 3);
        assert_eq!((part.as_str(), total, next), ("cdé", 6, Some(5)));
    }

    #[test]
    fn unzips_without_the_single_top_folder() {
        let zip = zip_of(&[
            ("site/index.html", b"<p>x</p>"),
            ("site/img/a.png", b"png"),
            ("__MACOSX/._x", b"x"),
        ]);
        let files = unzip("export.zip", zip).unwrap();
        let names: Vec<&str> = files.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(names, ["index.html", "img/a.png"]);
    }
}
