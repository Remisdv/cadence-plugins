/**
 * Arêtes du canvas : le lien entre deux cartes (un trait, étiquette à la couleur de sa nature),
 * et le fil de groupe à groupe (à angles droits, dans sa propre voie, à la couleur du groupe
 * d'en face). Les étapes d'un scénario s'y posent en pastilles numérotées.
 */
import {
  createContext,
  useContext,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  Position,
  useInternalNode,
  useReactFlow,
  type Edge,
  type InternalNode,
  type EdgeProps,
} from "@xyflow/react";
import { cn } from "@cadence/ui";
import { edgeAnchors, type Box, type Side } from "../../archi";
import type { PlacedStep } from "../../archiSchemas";
import {
  anchorToward,
  bendsOf,
  crossesAny,
  curvePath,
  insertWaypoint,
  orthoPoints,
  pointAlong,
  polylinePath,
  routeOrtho,
  snap,
  type LinkRoute,
  type Point,
} from "../../archiRoute";

/** Cartes et notes du canvas : les fils de groupe à groupe les contournent. */
export const ObstaclesContext = createContext<Box[]>([]);

const POSITION: Record<Side, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

const boxOf = (n: InternalNode): Box | null =>
  n.measured.width && n.measured.height
    ? {
        x: n.internals.positionAbsolute.x,
        y: n.internals.positionAbsolute.y,
        w: n.measured.width,
        h: n.measured.height,
      }
    : null;

export interface StepBadge {
  n: number;
  label: string;
  back: boolean;
  gap: boolean;
}

export type LinkEdgeData = {
  label: string;
  color: string;
  dashed: boolean;
  /** 1 : normal ; moins : estompé (focus ailleurs, ou fils détaillés affichés). */
  opacity: number;
  steps: StepBadge[];
  gap: string | null;
  onHover: (on: boolean) => void;
  /** Tracé effectif (`routeOf`). */
  route: LinkRoute;
  waypoints: Point[];
  /** Tracé automatique calculé par le canvas (accroches comprises), pour `route: "auto"`. */
  auto: Point[] | null;
  /** Enregistre les points de passage (et le tracé) après un glissement ou un double-clic. */
  onWaypoints: (waypoints: Point[], route: LinkRoute) => void;
  /** Sélectionne le lien (clic sur son étiquette). */
  onSelect: () => void;
};
export type WireEdgeData = {
  color: string;
  /** Fraction de l'écart horizontal où passe la verticale du fil. */
  lane: number;
  dashed: boolean;
  steps: StepBadge[];
};

export const badgesOf = (steps: PlacedStep[]): StepBadge[] =>
  steps.map((s) => ({ n: s.n, label: s.label, back: s.back, gap: s.status === "manque" }));

function Badges({ steps, x, y }: { steps: StepBadge[]; x: number; y: number }) {
  if (!steps.length) return null;
  return (
    <div
      className="nodrag nopan pointer-events-auto absolute flex gap-0.5"
      style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
    >
      {steps.map((s) => (
        <span
          key={s.n}
          title={`${s.n}. ${s.label}${s.back ? " (réponse)" : ""}`}
          className={cn(
            "flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-bg px-1 text-[10.5px] font-bold text-bg",
            s.gap ? "bg-amber" : s.back ? "bg-tx3" : "bg-tx",
          )}
        >
          {s.n}
        </span>
      ))}
    </div>
  );
}

/**
 * Lien entre deux cartes. Tracé automatique (par défaut) : à angles droits, il contourne les
 * cartes et évite les autres liens (calculé par le canvas). Sinon il passe par ses points de
 * passage, à angles droits, en courbe ou en segments droits, et s'accroche au bord de chaque carte
 * tourné vers le premier (ou le dernier) point.
 *
 * Lien sélectionné : une poignée par point de passage (glisser pour déplacer, double-clic pour
 * retirer) et un « + » au milieu de chaque tronçon (glisser pour en ajouter un). Un double-clic
 * sur le lien ajoute un point à cet endroit. Toucher au tracé automatique le fige en angles droits.
 */
