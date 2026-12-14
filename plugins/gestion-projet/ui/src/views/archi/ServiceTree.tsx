/**
 * Intérieur d'une carte : micro-architecture du service, en arborescence cible de son dossier
 * (dossiers et fichiers, avec ce qui va où), préremplie par un modèle selon sa techno, et
 * comparée au vrai dossier du dépôt (`architecture_files`) : présents, manquants, dossiers hors
 * plan. Règles et conventions du service à côté.
 */
import { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  Field,
  Icon,
  Input,
  Select,
  cn,
} from "@cadence/ui";
import type { ArchiService, ArchiTemplate, ArchitectureFiles } from "../../domain";
import {
  addEntry,
  buildTree,
  compareTree,
  flattenTree,
  isDir,
  removeNode,
  renameNode,
  setRole,
  templatesFor,
  type TreeComparison,
  type TreeNode,
} from "../../archi";
import type { Catalog } from "../../technos";
import { Loading, ToolError } from "../../components";
import { useTool } from "../../useTool";
import { RulesArea } from "./Inspector";
import { TechnoLogo } from "./TechnoLogo";

type Editing = { path: string; field: "name" | "role" } | null;

export function ServiceTree({
  repo,
  service: s,
  templates,
  catalog,
  refreshKey,
  onChange,
  onBack,
  onAdapt,
  dirty,
}: {
  repo: string;
  service: ArchiService;
  templates: ArchiTemplate[];
  catalog: Catalog | null;
  refreshKey: string;
  onChange: (s: ArchiService) => void;
  onBack: () => void;
  onAdapt: () => void;
  dirty: boolean;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const files = useTool<ArchitectureFiles>(
    "architecture_files",
    { repo, path: s.path },
    refreshKey,
    s.tree.length > 0,
  );
  const real = files.data?.path === s.path.replace(/^\/+|\/+$/g, "") ? files.data : null;
  const comparison = useMemo(
    () => (real ? compareTree(s.tree, real.entries) : null),
    [s.tree, real],
  );
  const suggested = templatesFor(s, templates);
  const serviceTemplates = templates.filter((t) => t.scope === "service");
  const nodes = flattenTree(buildTree(s.tree));
  const setTree = (tree: ArchiService["tree"]) => onChange({ ...s, tree });

  const [pending, setPending] = useState<ArchiTemplate | null>(null);
  const apply = (t: ArchiTemplate, confirmed = false) => {
    if (s.tree.length > 0 && !confirmed) {
      setPending(t);
      return;
    }
    setPending(null);
    onChange({
      ...s,
      template: t.id,
      tree: t.tree,
      rules: [...new Set([...s.rules, ...t.rules])],
      conventions: [...new Set([...s.conventions, ...t.conventions])],
    });
  };

  /** Ajoute un enfant au nom libre et passe en édition de son nom. */
  const addChild = (parent: string, dir: boolean) => {
    const base = dir ? "nouveau-dossier" : "nouveau-fichier.ts";
    let name = base;
    for (let n = 2; s.tree.some((e) => e.path === parent + name + (dir ? "/" : "")); n++)
      name = dir ? `${base}-${n}` : base.replace(".ts", `-${n}.ts`);
    const path = parent + name + (dir ? "/" : "");
    setTree(addEntry(s.tree, path));
    setEditing({ path, field: "name" });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-panel px-5 py-3">
        <Button size="sm" variant="ghost" onClick={onBack}>
          ← Schéma
        </Button>
        <TechnoLogo
          id={s.techno}
          label={s.tech || s.name}
          catalog={catalog}
          color={s.color}
          size={34}
        />
        <div className="min-w-0">
          <div className="text-body font-semibold">{s.name}</div>
          <div className="text-caption text-tx3">
            {[s.tech, ...(s.stack ?? []).map((t) => catalog?.byId.get(t)?.name ?? t)]
              .filter(Boolean)
              .join(" · ") || "Carte personnalisée"}
          </div>
        </div>
        <div className="grow" />
        <div className="flex items-center gap-2">
          <span className="text-caption text-tx3">Dossier</span>
          <Input
            size="sm"
            className="mono w-[200px]"
            placeholder="racine du dépôt"
            aria-label="Dossier du service dans le dépôt"
            value={s.path}
            onChange={(e) =>
              onChange({ ...s, path: e.target.value.trim().replace(/^\/+|\/+$/g, "") })
            }
          />
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon="sparkle"
          disabled={dirty}
          title={dirty ? "Enregistrez d'abord vos modifications" : undefined}
          onClick={onAdapt}
        >
          Adapter le code de ce service
        </Button>
      </div>
      <div className="min-h-0 grow overflow-y-auto p-5">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="px-[15px] py-3.5">
            <CardHeader
              title="Arborescence cible"
              actions={
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="folder"
                    onClick={() => addChild("", true)}
                  >
                    Dossier
                  </Button>
                  <Button size="sm" variant="ghost" icon="file" onClick={() => addChild("", false)}>
                    Fichier
                  </Button>
                </div>
              }
            />
            {s.tree.length === 0 ? (
              <div className="mt-3 flex flex-col gap-3">
                <p className="text-body-sm leading-[1.6] text-tx3">
                  Décrivez où va le code de ce service : dossiers des contrôleurs, des DTO, des
                  entités… L'IA range le code selon ce plan et « Adapter le code » corrige
                  l'existant. Partez d'un modèle ou ajoutez dossiers et fichiers.
                </p>
                {suggested.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {suggested.map((t) => (
                      <Button key={t.id} size="sm" variant="primary" onClick={() => apply(t)}>
                        Partir du modèle {t.name}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-2 flex flex-col">
                <div className="mono mb-1 text-caption text-tx3">
                  {s.path ? `${s.path}/` : "./"}
                </div>
                {nodes.map((n) => (
                  <Row
                    key={n.path}
                    node={n}
                    comparison={comparison}
                    editing={editing}
                    onEdit={setEditing}
                    onRename={(name) => {
                      setTree(renameNode(s.tree, n.path, name));
                      setEditing(null);
                    }}
                    onRole={(role) => {
                      setTree(setRole(s.tree, n.path, role));
                      setEditing(null);
                    }}
                    onAdd={(dir) => addChild(n.path, dir)}
                    onRemove={() => setTree(removeNode(s.tree, n.path))}
                  />
                ))}
                <p className="mt-3 text-caption leading-[1.5] text-tx3">
                  <span className="mono">&lt;nom&gt;</span> : un dossier quelconque (un par domaine,
                  par fonctionnalité…) ; <span className="mono">*</span> : n'importe quel nom ;{" "}
                  <span className="mono">**</span> : n'importe quelle profondeur. Cliquez un nom ou
                  un rôle pour le modifier.
                </p>
              </div>
            )}
            {pending && (
              <Callout tone="warning" className="mt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="grow">
                    Remplacer l'arborescence actuelle par le modèle « {pending.name} » ?
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                    Annuler
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => apply(pending, true)}>
                    Remplacer
                  </Button>
                </div>
              </Callout>
            )}
            <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
              <span className="text-caption text-tx3">Modèle</span>
              <Select
                size="sm"
                className="w-auto"
                aria-label="Appliquer un modèle d'arborescence"
                value=""
                onChange={(e) => {
                  const t = serviceTemplates.find((x) => x.id === e.target.value);
                  if (t) apply(t);
                }}
              >
                <option value="">
                  {s.template
                    ? `${serviceTemplates.find((t) => t.id === s.template)?.name ?? s.template} — changer…`
                    : "Appliquer un modèle…"}
                </option>
                {suggested.length > 0 && (
                  <optgroup label="Pour cette techno">
                    {suggested.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Tous les modèles">
                  {serviceTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              </Select>
            </div>
          </Card>
          <div className="flex flex-col gap-4">
            <Card className="px-[15px] py-3.5">
              <CardHeader title="Comparaison avec le dépôt" />
              <div className="mt-2 flex flex-col gap-2 text-body-sm">
                {s.tree.length === 0 ? (
                  <p className="text-caption text-tx3">
                    Rien à comparer tant que le plan est vide.
                  </p>
                ) : files.error ? (
                  <ToolError message={files.error.message} className="mb-0" />
                ) : !real || !comparison ? (
                  <Loading label="Lecture du dépôt…" />
                ) : (
                  <Summary
                    comparison={comparison}
                    files={real}
                    onAdd={(dir) => setTree(addEntry(s.tree, dir))}
                  />
                )}
              </div>
            </Card>
            <Card className="px-[15px] py-3.5">
              <CardHeader title="Règles et conventions" />
              <div className="mt-2 flex flex-col gap-3">
                <Field label="Règles" htmlFor="svc-rules" hint="une par ligne">
                  <RulesArea
                    key={`r-${s.id}-${s.template ?? ""}`}
                    id="svc-rules"
                    value={s.rules}
                    onChange={(rules) => onChange({ ...s, rules })}
                    placeholder="Pas de logique métier dans les contrôleurs."
                  />
                </Field>
                <Field label="Conventions" htmlFor="svc-conv" hint="une par ligne">
                  <RulesArea
                    key={`c-${s.id}-${s.template ?? ""}`}
                    id="svc-conv"
                    rows={3}
                    value={s.conventions}
                    onChange={(conventions) => onChange({ ...s, conventions })}
                    placeholder="Fichiers en kebab-case : create-user.dto.ts."
                  />
                </Field>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

function Summary({
  comparison: c,
  files,
  onAdd,
}: {
  comparison: TreeComparison;
  files: ArchitectureFiles;
  onAdd: (dir: string) => void;
}) {
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <Badge tone="green">{c.present} présents</Badge>
        <Badge tone={c.missing ? "amber" : "muted"}>{c.missing} manquants</Badge>
        <Badge tone={c.extras.length ? "purple" : "muted"}>{c.extras.length} hors plan</Badge>
      </div>
      <p className="text-caption text-tx3">
        Branche <span className="mono">{files.branch}</span>
        {files.entries.length === 0 && " : dossier vide ou absent."}
        {files.truncated && " (lecture partielle : dépôt très gros)"}
      </p>
      {c.extras.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-caption font-medium text-tx2">Dossiers hors plan</span>
          {c.extras.slice(0, 30).map((d) => (
            <div key={d} className="flex items-center gap-2">
              <Icon name="folder" size={12} className="text-purple" />
              <span className="mono min-w-0 grow truncate text-caption">{d}</span>
              <button
                type="button"
                className="text-caption text-tx3 hover:text-tx"
                onClick={() => onAdd(d)}
              >
                Ajouter au plan
              </button>
            </div>
          ))}
        </div>
      )}
      {c.missing > 0 && (
        <Callout tone="info">
          Les éléments manquants seront créés par l'IA quand elle codera, ou par « Adapter le code
          ».
        </Callout>
      )}
    </>
  );
}

function Row({
  node: n,
  comparison,
  editing,
  onEdit,
  onRename,
  onRole,
  onAdd,
  onRemove,
}: {
  node: TreeNode;
  comparison: TreeComparison | null;
  editing: Editing;
  onEdit: (e: Editing) => void;
  onRename: (name: string) => void;
  onRole: (role: string) => void;
  onAdd: (dir: boolean) => void;
  onRemove: () => void;
}) {
  const st = comparison?.status.get(n.path);
  const editName = editing?.path === n.path && editing.field === "name";
  const editRole = editing?.path === n.path && editing.field === "role";
  return (
    <div
      className="group flex min-h-[30px] items-center gap-2 rounded-[6px] pr-1 hover:bg-p2"
      style={{ paddingLeft: 4 + n.depth * 18 }}
    >
      <Icon
        name={n.dir ? "folder" : "file"}
        size={13}
        className={cn("shrink-0", n.dir ? "text-clay" : "text-tx3")}
      />
      {editName ? (
        <InlineInput
          initial={n.name}
          className="mono w-[220px]"
          onDone={(v) => (v === null ? onEdit(null) : onRename(v))}
        />
      ) : (
        <button
          type="button"
          onClick={() => onEdit({ path: n.path, field: "name" })}
          className={cn("mono shrink-0 text-left text-body-sm", !n.explicit && "text-tx2")}
          title="Renommer"
        >
          {n.name}
          {n.dir ? "/" : ""}
        </button>
      )}
      {editRole ? (
        <InlineInput
          initial={n.role}
          placeholder="Ce qui va là…"
          className="grow"
          onDone={(v) => (v === null ? onEdit(null) : onRole(v))}
        />
      ) : (
        <button
          type="button"
          onClick={() => onEdit({ path: n.path, field: "role" })}
          className="min-w-0 grow truncate text-left text-caption text-tx3 hover:text-tx2"
          title={n.role || "Décrire ce qui va là"}
        >
          {n.role ? (
            `— ${n.role}`
          ) : (
            <span className="opacity-0 group-hover:opacity-100">+ rôle</span>
          )}
        </button>
      )}
      {st && (
        <span
          className={cn(
            "shrink-0 rounded-full px-1.5 text-[10.5px] font-medium",
            st.status === "present" ? "bg-green-d text-green" : "bg-amber-d text-amber",
          )}
          title={
            st.status === "present"
              ? `Dans le dépôt : ${st.matches.slice(0, 6).join(", ")}${st.matches.length > 6 ? "…" : ""}`
              : "Absent du dépôt"
          }
        >
          {st.status === "present"
            ? st.matches.length > 1 && /[<*]/.test(n.path)
              ? `✓ ${st.matches.length}`
              : "✓"
            : "manquant"}
        </span>
      )}
      <span className="flex shrink-0 gap-0.5 opacity-0 group-hover:opacity-100">
        {isDir(n.path) && (
          <>
            <IconAction label="Ajouter un dossier dedans" onClick={() => onAdd(true)}>
              <Icon name="folder" size={11} />+
            </IconAction>
            <IconAction label="Ajouter un fichier dedans" onClick={() => onAdd(false)}>
              <Icon name="file" size={11} />+
            </IconAction>
          </>
        )}
        <IconAction
          label={n.dir ? "Supprimer le dossier et son contenu" : "Supprimer"}
          onClick={onRemove}
        >
          <Icon name="close" size={11} />
        </IconAction>
      </span>
    </div>
  );
}

function IconAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="flex h-6 items-center gap-0.5 rounded-[5px] px-1 text-[11px] text-tx3 hover:bg-p3 hover:text-tx"
    >
      {children}
    </button>
  );
}

function InlineInput({
  initial,
  placeholder,
  className,
  onDone,
}: {
  initial: string;
  placeholder?: string;
  className?: string;
  /** Valeur validée, ou `null` si annulé. */
  onDone: (value: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <Input
      size="sm"
      autoFocus
      className={className}
      placeholder={placeholder}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => onDone(value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onDone(value);
        if (e.key === "Escape") onDone(null);
      }}
    />
  );
}
