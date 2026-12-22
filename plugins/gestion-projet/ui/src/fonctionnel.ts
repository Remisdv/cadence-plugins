/**
 * Architecture fonctionnelle (recueil du besoin) : blocs fonctionnels reliés par des flux, rôles
 * du projet, et dans chaque bloc ses pages, ses fonctionnalités (user stories MoSCoW), la matrice
 * des droits rôles × fonctionnalités et ses entités de données. Types des réponses de
 * `fonctionnel_get` / `fonctionnel_save` et fonctions pures (création, suppressions qui nettoient
 * les références, matrice, compteurs, contextes des actions IA), testées.
 */
import type { BadgeTone } from "@cadence/ui";
import { archiId } from "./archi";
import type { IssueStatus } from "./domain";

/* ---------- Modèle (architecture/fonctionnel.json) ---------- */

export type Priority = "must" | "should" | "could" | "wont";
export type Access = "lecture" | "ecriture";
/** Sous-catégorie d'un bloc : écran (page), traitement back-end ou données (sans interface). */
export type PageKind = "ecran" | "backend" | "donnees";

export interface FRole {
  id: string;
  name: string;
  description: string;
}

export interface FPage {
  id: string;
  name: string;
  /** Écran (défaut), back-end ou données : seuls les écrans ont rôles, navigation et maquette. */
  kind: PageKind;
  description: string;
  /** Rôles qui accèdent à la page. */
  roles: string[];
  /** Navigation : pages atteintes depuis celle-ci (tous blocs, écrans seulement). */
  links: string[];
  /** Maquette : id de l'artefact design où l'écran est dessiné (en principe celle du bloc). */
  maquette?: string | null;
}

export interface FFeature {
  id: string;
  title: string;
  /** « En tant que » (id de rôle). */
  role?: string | null;
  /** « je veux… ». */
  want: string;
  /** « afin de… ». */
  benefit: string;
  priority: Priority;
  criteria: string[];
  /** Sous-catégories (pages, back-end, données) où vit la fonctionnalité. */
  pages: string[];
  /** Droits : rôle → lecture / écriture (absent : aucun). */
  access: Record<string, Access>;
  /** Issues GitHub liées. */
  issues: number[];
  /** Besoin du client sur 20 (à quel point il en a besoin, il la veut) ; absent : pas notée. */
  need?: number | null;
  /** Justification de la note, sources citées. */
  need_note?: string;
}

export interface FEntity {
  name: string;
  fields: string[];
  description: string;
}

export interface FBlock {
  id: string;
  name: string;
  description: string;
  /** Couleur choisie (`#rrggbb`) ; absente : couleur par défaut. */
  color?: string | null;
  /** Services de l'architecture technique (ids). */
  services: string[];
  /** Maquette du bloc : id d'un artefact design, app cliquable qui réunit ses écrans. */
  maquette?: string | null;
  x: number;
  y: number;
  pages: FPage[];
  features: FFeature[];
  entities: FEntity[];
}

export interface FFlow {
  from: string;
  to: string;
  label: string;
  data: string[];
  both: boolean;
}

export interface Fonctionnel {
  version: number;
  roles: FRole[];
  blocks: FBlock[];
  flows: FFlow[];
}

/** Issue liée, telle que rendue par `fonctionnel_get` (`issues`). */
export interface LinkedIssue {
  number: number;
  title: string;
  state: "open" | "closed";
  status: IssueStatus;
  url: string;
}

/** Service de l'architecture technique (pour rattacher un bloc). */
export interface TechService {
  id: string;
  name: string;
  kind: string;
  tech: string;
}

export interface FonctionnelResponse {
  repo: string;
  branch: string;
  path: string;
  markdown_path: string;
  url: string;
  exists: boolean;
  sha: string | null;
  fonctionnel: Fonctionnel | null;
  issues: Record<string, LinkedIssue>;
  services: TechService[];
}

/* ---------- Libellés ---------- */

export const PAGE_KINDS: PageKind[] = ["ecran", "backend", "donnees"];

export const PAGE_KIND_META: Record<
  PageKind,
  { label: string; icon: "file" | "settings" | "layers"; hint: string; placeholder: string }
