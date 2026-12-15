/**
 * Visionneuse d'une page d'artefact, rendue dans une iframe isolée : la page « bac à sable » du
 * plugin (`viewer.sandbox.html`, origine opaque, sans accès au plugin ni connexion) reçoit le HTML
 * et l'affiche ; elle peut charger scripts, styles, polices et images publics (Tailwind, icônes,
 * Google Fonts…) comme dans un artefact claude.ai. Deux modes :
 * - « Page » (études, docs) : la page occupe toute la largeur et défile comme un document ;
 * - « Plan de travail » (designs) : fond pointillé, l'écran posé à sa taille réelle puis mis à
 *   l'échelle, zoom par paliers, Ctrl + molette, « Ajuster », « 100 % ».
 * Plein écran : l'écran seul, en vrai plein écran (Cadence passe sa fenêtre en plein écran),
 * comme l'app qu'il préfigure ; Échap pour sortir.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button, Icon, Select, cn } from "@cadence/ui";
import { clampZoom, fitZoom, previewSize, stepZoom, type Size } from "../../artboard";
import { pageLabel } from "../../artefacts";
import { SegmentedTabs } from "../../components";

export type FrameMode = "page" | "plan";

/** Page du plugin qui affiche le HTML d'un artefact (voir son en-tête). */
const VIEWER = "viewer.sandbox.html";

/** Délai au-delà duquel une visionneuse muette est remplacée par l'affichage intégré. */
const VIEWER_TIMEOUT = 2500;

/**
 * Iframe de la visionneuse : elle annonce qu'elle est prête, on lui remet le HTML (nouveau HTML :
 * nouvelle iframe). Si elle ne répond pas (ancien Cadence, navigateur qui la bloque), repli sur
 * l'affichage intégré (`srcdoc`), soumis à la CSP du plugin : sans ressources externes.
 */
function ArtefactPage({
  title,
  html,
  className,
  style,
}: {
  title: string;
  html: string;
  className?: string;
  style?: CSSProperties;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [inline, setInline] = useState(false);
  useEffect(() => {
    let ready = false;
    const onMessage = (e: MessageEvent) => {
      const win = frame.current?.contentWindow;
      if (ready || !win || e.source !== win) return;
      if ((e.data as { type?: string } | null)?.type !== "cadence:viewer-ready") return;
      ready = true;
      win.postMessage({ type: "cadence:artefact", html }, "*");
    };
    window.addEventListener("message", onMessage);
    const timer = window.setTimeout(() => !ready && setInline(true), VIEWER_TIMEOUT);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
    };
  }, [html]);
  return inline ? (
    <iframe
      title={title}
      sandbox="allow-scripts"
      srcDoc={html}
      className={className}
      style={style}
    />
  ) : (
    <iframe
      ref={frame}
      title={title}
      sandbox="allow-scripts"
      src={VIEWER}
      className={className}
      style={style}
    />
  );
}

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
  const root = useRef<HTMLDivElement>(null);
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
  // Plein écran natif : Échap (géré par le navigateur) le quitte ; repli dans la vue sinon.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && exitFull();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  const enterFull = () => {
    setFull(true);
    root.current?.requestFullscreen?.().catch(() => {});
  };
  const exitFull = () => {
    setFull(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };

  const frameTitle = `${title} — ${label}`;
  // Même élément racine dans les deux cas : c'est lui qui est en plein écran.
  const fullView = full ? (
    <>
      <ArtefactPage
        key={html}
        title={frameTitle}
        html={html}
        className="absolute inset-0 h-full w-full border-0"
      />
      <div className="absolute top-3 right-3 flex items-center gap-1.5 rounded-control border border-line bg-panel/90 p-1 opacity-40 shadow-lg transition-opacity hover:opacity-100 focus-within:opacity-100">
        {pages.length > 1 && (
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
        )}
        <Button size="xs" variant="ghost" icon="close" onClick={exitFull}>
          Quitter le plein écran
        </Button>
      </div>
    </>
  ) : null;

  return (
    <div
      ref={root}
      className={
        full
          ? "fixed inset-0 z-50 bg-white"
          : "flex min-h-[560px] grow flex-col overflow-hidden rounded-card border border-line2"
      }
    >
      {fullView ?? (
        <>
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
            {pages.length > 1 && (
              <span className="text-caption text-tx3">{pages.length} pages</span>
            )}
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
            <Button size="xs" variant="ghost" icon="eye" onClick={enterFull}>
              Plein écran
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
              <ArtefactPage
                key={html}
                title={frameTitle}
                html={html}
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
                    <ArtefactPage
                      key={html}
                      title={frameTitle}
                      html={html}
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
        </>
      )}
    </div>
  );
}
