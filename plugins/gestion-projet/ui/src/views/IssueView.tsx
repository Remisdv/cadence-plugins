/**
 * Détail d'une issue dans Cadence (maquette Cadence 1 « Issue-Detail ») : titre et description
 * modifiables, commentaires (et ajout d'un commentaire), et à droite les propriétés modifiables
 * (état, version, type, estimation, priorité, catégorie, assignés ; jalon et labels en lecture),
 * les PR liées et les actions « Implémenter », « Relire » (seulement avec une PR ouverte liée),
 * « Compléter » et « Ouvrir sur GitHub ».
 * Route : `issue` avec `{ repo, number }` (et `from`, la vue où revenir).
 * Outils : `get_issue` (commentaires compris), `list_pull_requests`, `roadmap`, `list_milestones`,
 * `list_categories` ; chaque changement est enregistré par `update_issue` (affiché tout de suite,
 * rétabli si GitHub refuse), un commentaire par `add_comment`.
 */
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useState } from "react";
import { cadence, isCadenceError, type RunUpdate } from "@cadence/plugin-sdk";
import {
  Badge,
  Button,
  Callout,
  Card,
  Icon,
  Input,
  Menu,
  MenuContent,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
  SectionLabel,
  Spinner,
  Textarea,
  cn,
} from "@cadence/ui";
import {
  displayLabels,
  estimateLabel,
  issueContext,
  issueGroup,
  issueStatuses,
  issueTypeTone,
  priorityInfo,
  reviewContext,
  statusUpdate,
  withGroup,
  type Issue,
  type IssueStatus,
  type PullRequestList,
  type RoadmapPlan,
  type VersionList,
} from "../domain";
import { indexCategories, pickable, statusColorOf } from "../categories";
import {
  PointsMenu,
  PriorityMenu,
  StatusMenu,
  TypeMenu,
  VersionMenu,
  typeUpdate,
} from "../IssueFields";
import { useCategories } from "../useCategories";
import { AssigneeMenu, AssigneeNames } from "../AssigneePicker";
import { CiStatus, Diffstat, Loading, PrStateIcon, ToolError, VersionBadge } from "../components";
import {
  parseIssueRoute,
  pullRequestFor,
  pullsForIssue,
  reviewBlockReason,
  type IssueDetail,
  type PullsLookup,
} from "../issues";
import { Markdown } from "../MarkdownText";
import { formatAgo, isOpenPr, plural, prStateMeta } from "../planning";
import { useAssignees, useMe } from "../useAssignees";
import { useTool } from "../useTool";

const notifyError = (e: unknown) =>
  void cadence.notify(isCadenceError(e) ? e.message : String(e), "error");

export function IssueView({ params }: { params: Record<string, string> }) {
  const route = parseIssueRoute(params);
  const back = () => void cadence.navigate(route?.from ?? "issues");
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-5">
        <Button
          size="sm"
          variant="quiet"
          icon="chevronDown"
          iconOnly
          className="rotate-90"
          aria-label="Retour"
          title="Retour"
          onClick={back}
        />
        <Icon name="issue" size={17} className="text-clay" />
        <h1 className="font-display text-title">Issue</h1>
        {route && (
          <span className="mono truncate text-caption text-tx3">
            {route.repo}#{route.number}
          </span>
        )}
      </header>
      {route ? (
        <IssueDetailPane
          key={`${route.repo}#${route.number}`}
          repo={route.repo}
          number={route.number}
        />
      ) : (
        <div className="p-5">
          <Callout tone="warning">
            Issue introuvable : le lien ne précise pas le dépôt et le numéro.
          </Callout>
        </div>
      )}
    </div>
  );
}

