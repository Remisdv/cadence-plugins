/**
 * Canvas de l'architecture (React Flow, sans réseau ni worker : compatible avec la CSP du
 * plugin) : cartes déplaçables, zones redimensionnables qui emportent leurs cartes, notes,
 * flèches tirées d'une poignée à l'autre. Les technos se déposent depuis le catalogue : sur le
 * fond, elles créent une carte ; sur une carte, elles s'ajoutent à ses technos secondaires.
 * L'architecture du brouillon fait foi ; les positions s'y écrivent en fin de glissement.
 */
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Handle,
  MarkerType,
  MiniMap,
  NodeResizer,
  Position,
  ReactFlow,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Button, Icon, cn } from "@cadence/ui";
import type { ArchiNote, ArchiService, ArchiZone, Architecture } from "../../domain";
import { CARD_H, CARD_W, edgeAnchors, kindMeta, kindOf, type Box } from "../../archi";
import {
  SegmentIndex,
  orthoPoints,
  routeOf,
  routeOrtho,
  type LinkRoute,
  type Point,
} from "../../archiRoute";
import {
  STATUS_META,
  asyncKind,
  gk,
  groupColorOf,
  groupViews,
  linkKind,
  wireKey,
  wireLanes,
  type Focus,
  type PlacedStep,
  type Wire,
} from "../../archiSchemas";
import type { Catalog } from "../../technos";
import {
  ObstaclesContext,
  badgesOf,
  edgeTypes,
  type LinkEdgeData,
  type WireEdgeData,
} from "./edges";
import { SchemaCard, cardShows, cardWidth, useSchemaUi, type Layers } from "./SchemaCard";
import { TechnoLogo } from "./TechnoLogo";

/** Ce que le catalogue glisse sur le canvas. */
export const DRAG_TYPE = "application/x-cadence-archi";
export type DragPayload =
  { kind: "techno"; id: string } | { kind: "card" } | { kind: "zone" } | { kind: "note" };

export type Selection =
  | { kind: "card"; id: string }
  | { kind: "zone"; id: string }
  | { kind: "note"; id: string }
  | { kind: "link"; index: number }
  /** Groupe, route, table, classe ou écran d'une carte. */
  | { kind: "schema"; focus: Exclude<Focus, null | { kind: "link" }> }
  | null;

/** Focus porté par une sélection (lien, ou élément d'une carte). */
export const selectionFocus = (s: Selection): Focus =>
  s?.kind === "link" ? { kind: "link", index: s.index } : s?.kind === "schema" ? s.focus : null;

type CardData = { service: ArchiService; catalog: Catalog | null; onEnter: (id: string) => void };
type ZoneData = { zone: ArchiZone; onResize: (id: string, r: Rect) => void };
type NoteData = { note: ArchiNote };
type Rect = { x: number; y: number; w: number; h: number };

const SIDES = [
  { id: "t", position: Position.Top },
  { id: "r", position: Position.Right },
  { id: "b", position: Position.Bottom },
  { id: "l", position: Position.Left },
] as const;

const handleClass =
  "!h-2.5 !w-2.5 !border-2 !border-panel !bg-tx3 opacity-0 transition-opacity group-hover:opacity-100";

