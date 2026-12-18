/**
 * Hôte simulé pour `pnpm dev` hors de Cadence : deux dépôts suivis (service `repos` simulé) et
 * des issues, versions, pull requests et releases d'exemple, sans réseau. `?view=sprint`,
 * `roadmap`, `versions`, `pull-requests` ou `setup-depots` ouvre une vue (`&version=0.1.2` : détail
 * d'une version ; `?view=issue&number=156` : détail d'une issue ; `?view=mes-issues` : issues
 * assignées au compte simulé RemiSDV). Dans Cadence (iframe), ce module n'est pas utilisé.
 */
import type { MockHostOptions } from "@cadence/plugin-sdk";
import type {
  AccountRepo,
  Collaborators,
  ArchiTemplate,
  Architecture,
  Issue,
  Design,
  JalonView,
  Planning,
  ProjectView,
  PullRequest,
  Release,
  RoadmapPlan,
  Version,
} from "./domain";
import { issueWeight, pointsByStatus, sprintStart } from "./planning";
// Bibliothèque de modèles du serveur, la même qu'en vrai.
import archiTemplates from "../../server/src/templates.json";
// Taxonomie des catégories livrée avec le serveur.
import defaultCategories from "../../server/src/categories.json";
import type { CategoryConfig, CategoryList, Domain, DomainView } from "./categories";
import { docsTools } from "./dev-docs";
import { artefactTools } from "./dev-artefacts";
import { demoLinks, demoSequences, demoServices } from "./dev-archi";
import { fonctionnelTools } from "./dev-fonctionnel";
import { questionsTools } from "./dev-questions";
import { notesTools } from "./dev-notes";
import { reunionsTools } from "./dev-reunions";

const params = new URLSearchParams(location.search);

/** Sprint 0.1.2 de RemiSDV/cadence : milestone n° 3 (clé du groupe de ses conversations). */
const SPRINT = { number: 3, title: "0.1.2" };
const SPRINT_GROUP = {
  id: `sprint:RemiSDV/cadence:${SPRINT.number}`,
  label: "Sprint 0.1.2 · RemiSDV/cadence",
};

const issue = (repo: string, n: number, title: string, extra: Partial<Issue>): Issue => {
  const i: Issue = {
    repo,
    number: n,
    title,
    state: "open",
    status: "todo",
    type: "feat",
    estimate: null,
    points: null,
    priority: null,
    labels: [],
    milestone: "0.1.2",
    assignees: [],
    author: "RemiSDV",
    comments: 0,
    url: `https://github.com/${repo}/issues/${n}`,
    updated_at: "2026-10-14T09:00:00Z",
    ...extra,
  };
  const inSprint = i.repo === "RemiSDV/cadence" && i.milestone === SPRINT.title;
  return { ...i, sprint: inSprint ? SPRINT.number : null };
};

/** Commentaires ajoutés pendant la session de démo, par `repo#n`. */
const comments: Record<string, { author: string; created_at: string; body: string }[]> = {};

const issues: Issue[] = [
  issue("RemiSDV/cadence", 156, "Message d'erreur quand le quota de l'API est épuisé", {
    type: "fix",
    status: "doing",
    points: 3,
    priority: 1,
    labels: ["type/fix", "status/doing", "sp/3", "priority/1", "area/api"],
    assignees: ["RemiSDV"],
    updated_at: "2026-10-15T16:00:00Z",
  }),
  issue("RemiSDV/cadence", 149, "Connexion GitHub par device flow", {
    status: "review",
    assignees: ["camille-dev", "RemiSDV"],
    points: 8,
    priority: 0,
    labels: ["type/feat", "status/review", "sp/8", "priority/0", "area/auth"],
  }),
  issue("RemiSDV/cadence", 157, "Pagination des issues au-delà de 100", {
    type: "fix",
    assignees: ["julie-qa"],
    status: "review",
    points: 2,
    priority: 2,
    labels: ["type/fix", "status/review", "sp/2", "priority/2", "area/api"],
  }),
  issue("RemiSDV/cadence-plugins", 12, "Vue Roadmap du plugin Gestion de projet", {
    milestone: "0.3.0",
    labels: ["type/feat", "area/ui"],
    updated_at: "2026-10-16T08:00:00Z",
  }),
  issue("RemiSDV/cadence", 159, "Changelog généré depuis les issues fermées", {
    type: "docs",
    milestone: null,
    labels: ["type/docs"],
  }),
  issue("RemiSDV/cadence-plugins", 9, "Accélérer l'extraction des PDF volumineux", {
    type: "perf",
    milestone: null,
    labels: ["type/perf"],
  }),
  // Études, échanges client, documents et pilotage : les catégories hors code.
  issue("RemiSDV/cadence", 170, "Analyser le cahier des charges du client", {
    type: null,
    milestone: null,
    status: "doing",
    priority: 0,
    points: 5,
    category: "analyse-cdc",
    assignees: ["RemiSDV"],
  }),
  issue("RemiSDV/cadence", 171, "Lister les informations manquantes pour cadrer la V1", {
    type: null,
    assignees: ["marc"],
    milestone: null,
    priority: 1,
    points: 3,
    category: "infos-manquantes",
  }),
  issue("RemiSDV/cadence", 172, "Cadrer la première version : ce qu'on descope", {
    type: null,
    milestone: null,
    priority: 1,
    points: 3,
    category: "descoping",
  }),
  issue("RemiSDV/cadence", 173, "Identifier et coter les risques du projet", {
    type: null,
    assignees: ["camille-dev", "marc", "julie-qa", "RemiSDV"],
    milestone: null,
    priority: 2,
    category: "analyse-risques",
  }),
  issue("RemiSDV/cadence", 174, "Mail de questions au client : volumétrie et SSO", {
    type: null,
    milestone: null,
    priority: 1,
    category: "questions-client",
    stage: "en-attente",
    comments: 2,
    assignees: ["RemiSDV"],
  }),
  issue("RemiSDV/cadence", 175, "Relance : accès à l'environnement de recette", {
    type: null,
    milestone: null,
    priority: 2,
    category: "relance-client",
    stage: "envoye",
    comments: 1,
  }),
  issue("RemiSDV/cadence", 176, "Compte rendu de l'atelier de lancement", {
    type: null,
    milestone: null,
    priority: 3,
    category: "compte-rendu",
    stage: "a-preparer",
  }),
  issue("RemiSDV/cadence", 177, "Rédiger le DAT (architecture technique)", {
    type: "docs",
    milestone: null,
    priority: 2,
    points: 8,
    category: "dat",
    stage: "redaction",
    status: "doing",
  }),
  issue("RemiSDV/cadence", 178, "Spécifications fonctionnelles du module CRM", {
    type: "docs",
    milestone: null,
    priority: 3,
    points: 5,
    category: "sfd",
    stage: "relecture",
    status: "review",
  }),
  issue("RemiSDV/cadence", 179, "Recaler le Gantt : le sprint 0.1.2 dérape", {
    type: null,
    milestone: null,
    priority: 1,
    points: 2,
    category: "gantt",
  }),
  issue("RemiSDV/cadence", 180, "Préparer le COPIL de novembre", {
    type: null,
    milestone: null,
    priority: 3,
    category: "reporting",
  }),
  issue("RemiSDV/cadence", 181, "Pipeline CI : tests et build sur chaque PR", {
    type: "chore",
    milestone: null,
    priority: 2,
    points: 3,
    category: "ci-cd",
  }),
  issue("RemiSDV/cadence", 182, "Image Docker du serveur", {
    type: "chore",
    milestone: null,
    priority: 4,
    points: 2,
    category: "conteneurs",
  }),
];

