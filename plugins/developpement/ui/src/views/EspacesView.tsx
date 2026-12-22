/**
 * Espaces de travail : une issue en développement par espace, avec ses conversations (groupe
 * `ws:<repo>:<issue>`, cachées du chat global). « + Ajouter une issue » ouvre un espace ; dedans,
 * « Développer » démarre une conversation (contexte compact de l'issue : élément du backlog,
 * fonctionnalité, services techniques concernés), « En fond » l'implémente sans attendre. Les
 * espaces avancent en parallèle ; « Archiver » range un travail fini (conversations gardées).
 * Route : `{ issue? }` (ouverte depuis Gestion de projet) ouvre l'espace de cette issue.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { cadence, type ConversationInfo } from "@cadence/plugin-sdk";
import { Badge, Button, Card, Icon, Input, SectionLabel, Spinner, cn } from "@cadence/ui";
import { Empty, ErrorNote, PageHeader, RepoGate, notifyError } from "../components";
import {
  gp,
  issueContext,
  issueStatusMeta,
  pickableIssues,
  prFor,
  type Issue,
  type IssueList,
  type PullRequest,
  type PullRequestList,
  type Workspace,
} from "../domain";
import { useConversations } from "../useConversations";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";

const stateMeta: Record<ConversationInfo["state"], { label: string; dot: string }> = {
  idle: { label: "terminée", dot: "var(--color-green)" },
  running: { label: "en cours", dot: "var(--color-blue)" },
  "waiting-approval": { label: "vous attend", dot: "var(--color-amber)" },
  failed: { label: "en échec", dot: "var(--color-red)" },
  interrupted: { label: "interrompue", dot: "var(--color-tx3)" },
};

export function EspacesView({ params }: { params: Record<string, string> }) {
  const { repo, ready } = useSelection();
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const [archived, setArchived] = useState(false);
  const [picking, setPicking] = useState(false);
  const enabled = ready && !!repo;
  const list = useTool<{ workspaces: Workspace[] }>(
    "espaces_list",
    { repo, archived },
    String(tick),
    enabled,
  );
  const active = useTool<{ workspaces: Workspace[] }>(
    "espaces_list",
    { repo },
    String(tick),
    enabled,
  );
  const issues = useTool<IssueList>(
    gp("list_issues"),
    { repo, state: "open" },
    String(tick),
    enabled,
  );
  const pulls = useTool<PullRequestList>(
    gp("list_pull_requests"),
    { repo, state: "open" },
    String(tick),
    enabled,
  );
  const byNumber = useMemo(
    () => new Map((issues.data?.issues ?? []).map((i) => [i.number, i])),
    [issues.data],
  );
  const workspaces = list.data?.workspaces ?? [];

  const add = async (issue: Pick<Issue, "number" | "title">) => {
    if (!repo) return;
    try {
      await cadence.call("espace_add", { repo, issue: issue.number, title: issue.title });
      setPicking(false);
      setArchived(false);
      reload();
    } catch (e) {
      notifyError(e);
    }
  };

  // Arrivée depuis Gestion de projet (« Développer » d'une issue) : l'espace s'ouvre tout seul.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    const n = Number(params.issue);
    const key = `${repo}#${params.issue}`;
    if (!repo || !Number.isInteger(n) || n <= 0 || opened.current === key || !issues.data) return;
    opened.current = key;
    const known = byNumber.get(n);
    void add({ number: n, title: known?.title ?? params.title ?? `Issue #${n}` });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, params.issue, issues.data]);

  const pickable = pickableIssues(issues.data?.issues ?? [], active.data?.workspaces ?? []);

  return (
    <div className="flex h-full flex-col">
      <PageHeader icon="branch" title="Espaces de travail" subtitle={repo ?? undefined}>
        <div role="tablist" className="flex gap-1 rounded-control bg-p2 p-0.5">
          {[
            { id: false, label: "Actifs" },
            { id: true, label: "Archivés" },
          ].map((t) => (
            <button
              key={t.label}
              type="button"
              role="tab"
              aria-selected={archived === t.id}
              onClick={() => setArchived(t.id)}
              className={cn(
                "rounded-[5px] px-2.5 py-1 text-caption",
                archived === t.id
                  ? "bg-panel font-semibold text-tx shadow-sm"
                  : "text-tx3 hover:text-tx",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon="sparkle"
          disabled={!repo}
          title="L'IA développe les issues « à faire » du sprint l'une après l'autre"
          onClick={() =>
            repo &&
            void cadence.runAction("developper-sprint", { type: "sprint", repo }).catch(notifyError)
          }
        >
          Développer le sprint
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon="plus"
          disabled={!repo}
          onClick={() => setPicking((p) => !p)}
        >
          Ajouter une issue
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon="refresh"
          iconOnly
          aria-label="Rafraîchir"
          onClick={reload}
        />
      </PageHeader>
      <RepoGate repo={repo} ready={ready}>
        <div className="min-h-0 grow overflow-y-auto p-5">
          <div className="flex flex-col gap-3">
            <ErrorNote error={issues.error ?? list.error} />
            {picking && (
              <IssuePicker
                issues={pickable}
                loading={issues.loading && !issues.data}
                onPick={(i) => void add(i)}
                onClose={() => setPicking(false)}
              />
            )}
            {list.loading && !list.data ? (
              <Spinner />
            ) : workspaces.length === 0 ? (
              archived ? (
                <Empty icon="branch" title="Aucun espace archivé">
                  Archivez un espace quand son travail est fini : il quitte la liste, ses
                  conversations restent consultables.
                </Empty>
              ) : (
                <Empty icon="branch" title="Aucun espace de travail">
                  Un espace = une issue en développement. Ajoutez une issue : ses conversations
                  partent avec le contexte utile (élément du backlog, fonctionnalité, services de
                  l'architecture technique) et avancent en parallèle des autres espaces.
                </Empty>
              )
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(420px,1fr))] gap-3">
                {workspaces.map((w) => (
                  <WorkspaceCard
                    key={w.group}
                    workspace={w}
                    issue={byNumber.get(w.issue) ?? null}
                    pr={prFor(pulls.data?.pull_requests ?? [], w.issue)}
                    highlighted={String(w.issue) === params.issue}
                    onChanged={reload}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </RepoGate>
    </div>
  );
}

function IssuePicker({
  issues,
  loading,
  onPick,
  onClose,
}: {
  issues: Issue[];
  loading: boolean;
  onPick: (issue: Issue) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = issues.filter(
    (i) => !q || i.title.toLowerCase().includes(q) || `#${i.number}`.includes(q),
  );
  return (
    <Card className="flex flex-col gap-2 p-3">
      <div className="flex items-center gap-2">
        <Input
          size="md"
          autoFocus
          className="grow"
          placeholder="Chercher une issue ouverte (titre, #numéro)…"
          aria-label="Chercher une issue"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          size="sm"
          variant="quiet"
          icon="close"
          iconOnly
          aria-label="Fermer"
          onClick={onClose}
        />
      </div>
      {loading ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <p className="px-1 py-2 text-body-sm text-tx3">
          {issues.length === 0
            ? "Toutes les issues ouvertes ont déjà leur espace."
            : "Aucune issue ne correspond."}
        </p>
      ) : (
        <div className="flex max-h-[320px] flex-col overflow-y-auto">
          {shown.slice(0, 80).map((i) => (
            <button
              key={i.number}
              type="button"
              onClick={() => onPick(i)}
              className="flex items-center gap-2 rounded-field px-2 py-1.5 text-left hover:bg-p2"
            >
              <span className="mono w-12 shrink-0 text-tiny text-tx3">#{i.number}</span>
              <span className="min-w-0 grow truncate text-body-sm text-tx">{i.title}</span>
              {i.milestone && <Badge mono>{i.milestone}</Badge>}
              <Badge tone={issueStatusMeta[i.status].tone}>{issueStatusMeta[i.status].label}</Badge>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

function WorkspaceCard({
  workspace: w,
  issue,
  pr,
  highlighted,
  onChanged,
}: {
  workspace: Workspace;
  issue: Issue | null;
  pr: PullRequest | null;
  highlighted: boolean;
  onChanged: () => void;
}) {
  const { conversations } = useConversations(w.group);
  const [busy, setBusy] = useState(false);
  const run = async (action: "developper" | "implementer") => {
    setBusy(true);
    try {
      const id = await cadence.runAction(action, issueContext(w));
      if (action === "implementer")
        void cadence.notify(`#${w.issue} : implémentation lancée en fond.`, "success");
      else if (id) void cadence.conversations.open(id).catch(() => {});
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  const archive = async (archived: boolean) => {
    try {
      await cadence.call("espace_archive", { repo: w.repo, issue: w.issue, archived });
      onChanged();
    } catch (e) {
      notifyError(e);
    }
  };
  const running = (conversations ?? []).filter(
    (c) => c.state === "running" || c.state === "waiting-approval",
  ).length;
  return (
    <Card
      className={cn(
        "flex flex-col gap-3 p-4",
        highlighted && "border-green-line ring-2 ring-green/20",
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 grow">
          <div className="flex items-center gap-2">
            <span className="mono text-tiny text-tx3">#{w.issue}</span>
            {issue && (
              <Badge tone={issueStatusMeta[issue.status].tone}>
                {issueStatusMeta[issue.status].label}
              </Badge>
            )}
            {running > 0 && (
              <span className="flex items-center gap-1 text-tiny text-blue">
                <Spinner size={10} /> {running} active{running > 1 ? "s" : ""}
              </span>
            )}
          </div>
          <div className="mt-1 text-body leading-[1.4] font-medium text-tx">
            {issue?.title ?? w.title}
          </div>
        </div>
        {pr && (
          <button
            type="button"
            title={`${pr.title} — ouvrir sur GitHub`}
            onClick={() => void cadence.openExternal(pr.url)}
            className="mono flex shrink-0 items-center gap-1 rounded-control border border-line px-1.5 py-0.5 text-tiny text-tx2 hover:border-line2"
          >
            <Icon name="pullRequest" size={12} />#{pr.number}
            {pr.state === "draft" && <span className="text-tx3">brouillon</span>}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <SectionLabel>Conversations · {conversations?.length ?? "…"}</SectionLabel>
        {conversations === null ? (
          <Spinner />
        ) : conversations.length === 0 ? (
          <p className="text-caption text-tx3">
            Aucune conversation : « Développer » en démarre une.
          </p>
        ) : (
          conversations.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => void cadence.conversations.open(c.id)}
              className="flex items-center gap-2 rounded-field px-1.5 py-1 text-left hover:bg-p2"
              title="Ouvrir la conversation"
            >
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ background: stateMeta[c.state].dot }}
              />
              <span className="min-w-0 grow truncate text-body-sm text-tx2">{c.title}</span>
              <span className="shrink-0 text-tiny text-tx3">
                {c.mode === "background" ? "en fond · " : ""}
                {stateMeta[c.state].label}
              </span>
            </button>
          ))
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {w.archived ? (
          <>
            <Button size="sm" variant="secondary" onClick={() => void archive(false)}>
              Restaurer
            </Button>
            <span className="text-caption text-tx3">archivé {w.archived_at?.slice(0, 10)}</span>
          </>
        ) : (
          <>
            <Button
              size="sm"
              variant="primary"
              icon="sparkle"
              disabled={busy}
              onClick={() => void run("developper")}
            >
              Développer
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              title="L'IA implémente l'issue sans attendre de réponse, puis ouvre une PR en brouillon"
              onClick={() => void run("implementer")}
            >
              En fond
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon="review"
              disabled={!pr}
              title={
                pr ? "Revues de code et de conformité de cette issue" : "Pas encore de PR à relire"
              }
              onClick={() => void cadence.navigate("revues", { issue: String(w.issue) })}
            >
              Revue
            </Button>
            <div className="grow" />
            <Button
              size="sm"
              variant="quiet"
              title="Travail fini : l'espace quitte la liste, ses conversations restent consultables"
              onClick={() => void archive(true)}
            >
              Archiver
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}
