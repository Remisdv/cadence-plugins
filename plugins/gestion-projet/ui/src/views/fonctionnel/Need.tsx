/**
 * Besoin du client noté sur 20 : pastille (listes, cartes, backlog) et champ d'édition (panneau
 * d'une fonctionnalité), avec la justification de la note.
 */
import { useState } from "react";
import { Badge, Button, Textarea, cn } from "@cadence/ui";
import { MAX_NEED, needMeta, parseNeed } from "../../fonctionnel";

/** « 16/20 », à la couleur du niveau ; rien si la fonctionnalité n'est pas notée. */
export function NeedBadge({
  need,
  note,
  compact,
}: {
  need: number | null | undefined;
  note?: string;
  compact?: boolean;
}) {
  if (need === null || need === undefined) return null;
  const m = needMeta(need);
  return (
    <span title={`Besoin client : ${need}/${MAX_NEED} — ${m.label}${note ? `\n${note}` : ""}`}>
      <Badge tone={m.tone} mono>
        {compact ? need : `${need}/${MAX_NEED}`}
      </Badge>
    </span>
  );
}

/** Note sur 20 (curseur et saisie) et sa justification. */
export function NeedField({
  need,
  note,
  onChange,
}: {
  need: number | null | undefined;
  note: string;
  onChange: (need: number | null, note: string) => void;
}) {
  const [text, setText] = useState(need === null || need === undefined ? "" : String(need));
  const value = need ?? null;
  const set = (n: number | null) => {
    setText(n === null ? "" : String(n));
    onChange(n, note);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="text-small font-medium text-tx2">Besoin client</span>
        <span className="text-caption text-tx3">à quel point il en a besoin, il la veut</span>
        <div className="grow" />
        {value !== null && (
          <span className={cn("text-caption font-medium")}>
            <NeedBadge need={value} /> <span className="text-tx3">{needMeta(value).label}</span>
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={MAX_NEED}
          step={1}
          value={value ?? 10}
          aria-label="Besoin client sur 20"
          onChange={(e) => set(Number(e.target.value))}
          className={cn("grow accent-clay", value === null && "opacity-40")}
        />
        <input
          className="h-8 w-[52px] rounded-control border border-line bg-p2 px-2 text-center text-body-sm text-tx outline-none focus:border-clay"
          inputMode="numeric"
          aria-label="Note sur 20"
          placeholder="—"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            onChange(parseNeed(e.target.value), note);
          }}
        />
        <span className="text-caption text-tx3">/ {MAX_NEED}</span>
        {value !== null && (
          <Button size="xs" variant="quiet" onClick={() => set(null)} title="Retirer la note">
            Effacer
          </Button>
        )}
      </div>
      <Textarea
        rows={2}
        aria-label="Justification de la note"
        placeholder="Pourquoi cette note ? (cahier des charges § 3, réunion du 12/11…)"
        value={note}
        onChange={(e) => onChange(value, e.target.value)}
      />
    </div>
  );
}
