/**
 * Carte de l'architecture fonctionnelle (React Flow, sans réseau ni worker) : blocs colorés
 * déplaçables avec leurs compteurs (rôles, pages, fonctionnalités, avancement des issues liées),
 * flux étiquetés tirés d'une poignée à l'autre, zoom et déplacement. Panneau de droite : bloc ou
 * flux sélectionné, sinon les rôles du projet. Double-clic (ou flèche) : entrer dans le bloc.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  ConnectionMode,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  applyNodeChanges,
  getBezierPath,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Button,
  Field,
  Icon,
  Input,
  ProgressBar,
  SwitchField,
  cn,
  type IconName,
} from "@cadence/ui";
import {
  BLOCK_H,
  BLOCK_W,
  addFlow,
  blockColor,
  blockStats,
  entityNames,
  newBlock,
  removeBlock,
  tint,
  toggle,
  updateBlock,
  type FBlock,
  type Fonctionnel,
  type LinkedIssue,
  type TechService,
} from "../../fonctionnel";
import { AddInput, BlockEditor, Chip, DeleteButton, Panel, RolesEditor, Sub } from "./Editors";

export type MapSelection = { kind: "block"; id: string } | { kind: "flow"; index: number } | null;

type BlockData = {
  block: FBlock;
  color: string;
  stats: ReturnType<typeof blockStats>;
  onEnter: (id: string) => void;
};

const SIDES = [
  { id: "t", position: Position.Top },
  { id: "r", position: Position.Right },
  { id: "b", position: Position.Bottom },
  { id: "l", position: Position.Left },
] as const;

const handleClass =
  "!h-2.5 !w-2.5 !border-2 !border-panel !bg-tx3 opacity-0 transition-opacity group-hover:opacity-100";

function Stat({ icon, n, label }: { icon: IconName; n: number; label: string }) {
  return (
    <span className="flex items-center gap-1 text-caption text-tx2" title={label}>
      <Icon name={icon} size={12} className="text-tx3" />
      <span className="font-semibold text-tx">{n}</span>
      <span className="text-tx3">{label}</span>
    </span>
  );
}

const BlockNode = memo(function BlockNode({ data, selected }: NodeProps<Node<BlockData>>) {
  const { block: b, color, stats } = data;
  const { total, done } = stats.issues;
  return (
    <div
      className={cn(
        "group relative flex flex-col gap-2 overflow-hidden rounded-[12px] border bg-panel px-3 pt-3 pb-2.5 shadow-sm",
        selected ? "border-clay ring-2 ring-clay/30" : "border-line2",
      )}
      style={{ width: BLOCK_W, minHeight: BLOCK_H }}
    >
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: color }} />
      {SIDES.map((h) => (
        <Handle key={h.id} id={h.id} type="source" position={h.position} className={handleClass} />
      ))}
      <div className="flex items-start gap-2">
        <span
          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
          style={{ background: tint(color, 16), color }}
        >
          <Icon name="layers" size={15} />
        </span>
        <div className="min-w-0 grow">
          <div className="truncate text-body-sm font-semibold text-tx">{b.name}</div>
          <div className="line-clamp-2 text-caption leading-[1.45] text-tx3">
            {b.description || "Sans description"}
          </div>
        </div>
        <button
          type="button"
          title="Entrer dans le bloc : fonctionnalités, pages, droits, données"
          aria-label={`Entrer dans ${b.name}`}
          className="nodrag flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-tx3 hover:bg-p3 hover:text-tx"
          onClick={(e) => {
            e.stopPropagation();
            data.onEnter(b.id);
          }}
        >
          <Icon name="arrowRight" size={13} />
        </button>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        <Stat icon="user" n={stats.roles} label={stats.roles > 1 ? "rôles" : "rôle"} />
        <Stat icon="file" n={stats.pages} label={stats.pages > 1 ? "pages" : "page"} />
        <Stat icon="check" n={stats.features} label={stats.features > 1 ? "fonct." : "fonct."} />
      </div>
      <div className="mt-auto flex flex-col gap-1">
        {total > 0 ? (
          <>
            <ProgressBar value={(done / total) * 100} tone="green" label="Issues terminées" />
            <span className="text-caption text-tx3">
              {done}/{total} issue{total > 1 ? "s" : ""} terminée{total > 1 ? "s" : ""}
            </span>
          </>
        ) : (
          <span className="text-caption text-tx3">
            {stats.features ? "Aucune issue liée" : "À détailler"}
          </span>
        )}
      </div>
    </div>
  );
});

type FlowData = { label: string; data: string[]; onSelect: () => void };

/** Flux : tracé, libellé et données transportées sur deux lignes, cliquables. */
function FlowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  markerStart,
  selected,
  data,
}: EdgeProps<Edge<FlowData>>) {
  const [path, x, y] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} markerStart={markerStart} />
      {data && (data.label || data.data.length > 0) && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className={cn(
              "nodrag nopan absolute flex max-w-[170px] flex-col items-center rounded-[6px] border bg-panel px-1.5 py-0.5 text-center",
              selected ? "border-clay" : "border-line",
            )}
            style={{
              transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
              pointerEvents: "all",
            }}
            onClick={data.onSelect}
          >
            {data.label && (
              <span className="text-caption leading-[1.35] font-medium text-tx2">{data.label}</span>
            )}
            {data.data.length > 0 && (
              <span className="text-[10px] leading-[1.35] text-tx3">{data.data.join(" · ")}</span>
            )}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { block: BlockNode };
const edgeTypes = { flow: FlowEdge };

/** Côtés reliés : du bord qui fait face à l'autre bloc. */
function sides(a: FBlock, b: FBlock): { from: string; to: string } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) * 0.7 >= Math.abs(dy))
    return dx >= 0 ? { from: "r", to: "l" } : { from: "l", to: "r" };
  return dy >= 0 ? { from: "b", to: "t" } : { from: "t", to: "b" };
}

