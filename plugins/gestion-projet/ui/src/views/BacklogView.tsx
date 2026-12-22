/**
 * Backlog : les éléments (user stories précises) qui détaillent les fonctionnalités de
 * l'architecture fonctionnelle, avant leur découpage en issues. Une fonctionnalité « Gérer les
 * comptes » se détaille en « Un admin doit avoir accès à la page Clients », qui se découpe en
 * issues « Création du rôle admin » et « Contrôle d'accès à la page ».
 *
 * Liste rangée par bloc › fonctionnalité (éléments libres à la fin), dans l'ordre du backlog
 * (↑ ↓) ; filtres (texte, statut, fonctionnalité) ; ajout rapide d'un élément dans chaque groupe ;
 * panneau de droite pour modifier l'élément choisi et le découper à la main (« Créer une issue »
 * préremplie, « Lier une issue existante ») ou avec l'IA. Brouillon local ; « Enregistrer »
 * commite `architecture/backlog.json` et `BACKLOG.md` sur la branche par défaut (`backlog_save`,
 * refus si le document a changé : `sha`). Route : `{ feature?, item? }`.
 * IA : « Rédiger avec l'IA » (`rediger-backlog`, contexte fonctionnel), « Affiner »
 * (`affiner-backlog`) et « Découper en issues » (`decouper-backlog`) sur les éléments cochés.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import { Badge, Button, Callout, Field, Icon, Input, Select, Textarea, cn } from "@cadence/ui";
import {
  ITEM_STATUSES,
  ITEM_STATUS_META,
  addItem,
  backlogContext,
  countByStatus,
  filterItems,
  groupItems,
  issueDraft,
  itemStatus,
  moveItem,
  prepareBacklog,
  removeItem,
  updateItem,
  type Backlog,
  type BacklogFeature,
  type BacklogFilters,
  type BacklogItem,
  type BacklogResponse,
  type ItemStatus,
} from "../backlog";
import { PRIORITIES, PRIORITY_META, featuresContext, type LinkedIssue } from "../fonctionnel";
import { issueStatuses, type Issue } from "../domain";
import { issueRoute } from "../issues";
import { statusColorOf } from "../categories";
import { EmptyCard, Loading, NoRepos, PageHeader, ToolError } from "../components";
import { useCategories } from "../useCategories";
import { useLiveRefresh } from "../useLiveRefresh";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";
import { RulesArea } from "./archi/Inspector";
import { IssueCreateDialog } from "./IssueCreateDialog";
import { NeedBadge } from "./fonctionnel/Need";

const notifyError = (e: unknown) =>
  void cadence.notify(isCadenceError(e) ? e.message : String(e), "error");

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/** Préférence gardée dans l'iframe : afficher les fonctionnalités sans élément. */
const ALL_FEATURES_KEY = "gestion-projet.backlog.toutes";

/** Préférence lue sans faire planter l'écran : l'iframe de Cadence peut refuser le stockage. */
function readAllFeatures(): boolean {
  try {
    return localStorage.getItem(ALL_FEATURES_KEY) !== "0";
  } catch {
    return true;
  }
}