> = {
  ecran: {
    label: "Écran",
    icon: "file",
    hint: "une page de l'interface : rôles, navigation, maquette",
    placeholder: "Nouvel écran (ex. Tableau de bord)",
  },
  backend: {
    label: "Back-end",
    icon: "settings",
    hint: "traitement sans interface : API, tâche planifiée, règle métier",
    placeholder: "Nouveau traitement (ex. Import EDI nocturne)",
  },
  donnees: {
    label: "Données",
    icon: "layers",
    hint: "stockage ou mise en forme des données, sans interface",
    placeholder: "Nouvel ensemble de données (ex. Entrepôt des ventes)",
  },
};

/** Écran (a une interface), par opposition au back-end et aux données. */
export const isScreen = (p: Pick<FPage, "kind">) => p.kind === "ecran";

export const PRIORITIES: Priority[] = ["must", "should", "could", "wont"];

export const PRIORITY_META: Record<
  Priority,
  { label: string; short: string; hint: string; tone: BadgeTone }
> = {
  must: { label: "Indispensable", short: "Must", hint: "sans elle, pas de livraison", tone: "red" },
  should: {
    label: "Importante",
    short: "Should",
    hint: "attendue, mais contournable",
    tone: "amber",
  },
  could: { label: "Souhaitable", short: "Could", hint: "si le temps le permet", tone: "blue" },
  wont: {
    label: "Pas maintenant",
    short: "Won't",
    hint: "écartée de cette version",
    tone: "neutral",
  },
};

export const ACCESS_META: Record<Access, { label: string; short: string; tone: BadgeTone }> = {
  lecture: { label: "Lecture", short: "L", tone: "blue" },
  ecriture: { label: "Écriture", short: "É", tone: "green" },
};

/** Couleurs par défaut d'un bloc sans couleur choisie : tokens du thème, par position. */
const DEFAULT_TONES = [
  "var(--color-blue)",
  "var(--color-clay)",
  "var(--color-green)",
  "var(--color-purple)",
  "var(--color-amber)",
];

export function blockColor(f: Fonctionnel, b: FBlock): string {
  if (b.color) return b.color;
  const i = Math.max(
    0,
    f.blocks.findIndex((x) => x.id === b.id),
  );
  return DEFAULT_TONES[i % DEFAULT_TONES.length]!;
}

/** Fond teinté d'une couleur (hex ou variable CSS). */
export const tint = (color: string, pct: number) =>
  `color-mix(in srgb, ${color} ${pct}%, transparent)`;

/** Taille d'un bloc sur la carte. */
export const BLOCK_W = 250;
export const BLOCK_H = 150;

/* ---------- Lecture ---------- */

/** Document lu, complété des champs absents (JSON écrit à la main, ancienne version). */
export function prepare(f: Partial<Fonctionnel> | null | undefined): Fonctionnel | null {
  if (!f) return null;
  return {
    version: f.version ?? 1,
    roles: (f.roles ?? []).map((r) => ({ ...r, description: r.description ?? "" })),
    blocks: (f.blocks ?? []).map((b, i) => ({
      ...b,
      description: b.description ?? "",
      services: b.services ?? [],
      x: b.x ?? (i % 3) * 330,
      y: b.y ?? Math.floor(i / 3) * 230,
      pages: (b.pages ?? []).map((p) => ({
        ...p,
        kind: PAGE_KINDS.includes(p.kind) ? p.kind : "ecran",
        description: p.description ?? "",
        roles: p.roles ?? [],
        links: p.links ?? [],
      })),
      features: (b.features ?? []).map((x) => ({
        ...x,
        want: x.want ?? "",
        benefit: x.benefit ?? "",
        priority: x.priority ?? "should",
        criteria: x.criteria ?? [],
        pages: x.pages ?? [],
        access: x.access ?? {},
        issues: x.issues ?? [],
        need: x.need ?? null,
        need_note: x.need_note ?? "",
      })),
      entities: (b.entities ?? []).map((e) => ({
        ...e,
        fields: e.fields ?? [],
        description: e.description ?? "",
      })),
    })),
    flows: (f.flows ?? []).map((fl) => ({
      ...fl,
      label: fl.label ?? "",
      data: fl.data ?? [],
      both: !!fl.both,
    })),
  };
}