export function Carte({
  doc,
  issues,
  services,
  onChange,
  onEnter,
}: {
  doc: Fonctionnel;
  issues: Record<string, LinkedIssue>;
  services: TechService[];
  onChange: (next: Fonctionnel) => void;
  onEnter: (id: string) => void;
}) {
  const [selection, setSelection] = useState<MapSelection>(null);
  return (
    <div className="flex h-full min-h-0">
      <div className="relative min-w-0 grow bg-bg">
        <MapCanvas
          doc={doc}
          issues={issues}
          selection={selection}
          onSelect={setSelection}
          onChange={onChange}
          onEnter={onEnter}
        />
      </div>
      <aside className="w-[310px] shrink-0 overflow-y-auto border-l border-line bg-panel">
        <MapInspector
          doc={doc}
          issues={issues}
          services={services}
          selection={selection}
          onSelect={setSelection}
          onChange={onChange}
          onEnter={onEnter}
        />
      </aside>
    </div>
  );
}

function MapCanvas({
  doc,
  issues,
  selection,
  onSelect,
  onChange,
  onEnter,
}: {
  doc: Fonctionnel;
  issues: Record<string, LinkedIssue>;
  selection: MapSelection;
  onSelect: (s: MapSelection) => void;
  onChange: (next: Fonctionnel) => void;
  onEnter: (id: string) => void;
}) {
  const rf = useReactFlow();
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(doc);
  latest.current = doc;

  const build = useCallback(
    (f: Fonctionnel, prev: Node[]): Node[] => {
      const keep = new Map(prev.map((n) => [n.id, n]));
      return f.blocks.map((b): Node => ({
        id: b.id,
        type: "block",
        position: { x: b.x, y: b.y },
        selected: keep.get(b.id)?.selected ?? false,
        measured: keep.get(b.id)?.measured,
        data: {
          block: b,
          color: blockColor(f, b),
          stats: blockStats(b, issues),
          onEnter,
        } satisfies BlockData,
      }));
    },
    [issues, onEnter],
  );

  const [nodes, setNodes] = useState<Node[]>(() => build(doc, []));
  useEffect(() => setNodes((prev) => build(doc, prev)), [doc, build]);

  const edges = useMemo<Edge[]>(() => {
    const byId = new Map(doc.blocks.map((b) => [b.id, b]));
    return doc.flows.flatMap((fl, i): Edge[] => {
      const a = byId.get(fl.from);
      const b = byId.get(fl.to);
      if (!a || !b) return [];
      const side = sides(a, b);
      return [
        {
          id: `f${i}`,
          type: "flow",
          source: fl.from,
          target: fl.to,
          sourceHandle: side.from,
          targetHandle: side.to,
          selected: selection?.kind === "flow" && selection.index === i,
          markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
          ...(fl.both
            ? { markerStart: { type: MarkerType.ArrowClosed, width: 18, height: 18 } }
            : {}),
          data: {
            label: fl.label,
            data: fl.data,
            onSelect: () => onSelect({ kind: "flow", index: i }),
          } satisfies FlowData,
        },
      ];
    });
  }, [doc, selection, onSelect]);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      setNodes((ns) => applyNodeChanges(changes, ns));
      const removed = changes.filter((c) => c.type === "remove").map((c) => c.id);
      if (removed.length) {
        onChange(removed.reduce((f, id) => removeBlock(f, id), latest.current));
        onSelect(null);
      }
    },
    [onChange, onSelect],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      const removed = changes.filter((c) => c.type === "remove").map((c) => Number(c.id.slice(1)));
      if (removed.length) {
        const f = latest.current;
        onChange({ ...f, flows: f.flows.filter((_, i) => !removed.includes(i)) });
        onSelect(null);
      }
    },
    [onChange, onSelect],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const f = latest.current;
      if (!c.source || !c.target) return;
      const next = addFlow(f, c.source, c.target);
      if (next === f) return;
      onChange(next);
      onSelect({ kind: "flow", index: f.flows.length });
    },
    [onChange, onSelect],
  );

  const onNodeDragStop = useCallback(
    (_: unknown, node: Node, dragged: Node[]) => {
      const moved = new Map<string, { x: number; y: number }>();
      for (const n of dragged.length ? dragged : [node]) moved.set(n.id, n.position);
      const f = latest.current;
      onChange({
        ...f,
        blocks: f.blocks.map((b) => {
          const p = moved.get(b.id);
          return p ? { ...b, x: Math.round(p.x), y: Math.round(p.y) } : b;
        }),
      });
    },
    [onChange],
  );

  const onSelectionChange = useCallback(
    ({ nodes: ns, edges: es }: { nodes: Node[]; edges: Edge[] }) => {
      if (ns.length === 1 && es.length === 0) onSelect({ kind: "block", id: ns[0]!.id });
      else if (es.length === 1 && ns.length === 0)
        onSelect({ kind: "flow", index: Number(es[0]!.id.slice(1)) });
      else if (ns.length === 0 && es.length === 0) onSelect(null);
    },
    [onSelect],
  );

  const addBlock = () => {
    const r = box.current?.getBoundingClientRect();
    const p = rf.screenToFlowPosition({
      x: r ? r.left + r.width / 2 : 400,
      y: r ? r.top + r.height / 2 : 300,
    });
    const f = latest.current;
    const b = newBlock(f, "Nouveau bloc", {
      x: p.x - BLOCK_W / 2 + (Math.random() - 0.5) * 80,
      y: p.y - BLOCK_H / 2 + (Math.random() - 0.5) * 60,
    });
    onChange({ ...f, blocks: [...f.blocks, b] });
    onSelect({ kind: "block", id: b.id });
  };

  return (
    <div ref={box} className="archi-canvas relative h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStop={onNodeDragStop}
        onSelectionChange={onSelectionChange}
        onNodeDoubleClick={(_, n) => onEnter(n.id)}
        // Flux contrôlés par la sélection de l'écran : un clic sur le tracé ou son libellé.
        onEdgeClick={(_, e) => onSelect({ kind: "flow", index: Number(e.id.slice(1)) })}
        connectionMode={ConnectionMode.Loose}
        deleteKeyCode={["Delete", "Backspace"]}
        elevateNodesOnSelect={false}
        minZoom={0.2}
        maxZoom={2}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
        <MiniMap
          pannable
          zoomable
          ariaLabel="Vue d'ensemble de la carte"
          nodeColor={(n) => (n.data as BlockData).color}
        />
      </ReactFlow>
      {doc.blocks.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <p className="max-w-[380px] text-center text-body-sm leading-[1.6] text-tx3">
            Ajoutez les gros blocs fonctionnels du projet (espace client, back-office, API,
            stockage…), puis reliez-les en tirant d'une poignée à l'autre. Double-cliquez un bloc
            pour détailler ses fonctionnalités.
          </p>
        </div>
      )}
      <div className="absolute top-3 left-3 z-10 flex items-center gap-2 rounded-control border border-line bg-panel p-1 shadow-sm">
        <Button size="sm" variant="primary" icon="plus" onClick={addBlock}>
          Bloc
        </Button>
        <span className="pr-2 text-caption text-tx3">
          Tirez d'un bord à l'autre pour créer un flux
        </span>
      </div>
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
          onClick={() => void rf.fitView({ padding: 0.2, maxZoom: 1 })}
        >
          Tout voir
        </Button>
      </div>
    </div>
  );
}

