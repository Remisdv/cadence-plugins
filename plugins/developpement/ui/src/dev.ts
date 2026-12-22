/**
 * Hôte simulé pour `pnpm dev` (hors de Cadence) : un dépôt, ses issues et PR (outils de Gestion de
 * projet simulés, `gestion-projet__…`), deux espaces de travail, des revues (une validée, une à
 * corriger avec un correctif raté) et une CI locale qui avance. `?view=espaces`, `revues` ou `ci`.
 */
import type { ConversationInfo, MockHostOptions } from "@cadence/plugin-sdk";
import type { Issue, PullRequest, Review, RunView, Workspace } from "./domain";

type Args = Record<string, unknown>;
const REPO = "RemiSDV/cadence";
const params = new URLSearchParams(location.search);
const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");

const issue = (number: number, title: string, status: Issue["status"]): Issue => ({
  repo: REPO,
  number,
  title,
  state: "open",
  status,
  type: "feat",
  points: 3,
  milestone: "0.1.2",
  assignees: ["RemiSDV"],
  url: `https://github.com/${REPO}/issues/${number}`,
});

const issues: Issue[] = [
  issue(156, "Message d'erreur quand le quota de l'API est épuisé", "review"),
  issue(158, "Un admin doit avoir accès à la page Clients", "doing"),
  issue(160, "Exporter la liste en PDF", "todo"),
  issue(161, "Notifications quand un produit est ajouté", "todo"),
];

const pr = (
  number: number,
  title: string,
  head: string,
  issueNo: number,
  state: PullRequest["state"],
): PullRequest => ({
  repo: REPO,
  number,
  title,
  state,
  head,
  base: "release/0.1.2",
  url: `https://github.com/${REPO}/pull/${number}`,
  issues: [issueNo],
  ci: { state: "none", passed: 0, total: 0 },
  additions: 120,
  deletions: 14,
});

const pulls: PullRequest[] = [
  pr(170, "fix(#156) : message clair quand le quota est épuisé", "fix/156-quota", 156, "draft"),
  pr(171, "feat(#158) : accès admin à la page Clients", "feat/158-acces-clients", 158, "draft"),
];

let workspaces: Workspace[] = [
  {
    repo: REPO,
    issue: 158,
    title: issues[1]!.title,
    created_at: "2026-12-20T09:00:00Z",
    archived: false,
    group: `ws:${REPO}:158`,
  },
  {
    repo: REPO,
    issue: 156,
    title: issues[0]!.title,
    created_at: "2026-12-18T09:00:00Z",
    archived: false,
    group: `ws:${REPO}:156`,
  },
  {
    repo: REPO,
    issue: 149,
    title: "Connexion GitHub par device flow",
    created_at: "2026-12-10T09:00:00Z",
    archived: true,
    archived_at: "2026-12-15T17:00:00Z",
    group: `ws:${REPO}:149`,
  },
];

