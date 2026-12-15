/**
 * Schémas de l'architecture technique, sur le canvas : groupes d'une carte (modules d'API,
 * domaines de tables, groupes d'écrans), dépendances de groupe à groupe portées par les liens
 * (déduites des écrans et des routes, ou déclarées), focus (survol ou sélection) qui ne garde que
 * les fils concernés, voies des fils, disposition des tables (UML), recherche, écarts avec le code.
 * Fonctions pures, testées.
 */
import type { BadgeTone } from "@cadence/ui";
import type {
  ArchiClass,
  ArchiGroup,
  ArchiRoute,
  ArchiScreen,
  ArchiSequence,
  ArchiService,
  ArchiStatus,
  ArchiTable,
  Architecture,
} from "./domain";

/* ---------- Métadonnées ---------- */

export const LINK_KINDS = [
  { id: "rest", label: "REST", color: "var(--color-blue)" },
  { id: "graphql", label: "GraphQL", color: "var(--color-purple)" },
  { id: "grpc", label: "gRPC", color: "var(--color-purple)" },
  { id: "websocket", label: "WebSocket", color: "var(--color-blue)" },
  { id: "sql", label: "SQL", color: "var(--color-amber)" },
  { id: "cache", label: "Cache", color: "var(--color-red)" },
  { id: "file", label: "File de messages", color: "var(--color-purple)" },
  { id: "evenement", label: "Événements", color: "var(--color-purple)" },
  { id: "oauth", label: "OAuth / SSO", color: "var(--color-tx2)" },
  { id: "fichiers", label: "Fichiers statiques", color: "var(--color-green)" },
  { id: "autre", label: "Autre", color: "var(--color-tx3)" },
] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
export const linkKind = (id: string | null | undefined): LinkKind | null =>
  LINK_KINDS.find((k) => k.id === id) ?? null;
/** Nature dashed (asynchrone). */
export const asyncKind = (id: string | null | undefined) => id === "file" || id === "evenement";

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export const methodColor = (m: string) =>
  m === "GET"
    ? "var(--color-blue)"
    : m === "POST"
      ? "var(--color-green)"
      : m === "DELETE"
        ? "var(--color-red)"
        : m === "PUT" || m === "PATCH"
          ? "var(--color-amber)"
          : "var(--color-tx3)";

export const STATUS_META: Record<ArchiStatus, { label: string; short: string; tone: BadgeTone }> = {
  manque: { label: "Prévu, absent du code", short: "à coder", tone: "amber" },
  hors_plan: { label: "Dans le code, hors du plan", short: "hors plan", tone: "purple" },
};
export const statusColor = (s: ArchiStatus | null | undefined) =>
  s === "manque" ? "var(--color-amber)" : s === "hors_plan" ? "var(--color-purple)" : null;

/** Couleurs des groupes (tokens du thème, mélangés pour en avoir dix). */
export const GROUP_COLORS = [
  "var(--color-blue)",
  "var(--color-green)",
  "var(--color-amber)",
  "var(--color-clay)",
  "var(--color-purple)",
  "var(--color-red)",
  "color-mix(in oklab, var(--color-blue) 55%, var(--color-green))",
  "color-mix(in oklab, var(--color-red) 50%, var(--color-purple))",
  "color-mix(in oklab, var(--color-amber) 55%, var(--color-green))",
  "var(--color-tx2)",
];

/** Ce que sont les groupes d'une carte, selon sa nature. */
export function groupNoun(kind: string): { plural: string; one: string } {
  if (kind === "database") return { plural: "Domaines de tables", one: "domaine" };
  if (kind === "frontend") return { plural: "Groupes d'écrans", one: "groupe d'écrans" };
  if (kind === "backend" || kind === "worker") return { plural: "Modules", one: "module" };
  return { plural: "Groupes", one: "groupe" };
}

export const routeKey = (r: Pick<ArchiRoute, "method" | "path">) => `${r.method} ${r.path}`;

