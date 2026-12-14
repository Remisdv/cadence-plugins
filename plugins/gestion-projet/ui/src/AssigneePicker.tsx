/**
 * Assignés façon Monday : avatar GitHub (initiales en repli), pile d'avatars, et liste des membres
 * assignables avec recherche pour ajouter ou retirer (en menu flottant dans la table et la fiche,
 * dans la page pour « Nouvelle issue »).
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Button, Icon, Input, Spinner, cn, initialsOf } from "@cadence/ui";
import {
  MAX_ASSIGNEES,
  peopleOptions,
  personColor,
  sameLogin,
  toggleAssignee,
  type Assignee,
} from "./assignees";
import { useAvatar } from "./useAssignees";

const avatarSizes = {
  16: "size-4 text-[7px]",
  20: "size-5 text-[8px]",
  24: "size-6 text-[10px]",
  28: "size-7 text-[11px]",
} as const;

/** Avatar GitHub d'un login ; initiales sur une couleur propre à la personne en repli. */
export function UserAvatar({
  login,
  size = 20,
  className,
  title,
}: {
  login: string;
  size?: keyof typeof avatarSizes;
  className?: string;
  title?: string;
}) {
  const src = useAvatar(login);
  const [failed, setFailed] = useState<string | null>(null);
  const image = src && failed !== src ? src : null;
  return (
    <span
      title={title ?? login}
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-ink",
        avatarSizes[size],
        className,
      )}
      style={{ background: image ? "var(--color-avatar)" : personColor(login) }}
    >
      {image ? (
        <img
          src={image}
          alt=""
          className="size-full object-cover"
          onError={() => setFailed(image)}
        />
      ) : (
        initialsOf(login)
      )}
    </span>
  );
}

/** Pile d'avatars (3 au plus, puis « +N ») ; le titre liste tous les logins. */
export function AvatarStack({
  logins,
  max = 3,
  size = 20,
}: {
  logins: readonly string[];
  max?: number;
  size?: keyof typeof avatarSizes;
}) {
  const shown = logins.length > max ? logins.slice(0, max - 1) : logins;
  const rest = logins.length - shown.length;
  return (
    <span className="flex shrink-0 items-center" title={logins.join(", ")}>
      {shown.map((login, i) => (
        <UserAvatar
          key={login}
          login={login}
          size={size}
          title={login}
          className={cn("ring-2 ring-panel", i > 0 && "-ml-1.5")}
        />
      ))}
      {rest > 0 && (
        <span
          className={cn(
            "-ml-1.5 inline-flex items-center justify-center rounded-full bg-p4 font-semibold text-tx2 ring-2 ring-panel",
            avatarSizes[size],
          )}
        >
          +{rest}
        </span>
      )}
    </span>
  );
}

/** Avatars et logins, les uns à la suite des autres (fiche, cartes). */
export function AssigneeNames({
  logins,
  me,
  size = 20,
}: {
  logins: readonly string[];
  me?: string | null;
  size?: keyof typeof avatarSizes;
}) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
      {logins.map((login) => (
        <span key={login} className="inline-flex min-w-0 items-center gap-1.5">
          <UserAvatar login={login} size={size} />
          <span className="truncate">
            {login}
            {me && sameLogin(login, me) && <span className="text-tx3"> (moi)</span>}
          </span>
        </span>
      ))}
    </span>
  );
}

export interface AssigneeChoice {
  /** Membres assignables du dépôt de l'issue (`list_assignees`). */
  people: readonly Assignee[];
  /** Logins assignés. */
  value: readonly string[];
  onChange: (next: string[]) => void;
  /** Compte connecté, proposé en premier (« moi »). */
  me: string | null;
  loading?: boolean;
  error?: string | null;
  /** « Inviter un membre » : vers l'écran « Dépôt et équipe ». */
  onInvite?: () => void;
}

