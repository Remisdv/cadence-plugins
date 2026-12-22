/**
 * Vue d'ensemble de l'architecture fonctionnelle : tout le document d'un coup, et tout s'y modifie.
 * À gauche, la carte des blocs en petit (cliquer un bloc filtre la liste) et les flux ; au centre,
 * la liste groupée par bloc puis par sous-catégorie (écrans, back-end, données), sous-catégories
 * vides comprises ; à droite, l'éditeur de ce qu'on a cliqué : fonctionnalité (récit, priorité,
 * droits, issues, questions en attente), sous-catégorie (type, rôles, navigation, maquette), bloc
 * (nom, rôle, couleur, services, données, nouvelles sous-catégories) ou rôles du projet. Les
 * maquettes s'ouvrent (sur l'écran voulu) et se dessinent depuis la liste. « Ouvrir le bloc »
 * garde le parcours des écrans ; la carte des blocs (onglet « Carte ») place et relie les blocs.
 */
import { useMemo, useState, type ReactNode } from "react";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import { Badge, Button, Icon, Input, cn } from "@cadence/ui";
import {
  ACCESS_META,
  NO_OVERVIEW_FILTERS,
  PAGE_KINDS,
  PAGE_KIND_META,
  PRIORITIES,
  PRIORITY_META,
  PROGRESS_META,
  blockColor,
  blockNeed,
  featureProgress,
  featureRoles,
  isScreen,
  featuresContext,
  maquetteContext,
  newBlock,
  newFeature,
  newPage,
  overview,
  overviewStats,
  redactionContext,
  removeFeature,
  removePage,
  roleName,
  setPageKind,
  tint,
  updateBlock,
  type FBlock,
  type FFeature,
  type FPage,
  type Fonctionnel,
  type LinkedIssue,
  type OverviewFilters,
  type PageKind,
  type TechService,
} from "../../fonctionnel";
import { pending, type Question } from "../../questions";
import { EntityEditor, FeatureEditor, PageEditor, type DesignOption } from "./Bloc";
import { BacklogCount, useFeatureBacklog } from "./FeatureBacklog";
import { NeedBadge } from "./Need";
import { AddInput, BlockEditor, Chip, Panel, RolesEditor, Sub } from "./Editors";

const notifyError = (e: unknown) =>
  cadence.notify(isCadenceError(e) ? e.message : String(e), "error");

/** Questions en attente liées à une fonctionnalité (directement ou par son bloc ou ses pages). */
function questionsOf(questions: readonly Question[], b: FBlock, x: FFeature): Question[] {
  return questions.filter(
    (q) =>
      pending(q) &&
      ((q.links.features ?? []).includes(x.id) ||
        (q.links.blocks ?? []).includes(b.id) ||
        (q.links.pages ?? []).some((p) => x.pages.includes(p))),
  );
}

/** Ce qu'édite le panneau de droite. */
type Selected =
  | { kind: "feature" | "page" | "block"; id: string }
  | { kind: "entity"; block: string; index: number }
  | { kind: "roles" }
  | null;

type ItemKind = "feature" | "page" | "block";