function IssueDetailPane({ repo, number }: { repo: string; number: number }) {
  const [tick, setTick] = useState(0);
  const { data, error, loading } = useTool<IssueDetail>(
    "get_issue",
    { repo, number },
    String(tick),
  );
  const pulls = useTool<PullRequestList>(
    "list_pull_requests",
    { repo, state: "all" },
    String(tick),
  );
  const plan = useTool<RoadmapPlan>("roadmap", { repo }, String(tick));
  const team = useAssignees([repo]);
  const me = useMe() ?? null;
  const versions = useTool<VersionList>("list_milestones", { repo }, String(tick));
  const categories = useCategories([repo]);
  // Changements enregistrés depuis la dernière lecture (affichés sans attendre la relecture).
  const [edited, setEdited] = useState<Partial<Issue>>({});
  useEffect(() => setEdited({}), [data]);
  const [saving, setSaving] = useState(0);
  const loaded = data && data.repo === repo && data.number === number ? data : null;
  const issue = loaded ? { ...loaded, ...edited } : null;
  /**
   * Enregistre un changement : `local` s'affiche tout de suite, puis la réponse de GitHub ; en cas
   * de refus, l'affichage revient en arrière. Rend vrai si GitHub a accepté.
   */
  const save = async (local: Partial<Issue>, args: Record<string, unknown>) => {
    const before = edited;
    setEdited((e) => ({ ...e, ...local }));
    setSaving((n) => n + 1);
    try {
      const updated = await cadence.call<Issue>("update_issue", { repo, number, ...args });
      const { repo: _r, number: _n, ...fields } = updated;
      setEdited((e) => ({ ...e, ...fields }));
      return true;
    } catch (e) {
      setEdited(before);
      notifyError(e);
      return false;
    } finally {
      setSaving((n) => n - 1);
    }
  };
  const saveAssignees = (next: string[]) => save({ assignees: next }, { assignees: next });
  const setStatus = (status: IssueStatus) => {
    const args = issue && statusUpdate(issue, status);
    if (args) void save({ status, state: status === "done" ? "closed" : "open" }, args);
  };

  if (error && !issue) {
    return (
      <div className="p-5">
        <ToolError message={error.message} />
      </div>
    );
  }
  if (!issue) {
    return (
      <div className="p-5">
        {loading && <Loading label={`Lecture de #${number} sur GitHub…`} />}
      </div>
    );
  }

  const allPulls = pulls.data?.pull_requests ?? [];
  const linked = pullsForIssue(allPulls, issue);
  const jalon =
    plan.data?.jalons.find((j) => j.issues.some((i) => i.number === issue.number)) ?? null;
  const closed = issue.state === "closed";
  const comments = issue.comment_list ?? [];

  return (
    // Fenêtre étroite (moins de 640 px) : les propriétés et actions passent sous la description.
    <div className="flex min-h-0 grow max-[640px]:flex-col max-[640px]:overflow-y-auto">
      <div className="flex min-w-0 grow flex-col overflow-hidden max-[640px]:shrink-0 max-[640px]:grow-0 max-[640px]:overflow-visible">
        <div className="shrink-0 border-b border-line px-6 pt-5 pb-4">
          <div className="flex flex-wrap items-center gap-[9px]">
            <Badge tone={closed ? "purple" : "green"} icon={closed ? "check" : "issue"}>
              {closed ? "Fermée" : "Ouverte"}
            </Badge>
            <StatusMenu status={issue.status} onChange={setStatus}>
              <button
                type="button"
                title="Changer l'état"
                className="inline-flex h-[22px] items-center gap-1.5 rounded-control border border-line bg-p2 px-2 text-caption text-tx2 hover:border-line2 hover:text-tx"
              >
                <span
                  className="size-2 rounded-[2px]"
                  style={{ background: statusColorOf(issue.status) }}
                />
                {issueStatuses[issue.status].label}
                <Icon name="chevronDown" size={11} />
              </button>
            </StatusMenu>
            {issue.milestone && <VersionBadge version={issue.milestone} />}
            {issue.type && <Badge tone={issueTypeTone[issue.type]}>type/{issue.type}</Badge>}
            <span className="mono text-small text-tx3">#{issue.number}</span>
            <div className="grow" />
            {saving > 0 && <Spinner size={12} />}
            <span className="text-caption text-tx3">
              ouverte {formatAgo(issue.created_at ?? null)}
              {issue.author && ` par ${issue.author}`}
            </span>
          </div>
          <EditableTitle title={issue.title} onSave={(title) => save({ title }, { title })} />
        </div>

        <div className="min-h-0 grow overflow-y-auto px-6 py-[18px] max-[640px]:overflow-visible">
          <EditableBody body={issue.body ?? ""} onSave={(body) => save({ body }, { body })} />

          <section className="mt-7 flex flex-col gap-2.5">
            <SectionLabel>Commentaires · {comments.length}</SectionLabel>
            {comments.length === 0 ? (
              <p className="text-body-sm text-tx3">Aucun commentaire.</p>
            ) : (
              comments.map((c, i) => (
                <Card key={i} className="px-4 py-3">
                  <div className="mb-1.5 flex items-center gap-2 text-caption text-tx3">
                    <Icon name="user" size={12} />
                    <span className="text-tx">{c.author ?? "?"}</span>
                    <span>{formatAgo(c.created_at)}</span>
                  </div>
                  <Markdown source={c.body ?? ""} className="text-body-sm" />
                </Card>
              ))
            )}
            <CommentBox repo={repo} number={number} onAdded={() => setTick((t) => t + 1)} />
          </section>
        </div>
      </div>

      <aside className="flex w-[320px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-line bg-panel px-4 py-3 max-[640px]:w-full max-[640px]:overflow-visible max-[640px]:border-t max-[640px]:border-l-0">
        <dl className="flex flex-col">
          <Property label="État">
            <StatusMenu status={issue.status} onChange={setStatus} align="end">
              <EditTrigger title="Changer l'état (« Fait » ferme l'issue)">
                <span className="flex items-center gap-1.5 text-body-sm text-tx2">
                  <span
                    className="size-2.5 rounded-[3px]"
                    style={{ background: statusColorOf(issue.status) }}
                  />
                  {issueStatuses[issue.status].label}
                </span>
              </EditTrigger>
            </StatusMenu>
          </Property>
          <Property label="Version">
            <VersionMenu
              milestone={issue.milestone}
              versions={versions.data?.repo === repo ? versions.data.versions : null}
              loading={versions.loading}
              align="end"
              onChange={(title) =>
                void save({ milestone: title || null, sprint: null }, { milestone: title })
              }
            >
              <EditTrigger title="Changer de version (sprint ou palier)">
                {issue.milestone ? <VersionBadge version={issue.milestone} /> : <Empty />}
              </EditTrigger>
            </VersionMenu>
          </Property>
          <Property label="Jalon">
            {jalon ? (
              <button
                type="button"
                className="truncate text-left text-body-sm text-tx2 hover:text-clay"
                onClick={() => void cadence.navigate("roadmap")}
                title="Voir la Roadmap"
              >
                {jalon.name}
              </button>
            ) : (
              <Empty />
            )}
          </Property>
          <Property label="Type">
            <TypeMenu
              type={issue.type}
              align="end"
              onChange={(type) => void save({ type }, typeUpdate(issue.labels, type))}
            >
              <EditTrigger title="Changer le type">
                {issue.type ? (
                  <Badge tone={issueTypeTone[issue.type]}>type/{issue.type}</Badge>
                ) : (
                  <Empty />
                )}
              </EditTrigger>
            </TypeMenu>
          </Property>
          <Property label="Estimation">
            <PointsMenu
              points={issue.points}
              align="end"
              onChange={(points) => void save({ points }, { points })}
            >
              <EditTrigger title="Estimer en story points">
                {estimateLabel(issue) ? (
                  <Badge mono>{estimateLabel(issue)}</Badge>
                ) : (
                  <Empty>non estimée</Empty>
                )}
              </EditTrigger>
            </PointsMenu>
          </Property>
          <Property label="Priorité">
            <PriorityMenu
              priority={issue.priority}
              align="end"
              onChange={(priority) => void save({ priority }, { priority })}
            >
              <EditTrigger title="Changer la priorité">
                {issue.priority !== null && issue.priority !== undefined ? (
                  <span title={priorityInfo(issue.priority).title}>
                    <Badge tone={priorityInfo(issue.priority).tone}>
                      {priorityInfo(issue.priority).label}
                    </Badge>
                  </span>
                ) : (
                  <Empty />
                )}
              </EditTrigger>
            </PriorityMenu>
          </Property>
          {(categories.domains?.length ?? 0) > 0 && (
            <Property label="Catégorie">
              <CategoryMenu
                category={issue.category ?? null}
                domains={categories.domains ?? []}
                onChange={(category) => void save({ category }, { category: category ?? "" })}
              />
            </Property>
          )}
          <Property label="Labels">
            {displayLabels(issue.labels).length > 0 ? (
              displayLabels(issue.labels).map((l) => (
                <Badge key={l} tone="muted">
                  {l}
                </Badge>
              ))
            ) : (
              <Empty />
            )}
          </Property>
          <Property label="Assignés">
            <AssigneeMenu
              people={team.byRepo[repo] ?? []}
              loading={team.loading}
              error={team.error}
              me={me}
              value={issue.assignees}
              onChange={(next) => void saveAssignees(next)}
              onInvite={() => void cadence.navigate("setup-depots")}
              align="end"
              title="Ajouter ou retirer des assignés"
              className="-mx-1.5 flex min-h-[28px] w-full min-w-0 items-center rounded-control px-1.5 text-left text-body-sm text-tx2 hover:bg-p3"
            >
              {issue.assignees.length > 0 ? (
                <AssigneeNames logins={issue.assignees} me={me} />
              ) : (
                <Empty>personne</Empty>
              )}
              <span className="ml-auto flex shrink-0 items-center gap-1 pl-2 text-caption text-tx3">
                <Icon name="user" size={12} />
                Attribuer
              </span>
            </AssigneeMenu>
            {me && !issue.assignees.some((a) => a.toLowerCase() === me.toLowerCase()) && (
              <button
                type="button"
                className="mt-0.5 self-start text-caption text-tx3 hover:text-clay"
                onClick={() => void saveAssignees([...issue.assignees, me])}
              >
                M'attribuer
              </button>
            )}
          </Property>
        </dl>

        <section className="flex flex-col gap-2">
          <SectionLabel>Pull requests liées</SectionLabel>
          {pulls.loading && !pulls.data && <Spinner />}
          {pulls.data && linked.length === 0 && (
            <p className="text-body-sm text-tx3">
              Aucune PR ne ferme cette issue ni ne part d'une branche{" "}
              <span className="mono">…/{issue.number}-…</span>.
            </p>
          )}
          {linked.map((pr) => (
            <button
              key={pr.number}
              type="button"
              onClick={() => void cadence.openExternal(pr.url)}
              title={`Ouvrir #${pr.number} sur GitHub`}
              className="flex flex-col gap-1 rounded-field border border-line bg-p2 px-2.5 py-2 text-left hover:border-line2"
            >
              <span className="flex items-center gap-1.5">
                <PrStateIcon state={pr.state} size={14} />
                <span className="mono text-tiny text-tx3">#{pr.number}</span>
                <span className="min-w-0 grow truncate text-body-sm text-tx">{pr.title}</span>
              </span>
              <span className="flex items-center gap-2 text-tiny text-tx3">
                <Badge tone={prStateMeta[pr.state].tone}>{prStateMeta[pr.state].label}</Badge>
                <Diffstat additions={pr.additions} deletions={pr.deletions} plain />
                <div className="grow" />
                {isOpenPr(pr) && <CiStatus ci={pr.ci} />}
              </span>
            </button>
          ))}
        </section>

        <div className="grow" />
        <IssueActions
          issue={issue}
          openPr={pullRequestFor(allPulls, issue)?.number ?? null}
          pulls={pulls.data ? "loaded" : pulls.error ? "failed" : "loading"}
          linkedCount={linked.length}
          onChanged={() => setTick((t) => t + 1)}
        />
      </aside>
    </div>
  );
}

