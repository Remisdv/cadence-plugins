/**
 * Assignés des issues, façon Monday : membres assignables d'un dépôt (`list_assignees`), avatars
 * GitHub, choix (ajouter / retirer), filtre « Assigné à » et « Mes issues ».
 *
 * Logique pure, testée dans `assignees.test.ts` ; les composants sont dans `AssigneePicker.tsx`.
 */
import type { Issue } from "./domain";

/** Utilisateur GitHub assignable (`list_assignees`). */
export interface Assignee {
  login: string;
  avatar_url: string | null;
}

/** Réponse de `list_assignees`. */
export interface AssigneeList {
  repo: string;
  assignees: Assignee[];
  /** Plus de 300 membres : la liste est coupée. */
  truncated: boolean;
}

/** GitHub refuse plus de 10 assignés sur une issue. */
export const MAX_ASSIGNEES = 10;

/** Filtre « Assigné à » : tout le monde, personne (« Non assignées »), ou un login. */
export type AssigneeFilter = { kind: "all" } | { kind: "none" } | { kind: "login"; login: string };

export const sameLogin = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function matchesAssignee(issue: Pick<Issue, "assignees">, filter: AssigneeFilter): boolean {
  switch (filter.kind) {
    case "all":
      return true;
    case "none":
      return issue.assignees.length === 0;
    case "login":
      return issue.assignees.some((a) => sameLogin(a, filter.login));
  }
}

/** Valeur `assignee` de `list_issues` pour ce filtre (`none` : non assignées). */
export function assigneeQuery(filter: AssigneeFilter): string | undefined {
  return filter.kind === "none" ? "none" : filter.kind === "login" ? filter.login : undefined;
}

/** Ajoute ou retire `login` (sans doublon, casse ignorée) ; au-delà de 10, rien n'est ajouté. */
export function toggleAssignee(current: readonly string[], login: string): string[] {
  if (current.some((a) => sameLogin(a, login))) return current.filter((a) => !sameLogin(a, login));
  if (current.length >= MAX_ASSIGNEES) return [...current];
  return [...current, login];
}

/**
 * Personnes proposées : membres assignables plus les assignés actuels qui n'en font plus partie,
 * sans doublon ; le compte connecté d'abord, puis par login. `query` filtre sur le login.
 */
export function peopleOptions(
  assignable: readonly Assignee[],
  current: readonly string[],
  me: string | null,
  query = "",
): Assignee[] {
  const all = new Map<string, Assignee>();
  for (const a of assignable) all.set(a.login.toLowerCase(), a);
  for (const login of current)
    if (!all.has(login.toLowerCase())) all.set(login.toLowerCase(), { login, avatar_url: null });
  const q = query.trim().toLowerCase();
  return [...all.values()]
    .filter((a) => !q || a.login.toLowerCase().includes(q))
    .sort((a, b) => {
      const ma = me !== null && sameLogin(a.login, me);
      const mb = me !== null && sameLogin(b.login, me);
      if (ma !== mb) return ma ? -1 : 1;
      return a.login.toLowerCase().localeCompare(b.login.toLowerCase());
    });
}

/** Personnes du filtre « Assigné à » : membres assignables et assignés des issues listées. */
export function filterPeople(
  assignable: readonly Assignee[],
  issues: readonly Pick<Issue, "assignees">[],
  me: string | null,
): Assignee[] {
  return peopleOptions(
    assignable,
    issues.flatMap((i) => i.assignees),
    me,
  );
}

/** Couleurs des avatars sans image (initiales) et des groupes par personne. */
const personColors = ["#d97757", "#5b8def", "#3fb562", "#a277f0", "#e0a44c", "#e0655a", "#3aa8b8"];

/** Couleur stable d'un login (même personne, même couleur partout). */
export function personColor(login: string): string {
  let h = 0;
  for (const c of login.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return personColors[h % personColors.length]!;
}

/** Libellé d'un login : « (moi) » pour le compte connecté. */
export function personLabel(login: string, me: string | null): string {
  return me !== null && sameLogin(login, me) ? `${login} (moi)` : login;
}

/* ---------- Avatars connus (partagés par toutes les vues de l'iframe) ---------- */

const avatars = new Map<string, string | null>();
const listeners = new Set<() => void>();
let version = 0;

/** Retient les avatars d'une liste de membres (`list_assignees`, `get_account`…). */
export function rememberAvatars(people: readonly Assignee[]): void {
  let changed = false;
  for (const p of people) {
    const key = p.login.toLowerCase();
    if (avatars.get(key) !== p.avatar_url || !avatars.has(key)) {
      avatars.set(key, p.avatar_url);
      changed = true;
    }
  }
  if (!changed) return;
  version += 1;
  for (const l of listeners) l();
}

/** Avatar connu d'un login : URL, `null` (pas d'image), `undefined` (inconnu). */
export function avatarOf(login: string): string | null | undefined {
  return avatars.get(login.toLowerCase());
}

export function subscribeAvatars(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const avatarsVersion = () => version;
