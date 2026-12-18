import { describe, expect, it } from "vitest";
import {
  allTags,
  filterNotes,
  noteExcerpt,
  noteTitle,
  parseTags,
  sortNotes,
  type Note,
} from "./notes";

const note = (id: string, extra: Partial<Note> = {}): Note => ({
  id,
  title: "",
  body: "",
  author: "@remi",
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  ...extra,
});

describe("bloc-notes", () => {
  it("titre et extrait", () => {
    const n = note("a", {
      body: "# Mode hors ligne\n\n- [ ] garder le **panier**\n- synchro au retour",
    });
    expect(noteTitle(n)).toBe("Mode hors ligne");
    expect(noteExcerpt(n)).toBe("garder le panier · synchro au retour");
    expect(noteTitle(note("b"))).toBe("Sans titre");
    expect(noteExcerpt({ title: "Titre", body: "Ligne 1\nLigne 2" })).toBe("Ligne 1 · Ligne 2");
  });

  it("ordre, recherche et étiquettes", () => {
    const notes = [
      note("a", { updated_at: "2026-12-02T00:00:00Z", tags: ["idée"] }),
      note("b", {
        updated_at: "2026-12-03T00:00:00Z",
        body: "Réunion client",
        tags: ["idée", "client"],
      }),
      note("c", { pinned: true }),
    ];
    expect(sortNotes(notes).map((n) => n.id)).toEqual(["c", "b", "a"]);
    expect(filterNotes(notes, "reunion").map((n) => n.id)).toEqual(["b"]);
    expect(filterNotes(notes, "", "idée").map((n) => n.id)).toEqual(["a", "b"]);
    expect(allTags(notes)).toEqual(["idée", "client"]);
    expect(parseTags("Idée, client, , idée")).toEqual(["idée", "client"]);
  });
});
