/**
 * Bloc-notes : idées, brouillons et pense-bêtes de l'équipe (`list_notes`, `save_note`,
 * `delete_note`). Types, titre affiché, extrait, recherche et ordre. Fonctions pures, testées.
 */

export interface Note {
  id: string;
  title: string;
  /** Markdown libre. */
  body: string;
  /** `@login`, ou « IA (@login) ». */
  author: string;
  created_at: string;
  updated_at: string;
  pinned?: boolean;
  tags?: string[];
}

export interface NoteList {
  repo: string;
  branch: string;
  path: string;
  url: string;
  total: number;
  notes: Note[];
}

/** Titre affiché : le titre, sinon la première ligne non vide du texte (sans `#`). */
export function noteTitle(n: Pick<Note, "title" | "body">): string {
  if (n.title.trim()) return n.title.trim();
  const line = n.body
    .split("\n")
    .map((l) => l.trim().replace(/^#+\s*/, ""))
    .find((l) => l !== "");
  return line ? line.slice(0, 80) : "Sans titre";
}

/** Extrait d'une ligne, sans Markdown ni la ligne qui sert de titre. */
export function noteExcerpt(n: Pick<Note, "title" | "body">, max = 140): string {
  const lines = n.body
    .split("\n")
    .map((l) =>
      l
        .trim()
        .replace(/^#+\s*|^[-*+]\s+(\[[ xX]\]\s*)?|^\d+\.\s+|^>\s*/g, "")
        .replace(/[*_`~]/g, ""),
    )
    .filter((l) => l !== "");
  const rest = n.title.trim() ? lines : lines.slice(1);
  const text = rest.join(" · ");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Épinglées d'abord, puis les plus récentes. */
export function sortNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort(
    (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated_at.localeCompare(a.updated_at),
  );
}

/** Recherche (tous les mots, sans casse ni accents) dans le titre, le texte et les étiquettes ; `tag` : cette étiquette. */
export function filterNotes(notes: readonly Note[], query: string, tag = ""): Note[] {
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  return notes.filter((n) => {
    if (tag && !(n.tags ?? []).includes(tag)) return false;
    const text = fold(`${n.title} ${n.body} ${(n.tags ?? []).join(" ")}`);
    return words.every((w) => text.includes(w));
  });
}

/** Étiquettes utilisées, de la plus fréquente à la plus rare. */
export function allTags(notes: readonly Note[]): string[] {
  const count = new Map<string, number>();
  for (const n of notes) for (const t of n.tags ?? []) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([t]) => t);
}

/** Étiquettes saisies séparées par des virgules. */
export const parseTags = (text: string) => [
  ...new Set(
    text
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean),
  ),
];
