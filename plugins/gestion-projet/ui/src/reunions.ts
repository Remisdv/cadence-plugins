/**
 * Réunions du projet (comptes-rendus) : types des réponses de `list_reunions` / `get_reunion` et
 * fonctions pures de la page Réunions (regroupement, brouillons, « Planifier la suivante »). Les
 * fiches sont des fichiers Markdown du dépôt (`<documents>/Réunions/AAAA-MM-JJ-titre.md`).
 */

export type ReunionKind = "interne" | "client" | "copil" | "sprint" | "atelier" | "autre";

export const KINDS: { id: ReunionKind; label: string }[] = [
  { id: "interne", label: "Réunion interne" },
  { id: "client", label: "Réunion client" },
  { id: "copil", label: "COPIL" },
  { id: "sprint", label: "Point de sprint" },
  { id: "atelier", label: "Atelier" },
  { id: "autre", label: "Autre" },
];

export const kindLabel = (kind: string) => KINDS.find((k) => k.id === kind)?.label ?? "Autre";

/** Action décidée en réunion : qui fait quoi, pour quand (cochée à la main, sans issue). */
export interface ReunionAction {
  text: string;
  /** `@login` d'un membre du dépôt, ou nom libre. */
  owner: string | null;
  /** `AAAA-MM-JJ`. */
  due: string | null;
  done: boolean;
}

/** Fiche telle qu'enregistrée (`save_reunion`). */
export interface Reunion {
  title: string;
  date: string;
  time: string | null;
  duration: number | null;
  kind: string;
  participants: string[];
  agenda: string;
  notes: string;
  decisions: string[];
  actions: ReunionAction[];
  /** Chemins relatifs au dossier des documents. */
  documents: string[];
}

/** Réunion de la liste (`list_reunions`) : sans ordre du jour ni notes. */
export interface ReunionSummary {
  id: string;
  path: string;
  sha: string;
  title: string;
  date: string;
  time: string | null;
  duration: number | null;
  kind: string;
  kind_label: string;
  participants: string[];
  decisions: string[];
  actions: ReunionAction[];
  documents: string[];
  /** Aujourd'hui ou plus tard. */
  upcoming: boolean;
  /** Notes, décisions ou actions saisies. */
  written: boolean;
  open_actions: number;
}

export interface OpenAction {
  reunion: string;
  reunion_title: string;
  reunion_date: string;
  /** Rang de l'action dans la fiche. */
  index: number;
  text: string;
  owner: string | null;
  due: string | null;
  late: boolean;
}

export interface ReunionList {
  repo: string;
  branch: string;
  dir: string;
  url: string;
  today: string;
  total: number;
  reunions: ReunionSummary[];
  open_actions: OpenAction[];
  unreadable: { path: string; message: string }[];
}

export interface ReunionDetail {
  repo: string;
  id: string;
  path: string;
  sha: string;
  url: string;
  upcoming: boolean;
  written: boolean;
  markdown: string;
  reunion: Reunion;
}

export interface SavedReunion {
  repo: string;
  id: string;
  path: string;
  sha: string;
  created: boolean;
  renamed_from: string | null;
  reunion: Reunion;
}

/* ---------- Dates ---------- */

const pad = (n: number) => String(n).padStart(2, "0");

/** Date locale `AAAA-MM-JJ`. */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDaysIso(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return isoDay(new Date(y!, m! - 1, d! + days));
}

const dayFormat = new Intl.DateTimeFormat("fr-FR", {
  weekday: "short",
  day: "numeric",
  month: "short",
});
const longFormat = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const monthFormat = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });

const toDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
};