export const emptyDoc = (): Fonctionnel => ({ version: 1, roles: [], blocks: [], flows: [] });

export const allPages = (f: Fonctionnel) => f.blocks.flatMap((b) => b.pages);
export const allFeatures = (f: Fonctionnel) => f.blocks.flatMap((b) => b.features);

/** Identifiants pris par les pages et fonctionnalités (uniques dans tout le document). */
export const takenItemIds = (f: Fonctionnel) => [
  ...allPages(f).map((p) => p.id),
  ...allFeatures(f).map((x) => x.id),
];

export const roleName = (f: Fonctionnel, id: string) =>
  f.roles.find((r) => r.id === id)?.name ?? id;

export const pageName = (f: Fonctionnel, id: string) =>
  allPages(f).find((p) => p.id === id)?.name ?? id;

/** Bloc qui contient une page. */
export const blockOfPage = (f: Fonctionnel, pageId: string) =>
  f.blocks.find((b) => b.pages.some((p) => p.id === pageId)) ?? null;

/** « En tant que Client, je veux … afin de … ». */
export function storyText(f: Fonctionnel, x: FFeature): string {
  let s = "";
  if (x.role) s += `En tant que ${roleName(f, x.role)}, `;
  if (x.want.trim()) s += `${s ? "je veux" : "Je veux"} ${x.want.trim()}`;
  if (x.benefit.trim()) s += `${s ? " afin de" : "Afin de"} ${x.benefit.trim()}`;
  s = s.trim().replace(/,$/, "");
  return s && !s.endsWith(".") ? `${s}.` : s;
}

/** Pages qui mènent à `pageId`. */
export const incomingPages = (f: Fonctionnel, pageId: string) =>
  allPages(f).filter((p) => p.links.includes(pageId));

/** Fonctionnalités qui vivent sur une page. */
export const featuresOfPage = (f: Fonctionnel, pageId: string) =>
  allFeatures(f).filter((x) => x.pages.includes(pageId));

/** Rôles concernés par un bloc : pages, « en tant que », droits. */
export function rolesOfBlock(b: FBlock): string[] {
  const set = new Set<string>();
  for (const p of b.pages) for (const r of p.roles) set.add(r);
  for (const x of b.features) {
    if (x.role) set.add(x.role);
    for (const r of Object.keys(x.access)) set.add(r);
  }
  return [...set];
}

/** Avancement d'une liste d'issues liées : terminées (fermées) sur connues. */
export function issueProgress(
  numbers: readonly number[],
  issues: Record<string, LinkedIssue>,
): { total: number; done: number; known: number } {
  let done = 0;
  let known = 0;
  for (const n of numbers) {
    const i = issues[String(n)];
    if (!i) continue;
    known++;
    if (i.state === "closed" || i.status === "done") done++;
  }
  return { total: numbers.length, done, known };
}

/** Compteurs d'un bloc pour la carte. */
export function blockStats(b: FBlock, issues: Record<string, LinkedIssue>) {
  const numbers = [...new Set(b.features.flatMap((x) => x.issues))];
  return {
    roles: rolesOfBlock(b).length,
    pages: b.pages.filter(isScreen).length,
    hidden: b.pages.filter((p) => !isScreen(p)).length,
    features: b.features.length,
    must: b.features.filter((x) => x.priority === "must").length,
    maquettes: b.pages.filter((p) => p.maquette).length,
    issues: issueProgress(numbers, issues),
  };
}

/** Fonctionnalités rangées par priorité MoSCoW (groupes vides omis). */
export function byPriority(
  features: readonly FFeature[],
): { priority: Priority; items: FFeature[] }[] {
  return PRIORITIES.map((priority) => ({
    priority,
    items: features.filter((x) => x.priority === priority),
  })).filter((g) => g.items.length > 0);
}

/**
 * Disposition du parcours des pages d'un bloc (non enregistrée) : une colonne par profondeur de
 * navigation depuis les pages d'entrée (sans lien entrant du bloc), une ligne par page.
 */
