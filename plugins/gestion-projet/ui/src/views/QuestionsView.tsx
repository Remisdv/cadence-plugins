/**
 * Écran « Questions » : tout ce qui attend une réponse (à poser au client, à trancher dans
 * l'équipe, relevé par une IA pendant une tâche) et tout ce qui a été répondu. Chaque réponse est
 * attribuée (moi, un membre, le client ou une IA) pour savoir à qui demander « pourquoi ? » ; une
 * hypothèse posée par une IA reste « à valider » ; une réponse contestée repasse « à revoir ».
 * Fichier du dépôt : `<documents>/Questions/questions.json` (+ QUESTIONS.md), un commit par
 * changement (outils `list_questions`, `save_question`, `answer_question`, `comment_question`).
 * « Répondre avec l'IA » et « Faire le point avec l'IA » lancent le skill `traiter-questions`.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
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
  PastedImages,
  Select,
  Textarea,
  cn,
  usePastedImages,
} from "@cadence/ui";
import { EmptyCard, Loading, NoRepos, PageHeader, SegmentedTabs, ToolError } from "../components";
import { UserAvatar } from "../AssigneePicker";
import { Markdown } from "../MarkdownText";
import type { DocList } from "../docs";
import type { FonctionnelResponse } from "../fonctionnel";
import type { ReunionList } from "../reunions";
import {
  AUDIENCES,
  NO_FILTERS,
  STATE_META,
  answerAuthor,
  audienceLabel,
  authorLabel,
  authorTone,
  filterQuestions,
  knownClients,
  linkCount,
  linksDiff,
  parseIssues,
  pending,
  questionsContext,
  shortDay,
  whoToAsk,
  type AnswerBy,
  type Author,
  type Entry,
  type Filters,
  type Links,
  type Question,
  type QuestionList,
  type QuestionSaved,
  type Tab,
} from "../questions";
import { useAssignees, useMe } from "../useAssignees";
import { useLiveRefresh } from "../useLiveRefresh";
import { useSelection } from "../useRepos";
import { useTool } from "../useTool";

const message = (e: unknown) => (isCadenceError(e) ? e.message : String(e));

/** Noms lisibles des liens : fonctionnalités, blocs et pages, réunions. */
interface Names {
  features: Map<string, string>;
  blocks: Map<string, string>;
  pages: Map<string, string>;
  reunions: Map<string, string>;
  docs: string[];
}

interface Ctx {
  repo: string;
  me: string | null | undefined;
  members: string[];
  clients: string[];
  names: Names;
  onSaved: () => void;
  onEdit: (q: Question) => void;
}