export const hasSchemas = (s: ArchiService) =>
  (s.groups?.length ?? 0) +
    (s.routes?.length ?? 0) +
    (s.tables?.length ?? 0) +
    (s.classes?.length ?? 0) +
    (s.screens?.length ?? 0) >
  0;

/* ---------- Groupes ---------- */

export interface GroupView {
  /** `""` : éléments sans groupe (ou d'un groupe inconnu). */
  id: string;
  name: string;
  color: string;
  routes: ArchiRoute[];
  tables: ArchiTable[];
  classes: ArchiClass[];
  screens: ArchiScreen[];
  /** Éléments en écart avec le code (colonnes comprises). */
  gaps: number;
}

const gapsOf = (g: Omit<GroupView, "gaps">) =>
  [...g.routes, ...g.classes, ...g.screens].filter((x) => x.status).length +
  g.tables.filter((t) => t.status || t.columns.some((c) => c.status)).length;

/** Groupes déclarés, dans l'ordre, puis « Sans groupe » s'il reste des éléments. */
export function groupViews(s: ArchiService): GroupView[] {
  const declared = s.groups ?? [];
  const known = new Set(declared.map((g) => g.id));
  const of = <T extends { group?: string }>(list: T[] | undefined, id: string) =>
    (list ?? []).filter((x) => (id === "" ? !x.group || !known.has(x.group) : x.group === id));
  const build = (g: ArchiGroup, color: string): GroupView => {
    const v = {
      id: g.id,
      name: g.name,
      color,
      routes: of(s.routes, g.id),
      tables: of(s.tables, g.id),
      classes: of(s.classes, g.id),
      screens: of(s.screens, g.id),
    };
    return { ...v, gaps: gapsOf(v) };
  };
  const views = declared.map((g, i) => build(g, GROUP_COLORS[i % GROUP_COLORS.length]!));
  const rest = build({ id: "", name: "Sans groupe" }, "var(--color-tx3)");
  if (rest.routes.length + rest.tables.length + rest.classes.length + rest.screens.length > 0)
    views.push(rest);
  return views;
}

export const groupColorOf = (s: ArchiService, id: string) => {
  const i = (s.groups ?? []).findIndex((g) => g.id === id);
  return i < 0 ? "var(--color-tx3)" : GROUP_COLORS[i % GROUP_COLORS.length]!;
};

/** Groupe réel d'un élément (`""` si absent ou inconnu). */
const groupIn = (s: ArchiService, group: string | undefined) =>
  group && (s.groups ?? []).some((g) => g.id === group) ? group : "";

export const totalGaps = (s: ArchiService) => groupViews(s).reduce((n, g) => n + g.gaps, 0);

/* ---------- Dépendances de groupe à groupe ---------- */

/** Fil d'un lien : un groupe de la carte de départ utilise un groupe de la carte d'arrivée. */
export interface Wire {
  link: number;
  from: string;
  to: string;
}

const wireKey = (w: Wire) => `${w.link}|${w.from}|${w.to}`;
const uniq = (ws: Wire[]) => [...new Map(ws.map((w) => [wireKey(w), w])).values()];

/** Route visée par un appel d'écran (`GET /commandes/:id`). */
export function routeForCall(s: ArchiService, call: string): ArchiRoute | null {
  const c = call.trim().replace(/\s+/g, " ");
  const [m, ...rest] = c.split(" ");
  const path = rest.join(" ");
  return (
    (s.routes ?? []).find((r) => r.method === m?.toUpperCase() && r.path === path) ??
    (s.routes ?? []).find((r) => r.path === c) ??
    null
  );
}