export function pageLayout(
  pages: readonly FPage[],
  gap = { x: 240, y: 104 },
): Record<string, { x: number; y: number }> {
  const ids = new Set(pages.map((p) => p.id));
  const linked = new Set(pages.flatMap((p) => p.links.filter((l) => ids.has(l) && l !== p.id)));
  const depth = new Map<string, number>();
  const walk = (starts: string[]) => {
    const queue = starts.filter((id) => !depth.has(id));
    for (const id of queue) depth.set(id, 0);
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]!;
      for (const l of pages.find((p) => p.id === id)!.links)
        if (ids.has(l) && !depth.has(l)) {
          depth.set(l, depth.get(id)! + 1);
          queue.push(l);
        }
    }
  };
  walk(pages.filter((p) => !linked.has(p.id)).map((p) => p.id));
  // Boucles sans page d'entrée : la première page non atteinte sert d'entrée.
  for (const p of pages) if (!depth.has(p.id)) walk([p.id]);
  const rows = new Map<number, number>();
  const out: Record<string, { x: number; y: number }> = {};
  for (const p of pages) {
    const col = depth.get(p.id)!;
    const row = rows.get(col) ?? 0;
    rows.set(col, row + 1);
    out[p.id] = { x: col * gap.x, y: row * gap.y };
  }
  return out;
}

/* ---------- Matrice des droits ---------- */

/** Clic sur une case : aucun → lecture → écriture → aucun. */
export function nextAccess(current: Access | undefined): Access | undefined {
  if (!current) return "lecture";
  if (current === "lecture") return "ecriture";
  return undefined;
}

export function setAccess(x: FFeature, role: string, level: Access | undefined): FFeature {
  const access = { ...x.access };
  if (level) access[role] = level;
  else delete access[role];
  return { ...x, access };
}

/** Ajoute ou retire un élément d'une liste. */
export const toggle = <T>(list: readonly T[], item: T): T[] =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

/* ---------- Modifications ---------- */

export function updateBlock(f: Fonctionnel, id: string, edit: (b: FBlock) => FBlock): Fonctionnel {
  return { ...f, blocks: f.blocks.map((b) => (b.id === id ? edit(b) : b)) };
}

export function newBlock(f: Fonctionnel, name: string, at: { x: number; y: number }): FBlock {
  return {
    id: archiId(
      name,
      f.blocks.map((b) => b.id),
      "bloc",
    ),
    name,
    description: "",
    services: [],
    x: Math.round(at.x),
    y: Math.round(at.y),
    pages: [],
    features: [],
    entities: [],
  };
}

export function newRole(f: Fonctionnel, name: string): FRole {
  return {
    id: archiId(
      name,
      f.roles.map((r) => r.id),
      "role",
    ),
    name,
    description: "",
  };
}

export function newPage(
  f: Fonctionnel,
  name: string,
  roles: string[] = [],
  kind: PageKind = "ecran",
): FPage {
  return {
    id: archiId(name, takenItemIds(f), kind === "ecran" ? "page" : kind),
    name,
    kind,
    description: "",
    roles: kind === "ecran" ? roles : [],
    links: [],
  };
}

/**
 * Change le type d'une sous-catégorie. Hors écran, elle perd ce qui n'a de sens que pour une
 * interface : rôles d'accès, navigation (dans les deux sens) et maquette.
 */
export function setPageKind(f: Fonctionnel, id: string, kind: PageKind): Fonctionnel {
  const screen = kind === "ecran";
  return {
    ...f,
    blocks: f.blocks.map((b) => ({
      ...b,
      pages: b.pages.map((p) => {
        if (p.id === id)
          return screen ? { ...p, kind } : { ...p, kind, roles: [], links: [], maquette: null };
        return screen ? p : { ...p, links: p.links.filter((l) => l !== id) };
      }),
    })),
  };
}

/** Nouvelle fonctionnalité : le rôle « en tant que » reçoit l'écriture dans la matrice. */
export function newFeature(f: Fonctionnel, title: string, role?: string | null): FFeature {
  return {
    id: archiId(title, takenItemIds(f), "fonction"),
    title,
    role: role ?? null,
    want: "",
    benefit: "",
    priority: "should",
    criteria: [],
    pages: [],
    access: role ? { [role]: "ecriture" } : {},
    issues: [],
  };
}

