import { describe, expect, it } from "vitest";
import {
  MAX_ASSIGNEES,
  assigneeQuery,
  avatarOf,
  filterPeople,
  matchesAssignee,
  peopleOptions,
  personColor,
  personLabel,
  rememberAvatars,
  subscribeAvatars,
  toggleAssignee,
} from "./assignees";

const team = [
  { login: "camille-dev", avatar_url: "https://avatars.example/camille" },
  { login: "RemiSDV", avatar_url: "https://avatars.example/remi" },
  { login: "alex", avatar_url: null },
];

describe("filtre « Assigné à »", () => {
  it("garde tout, les non assignées ou celles d'un login (casse ignorée)", () => {
    const solo = { assignees: ["RemiSDV"] };
    const none = { assignees: [] };
    expect(matchesAssignee(solo, { kind: "all" })).toBe(true);
    expect(matchesAssignee(none, { kind: "none" })).toBe(true);
    expect(matchesAssignee(solo, { kind: "none" })).toBe(false);
    expect(matchesAssignee(solo, { kind: "login", login: "remisdv" })).toBe(true);
    expect(matchesAssignee(none, { kind: "login", login: "remisdv" })).toBe(false);
  });

  it("donne le paramètre `assignee` de list_issues", () => {
    expect(assigneeQuery({ kind: "all" })).toBeUndefined();
    expect(assigneeQuery({ kind: "none" })).toBe("none");
    expect(assigneeQuery({ kind: "login", login: "camille-dev" })).toBe("camille-dev");
  });
});

describe("choix des assignés", () => {
  it("ajoute ou retire un login, sans doublon et 10 au plus", () => {
    expect(toggleAssignee([], "alex")).toEqual(["alex"]);
    expect(toggleAssignee(["alex", "RemiSDV"], "remisdv")).toEqual(["alex"]);
    const full = Array.from({ length: MAX_ASSIGNEES }, (_, i) => `dev-${i}`);
    expect(toggleAssignee(full, "alex")).toEqual(full);
    expect(toggleAssignee(full, "dev-3")).toHaveLength(MAX_ASSIGNEES - 1);
  });

  it("propose moi d'abord, puis par login, avec les assignés qui ne sont plus membres", () => {
    expect(peopleOptions(team, ["ancien"], "RemiSDV").map((p) => p.login)).toEqual([
      "RemiSDV",
      "alex",
      "ancien",
      "camille-dev",
    ]);
    expect(peopleOptions(team, [], null, " CAM ").map((p) => p.login)).toEqual(["camille-dev"]);
    expect(filterPeople(team, [{ assignees: ["zoe"] }, { assignees: [] }], "alex")[0]!.login).toBe(
      "alex",
    );
  });

  it("nomme le compte connecté et donne une couleur stable par personne", () => {
    expect(personLabel("RemiSDV", "remisdv")).toBe("RemiSDV (moi)");
    expect(personLabel("alex", "remisdv")).toBe("alex");
    expect(personColor("alex")).toBe(personColor("ALEX"));
  });
});

describe("avatars connus", () => {
  it("retient les avatars des listes de membres et prévient les vues", () => {
    let calls = 0;
    const stop = subscribeAvatars(() => (calls += 1));
    expect(avatarOf("inconnu-du-test")).toBeUndefined();
    rememberAvatars(team);
    expect(avatarOf("remisdv")).toBe("https://avatars.example/remi");
    expect(avatarOf("alex")).toBeNull();
    rememberAvatars(team);
    expect(calls).toBe(1);
    stop();
  });
});