/** Fils d'un lien : déduits (écrans → routes, routes → tables) et déclarés (`deps`). */
export function linkWires(a: Architecture, index: number): Wire[] {
  const l = a.links[index];
  if (!l) return [];
  const from = a.services.find((s) => s.id === l.from);
  const to = a.services.find((s) => s.id === l.to);
  if (!from || !to) return [];
  const out: Wire[] = [];
  for (const e of from.screens ?? [])
    for (const call of e.calls ?? []) {
      const r = routeForCall(to, call);
      if (r) out.push({ link: index, from: groupIn(from, e.group), to: groupIn(to, r.group) });
    }
  const tables = new Map((to.tables ?? []).map((t) => [t.name, t]));
  for (const r of from.routes ?? [])
    for (const name of r.tables ?? []) {
      const t = tables.get(name);
      if (t) out.push({ link: index, from: groupIn(from, r.group), to: groupIn(to, t.group) });
    }
  for (const d of l.deps ?? []) out.push({ link: index, from: d.from, to: d.to });
  return uniq(out);
}

export const allWires = (a: Architecture) => a.links.flatMap((_, i) => linkWires(a, i));

/** Ce qu'on regarde : survol ou sélection. */
export type Focus =
  | { kind: "group"; card: string; group: string }
  | { kind: "route"; card: string; key: string }
  | { kind: "table"; card: string; name: string }
  | { kind: "screen"; card: string; name: string }
  | { kind: "class"; card: string; name: string }
  | { kind: "link"; index: number }
  | null;

export const gk = (card: string, group: string) => `${card}|${group}`;

export interface FocusResult {
  /** Fils à dessiner. */
  wires: Wire[];
  /** Groupes visés (`carte|groupe`). */
  anchors: Set<string>;
  /** Groupes reliés aux groupes visés. */
  lit: Set<string>;
  /** Un focus est actif : le reste s'estompe. */
  active: boolean;
}

/**
 * Fils à montrer : ceux du focus seulement ; sans focus, tous si `all`, sinon aucun. Une route
 * ne garde que les groupes de ses tables et des écrans qui l'appellent ; une table, les routes
 * qui l'utilisent.
 */
export function focusWires(a: Architecture, focus: Focus, all: boolean): FocusResult {
  const anchors = new Set<string>();
  const svc = (id: string) => a.services.find((s) => s.id === id);
  let wires: Wire[] = [];
  if (!focus) wires = all ? allWires(a) : [];
  else if (focus.kind === "link") wires = linkWires(a, focus.index);
  else if (focus.kind === "group") {
    anchors.add(gk(focus.card, focus.group));
    wires = allWires(a).filter((w) => {
      const l = a.links[w.link]!;
      return (
        (l.from === focus.card && w.from === focus.group) ||
        (l.to === focus.card && w.to === focus.group)
      );
    });
  } else {
    const s = svc(focus.card);
    if (s) {
      a.links.forEach((l, i) => {
        const other = svc(l.from === s.id ? l.to : l.from);
        if (!other || (l.from !== s.id && l.to !== s.id)) return;
        const out = l.from === s.id;
        if (focus.kind === "route") {
          const r = (s.routes ?? []).find((x) => routeKey(x) === focus.key);
          if (!r) return;
          anchors.add(gk(s.id, groupIn(s, r.group)));
          if (out)
            for (const name of r.tables ?? []) {
              const t = (other.tables ?? []).find((x) => x.name === name);
              if (t)
                wires.push({ link: i, from: groupIn(s, r.group), to: groupIn(other, t.group) });
            }
          else
            for (const e of other.screens ?? [])
              if ((e.calls ?? []).some((c) => routeForCall(s, c) === r))
                wires.push({ link: i, from: groupIn(other, e.group), to: groupIn(s, r.group) });
        } else if (focus.kind === "table") {
          const t = (s.tables ?? []).find((x) => x.name === focus.name);
          if (!t) return;
          anchors.add(gk(s.id, groupIn(s, t.group)));
          if (!out)
            for (const r of other.routes ?? [])
              if ((r.tables ?? []).includes(t.name))
                wires.push({ link: i, from: groupIn(other, r.group), to: groupIn(s, t.group) });
        } else if (focus.kind === "screen") {
          const e = (s.screens ?? []).find((x) => x.name === focus.name);
          if (!e) return;
          anchors.add(gk(s.id, groupIn(s, e.group)));
          if (out)
            for (const c of e.calls ?? []) {
              const r = routeForCall(other, c);
              if (r)
                wires.push({ link: i, from: groupIn(s, e.group), to: groupIn(other, r.group) });
            }
        } else if (focus.kind === "class") {
          const c = (s.classes ?? []).find((x) => x.name === focus.name);
          if (!c) return;
          const g = groupIn(s, c.group);
          anchors.add(gk(s.id, g));
          wires.push(...linkWires(a, i).filter((w) => (out ? w.from === g : w.to === g)));
        }
      });
    }
  }
  wires = uniq(wires);
  const lit = new Set<string>(anchors);
  for (const w of wires) {
    const l = a.links[w.link]!;
    lit.add(gk(l.from, w.from));
    lit.add(gk(l.to, w.to));
  }
  return { wires, anchors, lit, active: focus !== null };
}

