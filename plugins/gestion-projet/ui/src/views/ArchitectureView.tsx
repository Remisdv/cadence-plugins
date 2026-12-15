/**
 * Architecture du projet, dessinée comme un canvas : on pose des cartes de technos (catalogue de
 * plus de 600 technos dev et data, logos embarqués) ou des cartes personnalisées, on les relie
 * librement, on les regroupe dans des zones et on annote par des notes. On entre dans une carte
 * pour régler sa micro-architecture : l'arborescence cible de son dossier, comparée au dépôt.
 * Brouillon local ; « Enregistrer » commite `architecture/` sur une branche `archi/…` avec une PR
 * (`architecture_save`). « Adapter le code » lance le skill `adapter-architecture` ; « Schémas
 * depuis le code », `schemas-architecture` (routes, tables, classes, écrans et écarts).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import {
  Badge,
  Button,
  Callout,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Field,
  Input,
} from "@cadence/ui";
import {
  architectureContext,
  type ArchiService,
  type ArchiTemplate,
  type Architecture,
  type ArchitectureResponse,
  type ArchitectureSource,
} from "../domain";
import {
  CARD_H,
  CARD_W,
  archiId,
  kindForTechno,
  layoutIfNeeded,
  newCard,
  takenIds,
} from "../archi";
import { EmptyCard, Loading, NoRepos, PageHeader, ToolError } from "../components";
import { useCatalog, type Catalog } from "../technos";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";
import { focusWires, placeSteps, totalGaps, wireKey, type Focus } from "../archiSchemas";
import { Canvas, selectionFocus, type DragPayload, type Selection } from "./archi/Canvas";
import { SchemaBar, StepsPanel } from "./archi/SchemaBar";
import { SchemaContext, type Layers, type SchemaUi } from "./archi/SchemaCard";
import { SequenceDialog } from "./archi/SequenceDialog";
import { Inspector } from "./archi/Inspector";
import { Palette } from "./archi/Palette";
import { ServiceTree } from "./archi/ServiceTree";
import { TechnoLogo } from "./archi/TechnoLogo";

const notifyError = (e: unknown) =>
  cadence.notify(isCadenceError(e) ? e.message : String(e), "error");

const empty: Architecture = {
  version: 2,
  services: [],
  links: [],
  zones: [],
  notes: [],
  rules: [],
};

/** Architecture lue : positions calculées si elles manquent (format 1). */
const prepare = (a: Architecture | null) =>
  a ? layoutIfNeeded({ ...a, zones: a.zones ?? [], notes: a.notes ?? [] }) : null;