export function Ensemble({
  repo,
  doc,
  issues,
  questions,
  services,
  designs,
  saved,
  onChange,
  onEdit,
}: {
  repo: string;
  doc: Fonctionnel;
  issues: Record<string, LinkedIssue>;
  questions: readonly Question[];
  services: TechService[];
  designs: DesignOption[];
  /** Le document affiché est celui du dépôt : l'IA peut partir de lui. */
  saved: boolean;
  onChange: (next: Fonctionnel) => void;
  /** Ouvre le bloc (parcours des écrans), la fonctionnalité sélectionnée. */
  onEdit: (block: string, feature?: string) => void;
}) {
  const [filters, setFilters] = useState<OverviewFilters>(NO_OVERVIEW_FILTERS);
  const [selected, setSelected] = useState<Selected>(null);
  const backlog = useFeatureBacklog();
  const groups = useMemo(
    () => overview(doc, issues, filters, backlog.issuesOf),
    [doc, issues, filters, backlog],
  );
  const stats = useMemo(() => overviewStats(doc, issues), [doc, issues]);
  const openQuestions = questions.filter(pending).length;
  const set = (patch: Partial<OverviewFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const ai = (action: string, context: unknown) =>
    void cadence.runAction(action, context).catch(notifyError);
  const needSave = saved ? undefined : "Enregistrez d'abord vos modifications : l'IA lit le dépôt";
  const isOn = (kind: ItemKind, id: string) =>
    selected !== null && selected.kind === kind && "id" in selected && selected.id === id;
  const toggleSel = (kind: ItemKind, id: string) =>
    setSelected(isOn(kind, id) ? null : { kind, id });
  const openMaquette = (artefact: string, screen?: string) =>
    void cadence.navigate("designs", {
      artefact,
      ...(screen ? { screen } : {}),
      from: "fonctionnel",
    });
  const addFeature = (b: FBlock, title: string) => {
    const x = newFeature(doc, title, filters.role || null);
    onChange(updateBlock(doc, b.id, (blk) => ({ ...blk, features: [...blk.features, x] })));
    setSelected({ kind: "feature", id: x.id });
  };
  const addBlock = (name: string) => {
    const bottom = Math.max(0, ...doc.blocks.map((b) => b.y));
    const b = newBlock(doc, name, { x: 80 + (doc.blocks.length % 3) * 300, y: bottom + 180 });
    onChange({ ...doc, blocks: [...doc.blocks, b] });
    setSelected({ kind: "block", id: b.id });
  };

  return (
    <div className="flex h-full min-h-0">
      <div className="min-h-0 min-w-0 grow overflow-y-auto p-5">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-tx2">
            <span>
              <b className="text-tx">{stats.features}</b> fonctionnalités
            </span>
            <span>
              <b className="text-tx">{stats.blocks}</b> blocs
            </span>
            <span>
              <b className="text-tx">{stats.pages}</b> pages
              {stats.hidden > 0 && (
                <>
                  {" "}
                  · <b className="text-tx">{stats.hidden}</b> sans écran
                </>
              )}
            </span>
            <span>
              <b className="text-tx">{stats.must}</b> indispensables
            </span>
            <span>
              <b className="text-tx">{stats.linked}</b> avec une issue ·{" "}
              <b className="text-tx">{stats.done}</b> terminées
            </span>
            {openQuestions > 0 && (
              <button
                type="button"
                className="text-amber hover:underline"
                onClick={() => void cadence.navigate("questions")}
              >
                {openQuestions} question(s) en attente
              </button>
            )}
            <Button
              size="xs"
              variant={selected?.kind === "roles" ? "secondary" : "ghost"}
              icon="user"
              className="ml-auto"
              onClick={() => setSelected(selected?.kind === "roles" ? null : { kind: "roles" })}
            >
              Rôles du projet · {doc.roles.length}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              size="sm"
              className="w-[260px]"
              placeholder="Chercher une fonctionnalité, une page…"
              value={filters.query}
              onChange={(e) => set({ query: e.target.value })}
              aria-label="Chercher une fonctionnalité"
            />
            <div className="flex flex-wrap gap-1" role="group" aria-label="Rôle">
              <FilterChip on={!filters.role} onClick={() => set({ role: "" })}>
                Tous les rôles
              </FilterChip>
              {doc.roles.map((r) => (
                <FilterChip
                  key={r.id}
                  on={filters.role === r.id}
                  onClick={() => set({ role: filters.role === r.id ? "" : r.id })}
                >
                  {r.name}
                </FilterChip>
              ))}
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Priorité">
              {PRIORITIES.map((p) => (
                <FilterChip
                  key={p}
                  on={filters.priority === p}
                  onClick={() => set({ priority: filters.priority === p ? "" : p })}
                  title={PRIORITY_META[p].hint}
                >
                  {PRIORITY_META[p].label}
                </FilterChip>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-start gap-4">
            <aside className="flex w-[300px] max-w-full shrink-0 grow-0 flex-col gap-3">
              <span className="text-tiny font-semibold tracking-wide text-tx3 uppercase">
                Blocs · cliquer pour filtrer
              </span>
              <div className="grid grid-cols-2 gap-2">
                {doc.blocks.map((b) => (
                  <BlockTile
                    key={b.id}
                    doc={doc}
                    block={b}
                    issues={issues}
                    on={filters.block === b.id}
                    dim={!!filters.block && filters.block !== b.id}
                    onClick={() => set({ block: filters.block === b.id ? "" : b.id })}
                    onOpen={() => onEdit(b.id)}
                  />
                ))}
              </div>
              <AddInput placeholder="Nouveau bloc…" label="Bloc" onAdd={addBlock} />
              {doc.flows.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-card border border-line bg-panel px-3 py-2.5">
                  <span className="text-tiny font-semibold tracking-wide text-tx3 uppercase">
                    Flux entre blocs
                  </span>
                  {doc.flows.map((fl, i) => {
                    const from = doc.blocks.find((b) => b.id === fl.from);
                    const to = doc.blocks.find((b) => b.id === fl.to);
                    if (!from || !to) return null;
                    return (
                      <span key={i} className="text-caption text-tx">
                        {from.name} <span className="text-tx3">{fl.both ? "⇄" : "→"}</span>{" "}
                        {to.name}
                        {fl.label && <span className="text-tx3"> · {fl.label}</span>}
                      </span>
                    );
                  })}
                </div>
              )}
            </aside>

            <div className="flex min-w-[480px] grow basis-0 flex-col gap-5">
              {groups.length === 0 && (
                <p className="py-6 text-body-sm text-tx3">
                  {doc.blocks.length === 0
                    ? "Aucun bloc pour l'instant : ajoutez-en un à gauche."
                    : "Aucune fonctionnalité ne correspond."}
                </p>
              )}
              {groups.map(({ block: b, sections }) => {
                const drawn = b.pages.filter((p) => b.maquette && p.maquette === b.maquette);
                return (
                  <section key={b.id} className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <button
                        type="button"
                        onClick={() => toggleSel("block", b.id)}
                        aria-pressed={isOn("block", b.id)}
                        title="Modifier le bloc : nom, rôle, couleur, services, sous-catégories, données"
                        className={cn(
                          "flex min-w-0 items-center gap-2 rounded-control px-1 text-left text-body font-semibold hover:text-clay",
                          isOn("block", b.id) ? "text-clay" : "text-tx",
                        )}
                      >
                        <span
                          className="size-2.5 shrink-0 rounded-[3px]"
                          style={{ background: blockColor(doc, b) }}
                        />
                        {b.name}
                        <Icon name="pen" size={11} className="shrink-0 text-tx3" />
                      </button>
                      <span className="min-w-0 grow basis-[200px] truncate text-caption text-tx3">
                        {b.description}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {b.maquette && (
                          <Button
                            size="xs"
                            variant="secondary"
                            icon="eye"
                            title={`${drawn.length} écran(s) dessiné(s) dans la maquette du bloc`}
                            onClick={() => openMaquette(b.maquette!)}
                          >
                            Maquette du bloc
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="ghost"
                          icon="sparkle"
                          disabled={!saved}
                          title={needSave ?? "L'IA rédige ou complète les fonctionnalités du bloc"}
                          onClick={() => ai("rediger-fonctionnel", redactionContext(repo, b.id))}
                        >
                          Rédiger
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          icon="file"
                          disabled={!saved || b.features.length === 0}
                          title={
                            needSave ??
                            "L'IA détaille les fonctionnalités du bloc en éléments du backlog"
                          }
                          onClick={() => ai("rediger-backlog", featuresContext(repo, b.id))}
                        >
                          Backlog
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          icon="sparkle"
                          disabled={!saved || b.features.length === 0}
                          title={
                            needSave ??
                            "L'IA note sur 20 le besoin client de chaque fonctionnalité du bloc, d'après les documents du projet ; vous validez"
                          }
                          onClick={() => ai("noter-besoin", redactionContext(repo, b.id))}
                        >
                          Noter
                          {blockNeed(b) !== null && (
                            <span className="mono text-tx3">· {blockNeed(b)}</span>
                          )}
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          icon="arrowRight"
                          title="Parcours des écrans du bloc"
                          onClick={() => onEdit(b.id)}
                        >
                          Ouvrir le bloc
                        </Button>
                      </span>
                    </div>
                    <div className="overflow-hidden rounded-card border border-line bg-panel">
                      {sections.map(({ page, rows }) => (
                        <div key={page?.id ?? "-"} className="border-line not-first:border-t">
                          <SectionHeader
                            block={b}
                            page={page}
                            count={rows.length}
                            on={!!page && isOn("page", page.id)}
                            canDraw={saved}
                            onSelect={page ? () => toggleSel("page", page.id) : undefined}
                            onOpenMaquette={openMaquette}
                            onDraw={() =>
                              page && ai("generer-maquette", maquetteContext(repo, b.id, page.id))
                            }
                          />
                          {rows.length === 0 ? (
                            <p className="py-2 pr-3 pl-6 text-caption text-tx3">
                              Aucune fonctionnalité ici.
                            </p>
                          ) : (
                            <ul className="divide-y divide-line">
                              {rows.map((r) => {
                                const qs = questionsOf(questions, b, r.feature);
                                const on = isOn("feature", r.feature.id);
                                return (
                                  <li key={r.feature.id}>
                                    <button
                                      type="button"
                                      onClick={() => toggleSel("feature", r.feature.id)}
                                      aria-pressed={on}
                                      className={cn(
                                        "flex w-full items-center gap-3 py-2 pr-3 pl-6 text-left hover:bg-p2",
                                        on && "bg-p3 shadow-[inset_3px_0_0_var(--color-clay)]",
                                      )}
                                    >
                                      <span className="w-[86px] shrink-0">
                                        <Badge tone={PRIORITY_META[r.feature.priority].tone}>
                                          {PRIORITY_META[r.feature.priority].label}
                                        </Badge>
                                      </span>
                                      <span
                                        className={cn(
                                          "min-w-0 grow basis-[200px] text-body-sm text-tx",
                                          r.feature.priority === "wont" && "text-tx3",
                                        )}
                                      >
                                        {r.feature.title}
                                      </span>
                                      <span
                                        className="w-[150px] shrink-0 truncate text-caption text-tx3"
                                        title={
                                          r.also.length
                                            ? `Aussi dans : ${r.also.join(", ")}`
                                            : undefined
                                        }
                                      >
                                        {r.also.length > 0 && `aussi : ${r.also.join(" · ")}`}
                                      </span>
                                      <span className="flex w-[170px] shrink-0 flex-wrap gap-1">
                                        {featureRoles(r.feature).map((x) => (
                                          <RolePill key={x.id} doc={doc} {...x} />
                                        ))}
                                      </span>
                                      <span className="flex w-[44px] shrink-0 items-center">
                                        <NeedBadge
                                          need={r.feature.need}
                                          note={r.feature.need_note}
                                        />
                                      </span>
                                      <span className="flex w-[56px] shrink-0 items-center">
                                        <BacklogCount feature={r.feature.id} />
                                      </span>
                                      <span className="flex w-[92px] shrink-0 items-center gap-1.5 text-caption text-tx2">
                                        <span
                                          className="size-2 shrink-0 rounded-full"
                                          style={{ background: PROGRESS_META[r.progress].dot }}
                                        />
                                        {PROGRESS_META[r.progress].label}
                                      </span>
                                      <span
                                        className="w-[30px] shrink-0 text-right text-caption text-amber"
                                        title={
                                          qs.length
                                            ? `${qs.length} question(s) en attente`
                                            : undefined
                                        }
                                      >
                                        {qs.length > 0 && `? ${qs.length}`}
                                      </span>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      ))}
                      <div className="border-t border-line px-3 py-2">
                        <AddInput
                          placeholder={`Nouvelle fonctionnalité dans ${b.name}…`}
                          label="Ajouter"
                          onAdd={(title) => addFeature(b, title)}
                        />
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {selected && (
        <aside className="relative w-[360px] shrink-0 overflow-y-auto border-l border-line bg-panel">
          <Button
            size="xs"
            variant="ghost"
            icon="close"
            iconOnly
            aria-label="Fermer le panneau"
            className="absolute top-3 right-3 z-10"
            onClick={() => setSelected(null)}
          />
          <SidePanel
            repo={repo}
            doc={doc}
            selected={selected}
            issues={issues}
            questions={questions}
            services={services}
            designs={designs}
            saved={saved}
            onChange={onChange}
            onSelect={setSelected}
            onAi={ai}
            onOpenMaquette={openMaquette}
          />
        </aside>
      )}
    </div>
  );
}

/** Panneau de droite : l'éditeur de la fonctionnalité, de la sous-catégorie, du bloc… */
function SidePanel({
  repo,
  doc,
  selected,
  issues,
  questions,
  services,
  designs,
  saved,
  onChange,
  onSelect,
  onAi,
  onOpenMaquette,
}: {
  repo: string;
  doc: Fonctionnel;
  selected: NonNullable<Selected>;
  issues: Record<string, LinkedIssue>;
  questions: readonly Question[];
  services: TechService[];
  designs: DesignOption[];
  saved: boolean;
  onChange: (next: Fonctionnel) => void;
  onSelect: (s: Selected) => void;
  onAi: (action: string, context: unknown) => void;
  onOpenMaquette: (artefact: string, screen?: string) => void;
}) {
  const setBlock = (id: string, edit: (b: FBlock) => FBlock) =>
    onChange(updateBlock(doc, id, edit));
  if (selected.kind === "roles")
    return (
      <Panel title="Rôles du projet" icon="user">
        <RolesEditor doc={doc} onChange={onChange} />
      </Panel>
    );
  if (selected.kind === "entity") {
    const b = doc.blocks.find((x) => x.id === selected.block);
    if (!b) return null;
    return (
      <EntityEditor
        key={`${b.id}:${selected.index}`}
        block={b}
        index={selected.index}
        onChange={(next) => setBlock(b.id, () => next)}
        onRemoved={() => onSelect({ kind: "block", id: b.id })}
      />
    );
  }
  if (selected.kind === "feature") {
    const b = doc.blocks.find((blk) => blk.features.some((f) => f.id === selected.id));
    const x = b?.features.find((f) => f.id === selected.id);
    if (!b || !x) return null;
    const qs = questionsOf(questions, b, x);
    return (
      <>
        <FeatureEditor
          key={x.id}
          doc={doc}
          block={b}
          feature={x}
          issues={issues}
          canAsk={saved}
          onChange={(next) =>
            setBlock(b.id, (blk) => ({
              ...blk,
              features: blk.features.map((f) => (f.id === x.id ? next : f)),
            }))
          }
          onRemove={() => {
            onChange(removeFeature(doc, x.id));
            onSelect(null);
          }}
          onAskIssues={() => onAi("rediger-backlog", featuresContext(repo, b.id, [x.id]))}
          onOpenIssue={(n) =>
            void cadence.navigate("issue", { repo, number: String(n), from: "fonctionnel" })
          }
        />
        <div className="flex flex-col gap-1.5 border-t border-line p-4 text-body-sm">
          <Sub>Questions en attente</Sub>
          {qs.length === 0 ? (
            <span className="text-caption text-tx3">Aucune.</span>
          ) : (
            qs.map((q) => (
              <button
                key={q.number}
                type="button"
                className="flex gap-2 text-left hover:text-clay"
                onClick={() => void cadence.navigate("questions")}
              >
                <span className="mono shrink-0 text-caption text-amber">Q{q.number}</span>
                <span className="text-tx">{q.text}</span>
              </button>
            ))
          )}
        </div>
      </>
    );
  }
  if (selected.kind === "page") {
    const b = doc.blocks.find((blk) => blk.pages.some((p) => p.id === selected.id));
    const p = b?.pages.find((x) => x.id === selected.id);
    if (!b || !p) return null;
    return (
      <PageEditor
        key={p.id}
        doc={doc}
        block={b}
        page={p}
        designs={designs}
        canGenerate={saved}
        onChange={(next) =>
          setBlock(b.id, (blk) => ({
            ...blk,
            pages: blk.pages.map((x) => (x.id === p.id ? next : x)),
          }))
        }
        onKind={(kind) => onChange(setPageKind(doc, p.id, kind))}
        onRemove={() => {
          onChange(removePage(doc, p.id));
          onSelect(null);
        }}
        onOpenFeature={(id) => onSelect({ kind: "feature", id })}
        onGenerate={() => onAi("generer-maquette", maquetteContext(repo, b.id, p.id))}
        onOpenMaquette={onOpenMaquette}
      />
    );
  }
  const b = doc.blocks.find((x) => x.id === selected.id);
  if (!b) return null;
  return (
    <BlockPanel
      key={b.id}
      doc={doc}
      block={b}
      issues={issues}
      services={services}
      onChange={onChange}
      onSelect={onSelect}
      onOpenMaquette={onOpenMaquette}
    />
  );
}

/** Bloc : maquette, propriétés, sous-catégories et données (ajouts compris). */
function BlockPanel({
  doc,
  block: b,
  issues,
  services,
  onChange,
  onSelect,
  onOpenMaquette,
}: {
  doc: Fonctionnel;
  block: FBlock;
  issues: Record<string, LinkedIssue>;
  services: TechService[];
  onChange: (next: Fonctionnel) => void;
  onSelect: (s: Selected) => void;
  onOpenMaquette: (artefact: string, screen?: string) => void;
}) {
  const [kind, setKind] = useState<PageKind>("ecran");
  const setBlock = (edit: (x: FBlock) => FBlock) => onChange(updateBlock(doc, b.id, edit));
  const screens = b.pages.filter(isScreen);
  const drawn = screens.filter((p) => b.maquette && p.maquette === b.maquette);
  return (
    <Panel title="Bloc" icon="layers">
      <div className="flex flex-col gap-1.5">
        <Sub>Maquette du bloc</Sub>
        {b.maquette ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-caption leading-[1.5] text-tx2">
              {drawn.length} écran(s) sur {screens.length} dessiné(s) dans l'app cliquable du bloc.
            </span>
            <Button
              size="sm"
              variant="secondary"
              icon="eye"
              className="self-start"
              onClick={() => onOpenMaquette(b.maquette!)}
            >
              Ouvrir la maquette
            </Button>
          </div>
        ) : (
          <span className="text-caption leading-[1.5] text-tx3">
            Pas encore de maquette : « Dessiner » sur un écran de la liste la crée, les écrans
            suivants s'y ajoutent.
          </span>
        )}
      </div>
      <BlockEditor
        block={b}
        services={services}
        issues={issues}
        onChange={(next) => setBlock(() => next)}
      />
      <div className="flex flex-col gap-1.5">
        <Sub>Sous-catégories · {b.pages.length}</Sub>
        {b.pages.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {b.pages.map((p) => (
              <Chip key={p.id} onClick={() => onSelect({ kind: "page", id: p.id })}>
                {p.name}
                {!isScreen(p) && ` · ${PAGE_KIND_META[p.kind].label}`}
              </Chip>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-1" role="group" aria-label="Type de la sous-catégorie">
          {PAGE_KINDS.map((k) => (
            <Chip key={k} on={kind === k} onClick={() => setKind(k)} title={PAGE_KIND_META[k].hint}>
              {PAGE_KIND_META[k].label}
            </Chip>
          ))}
        </div>
        <AddInput
          placeholder={PAGE_KIND_META[kind].placeholder}
          label="Ajouter"
          onAdd={(name) => {
            const p = newPage(doc, name, [], kind);
            setBlock((blk) => ({ ...blk, pages: [...blk.pages, p] }));
            onSelect({ kind: "page", id: p.id });
          }}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Sub>Données · {b.entities.length}</Sub>
        {b.entities.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {b.entities.map((e, i) => (
              <Chip
                key={i}
                title={e.fields.join(", ") || undefined}
                onClick={() => onSelect({ kind: "entity", block: b.id, index: i })}
              >
                {e.name || "Entité"}
              </Chip>
            ))}
          </div>
        )}
        <AddInput
          placeholder="Nouvelle entité (Commande, Client…)"
          label="Ajouter"
          onAdd={(name) => {
            setBlock((blk) => ({
              ...blk,
              entities: [...blk.entities, { name, fields: [], description: "" }],
            }));
            onSelect({ kind: "entity", block: b.id, index: b.entities.length });
          }}
        />
      </div>
    </Panel>
  );
}

/** En-tête d'une sous-catégorie : la modifier, ouvrir ou dessiner son écran dans la maquette. */
function SectionHeader({
  block: b,
  page,
  count,
  on,
  canDraw,
  onSelect,
  onOpenMaquette,
  onDraw,
}: {
  block: FBlock;
  page: FPage | null;
  count: number;
  on: boolean;
  canDraw: boolean;
  onSelect?: () => void;
  onOpenMaquette: (artefact: string, screen?: string) => void;
  onDraw: () => void;
}) {
  const meta = page ? PAGE_KIND_META[page.kind] : null;
  const inBlock = !!page?.maquette && page.maquette === b.maquette;
  const label: ReactNode = (
    <>
      <Icon name={meta?.icon ?? "folder"} size={12} className="shrink-0 text-tx3" />
      <span
        className={cn("truncate text-caption font-semibold", page ? "text-tx" : "text-tx3")}
        title={page?.description || undefined}
      >
        {page?.name ?? "Sans sous-catégorie"}
      </span>
      {page && !isScreen(page) && <Badge tone="muted">{meta!.label}</Badge>}
      <span className="text-caption text-tx3">{count}</span>
    </>
  );
  return (
    <div
      className={cn(
        "flex min-h-[30px] items-center gap-2 border-b border-line bg-p2 px-3 py-1",
        on && "bg-p3 shadow-[inset_3px_0_0_var(--color-clay)]",
      )}
    >
      {onSelect ? (
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={on}
          title="Modifier la sous-catégorie : type, rôles, navigation, maquette"
          className="flex min-w-0 grow items-center gap-2 text-left hover:underline"
        >
          {label}
        </button>
      ) : (
        <span className="flex min-w-0 grow items-center gap-2">{label}</span>
      )}
      {page &&
        isScreen(page) &&
        (page.maquette ? (
          <Button
            size="xs"
            variant="ghost"
            icon="eye"
            title={
              inBlock
                ? "Ouvrir la maquette du bloc sur cet écran"
                : "Ouvrir la maquette de cet écran"
            }
            onClick={() => onOpenMaquette(page.maquette!, inBlock ? page.id : undefined)}
          >
            Voir l'écran
          </Button>
        ) : (
          <Button
            size="xs"
            variant="ghost"
            icon="sparkle"
            disabled={!canDraw}
            title={
              !canDraw
                ? "Enregistrez d'abord vos modifications : l'IA lit le dépôt"
                : b.maquette
                  ? "L'IA ajoute cet écran à la maquette du bloc"
                  : "L'IA crée la maquette du bloc avec cet écran"
            }
            onClick={onDraw}
          >
            Dessiner
          </Button>
        ))}
    </div>
  );
}

function FilterChip({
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
        "h-[26px] rounded-full border px-2.5 text-caption",
        on ? "border-clay-line bg-clay-d text-clay" : "border-line text-tx2 hover:text-tx",
      )}
    >
      {children}
    </button>
  );
}

function RolePill({
  doc,
  id,
  access,
  story,
}: {
  doc: Fonctionnel;
  id: string;
  access?: keyof typeof ACCESS_META;
  story: boolean;
}) {
  const name = roleName(doc, id);
  const title = `${name}${story ? " (porte la fonctionnalité)" : ""}${access ? ` · ${ACCESS_META[access].label.toLowerCase()}` : ""}`;
  return (
    <span
      title={title}
      className={cn(
        "inline-flex max-w-[160px] items-center gap-1 truncate rounded-full px-1.5 py-px text-tiny",
        story ? "bg-clay-d font-semibold text-clay" : "bg-p3 text-tx2",
      )}
    >
      {name}
      {access && <span className="opacity-70">{ACCESS_META[access].short}</span>}
    </span>
  );
}

function BlockTile({
  doc,
  block: b,
  issues,
  on,
  dim,
  onClick,
  onOpen,
}: {
  doc: Fonctionnel;
  block: FBlock;
  issues: Record<string, LinkedIssue>;
  on: boolean;
  dim: boolean;
  onClick: () => void;
  onOpen: () => void;
}) {
  const color = blockColor(doc, b);
  const screens = b.pages.filter(isScreen).length;
  const hidden = b.pages.length - screens;
  const backlog = useFeatureBacklog();
  const done = b.features.filter(
    (x) => featureProgress(x, issues, backlog.issuesOf(x.id)) === "terminee",
  ).length;
  const pct = b.features.length ? Math.round((done / b.features.length) * 100) : 0;
  return (
    <div
      className={cn(
        "group relative flex flex-col gap-1.5 rounded-card border bg-panel p-2.5 transition-opacity",
        dim && "opacity-50",
      )}
      style={{ borderColor: on ? color : undefined, background: on ? tint(color, 10) : undefined }}
    >
      <button
        type="button"
        onClick={onClick}
        aria-pressed={on}
        className="flex flex-col gap-1.5 text-left"
        title={b.description || undefined}
      >
        <span className="flex items-start gap-1.5 pr-5 leading-tight text-body-sm font-semibold text-tx">
          <span className="mt-0.5 size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
          <span className="line-clamp-2">{b.name}</span>
        </span>
        <span className="text-tiny text-tx3">
          {[
            `${b.features.length} fonct.`,
            screens > 0 && `${screens} écran(s)`,
            hidden > 0 && `${hidden} sans écran`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <span
          className="h-1 overflow-hidden rounded-full bg-p3"
          title={`${done} terminée(s) sur ${b.features.length}`}
        >
          <span className="block h-1 rounded-full bg-green" style={{ width: `${pct}%` }} />
        </span>
      </button>
      <button
        type="button"
        onClick={onOpen}
        className="absolute top-2 right-2 text-tx3 hover:text-clay"
        aria-label={`Ouvrir le bloc ${b.name}`}
        title="Ouvrir le bloc"
      >
        <Icon name="arrowRight" size={13} />
      </button>
    </div>
  );
}
