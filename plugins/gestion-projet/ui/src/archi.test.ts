import { describe, expect, it } from "vitest";
import type { ArchiService, ArchiTemplate, Architecture } from "./domain";
import {
  CARD_W,
  addEntry,
  archiId,
  buildTree,
  compareTree,
  flattenTree,
  kindForTechno,
  layoutIfNeeded,
  lines,
  newCard,
  patternRegex,
  removeNode,
  removeService,
  renameNode,
  setRole,
  takenIds,
  templatesFor,
  edgeAnchors,
} from "./archi";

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

const arch: Architecture = {
  version: 2,
  services: [card("db", "database"), card("web", "frontend"), card("api", "backend")],
  links: [
    { from: "web", to: "api", label: "REST" },
    { from: "api", to: "db", label: "SQL" },
  ],
  zones: [{ id: "cloud", name: "Cloud", x: 0, y: 0, w: 10, h: 10 }],
  notes: [{ id: "n1", text: "x", x: 0, y: 0 }],
  rules: [],
};

describe("cartes", () => {
  it("range en colonnes une architecture sans positions", () => {
    const placed = layoutIfNeeded(arch);
    const x = (id: string) => placed.services.find((s) => s.id === id)!.x;
    expect(x("web")).toBe(0);
    expect(x("api")).toBeGreaterThan(CARD_W);
    expect(x("db")).toBeGreaterThan(x("api"));
    // Déjà placée : inchangée.
    expect(layoutIfNeeded(placed)).toBe(placed);
  });

  it("crée une carte à un identifiant libre", () => {
    const c = newCard(arch, { name: "Cloud", techno: "aws" }, { x: 10.4, y: 3.6 });
    expect(c.id).toBe("cloud-2");
    expect([c.x, c.y]).toEqual([10, 4]);
    expect(takenIds(arch)).toContain("n1");
    expect(archiId("Base clients", [], "x")).toBe("base-clients");
  });

  it("retire une carte et ses liens", () => {
    const a = removeService(arch, "api");
    expect(a.services.map((s) => s.id)).toEqual(["db", "web"]);
    expect(a.links).toEqual([]);
  });

  it("propose une nature et des modèles selon la techno", () => {
    expect(kindForTechno("react", "front")).toBe("frontend");
    expect(kindForTechno("redis", "database")).toBe("cache");
    expect(kindForTechno("apachekafka", "messaging")).toBe("queue");
    const t = (id: string, technos: string[]): ArchiTemplate => ({
      id,
      name: id,
      scope: "service",
      description: "",
      technos,
      kind: "backend",
      tree: [],
      rules: [],
      conventions: [],
      services: [],
      links: [],
      zones: [],
    });
    const nest = card("api", "backend", { techno: "nestjs" });
    expect(
      templatesFor(nest, [t("nestjs", ["nestjs"]), t("django", ["django"])]).map((x) => x.id),
    ).toEqual(["nestjs"]);
  });
});

