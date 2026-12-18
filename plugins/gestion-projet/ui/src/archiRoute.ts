/**
 * Câblage des liens du canvas d'architecture : tracé d'un lien (automatique, à angles droits,
 * courbe ou droit), points de passage posés à la main, et routage automatique qui contourne les
 * cartes et évite de superposer les liens. Fonctions pures, testées.
 *
 * Le routage automatique cherche un chemin à angles droits sur une grille clairsemée (les bords
 * des cartes, élargis d'une marge, et les milieux des couloirs entre elles) : A* avec une pénalité
 * par virage et une autre pour les tronçons déjà empruntés par un autre lien.
 */
import type { ArchiLink } from "./domain";
import type { Anchor, Box, Side } from "./archi";

export interface Point {
  x: number;
  y: number;
}

/** Tracé d'un lien. */
export type LinkRoute = "auto" | "angles" | "courbe" | "droit";

export const linkRoutes: { id: LinkRoute; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "angles droits, contourne les cartes et les autres liens" },
  { id: "angles", label: "Angles droits", hint: "angles droits par les points de passage" },
  { id: "courbe", label: "Courbe", hint: "courbe qui passe par les points de passage" },
  { id: "droit", label: "Droit", hint: "segments droits d'un point de passage à l'autre" },
];

const ROUTES = new Set<string>(linkRoutes.map((r) => r.id));

/**
 * Tracé effectif d'un lien : celui choisi, sinon « angles droits » s'il a des points de passage,
 * sinon automatique.
 */
export function routeOf(l: Pick<ArchiLink, "route" | "waypoints">): LinkRoute {
  if (l.route && ROUTES.has(l.route)) return l.route as LinkRoute;
  return (l.waypoints?.length ?? 0) > 0 ? "angles" : "auto";
}

/** Pas de la grille d'aimantation des points de passage (moitié du quadrillage du canvas). */
export const SNAP = 11;
export const snap = (p: Point, step = SNAP): Point => ({
  x: Math.round(p.x / step) * step,
  y: Math.round(p.y / step) * step,
});

const isH = (side: Side) => side === "left" || side === "right";
const NORMAL: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** Marge entre un point d'accroche et le coin de la carte. */
const ANCHOR_MARGIN = 14;
const clamp = (v: number, lo: number, hi: number) =>
  lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));

/**
 * Point d'accroche d'une carte vers un point (le premier ou le dernier point de passage) : le bord
 * tourné vers le point, à sa hauteur (ou son abscisse) quand c'est possible, pour que le lien
 * sorte bien droit.
 */
export function anchorToward(box: Box, p: Point): Anchor {
  const outX = p.x < box.x ? box.x - p.x : p.x > box.x + box.w ? p.x - (box.x + box.w) : 0;
  const outY = p.y < box.y ? box.y - p.y : p.y > box.y + box.h ? p.y - (box.y + box.h) : 0;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const horizontal =
    outX === 0 && outY === 0
      ? Math.abs(p.x - cx) / Math.max(1, box.w) >= Math.abs(p.y - cy) / Math.max(1, box.h)
      : outX >= outY;
  const m = ANCHOR_MARGIN;
  if (horizontal) {
    const right = p.x >= cx;
    return {
      x: right ? box.x + box.w : box.x,
      y: clamp(p.y, box.y + m, box.y + box.h - m),
      side: right ? "right" : "left",
    };
  }
  const down = p.y >= cy;
  return {
    x: clamp(p.x, box.x + m, box.x + box.w - m),
    y: down ? box.y + box.h : box.y,
    side: down ? "bottom" : "top",
  };
}

const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;

/** Retire les doublons et les points alignés au milieu d'un segment droit. */
export function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const { x, y } of points) {
    const p = { x, y };
    if (out.length && same(out[out.length - 1]!, p)) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2]!;
      const b = out[out.length - 1]!;
      const colinear =
        (Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - p.x) < 0.5) ||
        (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - p.y) < 0.5);
      if (colinear) out[out.length - 1] = p;
      else out.push(p);
    } else out.push(p);
  }
  return out;
}

/**
 * Lien à angles droits par des points de passage : chaque point est relié au suivant par un
 * coude ; le lien quitte sa carte perpendiculairement au bord et y entre de même.
 */
