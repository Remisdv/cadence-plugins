import { useEffect, useState, useSyncExternalStore } from "react";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import {
  avatarOf,
  avatarsVersion,
  rememberAvatars,
  subscribeAvatars,
  type Assignee,
  type AssigneeList,
} from "./assignees";
import type { Account } from "./domain";

/** Membres assignables lus une fois par dépôt et par visite (l'équipe change rarement). */
const lists = new Map<string, Promise<AssigneeList>>();

function loadAssignees(repo: string): Promise<AssigneeList> {
  let p = lists.get(repo);
  if (!p) {
    p = cadence.call<AssigneeList>("list_assignees", { repo }).then((list) => {
      rememberAvatars(list.assignees);
      return list;
    });
    // Échec (réseau, droits) : on relira à la prochaine demande.
    p.catch(() => lists.delete(repo));
    lists.set(repo, p);
  }
  return p;
}

export interface AssigneesState {
  /** Membres assignables par dépôt (absent : pas encore lu). */
  byRepo: Record<string, Assignee[]>;
  /** Tous les membres des dépôts demandés, sans doublon. */
  all: Assignee[];
  loading: boolean;
  error: string | null;
}

/** Membres assignables des dépôts (`list_assignees`), partagés par toutes les vues. */
export function useAssignees(repos: readonly string[], enabled = true): AssigneesState {
  const key = repos.join(",");
  const [state, setState] = useState<{
    key: string;
    byRepo: Record<string, Assignee[]>;
    error: string | null;
  }>({ key: "", byRepo: {}, error: null });
  useEffect(() => {
    if (!enabled || !key) return;
    let alive = true;
    const wanted = key.split(",");
    void Promise.allSettled(wanted.map(loadAssignees)).then((results) => {
      if (!alive) return;
      const byRepo: Record<string, Assignee[]> = {};
      let error: string | null = null;
      results.forEach((r, i) => {
        if (r.status === "fulfilled") byRepo[wanted[i]!] = r.value.assignees;
        else error ??= isCadenceError(r.reason) ? r.reason.message : String(r.reason);
      });
      setState({ key, byRepo, error });
    });
    return () => {
      alive = false;
    };
  }, [key, enabled]);
  const current = state.key === key ? state : { byRepo: {}, error: null };
  const all = new Map<string, Assignee>();
  for (const list of Object.values(current.byRepo))
    for (const a of list) all.set(a.login.toLowerCase(), a);
  return {
    byRepo: current.byRepo,
    all: [...all.values()],
    loading: enabled && !!key && state.key !== key,
    error: current.error,
  };
}

let account: Promise<Account | null> | null = null;

/**
 * Login du compte GitHub connecté (`get_account`) : `undefined` pendant la lecture, `null` s'il
 * est illisible (GitHub non connecté…).
 */
export function useMe(): string | null | undefined {
  const [login, setLogin] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    account ??= cadence
      .call<Account>("get_account")
      .then((a) => {
        // Sans image, l'avatar lu par `list_assignees` reste.
        if (a.avatar_url) rememberAvatars([{ login: a.login, avatar_url: a.avatar_url }]);
        return a;
      })
      .catch(() => {
        account = null;
        return null;
      });
    let alive = true;
    void account.then((a) => alive && setLogin(a?.login ?? null));
    return () => {
      alive = false;
    };
  }, []);
  return login;
}

/** Avatar connu d'un login, mis à jour quand une liste de membres arrive. */
export function useAvatar(login: string): string | null | undefined {
  useSyncExternalStore(subscribeAvatars, avatarsVersion);
  return avatarOf(login);
}
