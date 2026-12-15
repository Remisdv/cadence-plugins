/**
 * Questions du projet : à poser au client, à trancher dans l'équipe, relevées par une IA, et
 * leurs réponses attribuées (membre, client ou IA). Types des réponses de `list_questions` et des
 * écritures (`save_question`, `answer_question`, `comment_question`), et fonctions pures (filtres,
 * libellés, auteurs, contexte de l'action IA), testées.
 */
import type { BadgeTone } from "@cadence/ui";

export type AuthorKind = "membre" | "client" | "ia";

export interface Author {
  kind: AuthorKind;
  name: string;
  requested_by?: string | null;
}

export interface Entry {
  text: string;
  by: Author;
  at: string;
}

export interface Links {
  blocks?: string[];
  features?: string[];
  pages?: string[];
  issues?: number[];
  reunions?: string[];
  documents?: string[];
}

export type QuestionState = "ouverte" | "a_valider" | "a_revoir" | "repondue";

export interface Question {
  number: number;
  text: string;
  context: string;
  asked_by: Author;
  asked_at: string;
  to: string | null;
  blocking: boolean;
  hypothesis: Entry | null;
  answer: Entry | null;
  reopened: boolean;
  discussion: Entry[];
  links: Links;
  state: QuestionState;
  state_label: string;
}

export interface QuestionCounts {
  total: number;
  by_state: Record<QuestionState, number>;
  blocking: number;
}

export interface QuestionList {
  repo: string;
  branch: string;
  path: string;
  markdown_path: string;
  url: string;
  exists: boolean;
  counts: QuestionCounts;
  today: string;
  questions: Question[];
}

/** Réponse des écritures. */
export interface QuestionSaved {
  repo: string;
  commit: string;
  question: Question | null;
  counts: QuestionCounts;
}

/* ---------- Libellés ---------- */

export const STATE_META: Record<QuestionState, { label: string; tone: BadgeTone }> = {
  ouverte: { label: "En attente", tone: "neutral" },
  a_valider: { label: "Hypothèse à valider", tone: "amber" },
  a_revoir: { label: "À revoir", tone: "red" },
  repondue: { label: "Répondue", tone: "green" },
};

/** Destinataires proposés ; tout autre valeur est un `@login` ou un nom. */
export const AUDIENCES = [
  { id: "client", label: "Client" },
  { id: "equipe", label: "Équipe" },
] as const;

export function audienceLabel(to: string | null | undefined): string {
  if (!to) return "";
  return AUDIENCES.find((a) => a.id === to)?.label ?? to;
}

export function authorLabel(a: Author): string {
  if (a.kind === "client") return `${a.name || "Client"} (client)`;
  if (a.kind === "ia")
    return a.requested_by
      ? `${a.name || "IA"} (IA, pour ${a.requested_by})`
      : `${a.name || "IA"} (IA)`;
  return a.name;
}

/** À qui demander « pourquoi ? » : la personne derrière une réponse d'IA, sinon l'auteur. */
export function whoToAsk(a: Author): string {
  if (a.kind === "ia") return a.requested_by ?? "l'IA";
  return a.kind === "client" ? `${a.name} (client)` : a.name;
}

export function authorTone(a: Author): BadgeTone {
  return a.kind === "client" ? "clay" : a.kind === "ia" ? "purple" : "blue";
}

/** Jour court lisible : `2026-12-15` → `15 déc.` */
export function shortDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

/* ---------- Filtres ---------- */

export type Tab = "a_trancher" | "repondues" | "toutes";

export interface Filters {
  tab: Tab;
  query: string;
  /** `client`, `equipe`, ou vide. */
  to: string;
  blockingOnly: boolean;
}

export const NO_FILTERS: Filters = { tab: "a_trancher", query: "", to: "", blockingOnly: false };

export const pending = (q: Question) => q.state !== "repondue";

function haystack(q: Question): string {
  const parts = [q.text, q.context, q.asked_by.name, q.to ?? ""];
  for (const e of [q.hypothesis, q.answer, ...q.discussion]) {
    if (e) parts.push(e.text, e.by.name);
  }
  return parts.join(" ").toLowerCase();
}

