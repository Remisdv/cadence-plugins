/**
 * Backlog : éléments (user stories précises) entre les fonctionnalités de l'architecture
 * fonctionnelle et les issues. Types de `backlog_get`, statut d'un élément (choisi à la main tant
 * qu'il n'a pas d'issue, déduit de ses issues ensuite), regroupement par fonctionnalité, ordre,
 * brouillon d'issue tiré d'un élément et contextes des actions IA. Fonctions pures, testées.
 */
import type { BadgeTone } from "@cadence/ui";
import { PRIORITY_META, type LinkedIssue, type Priority } from "./fonctionnel";

export type ItemState = "a-affiner" | "pret";

export interface BacklogItem {
  id: string;
  /** L'exigence précise (« Un admin doit avoir accès à la page Catalogue »). */
  title: string;
  /** Fonctionnalité détaillée ; absente : élément libre (socle, dette, hors maquette). */
  feature?: string | null;
  role?: string | null;
  /** Précisions en markdown. */
  details?: string;
  criteria?: string[];
  priority: Priority;
  /** État choisi à la main tant qu'il n'y a pas d'issue. */
  state: ItemState;
  /** Issues qui réalisent l'élément : son découpage. */
  issues?: number[];
}

export interface Backlog {
  version: number;
  items: BacklogItem[];
}

/** Fonctionnalité de l'architecture fonctionnelle, à plat (`backlog_get`). */
export interface BacklogFeature {
  id: string;
  title: string;
  block: string;
  block_name: string;
  role: string | null;
  want: string;
  benefit: string;
  priority: Priority;
  criteria: string[];
  pages: string[];
  issues: number[];
  /** Besoin du client sur 20 (absent : pas notée). */
  need?: number | null;
  need_note?: string;
}

export interface BacklogResponse {
  repo: string;
  branch: string;
  path: string;
  url: string;
  exists: boolean;
  sha: string | null;
  backlog: Backlog;
  issues: Record<string, LinkedIssue>;
  /** Nombre d'éléments par fonctionnalité. */
  by_feature: Record<string, number>;
  features: BacklogFeature[];
  roles: { id: string; name: string }[];
}

/* ---------- Statut ---------- */

/** Statut affiché : l'état choisi à la main, puis celui déduit des issues. */
export type ItemStatus = "a-affiner" | "pret" | "decoupe" | "en-cours" | "fait";

export const ITEM_STATUSES: ItemStatus[] = ["a-affiner", "pret", "decoupe", "en-cours", "fait"];

export const ITEM_STATUS_META: Record<
  ItemStatus,
  { label: string; hint: string; tone: BadgeTone; color: string }
> = {
  "a-affiner": {
    label: "À affiner",
    hint: "à préciser avant de le découper",
    tone: "neutral",
    color: "var(--color-tx3)",
  },
  pret: {
    label: "Prêt",
    hint: "clair, prêt à être découpé en issues",
    tone: "blue",
    color: "var(--color-blue)",
  },
  decoupe: {
    label: "Découpé",
    hint: "ses issues sont créées, aucune n'a commencé",
    tone: "purple",
    color: "var(--color-purple)",
  },
  "en-cours": {
    label: "En cours",
    hint: "une partie de ses issues avance ou est faite",
    tone: "amber",
    color: "var(--color-amber)",
  },
  fait: {
    label: "Fait",
    hint: "toutes ses issues sont fermées",
    tone: "green",
    color: "var(--color-green)",
  },
};

const isDone = (i: LinkedIssue) => i.state === "closed" || i.status === "done";

/**
 * Statut d'un élément : sans issue, l'état choisi à la main ; avec des issues, « Fait » quand
 * toutes sont fermées, « En cours » dès que l'une avance ou est faite, sinon « Découpé ». Une issue
 * pas encore lue compte comme à faire.
 */
