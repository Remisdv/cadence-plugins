import { describe, expect, it } from "vitest";
import type { JalonView, RoadmapPlan } from "./domain";
import { progressOf, projectBar, relativeDays, roadmapRange } from "./roadmap";

const projet = (extra: Partial<JalonView>): JalonView => ({
  id: "mvp",
  name: "MVP",
  description: "",
  risk: { level: "dans_les_temps", reason: "", days_left: null },
  status: "in_progress",
  issues: [],
  total: 7,
  closed: 2,
  points_total: 21,
  points_done: 6,
  unestimated: 0,
  unplanned: 0,
  sprints: [],
  start_on: null,
  end_on: null,
  end_early: null,
  end_late: null,
  ...extra,
});

describe("roadmap en Gantt", () => {
  it("dit les jours", () => {
    expect([relativeDays(0), relativeDays(1), relativeDays(3), relativeDays(-2)]).toEqual([
      "aujourd'hui",
      "demain",
      "dans 3 jours",
      "il y a 2 jours",
    ]);
  });

  it("place un projet : dates saisies, sinon estimées", () => {
    expect(projectBar(projet({ start: "2026-12-07", due: "2026-12-17" }))).toEqual({
      start: "2026-12-07",
      end: "2026-12-17",
      estimated: false,
    });
    expect(projectBar(projet({ start_on: "2026-12-01", end_on: "2026-12-28" }))).toEqual({
      start: "2026-12-01",
      end: "2026-12-28",
      estimated: true,
    });
    expect(projectBar(projet({ due: "2026-12-20" }))).toEqual({
      start: "2026-12-07",
      end: "2026-12-20",
      estimated: false,
    });
    expect(projectBar(projet({}))).toBeNull();
  });

  it("mesure l'avancement en issues faites", () => {
    expect(progressOf(projet({ total: 8, closed: 2 }))).toBe(25);
    expect(progressOf(projet({ total: 0, closed: 0 }))).toBe(0);
  });

  it("couvre les projets et aujourd'hui, à partir d'un lundi", () => {
    const plan = {
      repo: "r",
      today: "2026-12-14",
      started: true,
      sprints: [],
      unassigned: [],
      end: null,
      jalons: [
        projet({ id: "a", start: "2026-12-07", due: "2026-12-17" }),
        projet({ id: "b", start: "2027-01-04", due: "2027-02-12" }),
        projet({ id: "c" }),
      ],
    } satisfies RoadmapPlan;
    const range = roadmapRange(plan, "week");
    expect(range.start).toBe("2026-11-23");
    expect(range.days).toBeGreaterThan(80);
  });
});
