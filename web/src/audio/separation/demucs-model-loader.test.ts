import { Blob as NodeBlob } from 'node:buffer';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ModelDownloadError, evictDemucsModel, loadDemucsModel, type ModelDownloadProgress } from './demucs-model-loader';

// Browsers have one Blob; under jsdom, Response would stringify jsdom's own, so the platform Blob is used here.
beforeAll(() => { vi.stubGlobal('Blob', NodeBlob); });
afterAll(() => { vi.unstubAllGlobals(); });

const URL_UNDER_TEST = 'https://models.example.test/model.onnx';
const BYTES = 8;

function memoryCaches() {
  const store = new Map<string, Blob>();
  const cache = {
    match: async (url: string) => (store.has(url) ? new Response(store.get(url)) : undefined),
    put: async (url: string, response: Response) => { store.set(url, await response.blob()); },
    delete: async (url: string) => store.delete(url),
  };
  return { store, storage: { open: async () => cache } as unknown as CacheStorage };
}

const body = (...chunks: number[]) =>
  new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const size of chunks) controller.enqueue(new Uint8Array(size).fill(1));
      controller.close();
    },
  }));

const load = (options: Parameters<typeof loadDemucsModel>[0]) => loadDemucsModel({ url: URL_UNDER_TEST, expectedBytes: BYTES, ...options });

describe('carregador do modelo de separação', () => {
  it('downloads with progress, caches, and serves the cached copy without a new request', async () => {
    const { store, storage } = memoryCaches();
    const fetchFn = vi.fn(async () => body(3, 5));
    const seen: ModelDownloadProgress[] = [];
    const first = await load({ cacheStorage: storage, fetchFn, onProgress: (p) => seen.push(p) });
    expect(first.size).toBe(BYTES);
    expect(seen.map((p) => p.receivedBytes)).toEqual([0, 3, 8]);
    expect(store.get(URL_UNDER_TEST)?.size).toBe(BYTES);

    const second = await load({ cacheStorage: storage, fetchFn });
    expect(second.size).toBe(BYTES);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    await evictDemucsModel({ url: URL_UNDER_TEST, cacheStorage: storage });
    expect(store.size).toBe(0);
  });

  it.each([
    ['truncated', async () => body(3), /não terminou/],
    ['oversize', async () => body(5, 5), /não corresponde/],
    ['HTTP error', async () => new Response('x', { status: 503 }), /503/],
    ['network error', async () => { throw new TypeError('offline'); }, /não terminou/],
  ])('fails clearly and caches nothing when the download is %s', async (_label, fetchFn, message) => {
    const { store, storage } = memoryCaches();
    const failure = await load({ cacheStorage: storage, fetchFn: fetchFn as typeof fetch }).catch((reason: unknown) => reason);
    expect(failure).toBeInstanceOf(ModelDownloadError);
    expect((failure as Error).message).toMatch(message);
    expect(store.size).toBe(0);
  });

  it('gives up when no bytes arrive within the stall window', async () => {
    const fetchFn = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError')));
    })) as unknown as typeof fetch;
    await expect(load({ cacheStorage: null, fetchFn, stallTimeoutMs: 10 })).rejects.toThrow(/parou de responder/);
  });

  it('reports a user cancellation as AbortError, not as a download failure', async () => {
    const abort = new AbortController();
    const fetchFn = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError')));
    })) as unknown as typeof fetch;
    const pending = load({ cacheStorage: null, fetchFn, signal: abort.signal });
    setTimeout(() => abort.abort(), 5);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('honours a signal aborted before the start or in the middle of the body, caching nothing', async () => {
    const { store, storage } = memoryCaches();
    const aborted = new AbortController();
    aborted.abort();
    const fetchFn = vi.fn(async () => body(8));
    await expect(load({ cacheStorage: storage, fetchFn, signal: aborted.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchFn).not.toHaveBeenCalled();

    const abort = new AbortController();
    const midBody = load({
      cacheStorage: storage, fetchFn: async () => body(3, 5), signal: abort.signal,
      onProgress: (p) => { if (p.receivedBytes === 3) abort.abort(); },
    });
    await expect(midBody).rejects.toMatchObject({ name: 'AbortError' });
    expect(store.size).toBe(0);
  });

  it('still returns the model when the cache refuses to store it', async () => {
    const storage = { open: async () => ({ match: async () => undefined, put: async () => { throw new Error('quota'); }, delete: async () => false }) } as unknown as CacheStorage;
    expect((await load({ cacheStorage: storage, fetchFn: async () => body(8) })).size).toBe(BYTES);
  });

  it('works without Cache Storage and replaces a cached copy of the wrong size', async () => {
    expect((await load({ cacheStorage: null, fetchFn: async () => body(8) })).size).toBe(BYTES);
    const { store, storage } = memoryCaches();
    store.set(URL_UNDER_TEST, new Blob([new Uint8Array(2)]));
    const fetchFn = vi.fn(async () => body(8));
    expect((await load({ cacheStorage: storage, fetchFn })).size).toBe(BYTES);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(store.get(URL_UNDER_TEST)?.size).toBe(BYTES);
  });
});
