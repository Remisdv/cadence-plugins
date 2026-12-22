/**
 * Données du plugin Développement (serveur `cadence-developpement`) et celles lues chez Gestion de
 * projet (`gestion-projet__…`, plugin dont il dépend), leur vocabulaire d'affichage et les
 * contextes des actions IA. Fonctions pures, testées.
 */
import type { BadgeTone } from "@cadence/ui";

/** Plugin dont celui-ci dépend : issues, PR et architectures viennent de lui. */
export const GP = "gestion-projet";
export const gp = (tool: string) => `${GP}__${tool}`;

/* ---------- Gestion de projet (sous-ensemble) ---------- */

export type IssueStatus = "todo" | "doing" | "review" | "done";

export interface Issue {
  repo: string;
  number: number;
  title: string;
  state: "open" | "closed";
  status: IssueStatus;
  type: string | null;
  points: number | null;
  milestone: string | null;
  assignees: string[];
  url: string;
}

export interface IssueList {
  issues: Issue[];
}

export type PrState = "draft" | "open" | "merged" | "closed";
export type CiState = "none" | "pending" | "success" | "failure";

export interface PullRequest {
  repo: string;
  number: number;
  title: string;
  state: PrState;
  head: string;
  base: string;
  url: string;
  issues: number[];
  ci: { state: CiState; passed: number; total: number };
  additions: number;
  deletions: number;
}

export interface PullRequestList {
  pull_requests: PullRequest[];
}

/** PR ouverte (ou en brouillon) liée à une issue. */
export const prFor = (pulls: readonly PullRequest[], issue: number) =>
  pulls.find((p) => (p.state === "open" || p.state === "draft") && p.issues.includes(issue)) ??
  null;

/* ---------- Espaces de travail ---------- */

export interface Workspace {
  repo: string;
  issue: number;
  title: string;
  created_at: string;
  archived: boolean;
  archived_at?: string | null;
  /** Groupe des conversations de l'espace (`ws:<repo>:<issue>`). */
  group: string;
}

/** Groupe réservé du contexte d'une action : la conversation rejoint l'espace. */
export const workspaceGroup = (w: Pick<Workspace, "repo" | "issue" | "title">) => ({
  id: `ws:${w.repo}:${w.issue}`,
  label: `#${w.issue} ${w.title}`.slice(0, 80),
});

/** Contexte de « Développer » / « Implémenter en fond » (type `issue`). */
export const issueContext = (w: Pick<Workspace, "repo" | "issue" | "title">) => ({
  type: "issue" as const,
  repo: w.repo,
  issue: w.issue,
  group: workspaceGroup(w),
});

/** Contexte des revues (type `revue`) : l'issue et sa PR, dans l'espace s'il existe. */
export const reviewContext = (repo: string, issue: number, title: string, pr: number | null) => ({
  type: "revue" as const,
  repo,
  issue,
  ...(pr ? { pr } : {}),
  group: workspaceGroup({ repo, issue, title }),
});

/** Issues qu'on peut ouvrir dans un espace : ouvertes, sans espace actif, triées par numéro. */
export function pickableIssues(
  issues: readonly Issue[],
  workspaces: readonly Workspace[],
): Issue[] {
  const taken = new Set(workspaces.filter((w) => !w.archived).map((w) => `${w.repo}#${w.issue}`));
  return issues
    .filter((i) => i.state === "open" && !taken.has(`${i.repo}#${i.number}`))
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.number - b.number);
}

const STATUS_RANK: Record<IssueStatus, number> = { doing: 0, todo: 1, review: 2, done: 3 };

export const issueStatusMeta: Record<IssueStatus, { label: string; tone: BadgeTone }> = {
  todo: { label: "À faire", tone: "neutral" },
  doing: { label: "En cours", tone: "clay" },
  review: { label: "En revue", tone: "blue" },
  done: { label: "Fait", tone: "green" },
};

/* ---------- Revues ---------- */

export type ReviewKind = "code" | "conformite";
export type ReviewStatus = "en_cours" | "a_corriger" | "validee" | "escaladee";
export type Severity = "bloquant" | "important" | "mineur" | "preexistant";
export type FindingStatus = "ouvert" | "corrige" | "ecarte" | "correctif_rate" | "resolu";

export interface Finding {
  fingerprint: string;
  title: string;
  severity: Severity;
  category: string;
  file: string;
  line?: number | null;
  evidence: string;
  fix?: string;
  confidence: number;
  spec_ref?: string;
  status: FindingStatus;
  first_pass: number;
  last_pass: number;
  reopened: number;
  resolution?: "corriger_code" | "mettre_a_jour_spec" | null;
  dismissed_because?: string;
}