const reviews: Review[] = [
  {
    repo: REPO,
    issue: 156,
    kind: "code",
    pr: 170,
    status: "validee",
    passes: [
      { number: 1, at: "2026-12-19T10:00:00Z", reported: ["a1"], blocking: 1, dropped: 2 },
      { number: 2, at: "2026-12-19T11:00:00Z", reported: [], blocking: 0, dropped: 0 },
    ],
    findings: [
      {
        fingerprint: "a1",
        title: "Le délai de remise à zéro est lu en secondes au lieu de millisecondes",
        severity: "important",
        category: "correction",
        file: "src/lib/github/errors.ts",
        line: 42,
        evidence:
          "`new Date(reset)` avec `reset` en secondes (en-tête x-ratelimit-reset) : l'heure affichée est en 1970.",
        fix: "new Date(reset * 1000)",
        confidence: 95,
        status: "resolu",
        first_pass: 1,
        last_pass: 1,
        reopened: 0,
      },
    ],
    created_at: "2026-12-19T10:00:00Z",
    updated_at: "2026-12-19T11:00:00Z",
    open_blocking: 0,
  },
  {
    repo: REPO,
    issue: 158,
    kind: "code",
    pr: 171,
    status: "a_corriger",
    passes: [
      { number: 1, at: "2026-12-21T10:00:00Z", reported: ["b1"], blocking: 1, dropped: 1 },
      { number: 2, at: "2026-12-21T11:00:00Z", reported: ["b1"], blocking: 1, dropped: 0 },
    ],
    findings: [
      {
        fingerprint: "b1",
        title: "Le rôle n'est vérifié que côté écran",
        severity: "bloquant",
        category: "securite",
        file: "apps/api/src/clients/clients.controller.ts",
        line: 18,
        evidence:
          "GET /clients n'a pas de garde de rôle : un client authentifié lit la liste en appelant l'API directement.",
        fix: "Ajouter @Roles('admin', 'commercial') et le RolesGuard.",
        confidence: 92,
        status: "correctif_rate",
        first_pass: 1,
        last_pass: 2,
        reopened: 1,
      },
    ],
    created_at: "2026-12-21T10:00:00Z",
    updated_at: "2026-12-21T11:00:00Z",
    open_blocking: 1,
  },
];

const finished: RunView = {
  id: "ci-20261219t120000z",
  repo: REPO,
  pr: 170,
  sha: "4f1c2a9e0b7d",
  state: "reussi",
  started_at: "2026-12-19T12:00:00Z",
  finished_at: "2026-12-19T12:01:52Z",
  duration_ms: 112_000,
  sources: [".github/workflows/ci.yml"],
  skipped: ["« ui » › « Publier » : condition liée à GitHub"],
  jobs: [
    {
      id: "ci/ui",
      name: "Écrans",
      needs: [],
      state: "reussi",
      duration_ms: 64_000,
      tail: ["Tests  200 passed (200)"],
      steps: [
        { name: "pnpm install --frozen-lockfile", state: "reussi", duration_ms: 3_100 },
        { name: "Tests", state: "reussi", duration_ms: 18_000 },
        { name: "Build", state: "reussi", duration_ms: 42_900 },
      ],
    },
    {
      id: "ci/serveur",
      name: "Serveur",
      needs: [],
      state: "reussi",
      duration_ms: 112_000,
      tail: ["test result: ok. 121 passed"],
      steps: [{ name: "cargo test", state: "reussi", duration_ms: 112_000 }],
    },
  ],
  published: "cadence/ci : success",
};
let runs: RunView[] = [finished];

/** Exécution simulée qui avance à chaque lecture. */
function advance(run: RunView) {
  if (run.state !== "en_cours") return run;
  const elapsed = Date.now() - Date.parse(run.started_at);
  const steps = run.jobs.flatMap((j) => j.steps);
  const done = Math.min(steps.length, Math.floor(elapsed / 1500));
  steps.forEach((s, i) => {
    s.state = i < done ? "reussi" : i === done ? "en_cours" : "attente";
    s.duration_ms = i < done ? 1500 : 0;
  });
  for (const j of run.jobs) {
    j.state = j.steps.every((s) => s.state === "reussi")
      ? "reussi"
      : j.steps.some((s) => s.state !== "attente")
        ? "en_cours"
        : "attente";
    j.tail = j.steps.filter((s) => s.state !== "attente").map((s) => `▶ ${s.name}`);
  }
  if (done >= steps.length) {
    run.state = "reussi";
    run.duration_ms = elapsed;
    run.finished_at = now();
    run.published = "cadence/ci : success";
  }
  return run;
}

