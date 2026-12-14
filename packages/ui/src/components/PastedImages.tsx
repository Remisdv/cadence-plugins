/**
 * Images collées ou glissées dans un champ qui part à l'IA : `usePastedImages` garde les fichiers
 * (et leurs aperçus), `PastedImages` les montre en vignettes retirables. À l'envoi, le plugin les
 * convertit avec `pastedImage` du SDK et les passe à `cadence.runAction(id, context, { images })`.
 */
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { cn } from "../lib/cn";
import { Icon } from "../icons/Icon";

const IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/svg+xml",
];
const MAX_IMAGES = 10;

export interface PastedFile {
  file: File;
  /** URL locale de l'aperçu (`blob:`). */
  url: string;
}

function imagesIn(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = Array.from(data.files ?? []);
  const fromItems = Array.from(data.items ?? [])
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
  return (files.length > 0 ? files : fromItems).filter((f) => IMAGE_TYPES.includes(f.type));
}

/**
 * Images d'un champ : `bind` se pose sur le champ (collage) ou sur son cadre (dépôt) ; le texte
 * collé passe normalement.
 */
export function usePastedImages() {
  const [images, setImages] = useState<PastedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const current = useRef(images);
  current.current = images;
  // Aperçus libérés au démontage.
  useEffect(() => () => current.current.forEach((i) => URL.revokeObjectURL(i.url)), []);

  const add = (files: File[]) =>
    setImages((list) => [
      ...list,
      ...files.slice(0, Math.max(0, MAX_IMAGES - list.length)).map((file) => ({
        file,
        url: URL.createObjectURL(file),
      })),
    ]);
  const remove = (url: string) => {
    URL.revokeObjectURL(url);
    setImages((list) => list.filter((i) => i.url !== url));
  };
  const clear = () => {
    current.current.forEach((i) => URL.revokeObjectURL(i.url));
    setImages([]);
  };
  const bind = {
    onPaste: (e: ClipboardEvent<HTMLElement>) => {
      const files = imagesIn(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      add(files);
    },
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (Array.from(e.dataTransfer.types).includes("Files")) {
        e.preventDefault();
        setDragging(true);
      }
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: DragEvent<HTMLElement>) => {
      setDragging(false);
      const files = imagesIn(e.dataTransfer);
      if (files.length === 0) return;
      e.preventDefault();
      add(files);
    },
  };
  return { images, files: images.map((i) => i.file), add, remove, clear, bind, dragging };
}

export interface PastedImagesProps {
  images: PastedFile[];
  onRemove: (url: string) => void;
  /** Rappel « collez une image » quand la liste est vide. */
  hint?: boolean;
  className?: string;
}

export function PastedImages({ images, onRemove, hint = true, className }: PastedImagesProps) {
  if (images.length === 0)
    return hint ? (
      <p className={cn("flex items-center gap-1.5 text-caption text-tx3", className)}>
        <Icon name="file" size={11} />
        Collez (Ctrl+V) ou glissez des images : l'IA les verra.
      </p>
    ) : null;
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {images.map((image) => (
        <span
          key={image.url}
          title={image.file.name}
          className="relative inline-flex size-14 overflow-hidden rounded-control border border-line bg-p2"
        >
          <img
            src={image.url}
            alt={`Image jointe : ${image.file.name}`}
            className="size-full object-cover"
          />
          <button
            type="button"
            aria-label={`Retirer ${image.file.name}`}
            onClick={() => onRemove(image.url)}
            className="absolute top-0.5 right-0.5 inline-flex size-4 items-center justify-center rounded-sm bg-bg/80 text-tx2 hover:text-tx"
          >
            <Icon name="close" size={10} />
          </button>
        </span>
      ))}
    </div>
  );
}
