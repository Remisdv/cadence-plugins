import { describe, expect, it } from "vitest";
import type { ArchiService, Architecture } from "./domain";
import {
  erdLayout,
  filterGroup,
  focusWires,
  groupViews,
  linkWires,
  placeSteps,
  removeGroup,
  renameGroup,
  routeForCall,
  totalGaps,
  wireKey,
  wireLanes,
} from "./archiSchemas";

const card = (id: string, kind: string, extra: Partial<ArchiService> = {}): ArchiService => ({
  id,
  name: id,
  kind,
  tech: "",
  path: "",
  description: "",
  tree: [],
  rules: [],
  conventions: [],
  x: 0,
  y: 0,
  ...extra,
});

const sample = (): Architecture => ({
  version: 2,
  rules: [],
  services: [
    card("web", "frontend", {
      groups: [
        { id: "catalogue", name: "Catalogue" },
        { id: "commandes", name: "Commandes" },
      ],
      screens: [
        { name: "Catalogue", group: "catalogue", calls: ["GET /produits"] },
        { name: "Panier", group: "commandes", calls: ["POST /commandes", "GET /produits"] },
      ],
    }),
    card("api", "backend", {
      groups: [
        { id: "catalogue", name: "Catalogue" },
        { id: "commandes", name: "Commandes" },
      ],
      routes: [
        { method: "GET", path: "/produits", group: "catalogue", tables: ["produits"] },
        {
          method: "POST",
          path: "/commandes",
          group: "commandes",
          tables: ["commandes", "produits"],
        },
        { method: "PATCH", path: "/commandes/:id", group: "commandes", status: "manque" },
        { method: "GET", path: "/sante" },
      ],
      classes: [{ name: "CommandesService", group: "commandes" }],
    }),
    card("db", "database", {
      groups: [
        { id: "ventes", name: "Ventes" },
        { id: "produits", name: "Produits" },
      ],
      tables: [
        {
          name: "commandes",
          group: "ventes",
          columns: [
            { name: "id", pk: true },
            { name: "client_id", fk: "clients" },
            { name: "reference", status: "hors_plan" },
          ],
        },
        { name: "clients", group: "ventes", columns: [{ name: "id", pk: true }] },
        { name: "produits", group: "produits", columns: [{ name: "id", pk: true }] },
      ],
    }),
  ],
  links: [
    { from: "web", to: "api", label: "", kind: "rest" },
    { from: "api", to: "db", label: "", kind: "sql", deps: [{ from: "catalogue", to: "ventes" }] },
  ],
  sequences: [
    {
      id: "commander",
      name: "Passer une commande",
      steps: [
        { from: "web", from_group: "commandes", to: "api", to_group: "commandes", label: "POST" },
        { from: "api", to: "web", label: "201", back: true },
        { from: "api", to: "db", label: "SQL" },
      ],
    },
  ],
});