export function itemStatus(
  item: Pick<BacklogItem, "issues" | "state">,
  issues: Record<string, LinkedIssue>,
): ItemStatus {
  const numbers = item.issues ?? [];
  if (numbers.length === 0) return item.state === "pret" ? "pret" : "a-affiner";
  const known = numbers.map((n) => issues[String(n)]);
  if (known.every((i) => i && isDone(i))) return "fait";
  if (known.some((i) => i && (isDone(i) || i.status === "doing" || i.status === "review")))
    return "en-cours";
  return "decoupe";
}

/* ---------- Document ---------- */

/** Document complet, champs facultatifs remplis (l'écran édite sans vérifier `undefined`). */
export function prepareBacklog(b: Partial<Backlog> | null | undefined): Backlog {
  return {
    version: 1,
    items: (b?.items ?? []).map((x) => ({
      ...x,
      feature: x.feature ?? null,
      role: x.role ?? null,
      details: x.details ?? "",
      criteria: x.criteria ?? [],
      priority: x.priority ?? "should",
      state: x.state ?? "a-affiner",
      issues: x.issues ?? [],
    })),
  };
}

/** Identifiant tiré d'un titre (`bl-…`), unique parmi `taken`. */
export function itemId(title: string, taken: readonly string[]): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  // 40 caractères au plus côté serveur, suffixe compris : coupé entre deux mots.
  const cut = slug.length <= 32 ? slug : slug.slice(0, 33).replace(/-[^-]*$/, "");
  const base = `bl-${cut || "element"}`;
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/**
 * Nouvel élément : rattaché à `feature` (dont il reprend le rôle et la priorité), placé après le
 * dernier élément de la même fonctionnalité (sinon à la fin).
 */
export function addItem(
  b: Backlog,
  title: string,
  feature: BacklogFeature | null,
): { backlog: Backlog; item: BacklogItem } {
  const item: BacklogItem = {
    id: itemId(
      title,
      b.items.map((x) => x.id),
    ),
    title: title.trim(),
    feature: feature?.id ?? null,
    role: feature?.role ?? null,
    details: "",
    criteria: [],
    priority: feature?.priority ?? "should",
    state: "a-affiner",
    issues: [],
  };
  const last = feature ? b.items.map((x) => x.feature).lastIndexOf(feature.id) : -1;
  const items = [...b.items];
  items.splice(last >= 0 ? last + 1 : items.length, 0, item);
  return { backlog: { ...b, items }, item };
}

export const updateItem = (b: Backlog, id: string, patch: Partial<BacklogItem>): Backlog => ({
  ...b,
  items: b.items.map((x) => (x.id === id ? { ...x, ...patch } : x)),
});

export const removeItem = (b: Backlog, id: string): Backlog => ({
  ...b,
  items: b.items.filter((x) => x.id !== id),
});

/**
 * Monte (`-1`) ou descend (`+1`) un élément dans l'ordre du backlog, en sautant les éléments
 * masqués : il passe avant (ou après) le voisin visible dans la même liste `among`.
 */
export function moveItem(
  b: Backlog,
  id: string,
  delta: -1 | 1,
  among: readonly string[] = b.items.map((x) => x.id),
): Backlog {
  const at = among.indexOf(id);
  const neighbour = among[at + delta];
  if (at < 0 || neighbour === undefined) return b;
  const items = b.items.filter((x) => x.id !== id);
  const moving = b.items.find((x) => x.id === id)!;
  const to = items.findIndex((x) => x.id === neighbour);
  items.splice(delta < 0 ? to : to + 1, 0, moving);
  return { ...b, items };
}

/* ---------- Regroupement et filtres ---------- */

export interface ItemGroup {
  /** Id de la fonctionnalité, `null` : éléments libres. */
  feature: BacklogFeature | null;
  /** Id cité mais introuvable dans l'architecture fonctionnelle. */
  missing: string | null;
  items: BacklogItem[];
}

/**
 * Éléments rangés par fonctionnalité, dans l'ordre de l'architecture fonctionnelle (blocs puis
 * fonctionnalités) ; ensuite les fonctionnalités introuvables, puis les éléments libres. Dans
 * un groupe, l'ordre du backlog.
 */