export interface ReviewPass {
  number: number;
  at: string;
  head?: string;
  reported: string[];
  blocking: number;
  dropped: number;
}

export interface Review {
  repo: string;
  issue: number;
  kind: ReviewKind;
  pr?: number | null;
  status: ReviewStatus;
  escalation?: string;
  passes: ReviewPass[];
  findings: Finding[];
  created_at: string;
  updated_at: string;
  open_blocking: number;
}

export const reviewKindMeta: Record<ReviewKind, { label: string; action: string; hint: string }> = {
  code: {
    label: "Revue de code",
    action: "revue-code",
    hint: "bugs, sécurité et règles du projet, sur le diff de la fonctionnalité seulement",
  },
  conformite: {
    label: "Conformité",
    action: "revue-conformite",
    hint: "écarts avec l'architecture fonctionnelle et technique : corriger le code ou mettre à jour les maquettes",
  },
};

export const reviewStatusMeta: Record<ReviewStatus, { label: string; tone: BadgeTone }> = {
  en_cours: { label: "En cours", tone: "neutral" },
  a_corriger: { label: "À corriger", tone: "amber" },
  validee: { label: "Validée", tone: "green" },
  escaladee: { label: "À trancher", tone: "red" },
};

export const findingStatusMeta: Record<FindingStatus, { label: string; tone: BadgeTone }> = {
  ouvert: { label: "Ouvert", tone: "amber" },
  corrige: { label: "Corrigé, à vérifier", tone: "blue" },
  ecarte: { label: "Écarté", tone: "neutral" },
  correctif_rate: { label: "Correctif raté", tone: "red" },
  resolu: { label: "Résolu", tone: "green" },
};

export const severityMeta: Record<Severity, { label: string; tone: BadgeTone }> = {
  bloquant: { label: "Bloquant", tone: "red" },
  important: { label: "Important", tone: "amber" },
  mineur: { label: "Mineur", tone: "neutral" },
  preexistant: { label: "Préexistant", tone: "muted" },
};

/** Revue d'une issue de ce type (la plus récente d'abord dans la liste). */
export const reviewOf = (
  reviews: readonly Review[],
  repo: string,
  issue: number,
  kind: ReviewKind,
) => reviews.find((r) => r.repo === repo && r.issue === issue && r.kind === kind) ?? null;

/** Prête pour la CI : revue de code validée et conformité validée (ou non demandée). */
export function readyForCi(reviews: readonly Review[], repo: string, issue: number): boolean {
  const code = reviewOf(reviews, repo, issue, "code");
  const conf = reviewOf(reviews, repo, issue, "conformite");
  return code?.status === "validee" && (!conf || conf.status === "validee");
}

/* ---------- CI locale ---------- */

export type RunState = "attente" | "en_cours" | "reussi" | "echec" | "saute" | "annule";

export interface StepView {
  name: string;
  state: RunState;
  exit_code?: number | null;
  duration_ms: number;
}

export interface JobView {
  id: string;
  name: string;
  needs: string[];
  state: RunState;
  steps: StepView[];
  duration_ms: number;
  tail: string[];
}

export interface RunView {
  id: string;
  repo: string;
  pr?: number | null;
  branch?: string | null;
  sha: string;
  state: RunState;
  started_at: string;
  finished_at?: string | null;
  duration_ms: number;
  sources: string[];
  skipped: string[];
  jobs: JobView[];
  published?: string | null;
  error?: string | null;
}

export const runStateMeta: Record<RunState, { label: string; tone: BadgeTone; dot: string }> = {
  attente: { label: "En attente", tone: "neutral", dot: "var(--color-tx3)" },
  en_cours: { label: "En cours", tone: "blue", dot: "var(--color-blue)" },
  reussi: { label: "Réussi", tone: "green", dot: "var(--color-green)" },
  echec: { label: "Échec", tone: "red", dot: "var(--color-red)" },
  saute: { label: "Sauté", tone: "muted", dot: "var(--color-tx3)" },
  annule: { label: "Annulé", tone: "neutral", dot: "var(--color-tx3)" },
};

/** « 2 min 04 s », « 850 ms ». */
export function duration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

/** Dernière exécution d'une PR. */
export const lastRunFor = (runs: readonly RunView[], repo: string, pr: number) =>
  runs.find((r) => r.repo === repo && r.pr === pr) ?? null;

/**
 * Fusion possible : la dernière CI locale de la PR a réussi sur son commit de tête actuel (le
 * statut GitHub `cadence/ci` en témoigne : `ci.state` success quand c'est le seul contrôle).
 */
export function canMerge(run: RunView | null): boolean {
  return run?.state === "reussi";
}