function Property({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 border-b border-line py-[9px]">
      <dt className="w-[78px] shrink-0 text-small text-tx3">{label}</dt>
      <dd className="flex min-w-0 grow flex-wrap items-center gap-1.5">{children}</dd>
    </div>
  );
}

function Empty({ children = "—" }: { children?: ReactNode }) {
  return <span className="text-body-sm text-tx3">{children}</span>;
}

function IssueActions({
  issue,
  openPr,
  pulls,
  linkedCount,
  onChanged,
}: {
  issue: IssueDetail;
  openPr: number | null;
  /** Lecture des PR : tant qu'elle court, on ne sait pas s'il y a une PR à relire. */
  pulls: PullsLookup;
  /** PR liées, ouvertes ou non (pour le libellé de « Relire » indisponible). */
  linkedCount: number;
  onChanged: () => void;
}) {
  const [run, setRun] = useState<RunUpdate | null>(null);
  const running = run && (run.status === "queued" || run.status === "running");
  const group = issueGroup(issue);
  const open = issue.state === "open";

  const implement = async () => {
    try {
      // Issue d'un sprint : la conversation est rattachée au sprint (masquée du chat global).
      const runId = await cadence.runAction("implementer-issue", {
        ...issueContext(issue),
        ...withGroup(group),
      });
      cadence.onRun(runId, (u) => {
        setRun(u);
        if (u.status === "succeeded") onChanged();
      });
    } catch (e) {
      notifyError(e);
    }
  };
  // « Relire » demande une PR ouverte liée : sans elle, le tour d'IA ne servirait à rien.
  const reviewBlocked = reviewBlockReason(openPr, pulls, linkedCount);
  const review = () =>
    !reviewBlocked &&
    cadence
      .runAction(
        "relire-valider",
        reviewContext(issue.repo, [{ issue: issue.number, pr: openPr }], group),
      )
      .catch(notifyError);
  const complete = () =>
    cadence.runAction("completer-issue", issueContext(issue)).catch(notifyError);

  return (
    <div className="flex flex-col gap-2">
      {run && (
        <div
          className={cn(
            "flex items-center gap-1.5 text-caption",
            running ? "text-tx2" : "text-tx3",
          )}
        >
          {running && <Spinner size={11} />}
          Implémentation : {run.message ?? run.status}
        </div>
      )}
      {open && (
        <>
          <Button
            variant="primary"
            size="tall"
            icon="play"
            disabled={!!running}
            onClick={() => void implement()}
            title="L'IA crée la branche, code, teste et ouvre une PR en brouillon (tâche de fond)"
          >
            Implémenter
          </Button>
          <div className="flex gap-2">
            {/* Le titre est porté par l'enveloppe : un bouton désactivé n'affiche pas d'infobulle. */}
            <span
              className="flex flex-1"
              title={
                reviewBlocked ??
                (openPr
                  ? `L'IA relit la PR #${openPr} (diff, CI, critères), puis, après votre accord, fusionne et ferme l'issue`
                  : "L'IA cherche la PR de l'issue, la relit, puis, après votre accord, fusionne et ferme l'issue")
              }
            >
              <Button
                className="flex-1"
                icon="review"
                disabled={!!reviewBlocked}
                aria-label={reviewBlocked ? `Relire — ${reviewBlocked}` : undefined}
                onClick={() => void review()}
              >
                Relire
              </Button>
            </span>
            <Button
              className="flex-1"
              variant="ghost"
              icon="sparkle"
              onClick={() => void complete()}
              title="L'IA complète la description (contexte, critères d'acceptation, estimation)"
            >
              Compléter
            </Button>
          </div>
        </>
      )}
      <Button variant="ghost" icon="github" onClick={() => void cadence.openExternal(issue.url)}>
        Ouvrir sur GitHub
      </Button>
      {!open && issue.closed_at && (
        <p className="text-center text-tiny text-tx3">Fermée {formatAgo(issue.closed_at)}.</p>
      )}
      {open && pulls === "loaded" && openPr === null && issue.status === "review" && (
        <p className="text-center text-tiny leading-[1.55] text-tx3">
          En revue, mais aucune PR ouverte ne ferme cette issue ni ne part de sa branche.
        </p>
      )}
      {issue.comments > 0 && !issue.comment_list && (
        <p className="text-center text-tiny text-tx3">{plural(issue.comments, "commentaire")}</p>
      )}
    </div>
  );
}

