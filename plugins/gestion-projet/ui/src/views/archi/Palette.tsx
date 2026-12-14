/**
 * Catalogue à gauche du canvas : formes (carte personnalisée, zone, note) puis les technos par
 * catégorie, avec recherche. On glisse un élément sur le canvas, ou on clique pour l'ajouter au
 * centre de la vue (une techno cliquée alors qu'une carte est sélectionnée s'ajoute à ses
 * technos secondaires).
 */
import { useMemo, useState, type DragEvent, type ReactNode } from "react";
import { Icon, Input, cn } from "@cadence/ui";
import { TECHNO_CATEGORIES, searchTechnos, type Catalog, type Techno } from "../../technos";
import { DRAG_TYPE, type DragPayload } from "./Canvas";
import { TechnoLogo } from "./TechnoLogo";
import { Loading } from "../../components";

const drag = (payload: DragPayload) => (e: DragEvent) => {
  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
  e.dataTransfer.effectAllowed = "copy";
};

export function Palette({
  catalog,
  onAdd,
  stackTarget,
}: {
  catalog: Catalog | null;
  onAdd: (payload: DragPayload) => void;
  /** Nom de la carte sélectionnée : un clic sur une techno l'y ajoute. */
  stackTarget: string | null;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>("front");
  const found = useMemo(
    () => (catalog && query.trim() ? searchTechnos(catalog.list, query).slice(0, 60) : null),
    [catalog, query],
  );
  const byCategory = useMemo(() => {
    const m = new Map<string, Techno[]>();
    for (const t of catalog?.list ?? []) m.set(t.category, [...(m.get(t.category) ?? []), t]);
    for (const list of m.values()) list.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return m;
  }, [catalog]);

  const tile = (t: Techno) => (
    <button
      key={t.id}
      type="button"
      draggable
      onDragStart={drag({ kind: "techno", id: t.id })}
      onClick={() => onAdd({ kind: "techno", id: t.id })}
      title={
        stackTarget
          ? `${t.name} — clic : ajouter à « ${stackTarget} »`
          : `${t.name} — glisser sur le canvas`
      }
      className="flex min-w-0 cursor-grab flex-col items-center gap-1 rounded-[8px] px-1 py-1.5 text-center hover:bg-p3 active:cursor-grabbing"
    >
      <TechnoLogo id={t.id} catalog={catalog} size={30} />
      <span className="w-full truncate text-[10.5px] leading-tight text-tx2">{t.name}</span>
    </button>
  );

  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col border-r border-line bg-panel">
      <div className="flex flex-col gap-2 border-b border-line p-3">
        <div className="grid grid-cols-3 gap-1.5">
          <Shape icon="layers" label="Carte" payload={{ kind: "card" }} onAdd={onAdd} />
          <Shape icon="folder" label="Zone" payload={{ kind: "zone" }} onAdd={onAdd} />
          <Shape icon="pen" label="Note" payload={{ kind: "note" }} onAdd={onAdd} />
        </div>
        <Input
          size="sm"
          placeholder="Chercher une techno (React, Kafka…)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Chercher une techno"
        />
        <p className="text-caption leading-[1.45] text-tx3">
          {stackTarget
            ? `Clic sur une techno : ajoutée à « ${stackTarget} ». Glisser : nouvelle carte.`
            : "Glissez une techno sur le canvas, ou sur une carte pour l'ajouter à sa stack."}
        </p>
      </div>
      <div className="min-h-0 grow overflow-y-auto p-2">
        {!catalog ? (
          <div className="p-2">
            <Loading label="Chargement des logos…" />
          </div>
        ) : found ? (
          found.length ? (
            <div className="grid grid-cols-3 gap-0.5">{found.map(tile)}</div>
          ) : (
            <p className="p-2 text-caption text-tx3">
              Aucune techno trouvée : posez une carte personnalisée et nommez-la.
            </p>
          )
        ) : (
          TECHNO_CATEGORIES.filter((c) => byCategory.has(c.id)).map((c) => (
            <Section
              key={c.id}
              label={c.label}
              count={byCategory.get(c.id)!.length}
              open={open === c.id}
              onToggle={() => setOpen(open === c.id ? null : c.id)}
            >
              <div className="grid grid-cols-3 gap-0.5">{byCategory.get(c.id)!.map(tile)}</div>
            </Section>
          ))
        )}
      </div>
    </aside>
  );
}

function Shape({
  icon,
  label,
  payload,
  onAdd,
}: {
  icon: "layers" | "folder" | "pen";
  label: string;
  payload: DragPayload;
  onAdd: (p: DragPayload) => void;
}) {
  return (
    <button
      type="button"
      draggable
      onDragStart={drag(payload)}
      onClick={() => onAdd(payload)}
      title={`${label} — glisser sur le canvas ou cliquer`}
      className="flex cursor-grab flex-col items-center gap-1 rounded-[8px] border border-line bg-p2 px-1 py-2 text-caption text-tx2 hover:border-line2 hover:text-tx"
    >
      <Icon name={icon} size={14} />
      {label}
    </button>
  );
}

function Section({
  label,
  count,
  open,
  onToggle,
  children,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="mb-0.5">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 rounded-[6px] px-1.5 py-1.5 text-left text-caption font-medium text-tx2 hover:bg-p2"
      >
        <Icon
          name="chevronDown"
          size={12}
          className={cn("text-tx3 transition-transform", !open && "-rotate-90")}
        />
        <span className="grow">{label}</span>
        <span className="text-tx3">{count}</span>
      </button>
      {open && <div className="pt-1 pb-2">{children}</div>}
    </div>
  );
}
