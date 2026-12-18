/**
 * Bloc-notes : idées, brouillons et pense-bêtes de l'équipe, en Markdown libre. Liste à gauche
 * (recherche, étiquettes, épinglées d'abord), éditeur à droite (titre, étiquettes, texte ;
 * « Écrire » / « Aperçu »). Enregistrement automatique quelques secondes après la dernière
 * frappe, et en changeant de note : un commit de `Notes/notes.json` (et `NOTES.md`) sur la branche
 * par défaut (`save_note`) ; une note modifiée ailleurs entre-temps est signalée au lieu d'être
 * écrasée. « Créer des issues » envoie la note à l'action `extraire-issues`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import { Badge, Button, Callout, Icon, Input, Textarea, cn } from "@cadence/ui";
import { EmptyCard, Loading, NoRepos, PageHeader, SegmentedTabs, ToolError } from "../components";
import { documentContext } from "../issues";
import { Markdown } from "../MarkdownText";
import {
  allTags,
  filterNotes,
  noteExcerpt,
  noteTitle,
  parseTags,
  sortNotes,
  type Note,
  type NoteList,
} from "../notes";
import { formatAgo } from "../planning";
import { useLiveRefresh } from "../useLiveRefresh";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";

/** Délai d'inactivité avant l'enregistrement automatique. */
const AUTOSAVE_MS = 2500;

interface Draft {
  /** `null` : nouvelle note, pas encore enregistrée. */
  id: string | null;
  title: string;
  body: string;
  tags: string;
  pinned: boolean;
  /** Version modifiée (`updated_at`), pour refuser d'écraser une modification faite ailleurs. */
  base: string | null;
}

const draftOf = (n: Note): Draft => ({
  id: n.id,
  title: n.title,
  body: n.body,
  tags: (n.tags ?? []).join(", "),
  pinned: !!n.pinned,
  base: n.updated_at,
});

const emptyDraft = (): Draft => ({
  id: null,
  title: "",
  body: "",
  tags: "",
  pinned: false,
  base: null,
});

