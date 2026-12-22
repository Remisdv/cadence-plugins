/**
 * CI locale : les tests du dépôt lancés sur la machine, à la place des workflows GitHub (pas de
 * quota consommé). Pour une PR : Cadence prépare un worktree réutilisé (dépendances et caches
 * gardés d'une fois sur l'autre), le plugin lit `.cadence/ci.yml` ou les étapes `run:` des
 * workflows GitHub, lance les jobs en parallèle selon leurs dépendances, puis publie le statut
 * `cadence/ci` sur le commit. Quand la CI est verte : « Fusionner » (PR sortie du brouillon au
 * besoin, fusionnée par Gestion de projet), et l'espace de travail de l'issue est archivé.
 * Route : `{ pr? }` choisit la PR.
 */
import { useEffect, useState } from "react";
import { cadence } from "@cadence/plugin-sdk";
import {
  Badge,
  Button,
  Callout,
  Card,
  Dialog,
  DialogBody,
  DialogHeader,
  Icon,
  Spinner,
  cn,
} from "@cadence/ui";
import { Empty, ErrorNote, PageHeader, RepoGate, notifyError } from "../components";
import {
  canMerge,
  duration,
  gp,
  lastRunFor,
  readyForCi,
  runStateMeta,
  type PullRequest,
  type PullRequestList,
  type Review,
  type RunView,
} from "../domain";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";

