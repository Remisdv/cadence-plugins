/**
 * Le développement (implémenter, relire, CI) vit dans le plugin Développement, qui dépend de
 * celui-ci : les boutons de Gestion de projet ouvrent ses écrans (`navigate` vers un autre plugin).
 */
import { cadence } from "@cadence/plugin-sdk";

export const DEV_PLUGIN = "developpement";

export type DevView = "espaces" | "revues" | "ci";

/** Ouvre un écran du plugin Développement ; s'il n'est pas installé, dit comment l'obtenir. */
export async function openDev(view: DevView, params: Record<string, string> = {}): Promise<void> {
  try {
    await cadence.navigate(view, params, { plugin: DEV_PLUGIN });
  } catch {
    await cadence.notify(
      "Le développement, les revues et la CI locale sont dans le plugin « Développement » : installez-le depuis le catalogue (Cadence 0.6.0 ou plus récent).",
      "warning",
    );
  }
}

/** Espace de travail d'une issue (créé s'il n'existe pas). */
export const developIssue = (issue: { number: number; title: string }) =>
  openDev("espaces", { issue: String(issue.number), title: issue.title });

/** Revues d'une issue. */
export const reviewIssue = (issue: { number: number }) =>
  openDev("revues", { issue: String(issue.number) });
