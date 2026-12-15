/**
 * Scénarios (diagrammes de séquence) : chaque étape va d'une carte à une autre, de groupe à
 * groupe si on le précise, et se pose sur le lien entre les deux cartes, numérotée.
 */
import { useState } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Field,
  Input,
  Textarea,
  cn,
} from "@cadence/ui";
import type { ArchiSequence, ArchiStep, Architecture } from "../../domain";
import { archiId } from "../../archi";
import { STATUS_META } from "../../archiSchemas";

const small = "h-7 rounded-[6px] border border-line bg-p2 px-1.5 text-caption text-tx";

export function SequenceDialog({
  architecture: a,
  current,
  onChange,
  onShow,
  onClose,
}: {
  architecture: Architecture;
  current: string | null;
  onChange: (a: Architecture) => void;
  onShow: (id: string | null) => void;
  onClose: () => void;
}) {
  const sequences = a.sequences ?? [];
  const [open, setOpen] = useState<string | null>(current ?? sequences[0]?.id ?? null);
  const seq = sequences.find((q) => q.id === open) ?? null;
  const setSeqs = (next: ArchiSequence[]) => onChange({ ...a, sequences: next });
  const set = (next: ArchiSequence) => setSeqs(sequences.map((q) => (q.id === next.id ? next : q)));
  const setStep = (i: number, st: ArchiStep) =>
    seq && set({ ...seq, steps: seq.steps.map((x, j) => (j === i ? st : x)) });
  const groupsOf = (card: string) => a.services.find((s) => s.id === card)?.groups ?? [];

  const add = () => {
    const id = archiId(
      "scenario",
      sequences.map((q) => q.id),
      "scenario",
    );
    const first = a.links[0];
    setSeqs([
      ...sequences,
      {
        id,
        name: "Nouveau scénario",
        steps: first ? [{ from: first.from, to: first.to, label: "" }] : [],
      },
    ]);
    setOpen(id);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={980}>
      <DialogHeader title="Scénarios" icon="play" meta="diagrammes de séquence" />
      <DialogBody className="max-h-[70vh] min-h-[380px] flex-row gap-4 overflow-y-auto">
        <div className="flex w-[180px] shrink-0 flex-col gap-1 border-r border-line pr-3">
          {sequences.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => setOpen(q.id)}
              className={cn(
                "truncate rounded-[6px] px-2 py-1.5 text-left text-body-sm",
                q.id === open ? "bg-clay-d text-clay" : "text-tx2 hover:bg-p3",
              )}
            >
              {q.name || q.id}
            </button>
          ))}
          <Button
            size="xs"
            variant="secondary"
            icon="plus"
            className="mt-1 self-start"
            onClick={add}
          >
            Scénario
          </Button>
        </div>
        {!seq ? (
          <p className="text-body-sm text-tx3">
            Un scénario raconte un parcours (« Passer une commande ») étape par étape, de carte en
            carte : il s'affiche sur le canvas, numéroté sur les liens.
          </p>
        ) : (
          <div className="flex min-w-0 grow flex-col gap-3">
            <div className="flex gap-2">
              <Field label="Nom" htmlFor="archi-seq-name">
                <Input
                  id="archi-seq-name"
                  size="sm"
                  value={seq.name}
                  onChange={(e) => set({ ...seq, name: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Description" htmlFor="archi-seq-desc">
              <Textarea
                id="archi-seq-desc"
                rows={2}
                value={seq.description ?? ""}
                onChange={(e) => set({ ...seq, description: e.target.value })}
              />
            </Field>
            <div className="flex flex-col gap-1.5">
              <div className="text-caption font-semibold tracking-wide text-tx3 uppercase">
                Étapes
              </div>
              {seq.steps.map((st, i) => {
                const linked = a.links.some(
                  (l) =>
                    (l.from === st.from && l.to === st.to) ||
                    (l.from === st.to && l.to === st.from),
                );
                return (
                  <div
                    key={i}
                    className="flex flex-wrap items-center gap-1 rounded-[6px] border border-line p-1.5"
                  >
                    <b className="w-5 text-center text-caption">{i + 1}</b>
                    <select
                      aria-label="De"
                      className={small}
                      value={st.from}
                      onChange={(e) =>
                        setStep(i, { ...st, from: e.target.value, from_group: undefined })
                      }
                    >
                      {a.services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {groupsOf(st.from).length > 0 && (
                      <select
                        aria-label="Groupe de départ"
                        className={small}
                        value={st.from_group ?? ""}
                        onChange={(e) =>
                          setStep(i, { ...st, from_group: e.target.value || undefined })
                        }
                      >
                        <option value="">—</option>
                        {groupsOf(st.from).map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="text-tx3">{st.back ? "⇠" : "→"}</span>
                    <select
                      aria-label="Vers"
                      className={small}
                      value={st.to}
                      onChange={(e) =>
                        setStep(i, { ...st, to: e.target.value, to_group: undefined })
                      }
                    >
                      {a.services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {groupsOf(st.to).length > 0 && (
                      <select
                        aria-label="Groupe d'arrivée"
                        className={small}
                        value={st.to_group ?? ""}
                        onChange={(e) =>
                          setStep(i, { ...st, to_group: e.target.value || undefined })
                        }
                      >
                        <option value="">—</option>
                        {groupsOf(st.to).map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      aria-label="Message"
                      className={cn(small, "mono min-w-[140px] grow")}
                      placeholder="POST /commandes"
                      value={st.label}
                      onChange={(e) => setStep(i, { ...st, label: e.target.value })}
                    />
                    <label className="flex items-center gap-1 text-caption text-tx2">
                      <input
                        type="checkbox"
                        checked={!!st.back}
                        onChange={(e) => setStep(i, { ...st, back: e.target.checked })}
                      />
                      réponse
                    </label>
                    <select
                      aria-label="Écart avec le code"
                      className={small}
                      value={st.status ?? ""}
                      onChange={(e) =>
                        setStep(i, {
                          ...st,
                          status: (e.target.value || null) as ArchiStep["status"],
                        })
                      }
                    >
                      <option value="">conforme</option>
                      <option value="manque">{STATUS_META.manque.short}</option>
                      <option value="hors_plan">{STATUS_META.hors_plan.short}</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`Retirer l'étape ${i + 1}`}
                      className="px-1 text-tx3 hover:text-tx"
                      onClick={() => set({ ...seq, steps: seq.steps.filter((_, j) => j !== i) })}
                    >
                      ×
                    </button>
                    {!linked && (
                      <span className="w-full pl-6 text-caption text-red">
                        Ces deux cartes ne sont pas reliées.
                      </span>
                    )}
                  </div>
                );
              })}
              <Button
                size="xs"
                variant="secondary"
                icon="plus"
                className="self-start"
                disabled={a.services.length === 0}
                onClick={() => {
                  const last = seq.steps[seq.steps.length - 1];
                  const from = last?.to ?? a.services[0]!.id;
                  const to = a.links.find((l) => l.from === from)?.to ?? last?.from ?? from;
                  set({ ...seq, steps: [...seq.steps, { from, to, label: "" }] });
                }}
              >
                Étape
              </Button>
            </div>
            <div className="mt-auto flex gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSeqs(sequences.filter((q) => q.id !== seq.id));
                  if (current === seq.id) onShow(null);
                  setOpen(null);
                }}
              >
                Supprimer le scénario
              </Button>
            </div>
          </div>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Fermer
        </Button>
        {seq && (
          <Button
            variant="primary"
            onClick={() => {
              onShow(seq.id);
              onClose();
            }}
          >
            Afficher sur le canvas
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  );
}