export function groupItems(
  items: readonly BacklogItem[],
  features: readonly BacklogFeature[],
  /** Garder aussi les fonctionnalités sans élément (groupes vides, pour en ajouter). */
  all = false,
): ItemGroup[] {
  const known = features
    .map((f) => ({ feature: f, missing: null, items: items.filter((x) => x.feature === f.id) }))
    .filter((g) => all || g.items.length > 0);
  const ids = new Set(features.map((f) => f.id));
  const lost = [...new Set(items.map((x) => x.feature).filter((f) => f && !ids.has(f)))].map(
    (f) => ({ feature: null, missing: f!, items: items.filter((x) => x.feature === f) }),
  );
  const free = items.filter((x) => !x.feature);
  return [
    ...known,
    ...lost,
    ...(free.length ? [{ feature: null, missing: null, items: free }] : []),
  ];
}

export interface BacklogFilters {
  query: string;
  /** `""` : tous les statuts. */
  status: ItemStatus | "";
  /** Id de fonctionnalité, `"libre"` : sans fonctionnalité, `""` : toutes. */
  feature: string;
}

export function filterItems(
  items: readonly BacklogItem[],
  f: BacklogFilters,
  issues: Record<string, LinkedIssue>,
): BacklogItem[] {
  const q = f.query.trim().toLowerCase();
  return items.filter(
    (x) =>
      (!q ||
        x.title.toLowerCase().includes(q) ||
        (x.details ?? "").toLowerCase().includes(q) ||
        (x.criteria ?? []).some((c) => c.toLowerCase().includes(q)) ||
        (x.issues ?? []).some((n) => `#${n}` === q || String(n) === q)) &&
      (!f.status || itemStatus(x, issues) === f.status) &&
      (!f.feature || (f.feature === "libre" ? !x.feature : x.feature === f.feature)),
  );
}

/** Compteurs par statut (bandeau de la page, pastilles de la vue fonctionnelle). */
export function countByStatus(
  items: readonly BacklogItem[],
  issues: Record<string, LinkedIssue>,
): Record<ItemStatus, number> {
  const out = Object.fromEntries(ITEM_STATUSES.map((s) => [s, 0])) as Record<ItemStatus, number>;
  for (const x of items) out[itemStatus(x, issues)]++;
  return out;
}

/* ---------- Issue tirée d'un élément ---------- */

/**
 * Brouillon d'issue pour découper un élément à la main : le titre de l'élément, et un corps qui
 * reprend la user story de la fonctionnalité, les précisions et les critères (cases à cocher).
 */
export function issueDraft(
  item: BacklogItem,
  feature: BacklogFeature | null,
  roleName: (id: string) => string,
): { title: string; body: string } {
  const lines: string[] = ["## Contexte"];
  lines.push(`Élément du backlog : **${item.title}** (\`${item.id}\`).`);
  if (feature) {
    const who = feature.role ? `En tant que ${roleName(feature.role)}, ` : "";
    const story = [
      feature.want && `${who}je veux ${feature.want}`,
      feature.benefit && `afin de ${feature.benefit}`,
    ]
      .filter(Boolean)
      .join(" ");
    lines.push(
      `Fonctionnalité : ${feature.block_name} › ${feature.title}${story ? ` — ${story}.` : "."}`,
    );
  }
  if (item.details?.trim()) lines.push("", item.details.trim());
  if (item.criteria?.length)
    lines.push("", "## Critères d'acceptation", ...item.criteria.map((c) => `- [ ] ${c}`));
  return { title: item.title, body: lines.join("\n") };
}

/* ---------- Actions IA ---------- */

export type BacklogContext = { type: "backlog"; repo: string; items: string[] };

/** `affiner-backlog`, `decouper-backlog` : les éléments choisis. */
export const backlogContext = (repo: string, items: readonly string[]): BacklogContext => ({
  type: "backlog",
  repo,
  items: [...items],
});

export const priorityLabel = (p: Priority) => PRIORITY_META[p].short;
