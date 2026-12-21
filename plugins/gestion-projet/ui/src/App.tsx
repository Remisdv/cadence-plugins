import { useEffect, useState, type ReactNode } from "react";
import { cadence, isCadenceError, type Route } from "@cadence/plugin-sdk";
import { Callout, Spinner } from "@cadence/ui";
import { isViewId } from "./domain";
import { ViewBoundary } from "./ViewBoundary";
import { ArchitectureView } from "./views/ArchitectureView";
import { ArtefactsView } from "./views/ArtefactsView";
import { BacklogView } from "./views/BacklogView";
import { CategoriesView } from "./views/CategoriesView";
import { DocumentsView } from "./views/DocumentsView";
import { FonctionnelView } from "./views/FonctionnelView";
import { IssuesView } from "./views/IssuesView";
import { IssueView } from "./views/IssueView";
import { NotesView } from "./views/NotesView";
import { PlanningView } from "./views/PlanningView";
import { PullRequestsView } from "./views/PullRequestsView";
import { QuestionsView } from "./views/QuestionsView";
import { ReunionsView } from "./views/ReunionsView";
import { RoadmapView } from "./views/RoadmapView";
import { SetupReposView } from "./views/SetupReposView";
import { SprintView } from "./views/SprintView";
import { VersionsView } from "./views/VersionsView";

/** Route affichée : fournie par Cadence à la poignée de main, puis suivie (barre du plugin). */
export function App() {
  const [route, setRoute] = useState<Route | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    cadence
      .ready()
      .then((hello) => setRoute(hello.route))
      .catch((e: unknown) => setError(isCadenceError(e) ? e.message : String(e)));
    return cadence.onRoute(setRoute);
  }, []);

  if (error) {
    return (
      <div className="p-6">
        <Callout tone="danger">{error}</Callout>
      </div>
    );
  }
  if (!route) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner size={18} />
      </div>
    );
  }

  // Une clé par vue : changer d'écran repart d'un filet de sécurité neuf.
  return (
    <ViewBoundary key={route.view}>
      <Screen route={route} />
    </ViewBoundary>
  );
}

/** Écran de la route. */
function Screen({ route }: { route: Route }): ReactNode {
  const id = route.view;
  switch (id) {
    case "sprint":
      return <SprintView />;
    case "issues":
      return <IssuesView />;
    case "mes-issues":
      // Clé propre : passer de « Issues » à « Mes issues » remet les filtres à zéro.
      return <IssuesView key="mine" mine />;
    case "issue":
      return <IssueView params={route.params ?? {}} />;
    case "categories":
      return <CategoriesView params={route.params ?? {}} />;
    case "roadmap":
      return <RoadmapView />;
    case "versions":
      return <VersionsView params={route.params ?? {}} />;
    case "planning":
      return <PlanningView />;
    case "notes":
      return <NotesView />;
    case "documents":
      return <DocumentsView params={route.params ?? {}} />;
    case "reunions":
      return <ReunionsView />;
    case "questions":
      return <QuestionsView />;
    case "fonctionnel":
      return <FonctionnelView />;
    case "backlog":
      return <BacklogView params={route.params ?? {}} />;
    case "architecture":
      return <ArchitectureView />;
    case "designs":
      // Vue « Artefacts » (identifiant historique gardé pour les routes enregistrées) ;
      // `{ artefact }` ouvre directement un artefact (maquette d'une page fonctionnelle).
      return <ArtefactsView params={route.params ?? {}} />;
    case "pull-requests":
      return <PullRequestsView />;
    case "setup-depots":
      return <SetupReposView />;
  }
  return (
    <div className="p-6">
      <Callout tone="warning">
        Vue inconnue : « {id} »{isViewId(id) ? "" : " (absente du plugin)"}.
      </Callout>
    </div>
  );
}