/** « lun. 14 déc. » */
export const shortDay = (day: string) => dayFormat.format(toDate(day));
/** « lundi 14 décembre 2026 » */
export const longDay = (day: string) => longFormat.format(toDate(day));
/** « Décembre 2026 » */
export function monthLabel(day: string): string {
  const s = monthFormat.format(toDate(day));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** « 1 h 30 », « 45 min ». */
export function durationLabel(minutes: number | null): string | null {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${pad(m)}` : `${h} h`;
}

/* ---------- Liste ---------- */

export interface ReunionGroup {
  key: string;
  label: string;
  items: ReunionSummary[];
}

/**
 * « À venir » (la plus proche d'abord), puis les réunions passées par mois (la plus récente
 * d'abord). `query` filtre le titre, les participants, décisions et actions ; `kind` le type.
 */
export function groupReunions(
  reunions: readonly ReunionSummary[],
  { query = "", kind = "" }: { query?: string; kind?: string } = {},
): ReunionGroup[] {
  const q = query.trim().toLowerCase();
  const kept = reunions.filter(
    (r) =>
      (!kind || r.kind === kind) &&
      (!q ||
        [
          r.title,
          ...r.participants,
          ...r.decisions,
          ...r.actions.map((a) => `${a.text} ${a.owner ?? ""}`),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q)),
  );
  const key = (r: ReunionSummary) => `${r.date} ${r.time ?? "99:99"}`;
  const upcoming = kept.filter((r) => r.upcoming).sort((a, b) => key(a).localeCompare(key(b)));
  const past = kept.filter((r) => !r.upcoming).sort((a, b) => key(b).localeCompare(key(a)));
  const groups: ReunionGroup[] = [];
  if (upcoming.length) groups.push({ key: "a-venir", label: "À venir", items: upcoming });
  for (const r of past) {
    const month = r.date.slice(0, 7);
    let g = groups.at(-1);
    if (!g || g.key !== month) {
      g = { key: month, label: monthLabel(r.date), items: [] };
      groups.push(g);
    }
    g.items.push(r);
  }
  return groups;
}

/* ---------- Personnes ---------- */

/** `@login` d'un membre GitHub, sinon `null` (nom libre). */
export const loginOf = (person: string) => (person.startsWith("@") ? person.slice(1) : null);

export const samePerson = (a: string, b: string) =>
  a.trim().replace(/^@/, "").toLowerCase() === b.trim().replace(/^@/, "").toLowerCase();

/** Personnes connues : membres du dépôt (`@login`) puis noms libres déjà utilisés, sans doublon. */
export function knownPeople(
  logins: readonly string[],
  reunions: readonly ReunionSummary[],
): string[] {
  const out: string[] = [];
  const add = (p: string | null | undefined) => {
    if (p && p.trim() && !out.some((o) => samePerson(o, p))) out.push(p.trim());
  };
  logins.forEach((l) => add(`@${l}`));
  for (const r of reunions) {
    r.participants.forEach(add);
    r.actions.forEach((a) => add(a.owner));
  }
  return out;
}

/* ---------- Brouillons ---------- */

export function emptyReunion(today: string): Reunion {
  return {
    title: "",
    date: today,
    time: null,
    duration: null,
    kind: "interne",
    participants: [],
    agenda: "",
    notes: "",
    decisions: [],
    actions: [],
    documents: [],
  };
}

/**
 * « Planifier la suivante » : même titre, type, participants, heure et durée, une semaine plus
 * tard (jamais avant aujourd'hui) ; l'ordre du jour reprend les actions ouvertes.
 */
export function nextReunion(r: Reunion, today: string): Reunion {
  let date = addDaysIso(r.date, 7);
  while (date < today) date = addDaysIso(date, 7);
  const open = r.actions.filter((a) => !a.done);
  const agenda = open.length
    ? [
        `Suivi des actions de la réunion du ${longDay(r.date)} :`,
        ...open.map(
          (a) =>
            `- ${a.owner ? `${a.owner} : ` : ""}${a.text}${a.due ? ` (échéance ${a.due})` : ""}`,
        ),
      ].join("\n")
    : "";
  return {
    ...emptyReunion(today),
    title: r.title,
    kind: r.kind,
    date,
    time: r.time,
    duration: r.duration,
    participants: [...r.participants],
    documents: [...r.documents],
    agenda,
  };
}

/** Fiche prête à enregistrer : lignes vides retirées. */
export function cleanReunion(r: Reunion): Reunion {
  return {
    ...r,
    title: r.title.trim(),
    time: r.time?.trim() || null,
    duration: r.duration && r.duration > 0 ? r.duration : null,
    decisions: r.decisions.map((d) => d.trim()).filter(Boolean),
    actions: r.actions
      .map((a) => ({
        ...a,
        text: a.text.trim(),
        owner: a.owner?.trim() || null,
        due: a.due || null,
      }))
      .filter((a) => a.text),
  };
}

export const sameReunion = (a: Reunion, b: Reunion) =>
  JSON.stringify(cleanReunion(a)) === JSON.stringify(cleanReunion(b));

/**
 * `rediger-compte-rendu` (`context = "reunion"`) : la réunion (absente : à créer depuis les
 * notes) et les notes brutes collées.
 */
export function reunionContext(
  repo: string,
  reunion: string | null,
  notes?: string | null,
): { type: "reunion"; repo: string; reunion?: string; notes?: string } {
  const text = notes?.trim();
  return {
    type: "reunion",
    repo,
    ...(reunion ? { reunion } : {}),
    ...(text ? { notes: text } : {}),
  };
}