describe("arborescence cible", () => {
  const tree = [
    { path: "src/", role: "Code" },
    { path: "src/<domaine>/dto/", role: "DTO" },
    { path: "src/<domaine>/<domaine>.controller.ts", role: "Routes" },
    { path: "src/main.ts", role: "" },
    { path: "test/", role: "e2e" },
  ];

  it("déduit les dossiers intermédiaires", () => {
    const flat = flattenTree(buildTree(tree));
    expect(flat.map((n) => `${"  ".repeat(n.depth)}${n.name}${n.dir ? "/" : ""}`)).toEqual([
      "src/",
      "  <domaine>/",
      "    dto/",
      "    <domaine>.controller.ts",
      "  main.ts",
      "test/",
    ]);
    const domaine = flat[1]!;
    expect(domaine.explicit).toBe(false);
    expect(domaine.path).toBe("src/<domaine>/");
  });

  it("édite par chemins", () => {
    expect(addEntry(tree, "src/")).toBe(tree);
    expect(addEntry(tree, "/docs/").at(-1)).toEqual({ path: "docs/", role: "" });
    expect(setRole(tree, "src/<domaine>/", "Un dossier par domaine").at(-1)).toEqual({
      path: "src/<domaine>/",
      role: "Un dossier par domaine",
    });
    expect(removeNode(tree, "src/").map((e) => e.path)).toEqual(["test/"]);
    const renamed = renameNode(tree, "src/<domaine>/", "<module>");
    expect(renamed.map((e) => e.path)).toEqual([
      "src/",
      "src/<module>/dto/",
      "src/<module>/<domaine>.controller.ts",
      "src/main.ts",
      "test/",
    ]);
    expect(renameNode(tree, "src/main.ts", "index.ts")[3]!.path).toBe("src/index.ts");
  });

  it("traduit les motifs", () => {
    expect(patternRegex("src/<domaine>/dto/").test("src/users/dto")).toBe(true);
    expect(patternRegex("src/<domaine>/dto/").test("src/dto")).toBe(false);
    expect(patternRegex("src/**/controllers/").test("src/controllers")).toBe(true);
    expect(patternRegex("src/**/controllers/").test("src/a/b/controllers")).toBe(true);
    expect(patternRegex("src/<d>/*.dto.ts").test("src/users/create-user.dto.ts")).toBe(true);
    expect(patternRegex("src/main.ts").test("src/mainxts")).toBe(false);
  });

  it("compare au dépôt", () => {
    const real = [
      "src/",
      "src/main.ts",
      "src/users/",
      "src/users/users.controller.ts",
      "src/utils/",
      "src/utils/date.ts",
      "src/users/helpers/",
      ".github/",
      "docs/",
    ];
    const c = compareTree(tree, real);
    expect(c.status.get("src/")!.status).toBe("present");
    expect(c.status.get("src/<domaine>/")!.matches).toEqual(["src/users/", "src/utils/"]);
    expect(c.status.get("src/<domaine>/dto/")!.status).toBe("missing");
    expect(c.status.get("src/<domaine>/<domaine>.controller.ts")!.status).toBe("present");
    expect(c.status.get("test/")!.status).toBe("missing");
    expect([c.present, c.missing]).toEqual([3, 2]);
    // `src/utils/` peut être un domaine ; `helpers/` n'est pas prévu dans un domaine, ni `docs/`
    // à la racine ; les dossiers cachés et le contenu d'un dossier non détaillé (`test/`) ne
    // sont pas signalés.
    expect(c.extras).toEqual(["src/users/helpers/", "docs/"]);
  });
});

it("découpe les lignes", () => {
  expect(lines(" a \n\n b")).toEqual(["a", "b"]);
});

describe("accroche des liens entre cartes", () => {
  it("relie deux cartes face à face par un trait droit, sur la hauteur qu'elles partagent", () => {
    // Carte haute à gauche (liste de routes), petite carte à droite en face de son bas.
    const { from, to } = edgeAnchors(
      { x: 0, y: 0, w: 200, h: 400 },
      { x: 400, y: 300, w: 200, h: 80 },
    );
    expect(from).toEqual({ x: 200, y: 340, side: "right" });
    expect(to).toEqual({ x: 400, y: 340, side: "left" });
  });

  it("part du bord tourné vers l'autre carte, au plus près d'elle", () => {
    // Carte en dessous et un peu à gauche : par le bas, pas par le flanc.
    const { from, to } = edgeAnchors(
      { x: 300, y: 0, w: 200, h: 100 },
      { x: 0, y: 400, w: 200, h: 100 },
    );
    expect(from).toEqual({ x: 318, y: 100, side: "bottom" });
    expect(to).toEqual({ x: 182, y: 400, side: "top" });
    // Une carte haute qui pointe vers une carte au-dessus d'elle, à droite : le flanc, en haut.
    const tall = edgeAnchors({ x: 0, y: 0, w: 200, h: 600 }, { x: 500, y: -300, w: 200, h: 100 });
    expect(tall.from).toEqual({ x: 200, y: 18, side: "right" });
    expect(tall.to.side).toBe("left");
  });
});
