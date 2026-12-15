/**
 * Vue d'ensemble de l'architecture fonctionnelle : on voit d'un coup toutes les fonctionnalités,
 * leur bloc, leurs pages, leurs rôles, leur avancement et leurs questions ouvertes. À gauche, la
 * carte des blocs en petit (cliquer un bloc filtre la liste) et les flux ; à droite, la liste
 * complète groupée par bloc puis par sous-catégorie (écrans, back-end, données) ; un clic sur
 * une fonctionnalité ouvre son détail. On modifie dans le
 * bloc (« Modifier dans le bloc ») ou sur la carte (onglet « Carte »).
 */
import { useMemo, useState } from "react";
import { cadence } from "@cadence/plugin-sdk";
import { Badge, Button, Icon, Input, cn } from "@cadence/ui";
import {
  ACCESS_META,
  NO_OVERVIEW_FILTERS,
  PAGE_KIND_META,
  PRIORITIES,
  PRIORITY_META,
  PROGRESS_META,
  blockColor,
  featureProgress,
  featureRoles,
  isScreen,
  overview,
  overviewStats,
  roleName,
  storyText,
  tint,
  type FBlock,
  type FFeature,
  type FPage,
  type Fonctionnel,
  type LinkedIssue,
  type OverviewFilters,
} from "../../fonctionnel";
import { pending, type Question } from "../../questions";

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