// Catégories des issues de départ (labels `cat/*` et `etape/*` comme sur GitHub).
const startCategories: Record<number, string> = {
  156: "correctif",
  149: "securite",
  157: "api",
  12: "front-end",
  159: "release",
  9: "optimisation",
};
for (const i of issues) {
  i.category ??= startCategories[i.number] ?? null;
  i.stage ??= null;
  i.labels = [
    ...i.labels.filter((l) => !l.startsWith("cat/") && !l.startsWith("etape/")),
    ...(i.category ? [`cat/${i.category}`] : []),
    ...(i.stage ? [`etape/${i.stage}`] : []),
  ];
}

/* ---------- Catégories (list_categories / save_categories) ---------- */

const categoryConfigs: Record<string, CategoryConfig> = {};

function resolveCategories(config: CategoryConfig): DomainView[] {
  const hidden = new Set(config.hidden ?? []);
  const view = (d: Domain, custom: boolean): DomainView => ({
    id: d.id,
    label: d.label,
    color: d.color,
    description: d.description ?? "",
    pipeline: d.pipeline ?? null,
    custom,
    hidden: !custom && hidden.has(d.id),
    categories: d.categories.map((c) => ({
      id: c.id,
      label: c.label,
      description: c.description ?? "",
      custom,
      hidden: !custom && hidden.has(c.id),
    })),
  });
  const out = [
    ...(defaultCategories.domains as Domain[]).map((d) => view(d, false)),
    ...(config.domains ?? []).map((d) => view(d, true)),
  ];
  for (const c of config.categories ?? []) {
    out
      .find((d) => d.id === c.domain)
      ?.categories.push({
        id: c.id,
        label: c.label,
        description: c.description ?? "",
        custom: true,
        hidden: false,
      });
  }
  return out;
}

const categoryList = (repo: string): CategoryList => {
  const config = categoryConfigs[repo] ?? {};
  return { repo, domains: resolveCategories(config), config };
};

/** Équipe simulée du dépôt actif (« Dépôt et équipe »). */
const team: {
  members: Collaborators["collaborators"];
  invitations: Collaborators["invitations"];
} = {
  members: [
    { login: "RemiSDV", avatar_url: null, role: "admin" },
    { login: "camille-dev", avatar_url: null, role: "write" },
  ],
  invitations: [{ id: 41, login: "alex-design", avatar_url: null, role: "triage" }],
};

