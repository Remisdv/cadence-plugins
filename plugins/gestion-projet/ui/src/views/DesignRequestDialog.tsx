/**
 * « Créer un design » : on écrit d'abord la demande (écrans, parcours, états), on choisit le
 * service de l'architecture concerné (un design par service) et, au besoin, l'artefact design à
 * modifier ; l'action `creer-design` part ensuite avec ce contexte
 * (`{ type: "demande-design", repo, request, design?, service? }`). Sans demande, rien n'est lancé.
 */
import { useId, useState } from "react";
import { cadence, isCadenceError, pastedImage } from "@cadence/plugin-sdk";
import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Field,
  PastedImages,
  Select,
  Spinner,
  Textarea,
  usePastedImages,
} from "@cadence/ui";
import type { Artefact } from "../artefacts";
import { designRequestContext, type ArchiService } from "../domain";

export function DesignRequestDialog({
  repo,
  designs,
  services,
  onClose,
}: {
  repo: string;
  /** Artefacts design du projet, proposés comme point de départ à modifier. */
  designs: Artefact[];
  /** Services de l'architecture : le design en concerne un (ou tout le projet). */
  services: ArchiService[];
  onClose: () => void;
}) {
  const ids = { request: useId(), design: useId(), service: useId() };
  const [request, setRequest] = useState("");
  const [design, setDesign] = useState("");
  const [service, setService] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pasted = usePastedImages();
  // Images seules : la demande renvoie à elles.
  const asked = request.trim() || (pasted.images.length > 0 ? "Voir les images jointes." : "");
  const context = designRequestContext(repo, asked, design || null, service || null);

  const launch = async () => {
    if (!context) return;
    setBusy(true);
    setError(null);
    try {
      const images = await Promise.all(pasted.files.map(pastedImage));
      await cadence.runAction("creer-design", context, { images });
      onClose();
    } catch (e) {
      setError(isCadenceError(e) ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} width={600}>
      <DialogHeader title="Créer un design" icon="layers" meta={repo} />
      <DialogBody className="flex max-h-[calc(100vh-200px)] flex-col gap-4 overflow-y-auto">
        <p className="text-body-sm leading-[1.6] text-tx2">
          L'IA dessine les écrans dans Claude Design en reprenant le style du projet, vous les
          validez, puis elle les range dans les artefacts du dépôt (branche artefacts).
        </p>
        <Field label="Ce qu'il faut dessiner" htmlFor={ids.request} required>
          <Textarea
            id={ids.request}
            rows={5}
            autoFocus
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            {...pasted.bind}
            placeholder={
              "Écrans, parcours, états (vide, chargement, erreur), plateforme :\nex. l'écran de connexion par lien magique, sur mobile"
            }
          />
          <PastedImages images={pasted.images} onRemove={pasted.remove} className="mt-1.5" />
        </Field>
        {services.length > 0 && (
          <Field label="Service" htmlFor={ids.service} hint="de l'architecture">
            <Select id={ids.service} value={service} onChange={(e) => setService(e.target.value)}>
              <option value="">Tout le projet</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {designs.length > 0 && (
          <Field label="Point de départ" htmlFor={ids.design}>
            <Select
              id={ids.design}
              value={design}
              onChange={(e) => {
                setDesign(e.target.value);
                const picked = designs.find((d) => d.id === e.target.value);
                if (picked?.service) setService(picked.service);
              }}
            >
              <option value="">Nouveau design</option>
              {designs.map((d) => (
                <option key={d.id} value={d.id}>
                  Modifier « {d.name} »
                </option>
              ))}
            </Select>
          </Field>
        )}
        {error && <Callout tone="danger">{error}</Callout>}
      </DialogBody>
      <DialogFooter>
        <div className="grow" />
        <Button type="button" variant="ghost" onClick={onClose}>
          Annuler
        </Button>
        <Button
          variant="primary"
          icon={busy ? undefined : "sparkle"}
          disabled={busy || !context}
          onClick={() => void launch()}
        >
          {busy && <Spinner />}
          Lancer l'IA
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
