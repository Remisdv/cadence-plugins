/** Petits composants partagés des écrans du plugin. */
import type { ReactNode } from "react";
import { cadence, isCadenceError } from "@cadence/plugin-sdk";
import { Callout, Card, Icon, type IconName } from "@cadence/ui";

export const notifyError = (e: unknown) =>
  void cadence.notify(isCadenceError(e) ? e.message : String(e), "error");

export function PageHeader({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: IconName;
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex text-green">
          <Icon name={icon} size={17} />
        </span>
        <h1 className="truncate font-display text-title whitespace-nowrap">{title}</h1>
        {subtitle && <span className="mono truncate text-caption text-tx3">{subtitle}</span>}
      </div>
      {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Empty({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center gap-2 px-6 py-8 text-center">
      <Icon name={icon} size={20} className="text-tx3" />
      <div className="text-body font-medium text-tx">{title}</div>
      {children && (
        <div className="max-w-[560px] text-body-sm leading-[1.6] text-tx3">{children}</div>
      )}
    </Card>
  );
}

/** Le dépôt choisi dans la barre du plugin, ou un message. */
export function RepoGate({
  repo,
  ready,
  children,
}: {
  repo: string | null;
  ready: boolean;
  children: ReactNode;
}) {
  if (!ready || !repo)
    return (
      <div className="p-5">
        <Empty icon="github" title="Choisissez un dépôt">
          Le développement se fait dépôt par dépôt : sélectionnez-en un dans le sélecteur de la
          barre du plugin.
        </Empty>
      </div>
    );
  return <>{children}</>;
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const text = isCadenceError(error) ? error.message : String(error);
  const missing = /gestion-projet|nécessite|n'appelle que ses propres outils/i.test(text);
  return (
    <Callout tone={missing ? "warning" : "danger"}>
      {missing
        ? "Ce plugin lit les issues et les architectures du plugin Gestion de projet : installez-le (ou mettez Cadence à jour), puis rouvrez cet écran. "
        : ""}
      {text}
    </Callout>
  );
}
