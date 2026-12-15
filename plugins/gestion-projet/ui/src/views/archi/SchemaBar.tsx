/**
 * Barre du canvas : calques (tables, routes, classes, écrans), scénario affiché, « Toutes les
 * dépendances », recherche, écarts avec le code ; et la liste des étapes du scénario.
 */
import { Button, Input, Select, cn } from "@cadence/ui";
import type { ArchiSequence } from "../../domain";
import type { PlacedStep } from "../../archiSchemas";
import type { Layers } from "./SchemaCard";

const LAYERS: { id: keyof Layers; label: string; hint: string }[] = [
  { id: "donnees", label: "Données", hint: "Tables de chaque base (UML)" },
  { id: "routes", label: "Routes", hint: "Routes de chaque API" },
  { id: "classes", label: "Classes", hint: "Classes principales" },
  { id: "ecrans", label: "Écrans", hint: "Écrans des fronts" },
];

function Chip({
  on,
  onClick,
  title,
  children,
}: {
  on: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={cn(
        "h-7 rounded-full border px-2.5 text-caption whitespace-nowrap transition-colors",
        on ? "border-clay bg-clay-d text-clay" : "border-line text-tx2 hover:text-tx",
      )}
    >
      {children}
    </button>
  );
}

export function SchemaBar({
  layers,
  onLayers,
  allDeps,
  onAllDeps,
  query,
  onQuery,
  gaps,
  onGaps,
  gapCount,
  sequences,
  sequence,
  onSequence,
  onEditSequences,
}: {
  layers: Layers;
  onLayers: (l: Layers) => void;
  allDeps: boolean;
  onAllDeps: (on: boolean) => void;
  query: string;
  onQuery: (q: string) => void;
  gaps: boolean;
  onGaps: (on: boolean) => void;
  gapCount: number;
  sequences: ArchiSequence[];
  sequence: string | null;
  onSequence: (id: string | null) => void;
  onEditSequences: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-panel px-3 py-2">
      <span className="mr-0.5 text-caption font-semibold tracking-wide text-tx3">CALQUES</span>
      {LAYERS.map((l) => (
        <Chip
          key={l.id}
          on={layers[l.id]}
          title={l.hint}
          onClick={() => onLayers({ ...layers, [l.id]: !layers[l.id] })}
        >
          {l.label}
        </Chip>
      ))}
      <Chip
        on={allDeps}
        title="Tous les fils de groupe à groupe ; sinon, seulement ceux de l'élément survolé ou choisi"
        onClick={() => onAllDeps(!allDeps)}
      >
        Toutes les dépendances
      </Chip>
      <span className="mx-1 h-5 w-px bg-line" />
      <Select
        size="sm"
        aria-label="Scénario affiché"
        className="w-[190px]"
        value={sequence ?? ""}
        onChange={(e) => onSequence(e.target.value || null)}
      >
        <option value="">Aucun scénario</option>
        {sequences.map((q) => (
          <option key={q.id} value={q.id}>
            {q.name}
          </option>
        ))}
      </Select>
      <Button size="xs" variant="ghost" onClick={onEditSequences}>
        Scénarios…
      </Button>
      <div className="grow" />
      <Input
        size="sm"
        className="w-[240px]"
        placeholder="Rechercher une route, une table, une colonne…"
        aria-label="Rechercher dans les schémas"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
      />
      <Chip
        on={gaps}
        title="Montrer en couleur ce qui est prévu mais pas codé (orange) ou codé hors du plan (violet)"
        onClick={() => onGaps(!gaps)}
      >
        {gapCount} écart{gapCount > 1 ? "s" : ""} avec le code
      </Chip>
    </div>
  );
}

/** Étapes du scénario affiché, numérotées comme sur les liens. */
export function StepsPanel({
  sequence,
  steps,
  names,
  onClose,
}: {
  sequence: ArchiSequence;
  steps: PlacedStep[];
  names: (card: string) => string;
  onClose: () => void;
}) {
  return (
    <div className="absolute top-3 left-3 z-10 flex max-h-[60%] w-[320px] flex-col gap-1 overflow-y-auto rounded-[10px] border border-line bg-panel p-3 shadow-sm">
      <div className="flex items-center gap-2">
        <span className="grow text-body-sm font-semibold">{sequence.name}</span>
        <button
          type="button"
          className="text-tx3 hover:text-tx"
          aria-label="Masquer le scénario"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {sequence.description && <p className="text-caption text-tx3">{sequence.description}</p>}
      {sequence.steps.map((st, i) => (
        <div
          key={i}
          className={cn(
            "flex items-baseline gap-2 text-caption",
            st.status === "manque" && "text-amber",
          )}
        >
          <b className="w-4 shrink-0 text-right">{i + 1}</b>
          <span className="mono min-w-0 grow">{st.label}</span>
          <span className="shrink-0 text-tx3">
            {st.back ? "⇠" : "→"} {names(st.to)}
          </span>
          {steps[i]?.link === -1 && (
            <span className="text-red" title="Ces deux cartes ne sont pas reliées">
              !
            </span>
          )}
        </div>
      ))}
      {sequence.steps.length === 0 && <p className="text-caption text-tx3">Aucune étape.</p>}
    </div>
  );
}
