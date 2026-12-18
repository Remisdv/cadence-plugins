/**
 * Calculs du planning (Gantt) : dates civiles `AAAA-MM-JJ` en UTC, période affichée, lignes par
 * phase, graduations selon le zoom, identifiants. Fonctions pures, testées.
 */
import type { PlanningTask } from "./domain";

const DAY = 86_400_000;

const toTime = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const toIso = (t: number) => new Date(t).toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  return toIso(toTime(iso) + days * DAY);
}

/** Jours de `from` à `to` (négatif si `to` est avant). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toTime(to) - toTime(from)) / DAY);
}

/** 0 = dimanche … 6 = samedi. */
export function weekday(iso: string): number {
  return new Date(toTime(iso)).getUTCDay();
}

export const isWeekend = (iso: string) => weekday(iso) === 0 || weekday(iso) === 6;

/** Lundi de la semaine d'un jour. */
export function mondayOf(iso: string): string {
  return addDays(iso, -((weekday(iso) + 6) % 7));
}

export type Zoom = "day" | "week" | "month";

/** Largeur d'un jour en pixels selon le zoom. */
export const dayWidth: Record<Zoom, number> = { day: 34, week: 14, month: 4.5 };

/** Période affichée : des tâches (et d'aujourd'hui), avec une marge, alignée sur un lundi. */
export function ganttRange(
  tasks: Pick<PlanningTask, "start" | "end">[],
  today: string,
  zoom: Zoom,
): { start: string; days: number } {
  const starts = [today, ...tasks.map((t) => t.start)].sort();
  const ends = [today, ...tasks.map((t) => t.end)].sort();
  const margin = zoom === "month" ? 21 : zoom === "week" ? 10 : 4;
  const first = addDays(starts[0]!, -margin);
  // Vue par mois : commence au 1er du mois, sans bout de mois tronqué à gauche.
  const start = zoom === "month" ? `${first.slice(0, 8)}01` : mondayOf(first);
  const end = addDays(ends[ends.length - 1]!, margin + (zoom === "day" ? 7 : 28));
  return { start, days: daysBetween(start, end) + 1 };
}

export interface Tick {
  /** Décalage en jours depuis le début de la période. */
  offset: number;
  label: string;
  /** Début d'un mois (trait plus marqué). */
  major: boolean;
}

