/**
 * Roadmap en Gantt : une ligne par projet (un jalon côté données), une barre de son début à son
 * échéance (dates saisies, sinon estimées), remplie selon les issues faites ; échelle jour, semaine
 * ou mois comme le Planning. Fonctions pures.
 */
import type { JalonView, RoadmapPlan } from "./domain";
import { addDays, ganttRange, type Zoom } from "./gantt";

/** « aujourd'hui », « demain », « dans 3 jours », « hier », « il y a 2 jours ». */
export function relativeDays(n: number): string {
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  if (n === -1) return "hier";
  return n > 0 ? `dans ${n} jours` : `il y a ${-n} jours`;
}

export interface Bar {
  start: string;
  /** Dernier jour inclus. */
  end: string;
  /** Aucune date saisie : dates estimées au rythme des sprints (barre en pointillé). */
  estimated: boolean;
}

/**
 * Barre d'un projet : début et échéance saisis, complétés par les dates estimées ; une seule date
 * saisie donne une barre de deux semaines.
 */
export function projectBar(j: JalonView): Bar | null {
  const start = j.start ?? j.start_on ?? (j.due ? addDays(j.due, -13) : null);
  const end = j.due ?? j.end_on ?? (j.start ? addDays(j.start, 13) : null);
  if (!start || !end) return null;
  return {
    start: start <= end ? start : end,
    end: start <= end ? end : start,
    estimated: !j.due && !j.start,
  };
}

/** Avancement en issues faites (0–100). */
export const progressOf = (j: JalonView) => (j.total ? Math.round((j.closed / j.total) * 100) : 0);

/** Période affichée : les barres des projets et aujourd'hui, avec la marge du zoom. */
export function roadmapRange(plan: RoadmapPlan, zoom: Zoom): { start: string; days: number } {
  const bars = plan.jalons.map(projectBar).filter((b): b is Bar => b !== null);
  return ganttRange(bars, plan.today, zoom);
}
