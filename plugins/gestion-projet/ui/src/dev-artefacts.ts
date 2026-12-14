/**
 * Artefacts simulés pour `pnpm dev` (hors de Cadence) : une étude de l'API, un guide du projet,
 * des écrans du front et un design « à importer », rangés en mémoire comme sur la branche
 * `artefacts` du dépôt ; les anciens designs du registre se migrent (`artefact_migrate_design`).
 */
import type { Artefact, ArtefactKind } from "./artefacts";
import type { Design } from "./domain";
import { fromBase64 } from "./docs";

type Args = Record<string, unknown>;

interface Stored {
  id: string;
  name: string;
  kind: ArtefactKind;
  service?: string;
  description?: string;
  source?: string;
  entry?: string;
  added_on: string;
  updated_on?: string;
  /** Chemin relatif → contenu texte. */
  files: Map<string, string>;
}

const REPO = "RemiSDV/cadence";
const isHtml = (p: string) => /\.html?$/i.test(p);
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

const study = `<!doctype html><html lang="fr"><head><title>Étude : files de messages</title>
<style>body{font-family:Georgia,serif;max-width:760px;margin:40px auto;padding:0 24px;color:#222;line-height:1.6}
h1{font-family:system-ui;color:#c96442}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:8px;text-align:left}
th{background:#f6f1ea}.reco{padding:14px 18px;background:#eef6ee;border-left:4px solid #3a8a3a}</style></head>
<body><h1>Files de messages pour l'API</h1><p>Pour les tâches longues de l'API (exports PDF, envois de
courriels), trois options ont été comparées.</p><table><tr><th>Option</th><th>Débit</th><th>Exploitation</th><th>Coût</th></tr>
<tr><td>BullMQ (Redis)</td><td>Élevé</td><td>Simple, Redis déjà là</td><td>Faible</td></tr>
<tr><td>RabbitMQ</td><td>Élevé</td><td>Un service de plus</td><td>Moyen</td></tr>
<tr><td>Kafka</td><td>Très élevé</td><td>Lourd pour notre taille</td><td>Élevé</td></tr></table>
<p class="reco"><b>Recommandation :</b> BullMQ, sur le Redis du cache ; un worker NestJS dédié.</p></body></html>`;

const guide = `<!doctype html><html lang="fr"><head><title>Guide de déploiement</title>
<style>body{font-family:system-ui;max-width:720px;margin:32px auto;padding:0 24px;color:#1d1b18}code{background:#f2efe9;padding:1px 5px;border-radius:4px}</style></head>
<body><h1>Déployer Cadence</h1><ol><li>Fusionner la release dans <code>main</code>.</li>
<li>Construire le binaire Windows en local.</li><li>Publier l'installeur.</li></ol></body></html>`;

function seed(page: (title: string) => string): Stored[] {
  return [
    {
      id: "etude-files-de-messages",
      name: "Étude : files de messages",
      kind: "etude",
      service: "api",
      description: "BullMQ, RabbitMQ ou Kafka pour les tâches longues de l'API.",
      source: "https://claude.ai/public/artifacts/etude-files",
      entry: "index.html",
      added_on: day(-6),
      files: new Map([["index.html", study]]),
    },
    {
      id: "guide-de-deploiement",
      name: "Guide de déploiement",
      kind: "doc",
      description: "Étapes d'une mise en production.",
      entry: "index.html",
      added_on: day(-2),
      files: new Map([["index.html", guide]]),
    },
    {
      id: "ecrans-du-front",
      name: "Écrans du front",
      kind: "design",
      service: "web",
      description: "Liste partagée et réglages, version mobile.",
      source: "https://claude.ai/design/ecrans-du-front",
      entry: "project/Liste.dc.html",
      added_on: day(-4),
      updated_on: day(-1),
      files: new Map([
        ["project/Liste.dc.html", page("Liste de la maison")],
        ["project/Reglages.dc.html", page("Réglages")],
      ]),
    },
    {
      id: "back-office",
      name: "Back-office",
      kind: "design",
      service: "web",
      source: "https://claude.ai/design/back-office",
      added_on: day(0),
      files: new Map(),
    },
  ];
}

function entryOf(a: Stored): string | null {
  const names = [...a.files.keys()];
  if (a.entry && names.includes(a.entry)) return a.entry;
  const html = names
    .filter(isHtml)
    .sort((x, y) => x.split("/").length - y.split("/").length || x.localeCompare(y));
  return html.find((n) => n.toLowerCase().endsWith("index.html")) ?? html[0] ?? null;
}