/**
 * Voie de chaque fil entre les deux cartes (fraction de l'écart, de 0,15 à 0,85) : les fils d'un
 * même lien ne se superposent jamais, rangés par groupe de départ puis d'arrivée.
 */
export function wireLanes(a: Architecture, wires: Wire[]): Map<string, number> {
  const out = new Map<string, number>();
  const byLink = new Map<number, Wire[]>();
  for (const w of wires) byLink.set(w.link, [...(byLink.get(w.link) ?? []), w]);
  for (const [i, ws] of byLink) {
    const l = a.links[i]!;
    const rank = (card: string, g: string) => {
      const s = a.services.find((x) => x.id === card);
      const n = (s?.groups ?? []).findIndex((x) => x.id === g);
      return n < 0 ? 999 : n;
    };
    const sorted = [...ws].sort(
      (p, q) => rank(l.from, p.from) - rank(l.from, q.from) || rank(l.to, p.to) - rank(l.to, q.to),
    );
    sorted.forEach((w, j) =>
      out.set(wireKey(w), sorted.length === 1 ? 0.5 : 0.15 + (0.7 * j) / (sorted.length - 1)),
    );
  }
  return out;
}
export { wireKey };

/* ---------- Séquences ---------- */

export interface PlacedStep {
  n: number;
  /** Lien parcouru (dans un sens ou l'autre), -1 si les cartes ne sont pas reliées. */
  link: number;
  /** Fil emprunté quand les deux groupes sont donnés. */
  wire: Wire | null;
  label: string;
  back: boolean;
  status: ArchiStatus | null;
}

/** Étapes d'un scénario posées sur les liens (et sur les fils quand les groupes sont donnés). */
export function placeSteps(a: Architecture, seq: ArchiSequence | null): PlacedStep[] {
  if (!seq) return [];
  return seq.steps.map((st, i) => {
    const forward = a.links.findIndex((l) => l.from === st.from && l.to === st.to);
    const backward = a.links.findIndex((l) => l.from === st.to && l.to === st.from);
    const link = forward >= 0 ? forward : backward;
    const [fg, tg] = forward >= 0 ? [st.from_group, st.to_group] : [st.to_group, st.from_group];
    const wire = link >= 0 && fg && tg ? { link, from: fg, to: tg } : null;
    return { n: i + 1, link, wire, label: st.label, back: !!st.back, status: st.status ?? null };
  });
}

/* ---------- Recherche ---------- */