/** Avatar simulé façon identicon GitHub (motif symétrique 5×5 tiré du login), sans réseau. */
function identicon(login: string): string {
  let h = 2166136261;
  for (const c of login) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const hue = h % 360;
  const cells: string[] = [];
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 3; x++)
      if ((h >>> (y * 3 + x)) & 1)
        for (const cx of new Set([x, 4 - x]))
          cells.push(`<rect x="${cx}" y="${y}" width="1" height="1"/>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.5 -0.5 6 6"><rect x="-0.5" y="-0.5" width="6" height="6" fill="#f0f0f0"/><g fill="hsl(${hue} 55% 55%)">${cells.join("")}</g></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** Membres assignables (`list_assignees`) : l'équipe et deux membres de l'organisation ; « marc »
 * sans avatar (initiales en repli). */
const assignable = () => [
  ...team.members.map((m) => ({ login: m.login, avatar_url: identicon(m.login) })),
  { login: "julie-qa", avatar_url: identicon("julie-qa") },
  { login: "marc", avatar_url: null },
];

const accountRepos: Omit<AccountRepo, "followed">[] = [
  { full_name: "RemiSDV/cadence", private: false, description: "Hôte de bureau", updated_at: null },
  {
    full_name: "RemiSDV/cadence-plugins",
    private: false,
    description: "Plugins",
    updated_at: null,
  },
  {
    full_name: "RemiSDV/notes",
    private: true,
    description: "Notes personnelles",
    updated_at: null,
  },
];

/* ---------- Versions, sprint, PR, releases ---------- */

const day = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const version = (title: string, extra: Partial<Version>): Version => ({
  title,
  number: 1,
  kind: "sprint",
  state: "open",
  due_on: null,
  name: null,
  themes: [],
  description: null,
  open_issues: 0,
  closed_issues: 0,
  closed_at: null,
  url: "https://github.com/RemiSDV/cadence/milestones",
  ...extra,
});

const versions: Version[] = [
  version("0.1.0", {
    number: 1,
    state: "closed",
    due_on: `${day(-30)}T07:00:00Z`,
    closed_at: `${day(-30)}T18:00:00Z`,
    name: "Lecture du projet",
    closed_issues: 9,
  }),
  version("0.1.1", {
    number: 2,
    state: "closed",
    due_on: `${day(-16)}T07:00:00Z`,
    closed_at: `${day(-15)}T18:00:00Z`,
    name: "Cockpit Tauri",
    closed_issues: 12,
  }),
  version("0.1.2", {
    number: 3,
    due_on: `${day(6)}T07:00:00Z`,
    name: "Connexion GitHub",
    open_issues: 3,
    closed_issues: 5,
  }),
  version("0.1.3", { number: 4, due_on: `${day(20)}T07:00:00Z`, open_issues: 3 }),
  version("0.2.0", {
    number: 5,
    kind: "palier",
    name: "Travail à plusieurs",
    themes: ["Rôles et permissions", "Revue assistée", "Multi-dépôts", "Notifications"],
    description:
      "# Travail à plusieurs\n- Rôles et permissions\n- Revue assistée\n- Multi-dépôts\n- Notifications",
  }),
  version("1.0.0", {
    number: 6,
    kind: "palier",
    name: "Version stable",
    themes: ["Plugins publics"],
  }),
];

const closedIssue = (n: number, title: string, daysAgo: number, extra: Partial<Issue> = {}) =>
  issue("RemiSDV/cadence", n, title, {
    status: "done",
    state: "closed",
    closed_at: `${day(-daysAgo)}T10:00:00Z`,
    updated_at: `${day(-daysAgo)}T10:00:00Z`,
    ...extra,
  });

let sprintIssues: Issue[] = [
  closedIssue(141, "Écran de connexion GitHub", 7),
  closedIssue(142, "Device flow GitHub", 5, {
    points: 5,
    priority: 0,
    labels: ["sp/5", "priority/0"],
  }),
  closedIssue(143, "Jeton au trousseau", 5, { type: "chore" }),
  closedIssue(145, "Code d'appairage", 2),
  closedIssue(147, "Jeton personnel en repli", 1, { type: "fix" }),
  ...issues.filter((i) => i.repo === "RemiSDV/cadence" && i.milestone === "0.1.2"),
  issue("RemiSDV/cadence", 158, "Déconnexion depuis les réglages", {
    estimate: "S",
    assignees: ["RemiSDV"],
  }),
];

/** Issues du carnet (sans version) en plus de celles de la liste « Issues ». */
const backlogExtra: Issue[] = [
  issue("RemiSDV/cadence", 163, "Export CSV des sprints", {
    milestone: null,
    points: 3,
    priority: 4,
    labels: ["type/feat", "sp/3", "priority/4"],
  }),
  issue("RemiSDV/cadence", 164, "Thème clair", { milestone: null, priority: 5 }),
];

const count = (list: Issue[], status: Issue["status"]) =>
  list.filter((i) => i.status === status).length;

/** Sprints automatiques simulés : démarrés sur RemiSDV/cadence, à démarrer sur l'autre dépôt. */
const projects: Record<string, ProjectView | null> = {
  "RemiSDV/cadence": {
    issue: 160,
    url: "https://github.com/RemiSDV/cadence/issues/160",
    status: "running",
    paused_since: null,
    duration_days: 14,
    points_per_day: 1.6,
    capacity: 22,
    next_capacity: 22,
    current: "0.1.2",
    release_branch: "release/0.1.2",
    carried: [148],
    sprints: [
      {
        version: "0.1.2",
        branch: "release/0.1.2",
        start_on: day(-6),
        due_on: day(8),
        paused_days: 0,
        capacity: 22,
        filled: true,
        carried: [148],
      },
      {
        version: "0.1.1",
        branch: "release/0.1.1",
        start_on: day(-20),
        due_on: day(-6),
        paused_days: 0,
        capacity: 20,
        filled: true,
        done_points: 18,
        scope_points: 21,
        milestone: 2,
        ended_on: day(-6),
        release: {
          status: "pending",
          pull_request: 158,
          message: "PR #158 ouverte : aucune vérification encore, en attente de la CI.",
          no_ci: true,
        },
      },
      {
        version: "0.1.0",
        branch: "release/0.1.0",
        start_on: day(-34),
        due_on: day(-20),
        paused_days: 2,
        capacity: 21,
        filled: true,
        done_points: 26,
        scope_points: 26,
        milestone: 1,
        ended_on: day(-20),
        release: { status: "merged", pull_request: 140, tag: "v0.1.0" },
      },
    ],
  },
  "RemiSDV/cadence-plugins": null,
};

/**
 * Roadmap simulée : quatre jalons sur RemiSDV/cadence, sprints terminés, en cours et prévus. « Démo
 * client » reproduit le cas de la cheffe de projet : ouvert depuis une semaine, échéance demain,
 * 2 issues sur 7 faites → en danger.
 */
const jalonIssue = (
  number: number,
  title: string,
  state: "open" | "closed",
  points: number | null,
  priority: number | null,
  sprint: string | null,
  extra: Partial<JalonView["issues"][number]> = {},
): JalonView["issues"][number] => ({
  number,
  title,
  state,
  status: state === "closed" ? "done" : "todo",
  points,
  priority,
  sprint,
  assignees: [],
  closed_at: null,
  ...extra,
});

const noRisk = { level: "dans_les_temps" as const, reason: "", days_left: null };

const jalons: JalonView[] = [
  {
    id: "demo-client",
    name: "Démo client",
    description: "Montrer au client le tableau de bord et l'export PDF.",
    start: day(-7),
    due: day(1),
    risk: noRisk,
    status: "in_progress",
    issues: [
      jalonIssue(170, "Maquette du tableau de bord", "closed", 3, 1, "0.1.2", {
        closed_at: `${day(-5)}T10:00:00Z`,
        assignees: ["julie"],
      }),
      jalonIssue(171, "API des indicateurs", "closed", 5, 1, "0.1.2", {
        closed_at: `${day(-2)}T16:00:00Z`,
        assignees: ["RemiSDV"],
      }),
      jalonIssue(172, "Graphiques du tableau de bord", "open", 5, 1, "0.1.2", {
        status: "doing",
        assignees: ["julie"],
      }),
      jalonIssue(173, "Export PDF", "open", 5, 2, "0.1.2", {
        status: "review",
        assignees: ["marc"],
      }),
      jalonIssue(174, "Filtres par période", "open", 3, 2, "0.1.2", { assignees: ["marc"] }),
      jalonIssue(175, "Jeu de données de démo", "open", 2, 2, "0.1.2"),
      jalonIssue(176, "Répétition de la démo", "open", 1, 3, "0.1.2", { assignees: ["RemiSDV"] }),
    ],
    total: 7,
    closed: 2,
    points_total: 24,
    points_done: 8,
    unestimated: 0,
    unplanned: 0,
    sprints: ["0.1.2"],
    start_on: day(-6),
    end_on: day(8),
    end_early: day(8),
    end_late: day(8),
  },
  {
    id: "connexion-github",
    name: "Connexion GitHub",
    description:
      "Se connecter à GitHub sans quitter Cadence : device flow, code d'appairage, jeton au trousseau.",
    start: day(-34),
    due: day(12),
    risk: noRisk,
    status: "in_progress",
    issues: [
      jalonIssue(141, "Écran de connexion GitHub", "closed", 3, 0, "0.1.0"),
      jalonIssue(142, "Device flow GitHub", "closed", 5, 0, "0.1.1"),
      jalonIssue(149, "Connexion GitHub par device flow", "open", 8, 0, "0.1.2"),
      jalonIssue(156, "Message d'erreur quand le quota de l'API est épuisé", "open", 3, 1, "0.1.2"),
    ],
    total: 4,
    closed: 2,
    points_total: 19,
    points_done: 8,
    unestimated: 0,
    unplanned: 0,
    sprints: ["0.1.0", "0.1.1", "0.1.2"],
    start_on: day(-34),
    end_on: day(8),
    end_early: day(8),
    end_late: day(8),
  },
  {
    id: "mvp-prive",
    name: "MVP privé",
    description: "Une première version utilisable par l'équipe : kanban, sprints et notifications.",
    start: day(8),
    due: day(30),
    risk: noRisk,
    status: "planned",
    issues: [
      jalonIssue(158, "Déconnexion depuis les réglages", "open", 2, 2, "0.1.3"),
      jalonIssue(160, "Notifications de fin de sprint", "open", 5, 2, "0.1.3"),
      jalonIssue(161, "Kanban glisser-déposer", "open", 8, 3, "0.1.4"),
      jalonIssue(162, "Recherche dans les issues", "open", null, 3, "0.1.4"),
    ],
    total: 4,
    closed: 0,
    points_total: 18,
    points_done: 0,
    unestimated: 1,
    unplanned: 0,
    sprints: ["0.1.3", "0.1.4"],
    start_on: day(8),
    end_on: day(36),
    end_early: day(22),
    end_late: day(50),
  },
  {
    id: "beta-publique",
    name: "Bêta publique",
    description: "",
    risk: noRisk,
    status: "empty",
    issues: [],
    total: 0,
    closed: 0,
    points_total: 0,
    points_done: 0,
    unestimated: 0,
    unplanned: 0,
    sprints: [],
    start_on: null,
    end_on: null,
    end_early: null,
    end_late: null,
  },
];

/** Même jugement que le serveur (`jalon_risk`), simplifié : SP restants contre le rythme. */
function mockRisk(j: JalonView, today: string, low: number, avg: number): JalonView["risk"] {
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
  const left = j.due ? days(today, j.due) : null;
  const remaining = j.points_total - j.points_done;
  const r = (level: JalonView["risk"]["level"], reason: string) => ({
    level,
    reason,
    days_left: left,
  });
  if (j.total === 0) return r("vide", "Aucune issue reliée à ce jalon.");
  if (remaining === 0) return r("termine", "Terminé.");
  if (left === null) return r("sans_echeance", "Pas d'échéance fixée.");
  if (left < 0) return r("en_retard", `Échéance dépassée de ${-left} jours.`);
  const n = left + 1;
  const plural = n > 1 ? "jours" : "jour";
  if (remaining > Math.floor(avg * n))
    return r(
      "en_danger",
      `Il reste ${remaining} SP en ${n} ${plural} : au rythme de l'équipe (${avg} SP/jour), environ ${Math.floor(avg * n)} SP peuvent être faits d'ici l'échéance.`,
    );
  if (j.end_on && j.end_on > j.due!)
    return r("en_danger", `Fin estimée le ${j.end_on}, après l'échéance du ${j.due}.`);
  if (remaining > Math.floor(low * n))
    return r(
      "a_surveiller",
      `Il reste ${remaining} SP en ${n} ${plural} : faisable au rythme moyen, pas au plus bas récent (${low} SP/jour).`,
    );
  return r(
    "dans_les_temps",
    `Il reste ${remaining} SP en ${n} ${plural} : dans le rythme de l'équipe.`,
  );
}