const monthFmt = new Intl.DateTimeFormat("fr-FR", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const monthShort = new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" });

/** Graduations : un jour (zoom jour), un lundi (semaine) ou un mois. */
export function ticks(start: string, days: number, zoom: Zoom): Tick[] {
  const out: Tick[] = [];
  for (let i = 0; i < days; i++) {
    const iso = addDays(start, i);
    const firstOfMonth = iso.endsWith("-01");
    if (zoom === "day")
      out.push({ offset: i, label: String(Number(iso.slice(8))), major: firstOfMonth });
    else if (zoom === "week" && weekday(iso) === 1)
      out.push({
        offset: i,
        label: `${Number(iso.slice(8))} ${monthShort.format(new Date(toTime(iso)))}`,
        major: false,
      });
    // Début de période en milieu de mois : libellé seulement s'il a la place avant le mois suivant.
    else if (zoom === "month" && (firstOfMonth || (i === 0 && 32 - Number(iso.slice(8)) >= 20)))
      out.push({ offset: i, label: monthFmt.format(new Date(toTime(iso))), major: true });
  }
  return out;
}

/** Bandeau des mois au-dessus des graduations (zooms jour et semaine). */
export function monthBands(
  start: string,
  days: number,
): { offset: number; days: number; label: string }[] {
  const out: { offset: number; days: number; label: string }[] = [];
  for (let i = 0; i < days; i++) {
    const iso = addDays(start, i);
    if (i === 0 || iso.endsWith("-01"))
      out.push({ offset: i, days: 0, label: monthFmt.format(new Date(toTime(iso))) });
    out[out.length - 1]!.days++;
  }
  return out;
}

export type GanttRow =
  { kind: "phase"; phase: string; count: number } | { kind: "task"; task: PlanningTask };

/** Phases dans l'ordre d'affichage : déclarées, puis celles des tâches, « Sans phase » en dernier. */
export function phaseOrder(tasks: PlanningTask[], phases: string[]): string[] {
  const seen = [...phases];
  for (const t of tasks) if (!seen.includes(t.phase)) seen.push(t.phase);
  return [...seen.filter((p) => p !== ""), ...(seen.includes("") ? [""] : [])];
}

/**
 * Lignes : phases dans l'ordre d'affichage, et dans chacune les tâches dans l'ordre du planning
 * (rangé à la main, en glissant ; « Trier par date » le remet dans l'ordre chronologique).
 */
export function ganttRows(tasks: PlanningTask[], phases: string[]): GanttRow[] {
  const rows: GanttRow[] = [];
  for (const phase of phaseOrder(tasks, phases)) {
    const items = tasks.filter((t) => t.phase === phase);
    if (items.length === 0) continue;
    rows.push({ kind: "phase", phase, count: items.length });
    for (const task of items) rows.push({ kind: "task", task });
  }
  return rows;
}

/** `Étude de marché` → `etude-de-marche`, suffixé tant que l'identifiant est pris. */
export function uniqueId(name: string, taken: string[], fallback = "tache"): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || fallback;
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** Initiales d'un nom (« Rémi Lhuillier » → « RL »). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** Déplacement (`move`) ou redimensionnement d'une tâche de `delta` jours ; la fin reste ≥ début. */
export function shiftTask(
  task: Pick<PlanningTask, "start" | "end" | "milestone">,
  mode: "move" | "start" | "end",
  delta: number,
): { start: string; end: string } {
  if (mode === "move" || task.milestone)
    return { start: addDays(task.start, delta), end: addDays(task.end, delta) };
  if (mode === "start") {
    const start = addDays(task.start, delta);
    return { start: start > task.end ? task.end : start, end: task.end };
  }
  const end = addDays(task.end, delta);
  return { start: task.start, end: end < task.start ? task.start : end };
}

/* ---------- Ordre des tâches et des phases ---------- */

/** Où déposer une tâche glissée : avant une tâche, ou à la fin d'une phase. */
export type TaskDrop = { before: string } | { endOf: string };

/**
 * Déplace une tâche dans l'ordre du planning. Déposée avant une autre tâche, elle prend sa phase ;
 * déposée sur une phase, elle passe à la fin de celle-ci.
 */
export function moveTask(tasks: PlanningTask[], id: string, drop: TaskDrop): PlanningTask[] {
  const moving = tasks.find((t) => t.id === id);
  if (!moving) return tasks;
  if ("before" in drop && drop.before === id) return tasks;
  const rest = tasks.filter((t) => t.id !== id);
  if ("before" in drop) {
    const at = rest.findIndex((t) => t.id === drop.before);
    if (at < 0) return tasks;
    const next = { ...moving, phase: rest[at]!.phase };
    return [...rest.slice(0, at), next, ...rest.slice(at)];
  }
  const next = { ...moving, phase: drop.endOf };
  const last = rest.map((t) => t.phase).lastIndexOf(drop.endOf);
  const at = last >= 0 ? last + 1 : rest.length;
  return [...rest.slice(0, at), next, ...rest.slice(at)];
}

/**
 * Déplace une phase avant une autre (`before` absent : à la fin) ; rend la liste complète des
 * phases, dans le nouvel ordre (« Sans phase » reste en dernier).
 */
export function movePhase(
  tasks: PlanningTask[],
  phases: string[],
  phase: string,
  before: string | null,
): string[] {
  const order = phaseOrder(tasks, phases).filter((p) => p !== "");
  if (phase === "" || phase === before || !order.includes(phase)) return order;
  const rest = order.filter((p) => p !== phase);
  const at = before === null || before === "" ? rest.length : rest.indexOf(before);
  return [
    ...rest.slice(0, at < 0 ? rest.length : at),
    phase,
    ...rest.slice(at < 0 ? rest.length : at),
  ];
}

/** Tâches remises dans l'ordre chronologique (début, puis nom), phase par phase. */
export function sortByStart(tasks: PlanningTask[]): PlanningTask[] {
  return [...tasks].sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
}

/** Dans chaque phase, les tâches sont-elles déjà dans l'ordre de leur début ? */
export function isChronological(tasks: PlanningTask[]): boolean {
  const last = new Map<string, string>();
  for (const t of tasks) {
    const prev = last.get(t.phase);
    if (prev !== undefined && t.start < prev) return false;
    last.set(t.phase, t.start);
  }
  return true;
}

/**
 * Point de dépôt d'après la ligne survolée (`index` dans `rows`, `lower` : moitié basse) : avant
 * une tâche, après elle (avant la suivante de sa phase, sinon fin de phase), ou sur une phase.
 */
export function dropAt(rows: GanttRow[], index: number, lower: boolean): TaskDrop | null {
  const row = rows[Math.max(0, Math.min(rows.length - 1, index))];
  if (!row) return null;
  if (row.kind === "phase") {
    // Sur l'en-tête : en tête de la phase (avant sa première tâche).
    const first = rows[rows.indexOf(row) + 1];
    return first?.kind === "task" ? { before: first.task.id } : { endOf: row.phase };
  }
  if (!lower) return { before: row.task.id };
  const next = rows[rows.indexOf(row) + 1];
  return next?.kind === "task" ? { before: next.task.id } : { endOf: row.task.phase };
}
