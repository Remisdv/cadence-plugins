/**
 * Contenu d'une carte qui porte des schémas : ses groupes (modules, domaines de tables, groupes
 * d'écrans), repliables, chacun avec ses points d'accroche à gauche et à droite pour les fils ;
 * déplié, un groupe montre ses routes, ses classes, ses tables (UML) ou ses écrans. Le survol
 * d'un groupe, d'une route, d'une table… met le focus dessus (seuls ses fils restent).
 */
import { createContext, useContext } from "react";
import { Handle, Position } from "@xyflow/react";
import { cn } from "@cadence/ui";
import type { ArchiService, ArchiStatus } from "../../domain";
import {
  ERD,
  STATUS_META,
  erdLayout,
  filterGroup,
  gk,
  groupViews,
  methodColor,
  routeKey,
  statusColor,
  type FocusResult,
  type Focus,
} from "../../archiSchemas";

export interface Layers {
  donnees: boolean;
  routes: boolean;
  classes: boolean;
  ecrans: boolean;
}

/** Ce qu'une carte affiche selon les calques. */
export function cardShows(s: ArchiService, layers: Layers) {
  const tables = layers.donnees && ((s.tables?.length ?? 0) > 0 || s.kind === "database");
  const routes = layers.routes && ((s.routes?.length ?? 0) > 0 || s.kind === "backend");
  const classes = layers.classes && (s.classes?.length ?? 0) > 0;
  const screens = layers.ecrans && ((s.screens?.length ?? 0) > 0 || s.kind === "frontend");
  const groups =
    (s.groups?.length ?? 0) > 0 ||
    (s.routes?.length ?? 0) +
      (s.tables?.length ?? 0) +
      (s.classes?.length ?? 0) +
      (s.screens?.length ?? 0) >
      0;
  return {
    tables,
    routes,
    classes,
    screens,
    any: groups && (tables || routes || classes || screens),
  };
}

/** Largeur d'une carte : plus large quand elle dessine des tables ou des routes. */
export function cardWidth(s: ArchiService, layers: Layers, base: number) {
  const show = cardShows(s, layers);
  if (!show.any) return base;
  if (show.tables) return ERD.PAD * 2 + 3 * ERD.W + 2 * ERD.GAP + 4;
  if (show.routes || show.classes) return 360;
  return 260;
}

export interface SchemaUi {
  layers: Layers;
  /** Groupes dépliés (`carte|groupe`). */
  open: Set<string>;
  toggle: (key: string) => void;
  query: string;
  gaps: boolean;
  focus: FocusResult;
  /** Élément sélectionné, même forme que le focus. */
  selected: Focus;
  /** Lien visé par le focus (survol de son étiquette ou sélection). */
  focusLink: number | null;
  hover: (f: Focus) => void;
  select: (f: Focus) => void;
}

export const SchemaContext = createContext<SchemaUi | null>(null);
export const useSchemaUi = () => useContext(SchemaContext);

const same = (a: Focus, b: Focus) => JSON.stringify(a) === JSON.stringify(b);

const hidden =
  "!h-1 !w-1 !min-h-0 !min-w-0 !border-0 !bg-transparent !opacity-0 pointer-events-none";

function GapPill({ status, on }: { status?: ArchiStatus | null; on: boolean }) {
  if (!status || !on) return null;
  return (
    <span
      className="shrink-0 rounded-full px-1.5 text-[10px] leading-[16px]"
      style={{
        color: statusColor(status)!,
        background: `color-mix(in oklab, ${statusColor(status)} 16%, transparent)`,
      }}
      title={STATUS_META[status].label}
    >
      {STATUS_META[status].short}
    </span>
  );
}