export function orthoPoints(from: Anchor, waypoints: Point[], to: Anchor): Point[] {
  const pts: Point[] = [from];
  // Sens du premier segment de l'étape suivante : horizontal ou vertical.
  let horizontal = isH(from.side);
  let cur: Point = from;
  const targets = [...waypoints, to];
  targets.forEach((q, i) => {
    const last = i === targets.length - 1;
    if (Math.abs(cur.x - q.x) < 0.5 || Math.abs(cur.y - q.y) < 0.5) {
      // Tout droit jusqu'au point, puis on tourne.
      if (!same(cur, q)) horizontal = Math.abs(cur.y - q.y) >= 0.5;
      pts.push(q);
      cur = q;
      return;
    }
    if (last) {
      const endH = isH(to.side);
      if (horizontal && endH) {
        const mx = (cur.x + q.x) / 2;
        pts.push({ x: mx, y: cur.y }, { x: mx, y: q.y });
      } else if (!horizontal && !endH) {
        const my = (cur.y + q.y) / 2;
        pts.push({ x: cur.x, y: my }, { x: q.x, y: my });
      } else if (horizontal) pts.push({ x: q.x, y: cur.y });
      else pts.push({ x: cur.x, y: q.y });
    } else {
      pts.push(horizontal ? { x: q.x, y: cur.y } : { x: cur.x, y: q.y });
    }
    pts.push(q);
    cur = q;
  });
  return simplify(pts);
}

/** Chemin SVG d'une ligne brisée, coins arrondis (rayon 0 : angles vifs). */
export function polylinePath(points: Point[], radius = 8): string {
  if (points.length === 0) return "";
  const [first, ...rest] = points;
  let d = `M ${first!.x} ${first!.y}`;
  for (let i = 0; i < rest.length; i++) {
    const p = rest[i]!;
    const prev = points[i]!;
    const next = rest[i + 1];
    if (!next || radius <= 0) {
      d += ` L ${p.x} ${p.y}`;
      continue;
    }
    const lin = Math.hypot(p.x - prev.x, p.y - prev.y);
    const lout = Math.hypot(next.x - p.x, next.y - p.y);
    const r = Math.min(radius, lin / 2, lout / 2);
    if (r < 0.5) {
      d += ` L ${p.x} ${p.y}`;
      continue;
    }
    const a = { x: p.x - ((p.x - prev.x) / lin) * r, y: p.y - ((p.y - prev.y) / lin) * r };
    const b = { x: p.x + ((next.x - p.x) / lout) * r, y: p.y + ((next.y - p.y) / lout) * r };
    d += ` L ${a.x} ${a.y} Q ${p.x} ${p.y} ${b.x} ${b.y}`;
  }
  return d;
}

/**
 * Courbe lisse par des points (Catmull-Rom en courbes de Bézier) ; elle part de la carte et y
 * arrive perpendiculairement au bord.
 */
