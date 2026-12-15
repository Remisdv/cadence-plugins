/**
 * Architecture en canvas : natures de carte, cartes tirées du catalogue de technos, mise en page
 * des architectures sans positions, arborescence cible d'un service (arbre affichable, édition par
 * chemins, comparaison avec les fichiers réels du dépôt). Fonctions pures, testées.
 */
import type { BadgeTone } from "@cadence/ui";
import type { ArchiService, ArchiTemplate, ArchiTreeEntry, Architecture } from "./domain";
import type { TechnoCategory } from "./technos/logos.generated";

export const serviceKinds = [
  "proxy",
  "frontend",
  "backend",
  "worker",
  "queue",
  "cache",
  "database",
  "external",
  "autre",
] as const;
export type ServiceKind = (typeof serviceKinds)[number];

export const kindMeta: Record<
  ServiceKind,
  { label: string; tone: BadgeTone; column: number; color: string }
> = {
  proxy: { label: "Proxy / entrée", tone: "purple", column: 0, color: "var(--color-purple)" },
  frontend: { label: "Front-end", tone: "blue", column: 1, color: "var(--color-blue)" },
  backend: { label: "Back-end", tone: "clay", column: 2, color: "var(--color-clay)" },
  worker: { label: "Tâches de fond", tone: "amber", column: 2, color: "var(--color-amber)" },
  queue: { label: "File de messages", tone: "purple", column: 3, color: "var(--color-purple)" },
  cache: { label: "Cache", tone: "amber", column: 3, color: "var(--color-amber)" },
  database: { label: "Base de données", tone: "green", column: 4, color: "var(--color-green)" },
  external: { label: "Service externe", tone: "neutral", column: 5, color: "var(--color-tx3)" },
  autre: { label: "Autre", tone: "muted", column: 5, color: "var(--color-tx3)" },
};

export const kindOf = (k: string): ServiceKind =>
  (serviceKinds as readonly string[]).includes(k) ? (k as ServiceKind) : "autre";

/** Taille d'une carte sur le canvas (le serveur range une carte dans une zone par son centre). */
export const CARD_W = 220;
export const CARD_H = 84;
const COL_GAP = 110;
const ROW_GAP = 40;

/** Nature proposée pour une carte posée depuis une techno du catalogue. */
export function kindForTechno(id: string, category: TechnoCategory): ServiceKind {
  if (["redis", "memcached", "valkey", "dragonfly"].includes(id)) return "cache";
  switch (category) {
    case "front":
    case "mobile":
      return "frontend";
    case "back":
    case "langage":
    case "api":
    case "ia":
    case "securite":
    case "cms":
      return "backend";
    case "database":
      return "database";
    case "messaging":
      return "queue";
    case "reseau":
      return "proxy";
    case "data":
      return "worker";
    case "cloud":
    case "services":
      return "external";
    default:
      return "autre";
  }
}

/** Identifiant tiré d'un nom, unique parmi `taken` (minuscules, chiffres, tirets). */
export function archiId(name: string, taken: string[], fallback: string): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || fallback;
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** Tous les identifiants pris (cartes, zones, notes partagent le même espace). */
export const takenIds = (a: Architecture) => [
  ...a.services.map((s) => s.id),
  ...(a.zones ?? []).map((z) => z.id),
  ...(a.notes ?? []).map((n) => n.id),
];

/** Carte vide, prête à poser. */
export function newCard(
  a: Architecture,
  init: Partial<ArchiService> & { name: string },
  at: { x: number; y: number },
): ArchiService {
  return {
    kind: "autre",
    tech: "",
    path: "",
    description: "",
    tree: [],
    rules: [],
    conventions: [],
    ...init,
    id: archiId(init.name, takenIds(a), "carte"),
    x: Math.round(at.x),
    y: Math.round(at.y),
  };
}

