import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "smol-toml";
import {
  canMerge,
  duration,
  issueContext,
  pickableIssues,
  prFor,
  readyForCi,
  reviewContext,
  type Issue,
  type PullRequest,
  type Review,
  type RunView,
  type Workspace,
} from "./domain";

const issue = (number: number, status: Issue["status"], state: Issue["state"] = "open"): Issue => ({
  repo: "me/app",
  number,
  title: `Issue ${number}`,
  state,
  status,
  type: "feat",
  points: 3,
  milestone: null,
  assignees: [],
  url: "",
});

const ws = (issue: number, archived = false): Workspace => ({
  repo: "me/app",
  issue,
  title: "t",
  created_at: "",
  archived,
  group: `ws:me/app:${issue}`,
});

describe("espaces de travail", () => {
  it("propose les issues ouvertes sans espace actif, en cours d'abord", () => {
    const list = pickableIssues(
      [
        issue(3, "todo"),
        issue(1, "doing"),
        issue(2, "todo"),
        issue(4, "done", "closed"),
        issue(5, "todo"),
      ],
      [ws(2), ws(5, true)],
    );
    expect(list.map((i) => i.number)).toEqual([1, 3, 5]);
  });

  it("rattache les conversations à l'espace", () => {
    expect(issueContext({ repo: "me/app", issue: 12, title: "Accès admin" })).toEqual({
      type: "issue",
      repo: "me/app",
      issue: 12,
      group: { id: "ws:me/app:12", label: "#12 Accès admin" },
    });
    expect(reviewContext("me/app", 12, "Accès admin", null)).not.toHaveProperty("pr");
    expect(reviewContext("me/app", 12, "Accès admin", 30).pr).toBe(30);
  });
});

describe("revues et CI", () => {
  const review = (kind: Review["kind"], status: Review["status"]): Review => ({
    repo: "me/app",
    issue: 12,
    kind,
    status,
    passes: [],
    findings: [],
    created_at: "",
    updated_at: "",
    open_blocking: 0,
  });

  it("n'ouvre la CI qu'après les revues validées", () => {
    expect(readyForCi([], "me/app", 12)).toBe(false);
    expect(readyForCi([review("code", "validee")], "me/app", 12)).toBe(true);
    expect(
      readyForCi([review("code", "validee"), review("conformite", "a_corriger")], "me/app", 12),
    ).toBe(false);
  });

  it("PR d'une issue, durée, fusion", () => {
    const pr = { number: 30, state: "draft", issues: [12] } as PullRequest;
    expect(prFor([pr], 12)?.number).toBe(30);
    expect(prFor([{ ...pr, state: "merged" }], 12)).toBeNull();
    expect(duration(850)).toBe("850 ms");
    expect(duration(124_000)).toBe("2 min 04 s");
    expect(canMerge({ state: "reussi" } as RunView)).toBe(true);
    expect(canMerge({ state: "echec" } as RunView)).toBe(false);
    expect(canMerge(null)).toBe(false);
  });
});

describe("manifeste", () => {
  const m = parse(
    readFileSync(new URL("../../plugin.toml", import.meta.url), "utf8"),
  ) as unknown as {
    depends: string[];
    actions: { id: string; skill: string; context?: string }[];
  };
  it("dépend de Gestion de projet et déclare ses actions", () => {
    expect(m.depends).toEqual(["gestion-projet"]);
    for (const [id, skill, context] of [
      ["developper", "developper-issue", "issue"],
      ["implementer", "developper-issue", "issue"],
      ["developper-sprint", "developper-sprint", "sprint"],
      ["revue-code", "revue-code", "revue"],
      ["revue-conformite", "revue-conformite", "revue"],
    ] as const) {
      expect(
        m.actions.find((a) => a.id === id),
        id,
      ).toMatchObject({ skill, context });
    }
  });
});