const CardNode = memo(function CardNode({ data, selected }: NodeProps<Node<CardData>>) {
  const s = data.service;
  const accent = s.color ?? kindMeta[kindOf(s.kind)].color;
  const stack = s.stack ?? [];
  const canEnter = s.tree.length > 0 || s.path !== "" || kindOf(s.kind) !== "database";
  const ui = useSchemaUi();
  const schemas = ui !== null && cardShows(s, ui.layers).any;
  const width = ui ? cardWidth(s, ui.layers, CARD_W) : CARD_W;
  return (
    <div
      className={cn(
        "group relative flex flex-col rounded-[10px] border bg-panel shadow-sm",
        selected ? "border-clay ring-2 ring-clay/30" : "border-line2",
      )}
      style={{ width, minHeight: CARD_H, borderTop: `3px solid ${accent}` }}
    >
      {/* Sur la carte entière (pas son en-tête) : le bas est le vrai bas de la carte. */}
      {SIDES.map((h) => (
        <Handle key={h.id} id={h.id} type="source" position={h.position} className={handleClass} />
      ))}
      <div className="flex flex-col gap-1.5 px-2.5 pt-2.5 pb-2">
        <div className="flex items-center gap-2">
          <TechnoLogo
            id={s.techno}
            label={s.tech || s.name}
            catalog={data.catalog}
            color={s.color}
            size={32}
          />
          <div className="min-w-0 grow">
            <div className="truncate text-body-sm font-semibold text-tx">{s.name}</div>
            <div className="truncate text-caption text-tx3">
              {[s.tech, s.path && `${s.path}/`].filter(Boolean).join(" · ") ||
                kindMeta[kindOf(s.kind)].label}
            </div>
          </div>
          {canEnter && (
            <button
              type="button"
              title="Entrer dans la carte : arborescence du service"
              aria-label={`Entrer dans ${s.name}`}
              className="nodrag flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-tx3 hover:bg-p3 hover:text-tx"
              onClick={(e) => {
                e.stopPropagation();
                data.onEnter(s.id);
              }}
            >
              <Icon name="folder" size={13} />
            </button>
          )}
        </div>
        {stack.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {stack.slice(0, 7).map((t) => (
              <TechnoLogo key={t} id={t} label={t} catalog={data.catalog} size={20} />
            ))}
            {stack.length > 7 && <span className="text-caption text-tx3">+{stack.length - 7}</span>}
          </div>
        )}
        {s.tree.length > 0 && !schemas && (
          <div className="flex items-center gap-1 text-caption text-tx3">
            <Icon name="layers" size={11} />
            {s.tree.length} dossiers et fichiers prévus
          </div>
        )}
      </div>
      {schemas && ui && <SchemaCard service={s} ui={ui} />}
    </div>
  );
});

const ZoneNode = memo(function ZoneNode({ data, selected }: NodeProps<Node<ZoneData>>) {
  const z = data.zone;
  const color = z.color ?? "#8a94a3";
  return (
    <>
      <NodeResizer
        isVisible={selected}
        minWidth={160}
        minHeight={100}
        color="var(--color-clay)"
        onResizeEnd={(_, p) => data.onResize(z.id, { x: p.x, y: p.y, w: p.width, h: p.height })}
      />
      <div
        className="h-full w-full rounded-[14px] border-2 border-dashed"
        style={{ borderColor: color, background: `${color}14` }}
      >
        <div
          className="inline-block rounded-br-[8px] rounded-tl-[12px] px-2.5 py-1 text-caption font-semibold"
          style={{ background: `${color}26`, color }}
        >
          {z.name}
        </div>
      </div>
    </>
  );
});

const NoteNode = memo(function NoteNode({ data, selected }: NodeProps<Node<NoteData>>) {
  return (
    <div
      className={cn(
        "w-[200px] rounded-[8px] border bg-amber-d px-3 py-2 text-body-sm leading-[1.5] whitespace-pre-wrap text-tx shadow-sm",
        selected ? "border-clay" : "border-amber-line",
      )}
    >
      {data.note.text || <span className="text-tx3">Note vide</span>}
    </div>
  );
});

const nodeTypes = { card: CardNode, zone: ZoneNode, note: NoteNode };

/** Côtés reliés : du bord qui fait face à l'autre carte. */
function sides(
  a: ArchiService,
  b: ArchiService,
  wa = CARD_W,
  wb = CARD_W,
): { from: string; to: string } {
  const dx = b.x + wb / 2 - (a.x + wa / 2);
  const dy = b.y + CARD_H / 2 - (a.y + CARD_H / 2);
  // Cartes côte à côte (larges) : toujours par les flancs.
  if (b.x >= a.x + wa || a.x >= b.x + wb)
    return dx >= 0 ? { from: "r", to: "l" } : { from: "l", to: "r" };
  if (Math.abs(dx) * 0.6 >= Math.abs(dy))
    return dx >= 0 ? { from: "r", to: "l" } : { from: "l", to: "r" };
  return dy >= 0 ? { from: "b", to: "t" } : { from: "t", to: "b" };
}

/** Le focus porte sur ce lien (lui-même, ou l'un de ses fils). */
const selectionLink = (f: { wires: Wire[]; active: boolean }, i: number) =>
  f.wires.some((w) => w.link === i);