/** Retire une carte et ses liens. */
export function removeService(a: Architecture, id: string): Architecture {
  return {
    ...a,
    services: a.services.filter((s) => s.id !== id),
    links: a.links.filter((l) => l.from !== id && l.to !== id),
  };
}

/**
 * Cartes sans position (format 1, ou toutes à l'origine) : rangées en colonnes de l'entrée vers
 * les données (proxy → front → back → messages → données → externes).
 */
export function layoutIfNeeded(a: Architecture): Architecture {
  if (a.services.length < 2 || a.services.some((s) => s.x !== 0 || s.y !== 0)) return a;
  const columns = new Map<number, ArchiService[]>();
  for (const s of a.services) {
    const c = kindMeta[kindOf(s.kind)].column;
    columns.set(c, [...(columns.get(c) ?? []), s]);
  }
  const used = [...columns.keys()].sort((x, y) => x - y);
  const tallest = Math.max(1, ...used.map((c) => columns.get(c)!.length));
  const height = tallest * CARD_H + (tallest - 1) * ROW_GAP;
  const placed = new Map<string, { x: number; y: number }>();
  used.forEach((c, i) => {
    const list = columns.get(c)!;
    const block = list.length * CARD_H + (list.length - 1) * ROW_GAP;
    const top = (height - block) / 2;
    list.forEach((s, j) =>
      placed.set(s.id, {
        x: i * (CARD_W + COL_GAP),
        y: Math.round(top + j * (CARD_H + ROW_GAP)),
      }),
    );
  });
  return { ...a, services: a.services.map((s) => ({ ...s, ...placed.get(s.id)! })) };
}

/** Modèles d'arborescence qui conviennent à une carte (techno principale ou secondaires). */
export function templatesFor(card: ArchiService, templates: ArchiTemplate[]): ArchiTemplate[] {
  const ids = new Set([card.techno, ...(card.stack ?? [])].filter(Boolean) as string[]);
  return templates.filter((t) => t.scope === "service" && t.technos.some((id) => ids.has(id)));
}

/* ---------- Arborescence cible ---------- */

export const isDir = (path: string) => path.endsWith("/");
const trimDir = (path: string) => path.replace(/\/+$/, "");

/** Nœud de l'arbre affiché : une entrée, ou un dossier intermédiaire implicite. */
export interface TreeNode {
  /** Chemin complet (dossiers terminés par `/`). */
  path: string;
  name: string;
  dir: boolean;
  role: string;
  /** Présent tel quel dans `tree` (sinon : dossier déduit d'un chemin plus profond). */
  explicit: boolean;
  depth: number;
  children: TreeNode[];
}

/** Arbre d'une liste de chemins, dans l'ordre de saisie (dossiers intermédiaires déduits). */
export function buildTree(entries: ArchiTreeEntry[]): TreeNode[] {
  const roots: TreeNode[] = [];
  for (const e of entries) {
    const segments = trimDir(e.path.trim()).split("/");
    let level = roots;
    segments.forEach((name, i) => {
      const last = i === segments.length - 1;
      const dir = !last || isDir(e.path.trim());
      const path = segments.slice(0, i + 1).join("/") + (dir ? "/" : "");
      let node = level.find((n) => n.name === name && n.dir === dir);
      if (!node) {
        node = { path, name, dir, role: "", explicit: false, depth: i, children: [] };
        level.push(node);
      }
      if (last) {
        node.role = e.role;
        node.explicit = true;
      }
      level = node.children;
    });
  }
  return roots;
}

/** Nœuds dans l'ordre d'affichage (parcours en profondeur). */
export function flattenTree(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((n) => [n, ...flattenTree(n.children)]);
}

const under = (path: string, dir: string) => dir.endsWith("/") && path.startsWith(dir);

/** Ajoute une entrée (sans doublon). */
export function addEntry(tree: ArchiTreeEntry[], path: string, role = ""): ArchiTreeEntry[] {
  const p = path.trim().replace(/^\/+/, "");
  if (!p || tree.some((e) => e.path === p)) return tree;
  return [...tree, { path: p, role }];
}

