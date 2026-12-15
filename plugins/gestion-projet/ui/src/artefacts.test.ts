import { describe, expect, it } from "vitest";
import {
  countByKind,
  defaultMode,
  filterArtefacts,
  groupByService,
  htmlTitle,
  importContext,
  isClaudeUrl,
  nameFromFile,
  pageLabel,
  withScreen,
  type Artefact,
} from "./artefacts";
import type { ArchiService } from "./domain";

const artefact = (id: string, over: Partial<Artefact> = {}): Artefact => ({
  id,
  name: id,
  kind: "doc",
  entry: "index.html",
  pages: ["index.html"],
  path: `artefacts/${id}`,
  files: 1,
  size: 10,
  status: "imported",
  added_on: "2026-12-01",
  ...over,
});

const service = (id: string, name: string): ArchiService => ({
  id,
  name,
  kind: "backend",
  tech: "",
  path: id,
  description: "",
  tree: [],
  rules: [],
  conventions: [],
  x: 0,
  y: 0,
});

describe("artefacts", () => {
  const list = [
    artefact("etude", {
      kind: "etude",
      service: "api",
      name: "Étude des files",
      description: "Kafka",
    }),
    artefact("guide", { name: "Guide" }),
    artefact("front-1", { kind: "design", service: "web" }),
    artefact("front-2", { kind: "design", service: "web" }),
    artefact("vieux", { kind: "design", service: "supprime" }),
  ];
  const services = [service("web", "Front-end"), service("api", "API")];

  it("range par service, dans l'ordre de l'architecture (N designs pour N services)", () => {
    const groups = groupByService(list, services);
    expect(groups.map((g) => [g.id, g.label, g.items.map((a) => a.id)])).toEqual([
      ["", "Tout le projet", ["guide"]],
      ["web", "Front-end", ["front-1", "front-2"]],
      ["api", "API", ["etude"]],
      ["supprime", "supprime (absent de l'architecture)", ["vieux"]],
    ]);
  });

  it("filtre par catégorie, service et recherche sans accents", () => {
    const f = (kind: "all" | "design" | "etude", service: string, query = "") =>
      filterArtefacts(list, { kind, service, query }).map((a) => a.id);
    expect(f("design", "all")).toEqual(["front-1", "front-2", "vieux"]);
    expect(f("all", "")).toEqual(["guide"]);
    expect(f("all", "web")).toEqual(["front-1", "front-2"]);
    expect(f("all", "all", "etude")).toEqual(["etude"]);
    expect(f("all", "all", "KAFKA")).toEqual(["etude"]);
    expect(countByKind(list)).toEqual({ all: 5, etude: 1, doc: 1, design: 3 });
  });

  it("propose un nom et lit les pages", () => {
    expect(htmlTitle("<html><head><title> Étude &amp; cadrage </title></head></html>")).toBe(
      "Étude & cadrage",
    );
    expect(htmlTitle("<body><h1>Écrans <em>V2</em></h1></body>")).toBe("Écrans V2");
    expect(htmlTitle("<p>rien</p>")).toBe("");
    expect(nameFromFile("C:\\exports\\etude-kafka_v2.html")).toBe("etude kafka v2");
    expect(nameFromFile("Maquettes.zip")).toBe("Maquettes");
    expect(pageLabel("project/V2-Chat.dc.html")).toBe("V2-Chat");
    expect(defaultMode("design")).toBe("plan");
    expect(defaultMode("etude")).toBe("page");
  });

  it("n'importe par l'IA qu'avec un lien claude.ai", () => {
    expect(isClaudeUrl("https://claude.ai/public/artifacts/abc")).toBe(true);
    expect(isClaudeUrl("https://example.com/x")).toBe(false);
    expect(importContext("me/app", { id: "guide", name: "Guide", source: null })).toBeNull();
    expect(
      importContext("me/app", { id: "guide", name: "Guide", source: "https://claude.ai/x" }),
    ).toEqual({
      type: "artefact",
      repo: "me/app",
      artefact: "guide",
      url: "https://claude.ai/x",
      name: "Guide",
    });
  });
});

describe("maquette ouverte sur un écran", () => {
  it("pose l'écran demandé avant les scripts de la page", () => {
    expect(withScreen("<html><head><title>A</title></head></html>", "ec-panier")).toBe(
      '<html><head><script>window.CADENCE_SCREEN="ec-panier";</script><title>A</title></head></html>',
    );
    expect(withScreen("<div>x</div>", "a</script>")).toBe(
      '<script>window.CADENCE_SCREEN="a\\u003c/script>";</script><div>x</div>',
    );
    expect(withScreen("<p>x</p>", null)).toBe("<p>x</p>");
    expect(withScreen("<!doctype html><html lang=fr><body>x</body></html>", "a")).toBe(
      '<!doctype html><html lang=fr><script>window.CADENCE_SCREEN="a";</script><body>x</body></html>',
    );
    expect(withScreen("<!DOCTYPE html><body>x</body>", "a")).toBe(
      '<!DOCTYPE html><script>window.CADENCE_SCREEN="a";</script><body>x</body>',
    );
    // Un <header> n'est pas l'en-tête du document.
    expect(withScreen("<body><header>T</header></body>", "a")).toBe(
      '<script>window.CADENCE_SCREEN="a";</script><body><header>T</header></body>',
    );
  });
});
