/**
 * Panneau de droite pour les schémas : groupes d'une carte, et propriétés d'un groupe, d'une
 * route, d'une table (colonnes, clés), d'une classe ou d'un écran ; nature, détails et
 * dépendances précises d'un lien.
 */
import { Button, Field, Icon, Input, Select, Textarea, cn } from "@cadence/ui";
import type { ArchiService, ArchiStatus, Architecture } from "../../domain";
import { archiId } from "../../archi";
import {
  LINK_KINDS,
  METHODS,
  STATUS_META,
  freeName,
  groupNoun,
  groupViews,
  linkWires,
  methodColor,
  removeGroup,
  renameTable,
  routeKey,
  routesInReach,
  setService,
  tablesInReach,
  updateRoute,
  type Focus,
} from "../../archiSchemas";
import type { Selection } from "./Canvas";
import { RulesArea } from "./Inspector";

type SchemaFocus = Exclude<Focus, null | { kind: "link" }>;
const sel = (focus: SchemaFocus): Selection => ({ kind: "schema", focus });

export function StatusSelect({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: ArchiStatus | null | undefined;
  onChange: (s: ArchiStatus | null) => void;
}) {
  return (
    <Select
      id={id}
      size="sm"
      value={value ?? ""}
      onChange={(e) => onChange((e.target.value || null) as ArchiStatus | null)}
    >
      <option value="">Conforme ou non vérifié</option>
      <option value="manque">{STATUS_META.manque.label}</option>
      <option value="hors_plan">{STATUS_META.hors_plan.label}</option>
    </Select>
  );
}

function GroupSelect({
  id,
  service,
  value,
  onChange,
}: {
  id: string;
  service: ArchiService;
  value: string | undefined;
  onChange: (g: string) => void;
}) {
  return (
    <Select id={id} size="sm" value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
      <option value="">Sans groupe</option>
      {(service.groups ?? []).map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
    </Select>
  );
}

function Head({
  icon,
  title,
  sub,
}: {
  icon: "layers" | "link" | "file" | "folder";
  title: string;
  sub?: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon name={icon} size={14} className="mt-0.5 text-tx3" />
      <div className="min-w-0">
        <div className="mono truncate text-body-sm font-semibold text-tx">{title}</div>
        {sub && <div className="text-caption text-tx3">{sub}</div>}
      </div>
    </div>
  );
}

const strip = (s: string) => s.trim();

/** Groupes d'une carte, dans le panneau de la carte. */
export function GroupsSection({
  architecture: a,
  service: s,
  onChange,
  onSelect,
}: {
  architecture: Architecture;
  service: ArchiService;
  onChange: (a: Architecture) => void;
  onSelect: (s: Selection) => void;
}) {
  const noun = groupNoun(s.kind);
  const views = groupViews(s);
  const add = (name: string) => {
    const id = archiId(
      name,
      (s.groups ?? []).map((g) => g.id),
      "groupe",
    );
    onChange(setService(a, s.id, (x) => ({ ...x, groups: [...(x.groups ?? []), { id, name }] })));
    onSelect(sel({ kind: "group", card: s.id, group: id }));
  };
  return (
    <div className="flex flex-col gap-1.5 border-t border-line pt-3">
      <div className="text-caption font-semibold tracking-wide text-tx3 uppercase">
        {noun.plural}
      </div>
      {views.length === 0 && (
        <p className="text-caption leading-[1.5] text-tx3">
          Rangez ici les{" "}
          {s.kind === "database"
            ? "tables"
            : s.kind === "frontend"
              ? "écrans"
              : "routes et classes"}{" "}
          de la carte : ils s'affichent sur le canvas, et les liens se tracent de groupe à groupe.
        </p>
      )}
      {views.map((g) => (
        <button
          key={g.id || "_"}
          type="button"
          onClick={() => onSelect(sel({ kind: "group", card: s.id, group: g.id }))}
          className="flex items-center gap-2 rounded-[6px] px-1.5 py-1 text-left text-body-sm hover:bg-p3"
        >
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: g.color }} />
          <span className="grow truncate">{g.name}</span>
          <span className="text-caption text-tx3">
            {g.routes.length + g.tables.length + g.classes.length + g.screens.length}
          </span>
          {g.gaps > 0 && <span className="text-caption text-amber">{g.gaps}</span>}
        </button>
      ))}
      <Input
        size="sm"
        placeholder={`Ajouter un ${noun.one} (Entrée)`}
        onKeyDown={(e) => {
          const v = e.currentTarget.value.trim();
          if (e.key === "Enter" && v) {
            add(v);
            e.currentTarget.value = "";
          }
        }}
      />
    </div>
  );
}

