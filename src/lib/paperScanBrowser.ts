// Pont navigateur du module paperScan : decodage d'une photo en niveaux de gris et encodage des
// decoupes. Volontairement mince (canvas indisponible sous jsdom) ; la logique est dans
// src/domain/paperScan.
import type { GrayImage } from '../domain/paperScan';

type Context2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
type Surface = { canvas: OffscreenCanvas | HTMLCanvasElement; context: Context2D };

function createSurface(width: number, height: number): Surface {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (context) return { canvas, context };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (context) return { canvas, context };
  }
  throw new Error('Le traitement d’image n’est pas disponible dans ce navigateur.');
}

function toBlob(surface: Surface, type: string, quality?: number): Promise<Blob> {
  const { canvas } = surface;
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('L’image n’a pas pu etre encodee.'))),
      type,
      quality,
    );
  });
}

function drawGray(image: GrayImage): Surface {
  const surface = createSurface(image.width, image.height);
  const rgba = surface.context.createImageData(image.width, image.height);
  for (let i = 0, j = 0; i < image.data.length; i++, j += 4) {
    const v = image.data[i];
    rgba.data[j] = v;
    rgba.data[j + 1] = v;
    rgba.data[j + 2] = v;
    rgba.data[j + 3] = 255;
  }
  surface.context.putImageData(rgba, 0, 0);
  return surface;
}

/** Luminance (0,299 R + 0,587 G + 0,114 B) d'un tampon RGBA. */
export function rgbaToGray(rgba: Uint8ClampedArray, width: number, height: number): GrayImage {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    data[i] = Math.round(0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]);
  }
  return { width, height, data };
}

/**
 * Decode une photo (orientation EXIF appliquee) et la convertit en niveaux de gris, reduite
 * pour que son plus grand cote ne depasse pas `maxSide`.
 */
export async function loadGrayImage(source: Blob, maxSide = 3000): Promise<GrayImage> {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('Le traitement d’image n’est pas disponible dans ce navigateur.');
  }
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const { context } = createSurface(width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    return rgbaToGray(context.getImageData(0, 0, width, height).data, width, height);
  } finally {
    bitmap.close();
  }
}

/** Encode les octets en base64 par tranches (evite le depassement de pile de String.fromCharCode). */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** JPEG de l'image en base64, SANS le prefixe `data:`. */
export async function grayToJpegBase64(image: GrayImage, quality = 0.85): Promise<string> {
  const blob = await toBlob(drawGray(image), 'image/jpeg', quality);
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}

/** URL d'objet (PNG) pour un apercu ; a liberer par URL.revokeObjectURL. */
export async function grayToObjectUrl(image: GrayImage): Promise<string> {
  return URL.createObjectURL(await toBlob(drawGray(image), 'image/png'));
}
