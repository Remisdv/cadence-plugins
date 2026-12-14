/**
 * Roadmap en Gantt, comme le Planning : une ligne par **projet** (un ensemble d'issues ; un
 * « jalon » côté données et outils), une barre de son début à son échéance (dates saisies, sinon
 * estimées au rythme des sprints, en pointillé) remplie selon les issues faites ; échelle jour,
 * semaine ou mois. Un clic sur une ligne ouvre le détail à droite : où en est le projet, ses
 * issues (assignés, faite ou pas), et tout ce qui le modifie (dates, ranger des issues, « Proposer
 * des issues », « Mettre dans le sprint en cours »). Dernière ligne : les issues sans projet.
 * L'ordre des projets décide toujours du remplissage des sprints.
 * Données : `roadmap` ; modifications : `jalon_save`, `jalon_delete`, `jalon_issues`,
 * `sprint_issues`.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
  Icon,
  Input,
  ProgressBar,
  Select,
  StatusDot,
  Textarea,
  cn,
} from "@cadence/ui";
import {
  issueStatuses,
  type JalonIssue,
  type JalonView,
  type RoadmapPlan,
  type SprintIssuesResult,
} from "../domain";
import {
  EmptyCard,
  Loading,
  NoRepos,
  PageHeader,
  RepoHeading,
  SegmentedTabs,
  SelectionLabel,
  TextLink,
  ToolError,
  openIssue,
} from "../components";
import { AvatarStack } from "../AssigneePicker";
import { addDays, dayWidth, daysBetween, isWeekend, monthBands, ticks, type Zoom } from "../gantt";
import { jalonSorts, sortIssues, sortJalonIssues, type JalonSort } from "../issues";
import { compareVersions, estimateRange, formatDate, plural } from "../planning";
import { progressOf, projectBar, relativeDays, roadmapRange } from "../roadmap";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";

const zooms: { id: Zoom; label: string }[] = [
  { id: "day", label: "Jours" },
  { id: "week", label: "Semaines" },
  { id: "month", label: "Mois" },
];

export function RoadmapView() {
  const { repos, repo, shown, ready, error } = useSelection();
  const [tick, setTick] = useState(0);
  const [zoom, setZoom] = useState<Zoom>("week");
  const [creating, setCreating] = useState<string | null>(null);
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        icon="roadmap"
        title="Roadmap"
        subtitle={repos && <SelectionLabel repo={repo} count={shown.length} />}
      >
        <SegmentedTabs items={zooms} value={zoom} onChange={setZoom} label="Échelle" />
        {repo && (
          <Button size="sm" variant="primary" icon="plus" onClick={() => setCreating(repo)}>
            Nouveau projet
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          icon="refresh"
          iconOnly
          aria-label="Rafraîchir"
          onClick={() => setTick((t) => t + 1)}
          disabled={!ready}
        />
      </PageHeader>
      <main className="min-h-0 grow overflow-y-auto p-5">
        {error && <ToolError message={error.message} />}
        {repos && repos.length === 0 && <NoRepos />}
        <div className="flex flex-col gap-8">
          {shown.map((r) => (
            <RepoRoadmap
              key={r}
              repo={r}
              heading={!repo}
              refreshKey={String(tick)}
              zoom={zoom}
              creating={creating === r}
              onCreate={() => setCreating(r)}
              onCreateDone={() => setCreating(null)}
            />
          ))}
        </div>
      </main>
    </div>
  );
}

/** Appelle un outil de projet puis recharge la roadmap ; l'erreur est rendue en français. */
function useJalonAction(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (tool: string, args: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await cadence.call(tool, args);
      onDone();
    } catch (e) {
      setError(isCadenceError(e) ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

type Editing =
  | { kind: "jalon"; jalon: JalonView | null }
  | { kind: "issues"; jalon: JalonView }
  | { kind: "sprint"; jalon: JalonView; version: string };

/** Ligne choisie : un projet (son id), ou les issues sans projet. */
const UNASSIGNED = "__sans-projet__";

function RepoRoadmap({
  repo,
  heading,
  refreshKey,
  zoom,
  creating,
  onCreate,
  onCreateDone,
}: {
  repo: string;
  heading: boolean;
  refreshKey: string;
  zoom: Zoom;
  creating: boolean;
  onCreate: () => void;
  onCreateDone: () => void;
}) {
  const { data, error, loading, reload } = useTool<RoadmapPlan>("roadmap", { repo }, refreshKey);
  const plan = data?.repo === repo ? data : null;
  const action = useJalonAction(reload);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const current = plan?.started
    ? (plan.sprints.find((s) => s.state === "current")?.version ?? null)
    : null;

  const move = (j: JalonView, by: number) => {
    const at = (plan?.jalons.findIndex((x) => x.id === j.id) ?? 0) + by;
    void action.run("jalon_save", { repo, id: j.id, name: j.name, position: Math.max(0, at) });
  };
  const propose = (j: JalonView) =>
    cadence
      .runAction("proposer-issues", { type: "jalon", repo, jalon: j.id, jalon_name: j.name })
      .catch((e: unknown) => cadence.notify(isCadenceError(e) ? e.message : String(e), "error"));
  const closeAndReload = () => {
    setEditing(null);
    onCreateDone();
    reload();
  };

  let body: ReactNode;
  if (error) body = <ToolError message={error.message} className="mb-0" />;
  else if (!plan) body = loading ? <Loading label="Calcul de la roadmap…" /> : null;
  else if (plan.jalons.length === 0 && plan.unassigned.length === 0)
    body = (
      <EmptyCard icon="roadmap" title="Aucun projet pour l'instant">
        Un projet regroupe les issues d'un objectif (« MVP privé », « Bêta publique ») : fixez son
        début et son échéance, la roadmap le place sur le calendrier et montre son avancement.
        Créez-en un avec « Nouveau projet », ou laissez le skill « Créer des issues depuis un
        document » ranger les issues qu'il crée.
      </EmptyCard>
    );
  else {
    const index = plan.jalons.findIndex((j) => j.id === selected);
    const jalon = index >= 0 ? plan.jalons[index]! : null;
    body = (
      <div className="flex flex-col gap-3">
        {action.error && <Callout tone="danger">{action.error}</Callout>}
        {!plan.started && plan.jalons.every((j) => !j.start && !j.due) && (
          <p className="text-caption text-tx3">
            Donnez des dates aux projets dans leur détail, ou démarrez les sprints pour les estimer.{" "}
            <TextLink onClick={() => void cadence.navigate("sprint")}>Démarrer le projet</TextLink>
          </p>
        )}
        <div className="flex items-start gap-4">
          <div className="min-w-0 grow">
            <RoadmapGantt
              plan={plan}
              zoom={zoom}
              selected={selected}
              onSelect={(id) => setSelected((s) => (s === id ? null : id))}
            />
          </div>
          {jalon && (
            <ProjectPanel
              key={jalon.id}
              repo={repo}
              jalon={jalon}
              today={plan.today}
              started={plan.started}
              first={index === 0}
              last={index === plan.jalons.length - 1}
              busy={action.busy}
              currentSprint={current}
              onClose={() => setSelected(null)}
              onEdit={() => setEditing({ kind: "jalon", jalon })}
              onAddIssues={() => setEditing({ kind: "issues", jalon })}
              onRemoveIssue={(n) =>
                void action.run("jalon_issues", { repo, id: jalon.id, remove: [n] })
              }
              onMove={(by) => move(jalon, by)}
              onPropose={() => void propose(jalon)}
              onToSprint={() => current && setEditing({ kind: "sprint", jalon, version: current })}
            />
          )}
          {selected === UNASSIGNED && (
            <UnassignedPanel plan={plan} onClose={() => setSelected(null)} />
          )}
        </div>
      </div>
    );
  }

  return (
    <section>
      {heading && (
        <RepoHeading repo={repo}>
          <Button size="xs" variant="secondary" icon="plus" onClick={onCreate}>
            Nouveau projet
          </Button>
        </RepoHeading>
      )}
      {body}
      {(creating || editing?.kind === "jalon") && (
        <JalonDialog
          repo={repo}
          jalon={editing?.kind === "jalon" ? editing.jalon : null}
          onClose={() => {
            setEditing(null);
            onCreateDone();
          }}
          onSaved={closeAndReload}
        />
      )}
      {editing?.kind === "issues" && plan && (
        <IssuesDialog
          repo={repo}
          jalon={editing.jalon}
          plan={plan}
          onClose={() => setEditing(null)}
          onSaved={closeAndReload}
        />
      )}
      {editing?.kind === "sprint" && (
        <ToSprintDialog
          repo={repo}
          jalon={editing.jalon}
          version={editing.version}
          onClose={() => setEditing(null)}
          onChanged={reload}
        />
      )}
    </section>
  );
}

const ROW = 38;
const HEADER = 46;
const LABEL = 260;

const shortDate = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const fmt = (iso: string) => shortDate.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));

/**
 * Le Gantt : graduations du zoom (mois, puis jours, lundis ou mois), une ligne par projet avec sa
 * barre remplie selon les issues faites, puis la ligne des issues sans projet.
 */
function RoadmapGantt({
  plan,
  zoom,
  selected,
  onSelect,
}: {
  plan: RoadmapPlan;
  zoom: Zoom;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const dw = dayWidth[zoom];
  const scroller = useRef<HTMLDivElement>(null);
  // Largeur disponible : la frise va au moins jusqu'au bord droit de la carte.
  const [avail, setAvail] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setAvail(el.clientWidth));
    observer.observe(el);
    setAvail(el.clientWidth);
    return () => observer.disconnect();
  }, []);
  const range = useMemo(() => {
    const r = roadmapRange(plan, zoom);
    return { start: r.start, days: Math.max(r.days, Math.ceil((avail - LABEL) / dw)) };
  }, [plan, zoom, avail, dw]);
  const width = range.days * dw;
  const x = (iso: string) => daysBetween(range.start, iso) * dw;
  const rows = plan.jalons.length + (plan.unassigned.length > 0 ? 1 : 0);

  // Ouvre la vue sur aujourd'hui (au chargement et à chaque changement d'échelle).
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, daysBetween(range.start, plan.today) * dw - 160);
  }, [range.start, plan.today, dw]);

  const todayX = x(plan.today);
  const bands = zoom === "month" ? [] : monthBands(range.start, range.days);
  const marks = ticks(range.start, range.days, zoom);

  return (
    <Card className="overflow-hidden p-0">
      <div ref={scroller} className="overflow-x-auto">
        <div className="relative" style={{ width: LABEL + width, height: HEADER + rows * ROW }}>
          {/* En-tête : mois puis graduations. */}
          <div
            className="sticky top-0 z-20 flex border-b border-line bg-panel"
            style={{ height: HEADER }}
          >
            <div
              className="sticky left-0 z-30 flex shrink-0 items-end border-r border-line bg-panel px-3 pb-1.5 text-caption text-tx3"
              style={{ width: LABEL }}
            >
              {plan.jalons.length === 0 ? "Aucun projet" : plural(plan.jalons.length, "projet")}
            </div>
            <div className="relative" style={{ width }}>
              {bands.map((b) => (
                <div
                  key={b.offset}
                  className="absolute top-0 truncate border-l border-line px-1.5 pt-1 text-tiny font-medium text-tx2"
                  style={{ left: b.offset * dw, width: b.days * dw }}
                >
                  {/* Bout de mois trop étroit pour son nom : trait seul. */}
                  {b.days * dw >= 64 && b.label}
                </div>
              ))}
              {marks.map((t) => (
                <div
                  key={t.offset}
                  className={cn(
                    "absolute bottom-1 truncate px-1 text-micro",
                    t.major ? "font-medium text-tx2" : "text-tx3",
                    zoom === "day" && "text-center",
                  )}
                  style={{
                    left: t.offset * dw,
                    width: zoom === "day" ? dw : zoom === "week" ? 7 * dw : 30 * dw,
                  }}
                >
                  {t.label}
                </div>
              ))}
            </div>
          </div>

          {/* Fond : week-ends, graduations, aujourd'hui. */}
          <div
            className="pointer-events-none absolute"
            style={{ left: LABEL, top: HEADER, width, height: rows * ROW }}
          >
            {zoom !== "month" &&
              Array.from({ length: range.days }, (_, i) => i)
                .filter((i) => isWeekend(addDays(range.start, i)))
                .map((i) => (
                  <div
                    key={i}
                    className="absolute inset-y-0 bg-p2"
                    style={{ left: i * dw, width: dw }}
                  />
                ))}
            {marks.map((t) => (
              <div
                key={t.offset}
                className={cn(
                  "absolute inset-y-0 border-l",
                  t.major ? "border-line2" : "border-line",
                )}
                style={{ left: t.offset * dw }}
              />
            ))}
            {todayX >= 0 && todayX <= width && (
              <div
                className="absolute inset-y-0 z-10 w-0.5 bg-clay"
                style={{ left: todayX + (zoom === "day" ? dw / 2 : 0) }}
                title={`Aujourd'hui, ${fmt(plan.today)}`}
              />
            )}
          </div>

          {/* Une ligne par projet. */}
          {plan.jalons.map((j, i) => {
            const bar = projectBar(j);
            const progress = progressOf(j);
            const active = selected === j.id;
            const dates = bar
              ? `${fmt(bar.start)} → ${fmt(bar.end)}${bar.estimated ? " (estimé)" : ""}`
              : "sans dates";
            return (
              <div
                key={j.id}
                className={cn("absolute flex items-center", active && "bg-clay-d/40")}
                style={{ top: HEADER + i * ROW, height: ROW, width: LABEL + width }}
              >
                <button
                  type="button"
                  onClick={() => onSelect(j.id)}
                  aria-pressed={active}
                  className={cn(
                    "sticky left-0 z-20 flex h-full shrink-0 flex-col justify-center border-r border-b border-line px-3 text-left hover:bg-p2",
                    active ? "bg-p2" : "bg-panel",
                  )}
                  style={{ width: LABEL }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "min-w-0 grow truncate text-body-sm font-medium",
                        active ? "text-clay" : "text-tx",
                      )}
                    >
                      {j.name}
                    </span>
                    <span className="mono shrink-0 text-tiny text-tx3">
                      {j.closed}/{j.total}
                    </span>
                  </span>
                  <span className="truncate text-micro text-tx3">{dates}</span>
                </button>
                <div className="relative h-full grow border-b border-line">
                  {bar ? (
                    <button
                      type="button"
                      onClick={() => onSelect(j.id)}
                      className={cn(
                        "absolute top-[8px] flex h-[22px] items-center overflow-hidden rounded-[6px] border text-left",
                        bar.estimated && "border-dashed",
                        active && "ring-2 ring-clay",
                      )}
                      style={{
                        left: x(bar.start) + 1,
                        width: Math.max(dw, (daysBetween(bar.start, bar.end) + 1) * dw - 2),
                        borderColor: "var(--color-blue)",
                        background: "color-mix(in srgb, var(--color-blue) 12%, transparent)",
                      }}
                      title={`${j.name} · ${dates} · ${j.closed}/${plural(j.total, "issue")} faites (${progress} %)`}
                    >
                      <span
                        className="absolute inset-y-0 left-0"
                        style={{
                          width: `${progress}%`,
                          background: "color-mix(in srgb, var(--color-blue) 42%, transparent)",
                        }}
                      />
                      <span className="relative truncate px-1.5 text-[11px] font-medium text-tx">
                        {j.closed}/{j.total} · {progress} %
                      </span>
                    </button>
                  ) : (
                    <span
                      className="absolute top-[11px] text-caption text-tx3"
                      style={{ left: Math.max(8, todayX + 8) }}
                    >
                      Sans dates : ouvrez le projet pour en fixer.
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {/* Issues sans projet. */}
          {plan.unassigned.length > 0 && (
            <div
              className={cn("absolute flex items-center", selected === UNASSIGNED && "bg-p2")}
              style={{ top: HEADER + plan.jalons.length * ROW, height: ROW, width: LABEL + width }}
            >
              <button
                type="button"
                onClick={() => onSelect(UNASSIGNED)}
                aria-pressed={selected === UNASSIGNED}
                className={cn(
                  "sticky left-0 z-20 flex h-full shrink-0 items-center gap-2 border-r border-line px-3 text-left hover:bg-p2",
                  selected === UNASSIGNED ? "bg-p2" : "bg-panel",
                )}
                style={{ width: LABEL }}
              >
                <span className="min-w-0 grow truncate text-body-sm text-tx2 italic">
                  Sans projet
                </span>
                <span className="mono shrink-0 text-tiny text-tx3">{plan.unassigned.length}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

/** État d'une issue en toutes lettres : « fait », « en cours »… */
const statusLabel = (i: JalonIssue) =>
  i.state === "closed" ? "fait" : issueStatuses[i.status].label.toLowerCase();

/**
 * Détail d'un projet, à droite du Gantt : dates et échéance, avancement, issues (état, assignés,
 * points), et les actions qui le modifient.
 */
function ProjectPanel({
  repo,
  jalon,
  today,
  started,
  first,
  last,
  busy,
  currentSprint,
  onClose,
  onEdit,
  onAddIssues,
  onRemoveIssue,
  onMove,
  onPropose,
  onToSprint,
}: {
  repo: string;
  jalon: JalonView;
  today: string;
  started: boolean;
  first: boolean;
  last: boolean;
  busy: boolean;
  /** Version du sprint en cours ; `null` : sprints pas démarrés ou aucun en cours. */
  currentSprint: string | null;
  onClose: () => void;
  onEdit: () => void;
  onAddIssues: () => void;
  onRemoveIssue: (n: number) => void;
  onMove: (by: number) => void;
  onPropose: () => void;
  onToSprint: () => void;
}) {
  const [sort, setSort] = useState<JalonSort | "status">("status");
  const bar = projectBar(jalon);
  const progress = progressOf(jalon);
  const done = jalon.status === "done";
  // Pour une issue ouverte, `sprint` égal au sprint en cours veut dire qu'elle y est déjà.
  const toSprint = jalon.issues.filter((i) => i.state === "open" && i.sprint !== currentSprint);
  const end = estimateRange(jalon.end_on, jalon.end_early, jalon.end_late, today);
  const daysLeft = jalon.due ? daysBetween(today, jalon.due) : null;
  const issues =
    sort === "status"
      ? [...jalon.issues].sort(
          (a, b) =>
            Number(a.state === "closed") - Number(b.state === "closed") ||
            statusRank(a) - statusRank(b) ||
            a.number - b.number,
        )
      : sortJalonIssues(jalon.issues, sort, compareVersions);
  const unassigned = jalon.issues.filter(
    (i) => i.state === "open" && (i.assignees ?? []).length === 0,
  ).length;

  return (
    <Card className="sticky top-0 flex max-h-[calc(100vh-140px)] w-[420px] shrink-0 flex-col overflow-hidden p-0">
      <div className="flex items-start gap-2 border-b border-line px-[15px] py-3">
        <div className="flex min-w-0 grow flex-col gap-0.5">
          <h3 className="truncate font-display text-title-sm font-semibold" title={jalon.name}>
            {jalon.name}
          </h3>
          <span className="text-caption text-tx3">
            {bar
              ? `${formatDate(bar.start, today)} → ${formatDate(bar.end, today)}${bar.estimated ? " (dates estimées)" : ""}`
              : "Sans dates"}
            {daysLeft !== null && !done && (
              <span className={cn(daysLeft >= 0 && daysLeft <= 3 && "font-semibold text-tx")}>
                {" · "}
                {daysLeft < 0
                  ? `échéance passée (${relativeDays(daysLeft)})`
                  : `échéance ${relativeDays(daysLeft)}`}
              </span>
            )}
          </span>
        </div>
        <Button size="xs" variant="ghost" icon="settings" onClick={onEdit}>
          Modifier
        </Button>
        <Button
          size="xs"
          variant="quiet"
          iconOnly
          icon="close"
          aria-label="Fermer le détail"
          onClick={onClose}
        />
      </div>

      <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-[15px] py-3">
        {jalon.description && (
          <p className="text-body-sm leading-[1.6] text-tx2">{jalon.description}</p>
        )}

        <div className="flex flex-col gap-1">
          <ProgressBar value={progress} height={5} label={`Avancement ${jalon.name}`} />
          <span className="text-caption text-tx2">
            {jalon.closed} / {plural(jalon.total, "issue")} faites · {progress} %
            {jalon.points_total > 0 && (
              <span className="text-tx3">
                {" "}
                · {jalon.points_done} / {jalon.points_total} SP
              </span>
            )}
          </span>
          {started && !done && end.date && (
            <span className="text-caption text-tx3">
              Fin estimée le {end.date}
              {end.range && ` (${end.range})`}
            </span>
          )}
          {unassigned > 0 && (
            <span className="text-caption text-amber">
              {plural(unassigned, "issue ouverte sans assigné", "issues ouvertes sans assigné")}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-caption font-semibold tracking-wide text-tx3 uppercase">
            Issues
          </span>
          <div className="grow" />
          <Select
            size="sm"
            aria-label="Trier les issues du projet"
            value={sort}
            onChange={(e) => setSort(e.target.value as JalonSort | "status")}
            className="w-auto"
          >
            <option value="status">Tri : État</option>
            {jalonSorts.map((s) => (
              <option key={s.id} value={s.id}>
                Tri : {s.label}
              </option>
            ))}
          </Select>
        </div>
        {issues.length === 0 ? (
          <p className="text-body-sm text-tx3">
            Aucune issue : rangez-en avec « Ranger des issues » ou demandez-en à l'IA.
          </p>
        ) : (
          <div className="divide-y divide-line rounded-control border border-line">
            {issues.map((i) => (
              <div key={i.number} className="group flex items-center gap-2 px-2.5 py-1.5">
                <StatusDot tone={i.state === "closed" ? "green" : issueStatuses[i.status].dot} />
                <div className="flex min-w-0 grow flex-col">
                  <button
                    type="button"
                    onClick={() => openIssue({ repo, number: i.number })}
                    title={i.title}
                    className={cn(
                      "truncate text-left text-body-sm hover:text-clay",
                      i.state === "closed" ? "text-tx3 line-through" : "text-tx",
                    )}
                  >
                    {i.title}
                  </button>
                  <span className="text-micro text-tx3">
                    <span className="mono">#{i.number}</span> · {statusLabel(i)}
                    {i.points !== null && ` · ${i.points} SP`}
                    {i.sprint && ` · sprint ${i.sprint}`}
                  </span>
                </div>
                {(i.assignees ?? []).length > 0 ? (
                  <AvatarStack logins={i.assignees ?? []} size={20} />
                ) : (
                  <span className="shrink-0 text-micro text-tx3">non assignée</span>
                )}
                <Button
                  size="xs"
                  variant="quiet"
                  iconOnly
                  icon="close"
                  aria-label={`Retirer #${i.number} du projet`}
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  disabled={busy}
                  onClick={() => onRemoveIssue(i.number)}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-[15px] py-2.5">
        <Button size="xs" variant="secondary" icon="plus" onClick={onAddIssues}>
          Ranger des issues
        </Button>
        <Button size="xs" variant="ghost" icon="sparkle" onClick={onPropose}>
          Proposer des issues
        </Button>
        {currentSprint && toSprint.length > 0 && (
          <Button
            size="xs"
            variant="ghost"
            icon="tag"
            disabled={busy}
            title={`Ajouter les issues ouvertes du projet au sprint ${currentSprint}`}
            onClick={onToSprint}
          >
            Mettre dans le sprint en cours
          </Button>
        )}
        <div className="grow" />
        <Button
          size="xs"
          variant="quiet"
          iconOnly
          icon="chevronDown"
          className="rotate-180"
          aria-label="Monter le projet (passe plus tôt dans les sprints)"
          title="Monter : ses issues passent plus tôt dans les sprints"
          disabled={first || busy}
          onClick={() => onMove(-1)}
        />
        <Button
          size="xs"
          variant="quiet"
          iconOnly
          icon="chevronDown"
          aria-label="Descendre le projet"
          title="Descendre : ses issues passent plus tard dans les sprints"
          disabled={last || busy}
          onClick={() => onMove(1)}
        />
      </div>
    </Card>
  );
}

/** Ordre des états ouverts : en revue, en cours, à faire, puis le reste. */
const statusRank = (i: JalonIssue) =>
  ({ review: 0, doing: 1, todo: 2 })[i.status as "review" | "doing" | "todo"] ?? 3;

/** Les issues ouvertes qui ne sont dans aucun projet. */
function UnassignedPanel({ plan, onClose }: { plan: RoadmapPlan; onClose: () => void }) {
  return (
    <Card className="sticky top-0 flex max-h-[calc(100vh-140px)] w-[420px] shrink-0 flex-col overflow-hidden p-0">
      <div className="flex items-center gap-2 border-b border-line px-[15px] py-3">
        <div className="flex min-w-0 grow flex-col gap-0.5">
          <h3 className="font-display text-title-sm font-semibold">Sans projet</h3>
          <span className="text-caption text-tx3">
            {plural(plan.unassigned.length, "issue ouverte", "issues ouvertes")} · à ranger depuis
            le détail d'un projet
          </span>
        </div>
        <Button
          size="xs"
          variant="quiet"
          iconOnly
          icon="close"
          aria-label="Fermer le détail"
          onClick={onClose}
        />
      </div>
      <div className="min-h-0 grow divide-y divide-line overflow-y-auto">
        {sortIssues(plan.unassigned, "priority").map((i) => (
          <button
            type="button"
            key={i.number}
            onClick={() => openIssue({ repo: plan.repo, number: i.number })}
            className="flex w-full items-center gap-2 px-[15px] py-1.5 text-left hover:bg-p2"
            title={i.title}
          >
            <span className="mono w-[38px] shrink-0 text-tiny text-tx3">#{i.number}</span>
            <span className="min-w-0 grow truncate text-body-sm text-tx">{i.title}</span>
            {i.points !== null && <Badge mono>{i.points} SP</Badge>}
          </button>
        ))}
      </div>
    </Card>
  );
}

/** Nouveau projet ou modification : nom, objectif, début et échéance ; suppression. */
function JalonDialog({
  repo,
  jalon,
  onClose,
  onSaved,
}: {
  repo: string;
  jalon: JalonView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(jalon?.name ?? "");
  const [description, setDescription] = useState(jalon?.description ?? "");
  const [start, setStart] = useState(jalon?.start ?? "");
  const [due, setDue] = useState(jalon?.due ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { busy, error, run } = useJalonAction(onSaved);
  const save = () =>
    void run("jalon_save", {
      repo,
      ...(jalon ? { id: jalon.id } : {}),
      name: name.trim(),
      description: description.trim(),
      start,
      due,
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={560}>
      <DialogHeader title={jalon ? "Modifier le projet" : "Nouveau projet"} icon="roadmap" />
      <DialogBody className="flex flex-col gap-4">
        <Field
          label="Nom"
          htmlFor="jalon-nom"
          hint="clair et court : « MVP privé », « Bêta publique »"
        >
          <Input
            id="jalon-nom"
            size="md"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </Field>
        <Field
          label="Objectif"
          htmlFor="jalon-objectif"
          hint="ce que le projet permet, en une ou deux phrases"
        >
          <Textarea
            id="jalon-objectif"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Début" htmlFor="jalon-debut">
            <Input
              id="jalon-debut"
              size="md"
              type="date"
              value={start}
              max={due || undefined}
              onChange={(e) => setStart(e.target.value)}
            />
          </Field>
          <Field label="Échéance" htmlFor="jalon-echeance" hint="dernier jour inclus">
            <Input
              id="jalon-echeance"
              size="md"
              type="date"
              value={due}
              min={start || undefined}
              onChange={(e) => setDue(e.target.value)}
            />
          </Field>
        </div>
        <p className="text-caption leading-[1.5] text-tx3">
          Sans dates, la roadmap place le projet sur ses dates estimées au rythme des sprints.
          L'ordre des projets décide de l'ordre de remplissage des sprints.
        </p>
        {error && <Callout tone="danger">{error}</Callout>}
      </DialogBody>
      <DialogFooter>
        {jalon &&
          (confirmDelete ? (
            <Button
              variant="danger"
              size="md"
              disabled={busy}
              onClick={() => void run("jalon_delete", { repo, id: jalon.id })}
            >
              Confirmer la suppression
            </Button>
          ) : (
            <Button variant="quiet" size="md" onClick={() => setConfirmDelete(true)}>
              Supprimer le projet
            </Button>
          ))}
        <div className="grow" />
        <Button variant="ghost" size="md" onClick={onClose}>
          Annuler
        </Button>
        <Button variant="primary" size="md" disabled={busy || name.trim() === ""} onClick={save}>
          {jalon ? "Enregistrer" : "Créer le projet"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

/**
 * « Mettre dans le sprint en cours » : confirme les issues ouvertes du projet à ajouter, appelle
 * `sprint_issues`, puis dit ce qui a été ajouté et ce que le serveur a refusé (déjà dans le
 * sprint, fermée, introuvable).
 */
function ToSprintDialog({
  repo,
  jalon,
  version,
  onClose,
  onChanged,
}: {
  repo: string;
  jalon: JalonView;
  version: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const open = jalon.issues.filter((i) => i.state === "open");
  const candidates = open.filter((i) => i.sprint !== version);
  const already = open.length - candidates.length;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SprintIssuesResult | null>(null);
  const titleOf = (n: number) => candidates.find((i) => i.number === n)?.title ?? "";
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await cadence.call<SprintIssuesResult>("sprint_issues", {
        repo,
        add: candidates.map((i) => i.number),
      });
      setResult(r);
      if (r.added.length > 0) onChanged();
    } catch (e) {
      setError(isCadenceError(e) ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()} width={560}>
      <DialogHeader
        title={
          result
            ? `Sprint ${result.version} : ${jalon.name}`
            : `Mettre « ${jalon.name} » dans le sprint ${version} ?`
        }
        icon="tag"
      />
      <DialogBody className="flex flex-col gap-3">
        {result ? (
          <>
            <p className="text-body-sm leading-[1.6] text-tx2">
              {result.added.length > 0
                ? `${plural(result.added.length, "issue ajoutée", "issues ajoutées")} au sprint ${result.version}.`
                : `Aucune issue ajoutée au sprint ${result.version}.`}
            </p>
            {result.added.length > 0 && (
              <IssueLines
                items={result.added.map((n) => ({ number: n, title: titleOf(n) }))}
                tone="text-green"
              />
            )}
            {result.skipped.length > 0 && (
              <>
                <p className="text-body-sm text-tx2">
                  {plural(result.skipped.length, "issue laissée", "issues laissées")} de côté :
                </p>
                <IssueLines
                  items={result.skipped.map((s) => ({
                    number: s.issue,
                    title: titleOf(s.issue),
                    note: s.reason,
                  }))}
                  tone="text-amber"
                />
              </>
            )}
          </>
        ) : (
          <>
            <p className="text-body-sm leading-[1.6] text-tx2">
              {plural(candidates.length, "issue ouverte", "issues ouvertes")} du projet{" "}
              {candidates.length > 1 ? "prennent" : "prend"} la version {version} du sprint en
              cours, en plus de ce qu'il porte déjà (sa capacité n'est pas vérifiée)
              {already > 0
                ? ` ; ${plural(already, "autre y est déjà", "autres y sont déjà")}.`
                : "."}
            </p>
            <IssueLines items={candidates} tone="text-tx3" />
          </>
        )}
        {error && <Callout tone="danger">{error}</Callout>}
      </DialogBody>
      <DialogFooter>
        <div className="grow" />
        {result ? (
          <Button size="md" variant="primary" onClick={onClose}>
            Fermer
          </Button>
        ) : (
          <>
            <Button size="md" variant="ghost" onClick={onClose} disabled={busy}>
              Annuler
            </Button>
            <Button
              size="md"
              variant="primary"
              icon="tag"
              disabled={busy || candidates.length === 0}
              onClick={() => void confirm()}
            >
              {busy ? "Ajout…" : `Ajouter au sprint ${version}`}
            </Button>
          </>
        )}
      </DialogFooter>
    </Dialog>
  );
}

/** Liste compacte d'issues : numéro, titre, story points, remarque (raison d'un refus). */
function IssueLines({
  items,
  tone,
}: {
  items: { number: number; title: string; points?: number | null; note?: string }[];
  tone: string;
}) {
  return (
    <div className="max-h-[260px] divide-y divide-line overflow-y-auto rounded-control border border-line">
      {items.map((i) => (
        <div key={i.number} className="flex items-center gap-2.5 px-2.5 py-1.5">
          <span className={cn("flex", tone)}>
            <Icon name="issue" size={13} />
          </span>
          <span className="mono w-[38px] shrink-0 text-tiny text-tx3">#{i.number}</span>
          <span className="min-w-0 grow truncate text-body-sm text-tx">{i.title}</span>
          {i.points != null && <Badge mono>{i.points} SP</Badge>}
          {i.note && <span className="shrink-0 text-caption text-tx3">{i.note}</span>}
        </div>
      ))}
    </div>
  );
}

/** Ranger des issues ouvertes dans un projet : celles sans projet, puis celles d'autres projets. */
function IssuesDialog({
  repo,
  jalon,
  plan,
  onClose,
  onSaved,
}: {
  repo: string;
  jalon: JalonView;
  plan: RoadmapPlan;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const { busy, error, run } = useJalonAction(onSaved);
  const rows = [
    ...sortIssues(
      plan.unassigned.map((i) => ({ ...i, from: null as string | null })),
      "priority",
    ),
    ...plan.jalons
      .filter((j) => j.id !== jalon.id)
      .flatMap((j) =>
        sortIssues(
          j.issues.filter((i) => i.state === "open").map((i) => ({ ...i, from: j.name })),
          "priority",
        ),
      ),
  ];
  const toggle = (n: number) =>
    setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={620}>
      <DialogHeader title={`Ranger des issues dans « ${jalon.name} »`} icon="issue" />
      <DialogBody className="flex max-h-[calc(100vh-240px)] flex-col gap-1 overflow-y-auto">
        {rows.length === 0 ? (
          <p className="text-body-sm text-tx3">
            Toutes les issues ouvertes sont déjà dans ce projet.
          </p>
        ) : (
          rows.map((r) => (
            <label
              key={r.number}
              className="flex cursor-pointer items-center gap-2.5 rounded-control px-2 py-1.5 hover:bg-p2"
            >
              <input
                type="checkbox"
                checked={picked.includes(r.number)}
                onChange={() => toggle(r.number)}
              />
              <span className="mono w-[38px] shrink-0 text-tiny text-tx3">#{r.number}</span>
              <span className="min-w-0 grow truncate text-body-sm text-tx">{r.title}</span>
              {r.points !== null && <Badge mono>{r.points} SP</Badge>}
              {r.from && <span className="shrink-0 text-tiny text-tx3">dans « {r.from} »</span>}
            </label>
          ))
        )}
        {error && <Callout tone="danger">{error}</Callout>}
      </DialogBody>
      <DialogFooter>
        <span className="text-caption text-tx3">Une issue n'appartient qu'à un projet.</span>
        <div className="grow" />
        <Button variant="ghost" size="md" onClick={onClose}>
          Annuler
        </Button>
        <Button
          variant="primary"
          size="md"
          disabled={busy || picked.length === 0}
          onClick={() => void run("jalon_issues", { repo, id: jalon.id, add: picked })}
        >
          {picked.length > 0 ? `Ranger ${plural(picked.length, "issue")}` : "Ranger"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
