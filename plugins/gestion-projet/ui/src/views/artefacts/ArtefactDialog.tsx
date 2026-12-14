/**
 * Boîte « Ajouter un artefact » (et ses variantes « Modifier » et « Remplacer les fichiers »).
 * Trois sources, sans IA pour les deux premières :
 * - Fichiers : page HTML et ses images ou styles, ZIP (décompressé), dossier entier ; glisser-déposer
 *   (envoyé en base64, 25 Mo au plus) ou sélecteur de Cadence (chemins lus par le serveur) ;
 * - Coller le HTML : le code d'une page, enregistré en `index.html` ;
 * - Lien claude.ai : l'artefact est enregistré « à importer » puis une conversation s'ouvre avec le
 *   skill « Importer un artefact », qui récupère les fichiers.
 * Tout part dans `artefact_save` : un commit sur la branche `artefacts`, jamais sur la principale.
 */
import { useId, useMemo, useState, type DragEvent } from "react";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Field,
  Icon,
  Input,
  Select,
  Spinner,
  Textarea,
  cn,
} from "@cadence/ui";
import {
  ARTEFACT_KINDS,
  KIND_META,
  htmlTitle,
  importContext,
  isClaudeUrl,
  nameFromFile,
  type Artefact,
  type ArtefactFileInput,
  type ArtefactKind,
} from "../../artefacts";
import type { ArchiService } from "../../domain";
import { DROP_MAX, humanSize, toBase64 } from "../../docs";
import { fileName } from "../../issues";
import { SegmentedTabs } from "../../components";

type Source = "files" | "paste" | "link";

/** Fichier choisi : chemin local (sélecteur) ou contenu glissé. */
type Picked =
  | { kind: "path"; path: string; label: string }
  | { kind: "drop"; name: string; size: number; base64: string; label: string };

export type DialogMode =
  | { type: "create" }
  | { type: "edit"; artefact: Artefact }
  | { type: "replace"; artefact: Artefact };