/** Assignés (retirables), recherche et membres à cocher. */
export function AssigneeList({
  people,
  value,
  onChange,
  me,
  loading,
  error,
  onInvite,
  autoFocus,
  className,
}: AssigneeChoice & { autoFocus?: boolean; className?: string }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const options = peopleOptions(people, value, me, query);
  const full = value.length >= MAX_ASSIGNEES;
  const at = Math.min(active, Math.max(options.length - 1, 0));
  const chosen = (login: string) => value.some((v) => sameLogin(v, login));
  const toggle = (login: string) => {
    if (!chosen(login) && full) return;
    onChange(toggleAssignee(value, login));
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((at + step + options.length) % Math.max(options.length, 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const o = options[at];
      if (o) toggle(o.login);
    }
  };
  return (
    <div className={cn("flex flex-col", className)}>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-line p-2">
          {value.map((login) => (
            <span
              key={login}
              className="inline-flex h-[26px] items-center gap-1.5 rounded-full border border-line2 bg-p2 pr-1 pl-[3px] text-caption text-tx"
            >
              <UserAvatar login={login} size={20} />
              {login}
              <button
                type="button"
                onClick={() => onChange(value.filter((v) => !sameLogin(v, login)))}
                aria-label={`Retirer ${login}`}
                title={`Retirer ${login}`}
                className="flex size-[18px] items-center justify-center rounded-full text-tx3 hover:bg-p4 hover:text-tx"
              >
                <Icon name="close" size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="relative p-2">
        <span className="pointer-events-none absolute top-1/2 left-[18px] flex -translate-y-1/2 text-tx3">
          <Icon name="search" size={13} />
        </span>
        <Input
          size="sm"
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKey}
          placeholder="Rechercher un membre…"
          aria-label="Rechercher un membre"
          aria-controls={listId}
          aria-activedescendant={options[at] ? `${listId}-${at}` : undefined}
          className="w-full pl-8"
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-multiselectable
        aria-label="Membres assignables"
        className="flex max-h-[232px] flex-col overflow-y-auto px-1 pb-1"
      >
        {loading && options.length === 0 && (
          <div className="flex items-center gap-2 px-2.5 py-2 text-caption text-tx3">
            <Spinner size={11} /> Lecture des membres…
          </div>
        )}
        {!loading && options.length === 0 && (
          <div className="px-2.5 py-2 text-caption text-tx3">
            {query.trim() ? "Aucun membre ne correspond." : "Aucun membre assignable."}
          </div>
        )}
        {options.map((o, i) => {
          const on = chosen(o.login);
          const blocked = !on && full;
          return (
            <div
              key={o.login}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={on}
              aria-disabled={blocked || undefined}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => toggle(o.login)}
              className={cn(
                "flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-control px-2 text-body-sm text-tx2 select-none",
                i === at && "bg-p3 text-tx",
                blocked && "cursor-not-allowed opacity-50",
              )}
            >
              <span
                className={cn(
                  "flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
                  on ? "border-clay bg-clay text-ink" : "border-line2",
                )}
              >
                {on && <Icon name="check" size={11} />}
              </span>
              <UserAvatar login={o.login} size={20} />
              <span className="min-w-0 truncate">{o.login}</span>
              {me && sameLogin(o.login, me) && <span className="text-caption text-tx3">moi</span>}
            </div>
          );
        })}
      </div>
      {(error || full || onInvite) && (
        <div className="flex flex-col gap-1 border-t border-line px-2.5 py-2 text-caption text-tx3">
          {error && <span className="text-red">Membres illisibles : {error}</span>}
          {full && <span>{MAX_ASSIGNEES} assignés au plus (limite GitHub).</span>}
          {onInvite && (
            <Button
              type="button"
              size="xs"
              variant="quiet"
              icon="user"
              className="self-start"
              onClick={onInvite}
            >
              Inviter un membre
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

const PANEL_WIDTH = 272;

/**
 * Bouton qui ouvre la liste des membres en menu flottant (rendu hors de la table, pour ne pas
 * être coupé par son défilement). Chaque case cochée est enregistrée tout de suite (`onChange`).
 */
export function AssigneeMenu({
  children,
  title,
  className,
  align = "start",
  ...choice
}: AssigneeChoice & {
  children: ReactNode;
  title?: string;
  className?: string;
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  // Choix en cours : plusieurs cases cochées de suite s'ajoutent sans attendre GitHub.
  const [draft, setDraft] = useState<string[] | null>(null);
  const [pos, setPos] = useState<CSSProperties>({ visibility: "hidden" });
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    setDraft(null);
    trigger.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const t = trigger.current?.getBoundingClientRect();
      const h = panel.current?.offsetHeight ?? 0;
      if (!t) return;
      const below = t.bottom + 4;
      const top = below + h > window.innerHeight - 8 && t.top - 4 - h > 8 ? t.top - 4 - h : below;
      const start = align === "end" ? t.right - PANEL_WIDTH : t.left;
      const left = Math.max(8, Math.min(start, window.innerWidth - PANEL_WIDTH - 8));
      setPos({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, align, draft]);

  // Recherche prête à la saisie une fois le menu placé (masqué, il ne peut pas prendre le focus).
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => panel.current?.querySelector("input")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panel.current?.contains(target) || trigger.current?.contains(target)) return;
      setOpen(false);
      setDraft(null);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  });

  return (
    <>
      <button
        ref={trigger}
        type="button"
        title={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : (setPos({ visibility: "hidden" }), setOpen(true)))}
        className={className}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label="Assignés"
            className="fixed z-50 overflow-hidden rounded-card border border-line2 bg-panel shadow-modal"
            style={{ ...pos, width: PANEL_WIDTH }}
          >
            <AssigneeList
              {...choice}
              value={draft ?? choice.value}
              onChange={(next) => {
                setDraft(next);
                choice.onChange(next);
              }}
            />
          </div>,
          document.body,
        )}
    </>
  );
}