export function NotesView() {
  const { repos, repo, ready, error } = useSelection();
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const enabled = ready && repo !== null;
  const {
    data,
    error: loadError,
    loading,
  } = useTool<NoteList>("list_notes", { repo }, String(tick), enabled);
  useLiveRefresh(repo ? [repo] : [], reload);
  const loaded = data?.repo === repo ? data : null;

  // Notes affichées : la liste lue, plus les notes enregistrées depuis (sans attendre la relecture).
  const [saved, setSaved] = useState<Record<string, Note>>({});
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    setSaved({});
    setRemoved(new Set());
  }, [loaded]);
  const notes = sortNotes(
    [
      ...(loaded?.notes ?? []).map((n) => saved[n.id] ?? n),
      ...Object.values(saved).filter((n) => !loaded?.notes.some((m) => m.id === n.id)),
    ].filter((n) => !removed.has(n.id)),
  );

  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<"idle" | "dirty" | "saving" | "saved">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [mode, setMode] = useState<"ecrire" | "apercu">("ecrire");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const savingRef = useRef(false);

  const current = draft?.id ? notes.find((n) => n.id === draft.id) : undefined;

  /** Enregistre le brouillon s'il a changé ; rend la note enregistrée (ou `null`). */
  const flush = useCallback(async (): Promise<Note | null> => {
    const d = draftRef.current;
    if (!repo || !d || savingRef.current) return null;
    const blank = !d.title.trim() && !d.body.trim();
    if (d.id === null && blank) return null;
    savingRef.current = true;
    setStatus("saving");
    setSaveError(null);
    try {
      const res = await cadence.call<{ note: Note }>("save_note", {
        repo,
        ...(d.id ? { id: d.id, base_updated_at: d.base } : {}),
        title: d.title,
        body: d.body,
        pinned: d.pinned,
        tags: parseTags(d.tags),
      });
      setSaved((s) => ({ ...s, [res.note.id]: res.note }));
      // Le brouillon a pu changer pendant l'enregistrement : on ne garde que l'id et la version.
      setDraft((cur) =>
        cur && (cur.id === d.id || cur.id === null)
          ? { ...cur, id: res.note.id, base: res.note.updated_at }
          : cur,
      );
      const still = draftRef.current;
      setStatus(
        still && (still.title !== d.title || still.body !== d.body || still.tags !== d.tags)
          ? "dirty"
          : "saved",
      );
      return res.note;
    } catch (e) {
      setSaveError(isCadenceError(e) ? e.message : String(e));
      setStatus("dirty");
      return null;
    } finally {
      savingRef.current = false;
    }
  }, [repo]);

  // Enregistrement automatique après quelques secondes sans frappe.
  useEffect(() => {
    if (status !== "dirty" || saveError) return;
    const t = setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [draft, status, saveError, flush]);
  // En quittant la page, ce qui n'est pas enregistré part tout de suite.
  useEffect(() => () => void flush(), [flush]);

  const edit = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setStatus("dirty");
  };
  const open = async (n: Note | null) => {
    if (status === "dirty") await flush();
    setSaveError(null);
    setConfirmDelete(false);
    setMode(n && n.body.trim() ? "apercu" : "ecrire");
    setDraft(n ? draftOf(n) : emptyDraft());
    setStatus("idle");
  };
  const remove = async () => {
    const d = draftRef.current;
    if (!repo || !d) return;
    if (d.id) {
      try {
        await cadence.call("delete_note", { repo, id: d.id });
        setRemoved((s) => new Set([...s, d.id!]));
      } catch (e) {
        setSaveError(isCadenceError(e) ? e.message : String(e));
        return;
      }
    }
    setDraft(null);
    setStatus("idle");
    setConfirmDelete(false);
  };
  const toIssues = async () => {
    const note = status === "dirty" ? ((await flush()) ?? current) : current;
    const d = draftRef.current;
    if (!repo || !d) return;
    const text = [d.title.trim() && `# ${d.title.trim()}`, d.body.trim()]
      .filter(Boolean)
      .join("\n\n");
    const ctx = documentContext(repo, { text });
    if (!ctx || !note) return;
    void cadence
      .runAction("extraire-issues", ctx)
      .catch((e: unknown) => cadence.notify(isCadenceError(e) ? e.message : String(e), "error"));
  };

  const tags = allTags(notes);
  const shown = filterNotes(notes, query, tag);

  let body;
  if (error) body = <ToolError message={error.message} />;
  else if (repos && repos.length === 0) body = <NoRepos />;
  else if (!repo)
    body = (
      <EmptyCard icon="pen" title="Choisissez un dépôt">
        Le bloc-notes est propre à chaque dépôt : sélectionnez-en un dans le sélecteur de la barre
        du plugin.
      </EmptyCard>
    );
  else if (loadError && !loaded) body = <ToolError message={loadError.message} />;
  else if (!loaded) body = loading ? <Loading label="Lecture du bloc-notes…" /> : null;

  const statusLabel =
    status === "saving"
      ? "Enregistrement…"
      : status === "dirty"
        ? "Modifications non enregistrées"
        : status === "saved" && current
          ? `Enregistré ${formatAgo(current.updated_at)}`
          : current
            ? `Modifiée ${formatAgo(current.updated_at)}`
            : "";

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        icon="pen"
        title="Bloc-notes"
        subtitle={
          loaded && (
            <span className="mono text-caption text-tx3">
              {repo} · {loaded.branch} · {loaded.path}
            </span>
          )
        }
      >
        <Button
          size="sm"
          variant="primary"
          icon="plus"
          disabled={!loaded}
          onClick={() => void open(null)}
        >
          Nouvelle note
        </Button>
        {loaded && loaded.total > 0 && (
          <Button
            size="sm"
            variant="ghost"
            icon="github"
            iconOnly
            aria-label="Voir NOTES.md sur GitHub"
            title="Voir NOTES.md sur GitHub"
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
      {body ? (
        <div className="p-5">{body}</div>
      ) : (
        <div className="flex min-h-0 grow max-[760px]:flex-col">
          <aside className="flex w-[320px] shrink-0 flex-col border-r border-line max-[760px]:max-h-[40%] max-[760px]:w-full max-[760px]:border-r-0 max-[760px]:border-b">
            <div className="flex flex-col gap-2 border-b border-line p-3">
              <Input
                size="md"
                placeholder="Rechercher dans les notes…"
                aria-label="Rechercher dans les notes"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {tags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={tag === t}
                      onClick={() => setTag(tag === t ? "" : t)}
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-tiny",
                        tag === t
                          ? "border-clay-line bg-clay-d text-tx"
                          : "border-line text-tx3 hover:text-tx2",
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="min-h-0 grow overflow-y-auto">
              {draft?.id === null && (
                <NoteRow
                  title={draft.title.trim() || "Nouvelle note"}
                  excerpt="pas encore enregistrée"
                  meta=""
                  active
                  onClick={() => {}}
                />
              )}
              {shown.map((n) => (
                <NoteRow
                  key={n.id}
                  title={noteTitle(
                    n.id === draft?.id ? { title: draft.title, body: draft.body } : n,
                  )}
                  excerpt={noteExcerpt(n)}
                  meta={`${n.author || "?"} · ${formatAgo(n.updated_at)}`}
                  pinned={!!n.pinned}
                  active={n.id === draft?.id}
                  onClick={() => void open(n)}
                />
              ))}
              {notes.length === 0 && draft === null && (
                <p className="p-4 text-body-sm leading-[1.6] text-tx3">
                  Aucune note. Notez vos idées, brouillons et pense-bêtes : ils sont partagés avec
                  l'équipe et rangés dans le dépôt.
                </p>
              )}
              {notes.length > 0 && shown.length === 0 && (
                <p className="p-4 text-body-sm text-tx3">Aucune note ne correspond.</p>
              )}
            </div>
          </aside>
          <section className="flex min-w-0 grow flex-col">
            {draft ? (
              <>
                <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2">
                  <SegmentedTabs
                    items={[
                      { id: "ecrire", label: "Écrire" },
                      { id: "apercu", label: "Aperçu" },
                    ]}
                    value={mode}
                    onChange={setMode}
                    label="Affichage de la note"
                  />
                  <span
                    className={cn("text-caption", status === "dirty" ? "text-amber" : "text-tx3")}
                  >
                    {statusLabel}
                  </span>
                  <div className="grow" />
                  <Button
                    size="xs"
                    variant={draft.pinned ? "secondary" : "ghost"}
                    icon="check"
                    onClick={() => edit({ pinned: !draft.pinned })}
                    title="Garder la note en haut de la liste"
                  >
                    {draft.pinned ? "Épinglée" : "Épingler"}
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    icon="sparkle"
                    disabled={!draft.body.trim() && !draft.title.trim()}
                    title="L'IA propose des issues à partir de cette note ; vous validez avant toute création"
                    onClick={() => void toIssues()}
                  >
                    Créer des issues
                  </Button>
                  {confirmDelete ? (
                    <>
                      <Button size="xs" variant="quiet" onClick={() => setConfirmDelete(false)}>
                        Garder
                      </Button>
                      <Button size="xs" variant="danger" onClick={() => void remove()}>
                        Supprimer la note
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="xs"
                      variant="ghost"
                      icon="close"
                      onClick={() => setConfirmDelete(true)}
                    >
                      Supprimer
                    </Button>
                  )}
                </div>
                {saveError && (
                  <div className="border-b border-line px-5 py-2">
                    <Callout tone="danger">
                      {saveError}{" "}
                      <button
                        type="button"
                        className="font-semibold underline"
                        onClick={() => {
                          setSaveError(null);
                          reload();
                          setDraft(null);
                          setStatus("idle");
                        }}
                      >
                        Recharger les notes
                      </button>{" "}
                      (copiez d'abord votre texte si besoin).
                    </Callout>
                  </div>
                )}
                <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-6 py-5">
                  <input
                    className="bg-transparent font-display text-[21px] font-semibold text-tx outline-none placeholder:text-tx3"
                    placeholder="Titre (facultatif)"
                    aria-label="Titre de la note"
                    value={draft.title}
                    onChange={(e) => edit({ title: e.target.value })}
                  />
                  <div className="flex items-center gap-2">
                    <Icon name="tag" size={13} className="text-tx3" />
                    <input
                      className="min-w-0 grow bg-transparent text-caption text-tx2 outline-none placeholder:text-tx3"
                      placeholder="Étiquettes, séparées par des virgules (idée, client, à creuser…)"
                      aria-label="Étiquettes"
                      value={draft.tags}
                      onChange={(e) => edit({ tags: e.target.value })}
                    />
                    {current && (
                      <span className="shrink-0 text-tiny text-tx3">
                        {current.author || "?"} · créée {formatAgo(current.created_at)}
                      </span>
                    )}
                  </div>
                  {mode === "ecrire" ? (
                    <Textarea
                      aria-label="Texte de la note (Markdown)"
                      autoFocus={draft.id === null}
                      className="min-h-[360px] grow text-body leading-[1.65]"
                      placeholder={
                        "Écrivez librement : idées, brouillon, liste à puces…\n\nMarkdown : # titre, - liste, - [ ] case, **gras**."
                      }
                      value={draft.body}
                      onChange={(e) => edit({ body: e.target.value })}
                      onBlur={() => status === "dirty" && void flush()}
                      onKeyDown={(e) => {
                        if (e.key === "s" && (e.metaKey || e.ctrlKey)) {
                          e.preventDefault();
                          void flush();
                        }
                      }}
                    />
                  ) : draft.body.trim() ? (
                    <div
                      className="cursor-text"
                      onDoubleClick={() => setMode("ecrire")}
                      title="Double-clic pour modifier"
                    >
                      <Markdown source={draft.body} />
                    </div>
                  ) : (
                    <p className="text-body-sm text-tx3">Note vide.</p>
                  )}
                </div>
              </>
            ) : (
              <div className="flex grow items-center justify-center p-6">
                <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
                  <Icon name="pen" size={22} className="text-tx3" />
                  <p className="text-body-sm leading-[1.6] text-tx3">
                    Choisissez une note, ou commencez-en une. Elle s'enregistre toute seule dans le
                    dépôt, partagée avec l'équipe ; « Créer des issues » transforme une idée mûre en
                    issues.
                  </p>
                  <Button size="sm" variant="secondary" icon="plus" onClick={() => void open(null)}>
                    Nouvelle note
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function NoteRow({
  title,
  excerpt,
  meta,
  pinned,
  active,
  onClick,
}: {
  title: string;
  excerpt: string;
  meta: string;
  pinned?: boolean;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full flex-col gap-0.5 border-b border-line px-3.5 py-2.5 text-left",
        active ? "bg-clay-d" : "hover:bg-p2",
      )}
    >
      <span className="flex items-center gap-1.5">
        {pinned && <Badge tone="clay">épinglée</Badge>}
        <span className="min-w-0 truncate text-body-sm font-medium text-tx">{title}</span>
      </span>
      {excerpt && (
        <span className="line-clamp-2 text-caption leading-[1.45] text-tx3">{excerpt}</span>
      )}
      {meta && <span className="text-tiny text-tx3">{meta}</span>}
    </button>
  );
}
