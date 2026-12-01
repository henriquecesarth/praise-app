import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMBEDDED_ENCODER, removeEmbeddedEncoders, stripEmbeddedEncoders } from './strip-embedded-encoders';

describe('embedded encoders of wasm-media-encoders', () => {
  it('removes both base64 copies (LAME and the unused Ogg encoder) from the installed package', () => {
    const wasm = createRequire(import.meta.url).resolve('wasm-media-encoders/wasm/mp3');
    const entry = readFileSync(path.join(path.dirname(wasm), '..', 'dist', 'es', 'index.mjs'), 'utf8');
    const result = removeEmbeddedEncoders(entry);
    expect(result.removed).toBe(2);
    expect(result.code).not.toContain('AGFzbQ');
    expect(result.code).toContain('createEncoder');
    expect(entry).toMatch(EMBEDDED_ENCODER);
    expect(result.code).not.toMatch(EMBEDDED_ENCODER);
  });

  it('fails the build on a wrong count or on a copy that reaches a chunk by another path', () => {
    const plugin = stripEmbeddedEncoders() as unknown as {
      transform: (this: unknown, code: string, id: string) => unknown;
      generateBundle: (this: unknown, options: unknown, bundle: unknown) => void;
    };
    const context = { error: (message: string) => { throw new Error(message); } };
    expect(() => plugin.transform.call(context, 'export {}', '/x/wasm-media-encoders/dist/es/index.mjs')).toThrow(/found 0/);
    const chunk = (code: string) => ({ a: { type: 'chunk', fileName: 'a.js', code } });
    expect(() => plugin.generateBundle.call(context, {}, chunk('x="AGFzbQEAAAABkAM3YAJ/"'))).toThrow(/a\.js/);
    expect(() => plugin.generateBundle.call(context, {}, chunk('x="ok"'))).not.toThrow();
  });
});