describe("schémas de l'architecture", () => {
  it("range les éléments par groupe, avec un groupe « Sans groupe » et les écarts", () => {
    const api = sample().services[1]!;
    const views = groupViews(api);
    expect(views.map((g) => [g.id, g.routes.length, g.gaps])).toEqual([
      ["catalogue", 1, 0],
      ["commandes", 2, 1],
      ["", 1, 0],
    ]);
    expect(totalGaps(sample().services[2]!)).toBe(1);
    expect(groupViews(card("x", "autre"))).toEqual([]);
  });

  it("retrouve la route d'un appel", () => {
    const api = sample().services[1]!;
    expect(routeForCall(api, "post  /commandes")?.path).toBe("/commandes");
    expect(routeForCall(api, "/sante")?.method).toBe("GET");
    expect(routeForCall(api, "DELETE /x")).toBeNull();
  });

  it("déduit les fils des écrans, des routes et des dépendances déclarées", () => {
    const a = sample();
    expect(linkWires(a, 0).map((w) => `${w.from}>${w.to}`)).toEqual([
      "catalogue>catalogue",
      "commandes>commandes",
      "commandes>catalogue",
    ]);
    expect(linkWires(a, 1).map((w) => `${w.from}>${w.to}`)).toEqual([
      "catalogue>produits",
      "commandes>ventes",
      "commandes>produits",
      "catalogue>ventes",
    ]);
  });

  it("ne garde que les fils du focus", () => {
    const a = sample();
    const none = focusWires(a, null, false);
    expect(none.wires).toEqual([]);
    expect(none.active).toBe(false);
    expect(focusWires(a, null, true).wires).toHaveLength(7);

    const route = focusWires(a, { kind: "route", card: "api", key: "POST /commandes" }, true);
    expect(route.wires.map((w) => `${w.link}:${w.from}>${w.to}`).sort()).toEqual([
      "0:commandes>commandes",
      "1:commandes>produits",
      "1:commandes>ventes",
    ]);
    expect([...route.anchors]).toEqual(["api|commandes"]);
    expect(route.lit.has("db|produits")).toBe(true);
    expect(route.lit.has("web|catalogue")).toBe(false);

    const table = focusWires(a, { kind: "table", card: "db", name: "produits" }, false);
    expect(table.wires.map((w) => `${w.from}>${w.to}`).sort()).toEqual([
      "catalogue>produits",
      "commandes>produits",
    ]);

    const group = focusWires(a, { kind: "group", card: "db", group: "ventes" }, false);
    expect(group.wires.map((w) => `${w.from}>${w.to}`).sort()).toEqual([
      "catalogue>ventes",
      "commandes>ventes",
    ]);

    const screen = focusWires(a, { kind: "screen", card: "web", name: "Catalogue" }, false);
    expect(screen.wires.map((w) => `${w.from}>${w.to}`)).toEqual(["catalogue>catalogue"]);

    expect(focusWires(a, { kind: "link", index: 1 }, false).wires).toHaveLength(4);
  });

  it("donne à chaque fil d'un lien sa propre voie", () => {
    const a = sample();
    const ws = linkWires(a, 1);
    const lanes = wireLanes(a, ws);
    const values = ws.map((w) => lanes.get(wireKey(w))!);
    expect(new Set(values).size).toBe(ws.length);
    expect(Math.min(...values)).toBeCloseTo(0.15);
    expect(Math.max(...values)).toBeCloseTo(0.85);
    expect(wireLanes(a, ws.slice(0, 1)).get(wireKey(ws[0]!))).toBe(0.5);
  });

  it("pose les étapes d'un scénario sur les liens et les fils", () => {
    const a = sample();
    const steps = placeSteps(a, a.sequences![0]!);
    expect(
      steps.map((s) => [s.n, s.link, s.wire && `${s.wire.from}>${s.wire.to}`, s.back]),
    ).toEqual([
      [1, 0, "commandes>commandes", false],
      [2, 0, null, true],
      [3, 1, null, false],
    ]);
  });

  it("filtre un groupe par la recherche", () => {
    const [, ventes] = groupViews(sample().services[2]!).reverse();
    const hit = filterGroup(ventes!, "client_id");
    expect(hit.tables.map((t) => t.name)).toEqual(["commandes"]);
    expect(filterGroup(ventes!, "zzz").hits).toBe(0);
    expect(filterGroup(ventes!, "ventes").tables).toHaveLength(2);
  });

  it("dispose les tables en grille avec leurs clés étrangères", () => {
    const db = sample().services[2]!;
    const { boxes, height, links } = erdLayout(db.tables!, 2);
    expect(boxes.map((b) => [b.table.name, b.x, b.y])).toEqual([
      ["commandes", 8, 8],
      ["clients", 144, 8],
      ["produits", 8, 8 + boxes[0]!.h + 18],
    ]);
    expect(height).toBeGreaterThan(boxes[2]!.y + boxes[2]!.h);
    expect(links).toEqual([{ d: "M 132 49 H 138 V 18 H 144", from: "commandes", to: "clients" }]);
  });

  it("renomme et retire un groupe partout", () => {
    const a = renameGroup(sample(), "api", "commandes", "ventes-api");
    expect(a.services[1]!.routes!.filter((r) => r.group === "ventes-api")).toHaveLength(2);
    expect(a.sequences![0]!.steps[0]!.to_group).toBe("ventes-api");
    const b = removeGroup(sample(), "db", "ventes");
    expect(b.services[2]!.groups!.map((g) => g.id)).toEqual(["produits"]);
    expect(b.services[2]!.tables!.find((t) => t.name === "clients")!.group).toBe("");
    expect(b.links[1]!.deps).toEqual([]);
  });
});
