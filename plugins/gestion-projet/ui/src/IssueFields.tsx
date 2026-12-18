/**
 * Menus d'édition d'une issue, partagés par le kanban du sprint et la fiche d'une issue : état,
 * story points, priorité, type et version. Chaque menu prend son déclencheur en enfant (bouton) et
 * rend la valeur choisie ; l'appelant enregistre (`update_issue`).
 */
import type { ReactNode } from "react";
import {
  Icon,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@cadence/ui";
import { statusColorOf } from "./categories";
import {
  issueStatuses,
  priorityInfo,
  statusOrder,
  type IssueStatus,
  type IssueType,
  type Version,
} from "./domain";
import { storyPoints } from "./issues";

export const issueTypes: { id: IssueType; label: string }[] = [
  { id: "feat", label: "Fonctionnalité" },
  { id: "fix", label: "Correction" },
  { id: "perf", label: "Performance" },
  { id: "chore", label: "Maintenance" },
  { id: "docs", label: "Documentation" },
];

/** Arguments d'`update_issue` pour changer le type (label `type/*`). */
export function typeUpdate(labels: string[], type: IssueType | null): Record<string, unknown> {
  const remove = labels.filter((l) => l.startsWith("type/") && l !== `type/${type}`);
  return { add_labels: type ? [`type/${type}`] : [], remove_labels: remove };
}

function Check({ on }: { on: boolean }) {
  return on ? (
    <span className="ml-auto flex text-clay">
      <Icon name="check" size={13} />
    </span>
  ) : null;
}

export function StatusMenu({
  status,
  onChange,
  children,
  align = "start",
}: {
  status: IssueStatus;
  onChange: (s: IssueStatus) => void;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent align={align} className="w-[190px]">
        <MenuLabel>État</MenuLabel>
        {statusOrder.map((s) => (
          <MenuItem key={s} onSelect={() => s !== status && onChange(s)}>
            <span className="size-2.5 rounded-[3px]" style={{ background: statusColorOf(s) }} />
            {issueStatuses[s].label}
            {s === "done" && <span className="text-caption text-tx3">ferme l'issue</span>}
            <Check on={s === status} />
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export function PointsMenu({
  points,
  onChange,
  children,
  align = "start",
}: {
  points: number | null;
  onChange: (p: number) => void;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent align={align} className="w-[170px]">
        <MenuLabel>Story points</MenuLabel>
        {storyPoints.map((p) => (
          <MenuItem key={p} onSelect={() => p !== points && onChange(p)}>
            <span className="mono w-6">{p}</span>
            SP
            <Check on={p === points} />
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export function PriorityMenu({
  priority,
  onChange,
  children,
  align = "start",
}: {
  priority: number | null;
  onChange: (p: number) => void;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent align={align} className="w-[220px]">
        <MenuLabel>Priorité</MenuLabel>
        <MenuRadioGroup
          value={priority === null || priority === undefined ? "" : String(priority)}
          onValueChange={(v) => v !== "" && Number(v) !== priority && onChange(Number(v))}
        >
          {[0, 1, 2, 3, 4, 5].map((p) => (
            <MenuRadioItem key={p} value={String(p)}>
              <span title={priorityInfo(p).title}>{priorityInfo(p).label}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

export function TypeMenu({
  type,
  onChange,
  children,
  align = "start",
}: {
  type: IssueType | null;
  onChange: (t: IssueType | null) => void;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent align={align} className="w-[210px]">
        <MenuLabel>Type</MenuLabel>
        {issueTypes.map((t) => (
          <MenuItem key={t.id} onSelect={() => t.id !== type && onChange(t.id)}>
            <span className="mono w-12 text-caption text-tx3">{t.id}</span>
            {t.label}
            <Check on={t.id === type} />
          </MenuItem>
        ))}
        {type && (
          <>
            <MenuSeparator />
            <MenuItem onSelect={() => onChange(null)}>
              <span className="text-tx3">Sans type</span>
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}

export function VersionMenu({
  milestone,
  versions,
  loading,
  onChange,
  children,
  align = "start",
}: {
  milestone: string | null;
  /** Versions ouvertes du dépôt (`list_milestones`). */
  versions: Version[] | null;
  loading?: boolean;
  /** Titre de la version ; chaîne vide pour la retirer (retour au carnet). */
  onChange: (title: string) => void;
  children: ReactNode;
  align?: "start" | "end";
}) {
  const open = (versions ?? []).filter((v) => v.state === "open");
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent align={align} className="max-h-[360px] w-[240px] overflow-y-auto">
        <MenuLabel>Version</MenuLabel>
        {loading && !versions && (
          <MenuItem disabled onSelect={() => {}}>
            <span className="text-tx3">Lecture des versions…</span>
          </MenuItem>
        )}
        {open.map((v) => (
          <MenuItem key={v.number} onSelect={() => v.title !== milestone && onChange(v.title)}>
            <span className="mono">{v.title}</span>
            <span className="truncate text-caption text-tx3">
              {v.kind === "sprint" ? "sprint" : (v.name ?? "palier")}
            </span>
            <Check on={v.title === milestone} />
          </MenuItem>
        ))}
        {versions && open.length === 0 && (
          <MenuItem disabled onSelect={() => {}}>
            <span className="text-tx3">Aucune version ouverte</span>
          </MenuItem>
        )}
        {milestone && (
          <>
            <MenuSeparator />
            <MenuItem onSelect={() => onChange("")}>
              <span className="text-tx3">Sans version (carnet)</span>
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}