export function curvePath(from: Anchor, waypoints: Point[], to: Anchor): string {
  const pts: Point[] = [from, ...waypoints, to];
  const reach = (a: Point, b: Point) => Math.max(30, Math.hypot(b.x - a.x, b.y - a.y) / 2);
  const ghostStart = {
    x: from.x - NORMAL[from.side].x * reach(from, pts[1]!),
    y: from.y - NORMAL[from.side].y * reach(from, pts[1]!),
  };
  const before = pts[pts.length - 2]!;
  const ghostEnd = {
    x: to.x - NORMAL[to.side].x * reach(before, to),
    y: to.y - NORMAL[to.side].y * reach(before, to),
  };
  const all = [ghostStart, ...pts, ghostEnd];
  let d = `M ${from.x} ${from.y}`;
  for (let i = 1; i < all.length - 2; i++) {
    const p0 = all[i - 1]!;
    const p1 = all[i]!;
    const p2 = all[i + 1]!;
    const p3 = all[i + 2]!;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${p2.x} ${p2.y}`;
  }
  return d;
}

/** Point à la fraction `t` de la longueur d'une ligne brisée (étiquette, pastilles). */
export function pointAlong(points: Point[], t = 0.5): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0]!;
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  const total = lengths.reduce((s, l) => s + l, 0);
  let left = total * Math.min(1, Math.max(0, t));
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i]!;
    if (left <= l || i === lengths.length - 1) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const f = l === 0 ? 0 : Math.min(1, left / l);
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    left -= l;
  }
  return points[points.length - 1]!;
}

const distToSegment = (p: Point, a: Point, b: Point) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/**
 * Ajoute un point de passage là où l'on double-clique : dans l'ordre du lien, entre les deux
 * points (bouts compris) du segment le plus proche.
 */
export function insertWaypoint(from: Point, waypoints: Point[], to: Point, p: Point): Point[] {
  const chain = [from, ...waypoints, to];
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < chain.length - 1; i++) {
    const d = distToSegment(p, chain[i]!, chain[i + 1]!);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const next = [...waypoints];
  next.splice(best, 0, p);
  return next;
}

/* ---------- Routage automatique ---------- */

/** Tronçon horizontal ou vertical d'un lien déjà routé. */
export interface Segment {
  a: Point;
  b: Point;
}

/** Distance entre un lien et les cartes qu'il contourne. */
const CLEARANCE = 16;
/** Coût d'un virage, en pixels de longueur : préfère les tracés simples. */
const BEND = 40;
/** Coût en plus, par pixel, d'un tronçon déjà emprunté par un autre lien. */
const SHARED = 1.5;
/** Écart sous lequel deux tronçons parallèles se superposent. */
const NEAR = 4;

const inflate = (b: Box, m: number): Box => ({
  x: b.x - m,
  y: b.y - m,
  w: b.w + 2 * m,
  h: b.h + 2 * m,
});

/** Point strictement à l'intérieur d'un rectangle. */
const insideBox = (p: Point, b: Box) =>
  p.x > b.x + 0.5 && p.x < b.x + b.w - 0.5 && p.y > b.y + 0.5 && p.y < b.y + b.h - 0.5;

/** Le segment horizontal ou vertical traverse l'intérieur du rectangle. */
function crosses(a: Point, b: Point, box: Box): boolean {
  const e = 0.5;
  if (Math.abs(a.y - b.y) < e) {
    const [x1, x2] = a.x < b.x ? [a.x, b.x] : [b.x, a.x];
    return a.y > box.y + e && a.y < box.y + box.h - e && x1 < box.x + box.w - e && x2 > box.x + e;
  }
  const [y1, y2] = a.y < b.y ? [a.y, b.y] : [b.y, a.y];
  return a.x > box.x + e && a.x < box.x + box.w - e && y1 < box.y + box.h - e && y2 > box.y + e;
}

/** Une ligne brisée à angles droits traverse l'une des cartes. */
export const crossesAny = (points: Point[], boxes: Box[]) =>
  points.slice(1).some((q, i) => {
    const p = points[i]!;
    return (
      (Math.abs(p.x - q.x) < 0.5 || Math.abs(p.y - q.y) < 0.5) &&
      boxes.some((b) => crosses(p, q, b))
    );
  });

/** Tronçons déjà routés, rangés par ligne (horizontale) ou colonne (verticale). */
export class SegmentIndex {
  private h = new Map<number, [number, number][]>();
  private v = new Map<number, [number, number][]>();

  add(points: Point[]) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      if (Math.abs(a.y - b.y) < 0.5) {
        const key = Math.round(a.y);
        this.h.set(key, [...(this.h.get(key) ?? []), [Math.min(a.x, b.x), Math.max(a.x, b.x)]]);
      } else if (Math.abs(a.x - b.x) < 0.5) {
        const key = Math.round(a.x);
        this.v.set(key, [...(this.v.get(key) ?? []), [Math.min(a.y, b.y), Math.max(a.y, b.y)]]);
      }
    }
  }

  /** Longueur du tronçon a → b déjà occupée par un autre lien (parallèle et proche). */
  overlap(a: Point, b: Point): number {
    const horizontal = Math.abs(a.y - b.y) < 0.5;
    const map = horizontal ? this.h : this.v;
    if (map.size === 0) return 0;
    const at = horizontal ? a.y : a.x;
    const lo = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
    const hi = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
    let total = 0;
    for (let k = Math.round(at) - NEAR; k <= Math.round(at) + NEAR; k++) {
      for (const [s, e] of map.get(k) ?? [])
        total += Math.max(0, Math.min(hi, e) - Math.max(lo, s));
    }
    return total;
  }
}

/** File de priorité (tas binaire) pour A*. */
class Heap {
  private items: { k: number; f: number }[] = [];
  get size() {
    return this.items.length;
  }
  push(k: number, f: number) {
    const a = this.items;
    a.push({ k, f });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]!.f <= a[i]!.f) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): number {
    const a = this.items;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]!.f < a[m]!.f) m = l;
        if (r < a.length && a[r]!.f < a[m]!.f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top.k;
  }
}

const uniqSorted = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s.filter((v, i) => i === 0 || v - s[i - 1]! > 0.5);
};

/** Abscisses (ou ordonnées) de la grille : bords élargis et milieux des couloirs. */
function axis(values: number[]): number[] {
  const base = uniqSorted(values);
  const mids = base.slice(1).map((v, i) => (v + base[i]!) / 2);
  return uniqSorted([...base, ...mids]);
}

/**
 * Chemin à angles droits de `from` à `to` qui contourne les `obstacles` (cartes et notes, les deux
 * cartes du lien comprises), avec le moins de virages possible et en évitant les tronçons déjà
 * pris (`used`). Rend tous les points (accroches comprises), ou `null` sans chemin.
 */
export function routeOrtho(
  from: Anchor,
  to: Anchor,
  obstacles: Box[],
  used?: SegmentIndex,
): Point[] | null {
  const m = CLEARANCE;
  const s = { x: from.x + NORMAL[from.side].x * m, y: from.y + NORMAL[from.side].y * m };
  const t = { x: to.x + NORMAL[to.side].x * m, y: to.y + NORMAL[to.side].y * m };
  // Une carte qui recouvre un bout (cartes collées) ne bloque pas le lien.
  const boxes = obstacles
    .map((b) => inflate(b, m))
    .filter((b) => !insideBox(s, b) && !insideBox(t, b));
  const xs = axis([s.x, t.x, ...boxes.flatMap((b) => [b.x, b.x + b.w])]);
  const ys = axis([s.y, t.y, ...boxes.flatMap((b) => [b.y, b.y + b.h])]);
  const nx = xs.length;
  const ny = ys.length;
  const idx = (i: number, j: number) => j * nx + i;
  const at = (k: number): Point => ({ x: xs[k % nx]!, y: ys[Math.floor(k / nx)]! });
  const find = (p: Point) =>
    idx(
      xs.findIndex((x) => Math.abs(x - p.x) < 0.5),
      ys.findIndex((y) => Math.abs(y - p.y) < 0.5),
    );
  const start = find(s);
  const goal = find(t);
  const free = new Map<number, boolean>();
  const isFree = (k: number) => {
    let f = free.get(k);
    if (f === undefined) {
      const p = at(k);
      f = !boxes.some((b) => insideBox(p, b));
      free.set(k, f);
    }
    return f;
  };
  // État : nœud × sens d'arrivée (0 horizontal, 1 vertical).
  const startDir = isH(from.side) ? 0 : 1;
  const endDir = isH(to.side) ? 0 : 1;
  const g = new Map<number, number>();
  const prev = new Map<number, number>();
  const heap = new Heap();
  const h = (k: number) => {
    const p = at(k);
    return Math.abs(p.x - t.x) + Math.abs(p.y - t.y);
  };
  const s0 = start * 2 + startDir;
  g.set(s0, 0);
  heap.push(s0, h(start));
  const closed = new Set<number>();
  let reached = -1;
  let budget = 60000;
  while (heap.size && budget-- > 0) {
    const state = heap.pop();
    if (closed.has(state)) continue;
    closed.add(state);
    const node = state >> 1;
    const dir = state & 1;
    if (node === goal) {
      reached = state;
      break;
    }
    const i = node % nx;
    const j = Math.floor(node / nx);
    const p = at(node);
    for (const [di, dj, nd] of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 1],
      [0, -1, 1],
    ] as const) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const nk = idx(ni, nj);
      if (!isFree(nk)) continue;
      const q = at(nk);
      if (boxes.some((b) => crosses(p, q, b))) continue;
      const len = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
      let cost = len + (nd !== dir ? BEND : 0) + (used ? used.overlap(p, q) * SHARED : 0);
      if (nk === goal && nd !== endDir) cost += BEND;
      const ns = nk * 2 + nd;
      const ng = g.get(state)! + cost;
      if (ng < (g.get(ns) ?? Infinity)) {
        g.set(ns, ng);
        prev.set(ns, state);
        heap.push(ns, ng + h(nk));
      }
    }
  }
  if (reached < 0) return null;
  const path: Point[] = [];
  for (let st: number | undefined = reached; st !== undefined; st = prev.get(st))
    path.push(at(st >> 1));
  path.reverse();
  return simplify([from, ...path, to]);
}

/** Points de passage d'un tracé complet : ses coudes, sans les accroches. */
export const bendsOf = (points: Point[]) => points.slice(1, -1);