export function LinkEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX: tx0,
  targetY: ty0,
  sourcePosition,
  targetPosition,
  selected,
  markerEnd,
  data,
}: EdgeProps<Edge<LinkEdgeData>>) {
  const rf = useReactFlow();
  const a = useInternalNode(source);
  const b = useInternalNode(target);
  const boxA = a && boxOf(a);
  const boxB = b && boxOf(b);
  const d = data!;
  // Points de passage pendant un glissement (enregistrés au relâchement).
  const [live, setLive] = useState<Point[] | null>(null);
  const liveRef = useRef<Point[] | null>(null);
  const manualRoute: LinkRoute = d.route === "auto" ? "angles" : d.route;
  const route = live ? manualRoute : d.route;
  const waypoints = live ?? d.waypoints;

  let path: string;
  let points: Point[];
  let label: Point | null = null;
  if (route === "auto" && d.auto && d.auto.length >= 2) {
    points = d.auto;
    path = polylinePath(points);
  } else if (boxA && boxB && source !== target) {
    const facing = edgeAnchors(boxA, boxB);
    const from = waypoints.length ? anchorToward(boxA, waypoints[0]!) : facing.from;
    const to = waypoints.length ? anchorToward(boxB, waypoints[waypoints.length - 1]!) : facing.to;
    if (route === "courbe") {
      points = [from, ...waypoints, to];
      if (waypoints.length) path = curvePath(from, waypoints, to);
      else {
        const [p, lx, ly] = getBezierPath({
          sourceX: from.x,
          sourceY: from.y,
          sourcePosition: POSITION[from.side],
          targetX: to.x,
          targetY: to.y,
          targetPosition: POSITION[to.side],
        });
        path = p;
        label = { x: lx, y: ly };
      }
    } else if (route === "droit") {
      points = [from, ...waypoints, to];
      path = polylinePath(points, 0);
    } else {
      points = orthoPoints(from, waypoints, to);
      path = polylinePath(points);
    }
  } else {
    const [p, lx, ly] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX: tx0,
      targetY: ty0,
      targetPosition,
    });
    path = p;
    points = [
      { x: sourceX, y: sourceY },
      { x: tx0, y: ty0 },
    ];
    label = { x: lx, y: ly };
  }
  const mid = label ?? pointAlong(points, 0.5);
  const badgeAt = pointAlong(points, 0.75);
  const color = selected ? "var(--color-clay)" : d.color;

  // Points qu'on déplace : ceux posés à la main, ou les coudes du tracé automatique.
  const controls = route === "auto" && !live ? bendsOf(points) : waypoints;
  const ends = { from: points[0]!, to: points[points.length - 1]! };
  const flowAt = (e: { clientX: number; clientY: number }) =>
    snap(rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }));

  const drag = (e: ReactPointerEvent, init: Point[], index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget as Element;
    el.setPointerCapture(e.pointerId);
    liveRef.current = init;
    setLive(init);
    let moved = false;
    const move = (ev: PointerEvent) => {
      const next = [...(liveRef.current ?? init)];
      next[index] = flowAt(ev);
      moved = true;
      liveRef.current = next;
      setLive(next);
    };
    const up = () => {
      el.removeEventListener("pointermove", move as EventListener);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      const next = liveRef.current;
      liveRef.current = null;
      setLive(null);
      if (next && moved) d.onWaypoints(next, manualRoute);
    };
    el.addEventListener("pointermove", move as EventListener);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const remove = (e: ReactMouseEvent, index: number) => {
    e.stopPropagation();
    d.onWaypoints(
      controls.filter((_, i) => i !== index),
      manualRoute,
    );
  };
  const addAt = (e: ReactMouseEvent) => {
    e.stopPropagation();
    d.onWaypoints(insertWaypoint(ends.from, controls, ends.to, flowAt(e)), manualRoute);
  };
  // « + » sur chaque tronçon assez long du tracé (au tiers : le milieu porte souvent l'étiquette).
  const inserts = selected
    ? points
        .slice(1)
        .map((q, i) => ({ a: points[i]!, b: q }))
        .filter(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y) > 44)
        .map(({ a, b }) => ({ x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }))
    : [];

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={0}
        style={{
          stroke: color,
          strokeWidth: selected ? 2.6 : 2,
          strokeDasharray: d.dashed ? "6 4" : undefined,
          opacity: d.opacity,
          transition: "opacity 120ms",
        }}
      />
      {/* Zone de clic élargie : sélection (React Flow) et double-clic pour un point de passage. */}
      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        className="react-flow__edge-interaction"
        onDoubleClick={addAt}
      />
      {/* Poignées dans le SVG du lien : au-dessus du tracé et de sa zone de clic. */}
      {selected &&
        inserts.map((p, i) => (
          <g
            key={`+${i}`}
            className="nodrag nopan cursor-copy"
            onPointerDown={(e) => {
              const next = insertWaypoint(ends.from, controls, ends.to, p);
              drag(e, next, next.indexOf(p));
            }}
          >
            <title>Glisser pour ajouter un point de passage</title>
            <circle
              cx={p.x}
              cy={p.y}
              r={7}
              fill="var(--color-panel)"
              stroke="var(--color-clay)"
              strokeWidth={1.5}
            />
            <path
              d={`M ${p.x - 3.5} ${p.y} H ${p.x + 3.5} M ${p.x} ${p.y - 3.5} V ${p.y + 3.5}`}
              stroke="var(--color-clay)"
              strokeWidth={1.6}
              strokeLinecap="round"
            />
          </g>
        ))}
      {selected &&
        controls.map((p, i) => (
          <rect
            key={`w${i}`}
            x={p.x - 6}
            y={p.y - 6}
            width={12}
            height={12}
            rx={3}
            className="nodrag nopan cursor-move"
            fill={live ? "var(--color-clay)" : "var(--color-panel)"}
            stroke="var(--color-clay)"
            strokeWidth={2}
            onPointerDown={(e) => drag(e, [...controls], i)}
            onDoubleClick={(e) => remove(e, i)}
          >
            <title>Point de passage : glisser pour le déplacer, double-clic pour le retirer</title>
          </rect>
        ))}
      <EdgeLabelRenderer>
        {(d.label || d.gap) && (
          <div
            className="nodrag nopan pointer-events-auto absolute cursor-pointer rounded-[6px] border px-1.5 py-0.5 text-[10.5px] leading-[1.25] font-semibold whitespace-nowrap"
            style={{
              transform: `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px)`,
              color: selected ? "var(--color-bg)" : d.color,
              background: selected ? "var(--color-clay)" : "var(--color-panel)",
              borderColor: color,
              opacity: Math.max(d.opacity, 0.35),
            }}
            onMouseEnter={() => d.onHover(true)}
            onMouseLeave={() => d.onHover(false)}
            onClick={(e) => {
              e.stopPropagation();
              d.onSelect();
            }}
            onDoubleClick={addAt}
            role="button"
            title="Sélectionner le lien"
          >
            {d.label}
            {d.gap && <span className="ml-1 font-normal text-amber">{d.gap}</span>}
          </div>
        )}
        <Badges steps={d.steps} x={badgeAt.x} y={badgeAt.y} />
      </EdgeLabelRenderer>
    </>
  );
}

