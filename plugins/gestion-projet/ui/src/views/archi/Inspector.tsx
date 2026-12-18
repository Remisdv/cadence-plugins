/**
 * Panneau de droite : propriétés de l'élément sélectionné (carte, lien, zone, note), ou, sans
 * sélection, les règles du projet et le mode d'emploi du canvas.
 */
import { useState } from "react";
import { Button, Field, Icon, Input, Select, Textarea } from "@cadence/ui";
import type { ArchiService, Architecture } from "../../domain";
import { kindMeta, kindOf, lines, serviceKinds } from "../../archi";
import { linkRoutes, routeOf, type LinkRoute } from "../../archiRoute";
import { searchTechnos, type Catalog } from "../../technos";
import type { Selection } from "./Canvas";
import { GroupsSection, LinkSchemaFields, SchemaProps } from "./SchemaInspector";
import { TechnoLogo } from "./TechnoLogo";

const COLORS = [
  "#d97757",
  "#3b82f6",
  "#22a06b",
  "#a855f7",
  "#e5a50a",
  "#e5484d",
  "#0ea5e9",
  "#64748b",
];

export function Inspector({
  architecture,
  selection,
  catalog,
  onChange,
  onSelect,
  onEnter,
}: {
  architecture: Architecture;
  selection: Selection;
  catalog: Catalog | null;
  onChange: (next: Architecture) => void;
  onSelect: (s: Selection) => void;
  onEnter: (id: string) => void;
}) {
  const a = architecture;
  let body;
  if (selection?.kind === "card") {
    const s = a.services.find((x) => x.id === selection.id);
    if (s)
      body = (
        <CardProps
          key={s.id}
          service={s}
          catalog={catalog}
          links={a.links.filter((l) => l.from === s.id || l.to === s.id).length}
          onChange={(next) =>
            onChange({ ...a, services: a.services.map((x) => (x.id === s.id ? next : x)) })
          }
          onRemove={() => {
            onChange({
              ...a,
              services: a.services.filter((x) => x.id !== s.id),
              links: a.links.filter((l) => l.from !== s.id && l.to !== s.id),
            });
            onSelect(null);
          }}
          onEnter={() => onEnter(s.id)}
          schemas={
            <GroupsSection architecture={a} service={s} onChange={onChange} onSelect={onSelect} />
          }
        />
      );
  } else if (selection?.kind === "schema") {
    body = (
      <SchemaProps
        architecture={a}
        focus={selection.focus}
        onChange={onChange}
        onSelect={onSelect}
      />
    );
  } else if (selection?.kind === "link") {
    const l = a.links[selection.index];
    if (l) {
      const name = (id: string) => a.services.find((s) => s.id === id)?.name ?? id;
      const set = (next: typeof l) =>
        onChange({ ...a, links: a.links.map((x, i) => (i === selection.index ? next : x)) });
      body = (
        <Panel title="Lien" icon="link">
          <p className="text-body-sm text-tx2">
            {name(l.from)} <span className="text-tx3">→</span> {name(l.to)}
          </p>
          <Field label="Libellé" htmlFor="archi-link-label" hint="affiché sur le lien">
            <Input
              id="archi-link-label"
              size="md"
              placeholder="/api, port 5432…"
              value={l.label}
              onChange={(e) => set({ ...l, label: e.target.value })}
              autoFocus
            />
          </Field>
          <LinkRouteField
            route={routeOf(l)}
            waypoints={l.waypoints?.length ?? 0}
            onRoute={(route) =>
              set(
                route === "auto"
                  ? (({ route: _r, waypoints: _w, ...rest }) => rest)(l)
                  : { ...l, route },
              )
            }
            onClear={() => set({ ...l, waypoints: [] })}
          />
          <LinkSchemaFields architecture={a} index={selection.index} onChange={onChange} />
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => set({ ...l, from: l.to, to: l.from })}>
              Inverser le sens
            </Button>
            <div className="grow" />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onChange({ ...a, links: a.links.filter((_, i) => i !== selection.index) });
                onSelect(null);
              }}
            >
              Supprimer
            </Button>
          </div>
        </Panel>
      );
    }
  } else if (selection?.kind === "zone") {
    const z = (a.zones ?? []).find((x) => x.id === selection.id);
    if (z) {
      const set = (next: typeof z) =>
        onChange({ ...a, zones: (a.zones ?? []).map((x) => (x.id === z.id ? next : x)) });
      body = (
        <Panel title="Zone" icon="folder">
          <Field label="Nom" htmlFor="archi-zone-name">
            <Input
              id="archi-zone-name"
              size="md"
              value={z.name}
              onChange={(e) => set({ ...z, name: e.target.value })}
            />
          </Field>
          <Colors value={z.color ?? null} onChange={(color) => set({ ...z, color })} />
          <p className="text-caption leading-[1.5] text-tx3">
            Une zone regroupe les cartes posées dedans (réseau, cloud, cluster…) : en la déplaçant,
            ses cartes suivent ; tirez ses coins pour la redimensionner.
          </p>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange({ ...a, zones: (a.zones ?? []).filter((x) => x.id !== z.id) });
              onSelect(null);
            }}
          >
            Supprimer la zone
          </Button>
        </Panel>
      );
    }
  } else if (selection?.kind === "note") {
    const n = (a.notes ?? []).find((x) => x.id === selection.id);
    if (n)
      body = (
        <Panel title="Note" icon="pen">
          <Textarea
            rows={6}
            value={n.text}
            aria-label="Texte de la note"
            onChange={(e) =>
              onChange({
                ...a,
                notes: (a.notes ?? []).map((x) =>
                  x.id === n.id ? { ...x, text: e.target.value } : x,
                ),
              })
            }
            autoFocus
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange({ ...a, notes: (a.notes ?? []).filter((x) => x.id !== n.id) });
              onSelect(null);
            }}
          >
            Supprimer la note
          </Button>
        </Panel>
      );
  }
  body ??= (
    <Panel title="Schéma" icon="layers">
      <ul className="flex list-disc flex-col gap-1 pl-4 text-caption leading-[1.5] text-tx3">
        <li>Glissez des technos depuis le catalogue ; sur une carte, elles rejoignent sa stack.</li>
        <li>Reliez deux cartes en tirant d'un point d'accroche (au survol) à l'autre carte.</li>
        <li>
          Les liens contournent les cartes d'eux-mêmes. Pour les guider, sélectionnez-en un :
          glissez un « + » pour poser un point de passage, glissez un point pour le déplacer,
          double-clic pour le retirer (ou double-clic sur le lien pour en ajouter un).
        </li>
        <li>Double-clic sur une carte : son arborescence (où vont contrôleurs, DTO…).</li>
        <li>
          Routes, tables, classes et écrans se rangent en groupes dans la carte ; survolez-en un
          pour ne voir que ses dépendances.
        </li>
        <li>Suppr : retire l'élément sélectionné.</li>
      </ul>
      <Field label="Règles du projet" htmlFor="archi-rules" hint="une par ligne">
        <RulesArea
          id="archi-rules"
          value={a.rules}
          onChange={(rules) => onChange({ ...a, rules })}
          placeholder={"Le front ne parle qu'à l'API.\nPas de secret dans le dépôt."}
        />
      </Field>
    </Panel>
  );
  return (
    <aside className="flex h-full w-[300px] shrink-0 flex-col overflow-y-auto border-l border-line bg-panel">
      {body}
    </aside>
  );
}

