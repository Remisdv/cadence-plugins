/**
 * Artefacts du projet : pages HTML produites par Claude (études, docs, designs), rangées dans le
 * dépôt sur la branche permanente `artefacts` (dossier `artefacts/<id>/`, fiche `artefact.json`),
 * chacune rattachée ou non à un service de l'architecture. Types des outils (`list_artefacts`,
 * `get_artefact`, `artefact_save`) et fonctions pures de la page Artefacts.
 */
import type { IconName } from "@cadence/ui";
import type { ArchiService } from "./domain";

export type ArtefactKind = "etude" | "doc" | "design";

export const ARTEFACT_KINDS: ArtefactKind[] = ["etude", "doc", "design"];

export const KIND_META: Record<
  ArtefactKind,
  { label: string; plural: string; icon: IconName; tone: "blue" | "neutral" | "purple" }
> = {
  etude: { label: "Étude", plural: "Études", icon: "search", tone: "blue" },
  doc: { label: "Doc", plural: "Docs", icon: "book", tone: "neutral" },
  design: { label: "Design", plural: "Designs", icon: "layers", tone: "purple" },
};

/** Artefact de `list_artefacts`. */
export interface Artefact {
  id: string;
  name: string;
  kind: ArtefactKind;
  /** Service de l'architecture (`id` d'une carte) ; absent : tout le projet. */
  service?: string | null;
  description?: string;
  /** Lien d'origine (claude.ai). */
  source?: string | null;
  /** Page affichée d'abord. */
  entry: string | null;
  /** Pages HTML, page d'entrée d'abord. */
  pages: string[];
  /** `artefacts/<id>`. */
  path: string;
  files: number;
  size: number;
  /** `pending` : lien seulement, fichiers à importer. */
  status: "pending" | "imported";
  added_on: string;
  updated_on?: string | null;
}

/** Ancien design (registre de l'issue d'état), à migrer. */
export interface LegacyDesign {
  id: string;
  name: string;
  url: string;
  status: "pending" | "imported";
  description?: string;
}

export interface ArtefactList {
  repo: string;
  branch: string;
  /** La branche `artefacts` existe. */
  exists: boolean;
  artefacts: Artefact[];
  legacy_designs: LegacyDesign[];
}

/** `get_artefact` (`format: "apercu"` pour l'écran). */
export interface ArtefactDetail extends Artefact {
  repo: string;
  branch: string;
  file_list: { path: string; size: number }[];
  file?: string | null;
  content?: string;
  message?: string;
}

/** Fichier envoyé à `artefact_save`. */
export type ArtefactFileInput =
  | { name: string; text: string }
  | { name: string; content_base64: string }
  | { path: string; name?: string };

/** Nom lisible d'une page : `project/V2-Chat.dc.html` → `V2-Chat`. */
export const pageLabel = (path: string) =>
  (path.split("/").pop() ?? path).replace(/(\.dc)?\.html?$/i, "");

/**
 * Ouvre une maquette sur un écran : `window.CADENCE_SCREEN` est posé avant ses scripts (une
 * maquette de bloc affiche d'emblée l'écran demandé, voir la skill generer-maquette).
 */
export function withScreen(html: string, screen: string | null | undefined): string {
  if (!screen) return html;
  const script = `<script>window.CADENCE_SCREEN=${JSON.stringify(screen).replace(/</g, "\\u003c")};</script>`;
  // Dans <head>, sinon juste après <html> ou le doctype (avant, la page passerait en mode quirks).
  const at =
    /<head(?:\s[^>]*)?>/i.exec(html) ??
    /<html(?:\s[^>]*)?>/i.exec(html) ??
    /^\s*<!doctype[^>]*>/i.exec(html);
  if (!at) return script + html;
  const end = at.index + at[0].length;
  return html.slice(0, end) + script + html.slice(end);
}

/** Mode d'affichage par défaut : un design sur un plan de travail, le reste comme une page. */
export const defaultMode = (kind: ArtefactKind): "page" | "plan" =>
  kind === "design" ? "plan" : "page";

/** Titre d'une page HTML collée (`<title>`, sinon premier `<h1>`), entités simples décodées. */
export function htmlTitle(html: string): string {
  const m =
    /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) ?? /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (!m) return "";
  return m[1]!
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/** Nom proposé d'après un fichier : `etude-kafka_v2.html` → `etude kafka v2`. */
export function nameFromFile(path: string): string {
  const base = path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
  return base
    .replace(/(\.dc)?\.(html?|zip)$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
}

/** Lien claude.ai valide pour un import par l'IA. */
export const isClaudeUrl = (url: string) => /^https:\/\/claude\.ai\/\S+$/.test(url.trim());

export interface ArtefactFilter {
  kind: ArtefactKind | "all";
  /** `all`, `""` (tout le projet) ou l'id d'un service. */
  service: string;
  query: string;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filterArtefacts(list: Artefact[], f: ArtefactFilter): Artefact[] {
  const q = fold(f.query.trim());
  return list.filter(
    (a) =>
      (f.kind === "all" || a.kind === f.kind) &&
      (f.service === "all" || (a.service ?? "") === f.service) &&
      (!q || fold(`${a.name} ${a.description ?? ""}`).includes(q)),
  );
}

export interface ArtefactGroup {
  /** `""` : tout le projet. */
  id: string;
  label: string;
  service: ArchiService | null;
  items: Artefact[];
}

/**
 * Artefacts rangés par service, dans l'ordre de l'architecture ; « Tout le projet » d'abord, un
 * service inconnu (carte supprimée) à la fin sous son identifiant.
 */
export function groupByService(list: Artefact[], services: ArchiService[]): ArtefactGroup[] {
  const groups: ArtefactGroup[] = [];
  const project = list.filter((a) => !a.service);
  if (project.length)
    groups.push({ id: "", label: "Tout le projet", service: null, items: project });
  for (const s of services) {
    const items = list.filter((a) => a.service === s.id);
    if (items.length) groups.push({ id: s.id, label: s.name, service: s, items });
  }
  const known = new Set(services.map((s) => s.id));
  const orphans = [
    ...new Set(list.map((a) => a.service).filter((s): s is string => !!s && !known.has(s))),
  ];
  for (const id of orphans.sort()) {
    groups.push({
      id,
      label: `${id} (absent de l'architecture)`,
      service: null,
      items: list.filter((a) => a.service === id),
    });
  }
  return groups;
}

/** Nombre d'artefacts par catégorie (onglets). */
export function countByKind(list: Artefact[]): Record<ArtefactKind | "all", number> {
  const out = { all: list.length, etude: 0, doc: 0, design: 0 };
  for (const a of list) out[a.kind] += 1;
  return out;
}

/** Contexte de l'action `importer-artefact` (`context = "artefact"`). */
export function importContext(repo: string, a: Pick<Artefact, "id" | "name" | "source">) {
  if (!a.source) return null;
  return { type: "artefact" as const, repo, artefact: a.id, url: a.source, name: a.name };
}
