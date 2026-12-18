import { describe, expect, it } from "vitest";
import type { Box } from "./archi";
import {
  SegmentIndex,
  anchorToward,
  crossesAny,
  insertWaypoint,
  orthoPoints,
  pointAlong,
  polylinePath,
  routeOf,
  routeOrtho,
  simplify,
  snap,
  type Point,
} from "./archiRoute";

const box = (x: number, y: number, w = 200, h = 80): Box => ({ x, y, w, h });

/** Le tracé ne traverse l'intérieur d'aucun rectangle. */
const clear = (points: Point[], boxes: Box[]) =>
  points.slice(1).every((q, i) => {
    const p = points[i]!;
    return boxes.every((b) => {
      if (Math.abs(p.y - q.y) < 0.5) {
        const [x1, x2] = [Math.min(p.x, q.x), Math.max(p.x, q.x)];
        return !(p.y > b.y && p.y < b.y + b.h && x1 < b.x + b.w && x2 > b.x);
      }
      const [y1, y2] = [Math.min(p.y, q.y), Math.max(p.y, q.y)];
      return !(p.x > b.x && p.x < b.x + b.w && y1 < b.y + b.h && y2 > b.y);
    });
  });

const orthogonal = (points: Point[]) =>
  points.slice(1).every((q, i) => q.x === points[i]!.x || q.y === points[i]!.y);

describe("routeOf", () => {
  it("auto par défaut, angles droits avec des points de passage, sinon le choix", () => {
    expect(routeOf({})).toBe("auto");
    expect(routeOf({ waypoints: [{ x: 1, y: 2 }] })).toBe("angles");
    expect(routeOf({ route: "courbe", waypoints: [{ x: 1, y: 2 }] })).toBe("courbe");
    expect(routeOf({ route: "inconnu" })).toBe("auto");
  });
});

describe("snap", () => {
  it("aimante sur la grille", () => {
    expect(snap({ x: 17, y: 4 })).toEqual({ x: 22, y: 0 });
  });
});

describe("anchorToward", () => {
  it("sort par le bord tourné vers le point, à sa hauteur", () => {
    expect(anchorToward(box(0, 0), { x: 400, y: 30 })).toEqual({ x: 200, y: 30, side: "right" });
    expect(anchorToward(box(0, 0), { x: -50, y: 500 })).toMatchObject({ y: 80, side: "bottom" });
    // Hauteur bornée par la marge du coin.
    expect(anchorToward(box(0, 0), { x: 400, y: -300 }).side).toBe("top");
    expect(anchorToward(box(0, 0), { x: 400, y: -10 })).toMatchObject({ side: "right", y: 14 });
  });
});

describe("simplify", () => {
  it("retire doublons et points alignés", () => {
    expect(
      simplify([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 10 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
    ]);
  });
});

describe("orthoPoints", () => {
  it("relie à angles droits en passant par chaque point", () => {
    const pts = orthoPoints({ x: 0, y: 0, side: "right" }, [{ x: 100, y: 200 }], {
      x: 300,
      y: 100,
      side: "left",
    });
    expect(orthogonal(pts)).toBe(true);
    expect(pts).toContainEqual({ x: 100, y: 200 });
    // Sort à l'horizontale, entre à l'horizontale.
    expect(pts[1]!.y).toBe(0);
    expect(pts[pts.length - 2]!.y).toBe(100);
  });

  it("sans point de passage : un coude en Z", () => {
    expect(orthoPoints({ x: 0, y: 0, side: "right" }, [], { x: 100, y: 50, side: "left" })).toEqual(
      [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 50 },
        { x: 100, y: 50 },
      ],
    );
  });
});

