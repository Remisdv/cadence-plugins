/**
 * Questions simulées pour `pnpm dev` (hors de Cadence) : une question au client avec une
 * hypothèse d'IA, une réponse du client remise en cause, une question d'équipe répondue.
 * `?view=questions` ouvre la page.
 */
import { isoDay } from "./reunions";
import type { Author, Entry, Links, Question, QuestionState } from "./questions";

const REPO = "RemiSDV/cadence";
const today = isoDay(new Date());
const day = (n: number) => isoDay(new Date(Date.now() - n * 86_400_000));
type Args = Record<string, unknown>;

const remi: Author = { kind: "membre", name: "@remisdv" };
const ia = (who = "@remisdv"): Author => ({ kind: "ia", name: "Claude", requested_by: who });

type Stored = Omit<Question, "state" | "state_label">;

let questions: Stored[] = [
  {
    number: 1,
    text: "Le client veut-il pouvoir payer par virement à 30 jours ?",
    context:
      "Le cahier des charges parle de « paiement en ligne » sans préciser. Les restaurateurs paient souvent à réception de facture.",
    asked_by: ia(),
    asked_at: day(3),
    to: "client",
    blocking: true,
    hypothesis: {
      text: "Carte bancaire seulement en V1 ; virement plus tard.",
      by: ia(),
      at: day(3),
    },
    answer: null,
    reopened: false,
    discussion: [],
    links: { features: ["ec-commander"], issues: [157] },
  },
  {
    number: 2,
    text: "Les grilles tarifaires sont-elles par client ou par groupe de clients ?",
    context: "",
    asked_by: remi,
    asked_at: day(6),
    to: "client",
    blocking: false,
    hypothesis: null,
    answer: {
      text: "Par client, avec un tarif de base commun.",
      by: { kind: "client", name: "Mme Dupont" },
      at: day(2),
    },
    reopened: true,
    discussion: [
      {
        text: "Mme Dupont (client), pourquoi par client ? En réunion on parlait de groupes d'enseignes.",
        by: { kind: "membre", name: "@camille-dev" },
        at: day(1),
      },
    ],
    links: { features: ["bo-grilles"], reunions: [`${day(2)}-point-client-maquettes`] },
  },
  {
    number: 3,
    text: "On garde PostgreSQL ou on passe sur SQLite pour la démo ?",
    context: "",
    asked_by: remi,
    asked_at: day(10),
    to: "equipe",
    blocking: false,
    hypothesis: null,
    answer: { text: "PostgreSQL partout, la démo tourne dans Docker.", by: remi, at: day(9) },
    reopened: false,
    discussion: [],
    links: {},
  },
  {
    number: 4,
    text: "Faut-il gérer plusieurs adresses de livraison par établissement ?",
    context: "Relevé en complétant l'issue #149.",
    asked_by: ia("@camille-dev"),
    asked_at: today,
    to: null,
    blocking: false,
    hypothesis: null,
    answer: null,
    reopened: false,
    discussion: [],
    links: { issues: [149], pages: ["ec-compte"] },
  },
];

const STATE_LABEL: Record<QuestionState, string> = {
  ouverte: "En attente de réponse",
  a_valider: "Hypothèse à valider",
  a_revoir: "Réponse à revoir",
  repondue: "Répondue",
};

function stateOf(q: Stored): QuestionState {
  if (q.answer) return q.reopened ? "a_revoir" : "repondue";
  return q.hypothesis ? "a_valider" : "ouverte";
}

const view = (q: Stored): Question => ({
  ...q,
  state: stateOf(q),
  state_label: STATE_LABEL[stateOf(q)],
});

function counts() {
  const by = { ouverte: 0, a_valider: 0, a_revoir: 0, repondue: 0 } as Record<
    QuestionState,
    number
  >;
  for (const q of questions) by[stateOf(q)] += 1;
  return {
    total: questions.length,
    by_state: by,
    blocking: questions.filter((q) => q.blocking && stateOf(q) !== "repondue").length,
  };
}