/** Rôle d'un nœud (un dossier implicite devient une entrée). */
export function setRole(tree: ArchiTreeEntry[], path: string, role: string): ArchiTreeEntry[] {
  return tree.some((e) => e.path === path)
    ? tree.map((e) => (e.path === path ? { ...e, role } : e))
    : [...tree, { path, role }];
}

/** Retire un nœud et, pour un dossier, tout ce qu'il contient. */
export function removeNode(tree: ArchiTreeEntry[], path: string): ArchiTreeEntry[] {
  return tree.filter((e) => e.path !== path && !under(e.path, path));
}

/** Renomme un nœud (dernier segment) ; un dossier entraîne son contenu. */
export function renameNode(tree: ArchiTreeEntry[], path: string, name: string): ArchiTreeEntry[] {
  const clean = name.trim().replace(/\//g, "");
  if (!clean) return tree;
  const dir = isDir(path);
  const parent = trimDir(path).split("/").slice(0, -1).join("/");
  const next = (parent ? `${parent}/` : "") + clean + (dir ? "/" : "");
  if (next === path) return tree;
  return tree.map((e) =>
    e.path === path
      ? { ...e, path: next }
      : dir && under(e.path, path)
        ? { ...e, path: next + e.path.slice(path.length) }
        : e,
  );
}

/** Motif d'un chemin cible en expression régulière (`<nom>` et `*` : un segment, `**` : tout). */
export function patternRegex(pattern: string): RegExp {
  const segments = trimDir(pattern.trim()).split("/");
  const parts = segments.map((seg) => {
    if (seg === "**") return "(?:[^/]+/)*";
    const body = seg
      .split(/(<[^>]*>|\*)/)
      .map((piece) =>
        piece === "*"
          ? "[^/]*"
          : /^<[^>]*>$/.test(piece)
            ? "[^/]+"
            : piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
      )
      .join("");
    return `${body}/`;
  });
  // `**/` absorbe le séparateur suivant.
  const source = parts.join("").replace(/\/$/, "");
  return new RegExp(`^${source}$`);
}

export type EntryStatus = "present" | "missing";

export interface TreeComparison {
  /** Statut de chaque chemin cible (entrées et dossiers déduits). */
  status: Map<string, { status: EntryStatus; matches: string[] }>;
  present: number;
  missing: number;
  /** Dossiers réels hors plan, là où le plan détaille le contenu de leur parent. */
  extras: string[];
}

/**
 * Compare l'arborescence cible aux chemins réels (`architecture_files`) : chaque chemin cible
 * est présent s'il correspond à au moins un chemin réel du même type (dossier ou fichier) ; un
 * dossier réel est « hors plan » quand son parent est prévu, que le plan détaille ce parent et
 * qu'aucun motif ne le prévoit, ni lui, ni rien en dessous.
 */
export function compareTree(entries: ArchiTreeEntry[], real: string[]): TreeComparison {
  const nodes = flattenTree(buildTree(entries));
  const status = new Map<string, { status: EntryStatus; matches: string[] }>();
  let present = 0;
  let missing = 0;
  const realDirs = real.filter(isDir);
  const realFiles = real.filter((p) => !isDir(p));
  const regexes = nodes.map((n) => ({ node: n, re: patternRegex(n.path) }));
  for (const { node, re } of regexes) {
    const pool = node.dir ? realDirs : realFiles;
    const matches = pool.filter((p) => re.test(trimDir(p)));
    status.set(node.path, { status: matches.length ? "present" : "missing", matches });
    if (node.explicit) {
      if (matches.length) present++;
      else missing++;
    }
  }
  const planned = (dir: string) =>
    regexes.some(({ node, re }) => node.dir && re.test(trimDir(dir)));
  // Dossiers cibles dont le plan détaille le contenu (ils ont des enfants).
  const detailed = regexes.filter(({ node }) => node.dir && node.children.length > 0);
  const extras = realDirs.filter((dir) => {
    if (planned(dir)) return false;
    const segments = trimDir(dir).split("/");
    if (segments[segments.length - 1]!.startsWith(".")) return false;
    const parent = segments.slice(0, -1).join("/");
    const parentDetailed = parent
      ? detailed.some(({ re }) => re.test(parent))
      : nodes.some((n) => n.depth === 0);
    if (!parentDetailed) return false;
    // Un motif plus profond (`**`, `<x>`) peut encore le prévoir via un descendant.
    return !regexes.some(({ node }) => {
      const prefix = trimDir(node.path).split("/").slice(0, segments.length).join("/");
      return prefix.includes("**") || patternRegex(`${prefix}/`).test(trimDir(dir));
    });
  });
  return { status, present, missing, extras };
}

/** Lignes non vides d'un texte (règles, conventions saisies une par ligne). */
export const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/* ---------- Accroche des liens entre cartes ---------- */

/** Rectangle d'une carte sur le canvas (taille mesurée). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Side = "top" | "right" | "bottom" | "left";

/** Bout d'un lien : point sur le bord d'une carte, et ce bord. */
export interface Anchor {
  x: number;
  y: number;
  side: Side;
}

/** Marge entre un point d'accroche et le coin de la carte. */
const ANCHOR_MARGIN = 18;

const clamp = (v: number, lo: number, hi: number) =>
  lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));