/** Retire un rôle et toutes ses mentions (pages, « en tant que », droits). */
export function removeRole(f: Fonctionnel, id: string): Fonctionnel {
  return {
    ...f,
    roles: f.roles.filter((r) => r.id !== id),
    blocks: f.blocks.map((b) => ({
      ...b,
      pages: b.pages.map((p) => ({ ...p, roles: p.roles.filter((r) => r !== id) })),
      features: b.features.map((x) => ({
        ...setAccess(x, id, undefined),
        role: x.role === id ? null : x.role,
      })),
    })),
  };
}

/** Retire des pages et toutes les références vers elles (navigation, fonctionnalités). */
function dropPages(f: Fonctionnel, ids: Set<string>): Fonctionnel {
  return {
    ...f,
    blocks: f.blocks.map((b) => ({
      ...b,
      pages: b.pages
        .filter((p) => !ids.has(p.id))
        .map((p) => ({ ...p, links: p.links.filter((l) => !ids.has(l)) })),
      features: b.features.map((x) => ({ ...x, pages: x.pages.filter((p) => !ids.has(p)) })),
    })),
  };
}

export const removePage = (f: Fonctionnel, id: string) => dropPages(f, new Set([id]));

export function removeFeature(f: Fonctionnel, id: string): Fonctionnel {
  return {
    ...f,
    blocks: f.blocks.map((b) => ({ ...b, features: b.features.filter((x) => x.id !== id) })),
  };
}

/** Retire un bloc, ses flux et les liens de navigation vers ses pages. */
export function removeBlock(f: Fonctionnel, id: string): Fonctionnel {
  const block = f.blocks.find((b) => b.id === id);
  const cleaned = block ? dropPages(f, new Set(block.pages.map((p) => p.id))) : f;
  return {
    ...cleaned,
    blocks: cleaned.blocks.filter((b) => b.id !== id),
    flows: cleaned.flows.filter((fl) => fl.from !== id && fl.to !== id),
  };
}

/** Ajoute un flux entre deux blocs (pas de doublon dans le même sens, pas de boucle). */
export function addFlow(f: Fonctionnel, from: string, to: string): Fonctionnel {
  if (from === to || f.flows.some((fl) => fl.from === from && fl.to === to)) return f;
  if (!f.blocks.some((b) => b.id === from) || !f.blocks.some((b) => b.id === to)) return f;
  return { ...f, flows: [...f.flows, { from, to, label: "", data: [], both: false }] };
}

/** Entités connues (tous blocs), pour proposer les données d'un flux. */
export const entityNames = (f: Fonctionnel) => [
  ...new Set(f.blocks.flatMap((b) => b.entities.map((e) => e.name))),
];

/* ---------- Modèle de départ ---------- */

/**
 * Carte de départ d'une application web classique : rôles client et administrateur, et les cinq
 * blocs usuels reliés par leurs flux. Pages et fonctionnalités restent à écrire (ou à rédiger
 * avec l'IA).
 */
export function starterDoc(): Fonctionnel {
  const block = (id: string, name: string, description: string, x: number, y: number): FBlock => ({
    id,
    name,
    description,
    services: [],
    x,
    y,
    pages: [],
    features: [],
    entities: [],
  });
  return {
    version: 1,
    roles: [
      { id: "client", name: "Client", description: "Utilise le service depuis son espace." },
      { id: "admin", name: "Administrateur", description: "Gère le service et les comptes." },
    ],
    blocks: [
      block("espace-client", "Front espace client", "Ce que voit et fait le client.", 0, 0),
      block("back-office", "Back-office", "Gestion interne : comptes, contenus, suivi.", 0, 300),
      block("api", "API", "Règles métier et accès aux données pour les deux fronts.", 460, 150),
      block("stockage", "Stockage des données", "Bases et fichiers du service.", 920, 150),
      block("ingestion", "Ingestion de données", "Imports depuis les systèmes externes.", 920, 450),
    ],
    flows: [
      { from: "espace-client", to: "api", label: "Actions du client", data: [], both: true },
      { from: "back-office", to: "api", label: "Gestion", data: [], both: true },
      { from: "api", to: "stockage", label: "Lecture / écriture", data: [], both: true },
      { from: "ingestion", to: "stockage", label: "Import", data: [], both: false },
    ],
  };
}

/* ---------- Actions IA (contexte « fonctionnel ») ---------- */