/** Déclencheur d'une propriété modifiable : toute la ligne, avec un crayon au survol. */
function EditTrigger({ children, ...rest }: ComponentProps<"button">) {
  return (
    // `rest` : gestionnaires et ref passés par le menu (Radix, `asChild`).
    <button
      type="button"
      {...rest}
      className="group/edit -mx-1.5 flex min-h-[28px] w-full min-w-0 items-center gap-1.5 rounded-control px-1.5 text-left hover:bg-p3"
    >
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</span>
      <span className="ml-auto flex shrink-0 text-tx3 opacity-0 transition-opacity group-hover/edit:opacity-100">
        <Icon name="pen" size={11} />
      </span>
    </button>
  );
}

/** Titre : clic sur le crayon (ou le titre) pour le modifier ; Entrée enregistre, Échap annule. */
function EditableTitle({
  title,
  onSave,
}: {
  title: string;
  onSave: (title: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = async () => {
    const next = draft?.trim() ?? "";
    if (!next || next === title) {
      setDraft(null);
      return;
    }
    if (await onSave(next)) setDraft(null);
  };
  if (draft !== null) {
    return (
      <form
        className="mt-[9px] flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void commit();
        }}
      >
        <Input
          size="md"
          aria-label="Titre de l'issue"
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
          className="grow font-display text-[17px] font-semibold"
        />
        <Button size="sm" variant="primary" type="submit" disabled={!draft.trim()}>
          Enregistrer
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setDraft(null)}>
          Annuler
        </Button>
      </form>
    );
  }
  return (
    <div className="group/title mt-[11px] flex items-start gap-2">
      <h2
        className="min-w-0 cursor-text font-display text-[21px] leading-[1.3] font-semibold"
        title="Cliquer pour modifier le titre"
        onClick={() => setDraft(title)}
      >
        {title}
      </h2>
      <Button
        size="xs"
        variant="quiet"
        icon="pen"
        iconOnly
        aria-label="Modifier le titre"
        title="Modifier le titre"
        className="mt-1 opacity-50 group-hover/title:opacity-100"
        onClick={() => setDraft(title)}
      />
    </div>
  );
}