export function QuestionsView() {
  const { repos, repo, ready, error } = useSelection();
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const enabled = ready && repo !== null;
  const list = useTool<QuestionList>("list_questions", { repo }, String(tick), enabled);
  const fonc = useTool<FonctionnelResponse>("fonctionnel_get", { repo }, String(tick), enabled);
  const reus = useTool<ReunionList>("list_reunions", { repo }, String(tick), enabled);
  const docs = useTool<DocList>("docs_list", { repo }, String(tick), enabled);
  useLiveRefresh(repo ? [repo] : [], reload);
  const data = list.data?.repo === repo ? list.data : null;
  const me = useMe();
  const team = useAssignees(repo ? [repo] : [], repo !== null);
  const members = useMemo(
    () => (repo ? (team.byRepo[repo] ?? []).map((a) => a.login) : []),
    [team, repo],
  );
  const names = useMemo<Names>(() => {
    const f = fonc.data?.repo === repo ? fonc.data.fonctionnel : null;
    const blocks = f?.blocks ?? [];
    return {
      features: new Map(blocks.flatMap((b) => b.features.map((x) => [x.id, x.title] as const))),
      blocks: new Map(blocks.map((b) => [b.id, b.name] as const)),
      pages: new Map(
        blocks.flatMap((b) => b.pages.map((p) => [p.id, `${b.name} › ${p.name}`] as const)),
      ),
      reunions: new Map(
        (reus.data?.repo === repo ? reus.data.reunions : []).map(
          (r) => [r.id, `${r.title} (${shortDay(r.date)})`] as const,
        ),
      ),
      docs: (docs.data?.repo === repo ? docs.data.entries : [])
        .filter((e) => !e.folder && !e.path.startsWith("Questions/"))
        .map((e) => e.path),
    };
  }, [fonc.data, reus.data, docs.data, repo]);

  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [editing, setEditing] = useState<Question | "new" | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  useEffect(() => setFilters(NO_FILTERS), [repo]);

  const all = data?.questions ?? [];
  const shown = useMemo(() => filterQuestions(all, filters), [all, filters]);
  const pendingCount = all.filter(pending).length;
  const ctx: Ctx | null = repo
    ? {
        repo,
        me,
        members,
        clients: knownClients(all),
        names,
        onSaved: reload,
        onEdit: (q) => setEditing(q),
      }
    : null;

  let main: ReactNode;
  if (error) main = <ToolError message={error.message} />;
  else if (repos && repos.length === 0) main = <NoRepos />;
  else if (!repo)
    main = (
      <EmptyCard icon="review" title="Choisissez un dépôt">
        Les questions sont rangées dans le dépôt actif : sélectionnez-en un dans la barre du plugin.
      </EmptyCard>
    );
  else if (list.error) main = <ToolError message={list.error.message} />;
  else if (!data || !ctx) main = <Loading label="Lecture des questions…" />;
  else if (all.length === 0)
    main = (
      <EmptyCard icon="review" title="Aucune question pour l'instant">
        Notez ici ce qu'il faut demander au client ou trancher entre vous. Les IA y ajoutent
        d'elles- mêmes les points flous qu'elles rencontrent, avec l'hypothèse qu'elles retiennent
        en attendant ; chaque réponse garde qui l'a donnée. Fichier : {data.path}.
        <span className="mt-3 flex justify-center">
          <Button variant="primary" icon="plus" onClick={() => setEditing("new")}>
            Nouvelle question
          </Button>
        </span>
      </EmptyCard>
    );
  else
    main = (
      <div className="flex max-w-[920px] flex-col gap-3">
        <Toolbar data={data} filters={filters} setFilters={setFilters} />
        {shown.length === 0 ? (
          <p className="py-6 text-body-sm text-tx3">Aucune question ne correspond.</p>
        ) : (
          shown.map((q) => <QuestionCard key={q.number} q={q} ctx={ctx} />)
        )}
      </div>
    );

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        icon="review"
        title="Questions"
        subtitle={
          repo && (
            <span className="flex items-center gap-2">
              <span className="mono text-caption text-tx3">{data?.path ?? repo}</span>
              {data && pendingCount > 0 && <Badge tone="amber">{pendingCount} en attente</Badge>}
              {data && data.counts.blocking > 0 && (
                <Badge tone="red">{data.counts.blocking} bloquante(s)</Badge>
              )}
            </span>
          )
        }
      >
        <Button
          size="sm"
          variant="ghost"
          icon="sparkle"
          disabled={!data}
          onClick={() => setAiOpen(true)}
        >
          Faire le point avec l'IA
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon="plus"
          disabled={!data}
          onClick={() => setEditing("new")}
        >
          Nouvelle question
        </Button>
      </PageHeader>
      <main className="min-h-0 grow overflow-y-auto p-5">{main}</main>
      {editing && ctx && (
        <QuestionDialog
          ctx={ctx}
          question={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {aiOpen && repo && <AiDialog repo={repo} onClose={() => setAiOpen(false)} />}
    </div>
  );
}

/* ---------- Barre de filtres ---------- */

function Toolbar({
  data,
  filters,
  setFilters,
}: {
  data: QuestionList;
  filters: Filters;
  setFilters: (f: Filters) => void;
}) {
  const answered = data.counts.by_state.repondue;
  const tabs: { id: Tab; label: string }[] = [
    { id: "a_trancher", label: `À trancher (${data.counts.total - answered})` },
    { id: "repondues", label: `Répondues (${answered})` },
    { id: "toutes", label: `Toutes (${data.counts.total})` },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedTabs
        items={tabs}
        value={filters.tab}
        onChange={(tab) => setFilters({ ...filters, tab })}
        label="Questions affichées"
      />
      <Input
        size="sm"
        className="w-[240px]"
        placeholder="Chercher (question, réponse, personne…)"
        value={filters.query}
        onChange={(e) => setFilters({ ...filters, query: e.target.value })}
        aria-label="Chercher une question"
      />
      <Select
        size="sm"
        className="w-[170px]"
        value={filters.to}
        onChange={(e) => setFilters({ ...filters, to: e.target.value })}
        aria-label="Destinataire"
      >
        <option value="">Tous les destinataires</option>
        {AUDIENCES.map((a) => (
          <option key={a.id} value={a.id}>
            Pour {a.label.toLowerCase()}
          </option>
        ))}
      </Select>
      <Button
        size="sm"
        variant={filters.blockingOnly ? "secondary" : "ghost"}
        icon="warning"
        aria-pressed={filters.blockingOnly}
        onClick={() => setFilters({ ...filters, blockingOnly: !filters.blockingOnly })}
      >
        Bloquantes
      </Button>
    </div>
  );
}

/* ---------- Carte d'une question ---------- */

function Who({ a }: { a: Author }) {
  const login = a.kind === "membre" && a.name.startsWith("@") ? a.name.slice(1) : null;
  return (
    <span className="inline-flex items-center gap-1.5">
      {login ? (
        <UserAvatar login={login} size={16} title={a.name} />
      ) : (
        <Badge tone={authorTone(a)}>{a.kind === "client" ? "Client" : "IA"}</Badge>
      )}
      <span className="text-tx2">{authorLabel(a)}</span>
    </span>
  );
}

function EntryBox({
  title,
  e,
  tone,
  children,
}: {
  title: string;
  e: Entry;
  tone: "amber" | "green" | "red";
  children?: ReactNode;
}) {
  const box = {
    amber: "border-amber-line bg-amber-d",
    green: "border-green-line bg-green-d",
    red: "border-red-line bg-red-d",
  }[tone];
  return (
    <div className={cn("flex flex-col gap-1.5 rounded-control border px-3 py-2", box)}>
      <div className="flex flex-wrap items-center gap-2 text-caption">
        <span className="font-semibold text-tx">{title}</span>
        <Who a={e.by} />
        <span className="text-tx3">{shortDay(e.at)}</span>
      </div>
      <p className="text-body-sm whitespace-pre-wrap text-tx">{e.text}</p>
      {children}
    </div>
  );
}

type Form = { kind: "answer"; prefill: string } | { kind: "comment"; prefill: string } | null;

function QuestionCard({ q, ctx }: { q: Question; ctx: Ctx }) {
  const [form, setForm] = useState<Form>(null);
  const [busy, setBusy] = useState(false);
  const meta = STATE_META[q.state];

  const call = async (tool: string, args: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await cadence.call<QuestionSaved>(tool, { repo: ctx.repo, number: q.number, ...args });
      void cadence.notify(done, "success");
      setForm(null);
      ctx.onSaved();
    } catch (e) {
      void cadence.notify(message(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const meAuthor = answerAuthor({ kind: "moi" }, ctx.me);

  return (
    <Card className="flex flex-col gap-2.5 p-4">
      <div className="flex flex-wrap items-center gap-2 text-caption text-tx3">
        <span className="mono font-semibold text-tx2">Q{q.number}</span>
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {q.blocking && pending(q) && <Badge tone="red">Bloquante</Badge>}
        {q.to && <Badge tone="blue">Pour {audienceLabel(q.to)}</Badge>}
        <span className="flex items-center gap-1">
          posée par <Who a={q.asked_by} /> · {shortDay(q.asked_at)}
        </span>
        <span className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" icon="pen" onClick={() => ctx.onEdit(q)}>
            Modifier
          </Button>
        </span>
      </div>
      <h3 className="text-body font-semibold text-tx">{q.text}</h3>
      {q.context && <Markdown source={q.context} className="text-body-sm text-tx2" />}

      {q.hypothesis && (
        <EntryBox
          title={q.answer ? "Hypothèse de départ" : "Hypothèse à valider"}
          e={q.hypothesis}
          tone="amber"
        >
          {!q.answer && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                icon="check"
                disabled={busy || !meAuthor}
                title={
                  meAuthor ? undefined : "Compte GitHub illisible : répondez avec « Répondre »."
                }
                onClick={() =>
                  void call(
                    "answer_question",
                    { validate_hypothesis: true, by: meAuthor },
                    `Q${q.number} : hypothèse validée.`,
                  )
                }
              >
                Valider l'hypothèse
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setForm({ kind: "answer", prefill: "" })}
              >
                Répondre autrement
              </Button>
            </div>
          )}
        </EntryBox>
      )}

      {q.answer && (
        <EntryBox title="Réponse" e={q.answer} tone={q.reopened ? "red" : "green"}>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="ghost"
              icon="review"
              onClick={() =>
                setForm({
                  kind: "comment",
                  prefill: `${whoToAsk(q.answer!.by)}, pourquoi ce choix ? `,
                })
              }
            >
              Demander pourquoi à {whoToAsk(q.answer.by)}
            </Button>
          </div>
        </EntryBox>
      )}

      {q.discussion.length > 0 && (
        <ul className="flex flex-col gap-1.5 border-l-2 border-line pl-3">
          {q.discussion.map((e, i) => (
            <li key={i} className="flex flex-col gap-0.5">
              <span className="flex items-center gap-2 text-caption">
                <Who a={e.by} />
                <span className="text-tx3">{shortDay(e.at)}</span>
              </span>
              <span className="text-body-sm whitespace-pre-wrap text-tx">{e.text}</span>
            </li>
          ))}
        </ul>
      )}

      {linkCount(q.links) > 0 && <LinkChips links={q.links} names={ctx.names} />}

      {form ? (
        form.kind === "answer" ? (
          <AnswerForm
            ctx={ctx}
            busy={busy}
            onCancel={() => setForm(null)}
            onSubmit={(answer, by) =>
              void call("answer_question", { answer, by }, `Q${q.number} : réponse enregistrée.`)
            }
          />
        ) : (
          <CommentForm
            ctx={ctx}
            q={q}
            prefill={form.prefill}
            busy={busy}
            onCancel={() => setForm(null)}
            onSubmit={(text, reopen) =>
              void call(
                "comment_question",
                { text, reopen, by: meAuthor ?? undefined },
                reopen ? `Q${q.number} repasse à revoir.` : "Message ajouté.",
              )
            }
          />
        )
      ) : (
        <div className="flex flex-wrap gap-2 border-t border-line pt-2.5">
          <Button
            size="sm"
            variant="ghost"
            icon="check"
            onClick={() => setForm({ kind: "answer", prefill: "" })}
          >
            {q.answer ? "Changer la réponse" : "Répondre"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon="review"
            onClick={() => setForm({ kind: "comment", prefill: "" })}
          >
            Commenter
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon="sparkle"
            onClick={() =>
              void cadence
                .runAction("traiter-questions", questionsContext(ctx.repo, q.number))
                .catch((e: unknown) => cadence.notify(message(e), "error"))
            }
          >
            Répondre avec l'IA
          </Button>
        </div>
      )}
    </Card>
  );
}

function LinkChips({ links, names }: { links: Links; names: Names }) {
  const chips: {
    key: string;
    label: string;
    icon: "issue" | "layers" | "pen" | "book" | "file";
  }[] = [
    ...(links.features ?? []).map((id) => ({
      key: `f-${id}`,
      label: names.features.get(id) ?? id,
      icon: "pen" as const,
    })),
    ...(links.blocks ?? []).map((id) => ({
      key: `b-${id}`,
      label: names.blocks.get(id) ?? id,
      icon: "layers" as const,
    })),
    ...(links.pages ?? []).map((id) => ({
      key: `p-${id}`,
      label: names.pages.get(id) ?? id,
      icon: "layers" as const,
    })),
    ...(links.issues ?? []).map((n) => ({ key: `i-${n}`, label: `#${n}`, icon: "issue" as const })),
    ...(links.reunions ?? []).map((id) => ({
      key: `r-${id}`,
      label: names.reunions.get(id) ?? id,
      icon: "book" as const,
    })),
    ...(links.documents ?? []).map((p) => ({
      key: `d-${p}`,
      label: p.split("/").pop() ?? p,
      icon: "file" as const,
    })),
  ];
  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map((c) => (
        <span
          key={c.key}
          className="inline-flex max-w-[260px] items-center gap-1 rounded-full bg-p3 px-2 py-0.5 text-caption text-tx2"
        >
          <Icon name={c.icon} size={11} />
          <span className="truncate">{c.label}</span>
        </span>
      ))}
    </div>
  );
}

/* ---------- Répondre, commenter ---------- */

function AnswerForm({
  ctx,
  busy,
  onCancel,
  onSubmit,
}: {
  ctx: Ctx;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (answer: string, by: Author) => void;
}) {
  const [text, setText] = useState("");
  const [by, setBy] = useState<AnswerBy>(ctx.me ? { kind: "moi" } : { kind: "client", name: "" });
  const author = answerAuthor(by, ctx.me);
  return (
    <div className="flex flex-col gap-2 rounded-control border border-line bg-p2 p-3">
      <Textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="La réponse"
        aria-label="Réponse"
        autoFocus
      />
      <div className="flex flex-wrap items-center gap-2 text-body-sm text-tx2">
        <span>Répondu par</span>
        <Select
          size="sm"
          className="w-[170px]"
          value={by.kind}
          onChange={(e) => {
            const k = e.target.value as AnswerBy["kind"];
            setBy(
              k === "moi"
                ? { kind: "moi" }
                : k === "client"
                  ? { kind: "client", name: ctx.clients[0] ?? "" }
                  : { kind: "membre", login: ctx.members[0] ?? "" },
            );
          }}
          aria-label="Répondu par"
        >
          <option value="moi" disabled={!ctx.me}>
            Moi{ctx.me ? ` (@${ctx.me})` : ""}
          </option>
          <option value="client">Le client</option>
          <option value="membre">Un membre</option>
        </Select>
        {by.kind === "client" && (
          <>
            <Input
              size="sm"
              className="w-[200px]"
              list="questions-clients"
              value={by.name}
              onChange={(e) => setBy({ kind: "client", name: e.target.value })}
              placeholder="Qui, côté client ?"
              aria-label="Personne côté client"
            />
            <datalist id="questions-clients">
              {ctx.clients.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </>
        )}
        {by.kind === "membre" && (
          <Select
            size="sm"
            className="w-[200px]"
            value={by.login}
            onChange={(e) => setBy({ kind: "membre", login: e.target.value })}
            aria-label="Membre"
          >
            {ctx.members.length === 0 && <option value="">Aucun membre lu</option>}
            {ctx.members.map((m) => (
              <option key={m} value={m}>
                @{m}
              </option>
            ))}
          </Select>
        )}
        <span className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Annuler
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !text.trim() || !author}
            onClick={() => author && onSubmit(text.trim(), author)}
          >
            Enregistrer la réponse
          </Button>
        </span>
      </div>
    </div>
  );
}

function CommentForm({
  q,
  prefill,
  busy,
  onCancel,
  onSubmit,
}: {
  ctx: Ctx;
  q: Question;
  prefill: string;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (text: string, reopen: boolean | undefined) => void;
}) {
  const [text, setText] = useState(prefill);
  const [reopen, setReopen] = useState(prefill !== "" && q.answer !== null && !q.reopened);
  return (
    <div className="flex flex-col gap-2 rounded-control border border-line bg-p2 p-3">
      <Textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Votre message"
        aria-label="Message"
        autoFocus
      />
      <div className="flex flex-wrap items-center gap-3 text-body-sm text-tx2">
        {q.answer && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={q.reopened ? !reopen : reopen}
              onChange={(e) => setReopen(q.reopened ? !e.target.checked : e.target.checked)}
            />
            {q.reopened
              ? "La réponse est de nouveau acquise"
              : "Remettre la réponse en cause (à revoir)"}
          </label>
        )}
        <span className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Annuler
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !text.trim()}
            onClick={() =>
              onSubmit(text.trim(), q.answer ? (q.reopened ? !reopen : reopen) : undefined)
            }
          >
            Envoyer
          </Button>
        </span>
      </div>
    </div>
  );
}