export function CiView({ params }: { params: Record<string, string> }) {
  const { repo, ready } = useSelection();
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const enabled = ready && !!repo;
  const pulls = useTool<PullRequestList>(
    gp("list_pull_requests"),
    { repo, state: "open" },
    String(tick),
    enabled,
  );
  const reviews = useTool<{ reviews: Review[] }>("revues_list", { repo }, String(tick), enabled);
  const runs = useTool<{ runs: RunView[] }>("ci_runs", { repo }, String(tick), enabled);
  const [selected, setSelected] = useState<number | null>(params.pr ? Number(params.pr) : null);
  useEffect(() => {
    if (params.pr) setSelected(Number(params.pr));
  }, [params.pr]);
  const prs = pulls.data?.pull_requests ?? [];
  const current = prs.find((p) => p.number === selected) ?? null;
  const allRuns = runs.data?.runs ?? [];

  return (
    <div className="flex h-full flex-col">
      <PageHeader icon="play" title="CI locale" subtitle={repo ?? undefined}>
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
        <div className="flex min-h-0 grow max-[860px]:flex-col">
          <aside className="flex w-[340px] shrink-0 flex-col gap-2 overflow-y-auto border-r border-line p-3 max-[860px]:w-full max-[860px]:border-r-0 max-[860px]:border-b">
            <ErrorNote error={pulls.error} />
            <span className="px-1 text-micro font-semibold tracking-[0.09em] text-tx3 uppercase">
              Pull requests ouvertes
            </span>
            {pulls.loading && !pulls.data ? (
              <Spinner />
            ) : prs.length === 0 ? (
              <p className="px-1 text-body-sm text-tx3">Aucune PR ouverte.</p>
            ) : (
              prs.map((p) => {
                const last = lastRunFor(allRuns, p.repo, p.number);
                const issue = p.issues[0];
                const reviewed = issue
                  ? readyForCi(reviews.data?.reviews ?? [], p.repo, issue)
                  : false;
                return (
                  <button
                    key={p.number}
                    type="button"
                    onClick={() => setSelected(p.number)}
                    className={cn(
                      "flex flex-col gap-1 rounded-field border px-3 py-2 text-left",
                      p.number === selected
                        ? "border-green-line bg-green-d"
                        : "border-line hover:border-line2",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="mono text-tiny text-tx3">#{p.number}</span>
                      <span className="min-w-0 grow truncate text-body-sm text-tx">{p.title}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-tiny text-tx3">
                      {last ? (
                        <Badge tone={runStateMeta[last.state].tone}>
                          CI {runStateMeta[last.state].label.toLowerCase()}
                        </Badge>
                      ) : (
                        <span>CI pas lancée</span>
                      )}
                      {issue ? (
                        reviewed ? (
                          <Badge tone="green">revue validée</Badge>
                        ) : (
                          <span>revue à faire</span>
                        )
                      ) : (
                        <span>sans issue liée</span>
                      )}
                      {p.state === "draft" && <span>brouillon</span>}
                    </span>
                  </button>
                );
              })
            )}
            <Card className="mt-2 p-3 text-caption leading-[1.55] text-tx3">
              <span className="font-semibold text-tx2">Plus de CI sur GitHub</span> : une fois la CI
              locale en place, désactivez les workflows du dépôt (GitHub › Actions) ; si la branche
              principale est protégée, exigez le statut <span className="mono">cadence/ci</span> à
              la place des anciens contrôles.
            </Card>
          </aside>
          <section className="min-w-0 grow overflow-y-auto p-5">
            {current && repo ? (
              <PrPanel
                key={current.number}
                repo={repo}
                pr={current}
                last={lastRunFor(allRuns, repo, current.number)}
                reviewed={
                  current.issues[0]
                    ? readyForCi(reviews.data?.reviews ?? [], repo, current.issues[0])
                    : false
                }
                onChanged={reload}
              />
            ) : (
              <Empty icon="play" title="Choisissez une pull request">
                La CI locale lance les tests du dépôt sur votre machine :{" "}
                <span className="mono">.cadence/ci.yml</span> s'il existe, sinon les commandes{" "}
                <span className="mono">run:</span> de vos workflows GitHub. Le résultat est publié
                sur la PR (<span className="mono">cadence/ci</span>).
              </Empty>
            )}
            {allRuns.length > 0 && <History runs={allRuns} />}
          </section>
        </div>
      </RepoGate>
    </div>
  );
}

function PrPanel({
  repo,
  pr,
  last,
  reviewed,
  onChanged,
}: {
  repo: string;
  pr: PullRequest;
  last: RunView | null;
  reviewed: boolean;
  onChanged: () => void;
}) {
  const [run, setRun] = useState<RunView | null>(last);
  const [starting, setStarting] = useState(false);
  const [merging, setMerging] = useState<"idle" | "confirm" | "busy">("idle");
  const [log, setLog] = useState<{ job: string; text: string } | null>(null);
  useEffect(() => setRun((r) => (r && r.state === "en_cours" ? r : last)), [last]);

  // Suivi de l'exécution en cours.
  useEffect(() => {
    if (!run || run.state !== "en_cours") return;
    const t = setInterval(() => {
      cadence
        .call<{ run: RunView }>("ci_status", { run: run.id })
        .then((r) => {
          setRun(r.run);
          if (r.run.state !== "en_cours") onChanged();
        })
        .catch(() => {});
    }, 1200);
    return () => clearInterval(t);
  }, [run?.id, run?.state]);

  const start = async () => {
    setStarting(true);
    try {
      // Clone local du dépôt (Cadence le crée au besoin) ; le plugin y récupère le commit de la PR.
      const path = await cadence.repos.checkout(repo);
      const res = await cadence.call<{ run: RunView }>(
        "ci_run",
        { repo, path, pr: pr.number },
        { timeoutMs: 0 },
      );
      setRun(res.run);
    } catch (e) {
      notifyError(e);
    } finally {
      setStarting(false);
    }
  };
  const merge = async () => {
    setMerging("busy");
    try {
      if (pr.state === "draft")
        await cadence.call(gp("mark_pull_request_ready"), { repo, number: pr.number });
      await cadence.call(gp("merge_pull_request"), {
        repo,
        number: pr.number,
        delete_branch: true,
      });
      for (const n of pr.issues)
        await cadence.call("espace_archive", { repo, issue: n, archived: true }).catch(() => {});
      void cadence.notify(
        `PR #${pr.number} fusionnée ; l'espace de travail est archivé.`,
        "success",
      );
      onChanged();
    } catch (e) {
      notifyError(e);
      setMerging("idle");
    }
  };
  const openLog = async (job: string) => {
    if (!run) return;
    try {
      const r = await cadence.call<{ log: string; truncated: boolean }>("ci_log", {
        run: run.id,
        job,
      });
      setLog({ job, text: (r.truncated ? "… (début coupé)\n" : "") + r.log });
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mono text-small text-tx3">#{pr.number}</span>
        <h2 className="min-w-0 grow truncate font-display text-title-sm font-semibold">
          {pr.title}
        </h2>
        <span className="mono text-caption text-tx3">
          {pr.head} → {pr.base}
        </span>
      </div>
      {!reviewed && (
        <Callout tone="warning">
          La revue de cette PR n'est pas validée : vous pouvez lancer la CI, mais pensez à la revue
          avant de fusionner.
        </Callout>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {run?.state === "en_cours" ? (
          <Button
            size="sm"
            variant="ghost"
            icon="stop"
            onClick={() => void cadence.call("ci_cancel", { run: run.id }).catch(notifyError)}
          >
            Annuler
          </Button>
        ) : (
          <Button
            size="sm"
            variant="primary"
            icon="play"
            disabled={starting}
            onClick={() => void start()}
          >
            {starting
              ? "Préparation du worktree…"
              : run
                ? "Relancer la CI locale"
                : "Lancer la CI locale"}
          </Button>
        )}
        {canMerge(run) &&
          (merging === "confirm" ? (
            <>
              <span className="text-caption text-tx2">
                Fusionner #{pr.number} dans {pr.base} ?
              </span>
              <Button size="sm" variant="success" onClick={() => void merge()}>
                Oui, fusionner
              </Button>
              <Button size="sm" variant="quiet" onClick={() => setMerging("idle")}>
                Annuler
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="success"
              icon="check"
              disabled={merging === "busy"}
              onClick={() => setMerging("confirm")}
            >
              {merging === "busy" ? "Fusion…" : "Fusionner la PR"}
            </Button>
          ))}
        <div className="grow" />
        {run && (
          <span className="text-caption text-tx3">
            <Badge tone={runStateMeta[run.state].tone}>{runStateMeta[run.state].label}</Badge>{" "}
            {run.state !== "en_cours" && duration(run.duration_ms)} ·{" "}
            <span className="mono">{run.sha.slice(0, 7)}</span>
          </span>
        )}
      </div>
      {run?.published && <p className="text-caption text-tx3">Statut GitHub : {run.published}</p>}
      {run?.error && <Callout tone="danger">{run.error}</Callout>}
      {run && (
        <>
          {run.sources.length > 0 && (
            <p className="text-caption text-tx3">
              Plan lu dans <span className="mono">{run.sources.join(", ")}</span>
              {run.skipped.length > 0 && ` · ${run.skipped.length} élément(s) sauté(s)`}
            </p>
          )}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
            {run.jobs.map((j) => (
              <Card key={j.id} className="flex flex-col gap-2 p-3">
                <div className="flex items-center gap-2">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ background: runStateMeta[j.state].dot }}
                  />
                  <span className="min-w-0 grow truncate text-body-sm font-semibold text-tx">
                    {j.name}
                  </span>
                  {j.state === "en_cours" ? (
                    <Spinner size={11} />
                  ) : (
                    <span className="text-tiny text-tx3">
                      {j.duration_ms ? duration(j.duration_ms) : runStateMeta[j.state].label}
                    </span>
                  )}
                </div>
                <ul className="flex flex-col gap-0.5">
                  {j.steps.map((s, i) => (
                    <li key={i} className="flex items-center gap-2 text-caption">
                      <Icon
                        name={
                          s.state === "reussi"
                            ? "check"
                            : s.state === "echec"
                              ? "close"
                              : s.state === "en_cours"
                                ? "clock"
                                : "chevronDown"
                        }
                        size={11}
                        className={cn(
                          s.state === "reussi"
                            ? "text-green"
                            : s.state === "echec"
                              ? "text-red"
                              : "text-tx3",
                          s.state === "attente" || s.state === "saute"
                            ? "opacity-40 -rotate-90"
                            : "",
                        )}
                      />
                      <span
                        className={cn(
                          "min-w-0 grow truncate",
                          s.state === "saute" ? "text-tx3 line-through" : "text-tx2",
                        )}
                      >
                        {s.name}
                      </span>
                      {s.exit_code != null && (
                        <span className="mono text-red">code {s.exit_code}</span>
                      )}
                      {s.duration_ms > 0 && (
                        <span className="text-tx3">{duration(s.duration_ms)}</span>
                      )}
                    </li>
                  ))}
                </ul>
                {j.tail.length > 0 && (
                  <pre className="mono max-h-[140px] overflow-auto rounded-control bg-bg p-2 text-[10.5px] leading-[1.45] whitespace-pre-wrap text-tx3">
                    {j.tail.slice(-12).join("\n")}
                  </pre>
                )}
                {j.state !== "attente" && (
                  <button
                    type="button"
                    className="self-start text-tiny text-tx3 hover:text-tx"
                    onClick={() => void openLog(j.id)}
                  >
                    Journal complet
                  </button>
                )}
              </Card>
            ))}
          </div>
          {run.skipped.length > 0 && (
            <details className="text-caption text-tx3">
              <summary className="cursor-pointer">Sauté en local</summary>
              <ul className="mt-1 list-disc pl-5">
                {run.skipped.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {log && (
        <Dialog open onOpenChange={(o) => !o && setLog(null)} width={900}>
          <DialogHeader title={`Journal · ${log.job}`} icon="file" />
          <DialogBody>
            <pre className="mono max-h-[65vh] overflow-auto text-[11px] leading-[1.5] whitespace-pre-wrap text-tx2">
              {log.text}
            </pre>
          </DialogBody>
        </Dialog>
      )}
    </div>
  );
}

function History({ runs }: { runs: RunView[] }) {
  return (
    <div className="mt-6 flex flex-col gap-1.5">
      <span className="text-micro font-semibold tracking-[0.09em] text-tx3 uppercase">
        Exécutions récentes
      </span>
      {runs.slice(0, 12).map((r) => (
        <div key={r.id} className="flex items-center gap-2 text-caption text-tx2">
          <span className="size-2 rounded-full" style={{ background: runStateMeta[r.state].dot }} />
          <span className="mono text-tx3">{r.pr ? `#${r.pr}` : r.branch}</span>
          <span className="mono text-tx3">{r.sha.slice(0, 7)}</span>
          <span>{runStateMeta[r.state].label}</span>
          <span className="text-tx3">{duration(r.duration_ms)}</span>
          <span className="grow truncate text-tx3">
            {r.started_at.replace("T", " ").slice(0, 16)}
          </span>
        </div>
      ))}
    </div>
  );
}
