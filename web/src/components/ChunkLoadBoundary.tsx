import React from 'react';
import { useRouteError } from 'react-router-dom';

const CHUNK_ERROR = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Unable to preload CSS/i;

export function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && CHUNK_ERROR.test(`${error.name} ${error.message}`);
}

/**
 * A lazy screen whose file the deploy replaced fails to load: instead of a blank page, say so and offer the update.
 * It never reloads by itself, so it cannot loop. Any other error keeps failing the way it always did.
 */
export class ChunkLoadBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (!isChunkLoadError(error)) throw error;
    return (
      <div role="alert" style={{ padding: 24, maxWidth: 480, margin: '15vh auto', textAlign: 'center' }}>
        <p style={{ marginBottom: 16 }}>Esta tela não pôde ser carregada porque o aplicativo foi atualizado.</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Atualizar</button>
      </div>
    );
  }
}

/** The router wraps its root route in its own error boundary, so a failed lazy screen reaches it first: same friendly message. */
export function RouteError(): React.ReactElement {
  const error = useRouteError();
  if (!isChunkLoadError(error)) throw error;
  return (
    <div role="alert" style={{ padding: 24, maxWidth: 480, margin: '15vh auto', textAlign: 'center' }}>
      <p style={{ marginBottom: 16 }}>Esta tela não pôde ser carregada porque o aplicativo foi atualizado.</p>
      <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Atualizar</button>
    </div>
  );
}