/** Questions retenues, triées : bloquantes et à revoir d'abord, puis les plus récentes. */
export function filterQuestions(list: Question[], f: Filters): Question[] {
  const words = f.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rank: Record<QuestionState, number> = {
    a_revoir: 0,
    ouverte: 1,
    a_valider: 2,
    repondue: 3,
  };
  return list
    .filter((q) =>
      f.tab === "a_trancher" ? pending(q) : f.tab === "repondues" ? !pending(q) : true,
    )
    .filter((q) => !f.to || q.to === f.to)
    .filter((q) => !f.blockingOnly || (q.blocking && pending(q)))
    .filter((q) => words.every((w) => haystack(q).includes(w)))
    .sort((a, b) => {
      if (f.tab !== "repondues") {
        const blk = Number(b.blocking && pending(b)) - Number(a.blocking && pending(a));
        if (blk) return blk;
        const st = rank[a.state] - rank[b.state];
        if (st) return st;
      }
      return b.number - a.number;
    });
}

export function linkCount(l: Links): number {
  return (
    (l.blocks?.length ?? 0) +
    (l.features?.length ?? 0) +
    (l.pages?.length ?? 0) +
    (l.issues?.length ?? 0) +
    (l.reunions?.length ?? 0) +
    (l.documents?.length ?? 0)
  );
}

/** `#12, 14 #15` → `[12, 14, 15]` */
export function parseIssues(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d+/g)) {
    const n = Number(m[0]);
    if (n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** Différence entre deux jeux de liens : ce qu'il faut ajouter et retirer. */
export function linksDiff(before: Links, after: Links): { add: Links; remove: Links } {
  const keys = ["blocks", "features", "pages", "issues", "reunions", "documents"] as const;
  const add: Links = {};
  const remove: Links = {};
  for (const k of keys) {
    const b = (before[k] ?? []) as (string | number)[];
    const a = (after[k] ?? []) as (string | number)[];
    const plus = a.filter((x) => !b.includes(x));
    const minus = b.filter((x) => !a.includes(x));
    if (plus.length) (add as Record<string, unknown>)[k] = plus;
    if (minus.length) (remove as Record<string, unknown>)[k] = minus;
  }
  return { add, remove };
}

/* ---------- Auteur choisi dans le formulaire de réponse ---------- */

export type AnswerBy =
  { kind: "moi" } | { kind: "client"; name: string } | { kind: "membre"; login: string };

/** Auteur à envoyer : « moi » = le compte connecté (`@login`). `null` si incomplet. */
export function answerAuthor(by: AnswerBy, me: string | null | undefined): Author | null {
  if (by.kind === "moi") return me ? { kind: "membre", name: `@${me.replace(/^@/, "")}` } : null;
  if (by.kind === "client") {
    const name = by.name.trim();
    return name ? { kind: "client", name } : null;
  }
  const login = by.login.trim().replace(/^@/, "");
  return login ? { kind: "membre", name: `@${login}` } : null;
}

/** Personnes côté client déjà citées (réponses, discussion), pour les proposer. */
export function knownClients(list: Question[]): string[] {
  const out: string[] = [];
  for (const q of list) {
    for (const e of [q.answer, q.hypothesis, ...q.discussion]) {
      if (e?.by.kind === "client" && e.by.name && !out.includes(e.by.name)) out.push(e.by.name);
    }
  }
  return out.sort((a, b) => a.localeCompare(b, "fr"));
}

/* ---------- Action IA ---------- */

export interface QuestionsContext {
  type: "questions";
  repo: string;
  question?: number;
  request?: string;
}

/** Contexte de « Traiter avec l'IA » : une question (y répondre) ou toutes (faire le point). */
export function questionsContext(
  repo: string,
  question: number | null,
  request?: string | null,
): QuestionsContext {
  const text = request?.trim();
  return {
    type: "questions",
    repo,
    ...(question ? { question } : {}),
    ...(text ? { request: text } : {}),
  };
}