/* ---------- Poser ou modifier une question ---------- */

function QuestionDialog({
  ctx,
  question,
  onClose,
}: {
  ctx: Ctx;
  question: Question | null;
  onClose: () => void;
}) {
  const [text, setText] = useState(question?.text ?? "");
  const [context, setContext] = useState(question?.context ?? "");
  const [to, setTo] = useState(question?.to ?? "");
  const [blocking, setBlocking] = useState(question?.blocking ?? false);
  const [hypothesis, setHypothesis] = useState(question?.hypothesis?.text ?? "");
  const [links, setLinks] = useState<Links>(question?.links ?? {});
  const [issues, setIssues] = useState(
    (question?.links.issues ?? []).map((n) => `#${n}`).join(" "),
  );
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const meAuthor = answerAuthor({ kind: "moi" }, ctx.me);
  const toOptions = [
    ...AUDIENCES.map((a) => ({ id: a.id as string, label: a.label })),
    ...ctx.members.map((m) => ({ id: `@${m}`, label: `@${m}` })),
  ];
  if (to && !toOptions.some((o) => o.id === to)) toOptions.push({ id: to, label: to });

  const save = async () => {
    setBusy(true);
    try {
      const after: Links = { ...links, issues: parseIssues(issues) };
      const { add, remove } = linksDiff(question?.links ?? {}, after);
      const hyp = hypothesis.trim();
      await cadence.call<QuestionSaved>("save_question", {
        repo: ctx.repo,
        ...(question ? { number: question.number } : {}),
        text: text.trim(),
        context,
        to,
        blocking,
        ...(hyp !== (question?.hypothesis?.text ?? "") ? { hypothesis: hyp } : {}),
        ...(meAuthor ? { by: meAuthor } : {}),
        add_links: add,
        remove_links: remove,
      });
      void cadence.notify(
        question ? `Q${question.number} mise à jour.` : "Question ajoutée.",
        "success",
      );
      ctx.onSaved();
      onClose();
    } catch (e) {
      void cadence.notify(message(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!question) return;
    setBusy(true);
    try {
      await cadence.call("delete_question", { repo: ctx.repo, number: question.number });
      void cadence.notify(`Q${question.number} supprimée.`, "success");
      ctx.onSaved();
      onClose();
    } catch (e) {
      void cadence.notify(message(e), "error");
      setBusy(false);
    }
  };

  const features = [...ctx.names.features.entries()];
  const reunions = [...ctx.names.reunions.entries()];
  const pick = (key: "features" | "reunions" | "documents", value: string) =>
    value && setLinks((l) => ({ ...l, [key]: [...new Set([...(l[key] ?? []), value])] }));
  const drop = (key: "features" | "reunions" | "documents" | "blocks" | "pages", value: string) =>
    setLinks((l) => ({ ...l, [key]: (l[key] ?? []).filter((x) => x !== value) }));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={640}>
      <DialogHeader
        title={question ? `Modifier Q${question.number}` : "Nouvelle question"}
        icon="review"
      />
      <DialogBody className="flex flex-col gap-3">
        <Field label="Question" htmlFor="q-text" required>
          <Input
            id="q-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ex. Le client veut-il pouvoir payer par virement ?"
            autoFocus
          />
        </Field>
        <Field
          label="Contexte"
          htmlFor="q-context"
          hint="Pourquoi on se la pose, options envisagées (Markdown)."
        >
          <Textarea
            id="q-context"
            rows={3}
            value={context}
            onChange={(e) => setContext(e.target.value)}
          />
        </Field>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="À qui la poser" htmlFor="q-to">
            <Select
              id="q-to"
              className="w-[220px]"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            >
              <option value="">Personne en particulier</option>
              {toOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <label className="flex h-9 items-center gap-2 text-body-sm text-tx2">
            <input
              type="checkbox"
              checked={blocking}
              onChange={(e) => setBlocking(e.target.checked)}
            />
            Bloquante (rien n'avance sans la réponse)
          </label>
        </div>
        <Field
          label="Hypothèse"
          htmlFor="q-hyp"
          hint="Ce qu'on retient pour avancer en attendant la réponse ; elle reste « à valider »."
        >
          <Textarea
            id="q-hyp"
            rows={2}
            value={hypothesis}
            onChange={(e) => setHypothesis(e.target.value)}
          />
        </Field>
        <div className="flex flex-col gap-2 rounded-control border border-line p-3">
          <span className="text-caption font-semibold text-tx2">Liée à</span>
          <div className="grid grid-cols-2 gap-2">
            <Select
              size="sm"
              value=""
              onChange={(e) => pick("features", e.target.value)}
              aria-label="Ajouter une fonctionnalité"
            >
              <option value="">+ Fonctionnalité…</option>
              {features.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </Select>
            <Input
              size="sm"
              value={issues}
              onChange={(e) => setIssues(e.target.value)}
              placeholder="Issues : #12 #14"
              aria-label="Issues liées"
            />
            <Select
              size="sm"
              value=""
              onChange={(e) => pick("reunions", e.target.value)}
              aria-label="Ajouter une réunion"
            >
              <option value="">+ Réunion…</option>
              {reunions.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </Select>
            <Select
              size="sm"
              value=""
              onChange={(e) => pick("documents", e.target.value)}
              aria-label="Ajouter un document"
            >
              <option value="">+ Document…</option>
              {ctx.names.docs.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["features", "blocks", "pages", "reunions", "documents"] as const).flatMap((k) =>
              (links[k] ?? []).map((v) => (
                <span
                  key={`${k}-${v}`}
                  className="inline-flex items-center gap-1 rounded-full bg-p3 px-2 py-0.5 text-caption text-tx2"
                >
                  {k === "features"
                    ? (ctx.names.features.get(v) ?? v)
                    : k === "reunions"
                      ? (ctx.names.reunions.get(v) ?? v)
                      : k === "blocks"
                        ? (ctx.names.blocks.get(v) ?? v)
                        : k === "pages"
                          ? (ctx.names.pages.get(v) ?? v)
                          : v.split("/").pop()}
                  <button
                    type="button"
                    className="text-tx3 hover:text-tx"
                    onClick={() => drop(k, v)}
                    aria-label={`Retirer ${v}`}
                  >
                    <Icon name="close" size={10} />
                  </button>
                </span>
              )),
            )}
          </div>
        </div>
        {confirmDelete && (
          <Callout tone="warning">
            Supprimer Q{question?.number} et sa discussion ? (L'historique Git la garde.)
          </Callout>
        )}
      </DialogBody>
      <DialogFooter>
        {question &&
          (confirmDelete ? (
            <Button variant="danger" disabled={busy} onClick={() => void remove()}>
              Confirmer la suppression
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
              Supprimer
            </Button>
          ))}
        <span className="grow" />
        <Button variant="ghost" onClick={onClose}>
          Annuler
        </Button>
        <Button variant="primary" disabled={busy || !text.trim()} onClick={() => void save()}>
          {question ? "Enregistrer" : "Ajouter la question"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

/* ---------- Faire le point avec l'IA ---------- */

function AiDialog({ repo, onClose }: { repo: string; onClose: () => void }) {
  const [request, setRequest] = useState("");
  const pasted = usePastedImages();
  const run = async () => {
    try {
      const images = await Promise.all(pasted.files.map(pastedImage));
      const text = request.trim() || (images.length > 0 ? "Voir les images jointes." : "");
      await cadence.runAction("traiter-questions", questionsContext(repo, null, text), { images });
      onClose();
    } catch (e) {
      cadence.notify(message(e), "error");
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={620}>
      <DialogHeader title="Faire le point avec l'IA" icon="sparkle" />
      <DialogBody className="flex flex-col gap-3">
        <p className="text-body-sm text-tx2">
          L'IA relit les questions en attente, cherche les réponses dans les documents, les
          comptes-rendus, les issues et le code, et propose pour chacune une réponse ou une
          hypothèse. Elle ne répond à votre place que si vous le lui demandez ici. Vous pouvez aussi
          coller un échange avec le client (mail, notes) : elle y relève les réponses et les
          nouvelles questions.
        </p>
        <Textarea
          rows={8}
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          placeholder="Facultatif : ce que vous attendez, ou un échange avec le client à exploiter"
          aria-label="Demande à l'IA"
          autoFocus
          {...pasted.bind}
        />
        <PastedImages images={pasted.images} onRemove={pasted.remove} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Annuler
        </Button>
        <Button variant="primary" icon="sparkle" onClick={() => void run()}>
          Ouvrir dans le chat
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