/** Propriétés d'un groupe, d'une route, d'une table, d'une classe ou d'un écran. */
export function SchemaProps({
  architecture: a,
  focus,
  onChange,
  onSelect,
}: {
  architecture: Architecture;
  focus: SchemaFocus;
  onChange: (a: Architecture) => void;
  onSelect: (s: Selection) => void;
}) {
  const s = a.services.find((x) => x.id === focus.card);
  if (!s) return null;
  const edit = (fn: (x: ArchiService) => ArchiService) => onChange(setService(a, s.id, fn));
  const back = (
    <button
      type="button"
      className="self-start text-caption text-tx3 hover:text-tx"
      onClick={() => onSelect({ kind: "card", id: s.id })}
    >
      ← {s.name}
    </button>
  );

  if (focus.kind === "group") {
    const g = groupViews(s).find((x) => x.id === focus.group);
    const decl = (s.groups ?? []).find((x) => x.id === focus.group);
    if (!g) return null;
    const names = (list: { name: string }[]) => list.map((x) => x.name);
    const addRoute = () => {
      const taken = (s.routes ?? []).map(routeKey);
      let path = `/${focus.group || "nouvelle-route"}`;
      for (let n = 2; taken.includes(`GET ${path}`); n++) path = `/${focus.group || "route"}-${n}`;
      edit((x) => ({
        ...x,
        routes: [...(x.routes ?? []), { method: "GET", path, group: focus.group }],
      }));
      onSelect(sel({ kind: "route", card: s.id, key: `GET ${path}` }));
    };
    const addTable = () => {
      const name = freeName(
        focus.group ? `${focus.group}_table` : "nouvelle_table",
        names(s.tables ?? []),
      ).replace(/ /g, "_");
      edit((x) => ({
        ...x,
        tables: [
          ...(x.tables ?? []),
          { name, group: focus.group, columns: [{ name: "id", type: "uuid", pk: true }] },
        ],
      }));
      onSelect(sel({ kind: "table", card: s.id, name }));
    };
    const addClass = () => {
      const name = freeName("NouvelleClasse", names(s.classes ?? [])).replace(/ /g, "");
      edit((x) => ({ ...x, classes: [...(x.classes ?? []), { name, group: focus.group }] }));
      onSelect(sel({ kind: "class", card: s.id, name }));
    };
    const addScreen = () => {
      const name = freeName("Nouvel écran", names(s.screens ?? []));
      edit((x) => ({ ...x, screens: [...(x.screens ?? []), { name, group: focus.group }] }));
      onSelect(sel({ kind: "screen", card: s.id, name }));
    };
    const wires = a.links.flatMap((l, i) =>
      linkWires(a, i).filter(
        (w) => (l.from === s.id && w.from === g.id) || (l.to === s.id && w.to === g.id),
      ),
    );
    const other = (i: number) => {
      const l = a.links[i]!;
      return a.services.find((x) => x.id === (l.from === s.id ? l.to : l.from));
    };
    return (
      <div className="flex flex-col gap-3 p-4">
        {back}
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: g.color }} />
          <span className="grow truncate text-body font-semibold">{g.name}</span>
        </div>
        {decl ? (
          <>
            <Field label="Nom" htmlFor="archi-group-name">
              <Input
                id="archi-group-name"
                size="md"
                value={decl.name}
                onChange={(e) =>
                  edit((x) => ({
                    ...x,
                    groups: x.groups?.map((y) =>
                      y.id === decl.id ? { ...y, name: e.target.value } : y,
                    ),
                  }))
                }
              />
            </Field>
            <Field label="Rôle" htmlFor="archi-group-desc">
              <Textarea
                id="archi-group-desc"
                rows={2}
                value={decl.description ?? ""}
                onChange={(e) =>
                  edit((x) => ({
                    ...x,
                    groups: x.groups?.map((y) =>
                      y.id === decl.id ? { ...y, description: e.target.value } : y,
                    ),
                  }))
                }
              />
            </Field>
          </>
        ) : (
          <p className="text-caption text-tx3">Éléments rangés dans aucun groupe de la carte.</p>
        )}
        <div className="flex flex-wrap gap-1.5">
          <Button size="xs" variant="secondary" icon="plus" onClick={addRoute}>
            Route
          </Button>
          <Button size="xs" variant="secondary" icon="plus" onClick={addTable}>
            Table
          </Button>
          <Button size="xs" variant="secondary" icon="plus" onClick={addClass}>
            Classe
          </Button>
          <Button size="xs" variant="secondary" icon="plus" onClick={addScreen}>
            Écran
          </Button>
        </div>
        <ItemList
          title="Routes"
          items={g.routes.map((r) => ({
            key: routeKey(r),
            label: r.path,
            pre: r.method,
            preColor: methodColor(r.method),
            status: r.status,
            pick: () => onSelect(sel({ kind: "route", card: s.id, key: routeKey(r) })),
          }))}
        />
        <ItemList
          title="Tables"
          items={g.tables.map((t) => ({
            key: t.name,
            label: t.name,
            status: t.status,
            pick: () => onSelect(sel({ kind: "table", card: s.id, name: t.name })),
          }))}
        />
        <ItemList
          title="Classes"
          items={g.classes.map((c) => ({
            key: c.name,
            label: c.name,
            status: c.status,
            pick: () => onSelect(sel({ kind: "class", card: s.id, name: c.name })),
          }))}
        />
        <ItemList
          title="Écrans"
          items={g.screens.map((e) => ({
            key: e.name,
            label: e.name,
            status: e.status,
            pick: () => onSelect(sel({ kind: "screen", card: s.id, name: e.name })),
          }))}
        />
        {wires.length > 0 && (
          <div className="flex flex-col gap-1">
            <div className="text-caption font-semibold tracking-wide text-tx3 uppercase">
              Dépendances
            </div>
            {wires.map((w) => {
              const o = other(w.link);
              const out = a.links[w.link]!.from === s.id;
              const og = groupViews(o!).find((x) => x.id === (out ? w.to : w.from));
              return (
                <span key={`${w.link}${w.from}${w.to}`} className="text-caption text-tx2">
                  {out ? "→" : "←"} {o?.name} · {og?.name ?? "Sans groupe"}
                </span>
              );
            })}
          </div>
        )}
        {decl && (
          <Button
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => {
              onChange(removeGroup(a, s.id, decl.id));
              onSelect({ kind: "card", id: s.id });
            }}
          >
            Supprimer le groupe (ses éléments restent, sans groupe)
          </Button>
        )}
      </div>
    );
  }

  if (focus.kind === "route") {
    const r = (s.routes ?? []).find((x) => routeKey(x) === focus.key);
    if (!r) return null;
    const set = (next: typeof r) => {
      onChange(updateRoute(a, s.id, focus.key, next));
      if (routeKey(next) !== focus.key) onSelect(sel({ ...focus, key: routeKey(next) }));
    };
    const reach = tablesInReach(a, s.id);
    const callers = a.services.flatMap((x) =>
      (x.screens ?? [])
        .filter((e) => (e.calls ?? []).includes(focus.key))
        .map((e) => `${x.name} · ${e.name}`),
    );
    return (
      <div className="flex flex-col gap-3 p-4">
        {back}
        <Head icon="link" title={focus.key} sub="Route" />
        <div className="flex gap-2">
          <Select
            size="sm"
            aria-label="Méthode"
            className="w-[100px] flex-none"
            value={r.method}
            onChange={(e) => set({ ...r, method: e.target.value })}
          >
            {METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Select>
          <Input
            size="sm"
            className="mono min-w-0 flex-1"
            aria-label="Chemin"
            value={r.path}
            onChange={(e) =>
              set({
                ...r,
                path: e.target.value.startsWith("/") ? e.target.value : `/${e.target.value}`,
              })
            }
          />
        </div>
        <Field label="Rôle" htmlFor="archi-route-summary">
          <Input
            id="archi-route-summary"
            size="sm"
            value={r.summary ?? ""}
            placeholder="Crée une commande à partir du panier"
            onChange={(e) => set({ ...r, summary: e.target.value })}
          />
        </Field>
        <Field
          label={groupNoun(s.kind).one.replace(/^./, (c) => c.toUpperCase())}
          htmlFor="archi-route-group"
        >
          <GroupSelect
            id="archi-route-group"
            service={s}
            value={r.group}
            onChange={(group) => set({ ...r, group })}
          />
        </Field>
        <Field
          label="Tables lues ou écrites"
          htmlFor="archi-route-tables"
          hint={reach.length ? undefined : "reliez la carte à une base"}
        >
          <div id="archi-route-tables" className="flex max-h-[180px] flex-col overflow-y-auto">
            {reach.map(({ card, table }) => (
              <label
                key={`${card.id}.${table.name}`}
                className="flex items-center gap-2 text-body-sm"
              >
                <input
                  type="checkbox"
                  checked={(r.tables ?? []).includes(table.name)}
                  onChange={(e) =>
                    set({
                      ...r,
                      tables: e.target.checked
                        ? [...(r.tables ?? []), table.name]
                        : (r.tables ?? []).filter((t) => t !== table.name),
                    })
                  }
                />
                <span className="mono">{table.name}</span>
                {reach.some((x) => x.card.id !== card.id) && (
                  <span className="text-caption text-tx3">{card.name}</span>
                )}
              </label>
            ))}
          </div>
        </Field>
        {callers.length > 0 && (
          <p className="text-caption text-tx3">Appelée par : {callers.join(", ")}</p>
        )}
        <Field label="Écart avec le code" htmlFor="archi-route-status">
          <StatusSelect
            id="archi-route-status"
            value={r.status}
            onChange={(status) => set({ ...r, status })}
          />
        </Field>
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          onClick={() => {
            edit((x) => ({ ...x, routes: x.routes?.filter((y) => routeKey(y) !== focus.key) }));
            onSelect(sel({ kind: "group", card: s.id, group: r.group ?? "" }));
          }}
        >
          Supprimer la route
        </Button>
      </div>
    );
  }

  if (focus.kind === "table") {
    const t = (s.tables ?? []).find((x) => x.name === focus.name);
    if (!t) return null;
    const set = (next: typeof t) =>
      edit((x) => ({ ...x, tables: x.tables?.map((y) => (y.name === t.name ? next : y)) }));
    const others = (s.tables ?? []).map((x) => x.name);
    const users = a.services.flatMap((x) =>
      (x.routes ?? []).filter((r) => (r.tables ?? []).includes(t.name)).map((r) => routeKey(r)),
    );
    return (
      <div className="flex flex-col gap-3 p-4">
        {back}
        <Head icon="layers" title={t.name} sub={`Table · ${t.columns.length} colonnes`} />
        <Field label="Nom" htmlFor="archi-table-name">
          <Input
            id="archi-table-name"
            size="sm"
            className="mono"
            defaultValue={t.name}
            onBlur={(e) => {
              const v = strip(e.target.value).replace(/\s+/g, "_");
              if (!v || v === t.name || others.includes(v)) return void (e.target.value = t.name);
              onChange(renameTable(a, s.id, t.name, v));
              onSelect(sel({ ...focus, name: v }));
            }}
          />
        </Field>
        <Field
          label={groupNoun(s.kind).one.replace(/^./, (c) => c.toUpperCase())}
          htmlFor="archi-table-group"
        >
          <GroupSelect
            id="archi-table-group"
            service={s}
            value={t.group}
            onChange={(group) => set({ ...t, group })}
          />
        </Field>
        <div className="flex flex-col gap-1">
          <div className="text-caption font-semibold tracking-wide text-tx3 uppercase">
            Colonnes
          </div>
          {t.columns.map((c, i) => {
            const setCol = (next: typeof c) =>
              set({ ...t, columns: t.columns.map((y, j) => (j === i ? next : y)) });
            return (
              <div
                key={i}
                className={cn(
                  "flex flex-col gap-1 rounded-[6px] border border-line p-1.5",
                  c.status && "border-dashed border-amber-line",
                )}
              >
                <div className="flex gap-1">
                  <Input
                    size="sm"
                    className="mono min-w-0 flex-1"
                    aria-label="Nom de la colonne"
                    value={c.name}
                    onChange={(e) => setCol({ ...c, name: e.target.value.replace(/\s+/g, "_") })}
                  />
                  <Input
                    size="sm"
                    className="mono w-[84px] flex-none"
                    aria-label="Type"
                    placeholder="text"
                    value={c.type ?? ""}
                    onChange={(e) => setCol({ ...c, type: e.target.value })}
                  />
                  <button
                    type="button"
                    aria-label={`Retirer ${c.name}`}
                    className="px-1 text-tx3 hover:text-tx"
                    onClick={() => set({ ...t, columns: t.columns.filter((_, j) => j !== i) })}
                  >
                    ×
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-tx2">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={!!c.pk}
                      onChange={(e) => setCol({ ...c, pk: e.target.checked })}
                    />
                    PK
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={!!c.nullable}
                      onChange={(e) => setCol({ ...c, nullable: e.target.checked })}
                    />
                    nullable
                  </label>
                  <label className="flex items-center gap-1">
                    FK →
                    <select
                      className="rounded-[4px] border border-line bg-p2 px-1 text-caption text-tx"
                      value={c.fk ?? ""}
                      onChange={(e) => setCol({ ...c, fk: e.target.value || null })}
                    >
                      <option value="">—</option>
                      {others.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  </label>
                  <select
                    aria-label="Écart avec le code"
                    className="rounded-[4px] border border-line bg-p2 px-1 text-caption text-tx"
                    value={c.status ?? ""}
                    onChange={(e) =>
                      setCol({ ...c, status: (e.target.value || null) as ArchiStatus | null })
                    }
                  >
                    <option value="">conforme</option>
                    <option value="manque">{STATUS_META.manque.short}</option>
                    <option value="hors_plan">{STATUS_META.hors_plan.short}</option>
                  </select>
                </div>
              </div>
            );
          })}
          <Button
            size="xs"
            variant="secondary"
            icon="plus"
            className="self-start"
            onClick={() =>
              set({
                ...t,
                columns: [
                  ...t.columns,
                  {
                    name: freeName(
                      "colonne",
                      t.columns.map((c) => c.name),
                    ).replace(/ /g, "_"),
                  },
                ],
              })
            }
          >
            Colonne
          </Button>
        </div>
        {users.length > 0 && (
          <p className="text-caption text-tx3">Utilisée par : {users.join(", ")}</p>
        )}
        <Field label="Écart avec le code" htmlFor="archi-table-status">
          <StatusSelect
            id="archi-table-status"
            value={t.status}
            onChange={(status) => set({ ...t, status })}
          />
        </Field>
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          onClick={() => {
            edit((x) => ({ ...x, tables: x.tables?.filter((y) => y.name !== t.name) }));
            onSelect(sel({ kind: "group", card: s.id, group: t.group ?? "" }));
          }}
        >
          Supprimer la table
        </Button>
      </div>
    );
  }

  if (focus.kind === "class") {
    const c = (s.classes ?? []).find((x) => x.name === focus.name);
    if (!c) return null;
    const set = (next: typeof c) =>
      edit((x) => ({ ...x, classes: x.classes?.map((y) => (y.name === c.name ? next : y)) }));
    return (
      <div className="flex flex-col gap-3 p-4" key={c.name}>
        {back}
        <Head icon="file" title={c.name} sub="Classe" />
        <Field label="Nom" htmlFor="archi-class-name">
          <Input
            id="archi-class-name"
            size="sm"
            className="mono"
            defaultValue={c.name}
            onBlur={(e) => {
              const v = strip(e.target.value);
              if (!v || v === c.name || (s.classes ?? []).some((x) => x.name === v))
                return void (e.target.value = c.name);
              edit((x) => ({
                ...x,
                classes: x.classes?.map((y) => ({
                  ...(y.name === c.name ? { ...y, name: v } : y),
                  uses: y.uses?.map((u) => (u === c.name ? v : u)),
                })),
              }));
              onSelect(sel({ ...focus, name: v }));
            }}
          />
        </Field>
        <div className="flex gap-2">
          <Field label="Stéréotype" htmlFor="archi-class-stereo">
            <Input
              id="archi-class-stereo"
              size="sm"
              placeholder="service, entity…"
              value={c.stereotype ?? ""}
              onChange={(e) => set({ ...c, stereotype: e.target.value })}
            />
          </Field>
          <Field label="Groupe" htmlFor="archi-class-group">
            <GroupSelect
              id="archi-class-group"
              service={s}
              value={c.group}
              onChange={(group) => set({ ...c, group })}
            />
          </Field>
        </div>
        <Field label="Attributs" htmlFor="archi-class-attrs" hint="un par ligne">
          <RulesArea
            id="archi-class-attrs"
            rows={3}
            value={c.attributes ?? []}
            onChange={(attributes) => set({ ...c, attributes })}
            placeholder="id: string"
          />
        </Field>
        <Field label="Méthodes" htmlFor="archi-class-methods" hint="une par ligne">
          <RulesArea
            id="archi-class-methods"
            rows={3}
            value={c.methods ?? []}
            onChange={(methods) => set({ ...c, methods })}
            placeholder="create(dto): Commande"
          />
        </Field>
        <Field label="Utilise" htmlFor="archi-class-uses" hint="noms de classes, un par ligne">
          <RulesArea
            id="archi-class-uses"
            rows={2}
            value={c.uses ?? []}
            onChange={(uses) => set({ ...c, uses })}
          />
        </Field>
        <Field label="Écart avec le code" htmlFor="archi-class-status">
          <StatusSelect
            id="archi-class-status"
            value={c.status}
            onChange={(status) => set({ ...c, status })}
          />
        </Field>
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          onClick={() => {
            edit((x) => ({ ...x, classes: x.classes?.filter((y) => y.name !== c.name) }));
            onSelect(sel({ kind: "group", card: s.id, group: c.group ?? "" }));
          }}
        >
          Supprimer la classe
        </Button>
      </div>
    );
  }

  // Écran
  const e = (s.screens ?? []).find((x) => x.name === focus.name);
  if (!e) return null;
  const set = (next: typeof e) =>
    edit((x) => ({ ...x, screens: x.screens?.map((y) => (y.name === e.name ? next : y)) }));
  const reach = routesInReach(a, s.id);
  return (
    <div className="flex flex-col gap-3 p-4" key={e.name}>
      {back}
      <Head icon="folder" title={e.name} sub="Écran" />
      <Field label="Nom" htmlFor="archi-screen-name">
        <Input
          id="archi-screen-name"
          size="sm"
          defaultValue={e.name}
          onBlur={(ev) => {
            const v = strip(ev.target.value);
            if (!v || v === e.name || (s.screens ?? []).some((x) => x.name === v))
              return void (ev.target.value = e.name);
            set({ ...e, name: v });
            onSelect(sel({ ...focus, name: v }));
          }}
        />
      </Field>
      <Field label="Groupe" htmlFor="archi-screen-group">
        <GroupSelect
          id="archi-screen-group"
          service={s}
          value={e.group}
          onChange={(group) => set({ ...e, group })}
        />
      </Field>
      <Field
        label="Routes appelées"
        htmlFor="archi-screen-calls"
        hint={reach.length ? undefined : "reliez la carte à une API"}
      >
        <div id="archi-screen-calls" className="flex max-h-[220px] flex-col overflow-y-auto">
          {reach.map(({ card, route }) => {
            const key = routeKey(route);
            return (
              <label
                key={`${card.id} ${key}`}
                className="mono flex items-center gap-2 text-caption"
              >
                <input
                  type="checkbox"
                  checked={(e.calls ?? []).includes(key)}
                  onChange={(ev) =>
                    set({
                      ...e,
                      calls: ev.target.checked
                        ? [...(e.calls ?? []), key]
                        : (e.calls ?? []).filter((c) => c !== key),
                    })
                  }
                />
                <span style={{ color: methodColor(route.method) }}>{route.method}</span>
                <span className="truncate">{route.path}</span>
              </label>
            );
          })}
        </div>
      </Field>
      <Field label="Écart avec le code" htmlFor="archi-screen-status">
        <StatusSelect
          id="archi-screen-status"
          value={e.status}
          onChange={(status) => set({ ...e, status })}
        />
      </Field>
      <Button
        size="sm"
        variant="ghost"
        className="self-start"
        onClick={() => {
          edit((x) => ({ ...x, screens: x.screens?.filter((y) => y.name !== e.name) }));
          onSelect(sel({ kind: "group", card: s.id, group: e.group ?? "" }));
        }}
      >
        Supprimer l'écran
      </Button>
    </div>
  );
}

function ItemList({
  title,
  items,
}: {
  title: string;
  items: {
    key: string;
    label: string;
    pre?: string;
    preColor?: string;
    status?: ArchiStatus | null;
    pick: () => void;
  }[];
}) {
  if (!items.length) return null;
  return (
    <div className="flex flex-col">
      <div className="text-caption font-semibold tracking-wide text-tx3 uppercase">
        {title} ({items.length})
      </div>
      <div className="flex max-h-[220px] flex-col overflow-y-auto">
        {items.map((it) => (
          <button
            key={it.key}
            type="button"
            onClick={it.pick}
            className="mono flex items-center gap-1.5 rounded-[4px] px-1 py-0.5 text-left text-caption hover:bg-p3"
          >
            {it.pre && (
              <span className="w-12 shrink-0 font-semibold" style={{ color: it.preColor }}>
                {it.pre}
              </span>
            )}
            <span className="grow truncate">{it.label}</span>
            {it.status && (
              <span className={it.status === "manque" ? "text-amber" : "text-purple"}>
                {STATUS_META[it.status].short}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Nature, détails, écart et dépendances précises d'un lien. */
export function LinkSchemaFields({
  architecture: a,
  index,
  onChange,
}: {
  architecture: Architecture;
  index: number;
  onChange: (a: Architecture) => void;
}) {
  const l = a.links[index]!;
  const set = (next: typeof l) =>
    onChange({ ...a, links: a.links.map((x, i) => (i === index ? next : x)) });
  const from = a.services.find((s) => s.id === l.from);
  const to = a.services.find((s) => s.id === l.to);
  const derived = linkWires(a, index).filter(
    (w) => !(l.deps ?? []).some((d) => d.from === w.from && d.to === w.to),
  );
  const gname = (s: ArchiService | undefined, id: string) =>
    (s && groupViews(s).find((g) => g.id === id)?.name) ?? (id || "Sans groupe");
  return (
    <>
      <Field label="Nature" htmlFor="archi-link-kind">
        <Select
          id="archi-link-kind"
          size="sm"
          value={l.kind ?? ""}
          onChange={(e) => set({ ...l, kind: e.target.value || null })}
        >
          <option value="">Non précisée</option>
          {LINK_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Détails" htmlFor="archi-link-details">
        <Input
          id="archi-link-details"
          size="sm"
          placeholder="HTTPS, JSON, jeton JWT"
          value={l.details ?? ""}
          onChange={(e) => set({ ...l, details: e.target.value })}
        />
      </Field>
      <Field label="Écart avec le code" htmlFor="archi-link-status">
        <StatusSelect
          id="archi-link-status"
          value={l.status}
          onChange={(status) => set({ ...l, status })}
        />
      </Field>
      <div className="flex flex-col gap-1">
        <div className="text-caption font-semibold tracking-wide text-tx3 uppercase">
          Dépendances de groupe à groupe
        </div>
        {derived.length === 0 && (l.deps ?? []).length === 0 && (
          <p className="text-caption leading-[1.5] text-tx3">
            Elles se déduisent des écrans (routes appelées) et des routes (tables utilisées) ;
            ajoutez-en d'autres ici.
          </p>
        )}
        {derived.map((w) => (
          <span key={`d${w.from}>${w.to}`} className="text-caption text-tx2">
            {gname(from, w.from)} → {gname(to, w.to)} <span className="text-tx3">(déduite)</span>
          </span>
        ))}
        {(l.deps ?? []).map((d, i) => (
          <span key={`e${i}`} className="flex items-center gap-1 text-caption text-tx2">
            {gname(from, d.from)} → {gname(to, d.to)}
            <button
              type="button"
              aria-label="Retirer la dépendance"
              className="px-1 text-tx3 hover:text-tx"
              onClick={() => set({ ...l, deps: (l.deps ?? []).filter((_, j) => j !== i) })}
            >
              ×
            </button>
          </span>
        ))}
        {(from?.groups?.length ?? 0) > 0 && (to?.groups?.length ?? 0) > 0 && (
          <DepAdder
            from={from!}
            to={to!}
            onAdd={(d) => set({ ...l, deps: [...(l.deps ?? []), d] })}
          />
        )}
      </div>
    </>
  );
}

function DepAdder({
  from,
  to,
  onAdd,
}: {
  from: ArchiService;
  to: ArchiService;
  onAdd: (d: { from: string; to: string }) => void;
}) {
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        onAdd({ from: String(f.get("from")), to: String(f.get("to")) });
      }}
    >
      <select
        name="from"
        aria-label="Groupe de départ"
        className="min-w-0 grow rounded-[4px] border border-line bg-p2 px-1 text-caption"
      >
        {(from.groups ?? []).map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
      <span className="text-caption text-tx3">→</span>
      <select
        name="to"
        aria-label="Groupe d'arrivée"
        className="min-w-0 grow rounded-[4px] border border-line bg-p2 px-1 text-caption"
      >
        {(to.groups ?? []).map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
      <Button size="xs" variant="secondary" type="submit">
        Ajouter
      </Button>
    </form>
  );
}
