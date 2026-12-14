/**
 * Morceaux partagés de l'architecture fonctionnelle : panneau latéral, puces, suppression en deux
 * temps (pas de `confirm()` dans l'iframe), éditeur des rôles du projet et des propriétés d'un
 * bloc (nom, rôle, couleur, services de l'architecture technique).
 */
import { useState, type ReactNode } from "react";
import { Button, Field, Icon, Input, Textarea, cn, type IconName } from "@cadence/ui";
import {
  blockStats,
  newRole,
  removeRole,
  type FBlock,
  type Fonctionnel,
  type LinkedIssue,
  type TechService,
} from "../../fonctionnel";
import { Colors } from "../archi/Inspector";

export function Panel({
  title,
  icon,
  aside,
  children,
}: {
  title: string;
  icon: IconName;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2 text-body-sm font-semibold text-tx">
        <Icon name={icon} size={14} className="text-tx3" />
        <span className="min-w-0 grow truncate">{title}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}

/** Titre de sous-section du panneau. */
export const Sub = ({ children }: { children: ReactNode }) => (
  <div className="text-caption font-semibold tracking-wide text-tx3 uppercase">{children}</div>
);

/** Puce cliquable (choix multiple) ; `on` : sélectionnée. */
export function Chip({
  on,
  onClick,
  children,
  title,
  color,
}: {
  on?: boolean;
  onClick?: () => void;
  children: ReactNode;
  title?: string;
  color?: string;
}) {
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      title={title}
      aria-pressed={onClick ? !!on : undefined}
      onClick={onClick}
      className={cn(
        "inline-flex h-[22px] max-w-full items-center gap-1 truncate rounded-badge border px-2 text-caption",
        on ? "border-clay/50 bg-clay-d text-tx" : "border-line bg-p2 text-tx2",
        onClick && "hover:border-line2 hover:text-tx",
      )}
    >
      {color && <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />}
      <span className="truncate">{children}</span>
    </Tag>
  );
}

