/**
 * Backlog vu depuis l'architecture fonctionnelle : les éléments du backlog de chaque
 * fonctionnalité (contexte fourni par la page, lu avec `backlog_get`), leur nombre sur les lignes
 * et les cartes, et leur liste dans le panneau d'une fonctionnalité, qui ouvre le Backlog filtré.
 */
import { createContext, useContext } from "react";
import { cadence } from "@cadence/plugin-sdk";
import { Button, Icon } from "@cadence/ui";
import { ITEM_STATUS_META, itemStatus, type BacklogItem } from "../../backlog";
import type { LinkedIssue } from "../../fonctionnel";

export interface FeatureBacklog {
  /** Éléments d'une fonctionnalité, dans l'ordre du backlog. */
  items: (feature: string) => BacklogItem[];
  /** Issues des éléments d'une fonctionnalité (son découpage). */
  issuesOf: (feature: string) => number[];
  /** État des issues des éléments. */
  issues: Record<string, LinkedIssue>;
  /** Backlog lu (sinon : pas de compteur). */
  loaded: boolean;
}

export const FeatureBacklogContext = createContext<FeatureBacklog>({
  items: () => [],
  issuesOf: () => [],
  issues: {},
  loaded: false,
});

export const useFeatureBacklog = () => useContext(FeatureBacklogContext);

/** Contexte tiré de la liste des éléments. */
export function featureBacklog(
  items: readonly BacklogItem[] | null,
  issues: Record<string, LinkedIssue>,
): FeatureBacklog {
  const by = new Map<string, BacklogItem[]>();
  for (const x of items ?? []) if (x.feature) by.set(x.feature, [...(by.get(x.feature) ?? []), x]);
  return {
    items: (f) => by.get(f) ?? [],
    issuesOf: (f) => [...new Set((by.get(f) ?? []).flatMap((x) => x.issues ?? []))],
    issues,
    loaded: items !== null,
  };
}

const openBacklog = (feature: string, item?: string) =>
  void cadence.navigate("backlog", { feature, ...(item ? { item } : {}) });

/**
 * Nombre d'éléments du backlog d'une fonctionnalité (pastilles de leurs statuts). Pas un bouton :
 * il se pose dans des lignes et des cartes cliquables.
 */
export function BacklogCount({ feature }: { feature: string }) {
  const b = useFeatureBacklog();
  if (!b.loaded) return null;
  const items = b.items(feature);
  if (items.length === 0)
    return (
      <span className="text-caption text-tx3" title="Aucun élément dans le backlog">
        —
      </span>
    );
  return (
    <span
      className="inline-flex items-center gap-1 text-caption text-tx2"
      title={`Backlog : ${items.length} élément${items.length > 1 ? "s" : ""}\n${items
        .map((x) => `• ${x.title} (${ITEM_STATUS_META[itemStatus(x, b.issues)].label})`)
        .join("\n")}`}
    >
      <Icon name="file" size={11} className="text-tx3" />
      {items.length}
      <span className="flex gap-[2px]">
        {items.slice(0, 6).map((x) => (
          <span
            key={x.id}
            className="size-1.5 rounded-full"
            style={{ background: ITEM_STATUS_META[itemStatus(x, b.issues)].color }}
          />
        ))}
      </span>
    </span>
  );
}

/** Section « Backlog » du panneau d'une fonctionnalité. */
export function FeatureBacklogSection({
  feature,
  canAsk,
  onAsk,
}: {
  feature: string;
  canAsk: boolean;
  onAsk: () => void;
}) {
  const b = useFeatureBacklog();
  const items = b.items(feature);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="text-small font-medium text-tx2">Backlog</span>
        <span className="mono text-tiny text-tx3">{items.length}</span>
      </div>
      {items.length === 0 && (
        <p className="text-caption leading-[1.5] text-tx3">
          Pas encore d'élément : détaillez la fonctionnalité en exigences précises (« Un admin doit
          avoir accès à cette page »), puis découpez-les en issues.
        </p>
      )}
      {items.map((x) => {
        const s = ITEM_STATUS_META[itemStatus(x, b.issues)];
        return (
          <button
            key={x.id}
            type="button"
            title={`${s.label} — ouvrir dans le Backlog`}
            onClick={() => openBacklog(feature, x.id)}
            className="flex items-start gap-2 rounded-field border border-line bg-p2 px-2.5 py-1.5 text-left hover:border-line2"
          >
            <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="min-w-0 grow text-body-sm leading-[1.4] text-tx2">{x.title}</span>
            {(x.issues?.length ?? 0) > 0 && (
              <span className="mono shrink-0 text-tiny text-tx3">
                {x.issues!.length} issue{x.issues!.length > 1 ? "s" : ""}
              </span>
            )}
          </button>
        );
      })}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="ghost" icon="plus" onClick={() => openBacklog(feature)}>
          {items.length ? "Ouvrir dans le Backlog" : "Ajouter au Backlog"}
        </Button>
        <Button
          size="sm"
          icon="sparkle"
          disabled={!canAsk}
          title={
            canAsk
              ? "L'IA propose les éléments du backlog de cette fonctionnalité ; vous validez"
              : "Enregistrez d'abord vos modifications"
          }
          onClick={onAsk}
        >
          Rédiger son backlog avec l'IA
        </Button>
      </div>
    </div>
  );
}
