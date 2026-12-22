/**
 * Architecture fonctionnelle (recueil du besoin). En arrivant, la vue d'ensemble montre toutes les
 * fonctionnalités d'un coup (bloc, pages, rôles, avancement, questions) ; l'onglet « Carte » garde
 * la carte des gros blocs fonctionnels reliés par des flux ; on entre dans un bloc pour ses fonctionnalités (user stories MoSCoW), ses pages
 * (navigation, maquettes), la matrice des droits et ses données. Brouillon local ; « Enregistrer »
 * commite `architecture/fonctionnel.json` et `FONCTIONNEL.md` sur la branche par défaut
 * (`fonctionnel_save`, refus si le document a changé : `sha`). Les IA lisent tout
 * (`fonctionnel_get`) ; « Rédiger le backlog avec l'IA », « Rédiger avec l'IA » et « Générer la
 * maquette » lancent leurs skills. Chaque fonctionnalité montre les éléments de son backlog
 * (`backlog_get`), et son avancement compte les issues de ces éléments.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import { Badge, Button, Callout, Card } from "@cadence/ui";
import type { ArtefactList } from "../artefacts";
import {
  blockColor,
  emptyDoc,
  featuresContext,
  prepare,
  redactionContext,
  starterDoc,
  type Fonctionnel,
  type FonctionnelResponse,
} from "../fonctionnel";
import { EmptyCard, Loading, NoRepos, PageHeader, SegmentedTabs, ToolError } from "../components";
import type { QuestionList } from "../questions";
import type { BacklogResponse } from "../backlog";
import { FeatureBacklogContext, featureBacklog } from "./fonctionnel/FeatureBacklog";
import { useLiveRefresh } from "../useLiveRefresh";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";
import { Bloc } from "./fonctionnel/Bloc";
import { Carte } from "./fonctionnel/Carte";
import { Ensemble } from "./fonctionnel/Ensemble";

const notifyError = (e: unknown) =>
  cadence.notify(isCadenceError(e) ? e.message : String(e), "error");

export function FonctionnelView() {
  const { repos, repo, ready, error } = useSelection();
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const enabled = ready && repo !== null;
  const {
    data,
    error: loadError,
    loading,
  } = useTool<FonctionnelResponse>("fonctionnel_get", { repo }, String(tick), enabled);
  const artefacts = useTool<ArtefactList>(
    "list_artefacts",
    { repo, kind: "design" },
    String(tick),
    enabled,
  );
  const questionList = useTool<QuestionList>("list_questions", { repo }, String(tick), enabled);
  const questions = questionList.data?.repo === repo ? questionList.data.questions : [];
  const backlogData = useTool<BacklogResponse>("backlog_get", { repo }, String(tick), enabled);
  const backlogLoaded = backlogData.data?.repo === repo ? backlogData.data : null;
  const backlog = useMemo(
    () => featureBacklog(backlogLoaded?.backlog.items ?? null, backlogLoaded?.issues ?? {}),
    [backlogLoaded],
  );
  useLiveRefresh(repo ? [repo] : [], reload);
  const loaded = data?.repo === repo ? data : null;
  const designs =
    artefacts.data?.repo === repo
      ? artefacts.data.artefacts.map((a) => ({ id: a.id, name: a.name }))
      : [];

  const [base, setBase] = useState<Fonctionnel | null>(null);
  const [draft, setDraft] = useState<Fonctionnel | null>(null);
  const [sha, setSha] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [inside, setInside] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [mode, setMode] = useState<"ensemble" | "carte">("ensemble");
  const enter = (block: string | null, feature: string | null = null) => {
    setFocus(feature);
    setInside(block);
  };
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const shaRef = useRef(sha);
  shaRef.current = sha;

  // Nouvelle lecture : le brouillon repart du dépôt, sauf modifications en cours (on signale
  // alors que le document a changé ailleurs, par un coéquipier ou une IA).
  useEffect(() => {
    if (!loaded) return;
    if (dirtyRef.current && loaded.sha !== shaRef.current) {
      setStale(true);
      return;
    }
    if (dirtyRef.current) return;
    const doc = prepare(loaded.fonctionnel);
    setBase(doc);
    setDraft(doc);
    setSha(loaded.sha);
    setStale(false);
  }, [loaded]);

  const discard = () => {
    const doc = prepare(loaded?.fonctionnel ?? null);
    setBase(doc);
    setDraft(doc);
    setSha(loaded?.sha ?? null);
    setStale(false);
    setSaveError(null);
  };

  const save = async () => {
    if (!repo || !draft) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await cadence.call<{ sha: string; fonctionnel: Fonctionnel }>(
        "fonctionnel_save",
        { repo, sha, fonctionnel: draft },
      );
      const doc = prepare(res.fonctionnel);
      setBase(doc);
      setDraft(doc);
      setSha(res.sha);
      setStale(false);
      void cadence.notify("Architecture fonctionnelle enregistrée dans le dépôt.", "success");
      reload();
    } catch (e) {
      setSaveError(isCadenceError(e) ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const block = draft?.blocks.find((b) => b.id === inside) ?? null;
  // État des issues liées aux fonctionnalités et aux éléments de leur backlog.
  const issues = useMemo(
    () => ({ ...(backlogLoaded?.issues ?? {}), ...(loaded?.issues ?? {}) }),
    [backlogLoaded, loaded],
  );
  // L'IA lit le dépôt : elle ne part que d'un document enregistré.
  const saved = !!loaded?.exists && !dirty;
  const ai = (action: string, context: unknown) =>
    void cadence.runAction(action, context).catch(notifyError);

  let body: ReactNode;
  if (error)
    body = (
      <Padded>
        <ToolError message={error.message} />
      </Padded>
    );
  else if (repos && repos.length === 0)
    body = (
      <Padded>
        <NoRepos />
      </Padded>
    );
  else if (!repo)
    body = (
      <Padded>
        <EmptyCard icon="pen" title="Choisissez un dépôt">
          L'architecture fonctionnelle est propre à chaque dépôt : sélectionnez-en un dans le
          sélecteur de la barre du plugin.
        </EmptyCard>
      </Padded>
    );
  else if (loadError && !loaded)
    body = (
      <Padded>
        <ToolError message={loadError.message} />
      </Padded>
    );
  else if (!loaded)
    body = (
      <Padded>
        {loading ? <Loading label="Lecture de l'architecture fonctionnelle…" /> : null}
      </Padded>
    );
  else if (!draft)
    body = (
      <Padded>
        <Start
          onPick={() => setDraft(starterDoc())}
          onEmpty={() => setDraft(emptyDoc())}
          onDraft={() => ai("rediger-fonctionnel", redactionContext(repo))}
        />
      </Padded>
    );
  else if (block)
    body = (
      <Bloc
        key={block.id}
        repo={repo}
        doc={draft}
        block={block}
        issues={issues}
        services={loaded.services}
        designs={designs}
        saved={saved}
        initialFeature={focus}
        onChange={setDraft}
        onBack={() => enter(null)}
      />
    );
  else
    body = (
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-line px-5 py-2">
          <SegmentedTabs
            items={[
              { id: "ensemble", label: "Vue d'ensemble" },
              { id: "carte", label: "Carte des blocs" },
            ]}
            value={mode}
            onChange={setMode}
            label="Affichage"
          />
          <span className="text-caption text-tx3">
            {mode === "ensemble"
              ? "Cliquez une fonctionnalité, une sous-catégorie ou un bloc pour le modifier ; les maquettes s'ouvrent et se dessinent d'ici."
              : "Ajoutez, placez et reliez les blocs ; la flèche d'un bloc l'ouvre."}
          </span>
        </div>
        <div className="min-h-0 grow">
          {mode === "ensemble" ? (
            <Ensemble
              repo={repo}
              doc={draft}
              issues={issues}
              questions={questions}
              services={loaded.services}
              designs={designs}
              saved={saved}
              onChange={setDraft}
              onEdit={(block, feature) => enter(block, feature ?? null)}
            />
          ) : (
            <ReactFlowProvider>
              <Carte
                doc={draft}
                issues={issues}
                services={loaded.services}
                onChange={setDraft}
                onEnter={(id) => enter(id)}
              />
            </ReactFlowProvider>
          )}
        </div>
      </div>
    );

  const needSave = dirty ? "Enregistrez d'abord vos modifications : l'IA lit le dépôt" : undefined;

  return (
    <FeatureBacklogContext.Provider value={backlog}>
      <div className="flex h-full flex-col">
        <PageHeader
          icon="pen"
          title="Architecture fonctionnelle"
          subtitle={
            loaded && (
              <span className="mono text-caption text-tx3">
                {repo} · {loaded.branch} · {loaded.markdown_path}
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
              disabled={!saved}
              title={
                needSave ??
                "L'IA complète blocs, pages, fonctionnalités et données à partir des documents du projet"
              }
              onClick={() => repo && ai("rediger-fonctionnel", redactionContext(repo, inside))}
            >
              Rédiger avec l'IA
            </Button>
          )}
          {draft && (
            <Button
              size="sm"
              variant="ghost"
              icon="sparkle"
              disabled={!saved || draft.blocks.every((b) => b.features.length === 0)}
              title={
                needSave ??
                "L'IA note sur 20 le besoin client de chaque fonctionnalité, bloc par bloc, d'après les documents du projet ; vous validez"
              }
              onClick={() => repo && ai("noter-besoin", redactionContext(repo, inside))}
            >
              Noter le besoin avec l'IA
            </Button>
          )}
          {draft && (
            <Button
              size="sm"
              icon="sparkle"
              disabled={!saved}
              title={
                needSave ??
                "L'IA détaille les fonctionnalités en éléments du backlog (exigences précises) ; vous validez avant l'enregistrement"
              }
              onClick={() => repo && ai("rediger-backlog", featuresContext(repo, inside))}
            >
              Rédiger le backlog avec l'IA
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
              aria-label="Voir FONCTIONNEL.md sur GitHub"
              title="Voir FONCTIONNEL.md sur GitHub"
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
                L'architecture fonctionnelle a été modifiée dans le dépôt (par un coéquipier ou une
                IA) pendant que vous la modifiiez.{" "}
                <button type="button" className="font-semibold underline" onClick={discard}>
                  Recharger la version du dépôt
                </button>{" "}
                (vos modifications seront perdues).
              </Callout>
            )}
            {saveError && <Callout tone="danger">{saveError}</Callout>}
          </div>
        )}
        <main className="min-h-0 grow">{body}</main>
      </div>
    </FeatureBacklogContext.Provider>
  );
}

const Padded = ({ children }: { children: ReactNode }) => (
  <div className="h-full overflow-y-auto p-5">{children}</div>
);

/** Pas encore d'architecture fonctionnelle : modèle de départ, IA, ou carte vide. */
function Start({
  onPick,
  onEmpty,
  onDraft,
}: {
  onPick: () => void;
  onEmpty: () => void;
  onDraft: () => void;
}) {
  const starter = starterDoc();
  return (
    <div className="flex flex-col gap-4">
      <EmptyCard icon="pen" title="Pas encore d'architecture fonctionnelle">
        Décrivez le produit tel que les utilisateurs le vivent : de gros blocs (espace client,
        back-office, API, stockage…) reliés par leurs flux, puis dans chaque bloc les pages, les
        fonctionnalités en user stories, les droits de chaque rôle et les données. Les IA s'en
        servent pour proposer les issues, le planning et les maquettes.
      </EmptyCard>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
        <Card className="flex flex-col gap-2 p-[15px]">
          <div className="text-body font-semibold">Application web classique</div>
          <p className="text-body-sm leading-[1.5] text-tx2">
            Rôles client et administrateur, cinq blocs reliés : à renommer et à détailler.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {starter.blocks.map((b) => (
              <span
                key={b.id}
                className="inline-flex items-center gap-1.5 rounded-badge border border-line px-2 py-0.5 text-caption text-tx2"
              >
                <span
                  className="size-2 rounded-full"
                  style={{ background: blockColor(starter, b) }}
                />
                {b.name}
              </span>
            ))}
          </div>
          <Button size="xs" variant="secondary" className="mt-auto self-start" onClick={onPick}>
            Partir de ce modèle
          </Button>
        </Card>
        <Card className="flex flex-col gap-2 p-[15px]">
          <div className="text-body font-semibold">Rédiger avec l'IA</div>
          <p className="text-body-sm leading-[1.5] text-tx2">
            L'IA lit les documents du projet (cahier des charges, comptes-rendus…), propose blocs,
            rôles, pages et fonctionnalités, et n'enregistre qu'après votre accord.
          </p>
          <Button size="xs" icon="sparkle" className="mt-auto self-start" onClick={onDraft}>
            Rédiger avec l'IA
          </Button>
        </Card>
        <Card className="flex flex-col justify-center gap-2 p-[15px]">
          <div className="text-body font-semibold">Carte vide</div>
          <p className="text-body-sm text-tx2">Poser soi-même blocs, rôles et flux.</p>
          <Button size="xs" variant="ghost" className="self-start" onClick={onEmpty}>
            Commencer vide
          </Button>
        </Card>
      </div>
    </div>
  );
}
