/**
 * Écran « Réunions » : les réunions du projet, à venir et passées, et leur compte-rendu (ordre du
 * jour, notes, décisions, actions avec responsable et échéance, documents liés). Chaque fiche est
 * un fichier Markdown du dépôt (`<documents>/Réunions/AAAA-MM-JJ-titre.md`, commit direct sur la
 * branche par défaut) : partagée avec l'équipe, lisible sur GitHub et dans « Documents ». Les IA
 * la lisent (`list_reunions`, `get_reunion`) pour savoir qui fait quoi ; « Rédiger avec l'IA »
 * (skill `rediger-compte-rendu`) met en forme des notes brutes et n'enregistre qu'après accord.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cadence, isCadenceError, pastedImage } from "@cadence/plugin-sdk";
import {
  Badge,
  Button,
  Callout,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Field,
  Icon,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  PastedImages,
  Select,
  Textarea,
  cn,
  usePastedImages,
} from "@cadence/ui";
import { EmptyCard, Loading, NoRepos, PageHeader, ToolError } from "../components";
import { UserAvatar } from "../AssigneePicker";
import type { DocList } from "../docs";
import {
  KINDS,
  cleanReunion,
  durationLabel,
  emptyReunion,
  groupReunions,
  isoDay,
  kindLabel,
  knownPeople,
  longDay,
  nextReunion,
  reunionContext,
  sameReunion,
  samePerson,
  shortDay,
  type OpenAction,
  type Reunion,
  type ReunionDetail,
  type ReunionList,
  type ReunionSummary,
  type SavedReunion,
} from "../reunions";
import { useAssignees } from "../useAssignees";
import { useLiveRefresh } from "../useLiveRefresh";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";

const message = (e: unknown) => (isCadenceError(e) ? e.message : String(e));

/** Fiche ouverte : réunion enregistrée, ou brouillon pas encore enregistré. */
type Open = { kind: "saved"; id: string } | { kind: "draft"; draft: Reunion; n: number } | null;

const KIND_TONE: Record<string, "clay" | "blue" | "purple" | "green" | "amber" | "muted"> = {
  interne: "muted",
  client: "clay",
  copil: "purple",
  sprint: "blue",
  atelier: "green",
  autre: "muted",
};

const DURATIONS = [15, 30, 45, 60, 90, 120, 180];

