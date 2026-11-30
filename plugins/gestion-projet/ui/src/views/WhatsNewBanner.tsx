/**
 * « Depuis votre dernière visite » (écran Sprint) : synthèse de l'outil `whats_new` — releases
 * livrées, issues terminées, PR fusionnées, réponses du client, nouvelles issues, puis les alertes
 * (PR à la CI rouge, PR en attente de revue).
 *
 * La dernière visite est gardée par dépôt dans le navigateur : à la première ouverture, rien n'est
 * affiché (la date du jour est retenue) ; ensuite la synthèse couvre tout ce qui a changé depuis le
 * dernier « Marquer comme vu ». Sans stockage, la synthèse ne s'affiche pas.
 */
import { useEffect, useState } from "react";
import { cadence } from "@cadence/plugin-sdk";
import { Badge, Button, Card, Icon } from "@cadence/ui";
import { newsLines, type NewsItem, type NewsLine, type WhatsNew } from "../domain";
import { issueRoute } from "../issues";
import { formatAgo } from "../planning";
import { useTool } from "../useTool";

const VISITS_KEY = "gestion-projet.dernieres-visites";
/** Éléments montrés par ligne avant « +n ». */
const SHOWN = 5;

function readVisits(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(VISITS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Retient la visite ; faux si le stockage est indisponible. */
function writeVisit(repo: string, at: string): boolean {
  try {
    const visits = readVisits();
    visits[repo.toLowerCase()] = at;
    window.localStorage.setItem(VISITS_KEY, JSON.stringify(visits));
    return true;
  } catch {
    return false;
  }
}

export function WhatsNewBanner({ repo, refreshKey }: { repo: string; refreshKey: string }) {
  // Dernière visite lue à l'ouverture de l'écran (les relectures ne la déplacent pas).
  const [since, setSince] = useState<string | null>(null);
  useEffect(() => {
    const known = readVisits()[repo.toLowerCase()] ?? null;
    setSince(known);
    if (!known) writeVisit(repo, new Date().toISOString());
  }, [repo]);
  const { data } = useTool<WhatsNew>(
    "whats_new",
    { repo, since: since ?? "" },
    refreshKey,
    !!since,
  );
  if (!since || !data || data.repo !== repo) return null;
  const lines = newsLines(data);
  if (lines.length === 0) return null;
  const seen = () => {
    writeVisit(repo, data.now);
    setSince(null);
  };
  return (
    <Card className="flex flex-col gap-2.5 px-[15px] py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="sparkle" size={14} className="text-clay" />
        <h3 className="text-body">Depuis votre dernière visite</h3>
        <span className="text-caption text-tx3" title={data.since}>
          {formatAgo(data.since)}
        </span>
        <div className="grow" />
        <Button size="xs" variant="ghost" icon="check" onClick={seen}>
          Marquer comme vu
        </Button>
      </div>
      <div className="flex flex-col gap-1.5">
        {lines.map((line) => (
          <NewsRow key={line.key} repo={repo} line={line} />
        ))}
      </div>
      {data.errors?.map((e) => (
        <p key={e} className="text-caption text-tx3">
          {e}
        </p>
      ))}
    </Card>
  );
}

function NewsRow({ repo, line }: { repo: string; line: NewsLine }) {
  const open = (item: NewsItem) => {
    if (line.kind === "issue")
      void cadence.navigate("issue", issueRoute({ repo, number: item.number }, "sprint"));
    else void cadence.navigate("pull-requests");
  };
  const rest = line.items.length - SHOWN;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge tone={line.tone}>{line.label}</Badge>
      {line.items.slice(0, SHOWN).map((item) => (
        <button
          key={`${item.number}-${item.title}`}
          type="button"
          onClick={() => open(item)}
          className="max-w-[260px] truncate text-caption text-tx2 hover:text-clay"
          title={item.title}
        >
          {item.number > 0 ? <span className="mono text-tx3">#{item.number} </span> : null}
          {item.title}
        </button>
      ))}
      {rest > 0 && <span className="text-caption text-tx3">+{rest}</span>}
    </div>
  );
}
