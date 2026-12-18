import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "smol-toml";
import {
  addItem,
  backlogContext,
  countByStatus,
  filterItems,
  groupItems,
  issueDraft,
  itemId,
  itemStatus,
  moveItem,
  prepareBacklog,
  type BacklogFeature,
  type BacklogItem,
} from "./backlog";
import type { LinkedIssue } from "./fonctionnel";

const feature = (id: string, extra: Partial<BacklogFeature> = {}): BacklogFeature => ({
  id,
  title: id,
  block: "bo",
  block_name: "Back-office",
  role: null,
  want: "",
  benefit: "",
  priority: "should",
  criteria: [],
  pages: [],
  issues: [],
  ...extra,
});

const item = (id: string, extra: Partial<BacklogItem> = {}): BacklogItem => ({
  id,
  title: id,
  feature: null,
  priority: "should",
  state: "a-affiner",
  issues: [],
  ...extra,
});

const issue = (number: number, state: "open" | "closed", status: LinkedIssue["status"]) => ({
  number,
  title: "",
  state,
  status,
  url: "",
});

describe("itemStatus", () => {
  it("état manuel sans issue, déduit des issues ensuite", () => {
    const issues = {
      "1": issue(1, "open", "todo"),
      "2": issue(2, "open", "doing"),
      "3": issue(3, "closed", "done"),
    };
    expect(itemStatus(item("a"), issues)).toBe("a-affiner");
    expect(itemStatus(item("a", { state: "pret" }), issues)).toBe("pret");
    expect(itemStatus(item("a", { issues: [1] }), issues)).toBe("decoupe");
    expect(itemStatus(item("a", { issues: [1, 2] }), issues)).toBe("en-cours");
    expect(itemStatus(item("a", { issues: [1, 3] }), issues)).toBe("en-cours");
    expect(itemStatus(item("a", { issues: [3] }), issues)).toBe("fait");
    // Issue pas encore lue : à faire.
    expect(itemStatus(item("a", { issues: [3, 99] }), issues)).toBe("en-cours");
    expect(itemStatus(item("a", { issues: [99] }), issues)).toBe("decoupe");
  });
});

describe("itemId / addItem", () => {
  it("identifiant unique tiré du titre", () => {
    expect(itemId("Un admin doit avoir accès à la page", [])).toBe(
      "bl-un-admin-doit-avoir-acces-a-la",
    );
    expect(itemId("Accès", ["bl-acces"])).toBe("bl-acces-2");
    expect(itemId("!!", [])).toBe("bl-element");
  });

  it("se place après les éléments de sa fonctionnalité et en reprend rôle et priorité", () => {
    const b = prepareBacklog({
      items: [item("x", { feature: "f1" }), item("y", { feature: "f2" }), item("z")],
    });
    const { backlog, item: added } = addItem(
      b,
      "Nouveau",
      feature("f1", { role: "admin", priority: "must" }),
    );
    expect(backlog.items.map((x) => x.id)).toEqual(["x", "bl-nouveau", "y", "z"]);
    expect(added).toMatchObject({ feature: "f1", role: "admin", priority: "must" });
    expect(addItem(b, "Libre", null).backlog.items.at(-1)!.feature).toBeNull();
  });
});

describe("moveItem", () => {
  const b = prepareBacklog({ items: [item("a"), item("b"), item("c"), item("d")] });
  it("échange avec le voisin visible", () => {
    expect(moveItem(b, "c", -1).items.map((x) => x.id)).toEqual(["a", "c", "b", "d"]);
    expect(moveItem(b, "a", -1)).toBe(b);
    // « b » masqué : « c » passe avant « a ».
    expect(moveItem(b, "c", -1, ["a", "c", "d"]).items.map((x) => x.id)).toEqual([
      "c",
      "a",
      "b",
      "d",
    ]);
    expect(moveItem(b, "a", 1, ["a", "c"]).items.map((x) => x.id)).toEqual(["b", "c", "a", "d"]);
  });
});

describe("groupItems / filterItems / countByStatus", () => {
  const items = [
    item("a", { feature: "f2" }),
    item("b"),
    item("c", { feature: "f1", issues: [1] }),
    item("d", { feature: "perdue" }),
  ];
  const features = [feature("f1"), feature("f2"), feature("f3")];
  it("dans l'ordre des fonctionnalités, puis introuvables, puis libres", () => {
    const groups = groupItems(items, features);
    expect(groups.map((g) => g.feature?.id ?? g.missing ?? "libre")).toEqual([
      "f1",
      "f2",
      "perdue",
      "libre",
    ]);
  });
  it("avec toutes les fonctionnalités, même sans élément", () => {
    expect(
      groupItems(items, features, true).map((g) => g.feature?.id ?? g.missing ?? "libre"),
    ).toEqual(["f1", "f2", "f3", "perdue", "libre"]);
  });
  it("filtre par texte, statut et fonctionnalité", () => {
    const issues = { "1": issue(1, "open", "todo") };
    expect(
      filterItems(items, { query: "#1", status: "", feature: "" }, issues).map((x) => x.id),
    ).toEqual(["c"]);
    expect(
      filterItems(items, { query: "", status: "decoupe", feature: "" }, issues).map((x) => x.id),
    ).toEqual(["c"]);
    expect(
      filterItems(items, { query: "", status: "", feature: "libre" }, issues).map((x) => x.id),
    ).toEqual(["b"]);
    expect(countByStatus(items, issues)).toMatchObject({ "a-affiner": 3, decoupe: 1 });
  });
});

describe("issueDraft", () => {
  it("reprend la story, les précisions et les critères", () => {
    const d = issueDraft(
      item("bl-acces", {
        title: "Un admin doit avoir accès à la page Clients",
        details: "Les commerciaux en lecture seule.",
        criteria: ["Un client reçoit 403"],
      }),
      feature("bo-comptes", {
        title: "Gérer les comptes",
        role: "admin",
        want: "gérer les comptes",
      }),
      (id) => (id === "admin" ? "Administrateur" : id),
    );
    expect(d.title).toBe("Un admin doit avoir accès à la page Clients");
    expect(d.body).toContain("En tant que Administrateur, je veux gérer les comptes");
    expect(d.body).toContain("- [ ] Un client reçoit 403");
    expect(d.body).toContain("Les commerciaux en lecture seule.");
  });
});

describe("actions IA du backlog", () => {
  const manifest = parse(
    readFileSync(new URL("../../plugin.toml", import.meta.url), "utf8"),
  ) as unknown as {
    actions: { id: string; skill: string; context?: string }[];
    ui: { views: { id: string }[] };
  };
  it("déclare la vue et les actions avec leurs skills", () => {
    expect(manifest.ui.views.some((v) => v.id === "backlog")).toBe(true);
    for (const [id, context] of [
      ["rediger-backlog", "fonctionnel"],
      ["affiner-backlog", "backlog"],
      ["decouper-backlog", "backlog"],
    ] as const) {
      expect(
        manifest.actions.find((a) => a.id === id),
        id,
      ).toMatchObject({ skill: id, context });
      const skill = readFileSync(new URL(`../../skills/${id}/SKILL.md`, import.meta.url), "utf8");
      expect(skill).toMatch(new RegExp(`^---\\r?\\nname: ${id}\\r?\\n`));
    }
    expect(manifest.actions.some((a) => a.id === "fonctionnel-vers-issues")).toBe(false);
  });

  it("contexte des éléments choisis", () => {
    expect(backlogContext("me/app", ["bl-a"])).toEqual({
      type: "backlog",
      repo: "me/app",
      items: ["bl-a"],
    });
  });
});
