/**
 * Arêtes du canvas : le lien entre deux cartes (un trait, étiquette à la couleur de sa nature),
 * et le fil de groupe à groupe (à angles droits, dans sa propre voie, à la couleur du groupe
 * d'en face). Les étapes d'un scénario s'y posent en pastilles numérotées.
 */
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  Position,
  useInternalNode,
  type Edge,
  type InternalNode,
  type EdgeProps,
} from "@xyflow/react";
import { cn } from "@cadence/ui";
import { edgeAnchors, type Box, type Side } from "../../archi";
import type { PlacedStep } from "../../archiSchemas";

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
 * Lien entre deux cartes : il s'accroche au bord de chaque carte tourné vers l'autre, d'après leur
 * taille mesurée (`edgeAnchors`), plutôt qu'au milieu fixe d'un côté.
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
  const a = useInternalNode(source);
  const b = useInternalNode(target);
  const boxA = a && boxOf(a);
  const boxB = b && boxOf(b);
  const at = boxA && boxB && source !== target ? edgeAnchors(boxA, boxB) : null;
  const targetX = at ? at.to.x : tx0;
  const targetY = at ? at.to.y : ty0;
  const [path, lx, ly] = getBezierPath({
    sourceX: at ? at.from.x : sourceX,
    sourceY: at ? at.from.y : sourceY,
    sourcePosition: at ? POSITION[at.from.side] : sourcePosition,
    targetX,
    targetY,
    targetPosition: at ? POSITION[at.to.side] : targetPosition,
  });
  const d = data!;
  const color = selected ? "var(--color-clay)" : d.color;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: color,
          strokeWidth: selected ? 2.6 : 2,
          strokeDasharray: d.dashed ? "6 4" : undefined,
          opacity: d.opacity,
          transition: "opacity 120ms",
        }}
      />
      <EdgeLabelRenderer>
        {(d.label || d.gap) && (
          <div
            className="nodrag nopan pointer-events-auto absolute rounded-[6px] border px-1.5 py-0.5 text-[10.5px] leading-[1.25] font-semibold whitespace-nowrap"
            style={{
              transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`,
              color: selected ? "var(--color-bg)" : d.color,
              background: selected ? "var(--color-clay)" : "var(--color-panel)",
              borderColor: color,
              opacity: Math.max(d.opacity, 0.35),
            }}
            onMouseEnter={() => d.onHover(true)}
            onMouseLeave={() => d.onHover(false)}
          >
            {d.label}
            {d.gap && <span className="ml-1 font-normal text-amber">{d.gap}</span>}
          </div>
        )}
        <Badges steps={d.steps} x={(lx + targetX) / 2} y={(ly + targetY) / 2} />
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
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 7,
    centerX: sourceX + (targetX - sourceX) * d.lane,
  });
  const midX = sourceX + (targetX - sourceX) * d.lane;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{ stroke: d.color, strokeWidth: 2, strokeDasharray: d.dashed ? "5 4" : undefined }}
      />
      <EdgeLabelRenderer>
        <Badges steps={d.steps} x={midX} y={(sourceY + targetY) / 2} />
      </EdgeLabelRenderer>
    </>
  );
}

export const edgeTypes = { archiLink: LinkEdge, archiWire: WireEdge };
