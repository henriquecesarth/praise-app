/** Limits of the profile photo, matching the API. */
export const PHOTO_MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const PHOTO_MAX_BYTES = 200 * 1024;
export const PHOTO_MAX_SIDE = 512;
export const MAX_ZOOM = 4;

export interface Crop {
  zoom: number;
  /** Centre of the square, in image pixels. */
  x: number;
  y: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** The square of the image being kept: never outside the picture, whatever was asked. */
export function cropSquare(width: number, height: number, { zoom, x, y }: Crop) {
  const side = Math.min(width, height) / clamp(zoom, 1, MAX_ZOOM);
  return {
    side,
    left: clamp(x - side / 2, 0, width - side),
    top: clamp(y - side / 2, 0, height - side),
  };
}

/**
 * Draws the chosen square and encodes it as a JPEG within the limits. Re-encoding also leaves
 * behind the metadata of the original file.
 */
export async function encodeCrop(image: ImageBitmap, crop: Crop): Promise<Blob> {
  const { side, left, top } = cropSquare(image.width, image.height, crop);
  const output = clamp(Math.round(side), 1, PHOTO_MAX_SIDE);
  const canvas = document.createElement('canvas');
  canvas.width = output;
  canvas.height = output;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Não foi possível preparar a foto neste navegador.');
  // A transparent PNG would turn black as JPEG.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, output, output);
  context.drawImage(image, left, top, side, side, 0, 0, output, output);

  for (const quality of [0.88, 0.8, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= PHOTO_MAX_BYTES) return blob;
  }
  throw new Error('Não foi possível reduzir a foto o suficiente. Tente outra imagem.');
}
