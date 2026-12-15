/**
 * Artefacts (vue `designs`) : études, docs et designs produits par Claude, rangés dans le dépôt
 * sur la branche permanente `artefacts` (jamais fusionnée : la branche principale reste propre),
 * consultables ici par toute l'équipe, avec ou sans Claude, et lus par l'IA (`list_artefacts`,
 * `get_artefact`). Galerie filtrable par catégorie et par service de l'architecture (N designs
 * pour N services), rangée par service ; visionneuse en iframe isolée, en page ou sur un plan de
 * travail. Les anciens designs (registre de l'issue d'état, dossier `design/`) se migrent ici.
 */
import { useState, type ReactNode } from "react";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import {
  Badge,
  Button,
  Callout,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Icon,
  Input,
  Select,
  Spinner,
} from "@cadence/ui";
import {
  ARTEFACT_KINDS,
  KIND_META,
  countByKind,
  defaultMode,
  filterArtefacts,
  groupByService,
  importContext,
  withScreen,
  type Artefact,
  type ArtefactDetail,
  type ArtefactKind,
  type ArtefactList,
  type LegacyDesign,
} from "../artefacts";
import type { ArchiService, ArchitectureResponse } from "../domain";
import { EmptyCard, Loading, NoRepos, PageHeader, SegmentedTabs, ToolError } from "../components";
import { humanSize } from "../docs";
import { documentContext } from "../issues";
import { formatDay } from "../planning";
import { useCatalog, type Catalog } from "../technos";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";
import { TechnoLogo } from "./archi/TechnoLogo";
import { ArtefactDialog, type DialogMode } from "./artefacts/ArtefactDialog";
import { ArtefactFrame, type FrameMode } from "./artefacts/ArtefactFrame";
import { DesignRequestDialog } from "./DesignRequestDialog";

const notifyError = (e: unknown) =>
  cadence.notify(isCadenceError(e) ? e.message : String(e), "error");

