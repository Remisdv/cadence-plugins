/**
 * Vue « Issues » : filtres rapides (toutes, à trier, mes issues, relances dues) et barre des
 * modifications groupées, affichée dès qu'une issue est cochée — catégorie, état, priorité,
 * story points, version, m'assigner, « Trier avec l'IA ».
 */
import type { ReactNode } from "react";
import {
  Button,
  Icon,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  cn,
} from "@cadence/ui";
import { issueStatuses, priorityInfo, statusOrder } from "../domain";
import { pickable, statusColorOf, type DomainView } from "../categories";
import { storyPoints, type BulkChange, type QuickFilter } from "../issues";
import { plural } from "../planning";

export function QuickFilterBar({
  items,
  value,
  onChange,
}: {
  items: { id: QuickFilter; label: string; count: number }[];
  value: QuickFilter;
  onChange: (value: QuickFilter) => void;
}) {
  return (
    <div role="tablist" aria-label="Filtre rapide" className="mb-3 flex flex-wrap gap-1.5">
      {items.map((f) => (
        <button
          key={f.id}
          role="tab"
          type="button"
          aria-selected={value === f.id}
          onClick={() => onChange(f.id)}
          className={cn(
            "flex h-[26px] items-center gap-1.5 rounded-full border border-line px-2.5 text-caption text-tx2 hover:bg-p2",
            value === f.id && "border-clay-line bg-clay-d text-clay",
            f.id === "relance" && f.count > 0 && value !== f.id && "border-amber-line text-amber",
          )}
        >
          {f.label}
          <span className="mono text-tiny opacity-80">{f.count}</span>
        </button>
      ))}
    </div>
  );
}

export function BulkBar({
  count,
  domains,
  versions,
  login,
  busy,
  onApply,
  onTriage,
  onClear,
}: {
  count: number;
  domains: DomainView[] | null;
  /** Versions connues (titres de milestones des issues listées). */
  versions: string[];
  /** Compte connecté : « M'assigner ». */
  login: string | null;
  busy: boolean;
  onApply: (change: BulkChange, label: string) => void;
  onTriage: () => void;
  onClear: () => void;
}) {
  return (
    <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-field border border-blue-line bg-blue-d px-3 py-2">
      <Icon name="check" size={14} className="text-blue" />
      <span className="text-body-sm text-tx">
        {plural(count, "issue sélectionnée", "issues sélectionnées")}
      </span>
      <div className="grow" />
      <BulkMenu label="Catégorie" disabled={busy}>
        <MenuItem onSelect={() => onApply({ field: "category", value: null }, "sans catégorie")}>
          <span className="text-tx3">Sans catégorie</span>
        </MenuItem>
        {pickable(domains ?? []).map((d) => (
          <div key={d.id}>
            <MenuSeparator />
            <MenuLabel>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full" style={{ background: d.color }} />
                {d.label}
              </span>
            </MenuLabel>
            {d.categories.map((c) => (
              <MenuItem
                key={c.id}
                onSelect={() => onApply({ field: "category", value: c.id }, `catégorie ${c.label}`)}
              >
                {c.label}
              </MenuItem>
            ))}
          </div>
        ))}
      </BulkMenu>
      <BulkMenu label="État" disabled={busy}>
        {statusOrder.map((s) => (
          <MenuItem
            key={s}
            onSelect={() =>
              onApply({ field: "status", value: s }, `état ${issueStatuses[s].label}`)
            }
          >
            <span className="size-2.5 rounded-[3px]" style={{ background: statusColorOf(s) }} />
            {issueStatuses[s].label}
          </MenuItem>
        ))}
      </BulkMenu>
      <BulkMenu label="Priorité" disabled={busy}>
        {[0, 1, 2, 3, 4, 5].map((p) => (
          <MenuItem
            key={p}
            onSelect={() =>
              onApply({ field: "priority", value: p }, `priorité ${priorityInfo(p).label}`)
            }
          >
            {priorityInfo(p).label}
          </MenuItem>
        ))}
      </BulkMenu>
      <BulkMenu label="SP" disabled={busy}>
        {storyPoints.map((sp) => (
          <MenuItem key={sp} onSelect={() => onApply({ field: "points", value: sp }, `${sp} SP`)}>
            <span className="mono">{sp}</span> story points
          </MenuItem>
        ))}
      </BulkMenu>
      <BulkMenu label="Version" disabled={busy}>
        <MenuItem onSelect={() => onApply({ field: "milestone", value: null }, "sans version")}>
          <span className="text-tx3">Sans version (carnet)</span>
        </MenuItem>
        {versions.map((v) => (
          <MenuItem key={v} onSelect={() => onApply({ field: "milestone", value: v }, `version ${v}`)}>
            <span className="mono">{v}</span>
          </MenuItem>
        ))}
      </BulkMenu>
      {login && (
        <Button
          size="xs"
          variant="secondary"
          icon="user"
          disabled={busy}
          onClick={() => onApply({ field: "assignees", value: [login] }, `assignées à ${login}`)}
        >
          M'assigner
        </Button>
      )}
      <Button
        size="xs"
        variant="secondary"
        icon="sparkle"
        disabled={busy}
        title="L'IA propose catégorie, story points, priorité et type de chaque issue, puis les applique après votre accord"
        onClick={onTriage}
      >
        Trier avec l'IA
      </Button>
      <Button size="xs" variant="quiet" disabled={busy} onClick={onClear}>
        Désélectionner
      </Button>
    </div>
  );
}

function BulkMenu({
  label,
  disabled,
  children,
}: {
  label: string;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button size="xs" variant="secondary" icon="chevronDown" disabled={disabled}>
          {label}
        </Button>
      </MenuTrigger>
      <MenuContent className="max-h-[380px] w-[240px] overflow-y-auto">{children}</MenuContent>
    </Menu>
  );
}
