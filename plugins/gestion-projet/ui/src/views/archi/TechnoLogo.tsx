/** Logo d'une techno sur une tuile claire (lisible dans les deux thèmes), ou ses initiales. */
import { cn } from "@cadence/ui";
import { logoUri, type Catalog } from "../../technos";

export function TechnoLogo({
  id,
  label,
  catalog,
  size = 32,
  color,
  className,
}: {
  /** Identifiant du catalogue, ou libellé libre. */
  id?: string | null;
  /** Nom affiché si la techno n'est pas au catalogue (initiales). */
  label?: string;
  catalog: Catalog | null;
  size?: number;
  /** Couleur des initiales (carte personnalisée). */
  color?: string | null;
  className?: string;
}) {
  const techno = id ? catalog?.byId.get(id) : undefined;
  const uri = techno ? logoUri(techno) : null;
  const name = techno?.name ?? label ?? id ?? "?";
  const initials =
    name
      .split(/[\s.\-_/]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?";
  return (
    <span
      title={name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[7px] bg-white ring-1 ring-black/10",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {uri ? (
        <img
          src={uri}
          alt=""
          draggable={false}
          style={{ width: size * 0.68, height: size * 0.68 }}
          className="object-contain"
        />
      ) : (
        <span
          className="font-semibold"
          style={{
            fontSize: Math.max(8, size * 0.36),
            color: color ?? techno?.color ?? "#5b6472",
          }}
        >
          {initials}
        </span>
      )}
    </span>
  );
}
