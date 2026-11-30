// Downloads the pinned HT-Demucs model for the local separation and keeps it in Cache Storage, so the user never picks a
// file. This module only guarantees a COMPLETE download (exact size). The bytes are authenticated by the separation Worker,
// which always enforces the pinned SHA-256; on a mismatch the caller evicts the cached copy.
import { HTDEMUCS_6S_ONNX_DESCRIPTOR } from './demucs-onnx-separator';

/** Public MIT model, pinned to one revision of the repository (same bytes and SHA-256 as the descriptor). */
const DEFAULT_MODEL_URL =
  'https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/49df9b6989cf2150840ea65b0bef77a2e471b678/htdemucs_6s_fp16weights.onnx';

export const DEMUCS_MODEL_URL: string = import.meta.env.VITE_DEMUCS_MODEL_URL || DEFAULT_MODEL_URL;
export const DEMUCS_MODEL_CACHE = 'louvaio-demucs-model-v1';
const STALL_TIMEOUT_MS = 60_000;

export class ModelDownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelDownloadError';
  }
}

export interface ModelDownloadProgress {
  readonly receivedBytes: number;
  readonly totalBytes: number;
}

export interface LoadDemucsModelOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: ModelDownloadProgress) => void;
  readonly url?: string;
  readonly expectedBytes?: number;
  /** Test seams. */
  readonly fetchFn?: typeof fetch;
  readonly cacheStorage?: CacheStorage | null;
  readonly stallTimeoutMs?: number;
}

const defaultCacheStorage = (): CacheStorage | null => (typeof caches === 'undefined' ? null : caches);

const cancelled = () => new DOMException('Download cancelado.', 'AbortError');

const incomplete = (detail: string) =>
  new ModelDownloadError(`Não foi possível baixar o modelo de separação: ${detail} Verifique a conexão e tente novamente.`);

/** Drops the cached model (corrupted or rejected). Never throws. */
export async function evictDemucsModel(options: { url?: string; cacheStorage?: CacheStorage | null } = {}): Promise<void> {
  const storage = options.cacheStorage === undefined ? defaultCacheStorage() : options.cacheStorage;
  try {
    const cache = await storage?.open(DEMUCS_MODEL_CACHE);
    await cache?.delete(options.url ?? DEMUCS_MODEL_URL);
  } catch {
    // Without Cache Storage there is nothing to drop.
  }
}

async function readCached(storage: CacheStorage | null, url: string, expectedBytes: number): Promise<Blob | null> {
  try {
    const cache = await storage?.open(DEMUCS_MODEL_CACHE);
    const hit = await cache?.match(url);
    if (!hit) return null;
    const blob = await hit.blob();
    if (blob.size === expectedBytes) return blob;
    await cache?.delete(url);
  } catch {
    // A broken or unavailable cache only means downloading again.
  }
  return null;
}

async function download(url: string, expectedBytes: number, options: LoadDemucsModelOptions): Promise<Blob> {
  const { signal, onProgress } = options;
  const request = new AbortController();
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const armStallTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { stalled = true; request.abort(); }, options.stallTimeoutMs ?? STALL_TIMEOUT_MS);
  };
  const onAbort = () => request.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    armStallTimer();
    // Cache Storage is the only copy kept: the HTTP cache would hold 136 MB more and could replay rejected bytes.
    const response = await (options.fetchFn ?? fetch)(url, { signal: request.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok || !response.body) {
      void response.body?.cancel().catch(() => {});
      throw incomplete(`o servidor respondeu ${response.status}.`);
    }
    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let received = 0;
    onProgress?.({ receivedBytes: 0, totalBytes: expectedBytes });
    for (;;) {
      armStallTimer();
      const { done, value } = await reader.read();
      if (signal?.aborted) throw cancelled();
      if (done) break;
      received += value.byteLength;
      if (received > expectedBytes) {
        void reader.cancel().catch(() => {});
        throw incomplete('o arquivo recebido não corresponde ao modelo esperado.');
      }
      chunks.push(value as Uint8Array<ArrayBuffer>);
      onProgress?.({ receivedBytes: received, totalBytes: expectedBytes });
    }
    if (received !== expectedBytes) throw incomplete('o download não terminou.');
    return new Blob(chunks, { type: 'application/octet-stream' });
  } catch (reason) {
    if (signal?.aborted) throw cancelled();
    if (stalled) throw incomplete('o download parou de responder.');
    if (reason instanceof ModelDownloadError) throw reason;
    throw incomplete('o download não terminou.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function loadDemucsModel(options: LoadDemucsModelOptions = {}): Promise<Blob> {
  const url = options.url ?? DEMUCS_MODEL_URL;
  const expectedBytes = options.expectedBytes ?? HTDEMUCS_6S_ONNX_DESCRIPTOR.expectedModelBytes!;
  const storage = options.cacheStorage === undefined ? defaultCacheStorage() : options.cacheStorage;
  if (options.signal?.aborted) throw cancelled();
  const cached = await readCached(storage, url, expectedBytes);
  if (options.signal?.aborted) throw cancelled();
  if (cached) return cached;
  const blob = await download(url, expectedBytes, options);
  try {
    const cache = await storage?.open(DEMUCS_MODEL_CACHE);
    await cache?.put(url, new Response(blob));
  } catch {
    // No quota or no Cache Storage: this run still works, the next one downloads again.
  }
  if (options.signal?.aborted) throw cancelled();
  return blob;
}