function roadmap(repo: string): RoadmapPlan {
  if (repo !== "RemiSDV/cadence") {
    return {
      repo,
      today: day(0),
      started: false,
      sprints: [],
      jalons: [],
      unassigned: [],
      end: null,
    };
  }
  return {
    repo,
    today: day(0),
    started: true,
    issue: 160,
    url: "https://github.com/RemiSDV/cadence/issues/160",
    duration_days: 14,
    rates: { low: 1.3, avg: 1.6, high: 1.9 },
    sprints: [
      { version: "0.1.0", start_on: day(-34), due_on: day(-20), state: "done", points: 26 },
      { version: "0.1.1", start_on: day(-20), due_on: day(-6), state: "done", points: 18 },
      { version: "0.1.2", start_on: day(-6), due_on: day(8), state: "current", points: 22 },
      { version: "0.1.3", start_on: day(8), due_on: day(22), state: "planned", points: 21 },
      { version: "0.1.4", start_on: day(22), due_on: day(36), state: "planned", points: 19 },
      { version: "0.1.5", start_on: day(36), due_on: day(50), state: "planned", points: 12 },
    ],
    jalons: jalons.map((j) => ({ ...j, risk: mockRisk(j, day(0), 1.3, 1.6) })),
    unassigned: [
      { number: 163, title: "Export CSV des sprints", points: 3, priority: 4, milestone: null },
      { number: 164, title: "Thème clair", points: 5, priority: 5, milestone: null },
    ],
    end: { on: day(50), early: day(36), late: day(64), unplanned: 0 },
  };
}

/** Planning simulé : étude, conception, développement, recette, lancement, trois personnes. */
const ptask = (
  id: string,
  name: string,
  phase: string,
  start: number,
  end: number,
  extra: Partial<Planning["tasks"][number]> = {},
): Planning["tasks"][number] => ({
  id,
  name,
  phase,
  start: day(start),
  end: day(end),
  people: [],
  depends: [],
  progress: 0,
  milestone: false,
  ...extra,
});

let planning: Planning = {
  revision: 4,
  people: [
    { id: "remi", name: "Rémi Lhuillier" },
    { id: "marc", name: "Marc Durand" },
    { id: "lea", name: "Léa Martin" },
  ],
  phases: ["Étude", "Conception", "Développement", "Recette", "Lancement"],
  tasks: [
    ptask("entretiens", "Entretiens utilisateurs", "Étude", -14, -8, {
      people: ["lea"],
      progress: 100,
    }),
    ptask("marche", "Étude de marché", "Étude", -10, -3, { people: ["remi"], progress: 100 }),
    ptask("synthese", "Synthèse et périmètre", "Étude", -2, 1, {
      people: ["remi", "lea"],
      depends: ["entretiens", "marche"],
      progress: 60,
    }),
    ptask("maquettes", "Maquettes Claude Design", "Conception", 2, 9, {
      people: ["lea"],
      depends: ["synthese"],
    }),
    ptask("archi", "Architecture technique", "Conception", 2, 6, {
      people: ["remi"],
      depends: ["synthese"],
    }),
    ptask("socle", "Socle de l'application", "Développement", 7, 13, {
      people: ["marc"],
      depends: ["archi"],
      issue: 1,
    }),
    ptask("liste", "Liste partagée en temps réel", "Développement", 14, 34, {
      people: ["marc", "remi"],
      depends: ["socle", "maquettes"],
    }),
    ptask("recette", "Recette avec deux familles", "Recette", 35, 44, {
      people: ["lea"],
      depends: ["liste"],
    }),
    ptask("demo", "Démo aux familles", "Recette", 45, 45, {
      milestone: true,
      depends: ["recette"],
    }),
    ptask("lancement", "Mise en ligne", "Lancement", 52, 52, {
      milestone: true,
      depends: ["demo"],
    }),
  ],
};

const designs: Design[] = [
  {
    id: "ecrans-de-l-app",
    name: "Écrans de l'app",
    url: "https://claude.ai/design/exemple",
    status: "imported",
    description: "Liste partagée, réglages et invitations.",
    path: "design/ecrans-de-l-app",
    ref: "design/ecrans-de-l-app",
    entry: "index.html",
    added_on: day(-3),
    imported_on: day(-3),
  },
  {
    id: "page-d-accueil",
    name: "Page d'accueil",
    url: "https://claude.ai/design/accueil",
    status: "pending",
    added_on: day(0),
  },
];

const designPage = (
  title: string,
) => `<!doctype html><html><body style="margin:0;font-family:system-ui;background:#faf7f2;color:#1d1b18">
<header style="padding:18px 24px;background:#c96442;color:white;font-weight:600">${title}</header>
<main style="padding:24px;display:grid;gap:12px;max-width:420px">
<div style="padding:14px;border-radius:12px;background:white;box-shadow:0 1px 3px #0002">🥕 Carottes · 1 kg <span style="float:right">✓</span></div>
<div style="padding:14px;border-radius:12px;background:white;box-shadow:0 1px 3px #0002">🧀 Comté · 300 g</div>
<div style="padding:14px;border-radius:12px;background:white;box-shadow:0 1px 3px #0002">🧻 Essuie-tout · 2</div>
</main></body></html>`;

/** Architecture simulée : web classique, l'API NestJS avec son arborescence, une zone, une note. */
const templates = (archiTemplates as unknown as ArchiTemplate[]).map((t) => ({
  ...t,
  technos: t.technos ?? [],
  tree: t.tree ?? [],
  zones: t.zones ?? [],
  services: t.services ?? [],
  links: t.links ?? [],
}));
const webSystem = templates.find((t) => t.id === "systeme-web-classique")!;
const nest = templates.find((t) => t.id === "nestjs")!;
let architecture: Architecture | null = {
  version: 2,
  services: demoServices().map((s) =>
    s.id === "api"
      ? {
          ...s,
          template: nest.id,
          tree: nest.tree,
          rules: nest.rules,
          conventions: nest.conventions,
        }
      : s,
  ),
  links: demoLinks,
  zones: [{ id: "ovh", name: "Serveur OVH", x: -40, y: -60, w: 1460, h: 780, color: "#3b82f6" }],
  notes: [
    { id: "note", text: "Les certificats HTTPS sont renouvelés par Certbot.", x: -300, y: 0 },
  ],
  rules: webSystem.rules,
  sequences: demoSequences,
};

