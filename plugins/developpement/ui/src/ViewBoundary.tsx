/**
 * Filet de sécurité autour de l'écran affiché : une erreur pendant le rendu montre un message
 * (et « Réessayer ») au lieu de laisser l'iframe vide.
 */
import { Component, type ReactNode } from "react";
import { Button, Callout } from "@cadence/ui";

interface State {
  error: Error | null;
}

export class ViewBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown) {
    console.error("Écran du plugin en erreur :", error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="flex flex-col items-start gap-3 p-6">
        <Callout tone="danger">
          Cet écran a rencontré une erreur et n'a pas pu s'afficher : {error.message}
        </Callout>
        <Button size="sm" variant="secondary" onClick={() => this.setState({ error: null })}>
          Réessayer
        </Button>
      </div>
    );
  }
}