function Panel({
  title,
  icon,
  children,
}: {
  title: string;
  icon: "link" | "folder" | "pen" | "layers";
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2 text-body-sm font-semibold text-tx">
        <Icon name={icon} size={14} className="text-tx3" />
        {title}
      </div>
      {children}
    </div>
  );
}

/** Zone de texte « une ligne par élément » qui garde la saisie en cours (lignes vides). */
export function RulesArea({
  id,
  value,
  onChange,
  placeholder,
  rows = 5,
}: {
  id?: string;
  value: string[];
  onChange: (lines: string[]) => void;
  placeholder?: string;
  rows?: number;
}) {
  const [text, setText] = useState(value.join("\n"));
  return (
    <Textarea
      id={id}
      rows={rows}
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        onChange(lines(e.target.value));
      }}
    />
  );
}

export function Colors({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (c: string | null) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Couleur">
      <button
        type="button"
        role="radio"
        aria-checked={value === null}
        onClick={() => onChange(null)}
        className="h-6 rounded-[6px] border border-line px-2 text-caption text-tx3 aria-checked:border-clay aria-checked:text-tx"
      >
        Auto
      </button>
      {COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          onClick={() => onChange(c)}
          className="h-6 w-6 rounded-full border-2 border-transparent aria-checked:border-tx"
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

/** Recherche dans le catalogue ; Entrée sur un texte inconnu le prend en libellé libre. */
export function TechnoPicker({
  catalog,
  placeholder,
  onPick,
  allowFree = true,
}: {
  catalog: Catalog | null;
  placeholder: string;
  onPick: (id: string, name: string, known: boolean) => void;
  allowFree?: boolean;
}) {
  const [query, setQuery] = useState("");
  const results = catalog && query.trim() ? searchTechnos(catalog.list, query).slice(0, 6) : [];
  const pick = (id: string, name: string, known: boolean) => {
    onPick(id, name, known);
    setQuery("");
  };
  return (
    <div className="flex flex-col gap-1">
      <Input
        size="sm"
        placeholder={placeholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const first = results[0];
          if (first) pick(first.id, first.name, true);
          else if (allowFree && query.trim()) pick(query.trim(), query.trim(), false);
        }}
      />
      {query.trim() && (
        <div className="flex flex-col rounded-control border border-line bg-p2 p-1">
          {results.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => pick(t.id, t.name, true)}
              className="flex items-center gap-2 rounded-[6px] px-1.5 py-1 text-left text-body-sm hover:bg-p3"
            >
              <TechnoLogo id={t.id} catalog={catalog} size={20} />
              {t.name}
            </button>
          ))}
          {allowFree && (
            <button
              type="button"
              onClick={() => pick(query.trim(), query.trim(), false)}
              className="rounded-[6px] px-1.5 py-1 text-left text-caption text-tx3 hover:bg-p3"
            >
              Utiliser « {query.trim()} » (hors catalogue)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CardProps({
  service: s,
  catalog,
  links,
  onChange,
  onRemove,
  onEnter,
  schemas,
}: {
  service: ArchiService;
  catalog: Catalog | null;
  links: number;
  onChange: (s: ArchiService) => void;
  onRemove: () => void;
  onEnter: () => void;
  schemas: React.ReactNode;
}) {
  const stack = s.stack ?? [];
  const name = (id: string) => catalog?.byId.get(id)?.name ?? id;
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2.5">
        <TechnoLogo
          id={s.techno}
          label={s.tech || s.name}
          catalog={catalog}
          color={s.color}
          size={36}
        />
        <div className="min-w-0 grow">
          <div className="truncate text-body font-semibold">{s.name}</div>
          <div className="mono truncate text-caption text-tx3">{s.id}</div>
        </div>
      </div>
      <Button size="sm" variant="primary" icon="folder" onClick={onEnter}>
        Entrer : arborescence du service
      </Button>
      <Field label="Nom" htmlFor="archi-card-name">
        <Input
          id="archi-card-name"
          size="md"
          value={s.name}
          onChange={(e) => onChange({ ...s, name: e.target.value })}
        />
      </Field>
      <Field label="Techno principale" htmlFor="archi-card-tech">
        <div className="flex items-center gap-2">
          <TechnoLogo id={s.techno} label={s.tech} catalog={catalog} size={24} />
          <Input
            id="archi-card-tech"
            size="sm"
            value={s.tech}
            placeholder="NestJS, PostgreSQL 16…"
            onChange={(e) => onChange({ ...s, tech: e.target.value })}
          />
        </div>
      </Field>
      <TechnoPicker
        catalog={catalog}
        placeholder="Changer de techno (catalogue)…"
        onPick={(id, label, known) => onChange({ ...s, techno: known ? id : null, tech: label })}
      />
      <Field label="Technos secondaires" htmlFor="archi-card-stack">
        <div className="flex flex-wrap gap-1.5">
          {stack.length === 0 && <span className="text-caption text-tx3">Aucune</span>}
          {stack.map((t) => (
            <span
              key={t}
              className="flex items-center gap-1 rounded-full border border-line bg-p2 py-0.5 pr-1 pl-0.5 text-caption"
            >
              <TechnoLogo id={t} label={t} catalog={catalog} size={18} className="rounded-full" />
              {name(t)}
              <button
                type="button"
                aria-label={`Retirer ${name(t)}`}
                className="rounded-full px-1 text-tx3 hover:text-tx"
                onClick={() => onChange({ ...s, stack: stack.filter((x) => x !== t) })}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </Field>
      <TechnoPicker
        catalog={catalog}
        placeholder="Ajouter (TypeORM, Jest…)"
        onPick={(id) => !stack.includes(id) && onChange({ ...s, stack: [...stack, id] })}
      />
      <Field label="Nature" htmlFor="archi-card-kind">
        <Select
          id="archi-card-kind"
          size="sm"
          value={kindOf(s.kind)}
          onChange={(e) => onChange({ ...s, kind: e.target.value })}
        >
          {serviceKinds.map((k) => (
            <option key={k} value={k}>
              {kindMeta[k].label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Dossier dans le dépôt" htmlFor="archi-card-path" hint="vide : pas de code">
        <Input
          id="archi-card-path"
          size="sm"
          className="mono"
          placeholder="apps/api"
          value={s.path}
          onChange={(e) =>
            onChange({ ...s, path: e.target.value.trim().replace(/^\/+|\/+$/g, "") })
          }
        />
      </Field>
      <Field label="Rôle" htmlFor="archi-card-desc">
        <Textarea
          id="archi-card-desc"
          rows={3}
          value={s.description}
          placeholder="Ce que fait ce service, en une ou deux phrases."
          onChange={(e) => onChange({ ...s, description: e.target.value })}
        />
      </Field>
      <Field label="Couleur de la carte" htmlFor="archi-card-color">
        <Colors value={s.color ?? null} onChange={(color) => onChange({ ...s, color })} />
      </Field>
      {schemas}
      <div className="flex items-center gap-2 border-t border-line pt-3">
        <span className="text-caption text-tx3">
          {links === 0 ? "Aucun lien" : `${links} lien${links > 1 ? "s" : ""}`}
        </span>
        <div className="grow" />
        <Button size="sm" variant="ghost" onClick={onRemove}>
          Supprimer la carte
        </Button>
      </div>
    </div>
  );
}

/** Tracé d'un lien : automatique, angles droits, courbe ou droit, et ses points de passage. */
function LinkRouteField({
  route,
  waypoints,
  onRoute,
  onClear,
}: {
  route: LinkRoute;
  waypoints: number;
  onRoute: (route: LinkRoute) => void;
  onClear: () => void;
}) {
  const hint = linkRoutes.find((r) => r.id === route)?.hint ?? "";
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-small font-medium text-tx2">Tracé</span>
      <div
        role="radiogroup"
        aria-label="Tracé du lien"
        className="grid grid-cols-4 gap-0.5 rounded-control border border-line bg-p2 p-0.5"
      >
        {linkRoutes.map((r) => (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={route === r.id}
            title={r.hint}
            onClick={() => onRoute(r.id)}
            className={
              route === r.id
                ? "rounded-[5px] bg-panel px-1 py-1 text-caption font-semibold text-tx shadow-sm"
                : "rounded-[5px] px-1 py-1 text-caption text-tx3 hover:text-tx"
            }
          >
            {r.label}
          </button>
        ))}
      </div>
      <p className="text-caption leading-[1.5] text-tx3">
        {route === "auto"
          ? `${hint[0]!.toUpperCase()}${hint.slice(1)}. Déplacer un coude fige le tracé en angles droits.`
          : `${hint[0]!.toUpperCase()}${hint.slice(1)} · ${
              waypoints === 0
                ? "aucun point de passage"
                : `${waypoints} point${waypoints > 1 ? "s" : ""} de passage`
            }.`}
      </p>
      {route !== "auto" && waypoints > 0 && (
        <Button size="xs" variant="ghost" className="self-start" onClick={onClear}>
          Effacer les points de passage
        </Button>
      )}
    </div>
  );
}