const conversations: ConversationInfo[] = [
  {
    id: "c-158-1",
    title: "Développer #158 — accès admin à la page Clients",
    ai: "claude-code",
    model: "claude-opus",
    state: "running",
    mode: "chat",
    action: "developper",
    group: { id: `ws:${REPO}:158`, label: "#158" },
    createdAt: "2026-12-21T09:00:00Z",
    updatedAt: "2026-12-21T09:30:00Z",
    turns: 6,
  },
  {
    id: "c-158-2",
    title: "Revue de code #158 (passe 2)",
    ai: "claude-code",
    model: "claude-opus",
    state: "waiting-approval",
    mode: "chat",
    action: "revue-code",
    group: { id: `ws:${REPO}:158`, label: "#158" },
    createdAt: "2026-12-21T10:00:00Z",
    updatedAt: "2026-12-21T11:00:00Z",
    turns: 4,
  },
  {
    id: "c-156-1",
    title: "Implémenter #156 en fond",
    ai: "claude-code",
    model: "claude-opus",
    state: "idle",
    mode: "background",
    action: "implementer",
    group: { id: `ws:${REPO}:156`, label: "#156" },
    createdAt: "2026-12-18T09:00:00Z",
    updatedAt: "2026-12-18T09:40:00Z",
    turns: 2,
  },
] as ConversationInfo[];

export const devHost: MockHostOptions = {
  plugin: { id: "developpement", version: "0.1.0" },
  route: {
    view: params.get("view") ?? "espaces",
    params: params.get("pr") ? { pr: params.get("pr")! } : {},
  },
  repos: { repos: [REPO], selection: { kind: "one", repo: REPO } },
  conversations: { modes: { implementer: "background" }, conversations: conversations as never },
  tools: {
    // Gestion de projet (plugin dont celui-ci dépend).
    "gestion-projet__list_issues": () => ({ repo: REPO, issues }),
    "gestion-projet__list_pull_requests": () => ({ repo: REPO, pull_requests: pulls }),
    "gestion-projet__mark_pull_request_ready": ({ number }: Args) => {
      const p = pulls.find((x) => x.number === number);
      if (p) p.state = "open";
      return { number };
    },
    "gestion-projet__merge_pull_request": ({ number }: Args) => {
      const p = pulls.find((x) => x.number === number);
      if (p) p.state = "merged";
      return { merged: true, number };
    },
    // Serveur du plugin.
    espaces_list: ({ archived }: Args) => ({
      workspaces: workspaces.filter((w) => w.archived === !!archived),
    }),
    espace_add: ({ repo, issue: n, title }: Args) => {
      let w = workspaces.find((x) => x.repo === repo && x.issue === n);
      if (w) Object.assign(w, { archived: false, archived_at: null });
      else {
        w = {
          repo: String(repo),
          issue: Number(n),
          title: String(title),
          created_at: now(),
          archived: false,
          group: `ws:${String(repo)}:${String(n)}`,
        };
        workspaces = [w, ...workspaces];
      }
      return { workspace: w };
    },
    espace_archive: ({ repo, issue: n, archived }: Args) => {
      const w = workspaces.find((x) => x.repo === repo && x.issue === n);
      if (!w) throw new Error(`Pas d'espace de travail pour ${String(repo)}#${String(n)}.`);
      Object.assign(w, { archived: !!archived, archived_at: archived ? now() : null });
      return { workspace: w };
    },
    revues_list: () => ({ reviews }),
    ci_runs: () => ({ runs: runs.map(advance) }),
    ci_status: ({ run }: Args) => ({ run: advance(runs.find((r) => r.id === run)!) }),
    ci_run: ({ pr: n }: Args) => {
      const run: RunView = {
        ...structuredClone(finished),
        id: `ci-${Date.now()}`,
        pr: Number(n),
        sha: "9a8b7c6d5e4f",
        state: "en_cours",
        started_at: new Date().toISOString(),
        finished_at: null,
        duration_ms: 0,
        published: "cadence/ci : pending",
      };
      runs = [run, ...runs];
      return { run: advance(run) };
    },
    ci_cancel: ({ run }: Args) => {
      const r = runs.find((x) => x.id === run);
      if (r) r.state = "annule";
      return { cancelled: true };
    },
    ci_log: ({ job }: Args) => ({
      log: `▶ ${String(job)}\n$ pnpm test\n\n Tests  200 passed (200)\n`,
      truncated: false,
    }),
  },
};
