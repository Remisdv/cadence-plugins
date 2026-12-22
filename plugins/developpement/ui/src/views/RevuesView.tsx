/**
 * Revues : les issues qui ont du code à relire (une PR ouverte), avec pour chacune la revue de
 * code et la revue de conformité à l'architecture. Une revue se fait en passes : chaque passe
 * relit tout le diff, ne garde que les constats vérifiés, propose les correctifs, puis la passe
 * suivante vérifie qu'ils marchent. L'écran montre l'état (en cours, à corriger, validée, à
 * trancher), les passes et les constats ; « CI locale » s'ouvre quand les revues sont validées.
 * Route : `{ issue? }` déplie cette issue.
 */
import { useState } from "react";
import { cadence } from "@cadence/plugin-sdk";
import { Badge, Button, Card, Icon, Spinner, cn } from "@cadence/ui";
import { Empty, ErrorNote, PageHeader, RepoGate, notifyError } from "../components";
import {
  findingStatusMeta,
  gp,
  prFor,
  readyForCi,
  reviewContext,
  reviewKindMeta,
  reviewOf,
  reviewStatusMeta,
  severityMeta,
  type Issue,
  type IssueList,
  type PullRequest,
  type PullRequestList,
  type Review,
  type ReviewKind,
} from "../domain";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";

export function RevuesView({ params }: { params: Record<string, string> }) {
  const { repo, ready } = useSelection();
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const enabled = ready && !!repo;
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
  const reviews = useTool<{ reviews: Review[] }>("revues_list", { repo }, String(tick), enabled);
  const allPulls = pulls.data?.pull_requests ?? [];
  const allReviews = reviews.data?.reviews ?? [];
  const rows = (issues.data?.issues ?? [])
    .map((i) => ({ issue: i, pr: prFor(allPulls, i.number) }))
    .filter((r) => r.pr || r.issue.status === "review")
    .sort((a, b) => Number(!!b.pr) - Number(!!a.pr) || a.issue.number - b.issue.number);

  return (
    <div className="flex h-full flex-col">
      <PageHeader icon="review" title="Revues" subtitle={repo ?? undefined}>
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
            <ErrorNote error={issues.error ?? pulls.error ?? reviews.error} />
            <p className="text-caption leading-[1.6] text-tx3">
              Chaque revue relit le diff de la fonctionnalité, rien d'autre, et ne garde que les
              constats prouvés et confirmés par un second regard ; une passe sans constat termine la
              revue. Les correctifs proposés ne s'appliquent qu'avec votre accord, puis une nouvelle
              passe vérifie qu'ils marchent.
            </p>
            {(issues.loading && !issues.data) || (pulls.loading && !pulls.data) ? (
              <Spinner />
            ) : rows.length === 0 ? (
              <Empty icon="review" title="Rien à relire">
                Les issues apparaissent ici dès qu'elles ont une pull request ouverte (développée
                depuis un espace de travail, par exemple).
              </Empty>
            ) : (
              rows.map(({ issue, pr }) => (
                <ReviewRow
                  key={issue.number}
                  issue={issue}
                  pr={pr}
                  reviews={allReviews}
                  open={String(issue.number) === params.issue}
                />
              ))
            )}
          </div>
        </div>
      </RepoGate>
    </div>
  );
}