/** Éléments d'un groupe qui répondent à la recherche (tout, sans recherche). */
export function filterGroup(g: GroupView, query: string): GroupView & { hits: number } {
  const q = query.trim().toLowerCase();
  if (!q)
    return {
      ...g,
      hits: g.routes.length + g.tables.length + g.classes.length + g.screens.length,
    };
  const has = (t: string) => t.toLowerCase().includes(q);
  const routes = g.routes.filter((r) => has(routeKey(r)) || has(r.summary ?? ""));
  const tables = g.tables.filter((t) => has(t.name) || t.columns.some((c) => has(c.name)));
  const classes = g.classes.filter((c) => has(c.name));
  const screens = g.screens.filter((e) => has(e.name) || (e.calls ?? []).some(has));
  const self = has(g.name);
  return self
    ? { ...g, hits: Math.max(1, routes.length + tables.length + classes.length + screens.length) }
    : {
        ...g,
        routes,
        tables,
        classes,
        screens,
        hits: routes.length + tables.length + classes.length + screens.length,
      };
}

/* ---------- Tables (UML) ---------- */

export const ERD = { W: 124, GAP: 12, HEAD: 20, ROW: 14, MAX_ROWS: 6, VGAP: 18, PAD: 8 };

export interface ErdBox {
  table: ArchiTable;
  x: number;
  y: number;
  h: number;
  /** Colonnes affichées (les premières), et combien d'autres. */
  shown: number;
  more: number;
}

/** Tables d'un domaine en grille (colonnes de largeur fixe) et clés étrangères internes. */
export function erdLayout(
  tables: ArchiTable[],
  columns: number,
): { boxes: ErdBox[]; height: number; links: { d: string; from: string; to: string }[] } {
  const boxes: ErdBox[] = [];
  let rowY = ERD.PAD;
  let rowH = 0;
  tables.forEach((t, i) => {
    const col = i % columns;
    if (col === 0 && i) {
      rowY += rowH + ERD.VGAP;
      rowH = 0;
    }
    const shown = Math.min(t.columns.length, ERD.MAX_ROWS);
    const more = t.columns.length - shown;
    const h = ERD.HEAD + (shown + (more > 0 ? 1 : 0)) * ERD.ROW + 4;
    boxes.push({ table: t, x: ERD.PAD + col * (ERD.W + ERD.GAP), y: rowY, h, shown, more });
    rowH = Math.max(rowH, h);
  });
  const at = new Map(boxes.map((b) => [b.table.name, b]));
  const links: { d: string; from: string; to: string }[] = [];
  for (const b of boxes)
    b.table.columns.slice(0, b.shown).forEach((c, i) => {
      const target = c.fk ? at.get(c.fk) : undefined;
      if (!target || target === b) return;
      const y1 = b.y + ERD.HEAD + i * ERD.ROW + ERD.ROW / 2;
      const y2 = target.y + ERD.HEAD / 2;
      let x1: number, x2: number, mx: number;
      if (target.x > b.x) [x1, x2] = [b.x + ERD.W, target.x];
      else if (target.x < b.x) [x1, x2] = [b.x, target.x + ERD.W];
      else [x1, x2] = [b.x, target.x];
      mx = target.x === b.x ? b.x - 6 : (x1 + x2) / 2;
      links.push({
        d: `M ${x1} ${y1} H ${mx} V ${y2} H ${x2}`,
        from: b.table.name,
        to: target.table.name,
      });
    });
  return { boxes, height: boxes.length ? rowY + rowH + ERD.PAD : 0, links };
}

/* ---------- Ce qu'une carte peut référencer ---------- */

/** Tables des cartes vers lesquelles celle-ci a un lien (pour les routes). */
export function tablesInReach(
  a: Architecture,
  card: string,
): { card: ArchiService; table: ArchiTable }[] {
  const targets = a.links.filter((l) => l.from === card).map((l) => l.to);
  return a.services
    .filter((s) => targets.includes(s.id))
    .flatMap((s) => (s.tables ?? []).map((table) => ({ card: s, table })));
}

/** Routes des cartes vers lesquelles celle-ci a un lien (pour les écrans). */
export function routesInReach(
  a: Architecture,
  card: string,
): { card: ArchiService; route: ArchiRoute }[] {
  const targets = a.links.filter((l) => l.from === card).map((l) => l.to);
  return a.services
    .filter((s) => targets.includes(s.id))
    .flatMap((s) => (s.routes ?? []).map((route) => ({ card: s, route })));
}

