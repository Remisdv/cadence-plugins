/**
 * Bloc-notes simulé pour `pnpm dev` (hors de Cadence) : quelques notes du dépôt de démonstration.
 * `?view=notes` ouvre la page.
 */
import type { Note } from "./notes";

type Args = Record<string, unknown>;

const REPO = "RemiSDV/cadence";
const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");

const notes: Note[] = [
  {
    id: "n-1",
    title: "Idées pour la v2",
    body: "- Mode hors ligne pour la liste partagée\n- [ ] Notifications quand un produit est ajouté\n- Thème sombre automatique\n\nÀ creuser avec **Marc** avant le prochain atelier.",
    author: "@RemiSDV",
    created_at: "2026-12-10T09:00:00Z",
    updated_at: "2026-12-17T16:20:00Z",
    pinned: true,
    tags: ["idée", "v2"],
  },
  {
    id: "n-2",
    title: "",
    body: "# Retour client du 16/12\n\nIls veulent pouvoir exporter la liste en PDF pour l'imprimer en magasin.",
    author: "@marc",
    created_at: "2026-12-16T14:00:00Z",
    updated_at: "2026-12-16T14:05:00Z",
    tags: ["client"],
  },
];

export const notesTools = {
  list_notes: ({ repo, query }: Args) => {
    const mine = repo === REPO;
    const q = String(query ?? "").toLowerCase();
    return {
      repo,
      branch: "main",
      path: "docs/intern/Notes/notes.json",
      url: `https://github.com/${String(repo)}/blob/main/docs/intern/Notes/NOTES.md`,
      total: mine ? notes.length : 0,
      notes: mine ? notes.filter((n) => `${n.title} ${n.body}`.toLowerCase().includes(q)) : [],
    };
  },
  save_note: ({ repo, id, title, body, pinned, tags, base_updated_at }: Args) => {
    if (repo !== REPO) throw new Error("Dépôt de démonstration en lecture seule.");
    const at = now();
    let n = id ? notes.find((x) => x.id === id) : undefined;
    if (id && !n) throw new Error(`Note introuvable : « ${String(id)} ».`);
    if (n && base_updated_at && base_updated_at !== n.updated_at)
      throw new Error(
        "La note a été modifiée ailleurs entre-temps : relisez-la avant de la modifier.",
      );
    if (!n) {
      n = {
        id: `n-${Date.now()}`,
        title: "",
        body: "",
        author: "@RemiSDV",
        created_at: at,
        updated_at: at,
      };
      notes.push(n);
    }
    if (typeof title === "string") n.title = title;
    if (typeof body === "string") n.body = body;
    if (typeof pinned === "boolean") n.pinned = pinned;
    if (Array.isArray(tags)) n.tags = tags as string[];
    n.updated_at = at;
    return { repo, note: { ...n } };
  },
  delete_note: ({ repo, id }: Args) => {
    const at = notes.findIndex((n) => n.id === id);
    if (at >= 0) notes.splice(at, 1);
    return { repo, deleted: at >= 0 };
  },
};