/** Description en markdown : « Modifier » ouvre l'éditeur, « Enregistrer » l'envoie à GitHub. */
function EditableBody({
  body,
  onSave,
}: {
  body: string;
  onSave: (body: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (draft !== null) {
    const submit = async () => {
      setBusy(true);
      const ok = await onSave(draft);
      setBusy(false);
      if (ok) setDraft(null);
    };
    return (
      <div className="flex flex-col gap-2">
        <Textarea
          aria-label="Description de l'issue (markdown)"
          value={draft}
          autoFocus
          rows={Math.min(28, Math.max(10, draft.split("\n").length + 2))}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setDraft(null);
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
          }}
          className="mono text-body-sm leading-[1.55]"
          placeholder={"## Contexte\n…\n\n## Critères d'acceptation\n- [ ] …"}
        />
        <div className="flex items-center gap-2">
          <span className="text-caption text-tx3">Markdown · Ctrl+Entrée pour enregistrer</span>
          <div className="grow" />
          <Button size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
            Annuler
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon="check"
            disabled={busy || draft === body}
            onClick={() => void submit()}
          >
            Enregistrer
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="group/body relative">
      <div className="absolute -top-1 right-0 z-[1]">
        <Button
          size="xs"
          variant="ghost"
          icon="pen"
          className="opacity-60 group-hover/body:opacity-100"
          onClick={() => setDraft(body)}
        >
          Modifier
        </Button>
      </div>
      {body.trim() ? (
        <div className="pr-24">
          <Markdown source={body} />
        </div>
      ) : (
        <p className="pr-24 text-body-sm text-tx3">
          Pas encore de description. « Modifier » pour l'écrire, ou « Compléter » pour que l'IA en
          rédige une à partir du titre et du code.
        </p>
      )}
    </div>
  );
}

/** Ajout d'un commentaire (markdown). */
function CommentBox({
  repo,
  number,
  onAdded,
}: {
  repo: string;
  number: number;
  onAdded: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await cadence.call("add_comment", { repo, number, body: text.trim() });
      setText("");
      onAdded();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-1 flex flex-col gap-2">
      <Textarea
        aria-label="Nouveau commentaire"
        rows={3}
        value={text}
        placeholder="Ajouter un commentaire (markdown)…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && void send()}
      />
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="secondary"
          icon="plus"
          disabled={busy || !text.trim()}
          onClick={() => void send()}
        >
          Commenter
        </Button>
      </div>
    </div>
  );
}

/** Catégorie : domaine › catégorie, dans l'ordre de la taxonomie du dépôt. */
function CategoryMenu({
  category,
  domains,
  onChange,
}: {
  category: string | null;
  domains: Parameters<typeof indexCategories>[0];
  onChange: (category: string | null) => void;
}) {
  const ref = category ? indexCategories(domains).get(category) : undefined;
  return (
    <Menu>
      <MenuTrigger asChild>
        <EditTrigger
          title={ref ? `${ref.domain.label} › ${ref.category.label}` : "Choisir une catégorie"}
        >
          {ref ? (
            <span className="flex min-w-0 items-center gap-1.5 text-body-sm text-tx2">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ background: ref.domain.color }}
              />
              <span className="truncate">{ref.category.label}</span>
            </span>
          ) : category ? (
            <span className="mono truncate text-caption text-tx3">{category}</span>
          ) : (
            <Empty />
          )}
        </EditTrigger>
      </MenuTrigger>
      <MenuContent align="end" className="max-h-[380px] w-[260px] overflow-y-auto">
        <MenuRadioGroup
          value={category ?? ""}
          onValueChange={(v) => v !== (category ?? "") && onChange(v || null)}
        >
          <MenuRadioItem value="">
            <span className="text-tx3">Sans catégorie</span>
          </MenuRadioItem>
          {pickable(domains, category).map((d) => (
            <div key={d.id}>
              <MenuSeparator />
              <MenuLabel>
                <span className="flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full" style={{ background: d.color }} />
                  {d.label}
                </span>
              </MenuLabel>
              {d.categories.map((c) => (
                <MenuRadioItem key={c.id} value={c.id}>
                  <span title={c.description}>{c.label}</span>
                </MenuRadioItem>
              ))}
            </div>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