export function ArtefactDialog({
  repo,
  mode,
  services,
  defaultKind,
  defaultService,
  onClose,
  onSaved,
}: {
  repo: string;
  mode: DialogMode;
  services: ArchiService[];
  /** Catégorie et service proposés (filtres de la page). */
  defaultKind?: ArtefactKind;
  defaultService?: string;
  onClose: () => void;
  onSaved: (artefact: Artefact) => void;
}) {
  const ids = {
    name: useId(),
    kind: useId(),
    service: useId(),
    desc: useId(),
    url: useId(),
    html: useId(),
  };
  const current = mode.type === "create" ? null : mode.artefact;
  const [source, setSource] = useState<Source>("files");
  const [picked, setPicked] = useState<Picked[]>([]);
  const [html, setHtml] = useState("");
  const [url, setUrl] = useState(current?.source ?? "");
  const [name, setName] = useState(current?.name ?? "");
  const [nameTouched, setNameTouched] = useState(false);
  const [kind, setKind] = useState<ArtefactKind>(current?.kind ?? defaultKind ?? "etude");
  const [service, setService] = useState(current?.service ?? defaultService ?? "");
  const [description, setDescription] = useState(current?.description ?? "");
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const withMeta = mode.type !== "replace";
  const withFiles = mode.type !== "edit";
  const proposeName = (n: string) => {
    if (!nameTouched && mode.type === "create" && n) setName(n);
  };

  const files: ArtefactFileInput[] = useMemo(() => {
    if (source === "paste") return html.trim() ? [{ name: "index.html", text: html }] : [];
    if (source !== "files") return [];
    return picked.map((p) =>
      p.kind === "path" ? { path: p.path } : { name: p.name, content_base64: p.base64 },
    );
  }, [source, html, picked]);

  const ready =
    (!withMeta || name.trim() !== "") &&
    (!withFiles || (source === "link" ? isClaudeUrl(url) : files.length > 0));

  const pick = async (directory: boolean) => {
    try {
      const paths = await cadence.pickFiles({
        title: directory ? "Dossier de l'artefact" : "Fichiers de l'artefact",
        multiple: !directory,
        directory,
        ...(directory
          ? {}
          : {
              filters: [
                { name: "Pages et archives", extensions: ["html", "htm", "zip"] },
                { name: "Tous les fichiers", extensions: ["*"] },
              ],
            }),
      });
      if (!paths.length) return;
      setPicked((prev) => [
        ...prev,
        ...paths.map((path) => ({
          kind: "path" as const,
          path,
          label: fileName(path) + (directory ? "/" : ""),
        })),
      ]);
      proposeName(nameFromFile(paths[0]!));
    } catch (e) {
      setError(isCadenceError(e) ? e.message : String(e));
    }
  };

  const drop = async (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const list = Array.from(e.dataTransfer.files);
    if (!list.length) return;
    const big = list.find((f) => f.size > DROP_MAX);
    if (big) {
      setError(
        `« ${big.name} » fait ${humanSize(big.size)} : utilisez « Choisir des fichiers » au-delà de 25 Mo.`,
      );
      return;
    }
    const read = await Promise.all(
      list.map(async (f) => ({
        kind: "drop" as const,
        name: f.name,
        size: f.size,
        label: f.name,
        base64: toBase64(new Uint8Array(await f.arrayBuffer())),
      })),
    );
    setPicked((prev) => [...prev, ...read]);
    setError(null);
    const page = list.find((f) => /\.html?$/i.test(f.name));
    if (page) {
      const title = htmlTitle(await page.text());
      proposeName(title || nameFromFile(page.name));
    } else proposeName(nameFromFile(list[0]!.name));
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const meta = withMeta
        ? {
            name: name.trim(),
            kind,
            service,
            description: description.trim(),
          }
        : {};
      const args: Record<string, unknown> = { repo, ...meta };
      if (current) args.id = current.id;
      if (mode.type === "edit") args.source = url.trim();
      if (withFiles && source === "link") args.source = url.trim();
      if (withFiles && source !== "link") args.files = files;
      if (mode.type === "replace") args.replace = true;
      const saved = await cadence.call<Artefact>("artefact_save", args);
      // Lien claude.ai : l'IA récupère les fichiers dans une conversation.
      const context = withFiles && source === "link" ? importContext(repo, saved) : null;
      if (context)
        await cadence
          .runAction("importer-artefact", context)
          .catch((e: unknown) =>
            cadence.notify(isCadenceError(e) ? e.message : String(e), "error"),
          );
      onSaved(saved);
    } catch (e) {
      setError(isCadenceError(e) ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode.type === "create"
      ? "Ajouter un artefact"
      : mode.type === "edit"
        ? "Modifier l'artefact"
        : "Remplacer les fichiers";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={620}>
      <DialogHeader title={title} icon="file" meta={current?.name ?? repo} />
      <DialogBody className="flex max-h-[calc(100vh-200px)] flex-col gap-4 overflow-y-auto">
        {withFiles && (
          <>
            <SegmentedTabs
              label="Source"
              value={source}
              onChange={setSource}
              items={[
                { id: "files", label: "Fichiers" },
                { id: "paste", label: "Coller le HTML" },
                { id: "link", label: "Lien claude.ai" },
              ]}
            />
            {source === "files" && (
              <div className="flex flex-col gap-2">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver(true);
                  }}
                  onDragLeave={() => setOver(false)}
                  onDrop={(e) => void drop(e)}
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-card border border-dashed border-line2 px-4 py-5 text-center",
                    over && "border-clay bg-p2",
                  )}
                >
                  <Icon name="download" size={18} className="text-tx3" />
                  <p className="text-body-sm text-tx2">
                    Glissez ici la page HTML et ses fichiers (images, styles), ou un ZIP.
                  </p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon="file"
                      onClick={() => void pick(false)}
                    >
                      Choisir des fichiers…
                    </Button>
                    <Button size="sm" variant="ghost" icon="folder" onClick={() => void pick(true)}>
                      Choisir un dossier…
                    </Button>
                  </div>
                </div>
                {picked.length > 0 && (
                  <ul className="flex flex-col gap-1">
                    {picked.map((p, i) => (
                      <li
                        key={`${p.label}-${i}`}
                        className="flex items-center gap-2 rounded-control bg-p2 px-2.5 py-1.5 text-caption"
                      >
                        <Icon
                          name={p.label.endsWith("/") ? "folder" : "file"}
                          size={13}
                          className="text-tx3"
                        />
                        <span className="mono min-w-0 grow truncate">{p.label}</span>
                        {p.kind === "drop" && <span className="text-tx3">{humanSize(p.size)}</span>}
                        <Button
                          size="xs"
                          variant="quiet"
                          icon="close"
                          iconOnly
                          aria-label={`Retirer ${p.label}`}
                          onClick={() => setPicked((prev) => prev.filter((_, j) => j !== i))}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {source === "paste" && (
              <Field
                label="Code HTML de la page"
                htmlFor={ids.html}
                hint="enregistré en index.html"
              >
                <Textarea
                  id={ids.html}
                  rows={9}
                  className="mono text-caption"
                  placeholder="<!doctype html>…"
                  value={html}
                  onChange={(e) => {
                    setHtml(e.target.value);
                    proposeName(htmlTitle(e.target.value));
                  }}
                />
              </Field>
            )}
            {source === "link" && (
              <Field
                label="Lien claude.ai"
                htmlFor={ids.url}
                hint="artefact publié ou design de Claude Design"
              >
                <Input
                  id={ids.url}
                  size="md"
                  mono
                  placeholder="https://claude.ai/…"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </Field>
            )}
          </>
        )}
        {withMeta && (
          <>
            <Field label="Nom" htmlFor={ids.name} required>
              <Input
                id={ids.name}
                size="md"
                value={name}
                placeholder="« Étude des files de messages », « Écrans du back-office »…"
                onChange={(e) => {
                  setName(e.target.value);
                  setNameTouched(true);
                }}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Catégorie" htmlFor={ids.kind}>
                <Select
                  id={ids.kind}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as ArtefactKind)}
                >
                  {ARTEFACT_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_META[k].label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Service" htmlFor={ids.service} hint="de l'architecture">
                <Select
                  id={ids.service}
                  value={service}
                  onChange={(e) => setService(e.target.value)}
                >
                  <option value="">Tout le projet</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                  {service && !services.some((s) => s.id === service) && (
                    <option value={service}>{service} (absent de l'architecture)</option>
                  )}
                </Select>
              </Field>
            </div>
            <Field label="Description" htmlFor={ids.desc} hint="facultative">
              <Textarea
                id={ids.desc}
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
            {mode.type === "edit" && (
              <Field label="Lien d'origine" htmlFor={ids.url} hint="facultatif (claude.ai)">
                <Input
                  id={ids.url}
                  size="md"
                  mono
                  placeholder="https://claude.ai/…"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </Field>
            )}
          </>
        )}
        <p className="text-caption leading-[1.6] text-tx3">
          {withFiles && source === "link"
            ? "L'artefact est enregistré « à importer », puis une conversation s'ouvre : l'IA récupère ses fichiers sur claude.ai (ou vous demande l'export) et les range dans le dépôt."
            : "Enregistré dans le dépôt, sur la branche artefacts (jamais sur la branche principale) : visible ici par toute l'équipe et lisible par l'IA."}
        </p>
        {error && <Callout tone="danger">{error}</Callout>}
      </DialogBody>
      <DialogFooter>
        <div className="grow" />
        <Button variant="ghost" size="md" onClick={onClose}>
          Annuler
        </Button>
        <Button
          variant="primary"
          size="md"
          icon={busy ? undefined : withFiles && source === "link" ? "sparkle" : "check"}
          disabled={!ready || busy}
          onClick={() => void save()}
        >
          {busy && <Spinner />}
          {mode.type === "edit"
            ? "Enregistrer"
            : mode.type === "replace"
              ? "Remplacer"
              : source === "link"
                ? "Ajouter et importer"
                : "Ajouter"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