export function BacklogView({ params }: { params: Record<string, string> }) {
  const { repos, repo, ready, error } = useSelection();
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const enabled = ready && repo !== null;
  const {
    data,
    error: loadError,
    loading,
  } = useTool<BacklogResponse>("backlog_get", { repo }, String(tick), enabled);
  useLiveRefresh(repo ? [repo] : [], reload);
  const loaded = data?.repo === repo ? data : null;
  const categories = useCategories(repo ? [repo] : [], enabled);

  const [base, setBase] = useState<Backlog | null>(null);
  const [draft, setDraft] = useState<Backlog | null>(null);
  const [sha, setSha] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const shaRef = useRef(sha);
  shaRef.current = sha;

  const [filters, setFilters] = useState<BacklogFilters>({
    query: "",
    status: "",
    feature: params.feature ?? "",
  });
  const [selected, setSelected] = useState<string | null>(params.item ?? null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [creating, setCreating] = useState<BacklogItem | null>(null);
  const [allFeatures, setAllFeatures] = useState(readAllFeatures);
  const toggleAll = (on: boolean) => {
    setAllFeatures(on);
    try {
      localStorage.setItem(ALL_FEATURES_KEY, on ? "1" : "0");
    } catch {
      // Stockage indisponible dans l'iframe de Cadence : le choix vaut pour cette visite.
    }
  };
  // Arrivée depuis l'architecture fonctionnelle (« Backlog » d'une fonctionnalité).
  useEffect(() => {
    if (params.feature !== undefined) setFilters((f) => ({ ...f, feature: params.feature! }));
    if (params.item) setSelected(params.item);
  }, [params.feature, params.item]);

  // Nouvelle lecture : le brouillon repart du dépôt, sauf modifications en cours.
  useEffect(() => {
    if (!loaded) return;
    if (dirtyRef.current && loaded.sha !== shaRef.current) {
      setStale(true);
      return;
    }
    if (dirtyRef.current) return;
    const doc = prepareBacklog(loaded.backlog);
    setBase(doc);
    setDraft(doc);
    setSha(loaded.sha);
    setStale(false);
  }, [loaded]);

  const discard = () => {
    const doc = prepareBacklog(loaded?.backlog);
    setBase(doc);
    setDraft(doc);
    setSha(loaded?.sha ?? null);
    setStale(false);
    setSaveError(null);
  };

  const save = async (doc: Backlog | null = draft, message?: string) => {
    if (!repo || !doc) return false;
    const empty = doc.items.find((x) => !x.title.trim());
    if (empty) {
      setSelected(empty.id);
      setSaveError("Un élément n'a pas de titre : écrivez-le ou supprimez l'élément.");
      return false;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const res = await cadence.call<{ sha: string; backlog: Backlog }>("backlog_save", {
        repo,
        sha,
        backlog: doc,
        ...(message ? { message } : {}),
      });
      const next = prepareBacklog(res.backlog);
      setBase(next);
      setDraft(next);
      setSha(res.sha);
      setStale(false);
      reload();
      return true;
    } catch (e) {
      setSaveError(isCadenceError(e) ? e.message : String(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const features = loaded?.features ?? [];
  const featureById = useMemo(() => new Map(features.map((f) => [f.id, f])), [features]);
  const roleName = (id: string) => loaded?.roles.find((r) => r.id === id)?.name ?? id;
  const issues = loaded?.issues ?? {};
  // L'IA et le découpage lisent le dépôt : ils ne partent que d'un backlog enregistré.
  const saved = !!loaded?.exists && !dirty;
  const needSave = dirty ? "Enregistrez d'abord vos modifications : l'IA lit le dépôt" : undefined;
  const ai = (action: string, context: unknown) =>
    void cadence.runAction(action, context).catch(notifyError);

  const items = draft?.items ?? [];
  const visible = filterItems(items, filters, issues);
  // Toutes les fonctionnalités (même sans élément), sauf pendant une recherche ou un filtre d'état.
  const showAll =
    allFeatures && !filters.query.trim() && !filters.status && filters.feature !== "libre";
  const groups = groupItems(
    visible,
    showAll && filters.feature ? features.filter((f) => f.id === filters.feature) : features,
    showAll,
  );
  // Fonctionnalité filtrée sans élément : son groupe vide, pour en ajouter.
  const lonely =
    filters.feature &&
    filters.feature !== "libre" &&
    !groups.some((g) => g.feature?.id === filters.feature)
      ? featureById.get(filters.feature)
      : undefined;
  if (lonely) groups.unshift({ feature: lonely, missing: null, items: [] });
  if (filters.feature === "libre" && !groups.some((g) => !g.feature && !g.missing))
    groups.push({ feature: null, missing: null, items: [] });
  const order = visible.map((x) => x.id);
  const counts = countByStatus(items, issues);
  const current = items.find((x) => x.id === selected) ?? null;
  const pickedIds = [...picked].filter((id) => items.some((x) => x.id === id));

  const add = (title: string, feature: BacklogFeature | null) => {
    if (!draft || !title.trim()) return;
    const { backlog, item } = addItem(draft, title, feature);
    setDraft(backlog);
    setSelected(item.id);
  };
  const patch = (id: string, p: Partial<BacklogItem>) =>
    draft && setDraft(updateItem(draft, id, p));

  /** Issue créée depuis un élément : liée tout de suite (le brouillon est enregistré avec). */
  const onIssueCreated = async (item: BacklogItem, issue: Issue) => {
    setCreating(null);
    if (!draft) return;
    const next = updateItem(draft, item.id, {
      issues: [...new Set([...(item.issues ?? []), issue.number])].sort((p, q) => p - q),
    });
    setDraft(next);
    if (await save(next, `issue #${issue.number} pour « ${item.title} »`))
      void cadence.notify(`Issue #${issue.number} créée et liée à l'élément.`, "success");
  };

  let body: ReactNode;
  if (error) body = <ToolError message={error.message} />;
  else if (repos && repos.length === 0) body = <NoRepos />;
  else if (!repo)
    body = (
      <EmptyCard icon="file" title="Choisissez un dépôt">
        Le backlog est propre à chaque dépôt : sélectionnez-en un dans le sélecteur de la barre du
        plugin.
      </EmptyCard>
    );
  else if (loadError && !loaded) body = <ToolError message={loadError.message} />;
  else if (!loaded || !draft) body = loading ? <Loading label="Lecture du backlog…" /> : null;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        icon="file"
        title="Backlog"
        subtitle={
          loaded && (
            <span className="mono text-caption text-tx3">
              {repo} · {loaded.branch} · {loaded.path}
            </span>
          )
        }
      >
        {dirty && <Badge tone="amber">Modifications non enregistrées</Badge>}
        {draft && (
          <Button
            size="sm"
            variant="ghost"
            icon="sparkle"
            disabled={!!needSave || features.length === 0}
            title={
              needSave ??
              (features.length === 0
                ? "Décrivez d'abord des fonctionnalités dans l'Architecture fonctionnelle"
                : filters.feature && filters.feature !== "libre"
                  ? "L'IA propose les éléments de cette fonctionnalité ; vous validez avant l'enregistrement"
                  : "L'IA propose les éléments du backlog depuis les fonctionnalités ; vous validez avant l'enregistrement")
            }
            onClick={() =>
              repo &&
              ai(
                "rediger-backlog",
                featuresContext(
                  repo,
                  null,
                  filters.feature && filters.feature !== "libre" ? [filters.feature] : [],
                ),
              )
            }
          >
            Rédiger avec l'IA
          </Button>
        )}
        {dirty && (
          <Button size="sm" variant="quiet" onClick={discard}>
            Annuler les modifications
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          icon="check"
          disabled={!dirty || !draft || saving}
          onClick={() => void save()}
        >
          {saving ? "Enregistrement…" : "Enregistrer"}
        </Button>
        {loaded?.exists && (
          <Button
            size="sm"
            variant="ghost"
            icon="github"
            iconOnly
            aria-label="Voir BACKLOG.md sur GitHub"
            title="Voir BACKLOG.md sur GitHub"
            onClick={() => void cadence.openExternal(loaded.url)}
          />
        )}
        <Button
          size="sm"
          variant="ghost"
          icon="refresh"
          iconOnly
          aria-label="Rafraîchir"
          onClick={reload}
          disabled={!repo}
        />
      </PageHeader>
      {(stale || saveError) && (
        <div className="flex flex-col gap-2 border-b border-line px-5 py-2.5">
          {stale && (
            <Callout tone="warning">
              Le backlog a été modifié dans le dépôt (par un coéquipier ou une IA) pendant que vous
              le modifiiez.{" "}
              <button type="button" className="font-semibold underline" onClick={discard}>
                Recharger la version du dépôt
              </button>{" "}
              (vos modifications sont perdues).
            </Callout>
          )}
          {saveError && <Callout tone="danger">{saveError}</Callout>}
        </div>
      )}
      {body ? (
        <div className="p-5">{body}</div>
      ) : (
        loaded &&
        draft && (
          <div className="flex min-h-0 grow max-[820px]:flex-col">
            <div className="flex min-w-0 grow flex-col">
              <Toolbar
                allFeatures={allFeatures}
                onAllFeatures={toggleAll}
                filters={filters}
                setFilters={setFilters}
                features={features}
                counts={counts}
                total={items.length}
              />
              {pickedIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-b border-blue-line bg-blue-d px-5 py-2">
                  <Icon name="sparkle" size={14} className="text-blue" />
                  <span className="text-body-sm text-tx">
                    {plural(pickedIds.length, "élément sélectionné", "éléments sélectionnés")}
                  </span>
                  <div className="grow" />
                  <Button size="xs" variant="quiet" onClick={() => setPicked(new Set())}>
                    Désélectionner
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    icon="sparkle"
                    disabled={!saved}
                    title={needSave ?? "L'IA complète critères, cas limites et questions ouvertes"}
                    onClick={() => repo && ai("affiner-backlog", backlogContext(repo, pickedIds))}
                  >
                    Affiner avec l'IA
                  </Button>
                  <Button
                    size="xs"
                    variant="primary"
                    icon="sparkle"
                    disabled={!saved}
                    title={
                      needSave ??
                      "L'IA propose les issues de chaque élément (estimées) ; elle les crée et les lie après votre accord"
                    }
                    onClick={() => repo && ai("decouper-backlog", backlogContext(repo, pickedIds))}
                  >
                    Découper en issues avec l'IA
                  </Button>
                </div>
              )}
              <div className="min-h-0 grow overflow-y-auto px-5 py-4">
                {items.length === 0 &&
                !lonely &&
                filters.feature !== "libre" &&
                (!showAll || features.length === 0) ? (
                  <Empty
                    hasFeatures={features.length > 0}
                    canAi={!needSave}
                    onAdd={(title) => add(title, null)}
                    onAi={() => repo && ai("rediger-backlog", featuresContext(repo, null, []))}
                  />
                ) : groups.length === 0 ? (
                  <p className="text-body-sm text-tx3">Aucun élément ne correspond aux filtres.</p>
                ) : (
                  <div className="flex flex-col gap-3">
                    {groups.map((g, gi) => (
                      <div key={g.feature?.id ?? g.missing ?? "libre"} className="contents">
                        {g.feature && g.feature.block !== groups[gi - 1]?.feature?.block && (
                          <BlockHeading
                            name={g.feature.block_name}
                            first={gi === 0}
                            canAi={!needSave}
                            onAi={() =>
                              repo &&
                              ai("rediger-backlog", featuresContext(repo, g.feature!.block, []))
                            }
                          />
                        )}
                        <Group
                          feature={g.feature}
                          story={g.feature ? featureStory(g.feature, roleName) : ""}
                          missing={g.missing}
                          count={g.feature ? (loaded.by_feature[g.feature.id] ?? 0) : null}
                          onAdd={(title) => add(title, g.feature)}
                          onOpenFeature={
                            g.feature ? () => void cadence.navigate("fonctionnel") : undefined
                          }
                        >
                          {g.items.map((x) => (
                            <ItemRow
                              key={x.id}
                              repo={loaded.repo}
                              item={x}
                              status={itemStatus(x, issues)}
                              issues={issues}
                              roleName={roleName}
                              active={x.id === selected}
                              picked={picked.has(x.id)}
                              canUp={order.indexOf(x.id) > 0}
                              canDown={order.indexOf(x.id) < order.length - 1}
                              onSelect={() => setSelected(x.id)}
                              onPick={() =>
                                setPicked((s) => {
                                  const next = new Set(s);
                                  if (!next.delete(x.id)) next.add(x.id);
                                  return next;
                                })
                              }
                              onMove={(delta) => setDraft(moveItem(draft, x.id, delta, order))}
                            />
                          ))}
                        </Group>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <aside className="flex w-[400px] shrink-0 flex-col overflow-y-auto border-l border-line bg-panel max-[820px]:w-full max-[820px]:border-t max-[820px]:border-l-0">
              {current ? (
                <ItemEditor
                  key={current.id}
                  repo={loaded.repo}
                  item={current}
                  status={itemStatus(current, issues)}
                  features={features}
                  roles={loaded.roles}
                  issues={issues}
                  saved={saved}
                  needSave={needSave}
                  onChange={(p) => patch(current.id, p)}
                  onRemove={() => {
                    setDraft(removeItem(draft, current.id));
                    setSelected(null);
                  }}
                  onCreateIssue={() => setCreating(current)}
                  onAi={(action) => repo && ai(action, backlogContext(repo, [current.id]))}
                  onClose={() => setSelected(null)}
                />
              ) : (
                <Help counts={counts} />
              )}
            </aside>
          </div>
        )
      )}
      {creating && repo && (
        <IssueCreateDialog
          title="Nouvelle issue pour l'élément"
          repos={[repo]}
          initialRepo={repo}
          domains={categories.domains}
          {...(() => {
            const d = issueDraft(
              creating,
              creating.feature ? (featureById.get(creating.feature) ?? null) : null,
              roleName,
            );
            return { initialTitle: d.title, initialBody: d.body };
          })()}
          onClose={() => setCreating(null)}
          onCreated={(issue) => void onIssueCreated(creating, issue)}
        />
      )}
    </div>
  );
}

/* ---------- Barre de filtres ---------- */

function Toolbar({
  allFeatures,
  onAllFeatures,
  filters,
  setFilters,
  features,
  counts,
  total,
}: {
  allFeatures: boolean;
  onAllFeatures: (on: boolean) => void;
  filters: BacklogFilters;
  setFilters: (f: BacklogFilters) => void;
  features: BacklogFeature[];
  counts: Record<ItemStatus, number>;
  total: number;
}) {
  const blocks = [...new Map(features.map((f) => [f.block, f.block_name])).entries()];
  return (
    <div className="flex flex-col gap-2 border-b border-line px-5 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          size="md"
          className="w-[240px]"
          placeholder="Rechercher (texte, critère, #issue)…"
          aria-label="Rechercher dans le backlog"
          value={filters.query}
          onChange={(e) => setFilters({ ...filters, query: e.target.value })}
        />
        <Select
          size="sm"
          aria-label="Fonctionnalité"
          className="max-w-[300px]"
          value={filters.feature}
          onChange={(e) => setFilters({ ...filters, feature: e.target.value })}
        >
          <option value="">Toutes les fonctionnalités</option>
          <option value="libre">Sans fonctionnalité (éléments libres)</option>
          {blocks.map(([id, name]) => (
            <optgroup key={id} label={name}>
              {features
                .filter((f) => f.block === id)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
            </optgroup>
          ))}
        </Select>
        <label
          className="flex cursor-pointer items-center gap-1.5 text-caption text-tx2"
          title="Afficher aussi les fonctionnalités qui n'ont pas encore d'élément (masquées pendant une recherche ou un filtre d'état)"
        >
          <input
            type="checkbox"
            checked={allFeatures}
            onChange={(e) => onAllFeatures(e.target.checked)}
          />
          Toutes les fonctionnalités
        </label>
        <div className="grow" />
        <span className="text-caption text-tx3">{plural(total, "élément")}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusChip
          label="Tous"
          active={filters.status === ""}
          onClick={() => setFilters({ ...filters, status: "" })}
        />
        {ITEM_STATUSES.map((s) => (
          <StatusChip
            key={s}
            label={ITEM_STATUS_META[s].label}
            count={counts[s]}
            color={ITEM_STATUS_META[s].color}
            title={ITEM_STATUS_META[s].hint}
            active={filters.status === s}
            onClick={() => setFilters({ ...filters, status: filters.status === s ? "" : s })}
          />
        ))}
      </div>
    </div>
  );
}

function StatusChip({
  label,
  count,
  color,
  title,
  active,
  onClick,
}: {
  label: string;
  count?: number;
  color?: string;
  title?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-caption transition-colors",
        active
          ? "border-clay-line bg-clay-d text-tx"
          : "border-line text-tx2 hover:border-line2 hover:text-tx",
      )}
    >
      {color && <span className="size-2 rounded-full" style={{ background: color }} />}
      {label}
      {count !== undefined && <span className="mono text-tiny text-tx3">{count}</span>}
    </button>
  );
}

/* ---------- Liste ---------- */

function Group({
  feature,
  story,
  missing,
  count,
  onAdd,
  onOpenFeature,
  children,
}: {
  feature: BacklogFeature | null;
  /** User story de la fonctionnalité, en une ligne. */
  story: string;
  missing: string | null;
  count: number | null;
  onAdd: (title: string) => void;
  onOpenFeature?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-card border border-line bg-panel">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-p2 px-3.5 py-2">
        {feature ? (
          <>
            <button
              type="button"
              className="min-w-0 truncate text-body-sm font-semibold text-tx hover:text-clay"
              title="Ouvrir l'architecture fonctionnelle"
              onClick={onOpenFeature}
            >
              {feature.title}
            </button>
            <Badge tone={PRIORITY_META[feature.priority].tone}>
              {PRIORITY_META[feature.priority].short}
            </Badge>
            <NeedBadge need={feature.need} note={feature.need_note} />
          </>
        ) : missing ? (
          <span className="text-body-sm text-amber">
            Fonctionnalité introuvable : <span className="mono">{missing}</span>
          </span>
        ) : (
          <span className="text-body-sm font-semibold text-tx">
            Sans fonctionnalité{" "}
            <span className="font-normal text-tx3">— socle, dette technique, hors maquette</span>
          </span>
        )}
        <div className="grow" />
        {count !== null && (
          <span className={cn("text-caption", count ? "text-tx3" : "text-amber")}>
            {count ? plural(count, "élément") : "aucun élément"}
          </span>
        )}
        {story && (
          <p className="w-full truncate text-caption text-tx3" title={story}>
            {story}
          </p>
        )}
      </header>
      <div className="flex flex-col">{children}</div>
      {!missing && <QuickAdd onAdd={onAdd} />}
    </section>
  );
}

function QuickAdd({ onAdd }: { onAdd: (title: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="flex items-center gap-2 border-t border-line px-3.5 py-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        onAdd(text);
        setText("");
      }}
    >
      <Icon name="plus" size={13} className="text-tx3" />
      <input
        className="h-8 min-w-0 grow bg-transparent text-body-sm text-tx outline-none placeholder:text-tx3"
        placeholder="Ajouter un élément… (Entrée)"
        aria-label="Nouvel élément"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {text.trim() && (
        <Button size="xs" variant="ghost" type="submit">
          Ajouter
        </Button>
      )}
    </form>
  );
}

function StatusBadge({ status }: { status: ItemStatus }) {
  const m = ITEM_STATUS_META[status];
  return (
    <span
      title={m.hint}
      className="inline-flex h-[20px] items-center gap-1 rounded-control border border-line bg-p2 px-1.5 text-tiny text-tx2"
    >
      <span className="size-2 rounded-full" style={{ background: m.color }} />
      {m.label}
    </span>
  );
}

function IssueChip({ repo, n, issue }: { repo: string; n: number; issue?: LinkedIssue }) {
  const status = issue ? (issue.state === "closed" ? "done" : issue.status) : null;
  return (
    <button
      type="button"
      title={issue ? `#${n} ${issue.title} (${issueStatuses[status!].label})` : `#${n}`}
      onClick={(e) => {
        e.stopPropagation();
        void cadence.navigate("issue", issueRoute({ repo, number: n }, "backlog"));
      }}
      className={cn(
        "mono inline-flex h-[20px] items-center gap-1 rounded-control border border-line px-1.5 text-tiny hover:border-line2",
        status === "done" ? "text-tx3 line-through" : "text-tx2",
      )}
    >
      {status && (
        <span className="size-1.5 rounded-full" style={{ background: statusColorOf(status) }} />
      )}
      #{n}
    </button>
  );
}

function ItemRow({
  repo,
  item,
  status,
  issues,
  roleName,
  active,
  picked,
  canUp,
  canDown,
  onSelect,
  onPick,
  onMove,
}: {
  repo: string;
  item: BacklogItem;
  status: ItemStatus;
  issues: Record<string, LinkedIssue>;
  roleName: (id: string) => string;
  active: boolean;
  picked: boolean;
  canUp: boolean;
  canDown: boolean;
  onSelect: () => void;
  onPick: () => void;
  onMove: (delta: -1 | 1) => void;
}) {
  return (
    <div
      className={cn(
        "group flex items-start gap-2.5 border-line px-3.5 py-2.5 not-first:border-t",
        active ? "bg-clay-d" : "hover:bg-p2",
      )}
    >
      <input
        type="checkbox"
        className="mt-1"
        checked={picked}
        onChange={onPick}
        aria-label={`Sélectionner « ${item.title} » pour l'IA`}
      />
      {/* Toute la ligne choisit l'élément ; le titre est le bouton (clavier), les puces d'issues
          ouvrent l'issue. */}
      <div className="flex min-w-0 grow cursor-pointer flex-col gap-1.5" onClick={onSelect}>
        <button type="button" className="text-left text-body-sm leading-[1.45] text-tx">
          {item.title || <span className="text-tx3 italic">Sans titre</span>}
        </button>
        <span className="flex flex-wrap items-center gap-1.5 text-tiny text-tx3">
          <StatusBadge status={status} />
          <Badge tone={PRIORITY_META[item.priority].tone}>
            {PRIORITY_META[item.priority].short}
          </Badge>
          {item.role && <span>{roleName(item.role)}</span>}
          {(item.criteria?.length ?? 0) > 0 && (
            <span>{plural(item.criteria!.length, "critère")}</span>
          )}
          {(item.issues ?? []).map((n) => (
            <IssueChip key={n} repo={repo} n={n} issue={issues[String(n)]} />
          ))}
        </span>
      </div>
      <div className="flex shrink-0 flex-col opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <button
          type="button"
          disabled={!canUp}
          onClick={() => onMove(-1)}
          aria-label="Monter dans le backlog"
          title="Monter (plus prioritaire)"
          className="flex h-5 w-6 items-center justify-center rounded-control text-tx3 hover:bg-p4 hover:text-tx disabled:opacity-30"
        >
          <Icon name="chevronDown" size={12} className="rotate-180" />
        </button>
        <button
          type="button"
          disabled={!canDown}
          onClick={() => onMove(1)}
          aria-label="Descendre dans le backlog"
          title="Descendre (moins prioritaire)"
          className="flex h-5 w-6 items-center justify-center rounded-control text-tx3 hover:bg-p4 hover:text-tx disabled:opacity-30"
        >
          <Icon name="chevronDown" size={12} />
        </button>
      </div>
    </div>
  );
}

/* ---------- Panneau de l'élément ---------- */

function ItemEditor({
  repo,
  item,
  status,
  features,
  roles,
  issues,
  saved,
  needSave,
  onChange,
  onRemove,
  onCreateIssue,
  onAi,
  onClose,
}: {
  repo: string;
  item: BacklogItem;
  status: ItemStatus;
  features: BacklogFeature[];
  roles: { id: string; name: string }[];
  issues: Record<string, LinkedIssue>;
  saved: boolean;
  needSave?: string;
  onChange: (p: Partial<BacklogItem>) => void;
  onRemove: () => void;
  onCreateIssue: () => void;
  onAi: (action: "affiner-backlog" | "decouper-backlog") => void;
  onClose: () => void;
}) {
  const [link, setLink] = useState("");
  const feature = features.find((f) => f.id === item.feature) ?? null;
  const blocks = [...new Map(features.map((f) => [f.block, f.block_name])).entries()];
  const linked = item.issues ?? [];
  const addLink = () => {
    const n = Number(link.replace(/^#/, "").trim());
    if (!Number.isInteger(n) || n <= 0) return;
    onChange({ issues: [...new Set([...linked, n])].sort((p, q) => p - q) });
    setLink("");
  };
  return (
    <div className="flex flex-col gap-4 px-4 py-3.5">
      <div className="flex items-center gap-2">
        <Icon name="file" size={14} className="text-clay" />
        <span className="text-body-sm font-semibold">Élément du backlog</span>
        <span className="mono truncate text-tiny text-tx3">{item.id}</span>
        <div className="grow" />
        <Button
          size="xs"
          variant="quiet"
          icon="close"
          iconOnly
          aria-label="Fermer"
          onClick={onClose}
        />
      </div>
      <Field label="Exigence" htmlFor="bl-title" hint="une phrase précise, testable">
        <Textarea
          id="bl-title"
          rows={2}
          value={item.title}
          autoFocus={!item.title}
          placeholder="Un admin doit avoir accès à la page Clients"
          onChange={(e) => onChange({ title: e.target.value.replace(/\n/g, " ") })}
        />
      </Field>
      <Field label="Fonctionnalité" htmlFor="bl-feature">
        <Select
          id="bl-feature"
          value={item.feature ?? ""}
          onChange={(e) => {
            const f = features.find((x) => x.id === e.target.value) ?? null;
            onChange({ feature: f?.id ?? null, ...(f && !item.role ? { role: f.role } : {}) });
          }}
        >
          <option value="">Aucune (élément libre)</option>
          {blocks.map(([id, name]) => (
            <optgroup key={id} label={name}>
              {features
                .filter((f) => f.block === id)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
            </optgroup>
          ))}
        </Select>
      </Field>
      {feature && (feature.want || feature.criteria.length > 0) && (
        <div className="rounded-field border border-line bg-p2 px-3 py-2 text-caption leading-[1.5] text-tx3">
          {feature.want && (
            <p>
              {feature.role
                ? `En tant que ${roles.find((r) => r.id === feature.role)?.name ?? feature.role}, `
                : ""}
              je veux {feature.want}
              {feature.benefit ? ` afin de ${feature.benefit}` : ""}.
            </p>
          )}
          {feature.criteria.length > 0 && (
            <p className="mt-1">Critères de la fonctionnalité : {feature.criteria.join(" · ")}</p>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Rôle" htmlFor="bl-role">
          <Select
            id="bl-role"
            size="sm"
            value={item.role ?? ""}
            onChange={(e) => onChange({ role: e.target.value || null })}
          >
            <option value="">—</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Priorité" htmlFor="bl-priority">
          <Select
            id="bl-priority"
            size="sm"
            value={item.priority}
            onChange={(e) => onChange({ priority: e.target.value as BacklogItem["priority"] })}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_META[p].short} · {PRIORITY_META[p].label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-small font-medium text-tx2">État</span>
        {linked.length === 0 ? (
          <div
            role="radiogroup"
            aria-label="État"
            className="grid grid-cols-2 gap-0.5 rounded-control border border-line bg-p2 p-0.5"
          >
            {(["a-affiner", "pret"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={item.state === s}
                title={ITEM_STATUS_META[s].hint}
                onClick={() => onChange({ state: s })}
                className={
                  item.state === s
                    ? "rounded-[5px] bg-panel py-1 text-caption font-semibold text-tx shadow-sm"
                    : "rounded-[5px] py-1 text-caption text-tx3 hover:text-tx"
                }
              >
                {ITEM_STATUS_META[s].label}
              </button>
            ))}
          </div>
        ) : (
          <span className="flex items-center gap-2 text-caption text-tx3">
            <StatusBadge status={status} /> déduit de ses issues
          </span>
        )}
      </div>
      <Field
        label="Précisions"
        htmlFor="bl-details"
        hint="markdown : règles, cas limites, questions ouvertes"
      >
        <Textarea
          id="bl-details"
          rows={4}
          value={item.details ?? ""}
          onChange={(e) => onChange({ details: e.target.value })}
        />
      </Field>
      <Field label="Critères d'acceptation" htmlFor="bl-criteria" hint="un par ligne">
        <RulesArea
          id="bl-criteria"
          rows={4}
          value={item.criteria ?? []}
          onChange={(criteria) => onChange({ criteria })}
          placeholder={
            "Un commercial voit la page en lecture seule.\nUn client reçoit une erreur 403."
          }
        />
      </Field>

      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <span className="text-small font-medium text-tx2">Découpage en issues</span>
          <span className="mono text-tiny text-tx3">{linked.length}</span>
        </div>
        {linked.length === 0 && (
          <p className="text-caption leading-[1.5] text-tx3">
            Aucune issue : créez-les une par une, liez une issue existante, ou laissez l'IA proposer
            le découpage.
          </p>
        )}
        {linked.map((n) => {
          const i = issues[String(n)];
          const s = i ? (i.state === "closed" ? "done" : i.status) : null;
          return (
            <div
              key={n}
              className="flex items-center gap-2 rounded-field border border-line bg-p2 px-2.5 py-1.5"
            >
              {s && (
                <span
                  className="size-2 shrink-0 rounded-[2px]"
                  style={{ background: statusColorOf(s) }}
                />
              )}
              <button
                type="button"
                className="min-w-0 grow truncate text-left text-body-sm text-tx2 hover:text-clay"
                onClick={() =>
                  void cadence.navigate("issue", issueRoute({ repo, number: n }, "backlog"))
                }
              >
                <span className="mono text-tiny text-tx3">#{n}</span>{" "}
                {i?.title ?? "issue pas encore relue"}
              </button>
              {s && <span className="shrink-0 text-tiny text-tx3">{issueStatuses[s].label}</span>}
              <button
                type="button"
                aria-label={`Détacher #${n}`}
                title="Détacher de l'élément (l'issue reste sur GitHub)"
                className="flex h-5 w-5 items-center justify-center rounded-control text-tx3 hover:bg-p4 hover:text-tx"
                onClick={() => onChange({ issues: linked.filter((m) => m !== n) })}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon="plus"
            disabled={!item.title.trim()}
            title="Nouvelle issue préremplie avec l'élément, liée dès sa création"
            onClick={onCreateIssue}
          >
            Créer une issue
          </Button>
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              addLink();
            }}
          >
            <Input
              size="sm"
              mono
              className="w-[72px]"
              placeholder="#12"
              aria-label="Numéro d'une issue existante"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
            <Button size="sm" variant="ghost" type="submit" disabled={!link.trim()}>
              Lier
            </Button>
          </form>
        </div>
      </section>

      <section className="flex flex-col gap-2 border-t border-line pt-3">
        <span className="text-small font-medium text-tx2">Avec l'IA</span>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            icon="sparkle"
            disabled={!saved}
            title={
              needSave ?? "L'IA complète critères, cas limites et questions ouvertes ; vous validez"
            }
            onClick={() => onAi("affiner-backlog")}
          >
            Affiner
          </Button>
          <Button
            size="sm"
            icon="sparkle"
            disabled={!saved}
            title={
              needSave ??
              "L'IA propose les issues (estimées) ; elle les crée et les lie après votre accord"
            }
            onClick={() => onAi("decouper-backlog")}
          >
            Découper en issues
          </Button>
        </div>
        {!saved && (
          <p className="text-caption text-tx3">{needSave ?? "Enregistrez d'abord le backlog."}</p>
        )}
      </section>

      <div className="flex border-t border-line pt-3">
        <Button size="sm" variant="ghost" onClick={onRemove}>
          Supprimer l'élément
        </Button>
      </div>
    </div>
  );
}

/* ---------- Vides et aide ---------- */

function Empty({
  hasFeatures,
  canAi,
  onAdd,
  onAi,
}: {
  hasFeatures: boolean;
  canAi: boolean;
  onAdd: (title: string) => void;
  onAi: () => void;
}) {
  const [text, setText] = useState("");
  return (
    <EmptyCard icon="file" title="Backlog vide">
      <span className="max-w-[520px] text-body-sm leading-[1.6] text-tx3">
        Le backlog détaille les fonctionnalités de l'architecture fonctionnelle en exigences
        précises (« Un admin doit avoir accès à la page Clients »), que l'on découpe ensuite en
        issues. Choisissez une fonctionnalité dans le filtre pour y ajouter des éléments, écrivez un
        élément libre ci-dessous, ou laissez l'IA proposer le backlog.
      </span>
      <form
        className="mt-3 flex w-full max-w-[520px] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onAdd(text);
          setText("");
        }}
      >
        <Input
          size="md"
          className="grow"
          placeholder="Nouvel élément libre…"
          aria-label="Nouvel élément libre"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button size="sm" variant="secondary" type="submit" disabled={!text.trim()}>
          Ajouter
        </Button>
      </form>
      {hasFeatures && (
        <Button size="sm" icon="sparkle" className="mt-2" disabled={!canAi} onClick={onAi}>
          Rédiger le backlog avec l'IA
        </Button>
      )}
    </EmptyCard>
  );
}

function Help({ counts }: { counts: Record<ItemStatus, number> }) {
  return (
    <div className="flex flex-col gap-3 px-4 py-3.5">
      <div className="flex items-center gap-2">
        <Icon name="file" size={14} className="text-clay" />
        <span className="text-body-sm font-semibold">Backlog</span>
      </div>
      <ul className="flex list-disc flex-col gap-1.5 pl-4 text-caption leading-[1.5] text-tx3">
        <li>
          Un élément détaille une fonctionnalité en exigence précise et testable : « Un admin doit
          avoir accès à la page Clients ».
        </li>
        <li>
          Il se découpe en une ou plusieurs issues (« Création du rôle admin », « Contrôle d'accès à
          la page ») : à la main avec « Créer une issue », ou avec l'IA.
        </li>
        <li>
          Statut : « À affiner » puis « Prêt » à la main ; ensuite déduit des issues (découpé, en
          cours, fait).
        </li>
        <li>↑ ↓ au survol d'un élément : son rang dans le backlog.</li>
        <li>Cochez des éléments pour les affiner ou les découper avec l'IA.</li>
      </ul>
      <div className="flex flex-col gap-1">
        {ITEM_STATUSES.map((s) => (
          <div key={s} className="flex items-center gap-2 text-caption">
            <span
              className="size-2 rounded-full"
              style={{ background: ITEM_STATUS_META[s].color }}
            />
            <span className="text-tx2">{ITEM_STATUS_META[s].label}</span>
            <span className="text-tx3">{ITEM_STATUS_META[s].hint}</span>
            <span className="mono ml-auto text-tiny text-tx3">{counts[s]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Story d'une fonctionnalité en une ligne (« En tant que …, je veux … afin de … »). */
function featureStory(f: BacklogFeature, roleName: (id: string) => string): string {
  if (!f.want) return "";
  const who = f.role ? `En tant que ${roleName(f.role)}, je veux` : "Je veux";
  return `${who} ${f.want}${f.benefit ? ` afin de ${f.benefit}` : ""}.`;
}

/** Nom d'un bloc de l'architecture fonctionnelle, au-dessus de ses fonctionnalités. */
function BlockHeading({
  name,
  first,
  canAi,
  onAi,
}: {
  name: string;
  first: boolean;
  canAi: boolean;
  onAi: () => void;
}) {
  return (
    <div className={cn("flex items-center gap-2", !first && "mt-3")}>
      <h2 className="text-caption font-semibold tracking-[0.06em] text-tx2 uppercase">{name}</h2>
      <div className="h-px grow bg-line" />
      <Button
        size="xs"
        variant="ghost"
        icon="sparkle"
        disabled={!canAi}
        title={
          canAi
            ? "L'IA propose les éléments des fonctionnalités de ce bloc ; vous validez"
            : "Enregistrez d'abord vos modifications : l'IA lit le dépôt"
        }
        onClick={onAi}
      >
        Rédiger avec l'IA
      </Button>
    </div>
  );
}
