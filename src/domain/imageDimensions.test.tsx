// L40 — dimensions des images lues dans l'en-tete, sans decodage (audit du 2026-08-18, P3).
import { describe, expect, test } from 'vitest';
import {
  IMAGE_HEADER_BYTES,
  MAX_IMAGE_PIXELS,
  MAX_IMAGE_SIDE,
  inspectImageDimensions,
  readImageDimensions,
  validateImageDimensions,
} from './imageUpload';

const bytes = (...parts: (number[] | Uint8Array)[]) => new Uint8Array(parts.flatMap((p) => [...p]));
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const be16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff];
const le16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff];

function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  return bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], be32(13), ascii('IHDR'), be32(width), be32(height), [8, 6, 0, 0, 0]);
}

function riff(chunk: string, payload: number[]): Uint8Array {
  return bytes(ascii('RIFF'), [0, 0, 0, 0], ascii('WEBP'), ascii(chunk), [0, 0, 0, 0], payload);
}

const webpLossy = (width: number, height: number) =>
  riff('VP8 ', [0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a, ...le16(width), ...le16(height)]);

function webpLossless(width: number, height: number): Uint8Array {
  const w = width - 1;
  const h = height - 1;
  const b0 = w & 0xff;
  const b1 = ((w >> 8) & 0x3f) | ((h & 0x03) << 6);
  const b2 = (h >> 2) & 0xff;
  const b3 = (h >> 10) & 0x0f;
  return riff('VP8L', [0x2f, b0, b1, b2, b3, 0, 0, 0, 0, 0]);
}

const webpExtended = (width: number, height: number) =>
  riff('VP8X', [0x10, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]);

/** JPEG avec un segment APP1 de `exifBytes` octets avant le SOF, comme un appareil photo. */
function jpeg(width: number, height: number, { exifBytes = 0, sof = 0xc0 } = {}): Uint8Array {
  const app0 = [0xff, 0xe0, ...be16(16), ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const app1 = exifBytes > 0 ? [0xff, 0xe1, ...be16(exifBytes + 2), ...new Array<number>(exifBytes).fill(0x45)] : [];
  const dqt = [0xff, 0xdb, ...be16(4), 0, 0];
  const sofSegment = [0xff, sof, ...be16(17), 8, ...be16(height), ...be16(width), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return bytes([0xff, 0xd8], app0, app1, dqt, sofSegment, [0xff, 0xda, 0, 8]);
}

describe('readImageDimensions (en-tete seul, sans decodage)', () => {
  test('PNG : IHDR', () => {
    expect(readImageDimensions(png(1920, 1080))).toEqual({ width: 1920, height: 1080 });
    expect(readImageDimensions(png(40_000, 40_000))).toEqual({ width: 40_000, height: 40_000 });
  });

  test('WebP : avec perte, sans perte et etendu', () => {
    expect(readImageDimensions(webpLossy(800, 600))).toEqual({ width: 800, height: 600 });
    expect(readImageDimensions(webpLossless(16_384, 9_000))).toEqual({ width: 16_384, height: 9_000 });
    expect(readImageDimensions(webpLossless(1, 1))).toEqual({ width: 1, height: 1 });
    expect(readImageDimensions(webpExtended(12_000, 7_000))).toEqual({ width: 12_000, height: 7_000 });
  });

  test('JPEG : le SOF est trouve apres les segments APP0/APP1/DQT', () => {
    expect(readImageDimensions(jpeg(4032, 3024))).toEqual({ width: 4032, height: 3024 });
    expect(readImageDimensions(jpeg(8160, 6120, { exifBytes: 60_000 }))).toEqual({ width: 8160, height: 6120 });
    // SOF2 : JPEG progressif, le format des telephones recents.
    expect(readImageDimensions(jpeg(3000, 2000, { sof: 0xc2 }))).toEqual({ width: 3000, height: 2000 });
  });

  test('JPEG : un marqueur DHT (C4) n est pas pris pour un SOF', () => {
    const dht = [0xff, 0xc4, ...be16(5), 0, 0, 0];
    const withDht = bytes([0xff, 0xd8], dht, [0xff, 0xc0, ...be16(17), 8, ...be16(480), ...be16(640), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
    expect(readImageDimensions(withDht)).toEqual({ width: 640, height: 480 });
  });

  test('inconnu plutot que faux : en-tete tronque, format non image, donnees avant le SOF', () => {
    expect(readImageDimensions(png(100, 100).slice(0, 20))).toBeNull();
    expect(readImageDimensions(jpeg(100, 100).slice(0, 12))).toBeNull();
    expect(readImageDimensions(bytes(ascii('%PDF-1.7')))).toBeNull();
    expect(readImageDimensions(bytes([0xff, 0xd8, 0xff, 0xda, 0, 8, 1, 2, 3, 4, 5, 6]))).toBeNull();
    expect(readImageDimensions(new Uint8Array(0))).toBeNull();
  });
});

describe('validateImageDimensions (plafonds L40)', () => {
  test('accepte une photo de telephone, y compris en mode 50 megapixels', () => {
    expect(validateImageDimensions({ width: 4032, height: 3024 })).toEqual({ ok: true });
    expect(validateImageDimensions({ width: 8160, height: 6120 })).toEqual({ ok: true });
    expect(validateImageDimensions({ width: MAX_IMAGE_SIDE, height: 1000 })).toEqual({ ok: true });
  });

  test('refuse au-dela du cote maximal ou du nombre de pixels', () => {
    const tooWide = validateImageDimensions({ width: MAX_IMAGE_SIDE + 1, height: 10 });
    expect(tooWide.ok).toBe(false);
    if (!tooWide.ok) expect(tooWide.error).toMatch(/trop grande/i);
    expect(validateImageDimensions({ width: 10_000, height: 10_000 }).ok).toBe(false);
    expect(10_000 * 10_000).toBeGreaterThan(MAX_IMAGE_PIXELS);
    expect(validateImageDimensions({ width: 20_000, height: 20_000 }).ok).toBe(false);
  });

  test('refuse des dimensions nulles ou invalides', () => {
    expect(validateImageDimensions({ width: 0, height: 100 }).ok).toBe(false);
    expect(validateImageDimensions({ width: Number.NaN, height: 100 }).ok).toBe(false);
  });
});

describe('inspectImageDimensions (lecture bornee du fichier)', () => {
  test('refuse un PNG demesure sans le decoder, accepte une image raisonnable', async () => {
    const bomb = new Blob([png(20_000, 20_000)], { type: 'image/png' });
    const result = await inspectImageDimensions(bomb);
    expect(result.ok).toBe(false);
    expect(await inspectImageDimensions(new Blob([png(1200, 900)]))).toEqual({ ok: true });
  });

  test('dimensions introuvables : laisse passer, le reencodage reverifiera apres decodage', async () => {
    expect(await inspectImageDimensions(new Blob(['x']))).toEqual({ ok: true });
  });

  test('ne lit que les premiers octets du fichier', async () => {
    const big = new Blob([png(100, 100), new Uint8Array(IMAGE_HEADER_BYTES * 2)]);
    let requested = 0;
    const spy = { slice: (start: number, end: number) => { requested = end - start; return big.slice(start, end); } } as unknown as Blob;
    await inspectImageDimensions(spy);
    expect(requested).toBe(IMAGE_HEADER_BYTES);
  });
});