function ReviewRow({
  issue,
  pr,
  reviews,
  open: initiallyOpen,
}: {
  issue: Issue;
  pr: PullRequest | null;
  reviews: Review[];
  open: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const ci = readyForCi(reviews, issue.repo, issue.number);
  const launch = (kind: ReviewKind) =>
    void cadence
      .runAction(
        reviewKindMeta[kind].action,
        reviewContext(issue.repo, issue.number, issue.title, pr?.number ?? null),
      )
      .then((id) => {
        if (id) void cadence.conversations.open(id).catch(() => {});
      })
      .catch(notifyError);
  return (
    <Card className={cn("flex flex-col gap-3 p-4", initiallyOpen && "border-green-line")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mono text-tiny text-tx3">#{issue.number}</span>
        <span className="min-w-0 grow truncate text-body font-medium text-tx">{issue.title}</span>
        {pr ? (
          <button
            type="button"
            onClick={() => void cadence.openExternal(pr.url)}
            className="mono flex items-center gap-1 text-tiny text-tx2 hover:text-tx"
            title={pr.title}
          >
            <Icon name="pullRequest" size={12} />#{pr.number}
            <span className="text-green">+{pr.additions}</span>{" "}
            <span className="text-red">−{pr.deletions}</span>
          </button>
        ) : (
          <span className="text-tiny text-tx3">sans PR</span>
        )}
        <Button
          size="sm"
          variant={ci ? "primary" : "ghost"}
          icon="play"
          disabled={!ci || !pr}
          title={
            ci
              ? "Lancer la CI locale sur cette PR"
              : "La revue de code (et la conformité, si elle a été lancée) doit être validée d'abord"
          }
          onClick={() => pr && void cadence.navigate("ci", { pr: String(pr.number) })}
        >
          CI locale
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
        {(["code", "conformite"] as const).map((kind) => (
          <KindPanel
            key={kind}
            kind={kind}
            review={reviewOf(reviews, issue.repo, issue.number, kind)}
            disabled={!pr}
            onLaunch={() => launch(kind)}
            onDetails={() => setOpen(true)}
          />
        ))}
      </div>
      {open && (
        <div className="flex flex-col gap-3 border-t border-line pt-3">
          {(["code", "conformite"] as const).map((kind) => {
            const r = reviewOf(reviews, issue.repo, issue.number, kind);
            return r ? <Details key={kind} review={r} /> : null;
          })}
          <button
            type="button"
            className="self-start text-caption text-tx3 hover:text-tx"
            onClick={() => setOpen(false)}
          >
            Masquer le détail
          </button>
        </div>
      )}
    </Card>
  );
}

function KindPanel({
  kind,
  review,
  disabled,
  onLaunch,
  onDetails,
}: {
  kind: ReviewKind;
  review: Review | null;
  disabled: boolean;
  onLaunch: () => void;
  onDetails: () => void;
}) {
  const meta = reviewKindMeta[kind];
  const status = review ? reviewStatusMeta[review.status] : null;
  const failed = review?.findings.filter((f) => f.status === "correctif_rate").length ?? 0;
  const closed = review?.status === "validee" || review?.status === "escaladee";
  return (
    <div className="flex flex-col gap-2 rounded-field border border-line bg-p2 p-3">
      <div className="flex items-center gap-2">
        <span className="text-body-sm font-semibold text-tx">{meta.label}</span>
        {status ? (
          <Badge tone={status.tone}>{status.label}</Badge>
        ) : (
          <span className="text-caption text-tx3">pas lancée</span>
        )}
      </div>
      {review ? (
        <button
          type="button"
          onClick={onDetails}
          className="text-left text-caption leading-[1.5] text-tx3 hover:text-tx2"
        >
          {review.passes.length} passe{review.passes.length > 1 ? "s" : ""}
          {review.open_blocking > 0 &&
            ` · ${review.open_blocking} constat(s) bloquant(s) ouvert(s)`}
          {failed > 0 && <span className="text-red"> · {failed} correctif(s) raté(s)</span>}
          {review.status === "validee" &&
            review.passes.at(-1)?.blocking === 0 &&
            " · dernière passe sans constat bloquant"}
          {review.escalation && <span className="block text-red">{review.escalation}</span>}
        </button>
      ) : (
        <p className="text-caption leading-[1.5] text-tx3">{meta.hint}</p>
      )}
      <Button
        size="xs"
        variant={review && !closed ? "secondary" : "ghost"}
        icon="sparkle"
        disabled={disabled}
        className="self-start"
        onClick={onLaunch}
      >
        {!review ? "Lancer" : closed ? "Relancer" : "Reprendre"}
      </Button>
    </div>
  );
}

function Details({ review }: { review: Review }) {
  const order = { correctif_rate: 0, ouvert: 1, corrige: 2, resolu: 3, ecarte: 4 } as const;
  const findings = [...review.findings].sort((a, b) => order[a.status] - order[b.status]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-caption text-tx3">
        <span className="font-semibold text-tx2">{reviewKindMeta[review.kind].label}</span>
        {review.passes.map((p) => (
          <span key={p.number} className="rounded-control border border-line px-1.5 py-0.5">
            Passe {p.number} : {p.blocking === 0 ? "rien de bloquant" : `${p.blocking} bloquant(s)`}
            {p.dropped > 0 && ` · ${p.dropped} écarté(s) faute de preuve`}
          </span>
        ))}
      </div>
      {findings.length === 0 ? (
        <p className="text-caption text-tx3">Aucun constat.</p>
      ) : (
        findings.map((f) => (
          <details key={f.fingerprint} className="rounded-field border border-line px-3 py-2">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-body-sm">
              <Badge tone={severityMeta[f.severity].tone}>{severityMeta[f.severity].label}</Badge>
              <Badge tone={findingStatusMeta[f.status].tone}>
                {findingStatusMeta[f.status].label}
              </Badge>
              <span className="min-w-0 grow text-tx">{f.title}</span>
              <span className="mono text-tiny text-tx3">
                {f.file}
                {f.line ? `:${f.line}` : ""}
              </span>
            </summary>
            <div className="mt-2 flex flex-col gap-1.5 text-caption leading-[1.55] text-tx2">
              <p className="whitespace-pre-wrap">{f.evidence}</p>
              {f.spec_ref && <p className="text-tx3">Maquette : {f.spec_ref}</p>}
              {f.fix && <p className="text-tx3">Correctif proposé : {f.fix}</p>}
              {f.reopened > 0 && (
                <p className="text-red">Revenu {f.reopened} fois après correction.</p>
              )}
              {f.resolution === "mettre_a_jour_spec" && (
                <p className="text-green">Réglé en mettant à jour la maquette.</p>
              )}
              {f.dismissed_because && <p className="text-tx3">Écarté : {f.dismissed_because}</p>}
              <p className="text-tiny text-tx3">
                passe {f.first_pass}
                {f.last_pass !== f.first_pass && ` → ${f.last_pass}`} · confiance {f.confidence}
              </p>
            </div>
          </details>
        ))
      )}
    </div>
  );
}
