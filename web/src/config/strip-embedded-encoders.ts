import type { Plugin } from 'vite';

// wasm-media-encoders' JavaScript entry carries base64 copies of BOTH encoders (LAME and an Ogg Vorbis one that LouvAIO
// never uses). The app always loads the separate mp3.wasm file, so the copies are removed from the build: the Ogg encoder
// is not distributed at all and there is a single copy of LAME. Fails the build if the package layout changes, and also if
// an embedded copy reaches any emitted chunk by another path (renamed entry, CJS resolution).
const ENTRY = /wasm-media-encoders[\\/]dist[\\/](es|esnext)[\\/]index\.mjs/;

/** Start of the two embedded binaries (`\0asm` plus their own type sections). */
export const EMBEDDED_ENCODER = /AGFzbQEAAAAB(?:kAM3|0QIs)/;

export function removeEmbeddedEncoders(code: string): { code: string; removed: number } {
  let removed = 0;
  const out = code.replace(/data:application\/wasm;base64,[A-Za-z0-9+/=]+/g, () => { removed++; return ''; });
  return { code: out, removed };
}

export function stripEmbeddedEncoders(): Plugin {
  return {
    name: 'louvaio-strip-embedded-encoders',
    apply: 'build',
    transform(code, id) {
      if (!ENTRY.test(id)) return null;
      const result = removeEmbeddedEncoders(code);
      if (result.removed !== 2) this.error(`wasm-media-encoders: expected 2 embedded encoders, found ${result.removed}.`);
      return { code: result.code, map: null };
    },
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk' && EMBEDDED_ENCODER.test(file.code)) this.error(`An embedded encoder copy reached ${file.fileName}.`);
      }
    },
  };
}
