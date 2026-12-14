import { describe, expect, it } from "vitest";
import {
  addDaysIso,
  cleanReunion,
  durationLabel,
  emptyReunion,
  groupReunions,
  knownPeople,
  nextReunion,
  reunionContext,
  sameReunion,
  type Reunion,
  type ReunionSummary,
} from "./reunions";

const summary = (
  id: string,
  date: string,
  extra: Partial<ReunionSummary> = {},
): ReunionSummary => ({
  id,
  path: `Réunions/${id}.md`,
  sha: "s",
  title: id,
  date,
  time: null,
  duration: null,
  kind: "interne",
  kind_label: "Réunion interne",
  participants: [],
  decisions: [],
  actions: [],
  documents: [],
  upcoming: date >= "2026-12-14",
  written: false,
  open_actions: 0,
  ...extra,
});

describe("réunions", () => {
  it("met les réunions à venir d'abord, puis les passées par mois", () => {
    const groups = groupReunions([
      summary("a", "2026-11-03"),
      summary("b", "2026-12-20"),
      summary("c", "2026-12-10"),
      summary("d", "2026-12-15", { time: "09:00" }),
      summary("e", "2026-11-28"),
    ]);
    expect(groups.map((g) => g.label)).toEqual(["À venir", "Décembre 2026", "Novembre 2026"]);
    expect(groups[0]!.items.map((r) => r.id)).toEqual(["d", "b"]);
    expect(groups[2]!.items.map((r) => r.id)).toEqual(["e", "a"]);
  });

  it("filtre par texte (personnes, décisions, actions) et par type", () => {
    const list = [
      summary("a", "2026-11-03", { participants: ["Mme Dupont"] }),
      summary("b", "2026-11-04", {
        kind: "client",
        actions: [{ text: "Envoyer le devis", owner: "@paul", due: null, done: false }],
      }),
    ];
    expect(groupReunions(list, { query: "dupont" })[0]!.items.map((r) => r.id)).toEqual(["a"]);
    expect(groupReunions(list, { query: "PAUL" })[0]!.items.map((r) => r.id)).toEqual(["b"]);
    expect(groupReunions(list, { kind: "client" })[0]!.items.map((r) => r.id)).toEqual(["b"]);
  });

  it("propose les membres du dépôt puis les noms libres déjà utilisés", () => {
    const people = knownPeople(
      ["octocat"],
      [
        summary("a", "2026-11-03", {
          participants: ["@OctoCat", "Mme Dupont"],
          actions: [{ text: "x", owner: "Paul", due: null, done: false }],
        }),
      ],
    );
    expect(people).toEqual(["@octocat", "Mme Dupont", "Paul"]);
  });

  it("planifie la suivante avec les actions ouvertes à l'ordre du jour", () => {
    const r: Reunion = {
      ...emptyReunion("2026-12-14"),
      title: "Point client",
      date: "2026-12-01",
      time: "14:00",
      kind: "client",
      participants: ["@octocat"],
      notes: "RAS",
      decisions: ["On garde Postgres"],
      actions: [
        { text: "Envoyer le devis", owner: "@octocat", due: "2026-12-05", done: false },
        { text: "Fait", owner: null, due: null, done: true },
      ],
    };
    const next = nextReunion(r, "2026-12-14");
    // Une semaine plus tard, jamais dans le passé.
    expect(next.date).toBe("2026-12-15");
    expect(next).toMatchObject({ title: "Point client", time: "14:00", kind: "client", notes: "" });
    expect(next.participants).toEqual(["@octocat"]);
    expect(next.decisions).toEqual([]);
    expect(next.agenda).toContain("- @octocat : Envoyer le devis (échéance 2026-12-05)");
    expect(next.agenda).not.toContain("Fait");
  });

  it("nettoie la fiche avant de l'enregistrer", () => {
    const r: Reunion = {
      ...emptyReunion("2026-12-14"),
      title: " Point ",
      time: "",
      decisions: ["", " Oui "],
      actions: [
        { text: " ", owner: null, due: null, done: false },
        { text: "Relancer", owner: " ", due: "", done: false },
      ],
    };
    const clean = cleanReunion(r);
    expect(clean.title).toBe("Point");
    expect(clean.time).toBeNull();
    expect(clean.decisions).toEqual(["Oui"]);
    expect(clean.actions).toEqual([{ text: "Relancer", owner: null, due: null, done: false }]);
    expect(sameReunion(r, clean)).toBe(true);
  });

  it("formate dates, durées et contexte de l'action", () => {
    expect(addDaysIso("2026-12-30", 3)).toBe("2027-01-02");
    expect(durationLabel(90)).toBe("1 h 30");
    expect(durationLabel(45)).toBe("45 min");
    expect(durationLabel(null)).toBeNull();
    expect(reunionContext("me/app", "2026-12-14-point", "  ")).toEqual({
      type: "reunion",
      repo: "me/app",
      reunion: "2026-12-14-point",
    });
    expect(reunionContext("me/app", null, "notes")).toEqual({
      type: "reunion",
      repo: "me/app",
      notes: "notes",
    });
  });
});