function MapInspector({
  doc,
  issues,
  services,
  selection,
  onSelect,
  onChange,
  onEnter,
}: {
  doc: Fonctionnel;
  issues: Record<string, LinkedIssue>;
  services: TechService[];
  selection: MapSelection;
  onSelect: (s: MapSelection) => void;
  onChange: (next: Fonctionnel) => void;
  onEnter: (id: string) => void;
}) {
  if (selection?.kind === "block") {
    const b = doc.blocks.find((x) => x.id === selection.id);
    if (b)
      return (
        <Panel
          title={b.name || "Bloc"}
          icon="layers"
          aside={
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: blockColor(doc, b) }}
            />
          }
        >
          <Button
            size="sm"
            variant="secondary"
            iconRight="arrowRight"
            onClick={() => onEnter(b.id)}
          >
            Détailler le bloc
          </Button>
          <BlockEditor
            key={b.id}
            block={b}
            services={services}
            issues={issues}
            onChange={(next) => onChange(updateBlock(doc, b.id, () => next))}
          />
          <DeleteButton
            label="Supprimer le bloc"
            onConfirm={() => {
              onChange(removeBlock(doc, b.id));
              onSelect(null);
            }}
          />
        </Panel>
      );
  }
  if (selection?.kind === "flow") {
    const fl = doc.flows[selection.index];
    if (fl) {
      const name = (id: string) => doc.blocks.find((b) => b.id === id)?.name ?? id;
      const set = (next: typeof fl) =>
        onChange({ ...doc, flows: doc.flows.map((x, i) => (i === selection.index ? next : x)) });
      const known = entityNames(doc);
      return (
        <Panel title="Flux" icon="link">
          <p className="text-body-sm text-tx2">
            {name(fl.from)} <span className="text-tx3">{fl.both ? "↔" : "→"}</span> {name(fl.to)}
          </p>
          <Field label="Libellé" htmlFor="flux-label" hint="ce qui circule ou se passe">
            <Input
              id="flux-label"
              size="md"
              placeholder="Commandes passées, import quotidien…"
              value={fl.label}
              onChange={(e) => set({ ...fl, label: e.target.value })}
              autoFocus
            />
          </Field>
          <div className="flex flex-col gap-1.5">
            <Sub>Données transportées</Sub>
            <div className="flex flex-wrap gap-1.5">
              {[...new Set([...known, ...fl.data])].map((d) => (
                <Chip
                  key={d}
                  on={fl.data.includes(d)}
                  onClick={() => set({ ...fl, data: toggle(fl.data, d) })}
                >
                  {d}
                </Chip>
              ))}
            </div>
            <AddInput
              placeholder="Autre donnée"
              label="Ajouter"
              onAdd={(d) => !fl.data.includes(d) && set({ ...fl, data: [...fl.data, d] })}
            />
          </div>
          <SwitchField
            label="Dans les deux sens"
            checked={fl.both}
            onCheckedChange={(both) => set({ ...fl, both })}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => set({ ...fl, from: fl.to, to: fl.from })}
            >
              Inverser le sens
            </Button>
            <div className="grow" />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onChange({ ...doc, flows: doc.flows.filter((_, i) => i !== selection.index) });
                onSelect(null);
              }}
            >
              Supprimer
            </Button>
          </div>
        </Panel>
      );
    }
  }
  return (
    <>
      <Panel title="Rôles du projet" icon="user">
        <RolesEditor doc={doc} onChange={onChange} />
      </Panel>
      <div className="border-t border-line p-4 text-caption leading-[1.6] text-tx3">
        <p>
          <b className="text-tx2">Carte</b> : un bloc par grande partie du produit ; un flux par
          échange entre blocs (libellé, sens, données).
        </p>
        <p className="mt-2">
          <b className="text-tx2">Dans un bloc</b> : fonctionnalités en user stories (MoSCoW), pages
          par rôle, matrice des droits et entités de données.
        </p>
        <p className="mt-2">
          Suppr. retire l'élément sélectionné. Tout est enregistré dans
          architecture/fonctionnel.json du dépôt, lu par les IA.
        </p>
      </div>
    </>
  );
}