const inside = (s: { x: number; y: number }, z: ArchiZone) => {
  const cx = s.x + CARD_W / 2;
  const cy = s.y + CARD_H / 2;
  return cx >= z.x && cx <= z.x + z.w && cy >= z.y && cy <= z.y + z.h;
};

export function Canvas({
  architecture,
  catalog,
  selection,
  onSelect,
  onChange,
  onEnter,
  onDrop,
  steps = [],
  wires = [],
  onHoverLink,
}: {
  architecture: Architecture;
  /** Étapes du scénario affiché. */
  steps?: PlacedStep[];
  /** Fils de groupe à groupe à dessiner (focus, toutes les dépendances, scénario). */
  wires?: Wire[];
  onHoverLink?: (index: number | null) => void;
  catalog: Catalog | null;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onChange: (next: Architecture) => void;
  onEnter: (id: string) => void;
  /** Dépôt du catalogue : position dans le canvas, carte visée s'il y en a une. */
  onDrop: (payload: DragPayload, at: { x: number; y: number }, onCard: string | null) => void;
}) {
  const rf = useReactFlow();
  const latest = useRef(architecture);
  latest.current = architecture;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const ui = useSchemaUi();
  const layers: Layers | null = ui?.layers ?? null;
  const widthOf = useCallback(
    (s: ArchiService) => (layers ? cardWidth(s, layers, CARD_W) : CARD_W),
    [layers],
  );

  const onResize = useCallback(
    (id: string, r: Rect) => {
      const a = latest.current;
      onChange({
        ...a,
        zones: (a.zones ?? []).map((z) =>
          z.id === id ? { ...z, x: r.x, y: r.y, w: Math.round(r.w), h: Math.round(r.h) } : z,
        ),
      });
    },
    [onChange],
  );

  const build = useCallback(
    (a: Architecture, prev: Node[]): Node[] => {
      const keep = new Map(prev.map((n) => [n.id, n]));
      const sel = (id: string) => keep.get(id)?.selected ?? false;
      return [
        ...(a.zones ?? []).map((z): Node => ({
          id: z.id,
          type: "zone",
          position: { x: z.x, y: z.y },
          width: z.w,
          height: z.h,
          zIndex: -1,
          selected: sel(z.id),
          data: { zone: z, onResize } satisfies ZoneData,
        })),
        ...a.services.map((s): Node => ({
          id: s.id,
          type: "card",
          position: { x: s.x, y: s.y },
          selected: sel(s.id),
          measured: keep.get(s.id)?.measured,
          data: { service: s, catalog, onEnter } satisfies CardData,
        })),
        ...(a.notes ?? []).map((n): Node => ({
          id: n.id,
          type: "note",
          position: { x: n.x, y: n.y },
          selected: sel(n.id),
          measured: keep.get(n.id)?.measured,
          data: { note: n } satisfies NoteData,
        })),
      ];
    },
    [catalog, onEnter, onResize],
  );

  const [nodes, setNodes] = useState<Node[]>(() => build(architecture, []));
  useEffect(() => setNodes((prev) => build(architecture, prev)), [architecture, build]);

  // Cartes et notes telles qu'affichées (taille mesurée) : obstacles des liens automatiques.
  // Clé texte : la sélection d'un nœud ne relance pas le routage, un déplacement si.
  const geometryKey = nodes
    .filter((n) => n.type !== "zone")
    .map((n) => {
      const fallbackW = n.type === "note" ? 200 : widthOf((n.data as CardData).service);
      const w = Math.round(n.measured?.width ?? fallbackW);
      const h = Math.round(n.measured?.height ?? CARD_H);
      return `${n.id}:${Math.round(n.position.x)}:${Math.round(n.position.y)}:${w}:${h}`;
    })
    .join("|");
  // Différé : pendant un glissement, le routage suit sans ralentir le déplacement.
  const deferredKey = useDeferredValue(geometryKey);
  const boxes = useMemo(() => {
    const out = new Map<string, Box>();
    for (const part of deferredKey ? deferredKey.split("|") : []) {
      const [id, x, y, w, h] = part.split(":");
      out.set(id!, { x: Number(x), y: Number(y), w: Number(w), h: Number(h) });
    }
    return out;
  }, [deferredKey]);
  const obstacles = useMemo(() => [...boxes.values()], [boxes]);
  /** Tracés automatiques, lien par lien : chacun évite les tronçons des précédents. */
  const autoRoutes = useMemo(() => {
    const out = new Map<number, Point[]>();
    const used = new SegmentIndex();
    architecture.links.forEach((l, i) => {
      if (routeOf(l) !== "auto") return;
      const a = boxes.get(l.from);
      const b = boxes.get(l.to);
      if (!a || !b || l.from === l.to) return;
      const { from, to } = edgeAnchors(a, b);
      const pts = routeOrtho(from, to, obstacles, used) ?? orthoPoints(from, [], to);
      used.add(pts);
      out.set(i, pts);
    });
    return out;
  }, [architecture.links, boxes, obstacles]);

  const setWaypoints = useCallback(
    (index: number, waypoints: Point[], route: LinkRoute) => {
      const a = latest.current;
      onChange({
        ...a,
        links: a.links.map((l, i) =>
          i === index
            ? {
                ...l,
                route,
                waypoints: waypoints.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
              }
            : l,
        ),
      });
    },
    [onChange],
  );
  /** Tous les liens repassent en tracé automatique (points de passage effacés). */
  const autoAll = () => {
    const a = latest.current;
    onChange({
      ...a,
      links: a.links.map(({ route: _r, waypoints: _w, ...l }) => l),
    });
  };
  const manualLinks = architecture.links.filter((l) => routeOf(l) !== "auto").length;

  const edges = useMemo<Edge[]>(() => {
    const byId = new Map(architecture.services.map((s) => [s.id, s]));
    const focus = ui?.focus;
    const shown = (s: ArchiService) => (layers ? cardShows(s, layers).any : false);
    const hasGroup = (s: ArchiService, g: string) =>
      shown(s) && groupViews(s).some((v) => v.id === g);
    const drawn = wires.filter((w) => {
      const l = architecture.links[w.link];
      const a = l && byId.get(l.from);
      const b = l && byId.get(l.to);
      return a && b && hasGroup(a, w.from) && hasGroup(b, w.to);
    });
    const lanes = wireLanes(architecture, drawn);
    const perLink = new Map<number, number>();
    for (const w of drawn) perLink.set(w.link, (perLink.get(w.link) ?? 0) + 1);
    const links = architecture.links.flatMap((l, i): Edge[] => {
      const a = byId.get(l.from);
      const b = byId.get(l.to);
      if (!a || !b) return [];
      const side = sides(a, b, widthOf(a), widthOf(b));
      const k = linkKind(l.kind);
      const color = k?.color ?? "var(--color-tx3)";
      const isFocus = ui?.focusLink === i || (focus?.active && selectionLink(focus, i));
      const opacity = focus?.active
        ? isFocus
          ? perLink.get(i)
            ? 0.35
            : 1
          : 0.12
        : perLink.get(i)
          ? 0.35
          : 1;
      return [
        {
          id: `l${i}`,
          type: "archiLink",
          source: l.from,
          target: l.to,
          sourceHandle: side.from,
          targetHandle: side.to,
          selected: selection?.kind === "link" && selection.index === i,
          markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color },
          zIndex: 1,
          data: {
            label: [k?.label, l.label].filter(Boolean).join(" · "),
            color,
            dashed: asyncKind(l.kind) || l.status === "manque",
            opacity,
            steps: badgesOf(steps.filter((s) => s.link === i && !s.wire)),
            gap: l.status ? STATUS_META[l.status].short : null,
            onHover: (on: boolean) => onHoverLink?.(on ? i : null),
            route: routeOf(l),
            waypoints: l.waypoints ?? [],
            auto: autoRoutes.get(i) ?? null,
            onWaypoints: (points: Point[], route: LinkRoute) => setWaypoints(i, points, route),
            onSelect: () => onSelect({ kind: "link", index: i }),
          } satisfies LinkEdgeData,
        },
      ];
    });
    const wireEdges = drawn.map((w): Edge => {
      const l = architecture.links[w.link]!;
      const a = byId.get(l.from)!;
      const b = byId.get(l.to)!;
      const right = a.x + widthOf(a) / 2 <= b.x + widthOf(b) / 2;
      const color = focus?.anchors.has(gk(a.id, w.from))
        ? groupColorOf(b, w.to)
        : groupColorOf(a, w.from);
      return {
        id: `w${wireKey(w)}`,
        type: "archiWire",
        source: a.id,
        target: b.id,
        sourceHandle: `g:${w.from}:${right ? "r" : "l"}`,
        targetHandle: `g:${w.to}:${right ? "l" : "r"}`,
        selectable: false,
        focusable: false,
        zIndex: 2,
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color },
        data: {
          color,
          lane: lanes.get(wireKey(w)) ?? 0.5,
          dashed: asyncKind(l.kind),
          steps: badgesOf(steps.filter((s) => s.wire && wireKey(s.wire) === wireKey(w))),
        } satisfies WireEdgeData,
      };
    });
    return [...links, ...wireEdges];
  }, [
    architecture,
    selection,
    ui?.focus,
    layers,
    wires,
    steps,
    widthOf,
    onHoverLink,
    autoRoutes,
    setWaypoints,
    onSelect,
  ]);

  // Glissement d'une zone : ses cartes et notes suivent.
  const carried = useRef<{
    zone: string;
    start: { x: number; y: number };
    items: Map<string, { x: number; y: number }>;
  } | null>(null);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      setNodes((ns) => applyNodeChanges(changes, ns));
      const removed = changes.filter((c) => c.type === "remove").map((c) => c.id);
      if (removed.length) {
        const a = latest.current;
        const gone = new Set(removed);
        onChange({
          ...a,
          services: a.services.filter((s) => !gone.has(s.id)),
          links: a.links.filter((l) => !gone.has(l.from) && !gone.has(l.to)),
          zones: (a.zones ?? []).filter((z) => !gone.has(z.id)),
          notes: (a.notes ?? []).filter((n) => !gone.has(n.id)),
        });
        onSelect(null);
      }
    },
    [onChange, onSelect],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      // Liens contrôlés : la sélection d'un lien (clic) passe par ici.
      const picked = changes.find((c) => c.type === "select" && c.selected && c.id.startsWith("l"));
      if (picked && picked.type === "select") {
        onSelect({ kind: "link", index: Number(picked.id.slice(1)) });
        return;
      }
      const removed = changes.filter((c) => c.type === "remove").map((c) => Number(c.id.slice(1)));
      if (removed.length) {
        const a = latest.current;
        onChange({ ...a, links: a.links.filter((_, i) => !removed.includes(i)) });
        onSelect(null);
      }
    },
    [onChange, onSelect],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const a = latest.current;
      if (!c.source || !c.target || c.source === c.target) return;
      if (!a.services.some((s) => s.id === c.source) || !a.services.some((s) => s.id === c.target))
        return;
      if (a.links.some((l) => l.from === c.source && l.to === c.target)) return;
      onChange({ ...a, links: [...a.links, { from: c.source, to: c.target, label: "" }] });
      onSelect({ kind: "link", index: a.links.length });
    },
    [onChange, onSelect],
  );

  const onNodeDragStart = useCallback((_: unknown, node: Node) => {
    const a = latest.current;
    const zone = (a.zones ?? []).find((z) => z.id === node.id);
    if (!zone) {
      carried.current = null;
      return;
    }
    const items = new Map<string, { x: number; y: number }>();
    for (const s of a.services) if (inside(s, zone)) items.set(s.id, { x: s.x, y: s.y });
    for (const n of a.notes ?? []) if (inside(n, zone)) items.set(n.id, { x: n.x, y: n.y });
    carried.current = { zone: zone.id, start: { x: zone.x, y: zone.y }, items };
  }, []);

  const onNodeDrag = useCallback((_: unknown, node: Node) => {
    const c = carried.current;
    if (!c || c.zone !== node.id) return;
    const dx = node.position.x - c.start.x;
    const dy = node.position.y - c.start.y;
    setNodes((ns) =>
      ns.map((n) => {
        const p = c.items.get(n.id);
        return p ? { ...n, position: { x: p.x + dx, y: p.y + dy } } : n;
      }),
    );
  }, []);

  const onNodeDragStop = useCallback(
    (_: unknown, node: Node, dragged: Node[]) => {
      const a = latest.current;
      const moved = new Map<string, { x: number; y: number }>();
      for (const n of dragged.length ? dragged : [node]) moved.set(n.id, n.position);
      const c = carried.current;
      if (c && c.zone === node.id) {
        const dx = node.position.x - c.start.x;
        const dy = node.position.y - c.start.y;
        for (const [id, p] of c.items)
          if (!moved.has(id)) moved.set(id, { x: p.x + dx, y: p.y + dy });
      }
      carried.current = null;
      const at = (id: string, x: number, y: number) => {
        const p = moved.get(id);
        return p ? { x: Math.round(p.x), y: Math.round(p.y) } : { x, y };
      };
      onChange({
        ...a,
        services: a.services.map((s) => ({ ...s, ...at(s.id, s.x, s.y) })),
        zones: (a.zones ?? []).map((z) => ({ ...z, ...at(z.id, z.x, z.y) })),
        notes: (a.notes ?? []).map((n) => ({ ...n, ...at(n.id, n.x, n.y) })),
      });
    },
    [onChange],
  );

  const onSelectionChange = useCallback(
    ({ nodes: ns, edges: es }: { nodes: Node[]; edges: Edge[] }) => {
      if (ns.length === 1 && es.length === 0) {
        const n = ns[0]!;
        onSelect({ kind: n.type as "card" | "zone" | "note", id: n.id });
      } else if (es.length === 1 && ns.length === 0) {
        onSelect({ kind: "link", index: Number(es[0]!.id.slice(1)) });
      } else if (ns.length === 0 && es.length === 0 && selectionRef.current?.kind !== "schema") {
        // Un élément d'une carte (route, table…) ne passe pas par la sélection de React Flow.
        onSelect(null);
      }
    },
    [onSelect],
  );

  const handleDragOver = (e: DragEvent) => {
    if (e.dataTransfer.types.includes(DRAG_TYPE)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };

  const handleDrop = (e: DragEvent) => {
    const raw = e.dataTransfer.getData(DRAG_TYPE);
    if (!raw) return;
    e.preventDefault();
    const payload = JSON.parse(raw) as DragPayload;
    const at = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const card = latest.current.services.find(
      (s) => at.x >= s.x && at.x <= s.x + widthOf(s) && at.y >= s.y && at.y <= s.y + CARD_H + 30,
    );
    onDrop(payload, at, payload.kind === "techno" && card ? card.id : null);
  };

  return (
    <div
      className="archi-canvas relative h-full w-full"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <ObstaclesContext.Provider value={obstacles}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onSelectionChange={onSelectionChange}
          onPaneClick={() => onSelect(null)}
          onNodeDoubleClick={(_, n) => n.type === "card" && onEnter(n.id)}
          // Double-clic sur un lien : point de passage (pas de zoom).
          zoomOnDoubleClick={false}
          connectionMode={ConnectionMode.Loose}
          deleteKeyCode={["Delete", "Backspace"]}
          elevateNodesOnSelect={false}
          minZoom={0.2}
          maxZoom={2}
          fitView
          fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
          proOptions={{ hideAttribution: true }}
          defaultEdgeOptions={{ type: "default" }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
          <MiniMap
            pannable
            zoomable
            ariaLabel="Vue d'ensemble du schéma"
            nodeColor={(n) =>
              n.type === "zone"
                ? "transparent"
                : n.type === "note"
                  ? "var(--color-amber)"
                  : ((n.data as CardData).service.color ??
                    kindMeta[kindOf((n.data as CardData).service.kind)].color)
            }
            nodeStrokeColor={(n) => (n.type === "zone" ? "var(--color-tx3)" : "transparent")}
          />
        </ReactFlow>
      </ObstaclesContext.Provider>
      <div className="absolute bottom-3 left-3 z-10 flex gap-1 rounded-control border border-line bg-panel p-1 shadow-sm">
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          aria-label="Zoom avant"
          onClick={() => void rf.zoomIn()}
        >
          +
        </Button>
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          aria-label="Zoom arrière"
          onClick={() => void rf.zoomOut()}
        >
          −
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void rf.fitView({ padding: 0.25, maxZoom: 1 })}
        >
          Tout voir
        </Button>
        {manualLinks > 0 && (
          <Button
            size="sm"
            variant="ghost"
            icon="link"
            title="Effacer les points de passage : tous les liens contournent les cartes d'eux-mêmes"
            onClick={autoAll}
          >
            Liens auto ({manualLinks})
          </Button>
        )}
      </div>
    </div>
  );
}
