/**
 * Images collées (presse-papiers) ou glissées dans un champ d'écran de plugin, à joindre à une
 * action IA : `cadence.runAction(id, context, { images })`.
 *
 * ```ts
 * <textarea onPaste={async (e) => setImages([...images, ...(await pastedImages(e.clipboardData))])} />
 * ```
 */
import type { PastedImage } from "./protocol";

/** Types d'image acceptés par Cadence. */
export const IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/svg+xml",
] as const;

/** Taille maximale d'une image (avant base64). */
export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;

/** Fichiers image d'un collage ou d'un dépôt ; vide s'il n'y a que du texte. */
export function imageFilesOf(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const files = Array.from(data.files ?? []);
  const fromItems = Array.from(data.items ?? [])
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
  return (files.length > 0 ? files : fromItems).filter((file) =>
    (IMAGE_TYPES as readonly string[]).includes(file.type),
  );
}

/** Contenu en base64, sans préfixe `data:`. */
export async function base64Of(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Une image prête pour `runAction` ; rejette au-delà de 20 Mo. */
export async function pastedImage(file: File): Promise<PastedImage> {
  if (file.size > IMAGE_MAX_BYTES) throw new Error(`${file.name || "L'image"} dépasse 20 Mo.`);
  return { name: file.name || null, mime: file.type, data: await base64Of(file) };
}

/** Images d'un collage ou d'un dépôt, prêtes pour `runAction`. */
export function pastedImages(data: DataTransfer | null | undefined): Promise<PastedImage[]> {
  return Promise.all(imageFilesOf(data).map(pastedImage));
}