/** Fichiers réels simulés (dépôt RemiSDV/cadence). */
const repoFiles = [
  "apps/api/package.json",
  "apps/api/src/main.ts",
  "apps/api/src/app.module.ts",
  "apps/api/src/users/users.module.ts",
  "apps/api/src/users/users.controller.ts",
  "apps/api/src/users/users.service.ts",
  "apps/api/src/users/dto/create-user.dto.ts",
  "apps/api/src/users/helpers/hash.ts",
  "apps/api/src/orders/orders.module.ts",
  "apps/api/src/orders/orders.controller.ts",
  "apps/api/src/orders/orders.service.ts",
  "apps/api/src/utils/date.ts",
  "apps/web/src/main.tsx",
  "apps/web/src/app/App.tsx",
  "deploy/nginx/nginx.conf",
];

function architectureFiles(repo: string, path: string) {
  const root = path.replace(/^\/+|\/+$/g, "");
  const entries = new Set<string>();
  for (const f of repoFiles) {
    const rel = root ? (f.startsWith(`${root}/`) ? f.slice(root.length + 1) : null) : f;
    if (rel === null) continue;
    const parts = rel.split("/");
    for (let i = 1; i < parts.length; i++) entries.add(`${parts.slice(0, i).join("/")}/`);
    entries.add(rel);
  }
  return {
    repo,
    path: root,
    branch: "release/0.1.2",
    entries: [...entries].sort(),
    truncated: false,
  };
}

const startDefaults = { duration_days: 14, capacity: 20, first_version: "0.4.0" };

function sprintSummary(repo: string, title?: string) {
  const v = versions.find((x) => x.title === (title ?? "0.1.2"));
  const project = projects[repo] ?? null;
  if (!v || repo !== "RemiSDV/cadence") {
    return {
      repo,
      today: day(0),
      sprint_length_days: 14,
      sprint: null,
      project,
      ...(project ? {} : { start_defaults: startDefaults }),
      message:
        "Aucun sprint en cours : démarrez le projet pour que Cadence crée les sprints, ou datez une version.",
    };
  }
  const list = v.title === "0.1.2" ? sprintIssues : [];
  const closed = count(list, "done");
  const pointsTotal = list.reduce((sum, i) => sum + issueWeight(i), 0);
  const pointsDone = list
    .filter((i) => i.state === "closed")
    .reduce((sum, i) => sum + issueWeight(i), 0);
  const start = v.kind === "sprint" && v.due_on ? sprintStart(v.due_on, 14) : null;
  const elapsed = start
    ? Math.min(13, Math.max(0, Math.round((Date.parse(day(0)) - Date.parse(start)) / 86_400_000)))
    : 0;
  // Comme le serveur : l'origine (fin de la veille), puis un point par jour écoulé, en SP.
  const burndown = start
    ? Array.from({ length: elapsed + 2 }, (_, i) => {
        const date = new Date(Date.parse(start) + (i - 1) * 86_400_000).toISOString().slice(0, 10);
        return {
          date,
          remaining: list
            .filter((x) => !x.closed_at || x.closed_at.slice(0, 10) > date)
            .reduce((sum, x) => sum + issueWeight(x), 0),
        };
      })
    : [];
  return {
    repo,
    today: day(0),
    sprint_length_days: 14,
    sprint: v,
    project,
    issues: list,
    pace: {
      start_on: start,
      due_on: v.due_on?.slice(0, 10) ?? null,
      days_left: v.due_on
        ? Math.round((Date.parse(v.due_on.slice(0, 10)) - Date.parse(day(0))) / 86_400_000)
        : null,
      length_days: start ? 14 : null,
      total: list.length,
      closed,
      progress: pointsTotal ? Math.round((pointsDone / pointsTotal) * 100) : 0,
      counts: {
        todo: count(list, "todo"),
        doing: count(list, "doing"),
        review: count(list, "review"),
        done: closed,
      },
      points_by_status: pointsByStatus(list),
      points_total: pointsTotal,
      points_done: pointsDone,
      points_remaining: pointsTotal - pointsDone,
      unestimated: list.filter((i) => i.points === null).length,
      velocity: 1.9,
      delay_days: 1.4,
      burndown,
    },
  };
}

const pr = (
  repo: string,
  number: number,
  title: string,
  extra: Partial<PullRequest>,
): PullRequest => ({
  repo,
  number,
  title,
  state: "open",
  head: `feat/${number}-branche`,
  base: "main",
  author: "RemiSDV",
  url: `https://github.com/${repo}/pull/${number}`,
  milestone: "0.1.2",
  labels: [],
  closes: [],
  issues: [],
  ci: { state: "success", passed: 4, total: 4 },
  review: null,
  approvals: 0,
  changes_requested: 0,
  reviewers: [],
  review_requested_at: null,
  additions: 120,
  deletions: 14,
  changed_files: 6,
  comments: 1,
  created_at: `${day(-3)}T09:00:00Z`,
  updated_at: `${day(-1)}T09:00:00Z`,
  ...extra,
});

const pulls: PullRequest[] = [
  pr("RemiSDV/cadence", 160, "fix(api) : message clair quand le quota est épuisé", {
    head: "fix/156-quota",
    closes: [156],
    issues: [156],
    ci: { state: "failure", passed: 3, total: 4 },
    review: "pending",
    reviewers: ["marc"],
    review_requested_at: `${day(-2)}T08:00:00Z`,
  }),
  pr("RemiSDV/cadence", 161, "feat(auth) : device flow GitHub", {
    state: "draft",
    head: "feat/149-device-flow",
    closes: [149],
    issues: [149],
    ci: { state: "pending", passed: 1, total: 3 },
  }),
  // Vers la branche de release : GitHub ne relie pas « Closes #n », la branche suffit.
  pr("RemiSDV/cadence", 162, "fix(api) : pagination des issues au-delà de 100", {
    head: "fix/157-pagination",
    base: "release/0.1.2",
    closes: [],
    issues: [157],
    review: "pending",
  }),
  pr("RemiSDV/cadence-plugins", 14, "feat(gestion-projet) : vue Roadmap", {
    head: "feat/12-roadmap",
    issues: [12],
    milestone: "0.3.0",
    review: "approved",
    approvals: 1,
  }),
  pr("RemiSDV/cadence", 152, "feat(auth) : code d'appairage", {
    state: "merged",
    head: "feat/145-appairage",
    closes: [145],
    issues: [145],
    review: "approved",
    approvals: 2,
    updated_at: `${day(-2)}T09:00:00Z`,
  }),
];

const release = (v: string, daysAgo: number): Release => ({
  tag: `v${v}`,
  version: v,
  name: `v${v}`,
  draft: false,
  prerelease: false,
  url: `https://github.com/RemiSDV/cadence/releases/tag/v${v}`,
  created_at: `${day(-daysAgo)}T18:00:00Z`,
  published_at: `${day(-daysAgo)}T18:30:00Z`,
  author: "RemiSDV",
});

const releases: Release[] = [release("0.1.1", 15), release("0.1.0", 30)];

const isOpen = (p: PullRequest) => p.state === "open" || p.state === "draft";