export type FonctionnelContext = {
  type: "fonctionnel";
  repo: string;
  block?: string;
  page?: string;
  features?: string[];
};

/** `rediger-backlog` : tout le document, un bloc, ou des fonctionnalités choisies. */
export function featuresContext(
  repo: string,
  block?: string | null,
  features?: readonly string[],
): FonctionnelContext {
  return {
    type: "fonctionnel",
    repo,
    ...(block ? { block } : {}),
    ...(features && features.length ? { features: [...features] } : {}),
  };
}

/** `rediger-fonctionnel` : compléter tout le document ou un bloc. */
export function redactionContext(repo: string, block?: string | null): FonctionnelContext {
  return { type: "fonctionnel", repo, ...(block ? { block } : {}) };
}

/** `generer-maquette` : la maquette d'une page. */
export function maquetteContext(repo: string, block: string, page: string): FonctionnelContext {
  return { type: "fonctionnel", repo, block, page };
}

/* ---------- Vue d'ensemble (toutes les fonctionnalités d'un coup) ---------- */

/** Avancement d'une fonctionnalité d'après ses issues liées. */
export type FeatureProgress = "sans_issue" | "a_faire" | "en_cours" | "terminee";

export const PROGRESS_META: Record<FeatureProgress, { label: string; dot: string }> = {
  sans_issue: { label: "Sans issue", dot: "var(--color-tx3)" },
  a_faire: { label: "À faire", dot: "var(--color-blue)" },
  en_cours: { label: "En cours", dot: "var(--color-amber)" },
  terminee: { label: "Terminée", dot: "var(--color-green)" },
};

/**
 * Avancement d'une fonctionnalité d'après ses issues : celles liées directement et `extra`, celles
 * des éléments de son backlog.
 */
export function featureProgress(
  x: FFeature,
  issues: Record<string, LinkedIssue>,
  extra: readonly number[] = [],
): FeatureProgress {
  const numbers = [...new Set([...x.issues, ...extra])];
  const known = numbers.map((n) => issues[String(n)]).filter((i) => i !== undefined);
  if (known.length === 0) return numbers.length ? "a_faire" : "sans_issue";
  const done = (i: LinkedIssue) => i.state === "closed" || i.status === "done";
  if (known.every(done)) return "terminee";
  return known.some((i) => done(i) || i.status === "doing" || i.status === "review")
    ? "en_cours"
    : "a_faire";
}

/** Rôles d'une fonctionnalité : celui de la story d'abord, puis ceux qui ont un droit. */
export function featureRoles(x: FFeature): { id: string; access?: Access; story: boolean }[] {
  const out: { id: string; access?: Access; story: boolean }[] = [];
  if (x.role) out.push({ id: x.role, access: x.access[x.role], story: true });
  for (const [id, access] of Object.entries(x.access))
    if (id !== x.role) out.push({ id, access, story: false });
  return out;
}

export interface OverviewFilters {
  query: string;
  /** Id de rôle, `""` : tous. */
  role: string;
  /** Priorité, `""` : toutes. */
  priority: Priority | "";
  /** Id de bloc, `""` : tous. */
  block: string;
}

export const NO_OVERVIEW_FILTERS: OverviewFilters = {
  query: "",
  role: "",
  priority: "",
  block: "",
};

export interface OverviewRow {
  block: FBlock;
  feature: FFeature;
  pages: string[];
  progress: FeatureProgress;
}

/** Sous-catégorie de la vue d'ensemble : une page (écran, back-end, données) ou `null` (aucune). */
export interface OverviewSection {
  page: FPage | null;
  rows: (OverviewRow & { /** Autres sous-catégories de la fonctionnalité. */ also: string[] })[];
}

export interface OverviewGroup {
  block: FBlock;
  /** Fonctionnalités retenues (une fois chacune). */
  count: number;
  sections: OverviewSection[];
}

/**
 * Vue d'ensemble groupée par bloc (ordre du document), puis par sous-catégorie : écrans, back-end,
 * données (ordre du bloc dans chaque type), puis « sans sous-catégorie » ; dans chacune, par
 * priorité. Une fonctionnalité rattachée à plusieurs sous-catégories du bloc apparaît sous
 * chacune. Un rôle retient les fonctionnalités dont il est l'acteur ou sur lesquelles il a un
 * droit ; la recherche porte sur le titre, la story, les sous-catégories et le bloc.
 */