export function ReunionsView() {
  const { repos, repo, ready, error } = useSelection();
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const list = useTool<ReunionList>(
    "list_reunions",
    { repo },
    String(tick),
    ready && repo !== null,
  );
  useLiveRefresh(repo ? [repo] : [], reload);
  const data = list.data?.repo === repo ? list.data : null;
  const today = data?.today ?? isoDay(new Date());
  const team = useAssignees(repo ? [repo] : [], repo !== null);
  const logins = useMemo(
    () => (repo ? (team.byRepo[repo] ?? []).map((a) => a.login) : []),
    [team, repo],
  );
  const people = useMemo(() => knownPeople(logins, data?.reunions ?? []), [logins, data]);
  const docs = useTool<DocList>("docs_list", { repo }, String(tick), ready && repo !== null);
  const docPaths = useMemo(
    () =>
      (docs.data?.repo === repo ? docs.data.entries : [])
        .filter((e) => !e.folder && !e.path.startsWith("Réunions/"))
        .map((e) => e.path),
    [docs.data, repo],
  );

  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState<Open>(null);
  const [aiFor, setAiFor] = useState<{ id: string | null; title: string | null } | null>(null);
  // Fiche modifiée et pas enregistrée : changer de fiche demande confirmation.
  const dirty = useRef(false);
  const [pending, setPending] = useState<Open | undefined>(undefined);
  const draftCount = useRef(0);

  // Changement de dépôt : rien d'ouvert.
  useEffect(() => {
    setOpen(null);
    dirty.current = false;
  }, [repo]);

  const go = (next: Open) => {
    if (dirty.current) setPending(next);
    else setOpen(next);
  };
  const newDraft = (draft: Reunion) => {
    draftCount.current += 1;
    go({ kind: "draft", draft, n: draftCount.current });
  };

  const groups = useMemo(
    () => groupReunions(data?.reunions ?? [], { query, kind }),
    [data, query, kind],
  );
  const selectedId = open?.kind === "saved" ? open.id : null;

  let main: ReactNode;
  if (error) main = <ToolError message={error.message} />;
  else if (repos && repos.length === 0) main = <NoRepos />;
  else if (!repo)
    main = (
      <EmptyCard icon="book" title="Choisissez un dépôt">
        Les réunions sont rangées dans le dépôt actif : sélectionnez-en un dans la barre du plugin.
      </EmptyCard>
    );
  else if (list.error) main = <ToolError message={list.error.message} />;
  else if (!data) main = <Loading label="Lecture des réunions…" />;
  else if (open)
    main = (
      <Fiche
        key={open.kind === "saved" ? open.id : `draft-${open.n}`}
        repo={repo}
        open={open}
        today={today}
        people={people}
        docPaths={docPaths}
        onDirty={(d) => {
          dirty.current = d;
        }}
        onSaved={(id) => {
          dirty.current = false;
          setOpen({ kind: "saved", id });
          reload();
        }}
        onDeleted={() => {
          dirty.current = false;
          setOpen(null);
          reload();
        }}
        onClose={() => go(null)}
        onPlanNext={(r) => newDraft(nextReunion(r, today))}
        onAi={(id, title) => setAiFor({ id, title })}
      />
    );
  else
    main = (
      <Overview
        repo={repo}
        data={data}
        onOpen={(id) => go({ kind: "saved", id })}
        onNew={() => newDraft(emptyReunion(today))}
        onChanged={reload}
      />
    );

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        icon="book"
        title="Réunions"
        subtitle={repo && <span className="mono text-caption text-tx3">{data?.dir ?? repo}</span>}
      >
        <Button
          size="sm"
          variant="ghost"
          icon="sparkle"
          disabled={!repo}
          onClick={() => setAiFor({ id: null, title: null })}
        >
          Compte-rendu depuis des notes
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon="plus"
          disabled={!data}
          onClick={() => newDraft(emptyReunion(today))}
        >
          Nouvelle réunion
        </Button>
      </PageHeader>
      <div className="flex min-h-0 grow">
        {data && (
          <aside className="flex w-[300px] shrink-0 flex-col border-r border-line">
            <div className="flex flex-col gap-2 border-b border-line p-3">
              <Input
                size="sm"
                placeholder="Chercher (titre, personne, décision…)"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Chercher une réunion"
              />
              <Select
                size="sm"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                aria-label="Type"
              >
                <option value="">Tous les types</option>
                {KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </Select>
            </div>
            <nav className="min-h-0 grow overflow-y-auto p-2">
              <button
                type="button"
                onClick={() => go(null)}
                className={cn(
                  "mb-2 flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-body-sm",
                  open === null ? "bg-p3 text-tx" : "text-tx2 hover:bg-p2",
                )}
              >
                <Icon name="check" size={13} />
                Actions ouvertes
                {data.open_actions.length > 0 && (
                  <Badge className="ml-auto" mono>
                    {data.open_actions.length}
                  </Badge>
                )}
              </button>
              {open?.kind === "draft" && (
                <div className="mb-2 rounded-control bg-p3 px-2.5 py-2 text-body-sm text-tx">
                  <span className="text-tx3">Brouillon · </span>
                  {open.draft.title || "Nouvelle réunion"}
                </div>
              )}
              {groups.length === 0 && (
                <p className="px-2.5 py-4 text-body-sm text-tx3">
                  {data.total === 0
                    ? "Aucune réunion pour l'instant."
                    : "Aucune réunion ne correspond."}
                </p>
              )}
              {groups.map((g) => (
                <div key={g.key} className="mb-3">
                  <div className="px-2.5 pb-1 text-tiny font-semibold tracking-wide text-tx3 uppercase">
                    {g.label}
                  </div>
                  {g.items.map((r) => (
                    <ReunionRow
                      key={r.id}
                      r={r}
                      active={selectedId === r.id}
                      onClick={() => go({ kind: "saved", id: r.id })}
                    />
                  ))}
                </div>
              ))}
            </nav>
          </aside>
        )}
        <main className="min-w-0 grow overflow-y-auto p-5">{main}</main>
      </div>
      {pending !== undefined && (
        <Dialog open onOpenChange={(o) => !o && setPending(undefined)} width={440}>
          <DialogHeader title="Modifications non enregistrées" icon="warning" />
          <DialogBody>
            <p className="text-body-sm text-tx2">
              La fiche ouverte a des modifications qui ne sont pas enregistrées. Les abandonner ?
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPending(undefined)}>
              Rester sur la fiche
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                dirty.current = false;
                setOpen(pending);
                setPending(undefined);
              }}
            >
              Abandonner
            </Button>
          </DialogFooter>
        </Dialog>
      )}
      {aiFor && repo && <AiDialog repo={repo} target={aiFor} onClose={() => setAiFor(null)} />}
    </div>
  );
}

