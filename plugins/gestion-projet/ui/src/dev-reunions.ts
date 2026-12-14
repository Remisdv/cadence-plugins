/**
 * Réunions simulées pour `pnpm dev` (hors de Cadence) : un lancement rédigé, une réunion client
 * à rédiger et un point de sprint à venir, rangés en mémoire comme `docs/intern/Réunions` du dépôt
 * (les fichiers Markdown apparaissent aussi dans « Documents »). `?view=reunions` ouvre la page.
 */
import { docFiles } from "./dev-docs";
import { addDaysIso, isoDay, kindLabel, type Reunion, type ReunionSummary } from "./reunions";

const today = isoDay(new Date());
const enc = new TextEncoder();

interface Stored {
  reunion: Reunion;
  sha: string;
}

let version = 0;
const nextSha = () => (++version).toString(16).padStart(40, "b");

const store = new Map<string, Stored>();

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

const baseId = (r: Reunion) => `${r.date}-${slug(r.title) || "reunion"}`;

function render(r: Reunion): string {
  const lines = [
    "---",
    `titre: ${JSON.stringify(r.title)}`,
    `date: ${JSON.stringify(r.date)}`,
    ...(r.time ? [`heure: ${JSON.stringify(r.time)}`] : []),
    ...(r.duration ? [`duree: ${r.duration}`] : []),
    `type: ${JSON.stringify(r.kind)}`,
    `participants: ${JSON.stringify(r.participants)}`,
    ...(r.documents.length ? [`documents: ${JSON.stringify(r.documents)}`] : []),
    "---",
    "",
    `# ${r.title}`,
    "",
    "## Ordre du jour",
    "",
    r.agenda,
    "",
    "## Notes",
    "",
    r.notes,
    "",
    "## Décisions",
    "",
    ...r.decisions.map((d) => `- ${d}`),
    "",
    "## Actions",
    "",
    ...r.actions.map(
      (a) =>
        `- [${a.done ? "x" : " "}] ${a.owner ? `**${a.owner}** : ` : ""}${a.text}${a.due ? ` — échéance ${a.due}` : ""}`,
    ),
  ];
  return lines.join("\n");
}

function put(id: string, reunion: Reunion): Stored {
  const stored = { reunion, sha: nextSha() };
  store.set(id, stored);
  docFiles.set(`Réunions/${id}.md`, enc.encode(render(reunion)));
  return stored;
}

function remove(id: string) {
  store.delete(id);
  docFiles.delete(`Réunions/${id}.md`);
}

const seed: Reunion[] = [
  {
    title: "Réunion de lancement",
    date: addDaysIso(today, -14),
    time: "10:00",
    duration: 60,
    kind: "interne",
    participants: ["@RemiSDV", "@camille-dev", "Mme Martin (encadrante)"],
    agenda: "1. Présentation du sujet\n2. Organisation de l'équipe\n3. Outils",
    notes:
      "Le sujet est validé par l'encadrante. Camille prend le back-end, Rémi le front et la CI.\n\nOn travaille en sprints d'une semaine, démo le vendredi.",
    decisions: ["Sprints d'une semaine, démo le vendredi.", "PostgreSQL pour la base de données."],
    actions: [
      {
        text: "Créer le dépôt et la CI",
        owner: "@RemiSDV",
        due: addDaysIso(today, -10),
        done: true,
      },
      {
        text: "Rédiger le modèle de données",
        owner: "@camille-dev",
        due: addDaysIso(today, -3),
        done: false,
      },
      {
        text: "Envoyer la grille d'évaluation",
        owner: "Mme Martin (encadrante)",
        due: null,
        done: false,
      },
    ],
    documents: ["Sujet et cahier des charges/Sujet du projet.pdf"],
  },
  {
    title: "Point client : maquettes",
    date: addDaysIso(today, -2),
    time: "14:30",
    duration: 45,
    kind: "client",
    participants: ["@RemiSDV", "M. Durand (client)"],
    agenda: "- Revue des maquettes du tableau de bord\n- Données à importer",
    notes: "",
    decisions: [],
    actions: [],
    documents: [],
  },
  {
    title: "Revue de sprint 0.1.2",
    date: addDaysIso(today, 3),
    time: "16:00",
    duration: 30,
    kind: "sprint",
    participants: ["@RemiSDV", "@camille-dev"],
    agenda: "Démo des issues terminées, puis rétrospective.",
    notes: "",
    decisions: [],
    actions: [],
    documents: [],
  },
];
for (const r of seed) put(baseId(r), r);

