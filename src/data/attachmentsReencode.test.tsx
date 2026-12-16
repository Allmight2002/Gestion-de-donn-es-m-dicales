// @vitest-environment jsdom
// L40 — le reencodage controle les dimensions et libere la memoire decodee dans tous les cas.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { reencodeImage } from './attachments';

function pngHeader(width: number, height: number): Uint8Array<ArrayBuffer> {
  const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), 0x49, 0x48, 0x44, 0x52,
    ...be32(width), ...be32(height), 8, 6, 0, 0, 0,
  ]);
}

function stubBitmap(width: number, height: number) {
  const close = vi.fn();
  const createImageBitmap = vi.fn(async () => ({ width, height, close }));
  vi.stubGlobal('createImageBitmap', createImageBitmap);
  return { close, createImageBitmap };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('reencodeImage (L40)', () => {
  test('refuse une image demesuree par son en-tete, sans la decoder', async () => {
    const { createImageBitmap } = stubBitmap(1, 1);
    const file = new File([pngHeader(30_000, 30_000)], 'bombe.png', { type: 'image/png' });
    await expect(reencodeImage(file, 'image/png')).rejects.toThrow(/trop grande/i);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  test('en-tete muet : refuse apres decodage et libere le bitmap', async () => {
    const { close } = stubBitmap(20_000, 20_000);
    const file = new File(['pas un en-tete lisible'], 'photo.png', { type: 'image/png' });
    await expect(reencodeImage(file, 'image/png')).rejects.toThrow(/trop grande/i);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('libere le bitmap et la surface du canvas quand le reencodage echoue', async () => {
    const { close } = stubBitmap(800, 600);
    const canvas = document.createElement('canvas');
    vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    vi.spyOn(canvas, 'getContext').mockReturnValue(null);
    const file = new File([pngHeader(800, 600)], 'photo.png', { type: 'image/png' });
    await expect(reencodeImage(file, 'image/png')).rejects.toThrow(/canvas indisponible/i);
    expect(close).toHaveBeenCalledTimes(1);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });

  test('reencode une image raisonnable puis libere bitmap et canvas', async () => {
    const { close } = stubBitmap(800, 600);
    const canvas = document.createElement('canvas');
    vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    const drawImage = vi.fn();
    vi.spyOn(canvas, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const encoded = new Blob(['encoded'], { type: 'image/png' });
    vi.spyOn(canvas, 'toBlob').mockImplementation((callback: BlobCallback) => callback(encoded));
    const file = new File([pngHeader(800, 600)], 'photo.png', { type: 'image/png' });

    await expect(reencodeImage(file, 'image/png')).resolves.toBe(encoded);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(canvas.width).toBe(0);
  });
});