describe("polylinePath / pointAlong", () => {
  it("arrondit les coins", () => {
    const d = polylinePath([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);
    expect(d).toContain("Q 100 0");
    expect(
      polylinePath(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        0,
      ),
    ).toBe("M 0 0 L 10 0");
  });

  it("milieu d'une ligne brisée", () => {
    expect(
      pointAlong([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ]),
    ).toEqual({ x: 100, y: 0 });
  });
});

describe("insertWaypoint", () => {
  it("insère dans le segment le plus proche", () => {
    const from = { x: 0, y: 0 };
    const to = { x: 300, y: 0 };
    const wps = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ];
    expect(insertWaypoint(from, wps, to, { x: 150, y: 110 })).toEqual([
      { x: 100, y: 100 },
      { x: 150, y: 110 },
      { x: 200, y: 100 },
    ]);
    expect(insertWaypoint(from, [], to, { x: 150, y: 5 })).toEqual([{ x: 150, y: 5 }]);
  });
});

describe("routeOrtho", () => {
  it("contourne une carte posée entre les deux", () => {
    const a = box(0, 0);
    const b = box(600, 0);
    const wall = box(300, -100, 120, 280);
    const pts = routeOrtho({ x: 200, y: 40, side: "right" }, { x: 600, y: 40, side: "left" }, [
      a,
      b,
      wall,
    ])!;
    expect(pts).not.toBeNull();
    expect(orthogonal(pts)).toBe(true);
    expect(clear(pts, [a, b, wall])).toBe(true);
    expect(pts[0]).toEqual({ x: 200, y: 40 });
    expect(pts[pts.length - 1]).toEqual({ x: 600, y: 40 });
  });

  it("trait droit quand rien ne gêne", () => {
    const pts = routeOrtho({ x: 200, y: 40, side: "right" }, { x: 600, y: 40, side: "left" }, [
      box(0, 0),
      box(600, 0),
    ]);
    expect(pts).toEqual([
      { x: 200, y: 40 },
      { x: 600, y: 40 },
    ]);
  });

  it("évite un tronçon déjà pris quand un couloir parallèle existe", () => {
    const boxes = [box(0, 0), box(600, 0), box(300, -40, 100, 400), box(0, 400), box(600, 400)];
    const used = new SegmentIndex();
    const first = routeOrtho(
      { x: 100, y: 80, side: "bottom" },
      { x: 700, y: 80, side: "bottom" },
      boxes,
      used,
    )!;
    used.add(first);
    const second = routeOrtho(
      { x: 120, y: 80, side: "bottom" },
      { x: 720, y: 80, side: "bottom" },
      boxes,
      used,
    )!;
    expect(clear(second, boxes)).toBe(true);
    const shared = second.slice(1).reduce((s, q, i) => s + used.overlap(second[i]!, q), 0);
    const total = second
      .slice(1)
      .reduce((s, q, i) => s + Math.abs(q.x - second[i]!.x) + Math.abs(q.y - second[i]!.y), 0);
    expect(shared).toBeLessThan(total / 2);
  });

  it("reste rapide sur un grand schéma", () => {
    const boxes: Box[] = [];
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++) boxes.push(box(i * 320, j * 200, 220, 120));
    const used = new SegmentIndex();
    const t0 = performance.now();
    for (let k = 0; k < 40; k++) {
      const a = boxes[k % boxes.length]!;
      const b = boxes[(k * 7 + 5) % boxes.length]!;
      const pts = routeOrtho(
        anchorToward(a, { x: b.x + b.w / 2, y: b.y + b.h / 2 }),
        anchorToward(b, { x: a.x + a.w / 2, y: a.y + a.h / 2 }),
        boxes,
        used,
      );
      if (pts) used.add(pts);
    }
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe("crossesAny", () => {
  it("repère un tronçon qui traverse une carte", () => {
    const wall = box(100, -50, 50, 100);
    expect(
      crossesAny(
        [
          { x: 0, y: 0 },
          { x: 300, y: 0 },
        ],
        [wall],
      ),
    ).toBe(true);
    expect(
      crossesAny(
        [
          { x: 0, y: 100 },
          { x: 300, y: 100 },
        ],
        [wall],
      ),
    ).toBe(false);
  });
});