export function SchemaCard({ service: s, ui }: { service: ArchiService; ui: SchemaUi }) {
  const show = cardShows(s, ui.layers);
  const q = ui.query.trim();
  const views = groupViews(s);
  const width = cardWidth(s, ui.layers, 0);
  const isSel = (f: Focus) => same(ui.selected, f);
  return (
    <div className="nodrag flex flex-col border-t border-line" onMouseLeave={() => ui.hover(null)}>
      {views.length === 0 && (
        <div className="px-2.5 py-2 text-caption text-tx3">
          Aucun groupe : ajoutez-en depuis le panneau de droite.
        </div>
      )}
      {views.map((g0) => {
        const g = filterGroup(g0, q);
        const key = gk(s.id, g.id);
        const count = [
          show.routes && g0.routes.length
            ? `${g0.routes.length} route${g0.routes.length > 1 ? "s" : ""}`
            : "",
          show.tables && g0.tables.length
            ? `${g0.tables.length} table${g0.tables.length > 1 ? "s" : ""}`
            : "",
          show.screens && g0.screens.length
            ? `${g0.screens.length} écran${g0.screens.length > 1 ? "s" : ""}`
            : "",
          show.classes && g0.classes.length
            ? `${g0.classes.length} classe${g0.classes.length > 1 ? "s" : ""}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ");
        const open = (ui.open.has(key) || (q !== "" && g.hits > 0)) && g.hits > 0;
        const dim =
          (q !== "" && g.hits === 0) ||
          (ui.focus.active && !ui.focus.anchors.has(key) && !ui.focus.lit.has(key));
        const anchored = ui.focus.anchors.has(key);
        const lit = ui.focus.lit.has(key);
        const groupFocus: Focus = { kind: "group", card: s.id, group: g.id };
        const erd = open && show.tables && g.tables.length ? erdLayout(g.tables, 3) : null;
        return (
          <div key={g.id || "_"} className={cn("transition-opacity", dim && "opacity-30")}>
            <div
              className={cn(
                "relative flex h-6 items-center gap-1.5 border-b border-line/60 pr-2 pl-1 text-caption",
                isSel(groupFocus) ? "bg-clay-d" : anchored ? "bg-clay-d/60" : lit ? "bg-p3" : "",
              )}
              style={{ boxShadow: anchored || lit ? `inset 3px 0 0 ${g.color}` : undefined }}
              onMouseEnter={() => ui.hover(groupFocus)}
            >
              <Handle
                id={`g:${g.id}:l`}
                type="source"
                position={Position.Left}
                isConnectable={false}
                className={hidden}
              />
              <Handle
                id={`g:${g.id}:r`}
                type="source"
                position={Position.Right}
                isConnectable={false}
                className={hidden}
              />
              <button
                type="button"
                aria-label={open ? `Replier ${g.name}` : `Déplier ${g.name}`}
                aria-expanded={open}
                className="flex h-5 w-4 shrink-0 items-center justify-center text-tx3 hover:text-tx"
                onClick={(e) => {
                  e.stopPropagation();
                  ui.toggle(key);
                }}
              >
                {open ? "▾" : "▸"}
              </button>
              <button
                type="button"
                className="flex min-w-0 grow items-center gap-1.5 text-left"
                onClick={(e) => {
                  e.stopPropagation();
                  ui.select(groupFocus);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  ui.toggle(key);
                }}
              >
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: g.color }} />
                <span className="truncate font-semibold text-tx">{g.name}</span>
                <span className="shrink-0 text-tx3">{count}</span>
              </button>
              {ui.gaps && g0.gaps > 0 && (
                <span className="shrink-0 text-[10px] text-amber">
                  {g0.gaps} écart{g0.gaps > 1 ? "s" : ""}
                </span>
              )}
            </div>
            {open && (
              <div className="border-b border-line/60 py-0.5">
                {show.routes &&
                  g.routes.map((r) => {
                    const f: Focus = { kind: "route", card: s.id, key: routeKey(r) };
                    return (
                      <button
                        key={routeKey(r)}
                        type="button"
                        className={cn(
                          "mono flex h-[19px] w-full items-center gap-1.5 pr-2 pl-6 text-left text-[10.5px] text-tx hover:bg-p3",
                          isSel(f) && "bg-clay-d shadow-[inset_2px_0_0_var(--color-clay)]",
                        )}
                        title={r.summary || undefined}
                        onMouseEnter={() => ui.hover(f)}
                        onClick={(e) => {
                          e.stopPropagation();
                          ui.select(f);
                        }}
                      >
                        <span
                          className="w-11 shrink-0 text-[10px] font-semibold"
                          style={{ color: methodColor(r.method) }}
                        >
                          {r.method}
                        </span>
                        <span className="min-w-0 grow truncate">{r.path}</span>
                        <GapPill status={r.status} on={ui.gaps} />
                      </button>
                    );
                  })}
                {show.classes && g.classes.length > 0 && (
                  <div className="flex flex-wrap gap-1 py-1 pr-2 pl-6">
                    {g.classes.map((c) => {
                      const f: Focus = { kind: "class", card: s.id, name: c.name };
                      return (
                        <button
                          key={c.name}
                          type="button"
                          className={cn(
                            "mono rounded-[4px] border px-1.5 text-[10px] leading-[17px] text-tx2 hover:text-tx",
                            isSel(f) ? "border-clay" : "border-line2",
                            c.status && ui.gaps && "border-dashed",
                          )}
                          style={
                            c.status && ui.gaps && !isSel(f)
                              ? { borderColor: statusColor(c.status)! }
                              : undefined
                          }
                          title={
                            [c.stereotype && `«${c.stereotype}»`, ...(c.methods ?? [])]
                              .filter(Boolean)
                              .join("\n") || undefined
                          }
                          onMouseEnter={() => ui.hover(f)}
                          onClick={(e) => {
                            e.stopPropagation();
                            ui.select(f);
                          }}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                )}
                {erd && (
                  <div className="relative" style={{ height: erd.height, width: width - 4 }}>
                    <svg
                      className="pointer-events-none absolute inset-0 overflow-visible"
                      width="100%"
                      height="100%"
                      aria-hidden="true"
                    >
                      {erd.links.map((l) => (
                        <path
                          key={`${l.from}>${l.to}`}
                          d={l.d}
                          fill="none"
                          stroke="var(--color-line2)"
                          strokeWidth={1.2}
                        />
                      ))}
                    </svg>
                    {erd.boxes.map((b) => {
                      const t = b.table;
                      const f: Focus = { kind: "table", card: s.id, name: t.name };
                      const gap = ui.gaps && t.status ? statusColor(t.status) : null;
                      return (
                        <button
                          key={t.name}
                          type="button"
                          className={cn(
                            "absolute flex flex-col overflow-hidden rounded-[5px] border-[1.5px] bg-bg text-left",
                            isSel(f) ? "border-clay" : "border-line2",
                            gap && "border-dashed",
                          )}
                          style={{
                            left: b.x,
                            top: b.y,
                            width: ERD.W,
                            height: b.h,
                            borderColor: !isSel(f) && gap ? gap : undefined,
                          }}
                          onMouseEnter={() => ui.hover(f)}
                          onClick={(e) => {
                            e.stopPropagation();
                            ui.select(f);
                          }}
                        >
                          <span className="h-5 w-full shrink-0 truncate border-b border-line bg-p2 px-1.5 text-[10.5px] leading-5 font-semibold text-tx">
                            {t.name}
                          </span>
                          {t.columns.slice(0, b.shown).map((c) => {
                            const cg = ui.gaps && c.status ? statusColor(c.status) : null;
                            const crossFk = c.fk && !g.tables.some((x) => x.name === c.fk);
                            return (
                              <span
                                key={c.name}
                                className="flex h-3.5 w-full items-center gap-1 px-1 text-[9.5px] text-tx"
                                style={
                                  cg
                                    ? {
                                        color: cg,
                                        background: `color-mix(in oklab, ${cg} 14%, transparent)`,
                                      }
                                    : undefined
                                }
                              >
                                <span
                                  className="w-3 shrink-0 text-[7.5px] font-bold"
                                  style={{
                                    color: c.pk
                                      ? "var(--color-amber)"
                                      : c.fk
                                        ? "var(--color-blue)"
                                        : "var(--color-tx3)",
                                  }}
                                >
                                  {c.pk ? "PK" : c.fk ? "FK" : ""}
                                </span>
                                <span className="min-w-0 grow truncate">{c.name}</span>
                                {crossFk && (
                                  <span className="shrink-0 truncate text-[8.5px] text-blue">
                                    → {c.fk}
                                  </span>
                                )}
                              </span>
                            );
                          })}
                          {b.more > 0 && (
                            <span className="h-3.5 px-1 text-[9px] text-tx3">
                              + {b.more} colonnes
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {show.screens &&
                  g.screens.map((e) => {
                    const f: Focus = { kind: "screen", card: s.id, name: e.name };
                    return (
                      <button
                        key={e.name}
                        type="button"
                        className={cn(
                          "flex h-[19px] w-full items-center gap-1.5 pr-2 pl-6 text-left text-[11px] text-tx2 hover:bg-p3 hover:text-tx",
                          isSel(f) && "bg-clay-d text-tx",
                        )}
                        title={(e.calls ?? []).join("\n") || undefined}
                        onMouseEnter={() => ui.hover(f)}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          ui.select(f);
                        }}
                      >
                        <span className="h-2 w-2.5 shrink-0 rounded-[2px] border border-tx3" />
                        <span className="min-w-0 grow truncate">{e.name}</span>
                        <GapPill status={e.status} on={ui.gaps} />
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