export function overview(
  f: Fonctionnel,
  issues: Record<string, LinkedIssue>,
  filters: OverviewFilters,
  /** Issues des éléments du backlog d'une fonctionnalité. */
  extraIssues: (feature: string) => readonly number[] = () => [],
): OverviewGroup[] {
  const words = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rank = (p: Priority) => PRIORITIES.indexOf(p);
  // Sans filtre, tout le document : blocs et sous-catégories encore vides compris (on les remplit
  // depuis la vue d'ensemble).
  const all = !words.length && !filters.role && !filters.priority;
  return f.blocks
    .filter((b) => !filters.block || b.id === filters.block)
    .map((block) => {
      const rows = block.features
        .filter((x) => !filters.priority || x.priority === filters.priority)
        .filter((x) => !filters.role || featureRoles(x).some((r) => r.id === filters.role))
        .map((feature) => ({
          block,
          feature,
          pages: feature.pages.map((id) => pageName(f, id)),
          progress: featureProgress(feature, issues, extraIssues(feature.id)),
        }))
        .filter((r) => {
          if (!words.length) return true;
          const text = [r.feature.title, storyText(f, r.feature), block.name, ...r.pages]
            .join(" ")
            .toLowerCase();
          return words.every((w) => text.includes(w));
        })
        .sort((a, b) => rank(a.feature.priority) - rank(b.feature.priority));
      const pages = PAGE_KINDS.flatMap((k) => block.pages.filter((p) => p.kind === k));
      const own = new Set(pages.map((p) => p.id));
      const sections: OverviewSection[] = pages.map((page) => ({
        page,
        rows: rows
          .filter((r) => r.feature.pages.includes(page.id))
          .map((r) => ({
            ...r,
            also: r.feature.pages.filter((p) => p !== page.id).map((p) => pageName(f, p)),
          })),
      }));
      sections.push({
        page: null,
        rows: rows
          .filter((r) => !r.feature.pages.some((p) => own.has(p)))
          .map((r) => ({ ...r, also: r.pages })),
      });
      return {
        block,
        count: rows.length,
        sections: sections.filter((s) => s.rows.length > 0 || (all && s.page)),
      };
    })
    .filter((g) => all || g.count > 0);
}

/** Chiffres de l'en-tête de la vue d'ensemble. */
export function overviewStats(f: Fonctionnel, issues: Record<string, LinkedIssue>) {
  const features = allFeatures(f);
  return {
    features: features.length,
    blocks: f.blocks.length,
    pages: allPages(f).filter(isScreen).length,
    /** Sous-catégories sans interface (back-end, données). */
    hidden: allPages(f).filter((p) => !isScreen(p)).length,
    must: features.filter((x) => x.priority === "must").length,
    linked: features.filter((x) => x.issues.length > 0).length,
    done: features.filter((x) => featureProgress(x, issues) === "terminee").length,
  };
}

/* ---------- Besoin client (sur 20) ---------- */

export const MAX_NEED = 20;

/** Niveau d'une note de besoin client : libellé et couleur. */
export function needMeta(need: number): { label: string; tone: BadgeTone } {
  if (need >= 16) return { label: "Très attendue", tone: "green" };
  if (need >= 11) return { label: "Attendue", tone: "blue" };
  if (need >= 6) return { label: "Secondaire", tone: "amber" };
  return { label: "Peu attendue", tone: "neutral" };
}

/** Note saisie (« 14 », « 14,5 » arrondi) bornée à 0–20 ; `null` si vide ou illisible. */
export function parseNeed(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  if (!text.trim() || !Number.isFinite(n)) return null;
  return Math.max(0, Math.min(MAX_NEED, Math.round(n)));
}

/** Moyenne des notes d'un bloc (fonctionnalités notées), arrondie au dixième ; `null` sans note. */
export function blockNeed(b: Pick<FBlock, "features">): number | null {
  const notes = b.features.map((x) => x.need).filter((n): n is number => typeof n === "number");
  if (!notes.length) return null;
  return Math.round((notes.reduce((s, n) => s + n, 0) / notes.length) * 10) / 10;
}
