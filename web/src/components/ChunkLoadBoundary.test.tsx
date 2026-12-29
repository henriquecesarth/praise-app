import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import React, { Suspense } from 'react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { ChunkLoadBoundary, RouteError, isChunkLoadError } from './ChunkLoadBoundary';

function Boom({ error }: { error: Error }): never { throw error; }

describe('ChunkLoadBoundary', () => {
  it('recognises a failed dynamic import in the browsers\' wordings', () => {
    for (const message of ['Failed to fetch dynamically imported module: https://x/a.js', 'error loading dynamically imported module', 'Importing a module script failed.']) {
      expect(isChunkLoadError(new TypeError(message))).toBe(true);
    }
    expect(isChunkLoadError(new Error('x is undefined'))).toBe(false);
  });

  it('shows a message with an Atualizar button instead of a blank page, and does not reload by itself', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    render(<ChunkLoadBoundary><Boom error={new TypeError('Failed to fetch dynamically imported module: /assets/x.js')} /></ChunkLoadBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('foi atualizado');
    expect(reload).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('lets any other error fail as before', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<ChunkLoadBoundary><Boom error={new Error('real bug')} /></ChunkLoadBoundary>)).toThrow('real bug');
    spy.mockRestore();
  });

  it('inside a real data router, a lazy screen whose file is gone gets the friendly message, not the router default', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Lazy = React.lazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/x.js')));
    const router = createMemoryRouter([{ path: '*', element: <Suspense fallback={null}><Lazy /></Suspense>, ErrorBoundary: RouteError }]);
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('foi atualizado');
    spy.mockRestore();
  });
});
