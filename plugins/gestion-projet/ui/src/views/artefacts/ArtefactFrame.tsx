/**
 * Visionneuse d'une page d'artefact, rendue dans une iframe isolée (`sandbox`, sans accès au
 * plugin ni au réseau ; images et styles incorporés par le serveur). Deux modes :
 * - « Page » (études, docs) : la page occupe toute la largeur et défile comme un document ;
 * - « Plan de travail » (designs) : fond pointillé, l'écran posé à sa taille réelle puis mis à
 *   l'échelle, zoom par paliers, Ctrl + molette, « Ajuster », « 100 % ».
 * Plein écran dans les deux modes (Échap pour sortir).
 */
import { useEffect, useRef, useState } from "react";
import { Button, Icon, Select, cn } from "@cadence/ui";
import { clampZoom, fitZoom, previewSize, stepZoom, type Size } from "../../artboard";
import { pageLabel } from "../../artefacts";
import { SegmentedTabs } from "../../components";

export type FrameMode = "page" | "plan";

export function ArtefactFrame({
  title,
  html,
  pages,
  current,
  onPick,
  mode,
  onMode,
}: {
  title: string;
  html: string;
  pages: string[];
  current: string | null;
  onPick: (page: string) => void;
  mode: FrameMode;
  onMode: (mode: FrameMode) => void;
}) {
  const size = previewSize(html);
  const area = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  const [full, setFull] = useState(false);
  // La ligne du nom de l'écran (28 px) se retire de la hauteur disponible.
  const z = zoom ?? fitZoom(size, { width: box.width, height: box.height - 28 });
  const zoomRef = useRef(z);
  zoomRef.current = z;
  const label = current ? pageLabel(current) : title;

  // Nouvel écran ou nouveau mode : on recadre.
  useEffect(() => setZoom(null), [current, mode]);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setBox({ width: el.clientWidth, height: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Ctrl + molette : zoom du plan de travail (écouteur non passif pour bloquer le zoom de la page).
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (mode !== "plan" || (!e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      setZoom(clampZoom(zoomRef.current * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [mode]);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  return (
    <div
      className={cn(
        "flex min-h-[560px] grow flex-col overflow-hidden rounded-card border border-line2",
        full && "fixed inset-3 z-50 min-h-0 shadow-2xl",
      )}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <Icon name="file" size={14} className="text-tx3" />
        {pages.length > 1 ? (
          <Select
            size="sm"
            value={current ?? ""}
            onChange={(e) => onPick(e.target.value)}
            aria-label="Page de l'artefact"
          >
            {pages.map((p) => (
              <option key={p} value={p}>
                {pageLabel(p)}
              </option>
            ))}
          </Select>
        ) : (
          <span className="text-caption text-tx2">{label}</span>
        )}
        {pages.length > 1 && <span className="text-caption text-tx3">{pages.length} pages</span>}
        <div className="grow" />
        <SegmentedTabs
          label="Affichage"
          value={mode}
          onChange={onMode}
          items={[
            { id: "page", label: "Page" },
            { id: "plan", label: "Plan de travail" },
          ]}
        />
        {mode === "plan" && (
          <>
            <Button
              size="xs"
              variant="ghost"
              aria-label="Dézoomer"
              onClick={() => setZoom(stepZoom(z, -1))}
            >
              −
            </Button>
            <span className="mono w-[46px] text-center text-caption text-tx2">
              {Math.round(z * 100)} %
            </span>
            <Button
              size="xs"
              variant="ghost"
              aria-label="Zoomer"
              onClick={() => setZoom(stepZoom(z, 1))}
            >
              +
            </Button>
            <Button
              size="xs"
              variant={zoom === null ? "secondary" : "ghost"}
              onClick={() => setZoom(null)}
            >
              Ajuster
            </Button>
            <Button
              size="xs"
              variant={zoom === 1 ? "secondary" : "ghost"}
              onClick={() => setZoom(1)}
            >
              100 %
            </Button>
          </>
        )}
        <Button
          size="xs"
          variant="ghost"
          icon={full ? "close" : "eye"}
          onClick={() => setFull((f) => !f)}
        >
          {full ? "Quitter le plein écran" : "Plein écran"}
        </Button>
      </div>
      <div
        ref={area}
        className={cn(
          "relative min-h-0 grow",
          mode === "plan" ? "overflow-auto" : "overflow-hidden",
        )}
        style={
          mode === "plan"
            ? {
                backgroundColor: "var(--color-bg)",
                backgroundImage: "radial-gradient(var(--color-line2) 1px, transparent 1px)",
                backgroundSize: "18px 18px",
              }
            : { backgroundColor: "white" }
        }
      >
        {mode === "page" ? (
          <iframe
            title={`${title} — ${label}`}
            sandbox="allow-scripts"
            srcDoc={html}
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : (
          <div className="flex min-h-full w-max min-w-full items-start justify-center p-12">
            <div>
              <div className="mb-2 flex items-baseline gap-2 text-caption">
                <span className="font-medium text-tx2">{label}</span>
                <span className="mono text-tx3">
                  {size.width} × {size.height}
                </span>
              </div>
              <div
                className="relative overflow-hidden rounded-[3px] shadow-2xl ring-1 ring-line2"
                style={{ width: size.width * z, height: size.height * z }}
              >
                <iframe
                  title={`${title} — ${label}`}
                  sandbox="allow-scripts"
                  srcDoc={html}
                  className="absolute top-0 left-0 border-0"
                  style={{
                    width: size.width,
                    height: size.height,
                    transform: `scale(${z})`,
                    transformOrigin: "0 0",
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