export function WireEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<Edge<WireEdgeData>>) {
  const d = data!;
  const obstacles = useContext(ObstaclesContext);
  const midX = sourceX + (targetX - sourceX) * d.lane;
  // Le fil garde sa voie tant qu'elle ne traverse aucune carte ; sinon il la contourne.
  const simple: Point[] = [
    { x: sourceX, y: sourceY },
    { x: midX, y: sourceY },
    { x: midX, y: targetY },
    { x: targetX, y: targetY },
  ];
  const detour =
    sourcePosition === targetPosition || crossesAny(simple, obstacles)
      ? routeOrtho(
          { x: sourceX, y: sourceY, side: sourcePosition as Side },
          { x: targetX, y: targetY, side: targetPosition as Side },
          obstacles,
        )
      : null;
  const [path] = detour
    ? [polylinePath(detour, 7)]
    : getSmoothStepPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
        borderRadius: 7,
        centerX: midX,
      });
  const badge = detour ? pointAlong(detour, 0.5) : { x: midX, y: (sourceY + targetY) / 2 };
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{ stroke: d.color, strokeWidth: 2, strokeDasharray: d.dashed ? "5 4" : undefined }}
      />
      <EdgeLabelRenderer>
        <Badges steps={d.steps} x={badge.x} y={badge.y} />
      </EdgeLabelRenderer>
    </>
  );
}

export const edgeTypes = { archiLink: LinkEdge, archiWire: WireEdge };