/** Bouton de suppression en deux temps. */
export function DeleteButton({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  return armed ? (
    <div className="flex items-center gap-1.5">
      <Button size="sm" variant="danger" onClick={onConfirm}>
        Confirmer
      </Button>
      <Button size="sm" variant="quiet" onClick={() => setArmed(false)}>
        Annuler
      </Button>
    </div>
  ) : (
    <Button size="sm" variant="ghost" onClick={() => setArmed(true)}>
      {label}
    </Button>
  );
}

/** Champ d'ajout : texte puis Entrée (ou bouton). */
export function AddInput({
  placeholder,
  label,
  onAdd,
  className,
}: {
  placeholder: string;
  label: string;
  onAdd: (text: string) => void;
  className?: string;
}) {
  const [text, setText] = useState("");
  const add = () => {
    const t = text.trim();
    if (!t) return;
    onAdd(t);
    setText("");
  };
  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <Input
        size="sm"
        className="min-w-0 grow"
        placeholder={placeholder}
        aria-label={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
      />
      <Button size="sm" variant="secondary" icon="plus" disabled={!text.trim()} onClick={add}>
        {label}
      </Button>
    </div>
  );
}

/** Rôles du projet : nom, description, ajout, suppression (références nettoyées). */
export function RolesEditor({
  doc,
  onChange,
}: {
  doc: Fonctionnel;
  onChange: (next: Fonctionnel) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {doc.roles.length === 0 && (
        <p className="text-caption leading-[1.5] text-tx3">
          Aucun rôle : ajoutez les profils d'utilisateurs (client, administrateur, opérateur…). Ils
          servent aux pages, aux user stories et à la matrice des droits.
        </p>
      )}
      {doc.roles.map((r) => (
        <div key={r.id} className="flex flex-col gap-1 rounded-control border border-line p-2">
          <div className="flex items-center gap-1.5">
            <Icon name="user" size={13} className="shrink-0 text-tx3" />
            <Input
              size="sm"
              className="min-w-0 grow"
              aria-label="Nom du rôle"
              value={r.name}
              onChange={(e) =>
                onChange({
                  ...doc,
                  roles: doc.roles.map((x) => (x.id === r.id ? { ...x, name: e.target.value } : x)),
                })
              }
            />
            <Button
              size="xs"
              variant="quiet"
              icon="close"
              iconOnly
              aria-label={`Supprimer le rôle ${r.name}`}
              title="Supprimer le rôle (retiré des pages, user stories et droits)"
              onClick={() => onChange(removeRole(doc, r.id))}
            />
          </div>
          <Input
            size="sm"
            aria-label={`Description du rôle ${r.name}`}
            placeholder="Qui c'est, ce qu'il fait"
            value={r.description}
            onChange={(e) =>
              onChange({
                ...doc,
                roles: doc.roles.map((x) =>
                  x.id === r.id ? { ...x, description: e.target.value } : x,
                ),
              })
            }
          />
          <span className="mono text-caption text-tx3">{r.id}</span>
        </div>
      ))}
      <AddInput
        placeholder="Nouveau rôle (ex. Opérateur)"
        label="Rôle"
        onAdd={(name) => onChange({ ...doc, roles: [...doc.roles, newRole(doc, name)] })}
      />
    </div>
  );
}

/** Propriétés d'un bloc : nom, rôle du bloc, couleur, services techniques, compteurs. */
export function BlockEditor({
  block: b,
  services,
  issues,
  onChange,
}: {
  block: FBlock;
  services: TechService[];
  issues: Record<string, LinkedIssue>;
  onChange: (next: FBlock) => void;
}) {
  const stats = blockStats(b, issues);
  const unknown = b.services.filter((s) => !services.some((x) => x.id === s));
  return (
    <>
      <Field label="Nom" htmlFor={`bloc-name-${b.id}`}>
        <Input
          id={`bloc-name-${b.id}`}
          size="md"
          value={b.name}
          onChange={(e) => onChange({ ...b, name: e.target.value })}
        />
      </Field>
      <Field label="Rôle du bloc" htmlFor={`bloc-desc-${b.id}`} hint="une ou deux phrases">
        <Textarea
          id={`bloc-desc-${b.id}`}
          rows={3}
          value={b.description}
          placeholder="Ce que fait ce bloc, pour qui"
          onChange={(e) => onChange({ ...b, description: e.target.value })}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <Sub>Couleur</Sub>
        <Colors value={b.color ?? null} onChange={(color) => onChange({ ...b, color })} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Sub>Architecture technique</Sub>
        {services.length === 0 && unknown.length === 0 ? (
          <p className="text-caption leading-[1.5] text-tx3">
            Pas encore de services dans l'architecture technique : dessinez-la pour rattacher ce
            bloc aux services qui le réalisent.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {services.map((s) => (
              <Chip
                key={s.id}
                on={b.services.includes(s.id)}
                title={[s.tech, s.id].filter(Boolean).join(" · ")}
                onClick={() =>
                  onChange({
                    ...b,
                    services: b.services.includes(s.id)
                      ? b.services.filter((x) => x !== s.id)
                      : [...b.services, s.id],
                  })
                }
              >
                {s.name}
              </Chip>
            ))}
            {unknown.map((s) => (
              <Chip
                key={s}
                on
                title="Absent de l'architecture technique : cliquer pour retirer"
                onClick={() => onChange({ ...b, services: b.services.filter((x) => x !== s) })}
              >
                {s} (absent)
              </Chip>
            ))}
          </div>
        )}
      </div>
      <p className="text-caption leading-[1.6] text-tx3">
        {stats.pages} page{stats.pages > 1 ? "s" : ""} · {stats.features} fonctionnalité
        {stats.features > 1 ? "s" : ""} · {stats.roles} rôle{stats.roles > 1 ? "s" : ""} concerné
        {stats.roles > 1 ? "s" : ""} · {stats.issues.total} issue{stats.issues.total > 1 ? "s" : ""}{" "}
        liée{stats.issues.total > 1 ? "s" : ""}
        <span className="mono block">{b.id}</span>
      </p>
    </>
  );
}