/** Renomme un groupe partout (éléments de la carte, dépendances des liens, scénarios). */
export function renameGroup(a: Architecture, card: string, from: string, to: string): Architecture {
  const fix = <T extends { group?: string }>(xs: T[] | undefined) =>
    xs?.map((x) => (x.group === from ? { ...x, group: to } : x));
  return {
    ...a,
    services: a.services.map((s) =>
      s.id !== card
        ? s
        : {
            ...s,
            groups: s.groups?.map((g) => (g.id === from ? { ...g, id: to } : g)),
            routes: fix(s.routes),
            tables: fix(s.tables),
            classes: fix(s.classes),
            screens: fix(s.screens),
          },
    ),
    links: a.links.map((l) => ({
      ...l,
      deps: l.deps?.map((d) => ({
        from: l.from === card && d.from === from ? to : d.from,
        to: l.to === card && d.to === from ? to : d.to,
      })),
    })),
    sequences: a.sequences?.map((q) => ({
      ...q,
      steps: q.steps.map((st) => ({
        ...st,
        from_group: st.from === card && st.from_group === from ? to : st.from_group,
        to_group: st.to === card && st.to_group === from ? to : st.to_group,
      })),
    })),
  };
}

/** Retire un groupe : ses éléments passent « sans groupe », ses dépendances et étapes s'effacent. */
export function removeGroup(a: Architecture, card: string, id: string): Architecture {
  const renamed = renameGroup(a, card, id, "");
  return {
    ...renamed,
    services: renamed.services.map((s) =>
      s.id === card ? { ...s, groups: (s.groups ?? []).filter((g) => g.id !== "") } : s,
    ),
    links: renamed.links.map((l) => ({
      ...l,
      deps: l.deps?.filter((d) => d.from !== "" && d.to !== ""),
    })),
  };
}

/* ---------- Édition ---------- */

/** Remplace une carte. */
export const setService = (
  a: Architecture,
  id: string,
  fn: (s: ArchiService) => ArchiService,
): Architecture => ({ ...a, services: a.services.map((s) => (s.id === id ? fn(s) : s)) });

/** Renomme une table : clés étrangères de sa carte et tables des routes qui la citent suivent. */
export function renameTable(a: Architecture, card: string, from: string, to: string): Architecture {
  return {
    ...a,
    services: a.services.map((s) => ({
      ...s,
      tables:
        s.id === card
          ? s.tables?.map((t) => ({
              ...t,
              name: t.name === from ? to : t.name,
              columns: t.columns.map((c) => (c.fk === from ? { ...c, fk: to } : c)),
            }))
          : s.tables,
      routes: s.routes?.map((r) =>
        r.tables?.includes(from) && a.links.some((l) => l.from === s.id && l.to === card)
          ? { ...r, tables: r.tables.map((t) => (t === from ? to : t)) }
          : r,
      ),
    })),
  };
}

/** Change une route : les appels des écrans qui la visaient suivent. */
export function updateRoute(
  a: Architecture,
  card: string,
  key: string,
  next: ArchiRoute,
): Architecture {
  const nextKey = routeKey(next);
  return {
    ...a,
    services: a.services.map((s) => ({
      ...s,
      routes: s.id === card ? s.routes?.map((r) => (routeKey(r) === key ? next : r)) : s.routes,
      screens:
        nextKey !== key && a.links.some((l) => l.from === s.id && l.to === card)
          ? s.screens?.map((e) => ({ ...e, calls: e.calls?.map((c) => (c === key ? nextKey : c)) }))
          : s.screens,
    })),
  };
}

/** Nom libre parmi `taken` (« Nouvelle table », « Nouvelle table 2 »…). */
export function freeName(base: string, taken: string[]): string {
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base} ${n}`;
  return name;
}