export function Ensemble({
  doc,
  issues,
  questions,
  onEdit,
}: {
  doc: Fonctionnel;
  issues: Record<string, LinkedIssue>;
  questions: readonly Question[];
  /** Ouvre le bloc, la fonctionnalité sélectionnée. */
  onEdit: (block: string, feature?: string) => void;
}) {
  const [filters, setFilters] = useState<OverviewFilters>(NO_OVERVIEW_FILTERS);
  const [selected, setSelected] = useState<string | null>(null);
  const groups = useMemo(() => overview(doc, issues, filters), [doc, issues, filters]);
  const stats = useMemo(() => overviewStats(doc, issues), [doc, issues]);
  const openQuestions = questions.filter(pending).length;
  const set = (patch: Partial<OverviewFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const found =
    groups
      .flatMap((g) => g.sections.flatMap((s) => s.rows))
      .find((r) => r.feature.id === selected) ?? null;

  return (
    <div className="relative flex h-full min-h-0">
      <div className="min-h-0 grow overflow-y-auto p-5">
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
            <aside className="flex w-[340px] max-w-full shrink-0 grow-0 flex-col gap-3">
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

            <div className="flex min-w-[520px] grow basis-0 flex-col gap-4">
              {groups.length === 0 && (
                <p className="py-6 text-body-sm text-tx3">
                  {stats.features === 0
                    ? "Aucune fonctionnalité pour l'instant : ouvrez un bloc pour en ajouter."
                    : "Aucune fonctionnalité ne correspond."}
                </p>
              )}
              {groups.map(({ block: b, sections }) => (
                <section key={b.id} className="flex flex-col gap-1.5">
                  <h2 className="flex items-center gap-2 text-body font-semibold text-tx">
                    <span
                      className="size-2.5 shrink-0 rounded-[3px]"
                      style={{ background: blockColor(doc, b) }}
                    />
                    {b.name}
                    <span className="truncate text-caption font-normal text-tx3">
                      {b.description}
                    </span>
                    <button
                      type="button"
                      className="ml-auto shrink-0 text-caption font-normal text-tx3 hover:text-clay"
                      onClick={() => onEdit(b.id)}
                    >
                      Ouvrir le bloc
                    </button>
                  </h2>
                  <div className="overflow-hidden rounded-card border border-line bg-panel">
                    {sections.map(({ page, rows }) => (
                      <div key={page?.id ?? "-"} className="border-line not-first:border-t">
                        <SectionHeader page={page} count={rows.length} />
                        <ul className="divide-y divide-line">
                          {rows.map((r) => {
                            const qs = questionsOf(questions, b, r.feature);
                            const on = selected === r.feature.id;
                            return (
                              <li key={r.feature.id}>
                                <button
                                  type="button"
                                  onClick={() => setSelected(on ? null : r.feature.id)}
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
                                      qs.length ? `${qs.length} question(s) en attente` : undefined
                                    }
                                  >
                                    {qs.length > 0 && `? ${qs.length}`}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </div>
      </div>

      {found && (
        <Detail
          doc={doc}
          block={found.block}
          feature={found.feature}
          issues={issues}
          questions={questionsOf(questions, found.block, found.feature)}
          onClose={() => setSelected(null)}
          onEdit={() => onEdit(found.block.id, found.feature.id)}
        />
      )}
    </div>
  );
}

/** En-tête d'une sous-catégorie du bloc : écran, back-end, données, ou aucune. */
function SectionHeader({ page, count }: { page: FPage | null; count: number }) {
  const meta = page ? PAGE_KIND_META[page.kind] : null;
  return (
    <div className="flex items-center gap-2 border-b border-line bg-p2 px-3 py-1.5">
      <Icon name={meta?.icon ?? "folder"} size={12} className="shrink-0 text-tx3" />
      <span
        className={cn("truncate text-caption font-semibold", page ? "text-tx" : "text-tx3")}
        title={page?.description || undefined}
      >
        {page?.name ?? "Sans sous-catégorie"}
      </span>
      {page && !isScreen(page) && <Badge tone="muted">{meta!.label}</Badge>}
      <span className="text-caption text-tx3">{count}</span>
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
  const done = b.features.filter((x) => featureProgress(x, issues) === "terminee").length;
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

function Detail({
  doc,
  block: b,
  feature: x,
  issues,
  questions,
  onClose,
  onEdit,
}: {
  doc: Fonctionnel;
  block: FBlock;
  feature: FFeature;
  issues: Record<string, LinkedIssue>;
  questions: Question[];
  onClose: () => void;
  onEdit: () => void;
}) {
  const story = storyText(doc, x);
  const progress = featureProgress(x, issues);
  return (
    <aside
      className="absolute inset-y-0 right-0 z-10 flex w-[380px] max-w-full flex-col border-l border-line bg-panel shadow-xl"
      aria-label={`Détail : ${x.title}`}
    >
      <div className="flex items-start gap-2 border-b border-line px-4 py-3">
        <div className="flex min-w-0 grow flex-col gap-1">
          <span className="flex items-center gap-1.5 text-caption text-tx3">
            <span
              className="size-2 shrink-0 rounded-[3px]"
              style={{ background: blockColor(doc, b) }}
            />
            {b.name}
          </span>
          <h3 className="text-body font-semibold text-tx">{x.title}</h3>
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge tone={PRIORITY_META[x.priority].tone}>{PRIORITY_META[x.priority].label}</Badge>
            <span className="flex items-center gap-1.5 text-caption text-tx2">
              <span
                className="size-2 rounded-full"
                style={{ background: PROGRESS_META[progress].dot }}
              />
              {PROGRESS_META[progress].label}
            </span>
          </span>
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon="close"
          iconOnly
          aria-label="Fermer"
          onClick={onClose}
        />
      </div>
      <div className="flex min-h-0 grow flex-col gap-4 overflow-y-auto px-4 py-3 text-body-sm">
        {story && <p className="text-tx">{story}</p>}
        <DetailSection title="Qui">
          <div className="flex flex-col gap-1">
            {featureRoles(x).map((r) => (
              <span key={r.id} className="flex items-center gap-2">
                <RolePill doc={doc} {...r} />
                <span className="text-caption text-tx3">
                  {r.story ? "porte la fonctionnalité" : ""}
                  {r.story && r.access ? " · " : ""}
                  {r.access ? ACCESS_META[r.access].label.toLowerCase() : ""}
                </span>
              </span>
            ))}
            {featureRoles(x).length === 0 && <span className="text-tx3">Aucun rôle indiqué.</span>}
          </div>
        </DetailSection>
        <DetailSection title="Où">
          {x.pages.length ? (
            <div className="flex flex-col gap-1">
              {x.pages.map((id) => {
                const p = doc.blocks.flatMap((blk) => blk.pages).find((y) => y.id === id);
                const meta = PAGE_KIND_META[p?.kind ?? "ecran"];
                return (
                  <span key={id} className="flex items-center gap-1.5 text-tx">
                    <Icon name={meta.icon} size={12} className="shrink-0 text-tx3" />
                    {p?.name ?? id}
                    <span className="text-caption text-tx3">{meta.label}</span>
                  </span>
                );
              })}
            </div>
          ) : (
            <span className="text-tx3">Sans sous-catégorie.</span>
          )}
        </DetailSection>
        {x.criteria.length > 0 && (
          <DetailSection title="Critères d'acceptation">
            <ul className="flex list-disc flex-col gap-1 pl-4 text-tx">
              {x.criteria.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </DetailSection>
        )}
        <DetailSection title="Issues">
          {x.issues.length === 0 ? (
            <span className="text-tx3">Aucune issue liée.</span>
          ) : (
            <div className="flex flex-col gap-1">
              {x.issues.map((n) => {
                const i = issues[String(n)];
                return (
                  <button
                    key={n}
                    type="button"
                    className="flex items-center gap-2 text-left hover:text-clay"
                    disabled={!i}
                    onClick={() => i && void cadence.openExternal(i.url)}
                  >
                    <span className="mono text-caption text-tx3">#{n}</span>
                    <span className="truncate text-tx">{i?.title ?? "issue introuvable"}</span>
                    {i && (
                      <Badge tone={i.state === "closed" ? "green" : "neutral"}>
                        {i.state === "closed" ? "fermée" : "ouverte"}
                      </Badge>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </DetailSection>
        <DetailSection title="Questions en attente">
          {questions.length === 0 ? (
            <span className="text-tx3">Aucune.</span>
          ) : (
            <div className="flex flex-col gap-1.5">
              {questions.map((q) => (
                <button
                  key={q.number}
                  type="button"
                  className="flex gap-2 text-left hover:text-clay"
                  onClick={() => void cadence.navigate("questions")}
                >
                  <span className="mono shrink-0 text-caption text-amber">Q{q.number}</span>
                  <span className="text-tx">{q.text}</span>
                </button>
              ))}
            </div>
          )}
        </DetailSection>
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
        <Button size="sm" variant="primary" icon="pen" onClick={onEdit}>
          Modifier dans le bloc
        </Button>
      </div>
    </aside>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="text-tiny font-semibold tracking-wide text-tx3 uppercase">{title}</h4>
      {children}
    </section>
  );
}