const author = (a: unknown): Author => (a as Author | undefined) ?? ia();
const find = (n: unknown) => {
  const q = questions.find((x) => x.number === n);
  if (!q) throw new Error(`Question introuvable : Q${String(n)}.`);
  return q;
};
const saved = (repo: unknown, n: number) => ({
  repo,
  commit: "dev",
  question: questions.find((q) => q.number === n) ? view(find(n)) : null,
  counts: counts(),
});
const keys = ["blocks", "features", "pages", "issues", "reunions", "documents"] as const;
function merge(l: Links, add?: Links, remove?: Links): Links {
  const out: Links = {};
  for (const k of keys) {
    const list = [
      ...((l[k] ?? []) as (string | number)[]),
      ...((add?.[k] ?? []) as (string | number)[]),
    ].filter(
      (x, i, a) => a.indexOf(x) === i && !((remove?.[k] ?? []) as (string | number)[]).includes(x),
    );
    if (list.length) (out as Record<string, unknown>)[k] = list;
  }
  return out;
}
const guard = (repo: unknown) => {
  if (repo !== REPO) throw new Error("Dépôt de démonstration en lecture seule.");
};

export const questionsTools = {
  list_questions: ({ repo }: Args) => ({
    repo,
    branch: "main",
    path: "docs/intern/Questions/questions.json",
    markdown_path: "docs/intern/Questions/QUESTIONS.md",
    url: `https://github.com/${String(repo)}/blob/main/docs/intern/Questions/QUESTIONS.md`,
    exists: repo === REPO,
    counts:
      repo === REPO
        ? counts()
        : {
            total: 0,
            by_state: { ouverte: 0, a_valider: 0, a_revoir: 0, repondue: 0 },
            blocking: 0,
          },
    today,
    questions: repo === REPO ? questions.map(view) : [],
  }),
  save_question: (a: Args) => {
    guard(a.repo);
    const by = author(a.by);
    let n = a.number as number | undefined;
    if (!n) {
      if (!String(a.text ?? "").trim()) throw new Error("Nouvelle question : précisez `text`.");
      n = Math.max(0, ...questions.map((q) => q.number)) + 1;
      questions = [
        ...questions,
        {
          number: n,
          text: "",
          context: "",
          asked_by: by,
          asked_at: today,
          to: null,
          blocking: false,
          hypothesis: null,
          answer: null,
          reopened: false,
          discussion: [],
          links: {},
        },
      ];
    }
    const q = find(n);
    if (typeof a.text === "string" && a.text.trim()) q.text = a.text.trim();
    if (typeof a.context === "string") q.context = a.context.trim();
    if (typeof a.to === "string") q.to = a.to || null;
    if (typeof a.blocking === "boolean") q.blocking = a.blocking;
    if (typeof a.hypothesis === "string")
      q.hypothesis = a.hypothesis.trim() ? { text: a.hypothesis.trim(), by, at: today } : null;
    q.links = merge(q.links, a.add_links as Links, a.remove_links as Links);
    return saved(a.repo, n);
  },
  answer_question: (a: Args) => {
    guard(a.repo);
    const q = find(a.number);
    const text =
      typeof a.answer === "string"
        ? a.answer.trim()
        : a.validate_hypothesis
          ? q.hypothesis?.text
          : undefined;
    if (text === undefined) throw new Error("Précisez `answer`, ou `validate_hypothesis: true`.");
    q.answer = text ? ({ text, by: author(a.by), at: today } as Entry) : null;
    q.reopened = false;
    return saved(a.repo, q.number);
  },
  comment_question: (a: Args) => {
    guard(a.repo);
    const q = find(a.number);
    q.discussion = [
      ...q.discussion,
      { text: String(a.text ?? "").trim(), by: author(a.by), at: today },
    ];
    if (typeof a.reopen === "boolean") q.reopened = a.reopen && q.answer !== null;
    return saved(a.repo, q.number);
  },
  delete_question: (a: Args) => {
    guard(a.repo);
    find(a.number);
    questions = questions.filter((q) => q.number !== a.number);
    return { repo: a.repo, commit: "dev", question: null, counts: counts() };
  },
};