const planningTools: MockHostOptions["tools"] = {
  list_milestones: ({ repo }) => ({
    repo,
    versions: repo === "RemiSDV/cadence" ? versions : [versions[4]!],
  }),
  sprint_summary: ({ repo, version }) =>
    sprintSummary(repo as string, version as string | undefined),
  roadmap: ({ repo }) => roadmap(repo as string),
  architecture_get: ({ repo }) => ({
    repo,
    architecture: repo === "RemiSDV/cadence" ? architecture : null,
    source: { branch: "main", pull_request: null, url: null },
  }),
  architecture_templates: () => ({ templates }),
  architecture_files: ({ repo, path }) => architectureFiles(repo as string, (path as string) ?? ""),
  architecture_save: ({ repo, architecture: next }) => {
    architecture = next as Architecture;
    return {
      repo,
      architecture,
      source: {
        branch: "archi/2026-10-19",
        pull_request: 14,
        url: "https://github.com/RemiSDV/cadence/pull/14",
      },
    };
  },
  planning_get: ({ repo }) => ({ repo, revision: planning.revision, planning, today: day(0) }),
  planning_save: ({ repo, planning: next, base_revision }) => {
    if (base_revision !== planning.revision)
      throw new Error("Le planning a été modifié par quelqu'un d'autre : rechargez-le.");
    planning = { ...(next as Planning), revision: planning.revision + 1 };
    return { repo, revision: planning.revision, planning };
  },
  list_designs: ({ repo }) => ({ repo, designs: repo === "RemiSDV/cadence" ? designs : [] }),
  get_design: ({ repo, id, file }) => {
    const d = designs.find((x) => x.id === id)!;
    if (d.status !== "imported")
      return {
        repo,
        design: d,
        files: [],
        branch: null,
        path: `design/${d.id}`,
        message: "Fichiers pas encore dans le dépôt : lancez « Importer ».",
      };
    const page = (file as string | undefined) ?? "index.html";
    return {
      repo,
      design: d,
      branch: d.ref,
      path: d.path,
      files: [
        { path: "index.html", size: 1200 },
        { path: "reglages.html", size: 900 },
        { path: "README.md", size: 300 },
      ],
      file: page,
      content: designPage(page === "index.html" ? "Liste de la maison" : "Réglages"),
    };
  },
  design_add: ({ repo, name, url }) => {
    const id = String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    designs.push({ id, name: String(name), url: String(url), status: "pending", added_on: day(0) });
    return { repo, id, designs };
  },
  design_delete: ({ repo, id }) => {
    designs.splice(
      designs.findIndex((d) => d.id === id),
      1,
    );
    return { repo, designs };
  },
  jalon_save: ({ repo, id, name, description, position, start, due }) => {
    let j = jalons.find((x) => x.id === id);
    if (!j) {
      j = {
        ...jalons[2]!,
        id: String(name)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-"),
        issues: [],
        status: "empty",
      };
      jalons.push(j);
    }
    Object.assign(j, { name, ...(description !== undefined ? { description } : {}) });
    if (start !== undefined) j.start = (start as string) || null;
    if (due !== undefined) j.due = (due as string) || null;
    if (position !== undefined) {
      jalons.splice(jalons.indexOf(j), 1);
      jalons.splice(Number(position), 0, j);
    }
    return { repo, id: j.id, jalons };
  },
  jalon_delete: ({ repo, id }) => {
    jalons.splice(
      jalons.findIndex((x) => x.id === id),
      1,
    );
    return { repo, jalons };
  },
  jalon_issues: ({ repo }) => ({ repo, jalons }),
  project_start: ({ repo, duration_days, capacity, first_version }) => {
    const version = String(first_version);
    const project: ProjectView = {
      issue: 31,
      url: `https://github.com/${String(repo)}/issues/31`,
      status: "running",
      paused_since: null,
      duration_days: Number(duration_days),
      points_per_day: Number(capacity) / Number(duration_days),
      capacity: Number(capacity),
      next_capacity: Number(capacity),
      current: version,
      release_branch: `release/${version}`,
      carried: [],
      sprints: [
        {
          version,
          branch: `release/${version}`,
          start_on: day(0),
          // Échéance = dernier jour du sprint : le jour même pour un sprint d'un jour.
          due_on: day(Number(duration_days) - 1),
          paused_days: 0,
          capacity: Number(capacity),
          filled: true,
        },
      ],
    };
    projects[repo as string] = project;
    return { repo, project };
  },
  project_pause: ({ repo }) => {
    const p = projects[repo as string]!;
    Object.assign(p, { status: "paused", paused_since: day(0) });
    return { repo, project: p };
  },
  project_resume: ({ repo }) => {
    const p = projects[repo as string]!;
    Object.assign(p, { status: "running", paused_since: null });
    return { repo, project: p };
  },
  project_set_duration: ({ repo, duration_days, apply }) => {
    const p = projects[repo as string]!;
    p.duration_days = Number(duration_days);
    p.next_capacity = Math.max(1, Math.round(p.points_per_day * p.duration_days));
    const cur = p.sprints[0];
    if (apply === "current" && cur) {
      p.capacity = p.next_capacity;
      cur.capacity = p.next_capacity;
      const due = new Date(`${cur.start_on}T12:00:00Z`);
      due.setUTCDate(due.getUTCDate() + p.duration_days - 1 + cur.paused_days);
      cur.due_on =
        due.toISOString().slice(0, 10) < day(0) ? day(0) : due.toISOString().slice(0, 10);
    }
    return { repo, project: p };
  },
  project_close_sprint: ({ repo, version: closing, to_backlog }) => {
    const p = projects[repo as string]!;
    const cur = p.sprints[0]!;
    if (closing && closing !== cur.version)
      throw new Error(`Le sprint en cours est ${cur.version} : rafraîchissez l'écran.`);
    // Comme le serveur : l'excédent choisi repart au carnet au lieu d'être reporté.
    const back = (to_backlog as number[] | undefined) ?? [];
    const scope = sprintIssues.reduce((sum, i) => sum + issueWeight(i), 0);
    for (const i of sprintIssues) if (back.includes(i.number)) i.milestone = null;
    const carried = sprintIssues
      .filter((i) => i.state === "open" && !back.includes(i.number))
      .map((i) => i.number);
    sprintIssues = sprintIssues.filter((i) => !back.includes(i.number));
    Object.assign(cur, {
      ended_on: day(0),
      done_points: sprintIssues
        .filter((i) => i.state === "closed")
        .reduce((sum, i) => sum + issueWeight(i), 0),
      scope_points: scope,
      milestone: SPRINT.number,
      release: {
        status: "pending",
        pull_request: 170,
        message: "PR #170 ouverte : aucune vérification encore, en attente de la CI.",
        no_ci: true,
      },
    });
    const next = "0.1.3";
    p.sprints.unshift({
      version: next,
      branch: `release/${next}`,
      start_on: day(0),
      due_on: day(p.duration_days - 1),
      paused_days: 0,
      capacity: p.next_capacity,
      filled: true,
      carried,
    });
    Object.assign(p, { current: next, release_branch: `release/${next}`, carried });
    return { repo, closed: closing, project: p };
  },
  project_ship_release: ({ repo, version }) => {
    const p = projects[repo as string]!;
    const s = p.sprints.find((x) => x.version === version && x.ended_on);
    if (!s) throw new Error(`Aucun sprint terminé ${String(version)} dans ${String(repo)}.`);
    s.release = { status: "merged", pull_request: s.release?.pull_request, tag: `v${s.version}` };
    return { repo, release: s.release, project: p };
  },
  sprint_backlog: ({ repo }) => ({
    repo,
    issues: [...issues, ...backlogExtra]
      .filter((i) => i.repo === repo && i.state === "open" && !i.milestone)
      .map((i) => ({
        ...i,
        jalon: i.number === 163 ? { id: "mvp-prive", name: "MVP privé" } : null,
        weight: issueWeight(i),
      }))
      .sort((a, b) => (a.jalon ? 0 : 1) - (b.jalon ? 0 : 1)),
  }),
  sprint_issues: ({ repo, add, remove }) => {
    const added: number[] = [];
    const removed: number[] = [];
    // Comme le serveur : une issue inconnue, fermée ou déjà à sa place est signalée, pas bloquante.
    const skipped: { issue: number; reason: string }[] = [];
    for (const n of (add as number[] | undefined) ?? []) {
      const i = [...issues, ...backlogExtra].find((x) => x.repo === repo && x.number === n);
      if (!i) skipped.push({ issue: n, reason: "issue introuvable" });
      else if (i.state !== "open") skipped.push({ issue: n, reason: "issue fermée" });
      else if (i.milestone === SPRINT.title)
        skipped.push({ issue: n, reason: "déjà dans le sprint" });
      else {
        i.milestone = SPRINT.title;
        if (!sprintIssues.includes(i)) sprintIssues.push(i);
        added.push(n);
      }
    }
    for (const n of (remove as number[] | undefined) ?? []) {
      const i = sprintIssues.find((x) => x.number === n);
      if (!i) {
        skipped.push({ issue: n, reason: "pas dans le sprint" });
        continue;
      }
      i.milestone = null;
      sprintIssues = sprintIssues.filter((x) => x !== i);
      removed.push(n);
    }
    return { repo, version: SPRINT.title, added, removed, skipped };
  },
  list_pull_requests: ({ repo, state }) => {
    const wanted = (state as string | undefined) ?? "open";
    return {
      repo: (repo as string | undefined) ?? null,
      repos: repo ? [repo] : ["RemiSDV/cadence", "RemiSDV/cadence-plugins"],
      pull_requests: pulls.filter(
        (p) =>
          (!repo || p.repo === repo) && (wanted === "all" || (wanted === "open") === isOpen(p)),
      ),
    };
  },
  get_pull_request: ({ repo, number }) => {
    const p = pulls.find((x) => x.repo === repo && x.number === number);
    if (!p) throw new Error(`Pull request #${String(number)} introuvable dans ${String(repo)}.`);
    return {
      ...p,
      body: "## Contexte\nLe quota de l'API était affiché comme une erreur réseau.\n\nCloses #156",
      mergeable: "mergeable",
      reviews: [
        {
          author: "marc",
          state: "commented",
          submitted_at: `${day(-1)}T10:00:00Z`,
          body: "Ajouter un test ?",
        },
      ],
      checks: [
        { name: "typecheck", state: "success", url: null },
        { name: "test", state: p.ci.state === "failure" ? "failure" : "success", url: null },
        { name: "build", state: "success", url: null },
      ],
      files: [
        { path: "src/lib/github/errors.ts", status: "modified", additions: 42, deletions: 6 },
        { path: "src/lib/github/errors.test.ts", status: "added", additions: 78, deletions: 0 },
      ],
    };
  },
  mark_pull_request_ready: ({ repo, number }) => {
    const p = pulls.find((x) => x.repo === repo && x.number === number);
    if (p) p.state = "open";
    return { repo, number, draft: false };
  },
  list_releases: ({ repo }) => ({
    repo,
    tag_prefix: "v",
    releases: repo === "RemiSDV/cadence" ? releases : [],
  }),
  update_milestone: ({ repo, title, state }) => {
    const v = versions.find((x) => x.title === title);
    if (!v) throw new Error(`Version « ${String(title)} » introuvable.`);
    if (state === "closed")
      Object.assign(v, { state: "closed", closed_at: new Date().toISOString() });
    return { repo, version: v };
  },
};