/**
 * Où un lien quitte la carte `a` et entre dans la carte `b`, d'après leur taille réelle : par les
 * flancs si les cartes sont plutôt côte à côte, par le haut et le bas si elles sont plutôt
 * l'une au-dessus de l'autre. Le point glisse le long du bord vers l'autre carte : deux cartes
 * qui se font face se relient par un trait droit, et les liens d'une même carte partent de
 * points différents au lieu de s'empiler au milieu du bord.
 */
export function edgeAnchors(a: Box, b: Box): { from: Anchor; to: Anchor } {
  const acx = a.x + a.w / 2;
  const acy = a.y + a.h / 2;
  const bcx = b.x + b.w / 2;
  const bcy = b.y + b.h / 2;
  // Écart entre les bords (négatif : les cartes se chevauchent sur cet axe).
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  const sideways =
    gapX > 0 && gapY > 0
      ? gapX >= gapY
      : gapX > 0
        ? true
        : gapY > 0
          ? false
          : Math.abs(bcx - acx) >= Math.abs(bcy - acy);
  const m = ANCHOR_MARGIN;
  if (sideways) {
    const right = bcx >= acx;
    const lo = Math.max(a.y, b.y) + m;
    const hi = Math.min(a.y + a.h, b.y + b.h) - m;
    const shared = lo <= hi ? (lo + hi) / 2 : null;
    return {
      from: {
        x: right ? a.x + a.w : a.x,
        y: shared ?? clamp(bcy, a.y + m, a.y + a.h - m),
        side: right ? "right" : "left",
      },
      to: {
        x: right ? b.x : b.x + b.w,
        y: shared ?? clamp(acy, b.y + m, b.y + b.h - m),
        side: right ? "left" : "right",
      },
    };
  }
  const down = bcy >= acy;
  const lo = Math.max(a.x, b.x) + m;
  const hi = Math.min(a.x + a.w, b.x + b.w) - m;
  const shared = lo <= hi ? (lo + hi) / 2 : null;
  return {
    from: {
      x: shared ?? clamp(bcx, a.x + m, a.x + a.w - m),
      y: down ? a.y + a.h : a.y,
      side: down ? "bottom" : "top",
    },
    to: {
      x: shared ?? clamp(acx, b.x + m, b.x + b.w - m),
      y: down ? b.y : b.y + b.h,
      side: down ? "top" : "bottom",
    },
  };
}
