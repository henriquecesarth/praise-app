import { AppError } from '../../middleware/error-handler';

export const AVATAR_MAX_BYTES = 200 * 1024;
export const AVATAR_MAX_SIDE = 512;
// A progressive JPEG has around ten scans; many more only make other people's devices work.
const MAX_SCANS = 32;

const invalid = () =>
  new AppError(400, 'Envie uma foto JPEG quadrada de até 512 × 512 pixels.', { code: 'AVATAR_INVALID' });

// Frame headers a browser or the app produces: baseline, extended and progressive.
const FRAME_MARKERS = new Set([0xc0, 0xc1, 0xc2]);
// Tables and scan setup. Everything else (APPn, comments) is where metadata lives and is dropped.
const KEPT_MARKERS = new Set([0xc4, 0xda, 0xdb, 0xdd]);

/**
 * Checks that the bytes are a small square JPEG and rebuilds them with only what is needed to
 * decode the picture: no EXIF (location, device), no comments, nothing after the end marker.
 */
export function sanitizeAvatarJpeg(input: Buffer): Buffer {
  if (input.length < 4 || input.length > AVATAR_MAX_BYTES || input[0] !== 0xff || input[1] !== 0xd8) throw invalid();

  const parts: Buffer[] = [input.subarray(0, 2)];
  let offset = 2;
  let frames = 0;
  let scans = 0;

  while (offset < input.length) {
    if (input[offset] !== 0xff) throw invalid();
    while (input[offset + 1] === 0xff) offset++;
    const marker = input[offset + 1];
    if (marker === undefined) throw invalid();

    if (marker === 0xd9) {
      if (frames !== 1 || scans === 0) throw invalid();
      parts.push(Buffer.from([0xff, 0xd9]));
      return Buffer.concat(parts);
    }

    if (offset + 4 > input.length) throw invalid();
    const end = offset + 2 + input.readUInt16BE(offset + 2);
    if (end < offset + 4 || end > input.length) throw invalid();

    if (FRAME_MARKERS.has(marker)) {
      if (end - offset < 10) throw invalid();
      const height = input.readUInt16BE(offset + 5);
      const width = input.readUInt16BE(offset + 7);
      const components = input[offset + 9];
      if (width !== height || width < 1 || width > AVATAR_MAX_SIDE || (components !== 1 && components !== 3)) {
        throw invalid();
      }
      frames++;
      parts.push(input.subarray(offset, end));
    } else if (KEPT_MARKERS.has(marker)) {
      parts.push(input.subarray(offset, end));
    } else if (!(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe) {
      throw invalid();
    }
    offset = end;

    if (marker === 0xda) {
      scans++;
      if (scans > MAX_SCANS) throw invalid();
      // Compressed data runs until the next real marker; FF00 and restart markers belong to it.
      let next = offset;
      while (next + 1 < input.length) {
        const following = input[next + 1]!;
        if (input[next] === 0xff && following !== 0x00 && !(following >= 0xd0 && following <= 0xd7)) break;
        next++;
      }
      parts.push(input.subarray(offset, next));
      offset = next;
    }
  }

  throw invalid();
}