/** Conversations simulées du sprint 0.1.2 (masquées du chat global) et une conversation libre. */
const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
const sprintConversations: NonNullable<MockHostOptions["conversations"]>["conversations"] = [
  {
    title: "Développer le sprint 0.1.2",
    action: "developper-sprint",
    state: "idle",
    group: SPRINT_GROUP,
    context: { type: "sprint", repo: "RemiSDV/cadence" },
    createdAt: at(30),
    updatedAt: at(26),
    turns: 14,
  },
  {
    title: "Implémenter #156 — quota de l'API",
    action: "implementer-issue",
    mode: "background",
    state: "running",
    group: SPRINT_GROUP,
    context: { type: "issue", repo: "RemiSDV/cadence", issue: 156 },
    createdAt: at(2),
    updatedAt: at(0.2),
    turns: 3,
  },
  {
    title: "Relire et valider #149",
    action: "relire-valider",
    state: "waiting-approval",
    waiting: "reply",
    ai: "codex",
    model: "gpt-5-codex",
    group: SPRINT_GROUP,
    context: { type: "review", repo: "RemiSDV/cadence", items: [{ issue: 149, pr: 161 }] },
    createdAt: at(5),
    updatedAt: at(4),
    turns: 4,
  },
  {
    title: "Question sur les labels",
    state: "idle",
    createdAt: at(50),
    updatedAt: at(48),
    turns: 2,
  },
];

