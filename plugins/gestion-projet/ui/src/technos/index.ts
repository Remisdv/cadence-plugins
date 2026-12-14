/**
 * Catalogue des technos, chargé à la demande (les logos pèsent : ils ne sont lus qu'en ouvrant
 * l'Architecture). Logos en `data:` (la CSP du plugin les permet, pas de réseau).
 */
import { useEffect, useState } from "react";
import type { Techno } from "./logos.generated";

export type { Techno, TechnoCategory } from "./logos.generated";
export { TECHNO_CATEGORIES } from "./categories";

export interface Catalog {
  list: Techno[];
  byId: Map<string, Techno>;
}

let loaded: Catalog | null = null;
let pending: Promise<Catalog> | null = null;

export function loadCatalog(): Promise<Catalog> {
  if (loaded) return Promise.resolve(loaded);
  pending ??= import("./logos.generated").then(({ TECHNOS }) => {
    loaded = { list: TECHNOS, byId: new Map(TECHNOS.map((t) => [t.id, t])) };
    return loaded;
  });
  return pending;
}

/** Catalogue, `null` pendant le chargement. */
export function useCatalog(): Catalog | null {
  const [catalog, setCatalog] = useState<Catalog | null>(loaded);
  useEffect(() => {
    if (!catalog) void loadCatalog().then(setCatalog);
  }, [catalog]);
  return catalog;
}

const uris = new Map<string, string>();

/** `data:` d'un logo (mis en cache). */
export function logoUri(t: Techno): string | null {
  if (!t.svg) return null;
  let uri = uris.get(t.id);
  if (!uri) {
    uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(t.svg)}`;
    uris.set(t.id, uri);
  }
  return uri;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+#]/g, "");

/** Recherche par nom, identifiant ou alias ; les débuts de nom d'abord. */
export function searchTechnos(list: Techno[], query: string): Techno[] {
  const q = fold(query);
  if (!q) return list;
  const scored: { t: Techno; score: number }[] = [];
  for (const t of list) {
    const keys = [t.name, t.id, ...(t.aliases ?? [])].map(fold);
    const score = keys.some((k) => k === q)
      ? 0
      : keys.some((k) => k.startsWith(q))
        ? 1
        : keys.some((k) => k.includes(q))
          ? 2
          : -1;
    if (score >= 0) scored.push({ t, score });
  }
  return scored.sort((a, b) => a.score - b.score).map((s) => s.t);
}
