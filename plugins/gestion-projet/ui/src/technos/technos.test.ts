import { describe, expect, it } from "vitest";
import { TECHNOS } from "./logos.generated";
import { TECHNO_CATEGORIES } from "./categories";

describe("catalogue de technos", () => {
  it("contient au moins 350 entrées", () => {
    expect(TECHNOS.length).toBeGreaterThanOrEqual(350);
  });

  it("a des identifiants uniques au bon format", () => {
    const ids = TECHNOS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
  });

  it("range chaque techno dans une catégorie connue, chaque catégorie étant peuplée", () => {
    const known = new Set(TECHNO_CATEGORIES.map((c) => c.id));
    expect(known.size).toBe(TECHNO_CATEGORIES.length);
    for (const t of TECHNOS) expect(known.has(t.category), t.id).toBe(true);
    for (const c of known)
      expect(
        TECHNOS.some((t) => t.category === c),
        c,
      ).toBe(true);
  });

  it("a des noms et des couleurs valides", () => {
    for (const t of TECHNOS) {
      expect(t.name.trim(), t.id).not.toBe("");
      expect(t.color, t.id).toMatch(/^#[0-9a-f]{6}$/i);
      if (t.aliases) for (const a of t.aliases) expect(a.trim(), t.id).not.toBe("");
    }
  });

  it("a des logos SVG bien formés", () => {
    for (const t of TECHNOS) {
      if (!t.svg) continue;
      expect(t.svg.startsWith("<svg"), t.id).toBe(true);
      expect(t.svg, t.id).toContain("viewBox");
      expect(t.svg.endsWith("</svg>"), t.id).toBe(true);
      expect(t.svg, t.id).not.toMatch(/<style|<script|\son[a-z]+=/i);
    }
  });

  it("donne un logo à au moins 95 % des entrées", () => {
    const withLogo = TECHNOS.filter((t) => t.svg !== "").length;
    expect(withLogo / TECHNOS.length).toBeGreaterThanOrEqual(0.95);
  });

  it("reste sous 1,5 Mo", () => {
    const bytes = new TextEncoder().encode(JSON.stringify(TECHNOS)).length;
    expect(bytes).toBeLessThan(1.5 * 1024 * 1024);
  });
});