export function ArtefactsView({ params = {} }: { params?: Record<string, string> }) {
  const { repos, repo, ready, error } = useSelection();
  const catalog = useCatalog();
  const [tick, setTick] = useState(0);
  const [dialog, setDialog] = useState<DialogMode | null>(null);
  const [requesting, setRequesting] = useState(false);
  // `{ artefact, screen }` (lien depuis un écran de l'architecture fonctionnelle) : ouvert
  // d'emblée, sur l'écran demandé quand c'est la maquette d'un bloc.
  const [open, setOpen] = useState<string | null>(params.artefact || null);
  const [kind, setKind] = useState<ArtefactKind | "all">("all");
  const [service, setService] = useState("all");
  const [query, setQuery] = useState("");
  const enabled = ready && repo !== null;
  const list = useTool<ArtefactList>("list_artefacts", { repo }, String(tick), enabled);
  const archi = useTool<ArchitectureResponse>("architecture_get", { repo }, String(tick), enabled);
  const data = list.data?.repo === repo ? list.data : null;
  const services: ArchiService[] =
    archi.data?.repo === repo ? (archi.data.architecture?.services ?? []) : [];
  const reload = () => setTick((t) => t + 1);
  const opened = data?.artefacts.find((a) => a.id === open) ?? null;
  const serviceOf = (id?: string | null) => services.find((s) => s.id === id) ?? null;

  let body: ReactNode;
  if (error) body = <ToolError message={error.message} />;
  else if (repos && repos.length === 0) body = <NoRepos />;
  else if (!repo)
    body = (
      <EmptyCard icon="layers" title="Choisissez un dépôt">
        Les artefacts sont rangés par dépôt : sélectionnez-en un dans le sélecteur de la barre du
        plugin.
      </EmptyCard>
    );
  else if (list.error && !data) body = <ToolError message={list.error.message} />;
  else if (!data) body = <Loading label="Lecture des artefacts…" />;
  else if (opened)
    body = (
      <Viewer
        key={opened.id}
        repo={repo}
        artefact={opened}
        screen={opened.id === params.artefact ? params.screen : undefined}
        service={serviceOf(opened.service)}
        catalog={catalog}
        onEdit={(mode) => setDialog(mode)}
        onDeleted={() => {
          setOpen(null);
          reload();
        }}
      />
    );
  else {
    const counts = countByKind(data.artefacts);
    const shown = filterArtefacts(data.artefacts, { kind, service, query });
    const groups = groupByService(shown, services);
    body = (
      <div className="flex flex-col gap-4">
        {data.legacy_designs.length > 0 && (
          <LegacyDesigns repo={repo} designs={data.legacy_designs} onMigrated={reload} />
        )}
        {data.artefacts.length === 0 ? (
          <EmptyCard icon="file" title="Aucun artefact pour l'instant">
            Rangez ici les pages produites par Claude : études, documentations et designs. Déposez
            le fichier HTML (ou un ZIP), collez le code, ou donnez le lien claude.ai : ils sont
            enregistrés dans le dépôt sur la branche artefacts, visibles ici par toute l'équipe et
            lus par l'IA quand elle cadre, crée ou implémente des issues.
          </EmptyCard>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedTabs
                label="Catégorie"
                value={kind}
                onChange={setKind}
                items={[
                  { id: "all", label: `Tous · ${counts.all}` },
                  ...ARTEFACT_KINDS.map((k) => ({
                    id: k,
                    label: `${KIND_META[k].plural} · ${counts[k]}`,
                  })),
                ]}
              />
              <Select
                size="sm"
                value={service}
                onChange={(e) => setService(e.target.value)}
                aria-label="Service"
              >
                <option value="all">Tous les services</option>
                <option value="">Tout le projet</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <div className="grow" />
              <Input
                size="sm"
                className="w-[220px]"
                placeholder="Rechercher…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Rechercher un artefact"
              />
            </div>
            {groups.length === 0 && (
              <p className="text-body-sm text-tx3">Aucun artefact ne correspond à ces filtres.</p>
            )}
            {groups.map((g) => (
              <section key={g.id || "projet"} className="flex flex-col gap-2">
                <h2 className="flex items-center gap-2 text-body-sm font-semibold text-tx2">
                  {g.service ? (
                    <TechnoLogo
                      id={g.service.techno}
                      label={g.service.tech || g.service.name}
                      catalog={catalog}
                      color={g.service.color}
                      size={20}
                    />
                  ) : (
                    <Icon name="folder" size={16} className="text-tx3" />
                  )}
                  {g.label}
                  <span className="font-normal text-tx3">{g.items.length}</span>
                </h2>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
                  {g.items.map((a) => (
                    <ArtefactCard key={a.id} artefact={a} onOpen={() => setOpen(a.id)} />
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        icon="layers"
        title={opened ? opened.name : "Artefacts"}
        subtitle={
          repo && <span className="mono text-caption text-tx3">{repo} · branche artefacts</span>
        }
      >
        {opened && params.from === "fonctionnel" && (
          <Button
            size="sm"
            variant="ghost"
            icon="arrowRight"
            className="[&_svg]:rotate-180"
            onClick={() => void cadence.navigate("fonctionnel")}
          >
            Architecture fonctionnelle
          </Button>
        )}
        {opened && (
          <Button
            size="sm"
            variant="ghost"
            icon="arrowRight"
            className="[&_svg]:rotate-180"
            onClick={() => setOpen(null)}
          >
            Tous les artefacts
          </Button>
        )}
        <Button
          size="sm"
          icon="sparkle"
          disabled={!repo}
          title="Décrire les écrans à dessiner : l'IA les crée dans Claude Design, vous les validez, puis elle les range ici"
          onClick={() => setRequesting(true)}
        >
          Créer un design
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon="plus"
          disabled={!repo}
          onClick={() => setDialog({ type: "create" })}
        >
          Ajouter un artefact
        </Button>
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
      <main className="flex min-h-0 grow flex-col overflow-y-auto p-5">{body}</main>
      {requesting && repo && (
        <DesignRequestDialog
          repo={repo}
          designs={(data?.artefacts ?? []).filter((a) => a.kind === "design")}
          services={services}
          onClose={() => setRequesting(false)}
        />
      )}
      {dialog && repo && (
        <ArtefactDialog
          repo={repo}
          mode={dialog}
          services={services}
          defaultKind={kind === "all" ? undefined : kind}
          defaultService={service === "all" ? undefined : service}
          onClose={() => setDialog(null)}
          onSaved={(a) => {
            setDialog(null);
            setOpen(a.id);
            reload();
          }}
        />
      )}
    </div>
  );
}

function KindBadge({ kind }: { kind: ArtefactKind }) {
  const meta = KIND_META[kind];
  return (
    <Badge tone={meta.tone} icon={meta.icon}>
      {meta.label}
    </Badge>
  );
}

function ArtefactCard({ artefact: a, onOpen }: { artefact: Artefact; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex flex-col gap-2 rounded-card border border-line bg-panel p-[15px] text-left hover:border-line2"
    >
      <div className="flex items-center gap-2">
        <span className="min-w-0 grow truncate text-body font-semibold">{a.name}</span>
        <KindBadge kind={a.kind} />
      </div>
      {a.description && (
        <p className="line-clamp-2 text-body-sm leading-[1.5] text-tx2">{a.description}</p>
      )}
      <span className="mt-auto flex items-center gap-2 text-tiny text-tx3">
        {a.status === "pending" ? (
          <Badge tone="amber" dot>
            À importer
          </Badge>
        ) : (
          <span>
            {a.pages.length > 1 ? `${a.pages.length} pages` : "1 page"} · {humanSize(a.size)}
          </span>
        )}
        <span className="grow" />
        <span>{formatDay(a.updated_on ?? a.added_on)}</span>
      </span>
    </button>
  );
}

/** Anciens designs (registre de l'issue d'état, fichiers sous `design/`) à migrer. */
function LegacyDesigns({
  repo,
  designs,
  onMigrated,
}: {
  repo: string;
  designs: LegacyDesign[];
  onMigrated: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const migrate = async (ids: string[]) => {
    try {
      for (const id of ids) {
        setBusy(id);
        await cadence.call("artefact_migrate_design", { repo, design: id });
      }
      await cadence.notify(
        ids.length > 1 ? `${ids.length} designs migrés.` : "Design migré.",
        "success",
      );
    } catch (e) {
      await notifyError(e);
    } finally {
      setBusy(null);
      onMigrated();
    }
  };
  return (
    <Callout tone="info">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <span className="grow">
            {designs.length > 1
              ? `${designs.length} anciens designs sont encore rangés à l'ancienne (dossier design/, registre du projet) : migrez-les en artefacts.`
              : "Un ancien design est encore rangé à l'ancienne (dossier design/, registre du projet) : migrez-le en artefact."}
          </span>
          {designs.length > 1 && (
            <Button
              size="xs"
              variant="secondary"
              disabled={busy !== null}
              onClick={() => void migrate(designs.map((d) => d.id))}
            >
              Tout migrer
            </Button>
          )}
        </div>
        <ul className="flex flex-col gap-1">
          {designs.map((d) => (
            <li key={d.id} className="flex items-center gap-2 text-caption">
              <Icon name="layers" size={13} className="text-tx3" />
              <span className="min-w-0 grow truncate">{d.name}</span>
              {d.status === "pending" && <span className="text-tx3">lien seulement</span>}
              <Button
                size="xs"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => void migrate([d.id])}
              >
                {busy === d.id && <Spinner />}
                Migrer
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </Callout>
  );
}

function Viewer({
  repo,
  artefact: a,
  screen,
  service,
  catalog,
  onEdit,
  onDeleted,
}: {
  repo: string;
  artefact: Artefact;
  /** Écran à afficher d'emblée (maquette d'un bloc). */
  screen?: string;
  service: ArchiService | null;
  catalog: Catalog | null;
  onEdit: (mode: DialogMode) => void;
  onDeleted: () => void;
}) {
  const [file, setFile] = useState<string | null>(null);
  const [mode, setMode] = useState<FrameMode>(defaultMode(a.kind));
  const [confirm, setConfirm] = useState(false);
  const { data, error, loading } = useTool<ArtefactDetail>(
    "get_artefact",
    { repo, id: a.id, format: "apercu", ...(file ? { file } : {}) },
    `${a.status}:${a.updated_on ?? ""}:${a.size}`,
  );
  const detail = data?.id === a.id ? data : null;
  const context = importContext(repo, a);

  const importNow = () =>
    context && cadence.runAction("importer-artefact", context).catch(notifyError);
  const toIssues = () =>
    // L'artefact est le document : contexte « document » exigé par l'action.
    cadence
      .runAction("extraire-issues", documentContext(repo, {}, { artefact: a.id }))
      .catch(notifyError);

  return (
    <div className="flex min-h-0 grow flex-col gap-3">
      <Card className="flex flex-wrap items-center gap-2 px-[15px] py-2.5">
        <KindBadge kind={a.kind} />
        <span className="flex items-center gap-1.5 text-caption text-tx2">
          {service ? (
            <TechnoLogo
              id={service.techno}
              label={service.tech || service.name}
              catalog={catalog}
              color={service.color}
              size={18}
            />
          ) : (
            <Icon name="folder" size={13} className="text-tx3" />
          )}
          {service
            ? service.name
            : a.service
              ? `${a.service} (absent de l'architecture)`
              : "Tout le projet"}
        </span>
        <span className="mono text-caption text-tx3">{a.path}</span>
        <div className="grow" />
        <Button
          size="xs"
          variant="ghost"
          icon="pen"
          onClick={() => onEdit({ type: "edit", artefact: a })}
        >
          Modifier
        </Button>
        <Button
          size="xs"
          variant="ghost"
          icon="download"
          onClick={() => onEdit({ type: "replace", artefact: a })}
        >
          Remplacer les fichiers
        </Button>
        {a.source && (
          <>
            <Button
              size="xs"
              variant="ghost"
              icon="link"
              onClick={() => void cadence.openExternal(a.source!)}
            >
              Ouvrir sur claude.ai
            </Button>
            <Button size="xs" variant="ghost" icon="sparkle" onClick={() => void importNow()}>
              {a.status === "imported" ? "Réimporter" : "Importer"}
            </Button>
          </>
        )}
        <Button
          size="xs"
          variant="secondary"
          icon="sparkle"
          disabled={a.status !== "imported"}
          onClick={() => void toIssues()}
        >
          Créer des issues depuis cet artefact
        </Button>
        <Button size="xs" variant="quiet" icon="close" onClick={() => setConfirm(true)}>
          Supprimer
        </Button>
      </Card>
      {a.description && <p className="text-body-sm text-tx2">{a.description}</p>}
      {error && <ToolError message={error.message} />}
      {!detail && loading && <Loading label="Chargement de l'artefact…" />}
      {detail && !detail.content && (
        <EmptyCard icon="download" title="Fichiers pas encore dans le dépôt">
          {detail.message ??
            "Lancez « Importer » : l'IA récupère l'artefact sur claude.ai et le range sur la branche artefacts."}
        </EmptyCard>
      )}
      {detail?.content && (
        <ArtefactFrame
          title={a.name}
          html={file ? detail.content : withScreen(detail.content, screen)}
          pages={detail.pages}
          current={detail.file ?? null}
          onPick={setFile}
          mode={mode}
          onMode={setMode}
        />
      )}
      {confirm && (
        <DeleteDialog
          repo={repo}
          artefact={a}
          onClose={() => setConfirm(false)}
          onDeleted={onDeleted}
        />
      )}
    </div>
  );
}

function DeleteDialog({
  repo,
  artefact,
  onClose,
  onDeleted,
}: {
  repo: string;
  artefact: Artefact;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await cadence.call("artefact_delete", { repo, id: artefact.id });
      onDeleted();
    } catch (e) {
      await notifyError(e);
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={480}>
      <DialogHeader title="Supprimer l'artefact" icon="warning" meta={artefact.name} />
      <DialogBody>
        <p className="text-body-sm leading-[1.6] text-tx2">
          Ses {artefact.files} fichiers sont retirés de la branche artefacts (un commit) ;
          l'historique Git les garde.
        </p>
      </DialogBody>
      <DialogFooter>
        <div className="grow" />
        <Button variant="ghost" size="md" onClick={onClose}>
          Annuler
        </Button>
        <Button variant="danger" size="md" disabled={busy} onClick={() => void remove()}>
          {busy && <Spinner />}
          Supprimer
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