export const devHost: MockHostOptions = {
  plugin: { id: "gestion-projet", version: "0.3.0" },
  route: {
    view: params.get("view") ?? "issues",
    params: params.get("version")
      ? { repo: "RemiSDV/cadence", version: params.get("version")! }
      : params.get("number")
        ? { repo: "RemiSDV/cadence", number: params.get("number")! }
        : {},
  },
  // « Créer des issues depuis un document » : un fichier choisi.
  pickFiles: () => ["C:/Users/moi/Documents/cahier-des-charges.pdf"],
  settings: { tag_prefix: "v", sprint_length_days: 14, merge_method: "squash" },
  conversations: {
    modes: { "implementer-issue": "background", "preparer-release": "background" },
    conversations: sprintConversations,
  },
  repos: {
    repos: ["RemiSDV/cadence", "RemiSDV/cadence-plugins"],
    selection: { kind: "one", repo: "RemiSDV/cadence" },
  },
  tools: {
    list_issues: ({ repo, state, assignee }) => {
      const wanted = (state as string | undefined) ?? "open";
      const who = (assignee as string | undefined)?.toLowerCase();
      return {
        repo: (repo as string | undefined) ?? null,
        repos: repo ? [repo] : ["RemiSDV/cadence", "RemiSDV/cadence-plugins"],
        issues: issues.filter(
          (i) =>
            (!repo || i.repo === repo) &&
            (wanted === "all" || i.state === wanted) &&
            (!who ||
              (who === "none"
                ? i.assignees.length === 0
                : who === "*"
                  ? i.assignees.length > 0
                  : i.assignees.some((a) => a.toLowerCase() === who))),
        ),
        page: 1,
        has_more: false,
      };
    },
    get_issue: ({ repo, number }) => {
      const found = issues.find((i) => i.repo === repo && i.number === number);
      if (!found) throw new Error(`Issue #${String(number)} introuvable dans ${String(repo)}.`);
      const extra = comments[`${String(repo)}#${String(number)}`] ?? [];
      return {
        ...found,
        created_at: "2026-10-10T09:00:00Z",
        body:
          found.body ??
          [
            "## Contexte",
            "Quand le quota de l'API GitHub est épuisé, l'écran affiche une **erreur réseau** au lieu",
            "d'un message clair (voir `src/lib/github/errors.ts`).",
            "",
            "## Critères d'acceptation",
            "- [x] Détecter la réponse 403 `rate limit`",
            "- [ ] Afficher l'heure de remise à zéro",
            "- [ ] Tests unitaires",
            "",
            "Dépend de #149. [Doc GitHub](https://docs.github.com/rest/rate-limit)",
          ].join("\n"),
        comments: 1 + extra.length,
        comment_list: [
          {
            author: "marc",
            created_at: `${day(-1)}T10:00:00Z`,
            body: "Penser au mode **hors ligne** : `offline` ne doit pas masquer le quota.",
          },
          ...extra,
        ],
      };
    },
    add_comment: ({ repo, number, body }) => {
      const key = `${String(repo)}#${String(number)}`;
      const c = { author: "RemiSDV", created_at: new Date().toISOString(), body: String(body) };
      comments[key] = [...(comments[key] ?? []), c];
      return c;
    },
    create_issue: ({ repo, title, type, points, priority, milestone, category, assignees }) => {
      const created = issue(String(repo), 190 + issues.length, String(title), {
        assignees: (assignees as string[] | undefined) ?? [],
        category: (category as string | undefined) ?? null,
        type: (type as Issue["type"]) ?? null,
        points: (points as number | undefined) ?? null,
        priority: (priority as number | undefined) ?? null,
        milestone: (milestone as string | undefined) ?? null,
        updated_at: new Date().toISOString(),
      });
      issues.unshift(created);
      return created;
    },
    list_categories: ({ repo }) => categoryList(String(repo)),
    save_categories: ({ repo, config }) => {
      categoryConfigs[String(repo)] = config as CategoryConfig;
      return categoryList(String(repo));
    },
    update_issue: (args) => {
      const found = issues.find((i) => i.repo === args.repo && i.number === args.number);
      if (!found) throw new Error(`Issue #${String(args.number)} introuvable.`);
      const domains = resolveCategories(categoryConfigs[found.repo] ?? {});
      const domainOf = (c: string | null | undefined) =>
        domains.find((d) => d.categories.some((k) => k.id === c));
      if (args.state === "closed") Object.assign(found, { state: "closed", status: "done" });
      if (args.state === "open") Object.assign(found, { state: "open", status: "todo" });
      if (args.status) found.status = args.status as Issue["status"];
      if ("priority" in args) found.priority = (args.priority as number | null) ?? null;
      if (typeof args.title === "string") found.title = args.title;
      if (typeof args.body === "string") found.body = args.body;
      if (typeof args.points === "number") found.points = args.points;
      if (typeof args.milestone === "string") found.milestone = args.milestone || null;
      if (Array.isArray(args.add_labels) || Array.isArray(args.remove_labels)) {
        const remove = (args.remove_labels as string[] | undefined) ?? [];
        const add = (args.add_labels as string[] | undefined) ?? [];
        found.labels = [...found.labels.filter((l) => !remove.includes(l)), ...add];
        const t = found.labels.find((l) => l.startsWith("type/"));
        found.type = t ? (t.slice(5) as Issue["type"]) : null;
      }
      if (Array.isArray(args.assignees)) {
        const known = assignable().map((a) => a.login.toLowerCase());
        if (args.assignees.length > 10) throw new Error("GitHub : 10 assignés au plus par issue.");
        // Comme GitHub : un login qui ne peut pas être assigné est refusé.
        const unknown = (args.assignees as string[]).find((a) => !known.includes(a.toLowerCase()));
        if (unknown)
          throw new Error(`GitHub : « ${unknown} » ne peut pas être assigné à ce dépôt.`);
        found.assignees = [...(args.assignees as string[])];
      }
      if (typeof args.category === "string") {
        found.category = args.category || null;
        const pipeline = domainOf(found.category)?.pipeline;
        if (!pipeline) found.stage = null;
        else if (!pipeline.some((s) => s.id === found.stage)) found.stage = pipeline[0]!.id;
      }
      if (typeof args.stage === "string") {
        found.stage = args.stage;
        found.comments += 1;
      } else if (args.stage_note) found.comments += 1;
      found.labels = [
        ...found.labels.filter((l) => !/^(cat|etape|priority|status)\//.test(l)),
        ...(found.category ? [`cat/${found.category}`] : []),
        ...(found.stage ? [`etape/${found.stage}`] : []),
        ...(found.priority !== null ? [`priority/${found.priority}`] : []),
      ];
      found.updated_at = new Date().toISOString();
      return { ...found };
    },
    get_account: () => ({
      login: "RemiSDV",
      name: "Rémi Lhuillier",
      avatar_url: identicon("RemiSDV"),
      orgs: ["cadence-org"],
      repos: [],
    }),
    list_account_repos: ({ query }) => {
      const q = String(query ?? "").toLowerCase();
      return {
        repos: accountRepos
          .filter((r) => !q || r.full_name.toLowerCase().includes(q))
          .map((r) => ({ ...r, admin: true, followed: false })),
      };
    },
    create_repo: ({ name, owner, description, private: isPrivate }) => {
      const fullName = `${(owner as string | undefined) ?? "RemiSDV"}/${name as string}`;
      if (accountRepos.some((r) => r.full_name.toLowerCase() === fullName.toLowerCase()))
        throw new Error("GitHub : name already exists on this account.");
      const repo = {
        full_name: fullName,
        private: isPrivate !== false,
        description: (description as string | undefined) ?? null,
        updated_at: new Date().toISOString(),
      };
      accountRepos.unshift(repo);
      return { ...repo, admin: true, followed: false };
    },
    list_assignees: ({ repo, query }) => {
      const q = String(query ?? "").toLowerCase();
      return {
        repo,
        assignees: assignable()
          .filter((a) => !q || a.login.toLowerCase().includes(q))
          .sort((a, b) => a.login.toLowerCase().localeCompare(b.login.toLowerCase())),
        truncated: false,
      };
    },
    list_collaborators: ({ repo }) => ({
      repo,
      collaborators: team.members,
      invitations: team.invitations,
    }),
    invite_collaborator: ({ repo, login, permission }) => {
      const already = team.members.some(
        (m) => m.login.toLowerCase() === String(login).toLowerCase(),
      );
      if (!already)
        team.invitations.push({
          id: Date.now() % 100000,
          login: login as string,
          avatar_url: null,
          role: (permission as string | undefined) ?? "push",
        });
      return { repo, login, invited: !already, already_member: already };
    },
    remove_collaborator: ({ repo, login, invitation_id }) => {
      team.invitations = team.invitations.filter((i) => i.id !== invitation_id);
      team.members = team.members.filter((m) => m.login !== login);
      return { repo, removed: true };
    },
    ...planningTools,
    ...docsTools,
    ...artefactTools(designs, designPage),
    ...reunionsTools,
    ...questionsTools,
    ...notesTools,
    ...fonctionnelTools({
      issue: (n) => {
        const i = issues.find((x) => x.repo === "RemiSDV/cadence" && x.number === n);
        return i
          ? { number: i.number, title: i.title, state: i.state, status: i.status, url: i.url }
          : null;
      },
      services: () =>
        (architecture?.services ?? []).map((s) => ({
          id: s.id,
          name: s.name,
          kind: s.kind,
          tech: s.tech,
        })),
    }),
  },
};