export function ArchitectureView() {
  const { repos, repo, ready, error } = useSelection();
  const [tick, setTick] = useState(0);
  const {
    data,
    error: loadError,
    loading,
  } = useTool<ArchitectureResponse>(
    "architecture_get",
    { repo },
    String(tick),
    ready && repo !== null,
  );
  const { data: lib } = useTool<{ templates: ArchiTemplate[] }>("architecture_templates", {});
  const templates = lib?.templates ?? [];
  const catalog = useCatalog();
  const loaded = data?.repo === repo ? data : null;
  const [base, setBase] = useState<Architecture | null>(null);
  const [draft, setDraft] = useState<Architecture | null>(null);
  const [source, setSource] = useState<ArchitectureSource | null>(null);
  const [inside, setInside] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Nouveau chargement : le brouillon repart de l'architecture du dépôt.
  useEffect(() => {
    const a = prepare(loaded?.architecture ?? null);
    setBase(a);
    setDraft(a);
    setSource(loaded?.source ?? null);
  }, [loaded]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const service = draft?.services.find((s) => s.id === inside) ?? null;
  const adapt = (serviceId?: string) =>
    repo &&
    cadence
      .runAction("adapter-architecture", architectureContext(repo, serviceId))
      .catch(notifyError);
  const fillSchemas = () =>
    repo && cadence.runAction("schemas-architecture", architectureContext(repo)).catch(notifyError);

  let body: ReactNode;
  if (error)
    body = (
      <Padded>
        <ToolError message={error.message} />
      </Padded>
    );
  else if (repos && repos.length === 0)
    body = (
      <Padded>
        <NoRepos />
      </Padded>
    );
  else if (!repo)
    body = (
      <Padded>
        <EmptyCard icon="folder" title="Choisissez un dépôt">
          L'architecture est propre à chaque dépôt : sélectionnez-en un dans le sélecteur de la
          barre du plugin.
        </EmptyCard>
      </Padded>
    );
  else if (loadError)
    body = (
      <Padded>
        <ToolError message={loadError.message} />
      </Padded>
    );
  else if (!loaded)
    body = <Padded>{loading ? <Loading label="Lecture de l'architecture…" /> : null}</Padded>;
  else if (!draft)
    body = (
      <Padded>
        <Start
          catalog={catalog}
          templates={templates.filter((t) => t.scope === "system")}
          onPick={(t) =>
            setDraft({
              version: 2,
              services: t.services.map((s) => ({
                ...s,
                tree: s.tree ?? [],
                rules: s.rules ?? [],
                conventions: s.conventions ?? [],
              })),
              links: t.links,
              zones: t.zones ?? [],
              notes: [],
              rules: t.rules,
            })
          }
          onEmpty={() => setDraft(empty)}
        />
      </Padded>
    );
  else if (service)
    body = (
      <ServiceTree
        repo={repo}
        service={service}
        templates={templates}
        catalog={catalog}
        refreshKey={String(tick)}
        dirty={dirty}
        onBack={() => setInside(null)}
        onAdapt={() => void adapt(service.id)}
        onChange={(next) =>
          setDraft({ ...draft, services: draft.services.map((s) => (s.id === next.id ? next : s)) })
        }
      />
    );
  else
    body = (
      <ReactFlowProvider>
        <Editor architecture={draft} catalog={catalog} onChange={setDraft} onEnter={setInside} />
      </ReactFlowProvider>
    );

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        icon="folder"
        title="Architecture technique"
        subtitle={
          source && (
            <span className="mono text-caption text-tx3">
              {repo} · {source.branch}
              {source.pull_request ? ` · PR #${source.pull_request} en cours` : ""}
            </span>
          )
        }
      >
        {dirty && <Badge tone="amber">Modifications non enregistrées</Badge>}
        {source?.url && (
          <Button
            size="sm"
            variant="ghost"
            icon="pullRequest"
            onClick={() => void cadence.openExternal(source.url!)}
          >
            PR #{source.pull_request}
          </Button>
        )}
        {draft && !service && (
          <Button
            size="sm"
            variant="ghost"
            icon="sparkle"
            disabled={dirty}
            title={dirty ? "Enregistrez d'abord vos modifications" : undefined}
            onClick={() => void adapt()}
          >
            Adapter le code
          </Button>
        )}
        {draft && !service && (
          <Button
            size="sm"
            variant="ghost"
            icon="sparkle"
            disabled={dirty}
            title={
              dirty
                ? "Enregistrez d'abord vos modifications"
                : "L'IA lit le code, remplit routes, tables, classes et écrans, et marque les écarts"
            }
            onClick={() => void fillSchemas()}
          >
            Schémas depuis le code
          </Button>
        )}
        {dirty && (
          <Button size="sm" variant="quiet" onClick={() => setDraft(base)}>
            Annuler les modifications
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          icon="check"
          disabled={!dirty || !draft}
          onClick={() => setSaving(true)}
        >
          Enregistrer
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon="refresh"
          iconOnly
          aria-label="Rafraîchir"
          onClick={() => setTick((t) => t + 1)}
          disabled={!repo}
        />
      </PageHeader>
      <main className="min-h-0 grow">{body}</main>
      {saving && draft && repo && (
        <SaveDialog
          repo={repo}
          architecture={draft}
          onClose={() => setSaving(false)}
          onSaved={() => {
            setSaving(false);
            setTick((t) => t + 1);
          }}
        />
      )}
    </div>
  );
}

const Padded = ({ children }: { children: ReactNode }) => (
  <div className="h-full overflow-y-auto p-5">{children}</div>
);

/** Catalogue, canvas et panneau de propriétés. */
function Editor({
  architecture,
  catalog,
  onChange,
  onEnter,
}: {
  architecture: Architecture;
  catalog: Catalog | null;
  onChange: (a: Architecture) => void;
  onEnter: (id: string) => void;
}) {
  const rf = useReactFlow();
  const box = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const latest = useRef(architecture);
  latest.current = architecture;
  const selectedCard =
    selection?.kind === "card"
      ? architecture.services.find((s) => s.id === selection.id)
      : undefined;

  // Schémas : calques, groupes dépliés, recherche, écarts, focus (survol, sinon sélection).
  const [layers, setLayers] = useState<Layers>({
    donnees: true,
    routes: true,
    classes: false,
    ecrans: true,
  });
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const [gaps, setGaps] = useState(true);
  const [allDeps, setAllDeps] = useState(false);
  const [hover, setHover] = useState<Focus>(null);
  const [hoverLink, setHoverLink] = useState<number | null>(null);
  const [sequence, setSequence] = useState<string | null>(null);
  const [sequencesOpen, setSequencesOpen] = useState(false);
  const focus: Focus =
    hover ?? (hoverLink !== null ? { kind: "link", index: hoverLink } : selectionFocus(selection));
  const result = useMemo(
    () => focusWires(architecture, focus, allDeps),
    // Le focus est une petite valeur : sa forme JSON suffit à le comparer.
    [architecture, JSON.stringify(focus), allDeps],
  );
  const seq = (architecture.sequences ?? []).find((q) => q.id === sequence) ?? null;
  const steps = useMemo(() => placeSteps(architecture, seq), [architecture, seq]);
  const wires = useMemo(() => {
    const all = [...result.wires, ...steps.flatMap((s) => (s.wire ? [s.wire] : []))];
    return [...new Map(all.map((w) => [wireKey(w), w])).values()];
  }, [result, steps]);
  const ui = useMemo<SchemaUi>(
    () => ({
      layers,
      open,
      toggle: (key) =>
        setOpen((o) => {
          const n = new Set(o);
          if (n.has(key)) n.delete(key);
          else n.add(key);
          return n;
        }),
      query,
      gaps,
      focus: result,
      selected: selectionFocus(selection),
      focusLink: hoverLink ?? (selection?.kind === "link" ? selection.index : null),
      hover: setHover,
      select: (f) => {
        if (f && f.kind !== "link") setSelection({ kind: "schema", focus: f });
      },
    }),
    [layers, open, query, gaps, result, selection, hoverLink],
  );
  const gapCount = useMemo(
    () =>
      architecture.services.reduce((n, s) => n + totalGaps(s), 0) +
      architecture.links.filter((l) => l.status).length,
    [architecture],
  );

  const center = () => {
    const r = box.current?.getBoundingClientRect();
    const p = rf.screenToFlowPosition({
      x: r ? r.left + r.width / 2 : 400,
      y: r ? r.top + r.height / 2 : 300,
    });
    // Un léger décalage aléatoire évite d'empiler les ajouts successifs.
    return { x: p.x + (Math.random() - 0.5) * 80, y: p.y + (Math.random() - 0.5) * 60 };
  };

  const drop = useCallback(
    (payload: DragPayload, at: { x: number; y: number }, onCard: string | null) => {
      const a = latest.current;
      if (payload.kind === "techno") {
        const t = catalog?.byId.get(payload.id);
        if (!t) return;
        if (onCard) {
          onChange({
            ...a,
            services: a.services.map((s) =>
              s.id === onCard && s.techno !== t.id && !(s.stack ?? []).includes(t.id)
                ? { ...s, stack: [...(s.stack ?? []), t.id] }
                : s,
            ),
          });
          return;
        }
        const card = newCard(
          a,
          { name: t.name, tech: t.name, techno: t.id, kind: kindForTechno(t.id, t.category) },
          { x: at.x - CARD_W / 2, y: at.y - CARD_H / 2 },
        );
        onChange({ ...a, services: [...a.services, card] });
        setSelection({ kind: "card", id: card.id });
      } else if (payload.kind === "card") {
        const card = newCard(
          a,
          { name: "Nouvelle carte", color: "#64748b" },
          { x: at.x - CARD_W / 2, y: at.y - CARD_H / 2 },
        );
        onChange({ ...a, services: [...a.services, card] });
        setSelection({ kind: "card", id: card.id });
      } else if (payload.kind === "zone") {
        const id = archiId("zone", takenIds(a), "zone");
        onChange({
          ...a,
          zones: [
            ...(a.zones ?? []),
            {
              id,
              name: "Zone",
              x: Math.round(at.x - 200),
              y: Math.round(at.y - 130),
              w: 400,
              h: 260,
            },
          ],
        });
        setSelection({ kind: "zone", id });
      } else {
        const id = archiId("note", takenIds(a), "note");
        onChange({
          ...a,
          notes: [
            ...(a.notes ?? []),
            { id, text: "", x: Math.round(at.x - 100), y: Math.round(at.y - 30) },
          ],
        });
        setSelection({ kind: "note", id });
      }
    },
    [catalog, onChange],
  );

  return (
    <SchemaContext.Provider value={ui}>
      <div className="flex h-full min-h-0">
        <Palette
          catalog={catalog}
          stackTarget={selectedCard?.name ?? null}
          onAdd={(p) =>
            drop(p, center(), p.kind === "techno" && selectedCard ? selectedCard.id : null)
          }
        />
        <div className="flex min-w-0 grow flex-col">
          <SchemaBar
            layers={layers}
            onLayers={setLayers}
            allDeps={allDeps}
            onAllDeps={setAllDeps}
            query={query}
            onQuery={setQuery}
            gaps={gaps}
            onGaps={setGaps}
            gapCount={gapCount}
            sequences={architecture.sequences ?? []}
            sequence={sequence}
            onSequence={setSequence}
            onEditSequences={() => setSequencesOpen(true)}
          />
          <div ref={box} className="relative min-h-0 grow bg-bg">
            {seq && (
              <StepsPanel
                sequence={seq}
                steps={steps}
                names={(id) => architecture.services.find((s) => s.id === id)?.name ?? id}
                onClose={() => setSequence(null)}
              />
            )}
            {architecture.services.length === 0 && (architecture.zones ?? []).length === 0 && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                <p className="max-w-[360px] text-center text-body-sm leading-[1.6] text-tx3">
                  Glissez des technos depuis le catalogue pour poser vos services, puis reliez-les.
                  Double-cliquez une carte pour régler son arborescence.
                </p>
              </div>
            )}
            <Canvas
              architecture={architecture}
              catalog={catalog}
              selection={selection}
              onSelect={setSelection}
              onChange={onChange}
              onEnter={onEnter}
              onDrop={drop}
              steps={steps}
              wires={wires}
              onHoverLink={setHoverLink}
            />
          </div>
        </div>
        <Inspector
          architecture={architecture}
          selection={selection}
          catalog={catalog}
          onChange={onChange}
          onSelect={setSelection}
          onEnter={onEnter}
        />
        {sequencesOpen && (
          <SequenceDialog
            architecture={architecture}
            current={sequence}
            onChange={onChange}
            onShow={setSequence}
            onClose={() => setSequencesOpen(false)}
          />
        )}
      </div>
    </SchemaContext.Provider>
  );
}

/** Aucune architecture : partir d'un modèle de système, ou d'un canvas vide. */
function Start({
  templates,
  catalog,
  onPick,
  onEmpty,
}: {
  templates: ArchiTemplate[];
  catalog: Catalog | null;
  onPick: (t: ArchiTemplate) => void;
  onEmpty: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <EmptyCard icon="folder" title="Pas encore d'architecture">
        Posez les services du projet sur un canvas (front, API, base, file…, chacun avec ses
        technos), reliez-les, puis entrez dans chaque carte pour décider où va le code : les IA s'y
        conforment, et « Adapter le code » aligne l'existant. Partez d'un modèle, ou d'un canvas
        vide.
      </EmptyCard>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
        {templates.map((t) => (
          <Card key={t.id} className="flex flex-col gap-2 p-[15px]">
            <div className="text-body font-semibold">{t.name}</div>
            <p className="text-body-sm leading-[1.5] text-tx2">{t.description}</p>
            <div className="flex flex-wrap gap-1.5">
              {t.services.map((s: ArchiService) => (
                <TechnoLogo
                  key={s.id}
                  id={s.techno}
                  label={s.tech || s.name}
                  catalog={catalog}
                  size={26}
                />
              ))}
            </div>
            <Button
              size="xs"
              variant="secondary"
              className="mt-auto self-start"
              onClick={() => onPick(t)}
            >
              Partir de ce modèle
            </Button>
          </Card>
        ))}
        <Card className="flex flex-col justify-center gap-2 p-[15px]">
          <div className="text-body font-semibold">Canvas vide</div>
          <p className="text-body-sm text-tx2">Poser soi-même cartes, zones et liens.</p>
          <Button size="xs" variant="ghost" className="self-start" onClick={onEmpty}>
            Commencer vide
          </Button>
        </Card>
      </div>
    </div>
  );
}

function SaveDialog({
  repo,
  architecture,
  onClose,
  onSaved,
}: {
  repo: string;
  architecture: Architecture;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await cadence.call("architecture_save", { repo, architecture, message: message.trim() });
      onSaved();
    } catch (e) {
      setError(isCadenceError(e) ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={520}>
      <DialogHeader title="Enregistrer l'architecture" icon="check" />
      <DialogBody className="flex flex-col gap-3">
        <Field
          label="Résumé de la modification"
          htmlFor="archi-message"
          hint="message de commit et titre de PR"
        >
          <Input
            id="archi-message"
            size="md"
            placeholder="ajout du worker d'exports"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !busy && void save()}
            autoFocus
          />
        </Field>
        <p className="text-caption leading-[1.6] text-tx3">
          architecture/architecture.json et ARCHITECTURE.md (schéma Mermaid et arborescences) sont
          commités sur une branche archi/… et une pull request est ouverte (ou complétée si une est
          déjà en cours).
        </p>
        {error && <Callout tone="danger">{error}</Callout>}
      </DialogBody>
      <DialogFooter>
        <div className="grow" />
        <Button variant="ghost" size="md" onClick={onClose}>
          Annuler
        </Button>
        <Button variant="primary" size="md" disabled={busy} onClick={() => void save()}>
          {busy ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
