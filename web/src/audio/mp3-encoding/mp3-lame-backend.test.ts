import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeSha256Hex, encodeStereoPcm16Wav } from '../separation/demucs-onnx-separator';
import { LAME_WASM_BYTES, LAME_WASM_SHA256, createLameWasmBackend } from './mp3-lame-backend';
import { encodeWavStemToMp3 } from './mp3-stem-encoder';

// M22-S2: the LAME binary is a separate, pinned file. A different binary is refused until the pin is changed on purpose.

const wasmPath = createRequire(import.meta.url).resolve('wasm-media-encoders/wasm/mp3');
const realWasm = () => new Uint8Array(readFileSync(wasmPath));
const wav = () => {
  const frames = 30_000;
  const left = Float32Array.from({ length: frames }, (_, i) => 0.4 * Math.sin(i * 0.03));
  const right = Float32Array.from({ length: frames }, (_, i) => 0.3 * Math.sin(i * 0.05));
  return encodeStereoPcm16Wav({ sampleRate: 44_100, left, right });
};

afterEach(() => vi.unstubAllGlobals());

describe('externalised, pinned LAME WebAssembly binary', () => {
  it('the installed package ships exactly the pinned binary (an upgrade must update the pin and the notices)', async () => {
    const bytes = realWasm();
    expect(bytes.byteLength).toBe(LAME_WASM_BYTES);
    expect(await computeSha256Hex(bytes)).toBe(LAME_WASM_SHA256);
  });

  it('encodes with the separate binary and produces the same bytes as the package-inlined one', async () => {
    const input = wav();
    const external = await encodeWavStemToMp3(input, { backend: await createLameWasmBackend({ wasmBytes: realWasm() }), decoderDelayFrames: 529 });
    const inlined = await encodeWavStemToMp3(input, { backend: await createLameWasmBackend(), decoderDelayFrames: 529 });
    expect(external.sha256).toBe(inlined.sha256);
  });

  it('loads the binary from a URL (fetch) and verifies it before instantiating', async () => {
    const fetchMock = vi.fn(async () => new Response(realWasm()));
    vi.stubGlobal('fetch', fetchMock);
    const backend = await createLameWasmBackend({ wasmUrl: '/assets/mp3.wasm' });
    expect(fetchMock).toHaveBeenCalledWith('/assets/mp3.wasm', expect.objectContaining({ redirect: 'error', credentials: 'same-origin' }));
    expect(typeof backend.encode).toBe('function');
  });

  it('runs a LAME file chosen by the user without the pin, and refuses what is not an encoder', async () => {
    const input = wav();
    // Same code plus an empty custom section: a different file (another SHA-256) with the same interface.
    const other = new Uint8Array([...realWasm(), 0, 2, 1, 120]);
    const mine = await encodeWavStemToMp3(input, { backend: await createLameWasmBackend({ userWasm: other }), decoderDelayFrames: 529 });
    const pinned = await encodeWavStemToMp3(input, { backend: await createLameWasmBackend({ wasmBytes: realWasm() }), decoderDelayFrames: 529 });
    expect(mine.sha256).toBe(pinned.sha256);

    const header = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];
    for (const userWasm of [new TextEncoder().encode('<html>not wasm</html>'), new Uint8Array(header), new Uint8Array(5_000_001)]) {
      await expect(createLameWasmBackend({ userWasm })).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    }
  });

  it('accepts a deliberately substituted binary only with its own expected SHA-256 (LGPL replacement mechanism)', async () => {
    const rebuilt = realWasm();
    const sha = await computeSha256Hex(rebuilt);
    await expect(createLameWasmBackend({ wasmBytes: rebuilt, expected: { sha256: '0'.repeat(64) } })).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    await expect(createLameWasmBackend({ wasmBytes: rebuilt, expected: { sha256: sha } })).resolves.toBeDefined();
    await expect(createLameWasmBackend({ wasmBytes: rebuilt, expected: { sha256: sha, bytes: 1 } })).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
  });

  it('refuses a replaced, truncated or corrupted binary, and HTTP errors, fail-closed', async () => {
    const good = realWasm();
    const flipped = good.slice(); flipped[1000] ^= 1;
    await expect(createLameWasmBackend({ wasmBytes: flipped })).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    await expect(createLameWasmBackend({ wasmBytes: good.slice(0, good.length - 1) })).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    await expect(createLameWasmBackend({ wasmBytes: new TextEncoder().encode('<html>not wasm</html>') })).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })));
    await expect(createLameWasmBackend({ wasmUrl: '/x.wasm' })).rejects.toMatchObject({ code: 'ENCODER_FAILED', message: expect.stringContaining('404') });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    await expect(createLameWasmBackend({ wasmUrl: '/x.wasm' })).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    const abort = new AbortController();
    abort.abort();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('aborted', 'AbortError'); }));
    await expect(createLameWasmBackend({ wasmUrl: '/x.wasm', signal: abort.signal })).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});