function summary(a: Stored): Artefact {
  const entry = entryOf(a);
  const pages = [...a.files.keys()].filter(isHtml).sort();
  if (entry) (pages.splice(pages.indexOf(entry), 1), pages.unshift(entry));
  return {
    id: a.id,
    name: a.name,
    kind: a.kind,
    service: a.service ?? null,
    description: a.description,
    source: a.source ?? null,
    entry,
    pages,
    path: `artefacts/${a.id}`,
    files: a.files.size,
    size: [...a.files.values()].reduce((n, c) => n + c.length, 0),
    status: pages.length ? "imported" : "pending",
    added_on: a.added_on,
    updated_on: a.updated_on ?? null,
  };
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "artefact";

/** Outils simulés ; `legacy` : registre des anciens designs (partagé avec `list_designs`). */
export function artefactTools(legacy: Design[], page: (title: string) => string) {
  const store = seed(page);
  const find = (id: unknown) => {
    const a = store.find((x) => x.id === id);
    if (!a) throw new Error(`Artefact « ${String(id)} » introuvable.`);
    return a;
  };
  return {
    list_artefacts: ({ repo, kind, service }: Args) => {
      const mine = repo === REPO;
      return {
        repo,
        branch: "artefacts",
        exists: mine,
        artefacts: (mine ? store : [])
          .filter((a) => !kind || a.kind === kind)
          .filter((a) => service === undefined || (a.service ?? "") === service)
          .map(summary)
          .sort((x, y) => slug(x.name).localeCompare(slug(y.name))),
        legacy_designs: mine
          ? legacy.map((d) => ({
              id: d.id,
              name: d.name,
              url: d.url,
              status: d.status,
              description: d.description,
            }))
          : [],
      };
    },
    get_artefact: ({ repo, id, file }: Args) => {
      const a = find(id);
      const s = summary(a);
      const chosen = (file as string | undefined) ?? s.entry;
      return {
        ...s,
        repo,
        branch: "artefacts",
        file_list: [...a.files.entries()].map(([path, c]) => ({ path, size: c.length })),
        ...(chosen
          ? { file: chosen, content: a.files.get(chosen) ?? "" }
          : {
              message: a.source
                ? "Fichiers pas encore dans le dépôt : lancez « Importer » pour que l'IA les récupère depuis claude.ai."
                : "Aucune page dans cet artefact.",
            }),
      };
    },
    artefact_save: (args: Args) => {
      let a: Stored;
      if (args.id) {
        a = find(args.id);
        a.updated_on = day(0);
      } else {
        const name = String(args.name ?? "").trim();
        if (!name) throw new Error("Nom de l'artefact requis.");
        let id = slug(name);
        for (let n = 2; store.some((x) => x.id === id); n++) id = `${slug(name)}-${n}`;
        a = {
          id,
          name,
          kind: (args.kind as ArtefactKind) ?? "doc",
          added_on: day(0),
          files: new Map(),
        };
        store.push(a);
      }
      if (typeof args.name === "string" && args.name.trim()) a.name = args.name.trim();
      if (args.kind) a.kind = args.kind as ArtefactKind;
      if (typeof args.service === "string") a.service = args.service || undefined;
      if (typeof args.description === "string") a.description = args.description;
      if (typeof args.source === "string") a.source = args.source || undefined;
      const files = (args.files as Args[] | undefined) ?? [];
      if (files.length && args.replace) a.files.clear();
      for (const f of files) {
        if (typeof f.text === "string") a.files.set(String(f.name), f.text);
        else if (typeof f.content_base64 === "string") {
          const name = String(f.name);
          const text = new TextDecoder().decode(fromBase64(f.content_base64));
          a.files.set(
            name.toLowerCase().endsWith(".zip") ? "index.html" : name,
            name.toLowerCase().endsWith(".zip") ? page(`Page du ZIP ${name}`) : text,
          );
        } else if (typeof f.path === "string") {
          const base = f.path.split(/[\\/]/).at(-1) ?? "page.html";
          a.files.set(isHtml(base) ? base : "index.html", page(`Fichier local : ${base}`));
        }
      }
      return { ...summary(a), repo: args.repo, branch: "artefacts", created: !args.id };
    },
    artefact_delete: ({ repo, id }: Args) => {
      store.splice(store.indexOf(find(id)), 1);
      return { repo, id };
    },
    artefact_migrate_design: ({ repo, design }: Args) => {
      const i = legacy.findIndex((d) => d.id === design);
      const d = legacy[i];
      if (!d) throw new Error(`Design « ${String(design)} » introuvable.`);
      legacy.splice(i, 1);
      const files =
        d.status === "imported"
          ? new Map([
              ["index.html", page("Liste de la maison")],
              ["reglages.html", page("Réglages")],
            ])
          : new Map<string, string>();
      store.push({
        id: d.id,
        name: d.name,
        kind: "design",
        description: d.description,
        source: d.url,
        entry: d.entry,
        added_on: d.added_on,
        updated_on: day(0),
        files,
      });
      return { repo, id: d.id, files: files.size };
    },
  };
}