/* ---------- Liste ---------- */

function ReunionRow({
  r,
  active,
  onClick,
}: {
  r: ReunionSummary;
  active: boolean;
  onClick: () => void;
}) {
  const toWrite = !r.upcoming && !r.written;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full flex-col gap-0.5 rounded-control px-2.5 py-2 text-left",
        active ? "bg-p3" : "hover:bg-p2",
      )}
    >
      <span className="flex items-center gap-2 text-caption text-tx3">
        <span className="mono">{shortDay(r.date)}</span>
        {r.time && <span className="mono">{r.time}</span>}
        <span className="ml-auto flex items-center gap-1">
          {toWrite && <Badge tone="amber">À rédiger</Badge>}
          {r.open_actions > 0 && (
            <Badge mono title={`${r.open_actions} action(s) ouverte(s)`}>
              {r.open_actions}
            </Badge>
          )}
        </span>
      </span>
      <span className="truncate text-body-sm font-medium text-tx">{r.title}</span>
      <span className="truncate text-tiny text-tx3">{r.kind_label}</span>
    </button>
  );
}

/* ---------- Accueil : actions ouvertes ---------- */

function Overview({
  repo,
  data,
  onOpen,
  onNew,
  onChanged,
}: {
  repo: string;
  data: ReunionList;
  onOpen: (id: string) => void;
  onNew: () => void;
  onChanged: () => void;
}) {
  const [person, setPerson] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const owners = useMemo(() => {
    const out: string[] = [];
    for (const a of data.open_actions)
      if (a.owner && !out.some((o) => samePerson(o, a.owner!))) out.push(a.owner);
    return out;
  }, [data]);
  const actions = data.open_actions.filter(
    (a) => !person || (a.owner && samePerson(a.owner, person)),
  );
  const upcoming = data.reunions.filter((r) => r.upcoming).length;
  const toWrite = data.reunions.filter((r) => !r.upcoming && !r.written).length;

  const done = async (a: OpenAction) => {
    const key = `${a.reunion}#${a.index}`;
    setBusy(key);
    try {
      const detail = await cadence.call<ReunionDetail>("get_reunion", { repo, id: a.reunion });
      const reunion = {
        ...detail.reunion,
        actions: detail.reunion.actions.map((x, i) => (i === a.index ? { ...x, done: true } : x)),
      };
      await cadence.call("save_reunion", { repo, id: a.reunion, sha: detail.sha, reunion });
      void cadence.notify("Action faite.", "success");
      onChanged();
    } catch (e) {
      void cadence.notify(message(e), "error");
    } finally {
      setBusy(null);
    }
  };

  if (data.total === 0)
    return (
      <EmptyCard icon="book" title="Aucune réunion">
        Notez ici chaque réunion, même à venir, puis remplissez sa fiche : ordre du jour, notes,
        décisions, et qui fait quoi pour quand. Les fiches sont rangées dans le dépôt ({data.dir}),
        partagées avec l'équipe, et les IA les lisent pour savoir ce qui a été décidé.
        <span className="mt-3 flex justify-center">
          <Button variant="primary" icon="plus" onClick={onNew}>
            Nouvelle réunion
          </Button>
        </span>
      </EmptyCard>
    );

  return (
    <div className="flex max-w-[860px] flex-col gap-4">
      {data.unreadable.length > 0 && (
        <Callout tone="warning">
          Fichiers illisibles : {data.unreadable.map((u) => u.path).join(", ")}.
        </Callout>
      )}
      <div className="flex flex-wrap gap-3 text-body-sm text-tx2">
        <Badge>{data.total} réunion(s)</Badge>
        <Badge tone="blue">{upcoming} à venir</Badge>
        {toWrite > 0 && <Badge tone="amber">{toWrite} compte(s)-rendu(s) à rédiger</Badge>}
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <h2 className="text-body font-semibold text-tx">Actions ouvertes</h2>
          <span className="text-caption text-tx3">qui fait quoi, d'après les comptes-rendus</span>
          {owners.length > 0 && (
            <Select
              size="sm"
              className="ml-auto w-[200px]"
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              aria-label="Responsable"
            >
              <option value="">Tout le monde</option>
              {owners.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </Select>
          )}
        </div>
        {actions.length === 0 ? (
          <p className="px-4 py-5 text-body-sm text-tx3">Aucune action ouverte.</p>
        ) : (
          <ul className="divide-y divide-line">
            {actions.map((a) => {
              const key = `${a.reunion}#${a.index}`;
              return (
                <li key={key} className="flex items-center gap-3 px-4 py-2.5">
                  <input
                    type="checkbox"
                    checked={false}
                    disabled={busy !== null}
                    onChange={() => void done(a)}
                    aria-label={`Marquer « ${a.text} » comme faite`}
                  />
                  <div className="flex min-w-0 grow flex-col">
                    <span className="text-body-sm text-tx">{a.text}</span>
                    <button
                      type="button"
                      className="w-fit text-tiny text-tx3 hover:text-clay"
                      onClick={() => onOpen(a.reunion)}
                    >
                      {a.reunion_title} · {shortDay(a.reunion_date)}
                    </button>
                  </div>
                  {a.owner && <Person name={a.owner} />}
                  {a.due && (
                    <Badge
                      tone={a.late ? "red" : "neutral"}
                      mono
                      title={a.late ? "En retard" : "Échéance"}
                    >
                      {a.due}
                    </Badge>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Person({ name, onRemove }: { name: string; onRemove?: () => void }) {
  const login = name.startsWith("@") ? name.slice(1) : null;
  return (
    <span className="inline-flex max-w-[220px] items-center gap-1.5 rounded-full bg-p3 py-0.5 pr-2 pl-0.5 text-caption text-tx2">
      <UserAvatar login={login ?? name} size={20} title={name} />
      <span className="truncate">{login ?? name}</span>
      {onRemove && (
        <button
          type="button"
          className="text-tx3 hover:text-tx"
          onClick={onRemove}
          aria-label={`Retirer ${name}`}
        >
          <Icon name="close" size={11} />
        </button>
      )}
    </span>
  );
}

/* ---------- Fiche ---------- */

function Fiche({
  repo,
  open,
  today,
  people,
  docPaths,
  onDirty,
  onSaved,
  onDeleted,
  onClose,
  onPlanNext,
  onAi,
}: {
  repo: string;
  open: Exclude<Open, null>;
  today: string;
  people: string[];
  docPaths: string[];
  onDirty: (dirty: boolean) => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
  onClose: () => void;
  onPlanNext: (r: Reunion) => void;
  onAi: (id: string, title: string) => void;
}) {
  const id = open.kind === "saved" ? open.id : null;
  const [tick, setTick] = useState(0);
  const detail = useTool<ReunionDetail>("get_reunion", { repo, id }, String(tick), id !== null);
  const remote = id && detail.data?.id === id ? detail.data : null;
  const [base, setBase] = useState<{ reunion: Reunion; sha: string | null } | null>(
    open.kind === "draft" ? { reunion: open.draft, sha: null } : null,
  );
  const [form, setForm] = useState<Reunion | null>(open.kind === "draft" ? open.draft : null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isDirty =
    form !== null && base !== null && (base.sha === null || !sameReunion(form, base.reunion));

  useEffect(() => {
    onDirty(isDirty);
  }, [isDirty, onDirty]);

  // Fiche lue (ou relue après un changement d'un coéquipier) : prise telle quelle si rien n'est
  // en cours de saisie.
  const changedRemotely =
    remote !== null && base !== null && base.sha !== null && remote.sha !== base.sha;
  useEffect(() => {
    if (!remote) return;
    if (base === null || (!isDirty && remote.sha !== base.sha)) {
      setBase({ reunion: remote.reunion, sha: remote.sha });
      setForm(remote.reunion);
    }
  }, [remote]);

  if (id && detail.error) return <ToolError message={detail.error.message} />;
  if (!form || !base) return <Loading label="Lecture de la fiche…" />;

  const set = (patch: Partial<Reunion>) => setForm({ ...form, ...patch });
  const valid = form.title.trim() !== "" && /^\d{4}-\d{2}-\d{2}$/.test(form.date);
  const upcoming = form.date >= today;

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const res = await cadence.call<SavedReunion>("save_reunion", {
        repo,
        ...(id ? { id, sha: base.sha } : {}),
        reunion: cleanReunion(form),
      });
      setBase({ reunion: res.reunion, sha: res.sha });
      setForm(res.reunion);
      void cadence.notify(res.created ? "Réunion enregistrée." : "Fiche enregistrée.", "success");
      onSaved(res.id);
      if (res.id === id) setTick((t) => t + 1);
    } catch (e) {
      setSaveError(message(e));
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!id) return;
    try {
      await cadence.call("delete_reunion", { repo, id });
      void cadence.notify("Réunion supprimée.", "success");
      onDeleted();
    } catch (e) {
      void cadence.notify(message(e), "error");
    }
  };
  const reloadRemote = () => {
    setBase(null);
    setForm(null);
    setTick((t) => t + 1);
  };

  return (
    <div className="flex max-w-[860px] flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={KIND_TONE[form.kind] ?? "muted"}>{kindLabel(form.kind)}</Badge>
        {base.sha === null ? (
          <Badge tone="clay">Brouillon, pas encore enregistré</Badge>
        ) : upcoming ? (
          <Badge tone="blue">À venir</Badge>
        ) : (
          !remote?.written && <Badge tone="amber">Compte-rendu à rédiger</Badge>
        )}
        <span className="text-caption text-tx3">
          {longDay(form.date)}
          {form.time && ` à ${form.time}`}
          {form.duration ? ` · ${durationLabel(form.duration)}` : ""}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            icon="sparkle"
            disabled={!id}
            title={id ? undefined : "Enregistrez d'abord la réunion"}
            onClick={() => id && onAi(id, form.title)}
          >
            Rédiger avec l'IA
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon="calendar"
            disabled={!valid}
            onClick={() => onPlanNext(form)}
          >
            Planifier la suivante
          </Button>
          {remote && (
            <Menu>
              <MenuTrigger asChild>
                <Button
                  size="sm"
                  variant="quiet"
                  icon="settings"
                  iconOnly
                  aria-label="Plus d'actions"
                />
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem onSelect={() => void cadence.openExternal(remote.url)}>
                  <Icon name="github" size={13} /> Ouvrir sur GitHub
                </MenuItem>
                <MenuSeparator />
                <MenuItem onSelect={() => setConfirmDelete(true)}>
                  <Icon name="close" size={13} /> Supprimer la réunion
                </MenuItem>
              </MenuContent>
            </Menu>
          )}
        </div>
      </div>

      {changedRemotely && isDirty && (
        <Callout tone="warning">
          Un coéquipier a modifié cette fiche pendant votre saisie.{" "}
          <button type="button" className="underline" onClick={reloadRemote}>
            Recharger sa version
          </button>{" "}
          (vos modifications seront perdues).
        </Callout>
      )}

      <Field label="Titre" htmlFor="reunion-titre">
        <Input
          id="reunion-titre"
          size="md"
          value={form.title}
          placeholder="Point client, revue de sprint, COPIL…"
          onChange={(e) => set({ title: e.target.value })}
          autoFocus={base.sha === null}
        />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Field label="Date" htmlFor="reunion-date">
          <Input
            id="reunion-date"
            size="md"
            type="date"
            value={form.date}
            onChange={(e) => set({ date: e.target.value })}
          />
        </Field>
        <Field label="Heure" htmlFor="reunion-heure">
          <Input
            id="reunion-heure"
            size="md"
            type="time"
            value={form.time ?? ""}
            onChange={(e) => set({ time: e.target.value || null })}
          />
        </Field>
        <Field label="Durée" htmlFor="reunion-duree">
          <Select
            id="reunion-duree"
            value={form.duration ? String(form.duration) : ""}
            onChange={(e) => set({ duration: Number(e.target.value) || null })}
          >
            <option value="">—</option>
            {[...new Set([...DURATIONS, ...(form.duration ? [form.duration] : [])])]
              .sort((a, b) => a - b)
              .map((d) => (
                <option key={d} value={d}>
                  {durationLabel(d)}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Type" htmlFor="reunion-type">
          <Select
            id="reunion-type"
            value={form.kind}
            onChange={(e) => set({ kind: e.target.value })}
          >
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Section
        title="Participants"
        hint="membres du dépôt ou personnes extérieures (client, encadrant…)"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {form.participants.map((p) => (
            <Person
              key={p}
              name={p}
              onRemove={() => set({ participants: form.participants.filter((x) => x !== p) })}
            />
          ))}
          <PersonInput
            id="reunion-participant"
            people={people.filter((p) => !form.participants.some((x) => samePerson(x, p)))}
            placeholder="Ajouter un participant"
            onPick={(p) =>
              !form.participants.some((x) => samePerson(x, p)) &&
              set({ participants: [...form.participants, p] })
            }
          />
        </div>
      </Section>

      <Section title="Ordre du jour">
        <Textarea
          rows={4}
          value={form.agenda}
          placeholder={"1. Point d'avancement\n2. Questions ouvertes"}
          onChange={(e) => set({ agenda: e.target.value })}
          aria-label="Ordre du jour"
        />
      </Section>

      <Section title="Notes" hint="ce qui s'est dit (Markdown)">
        <Textarea
          rows={upcoming ? 4 : 10}
          value={form.notes}
          placeholder={
            upcoming
              ? "À remplir pendant ou après la réunion."
              : "Déroulé, échanges, points soulevés…"
          }
          onChange={(e) => set({ notes: e.target.value })}
          aria-label="Notes"
        />
      </Section>

      <Section title="Décisions">
        <div className="flex flex-col gap-1.5">
          {form.decisions.map((d, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="text-tx3">•</span>
              <Input
                size="sm"
                className="min-w-0 grow"
                value={d}
                autoFocus={d === ""}
                onChange={(e) =>
                  set({ decisions: form.decisions.map((x, j) => (j === i ? e.target.value : x)) })
                }
                aria-label={`Décision ${i + 1}`}
              />
              <Button
                size="xs"
                variant="quiet"
                icon="close"
                iconOnly
                aria-label="Retirer la décision"
                onClick={() => set({ decisions: form.decisions.filter((_, j) => j !== i) })}
              />
            </div>
          ))}
          <Button
            size="xs"
            variant="quiet"
            icon="plus"
            className="w-fit"
            onClick={() => set({ decisions: [...form.decisions, ""] })}
          >
            Ajouter une décision
          </Button>
        </div>
      </Section>

      <Section title="Actions" hint="qui fait quoi, pour quand">
        <div className="flex flex-col gap-1.5">
          {form.actions.map((a, i) => {
            const patch = (p: Partial<typeof a>) =>
              set({ actions: form.actions.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            const late = !a.done && a.due !== null && a.due < today;
            return (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input
                  type="checkbox"
                  checked={a.done}
                  onChange={(e) => patch({ done: e.target.checked })}
                  aria-label="Faite"
                />
                <Input
                  size="sm"
                  className={cn(
                    "min-w-[220px] grow basis-[260px]",
                    a.done && "text-tx3 line-through",
                  )}
                  value={a.text}
                  autoFocus={a.text === ""}
                  placeholder="Envoyer le devis…"
                  onChange={(e) => patch({ text: e.target.value })}
                  aria-label={`Action ${i + 1}`}
                />
                <Input
                  size="sm"
                  className="w-[170px]"
                  list="reunion-personnes"
                  value={a.owner ?? ""}
                  placeholder="Responsable"
                  onChange={(e) => patch({ owner: e.target.value || null })}
                  onBlur={(e) => patch({ owner: normalizePerson(e.target.value, people) })}
                  aria-label="Responsable"
                />
                <Input
                  size="sm"
                  type="date"
                  className={cn("w-[150px]", late && "text-red")}
                  value={a.due ?? ""}
                  onChange={(e) => patch({ due: e.target.value || null })}
                  aria-label="Échéance"
                  title={late ? "En retard" : "Échéance"}
                />
                <Button
                  size="xs"
                  variant="quiet"
                  icon="close"
                  iconOnly
                  aria-label="Retirer l'action"
                  onClick={() => set({ actions: form.actions.filter((_, j) => j !== i) })}
                />
              </div>
            );
          })}
          <Button
            size="xs"
            variant="quiet"
            icon="plus"
            className="w-fit"
            onClick={() =>
              set({ actions: [...form.actions, { text: "", owner: null, due: null, done: false }] })
            }
          >
            Ajouter une action
          </Button>
          <datalist id="reunion-personnes">
            {people.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </div>
      </Section>

      <Section title="Documents liés" hint="support, annexe, cahier des charges…">
        <div className="flex flex-wrap items-center gap-1.5">
          {form.documents.map((d) => (
            <span
              key={d}
              className="inline-flex max-w-[320px] items-center gap-1.5 rounded-control bg-p3 px-2 py-1 text-caption text-tx2"
            >
              <Icon name="file" size={12} />
              <button
                type="button"
                className="truncate hover:text-clay"
                title={`Ouvrir ${d} dans Documents`}
                onClick={() => void cadence.navigate("documents", { path: d })}
              >
                {d}
              </button>
              <button
                type="button"
                className="text-tx3 hover:text-tx"
                aria-label={`Délier ${d}`}
                onClick={() => set({ documents: form.documents.filter((x) => x !== d) })}
              >
                <Icon name="close" size={11} />
              </button>
            </span>
          ))}
          <Select
            size="sm"
            className="w-[240px]"
            value=""
            onChange={(e) =>
              e.target.value && set({ documents: [...form.documents, e.target.value] })
            }
            aria-label="Lier un document"
          >
            <option value="">
              {docPaths.length ? "Lier un document…" : "Aucun document dans le dépôt"}
            </option>
            {docPaths
              .filter((p) => !form.documents.includes(p))
              .map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
          </Select>
        </div>
      </Section>

      {saveError && (
        <Callout tone="danger">
          {saveError}
          {saveError.includes("modifiée entre-temps") && (
            <>
              {" "}
              <button type="button" className="underline" onClick={reloadRemote}>
                Recharger la fiche
              </button>
            </>
          )}
        </Callout>
      )}
      <div className="sticky -bottom-5 -mx-5 -mb-5 flex items-center gap-2 border-t border-line bg-bg px-5 py-3">
        <span className="text-caption text-tx3">
          {isDirty ? "Modifications non enregistrées" : "Fiche à jour"}
        </span>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            {base.sha === null ? "Annuler" : "Fermer"}
          </Button>
          <Button
            variant="primary"
            icon="check"
            disabled={!valid || !isDirty || saving}
            onClick={() => void save()}
          >
            {saving ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </div>
      </div>

      {confirmDelete && (
        <Dialog open onOpenChange={(o) => !o && setConfirmDelete(false)} width={440}>
          <DialogHeader title="Supprimer la réunion ?" icon="warning" />
          <DialogBody>
            <p className="text-body-sm text-tx2">
              « {form.title} » ({longDay(form.date)}) et son compte-rendu seront retirés du dépôt.
              L'historique Git en garde une trace.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Annuler
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              Supprimer
            </Button>
          </DialogFooter>
        </Dialog>
      )}
    </div>
  );
}

/** `octocat` tapé pour un membre du dépôt devient `@octocat` ; un nom libre reste tel quel. */
function normalizePerson(value: string, people: string[]): string | null {
  const v = value.trim();
  if (!v) return null;
  return people.find((p) => samePerson(p, v)) ?? v;
}

function PersonInput({
  id,
  people,
  placeholder,
  onPick,
}: {
  id: string;
  people: string[];
  placeholder: string;
  onPick: (person: string) => void;
}) {
  const [value, setValue] = useState("");
  const pick = () => {
    const p = normalizePerson(value, people);
    if (p) onPick(p);
    setValue("");
  };
  return (
    <span className="inline-flex items-center gap-1">
      <Input
        size="sm"
        className="w-[200px]"
        list={`${id}-list`}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          const v = e.target.value;
          // Choix dans la liste : ajouté tout de suite.
          if (people.includes(v)) {
            onPick(v);
            setValue("");
          } else setValue(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            pick();
          }
        }}
        aria-label={placeholder}
      />
      <datalist id={`${id}-list`}>
        {people.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      {value.trim() && (
        <Button size="xs" variant="quiet" icon="plus" onClick={pick}>
          Ajouter
        </Button>
      )}
    </span>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-baseline gap-2 text-body-sm font-semibold text-tx">
        {title}
        {hint && <span className="text-caption font-normal text-tx3">{hint}</span>}
      </h3>
      {children}
    </section>
  );
}

/* ---------- IA ---------- */

function AiDialog({
  repo,
  target,
  onClose,
}: {
  repo: string;
  target: { id: string | null; title: string | null };
  onClose: () => void;
}) {
  const [notes, setNotes] = useState("");
  const pasted = usePastedImages();
  const canRun = target.id !== null || notes.trim() !== "" || pasted.images.length > 0;
  const run = async () => {
    try {
      const images = await Promise.all(pasted.files.map(pastedImage));
      const text = notes.trim() || (images.length > 0 ? "Voir les images jointes." : "");
      await cadence.runAction("rediger-compte-rendu", reunionContext(repo, target.id, text), {
        images,
      });
      onClose();
    } catch (e) {
      cadence.notify(message(e), "error");
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={620}>
      <DialogHeader
        title={
          target.title ? `Rédiger « ${target.title} » avec l'IA` : "Compte-rendu depuis des notes"
        }
        icon="sparkle"
      />
      <DialogBody className="flex flex-col gap-3">
        <p className="text-body-sm text-tx2">
          Collez vos notes brutes ou la transcription de la réunion : l'IA en tire le compte-rendu
          (notes, décisions, actions avec responsable et échéance), vous le montre dans le chat et
          ne l'enregistre qu'après votre accord.
          {target.id === null && " Elle crée la réunion si elle n'existe pas encore."}
        </p>
        <Textarea
          rows={10}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={
            target.id
              ? "Notes ou transcription (facultatif : sinon, l'IA vous les demandera dans le chat)"
              : "Notes ou transcription de la réunion"
          }
          aria-label="Notes brutes"
          autoFocus
          {...pasted.bind}
        />
        <PastedImages images={pasted.images} onRemove={pasted.remove} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Annuler
        </Button>
        <Button variant="primary" icon="sparkle" disabled={!canRun} onClick={() => void run()}>
          Ouvrir dans le chat
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
