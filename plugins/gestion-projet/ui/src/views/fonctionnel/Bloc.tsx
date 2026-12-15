/**
 * Intérieur d'un bloc fonctionnel : onglets Fonctionnalités (user stories rangées par priorité
 * MoSCoW), Sous-catégories (écrans avec leur parcours de navigation, filtre « voir en tant que » et
 * maquettes ; traitements back-end et données, sans interface), Rôles et droits
 * (matrice cliquable rôles × fonctionnalités, accès aux pages) et Données (entités, flux du bloc).
 * Panneau de droite : l'élément sélectionné, sinon les propriétés du bloc.
 */
import { memo, useMemo, useState, type ReactNode } from "react";
import {
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import {
  Badge,
  Button,
  Card,
  Field,
  Icon,
  Input,
  Select,
  StatusDot,
  Textarea,
  cn,
} from "@cadence/ui";
import {
  ACCESS_META,
  PRIORITIES,
  PRIORITY_META,
  allPages,
  blockColor,
  blockOfPage,
  byPriority,
  featuresOfPage,
  incomingPages,
  issueProgress,
  issuesContext,
  maquetteContext,
  newFeature,
  newPage,
  PAGE_KINDS,
  PAGE_KIND_META,
  isScreen,
  setPageKind,
  nextAccess,
  pageLayout,
  pageName,
  redactionContext,
  removeFeature,
  removePage,
  roleName,
  setAccess,
  storyText,
  tint,
  toggle,
  updateBlock,
  type Access,
  type FBlock,
  type FFeature,
  type FPage,
  type PageKind,
  type Fonctionnel,
  type LinkedIssue,
  type TechService,
} from "../../fonctionnel";
import { issueStatuses } from "../../domain";
import { EmptyCard, SegmentedTabs } from "../../components";
import { RulesArea } from "../archi/Inspector";
import { AddInput, BlockEditor, Chip, DeleteButton, Panel, RolesEditor, Sub } from "./Editors";

const notifyError = (e: unknown) =>
  cadence.notify(isCadenceError(e) ? e.message : String(e), "error");

type Tab = "features" | "pages" | "droits" | "donnees";
type Selected = { kind: "feature" | "page"; id: string } | { kind: "entity"; index: number } | null;

/** Artefact design proposé comme maquette. */
export interface DesignOption {
  id: string;
  name: string;
}

export function Bloc({
  repo,
  doc,
  block: b,
  issues,
  services,
  designs,
  saved,
  initialFeature,
  onChange,
  onBack,
}: {
  repo: string;
  doc: Fonctionnel;
  block: FBlock;
  issues: Record<string, LinkedIssue>;
  services: TechService[];
  designs: DesignOption[];
  /** Le document affiché est celui du dépôt (rien à enregistrer) : l'IA peut partir de lui. */
  saved: boolean;
  /** Fonctionnalité à sélectionner à l'ouverture (depuis la vue d'ensemble). */
  initialFeature?: string | null;
  onChange: (next: Fonctionnel) => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<Tab>("features");
  const [selected, setSelected] = useState<Selected>(
    initialFeature ? { kind: "feature", id: initialFeature } : null,
  );
  const color = blockColor(doc, b);
  const setBlock = (edit: (x: FBlock) => FBlock) => onChange(updateBlock(doc, b.id, edit));
  const ai = (action: string, context: unknown) =>
    void cadence.runAction(action, context).catch(notifyError);
  const go = (t: Tab, s: Selected) => {
    setTab(t);
    setSelected(s);
  };

  let content: ReactNode;
  if (tab === "features")
    content = (
      <FeaturesTab
        doc={doc}
        block={b}
        issues={issues}
        selected={selected?.kind === "feature" ? selected.id : null}
        onSelect={(id) => setSelected({ kind: "feature", id })}
        onAdd={(title, role) => {
          const x = newFeature(doc, title, role);
          setBlock((blk) => ({ ...blk, features: [...blk.features, x] }));
          setSelected({ kind: "feature", id: x.id });
        }}
        onDraft={() => ai("rediger-fonctionnel", redactionContext(repo, b.id))}
        canDraft={saved}
      />
    );
  else if (tab === "pages")
    content = (
      <PagesTab
        doc={doc}
        block={b}
        selected={selected?.kind === "page" ? selected.id : null}
        onSelect={(id) => setSelected(id ? { kind: "page", id } : null)}
        onChange={setBlock}
        onAdd={(name, kind) => {
          const p = newPage(doc, name, [], kind);
          setBlock((blk) => ({ ...blk, pages: [...blk.pages, p] }));
          setSelected({ kind: "page", id: p.id });
        }}
      />
    );
  else if (tab === "droits")
    content = <RightsTab doc={doc} block={b} onChange={setBlock} onOpen={go} />;
  else
    content = (
      <DataTab
        doc={doc}
        block={b}
        selected={selected?.kind === "entity" ? selected.index : null}
        onSelect={(index) => setSelected({ kind: "entity", index })}
        onAdd={(name) => {
          setBlock((blk) => ({
            ...blk,
            entities: [...blk.entities, { name, fields: [], description: "" }],
          }));
          setSelected({ kind: "entity", index: b.entities.length });
        }}
      />
    );

  let panel: ReactNode = null;
  if (selected?.kind === "feature") {
    const x = b.features.find((f) => f.id === selected.id);
    if (x)
      panel = (
        <FeatureEditor
          key={x.id}
          doc={doc}
          block={b}
          feature={x}
          issues={issues}
          canAsk={saved}
          onChange={(next) =>
            setBlock((blk) => ({
              ...blk,
              features: blk.features.map((f) => (f.id === x.id ? next : f)),
            }))
          }
          onRemove={() => {
            onChange(removeFeature(doc, x.id));
            setSelected(null);
          }}
          onAskIssues={() => ai("fonctionnel-vers-issues", issuesContext(repo, b.id, [x.id]))}
          onOpenIssue={(n) =>
            void cadence.navigate("issue", { repo, number: String(n), from: "fonctionnel" })
          }
        />
      );
  } else if (selected?.kind === "page") {
    const p = b.pages.find((x) => x.id === selected.id);
    if (p)
      panel = (
        <PageEditor
          key={p.id}
          doc={doc}
          block={b}
          page={p}
          designs={designs}
          canGenerate={saved}
          onChange={(next) =>
            setBlock((blk) => ({ ...blk, pages: blk.pages.map((x) => (x.id === p.id ? next : x)) }))
          }
          onKind={(kind) => onChange(setPageKind(doc, p.id, kind))}
          onRemove={() => {
            onChange(removePage(doc, p.id));
            setSelected(null);
          }}
          onOpenFeature={(id) => go("features", { kind: "feature", id })}
          onGenerate={() => ai("generer-maquette", maquetteContext(repo, b.id, p.id))}
          onOpenMaquette={(id, screen) =>
            void cadence.navigate("designs", {
              artefact: id,
              ...(screen ? { screen } : {}),
              from: "fonctionnel",
            })
          }
        />
      );
  } else if (selected?.kind === "entity") {
    const e = b.entities[selected.index];
    if (e)
      panel = (
        <Panel title={e.name || "Entité"} icon="layers">
          <Field label="Nom" htmlFor="entite-nom">
            <Input
              id="entite-nom"
              size="md"
              value={e.name}
              onChange={(ev) =>
                setBlock((blk) => ({
                  ...blk,
                  entities: blk.entities.map((x, i) =>
                    i === selected.index ? { ...x, name: ev.target.value } : x,
                  ),
                }))
              }
            />
          </Field>
          <Field label="Champs principaux" htmlFor="entite-champs" hint="un par ligne">
            <RulesArea
              key={`${b.id}:${selected.index}`}
              id="entite-champs"
              rows={6}
              value={e.fields}
              placeholder={"numéro\ndate\nstatut\nmontant TTC"}
              onChange={(fields) =>
                setBlock((blk) => ({
                  ...blk,
                  entities: blk.entities.map((x, i) =>
                    i === selected.index ? { ...x, fields } : x,
                  ),
                }))
              }
            />
          </Field>
          <Field label="Description" htmlFor="entite-desc">
            <Textarea
              id="entite-desc"
              rows={3}
              value={e.description}
              onChange={(ev) =>
                setBlock((blk) => ({
                  ...blk,
                  entities: blk.entities.map((x, i) =>
                    i === selected.index ? { ...x, description: ev.target.value } : x,
                  ),
                }))
              }
            />
          </Field>
          <DeleteButton
            label="Supprimer l'entité"
            onConfirm={() => {
              setBlock((blk) => ({
                ...blk,
                entities: blk.entities.filter((_, i) => i !== selected.index),
              }));
              setSelected(null);
            }}
          />
        </Panel>
      );
  }
  if (!panel && tab === "droits")
    panel = (
      <Panel title="Rôles du projet" icon="user">
        <RolesEditor doc={doc} onChange={onChange} />
      </Panel>
    );
  if (!panel)
    panel = (
      <Panel title="Bloc" icon="layers">
        <BlockEditor
          key={b.id}
          block={b}
          services={services}
          issues={issues}
          onChange={(next) => onChange(updateBlock(doc, b.id, () => next))}
        />
      </Panel>
    );

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 grow flex-col overflow-y-auto">
        <div
          className="flex flex-col gap-3 border-b border-line px-5 pt-4 pb-3"
          style={{ background: `linear-gradient(180deg, ${tint(color, 9)}, transparent)` }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant="ghost"
              icon="arrowRight"
              className="[&_svg]:rotate-180"
              onClick={onBack}
            >
              Retour
            </Button>
            <span className="size-3 shrink-0 rounded-full" style={{ background: color }} />
            <h2 className="min-w-0 truncate font-display text-title">{b.name}</h2>
            {b.services.map((s) => (
              <Badge key={s} tone="muted" icon="folder">
                {services.find((x) => x.id === s)?.name ?? s}
              </Badge>
            ))}
            {b.maquette && (
              <Button
                size="sm"
                variant="secondary"
                icon="eye"
                className="ml-auto shrink-0"
                title={`${b.pages.filter((p) => p.maquette === b.maquette).length} écran(s) dessiné(s) dans la maquette du bloc`}
                onClick={() =>
                  void cadence.navigate("designs", { artefact: b.maquette!, from: "fonctionnel" })
                }
              >
                Maquette du bloc
              </Button>
            )}
          </div>
          {b.description && <p className="text-body-sm leading-[1.6] text-tx2">{b.description}</p>}
          <SegmentedTabs
            label="Contenu du bloc"
            value={tab}
            onChange={(t) => go(t, null)}
            items={[
              { id: "features", label: `Fonctionnalités · ${b.features.length}` },
              { id: "pages", label: `Sous-catégories · ${b.pages.length}` },
              { id: "droits", label: "Rôles et droits" },
              { id: "donnees", label: `Données · ${b.entities.length}` },
            ]}
          />
        </div>
        <div className="flex flex-col gap-4 p-5">{content}</div>
      </div>
      <aside className="w-[330px] shrink-0 overflow-y-auto border-l border-line bg-panel">
        {panel}
      </aside>
    </div>
  );
}

/* ---------- Fonctionnalités ---------- */

function FeaturesTab({
  doc,
  block: b,
  issues,
  selected,
  onSelect,
  onAdd,
  onDraft,
  canDraft,
}: {
  doc: Fonctionnel;
  block: FBlock;
  issues: Record<string, LinkedIssue>;
  selected: string | null;
  onSelect: (id: string) => void;
  onAdd: (title: string, role: string | null) => void;
  onDraft: () => void;
  canDraft: boolean;
}) {
  const [role, setRole] = useState("");
  const groups = byPriority(b.features);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          size="sm"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          aria-label="En tant que"
          className="w-[180px]"
        >
          <option value="">En tant que…</option>
          {doc.roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
        <AddInput
          className="min-w-[260px] grow"
          placeholder="Nouvelle fonctionnalité (ex. Suivre une commande)"
          label="Fonctionnalité"
          onAdd={(title) => onAdd(title, role || null)}
        />
      </div>
      {b.features.length === 0 && (
        <EmptyCard icon="check" title="Aucune fonctionnalité dans ce bloc">
          Écrivez ce que chaque rôle doit pouvoir faire, façon user story : « En tant que client, je
          veux suivre ma commande afin de savoir quand elle arrive ». Ou laissez l'IA les rédiger à
          partir des documents du projet.
        </EmptyCard>
      )}
      {b.features.length === 0 && (
        <Button
          size="sm"
          icon="sparkle"
          className="self-center"
          disabled={!canDraft}
          title={canDraft ? undefined : "Enregistrez d'abord vos modifications"}
          onClick={onDraft}
        >
          Rédiger avec l'IA
        </Button>
      )}
      {groups.map((g) => (
        <section key={g.priority} className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-body-sm font-semibold text-tx2">
            <Badge tone={PRIORITY_META[g.priority].tone}>{PRIORITY_META[g.priority].short}</Badge>
            {PRIORITY_META[g.priority].label}
            <span className="font-normal text-tx3">
              {g.items.length} · {PRIORITY_META[g.priority].hint}
            </span>
          </h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-2.5">
            {g.items.map((x) => (
              <FeatureCard
                key={x.id}
                doc={doc}
                feature={x}
                issues={issues}
                selected={selected === x.id}
                onClick={() => onSelect(x.id)}
              />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function FeatureCard({
  doc,
  feature: x,
  issues,
  selected,
  onClick,
}: {
  doc: Fonctionnel;
  feature: FFeature;
  issues: Record<string, LinkedIssue>;
  selected: boolean;
  onClick: () => void;
}) {
  const progress = issueProgress(x.issues, issues);
  const story = storyText(doc, x);
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col gap-1.5 rounded-card border bg-panel px-3.5 py-3 text-left transition-colors hover:border-line2",
        selected ? "border-clay ring-2 ring-clay/25" : "border-line",
      )}
    >
      <span className="text-body-sm font-semibold text-tx">{x.title}</span>
      <span className={cn("text-body-sm leading-[1.5]", story ? "text-tx2" : "text-tx3")}>
        {story || "User story à écrire"}
      </span>
      <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {x.pages.map((p) => (
          <Chip key={p}>{pageName(doc, p)}</Chip>
        ))}
        {x.criteria.length > 0 && (
          <span className="text-caption text-tx3">
            {x.criteria.length} critère{x.criteria.length > 1 ? "s" : ""}
          </span>
        )}
        <span className="grow" />
        {progress.total > 0 ? (
          <span className="flex items-center gap-1 text-caption text-tx2">
            <StatusDot tone={progress.done === progress.total ? "green" : "clay"} />
            {progress.done}/{progress.total} issue{progress.total > 1 ? "s" : ""}
          </span>
        ) : (
          <span className="text-caption text-tx3">Sans issue</span>
        )}
      </span>
    </button>
  );
}

function FeatureEditor({
  doc,
  block: b,
  feature: x,
  issues,
  canAsk,
  onChange,
  onRemove,
  onAskIssues,
  onOpenIssue,
}: {
  doc: Fonctionnel;
  block: FBlock;
  feature: FFeature;
  issues: Record<string, LinkedIssue>;
  canAsk: boolean;
  onChange: (next: FFeature) => void;
  onRemove: () => void;
  onAskIssues: () => void;
  onOpenIssue: (n: number) => void;
}) {
  const [issueText, setIssueText] = useState("");
  const addIssue = () => {
    const n = Number(issueText.trim().replace(/^#/, ""));
    if (!Number.isInteger(n) || n <= 0) return;
    if (!x.issues.includes(n)) onChange({ ...x, issues: [...x.issues, n].sort((p, q) => p - q) });
    setIssueText("");
  };
  return (
    <Panel title="Fonctionnalité" icon="check">
      <Field label="Titre" htmlFor="fx-title">
        <Input
          id="fx-title"
          size="md"
          value={x.title}
          onChange={(e) => onChange({ ...x, title: e.target.value })}
        />
      </Field>
      <Field label="En tant que" htmlFor="fx-role">
        <Select
          id="fx-role"
          value={x.role ?? ""}
          onChange={(e) => onChange({ ...x, role: e.target.value || null })}
        >
          <option value="">— (fonction technique, sans rôle)</option>
          {doc.roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Je veux…" htmlFor="fx-want">
        <Textarea
          id="fx-want"
          rows={2}
          value={x.want}
          placeholder="suivre l'état de ma commande"
          onChange={(e) => onChange({ ...x, want: e.target.value })}
        />
      </Field>
      <Field label="Afin de…" htmlFor="fx-benefit">
        <Textarea
          id="fx-benefit"
          rows={2}
          value={x.benefit}
          placeholder="savoir quand elle arrive"
          onChange={(e) => onChange({ ...x, benefit: e.target.value })}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <Sub>Priorité (MoSCoW)</Sub>
        <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Priorité">
          {PRIORITIES.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={x.priority === p}
              title={`${PRIORITY_META[p].label} : ${PRIORITY_META[p].hint}`}
              onClick={() => onChange({ ...x, priority: p })}
              className={cn(
                "h-7 rounded-control border text-caption font-medium",
                x.priority === p
                  ? "border-clay bg-clay-d text-tx"
                  : "border-line text-tx3 hover:text-tx",
              )}
            >
              {PRIORITY_META[p].short}
            </button>
          ))}
        </div>
      </div>
      <Field label="Critères d'acceptation" htmlFor="fx-criteria" hint="un par ligne, courts">
        <RulesArea
          id="fx-criteria"
          rows={4}
          value={x.criteria}
          placeholder={"Le statut s'affiche\nUn mail part à chaque étape"}
          onChange={(criteria) => onChange({ ...x, criteria })}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <Sub>Sous-catégories</Sub>
        {b.pages.length === 0 ? (
          <p className="text-caption text-tx3">
            Ce bloc n'a pas encore de sous-catégorie (écran, back-end, données).
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {PAGE_KINDS.flatMap((k) => b.pages.filter((p) => p.kind === k)).map((p) => (
              <Chip
                key={p.id}
                on={x.pages.includes(p.id)}
                title={PAGE_KIND_META[p.kind].label}
                onClick={() => onChange({ ...x, pages: toggle(x.pages, p.id) })}
              >
                {isScreen(p) ? p.name : `${p.name} · ${PAGE_KIND_META[p.kind].label}`}
              </Chip>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Sub>Droits</Sub>
        {doc.roles.length === 0 && <p className="text-caption text-tx3">Aucun rôle défini.</p>}
        {doc.roles.map((r) => (
          <div key={r.id} className="flex items-center gap-2">
            <span className="min-w-0 grow truncate text-body-sm text-tx2">{r.name}</span>
            <AccessPicker
              value={x.access[r.id]}
              onChange={(level) => onChange(setAccess(x, r.id, level))}
            />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <Sub>Issues liées</Sub>
        {x.issues.map((n) => {
          const i = issues[String(n)];
          return (
            <div key={n} className="flex items-center gap-2">
              <button
                type="button"
                className="flex min-w-0 grow items-center gap-1.5 text-left text-body-sm text-tx2 hover:text-tx"
                onClick={() => onOpenIssue(n)}
              >
                <StatusDot tone={i ? issueStatuses[i.status].dot : "neutral"} />
                <span className="mono text-tx3">#{n}</span>
                <span className="truncate">{i?.title ?? "issue introuvable"}</span>
              </button>
              <Button
                size="xs"
                variant="quiet"
                icon="close"
                iconOnly
                aria-label={`Détacher #${n}`}
                onClick={() => onChange({ ...x, issues: x.issues.filter((m) => m !== n) })}
              />
            </div>
          );
        })}
        <div className="flex gap-1.5">
          <Input
            size="sm"
            className="w-[110px]"
            placeholder="#42"
            aria-label="Numéro d'issue à lier"
            value={issueText}
            onChange={(e) => setIssueText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addIssue()}
          />
          <Button
            size="sm"
            variant="ghost"
            icon="link"
            onClick={addIssue}
            disabled={!issueText.trim()}
          >
            Lier
          </Button>
        </div>
        <Button
          size="sm"
          icon="sparkle"
          disabled={!canAsk}
          title={canAsk ? undefined : "Enregistrez d'abord vos modifications"}
          onClick={onAskIssues}
        >
          Proposer ses issues avec l'IA
        </Button>
      </div>
      <span className="mono text-caption text-tx3">{x.id}</span>
      <DeleteButton label="Supprimer la fonctionnalité" onConfirm={onRemove} />
    </Panel>
  );
}

/** Aucun / Lecture / Écriture. */
function AccessPicker({
  value,
  onChange,
}: {
  value: Access | undefined;
  onChange: (v: Access | undefined) => void;
}) {
  const options: { id: Access | undefined; label: string }[] = [
    { id: undefined, label: "—" },
    { id: "lecture", label: ACCESS_META.lecture.label },
    { id: "ecriture", label: ACCESS_META.ecriture.label },
  ];
  return (
    <div className="flex gap-0.5 rounded-control bg-p2 p-0.5" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.label}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "h-6 rounded-[6px] px-2 text-caption",
            value === o.id ? "bg-p4 font-medium text-tx" : "text-tx3 hover:text-tx",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- Pages ---------- */

type PageData = {
  page: FPage;
  doc: Fonctionnel;
  dim: boolean;
  color: string;
  features: number;
};

const PageNode = memo(function PageNode({ data, selected }: NodeProps<Node<PageData>>) {
  const p = data.page;
  return (
    <div
      className={cn(
        "group w-[190px] rounded-[10px] border bg-panel px-2.5 py-2 shadow-sm transition-opacity",
        selected ? "border-clay ring-2 ring-clay/30" : "border-line2",
        data.dim && "opacity-35",
      )}
      style={{ borderLeft: `3px solid ${data.color}` }}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-panel !bg-tx3" />
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-panel !bg-tx3 opacity-0 group-hover:opacity-100"
      />
      <div className="flex items-center gap-1.5">
        <Icon name="file" size={12} className="shrink-0 text-tx3" />
        <span className="truncate text-body-sm font-semibold text-tx">{p.name}</span>
        {p.maquette && (
          <span className="ml-auto text-green" title="Maquette disponible">
            <Icon name="eye" size={12} />
          </span>
        )}
      </div>
      <div className="mt-1 truncate text-caption text-tx3">
        {p.roles.length ? p.roles.map((r) => roleName(data.doc, r)).join(", ") : "Aucun rôle"}
        {data.features ? ` · ${data.features} fonct.` : ""}
      </div>
    </div>
  );
});

const pageNodeTypes = { page: PageNode };

function PagesTab({
  doc,
  block: b,
  selected,
  onSelect,
  onChange,
  onAdd,
}: {
  doc: Fonctionnel;
  block: FBlock;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChange: (edit: (b: FBlock) => FBlock) => void;
  onAdd: (name: string, kind: PageKind) => void;
}) {
  const [as, setAs] = useState("");
  const [kind, setKind] = useState<PageKind>("ecran");
  const color = blockColor(doc, b);
  // Seuls les écrans ont un parcours de navigation.
  const screens = useMemo(() => b.pages.filter(isScreen), [b.pages]);
  const layout = useMemo(() => pageLayout(screens), [screens]);
  const nodes = useMemo<Node[]>(
    () =>
      screens.map((p) => ({
        id: p.id,
        type: "page",
        position: layout[p.id] ?? { x: 0, y: 0 },
        selected: p.id === selected,
        draggable: false,
        data: {
          page: p,
          doc,
          dim: !!as && !p.roles.includes(as),
          color,
          features: featuresOfPage(doc, p.id).length,
        } satisfies PageData,
      })),
    [screens, layout, selected, doc, as, color],
  );
  const edges = useMemo<Edge[]>(
    () =>
      screens.flatMap((p) =>
        p.links
          .filter((l) => screens.some((x) => x.id === l))
          .map((l) => ({
            id: `${p.id}>${l}`,
            source: p.id,
            target: l,
            markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
            // Retour en arrière (même colonne ou avant) : tracé en angles, plus lisible.
            ...((layout[l]?.x ?? 0) <= (layout[p.id]?.x ?? 0) ? { type: "smoothstep" } : {}),
            style:
              as && !(p.roles.includes(as) && screens.find((x) => x.id === l)?.roles.includes(as))
                ? { opacity: 0.25 }
                : undefined,
          })),
      ),
    [screens, as, layout],
  );
  const onConnect = (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    onChange((blk) => ({
      ...blk,
      pages: blk.pages.map((p) =>
        p.id === c.source && !p.links.includes(c.target!)
          ? { ...p, links: [...p.links, c.target!] }
          : p,
      ),
    }));
  };
  const onEdgesChange = (changes: EdgeChange[]) => {
    const removed = changes.filter((c) => c.type === "remove").map((c) => c.id.split(">"));
    if (!removed.length) return;
    onChange((blk) => ({
      ...blk,
      pages: blk.pages.map((p) => ({
        ...p,
        links: p.links.filter((l) => !removed.some(([s, t]) => s === p.id && t === l)),
      })),
    }));
  };
  // Liens vers d'autres blocs : affichés sous le parcours.
  const outside = screens.flatMap((p) =>
    p.links
      .filter((l) => !screens.some((x) => x.id === l))
      .map((l) => ({ from: p, to: l, block: blockOfPage(doc, l) })),
  );

  return (
    <>
      <div className="flex max-w-[680px] flex-wrap items-center gap-2">
        <div className="flex gap-1" role="group" aria-label="Type de la sous-catégorie">
          {PAGE_KINDS.map((k) => (
            <Chip key={k} on={kind === k} title={PAGE_KIND_META[k].hint} onClick={() => setKind(k)}>
              {PAGE_KIND_META[k].label}
            </Chip>
          ))}
        </div>
        <AddInput
          placeholder={PAGE_KIND_META[kind].placeholder}
          label="Ajouter"
          onAdd={(name) => onAdd(name, kind)}
          className="min-w-[280px] grow"
        />
      </div>
      {b.pages.length === 0 ? (
        <EmptyCard icon="file" title="Aucune sous-catégorie dans ce bloc">
          Rangez les fonctionnalités du bloc par écran (qui y accède, où l'on va ensuite, maquette
          cliquable générée par l'IA), ou par traitement back-end et ensemble de données, sans
          interface.
        </EmptyCard>
      ) : (
        <>
          {screens.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-caption text-tx3">Voir en tant que</span>
                <Chip on={!as} onClick={() => setAs("")}>
                  Tous les rôles
                </Chip>
                {doc.roles.map((r) => (
                  <Chip key={r.id} on={as === r.id} onClick={() => setAs(as === r.id ? "" : r.id)}>
                    {r.name}
                  </Chip>
                ))}
              </div>
              <Card className="archi-canvas h-[320px] overflow-hidden p-0">
                <ReactFlowProvider>
                  <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    nodeTypes={pageNodeTypes}
                    onConnect={onConnect}
                    onEdgesChange={onEdgesChange}
                    onNodeClick={(_, n) => onSelect(n.id)}
                    onPaneClick={() => onSelect(null)}
                    deleteKeyCode={["Delete", "Backspace"]}
                    nodesDraggable={false}
                    fitView
                    fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
                    minZoom={0.3}
                    maxZoom={1.5}
                    proOptions={{ hideAttribution: true }}
                  />
                </ReactFlowProvider>
              </Card>
              <p className="-mt-2 text-caption text-tx3">
                Parcours de navigation des écrans : tirez du bord droit d'un écran vers un autre
                pour ajouter un lien ; sélectionnez une flèche puis Suppr. pour le retirer.
              </p>
              {outside.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-caption text-tx3">
                  Vers d'autres blocs :
                  {outside.map((o) => (
                    <Chip
                      key={`${o.from.id}>${o.to}`}
                      color={o.block ? blockColor(doc, o.block) : undefined}
                    >
                      {o.from.name} → {pageName(doc, o.to)}
                    </Chip>
                  ))}
                </div>
              )}
            </>
          )}
          {PAGE_KINDS.map((k) => {
            const items = b.pages.filter((p) => p.kind === k);
            if (!items.length) return null;
            return (
              <section key={k} className="flex flex-col gap-2">
                <h3 className="flex items-center gap-1.5 text-body-sm font-semibold text-tx2">
                  <Icon name={PAGE_KIND_META[k].icon} size={13} className="text-tx3" />
                  {k === "ecran" ? "Écrans" : PAGE_KIND_META[k].label}
                  <span className="font-normal text-tx3">
                    {items.length} · {PAGE_KIND_META[k].hint}
                  </span>
                </h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-2.5">
                  {items.map((p) => (
                    <PageCard
                      key={p.id}
                      doc={doc}
                      page={p}
                      on={selected === p.id}
                      dim={!!as && isScreen(p) && !p.roles.includes(as)}
                      onClick={() => onSelect(p.id)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}
    </>
  );
}

function PageCard({
  doc,
  page: p,
  on,
  dim,
  onClick,
}: {
  doc: Fonctionnel;
  page: FPage;
  on: boolean;
  dim: boolean;
  onClick: () => void;
}) {
  const features = featuresOfPage(doc, p.id).length;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col gap-1.5 rounded-card border bg-panel px-3.5 py-3 text-left hover:border-line2",
        on ? "border-clay ring-2 ring-clay/25" : "border-line",
        dim && "opacity-45",
      )}
    >
      <span className="flex items-center gap-1.5 text-body-sm font-semibold text-tx">
        <Icon name={PAGE_KIND_META[p.kind].icon} size={13} className="text-tx3" />
        <span className="truncate">{p.name}</span>
        <span className="grow" />
        {!isScreen(p) ? (
          <Badge tone="muted">{PAGE_KIND_META[p.kind].label}</Badge>
        ) : p.maquette ? (
          <Badge tone="green" icon="eye">
            Maquette
          </Badge>
        ) : (
          <Badge tone="neutral">Sans maquette</Badge>
        )}
      </span>
      {p.description && (
        <span className="line-clamp-2 text-caption leading-[1.5] text-tx2">{p.description}</span>
      )}
      {isScreen(p) && p.roles.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {p.roles.map((r) => (
            <Chip key={r}>{roleName(doc, r)}</Chip>
          ))}
        </span>
      )}
      {p.links.length > 0 && (
        <span className="truncate text-caption text-tx3">
          → {p.links.map((l) => pageName(doc, l)).join(", ")}
        </span>
      )}
      <span className="text-caption text-tx3">
        {features
          ? `${features} fonctionnalité${features > 1 ? "s" : ""}`
          : "Aucune fonctionnalité"}
      </span>
    </button>
  );
}

function PageEditor({
  doc,
  block: b,
  page: p,
  designs,
  canGenerate,
  onChange,
  onKind,
  onRemove,
  onOpenFeature,
  onGenerate,
  onOpenMaquette,
}: {
  doc: Fonctionnel;
  block: FBlock;
  page: FPage;
  designs: DesignOption[];
  canGenerate: boolean;
  onChange: (next: FPage) => void;
  onKind: (kind: PageKind) => void;
  onRemove: () => void;
  onOpenFeature: (id: string) => void;
  onGenerate: () => void;
  onOpenMaquette: (artefact: string, screen?: string) => void;
}) {
  const screen = isScreen(p);
  const others = allPages(doc).filter(
    (x) => x.id !== p.id && isScreen(x) && !p.links.includes(x.id),
  );
  const incoming = incomingPages(doc, p.id);
  const features = featuresOfPage(doc, p.id);
  const maquette = p.maquette ? designs.find((d) => d.id === p.maquette) : null;
  // Écran dessiné dans la maquette de son bloc (sinon : ancienne maquette d'un seul écran).
  const inBlock = !!p.maquette && p.maquette === b.maquette;
  return (
    <Panel
      title={screen ? "Écran" : PAGE_KIND_META[p.kind].label}
      icon={PAGE_KIND_META[p.kind].icon}
    >
      <div className="flex flex-col gap-1.5">
        <Sub>Type</Sub>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type de la sous-catégorie">
          {PAGE_KINDS.map((k) => (
            <Chip
              key={k}
              on={p.kind === k}
              title={PAGE_KIND_META[k].hint}
              onClick={() => p.kind !== k && onKind(k)}
            >
              {PAGE_KIND_META[k].label}
            </Chip>
          ))}
        </div>
        {!screen && (
          <p className="text-caption text-tx3">
            Sans interface : ni rôles d'accès, ni navigation, ni maquette.
          </p>
        )}
      </div>
      <Field label="Nom" htmlFor="page-name">
        <Input
          id="page-name"
          size="md"
          value={p.name}
          onChange={(e) => onChange({ ...p, name: e.target.value })}
        />
      </Field>
      <Field
        label={screen ? "Ce qu'on y voit, ce qu'on y fait" : "Ce qu'il fait"}
        htmlFor="page-desc"
      >
        <Textarea
          id="page-desc"
          rows={3}
          value={p.description}
          onChange={(e) => onChange({ ...p, description: e.target.value })}
        />
      </Field>
      {screen && (
        <>
          <div className="flex flex-col gap-1.5">
            <Sub>Rôles qui y accèdent</Sub>
            {doc.roles.length === 0 ? (
              <p className="text-caption text-tx3">Aucun rôle défini (onglet Rôles et droits).</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {doc.roles.map((r) => (
                  <Chip
                    key={r.id}
                    on={p.roles.includes(r.id)}
                    onClick={() => onChange({ ...p, roles: toggle(p.roles, r.id) })}
                  >
                    {r.name}
                  </Chip>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Sub>Mène à</Sub>
            <div className="flex flex-wrap gap-1.5">
              {p.links.map((l) => (
                <Chip
                  key={l}
                  on
                  title="Cliquer pour retirer le lien"
                  onClick={() => onChange({ ...p, links: p.links.filter((x) => x !== l) })}
                >
                  {pageName(doc, l)} ×
                </Chip>
              ))}
            </div>
            <Select
              size="sm"
              value=""
              aria-label="Ajouter une page de destination"
              onChange={(e) =>
                e.target.value && onChange({ ...p, links: [...p.links, e.target.value] })
              }
            >
              <option value="">Ajouter une destination…</option>
              {doc.blocks.map((blk) => {
                const pages = others.filter((x) => blk.pages.includes(x));
                return pages.length ? (
                  <optgroup key={blk.id} label={blk.name}>
                    {pages.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
            </Select>
            {incoming.length > 0 && (
              <p className="text-caption text-tx3">
                On y arrive depuis : {incoming.map((x) => x.name).join(", ")}
              </p>
            )}
          </div>
        </>
      )}
      <div className="flex flex-col gap-1.5">
        <Sub>Fonctionnalités</Sub>
        {features.length === 0 && (
          <p className="text-caption text-tx3">Aucune : rattachez-en depuis une fonctionnalité.</p>
        )}
        {features.map((x) => (
          <button
            key={x.id}
            type="button"
            className="flex items-center gap-1.5 text-left text-body-sm text-tx2 hover:text-tx"
            onClick={() => onOpenFeature(x.id)}
          >
            <Badge tone={PRIORITY_META[x.priority].tone}>{PRIORITY_META[x.priority].short}</Badge>
            <span className="truncate">{x.title}</span>
          </button>
        ))}
      </div>
      {screen && (
        <div className="flex flex-col gap-2 rounded-control border border-line p-3">
          <Sub>Maquette</Sub>
          {p.maquette ? (
            <>
              <span className="flex items-center gap-1.5 text-body-sm text-tx">
                <Icon name="eye" size={13} className="text-green" />
                {inBlock ? "Dessiné dans la maquette du bloc" : (maquette?.name ?? p.maquette)}
              </span>
              {!inBlock && (
                <p className="text-caption leading-[1.5] text-tx3">
                  Maquette à part, faite pour cet écran seul. Demandez au chat de la reprendre dans
                  la maquette du bloc.
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  icon="eye"
                  onClick={() => onOpenMaquette(p.maquette!, inBlock ? p.id : undefined)}
                >
                  Ouvrir cet écran
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="sparkle"
                  disabled={!canGenerate}
                  title={
                    canGenerate
                      ? "L'IA redessine cet écran, sans toucher aux autres"
                      : "Enregistrez d'abord vos modifications"
                  }
                  onClick={onGenerate}
                >
                  Refaire cet écran
                </Button>
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => onChange({ ...p, maquette: null })}
                >
                  Détacher
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-caption leading-[1.5] text-tx3">
                {b.maquette
                  ? "L'IA ajoute cet écran à la maquette du bloc, une app HTML cliquable : ses boutons mènent aux écrans liés."
                  : "L'IA crée la maquette du bloc, une app HTML cliquable rangée dans les Artefacts, avec cet écran pour commencer ; les suivants s'y ajoutent."}
              </p>
              <Button
                size="sm"
                variant="primary"
                icon="sparkle"
                disabled={!canGenerate}
                title={canGenerate ? undefined : "Enregistrez d'abord vos modifications"}
                onClick={onGenerate}
              >
                {b.maquette ? "Ajouter cet écran à la maquette" : "Créer la maquette du bloc"}
              </Button>
              {designs.length > 0 && (
                <Select
                  size="sm"
                  value=""
                  aria-label="Associer un design existant"
                  onChange={(e) => e.target.value && onChange({ ...p, maquette: e.target.value })}
                >
                  <option value="">Ou associer un design existant…</option>
                  {designs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
            </>
          )}
        </div>
      )}
      <span className="mono text-caption text-tx3">
        {p.id} · {b.name}
      </span>
      <DeleteButton
        label={screen ? "Supprimer l'écran" : "Supprimer la sous-catégorie"}
        onConfirm={onRemove}
      />
    </Panel>
  );
}

/* ---------- Rôles et droits ---------- */

function RightsTab({
  doc,
  block: b,
  onChange,
  onOpen,
}: {
  doc: Fonctionnel;
  block: FBlock;
  onChange: (edit: (b: FBlock) => FBlock) => void;
  onOpen: (tab: Tab, s: Selected) => void;
}) {
  if (doc.roles.length === 0)
    return (
      <EmptyCard icon="user" title="Pas encore de rôles">
        Ajoutez d'abord les rôles du projet dans le panneau de droite (client, administrateur,
        opérateur…) : la matrice des droits et l'accès aux pages s'afficheront ici.
      </EmptyCard>
    );
  const head = (
    <tr>
      <th className="sticky left-0 bg-panel px-3 py-2 text-left text-caption font-semibold text-tx3" />
      {doc.roles.map((r) => (
        <th
          key={r.id}
          className="px-2 py-2 text-center text-caption font-semibold text-tx2"
          title={r.description}
        >
          {r.name}
        </th>
      ))}
    </tr>
  );
  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="flex flex-wrap items-center gap-2 text-body-sm font-semibold text-tx2">
          Droits sur les fonctionnalités
          <span className="font-normal text-tx3">
            cliquez une case : aucun → lecture → écriture
          </span>
          <span className="grow" />
          <Badge tone={ACCESS_META.lecture.tone}>L · lecture</Badge>
          <Badge tone={ACCESS_META.ecriture.tone}>É · écriture</Badge>
        </h3>
        {b.features.length === 0 ? (
          <p className="text-body-sm text-tx3">Aucune fonctionnalité dans ce bloc.</p>
        ) : (
          <Card className="overflow-x-auto p-0">
            <table className="w-full border-collapse">
              <thead className="border-b border-line">{head}</thead>
              <tbody>
                {b.features.map((x) => (
                  <tr key={x.id} className="border-b border-line last:border-0">
                    <td className="sticky left-0 bg-panel px-3 py-1.5">
                      <button
                        type="button"
                        className="flex max-w-[320px] items-center gap-1.5 text-left text-body-sm text-tx hover:text-clay"
                        onClick={() => onOpen("features", { kind: "feature", id: x.id })}
                      >
                        <Badge tone={PRIORITY_META[x.priority].tone}>
                          {PRIORITY_META[x.priority].short}
                        </Badge>
                        <span className="truncate">{x.title}</span>
                      </button>
                    </td>
                    {doc.roles.map((r) => {
                      const level = x.access[r.id];
                      return (
                        <td key={r.id} className="px-2 py-1.5 text-center">
                          <button
                            type="button"
                            aria-label={`${x.title} · ${r.name} : ${level ? ACCESS_META[level].label : "aucun accès"}`}
                            title={level ? ACCESS_META[level].label : "Aucun accès"}
                            onClick={() =>
                              onChange((blk) => ({
                                ...blk,
                                features: blk.features.map((f) =>
                                  f.id === x.id
                                    ? setAccess(f, r.id, nextAccess(f.access[r.id]))
                                    : f,
                                ),
                              }))
                            }
                            className={cn(
                              "h-7 w-12 rounded-control border text-caption font-semibold transition-colors",
                              level === "ecriture" && "border-green-line bg-green-d text-green",
                              level === "lecture" && "border-blue/30 bg-blue-d text-blue",
                              !level && "border-line text-tx3 hover:border-line2",
                            )}
                          >
                            {level ? ACCESS_META[level].short : "—"}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="flex items-center gap-2 text-body-sm font-semibold text-tx2">
          Accès aux pages
          <span className="font-normal text-tx3">pages visibles par chaque rôle</span>
        </h3>
        {!b.pages.some(isScreen) ? (
          <p className="text-body-sm text-tx3">Aucun écran dans ce bloc.</p>
        ) : (
          <Card className="overflow-x-auto p-0">
            <table className="w-full border-collapse">
              <thead className="border-b border-line">{head}</thead>
              <tbody>
                {b.pages.filter(isScreen).map((p) => (
                  <tr key={p.id} className="border-b border-line last:border-0">
                    <td className="sticky left-0 bg-panel px-3 py-1.5">
                      <button
                        type="button"
                        className="flex items-center gap-1.5 text-left text-body-sm text-tx hover:text-clay"
                        onClick={() => onOpen("pages", { kind: "page", id: p.id })}
                      >
                        <Icon name="file" size={12} className="text-tx3" />
                        {p.name}
                      </button>
                    </td>
                    {doc.roles.map((r) => {
                      const on = p.roles.includes(r.id);
                      return (
                        <td key={r.id} className="px-2 py-1.5 text-center">
                          <button
                            type="button"
                            aria-pressed={on}
                            aria-label={`${p.name} · ${r.name}`}
                            onClick={() =>
                              onChange((blk) => ({
                                ...blk,
                                pages: blk.pages.map((x) =>
                                  x.id === p.id ? { ...x, roles: toggle(x.roles, r.id) } : x,
                                ),
                              }))
                            }
                            className={cn(
                              "inline-flex h-7 w-12 items-center justify-center rounded-control border",
                              on
                                ? "border-clay/40 bg-clay-d text-clay"
                                : "border-line text-tx3 hover:border-line2",
                            )}
                          >
                            {on ? <Icon name="check" size={13} /> : "—"}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </section>
    </>
  );
}

/* ---------- Données ---------- */

function DataTab({
  doc,
  block: b,
  selected,
  onSelect,
  onAdd,
}: {
  doc: Fonctionnel;
  block: FBlock;
  selected: number | null;
  onSelect: (index: number) => void;
  onAdd: (name: string) => void;
}) {
  const flows = doc.flows.filter((f) => f.from === b.id || f.to === b.id);
  const name = (id: string) => doc.blocks.find((x) => x.id === id)?.name ?? id;
  return (
    <>
      <AddInput
        placeholder="Nouvelle entité (ex. Commande)"
        label="Entité"
        onAdd={(n) => !b.entities.some((e) => e.name.toLowerCase() === n.toLowerCase()) && onAdd(n)}
        className="max-w-[560px]"
      />
      {b.entities.length === 0 ? (
        <EmptyCard icon="layers" title="Aucune entité de données">
          Notez les objets que le bloc manipule (Commande, Client, Produit…) et leurs champs
          principaux : ils servent aux flux, aux maquettes et aux issues.
        </EmptyCard>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2.5">
          {b.entities.map((e, i) => (
            <button
              key={`${e.name}-${i}`}
              type="button"
              onClick={() => onSelect(i)}
              className={cn(
                "flex flex-col gap-1.5 rounded-card border bg-panel px-3.5 py-3 text-left hover:border-line2",
                selected === i ? "border-clay ring-2 ring-clay/25" : "border-line",
              )}
            >
              <span className="flex items-center gap-1.5 text-body-sm font-semibold text-tx">
                <Icon name="layers" size={13} className="text-tx3" />
                {e.name}
              </span>
              {e.description && <span className="text-caption text-tx2">{e.description}</span>}
              <span className="flex flex-wrap gap-1">
                {e.fields.length ? (
                  e.fields.map((f) => <Chip key={f}>{f}</Chip>)
                ) : (
                  <span className="text-caption text-tx3">Champs à préciser</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
      <section className="flex flex-col gap-2">
        <h3 className="text-body-sm font-semibold text-tx2">
          Flux du bloc <span className="font-normal text-tx3">(modifiables sur la carte)</span>
        </h3>
        {flows.length === 0 && (
          <p className="text-body-sm text-tx3">Aucun flux avec les autres blocs.</p>
        )}
        {flows.map((f, i) => {
          const out = f.from === b.id;
          const other = out ? f.to : f.from;
          const otherBlock = doc.blocks.find((x) => x.id === other);
          return (
            <Card key={i} className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
              <Badge tone={f.both ? "purple" : out ? "clay" : "blue"}>
                {f.both ? "↔ échange" : out ? "→ sortant" : "← entrant"}
              </Badge>
              <span className="flex items-center gap-1.5 text-body-sm font-medium text-tx">
                {otherBlock && (
                  <span
                    className="size-2 rounded-full"
                    style={{ background: blockColor(doc, otherBlock) }}
                  />
                )}
                {name(other)}
              </span>
              {f.label && <span className="text-body-sm text-tx2">{f.label}</span>}
              <span className="grow" />
              {f.data.map((d) => (
                <Chip key={d}>{d}</Chip>
              ))}
            </Card>
          );
        })}
      </section>
    </>
  );
}