const written = (r: Reunion) =>
  r.notes.trim() !== "" || r.decisions.length > 0 || r.actions.length > 0;

function summary(id: string, s: Stored): ReunionSummary {
  const r = s.reunion;
  return {
    id,
    path: `Réunions/${id}.md`,
    sha: s.sha,
    title: r.title,
    date: r.date,
    time: r.time,
    duration: r.duration,
    kind: r.kind,
    kind_label: kindLabel(r.kind),
    participants: r.participants,
    decisions: r.decisions,
    actions: r.actions,
    documents: r.documents,
    upcoming: r.date >= today,
    written: written(r),
    open_actions: r.actions.filter((a) => !a.done).length,
  };
}

function find(id: unknown): Stored {
  const s = store.get(String(id));
  if (!s)
    throw new Error(
      `Réunion introuvable : « ${String(id)} ». Appelez list_reunions pour la liste.`,
    );
  return s;
}

type Args = Record<string, unknown>;

export const reunionsTools = {
  list_reunions: ({ repo }: Args) => {
    const all = [...store.entries()].sort(([, a], [, b]) =>
      `${a.reunion.date} ${a.reunion.time ?? ""}`.localeCompare(
        `${b.reunion.date} ${b.reunion.time ?? ""}`,
      ),
    );
    const open = all.flatMap(([id, s]) =>
      s.reunion.actions.flatMap((a, index) =>
        a.done
          ? []
          : [
              {
                reunion: id,
                reunion_title: s.reunion.title,
                reunion_date: s.reunion.date,
                index,
                text: a.text,
                owner: a.owner,
                due: a.due,
                late: a.due !== null && a.due < today,
              },
            ],
      ),
    );
    open.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
    return {
      repo,
      branch: "main",
      dir: "docs/intern/Réunions",
      url: `https://github.com/${String(repo)}/tree/main/docs/intern/Réunions`,
      today,
      total: all.length,
      reunions: all.map(([id, s]) => summary(id, s)),
      open_actions: open,
      unreadable: [],
    };
  },
  get_reunion: ({ repo, id }: Args) => {
    const s = find(id);
    return {
      repo,
      id,
      path: `Réunions/${String(id)}.md`,
      sha: s.sha,
      url: `https://github.com/${String(repo)}/blob/main/docs/intern/Réunions/${String(id)}.md`,
      upcoming: s.reunion.date >= today,
      written: written(s.reunion),
      markdown: render(s.reunion),
      reunion: s.reunion,
    };
  },
  save_reunion: ({ repo, id, sha, reunion }: Args) => {
    const r = reunion as Reunion;
    if (!r.title.trim()) throw new Error("Donnez un titre à la réunion.");
    const current = id ? find(id) : null;
    if (current && sha && sha !== current.sha)
      throw new Error(
        `La réunion « ${current.reunion.title} » a été modifiée entre-temps (par un coéquipier ?) : relisez-la avec get_reunion avant de l'enregistrer.`,
      );
    const base = baseId(r);
    let next = base;
    for (let n = 2; store.has(next) && next !== id; n++) next = `${base}-${n}`;
    if (id && next !== id) remove(String(id));
    const stored = put(next, r);
    return {
      repo,
      id: next,
      path: `Réunions/${next}.md`,
      sha: stored.sha,
      created: !current,
      renamed_from: id && next !== id ? id : null,
      reunion: r,
    };
  },
  delete_reunion: ({ repo, id }: Args) => {
    find(id);
    remove(String(id));
    return { repo, id, deleted: true };
  },
};
