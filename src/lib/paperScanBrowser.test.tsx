// Pont navigateur paperScan : jsdom n'a ni canvas ni createImageBitmap, on les simule pour
// verifier la conversion en luminance, la reduction et l'encodage base64 sans prefixe.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { bytesToBase64, grayToJpegBase64, grayToObjectUrl, loadGrayImage, rgbaToGray } from './paperScanBrowser';

class FakeContext {
  imageSmoothingEnabled = false;
  imageSmoothingQuality = 'low';
  drawn: unknown[] = [];
  put: ImageData | null = null;
  constructor(private readonly width: number, private readonly height: number) {}
  drawImage(...args: unknown[]) {
    this.drawn.push(args);
  }
  getImageData(_x: number, _y: number, w: number, h: number) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([255, 0, 0, 255], i * 4);
    return { data, width: w, height: h };
  }
  createImageData(w: number, h: number) {
    return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  }
  putImageData(image: ImageData) {
    this.put = image;
  }
  size() {
    return [this.width, this.height];
  }
}

const canvases: FakeCanvas[] = [];
class FakeCanvas {
  context: FakeContext;
  constructor(public width: number, public height: number) {
    this.context = new FakeContext(width, height);
    canvases.push(this);
  }
  getContext() {
    return this.context;
  }
  // Le Blob de jsdom n'a pas arrayBuffer() : objet equivalent minimal.
  async convertToBlob(options: { type: string; quality?: number }) {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]);
    return { type: options.type, size: bytes.length, arrayBuffer: async () => bytes.buffer };
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  canvases.length = 0;
});

describe('paperScanBrowser', () => {
  test('rgbaToGray applique 0,299 / 0,587 / 0,114', () => {
    const gray = rgbaToGray(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 10, 10, 10, 255]), 2, 2);
    expect(Array.from(gray.data)).toEqual([76, 150, 29, 10]);
  });

  test('loadGrayImage reduit au plus grand cote et applique l orientation EXIF', async () => {
    const close = vi.fn();
    const createImageBitmap = vi.fn(async () => ({ width: 6000, height: 4000, close }));
    vi.stubGlobal('createImageBitmap', createImageBitmap);
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    const image = await loadGrayImage(new Blob(['x']), 3000);
    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(Blob), { imageOrientation: 'from-image' });
    expect([image.width, image.height]).toEqual([3000, 2000]);
    expect(image.data[0]).toBe(76);
    expect(close).toHaveBeenCalledOnce();
  });

  test('loadGrayImage echoue proprement sans createImageBitmap', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    await expect(loadGrayImage(new Blob(['x']))).rejects.toThrow(/pas disponible/);
  });

  test('grayToJpegBase64 renvoie du base64 sans prefixe ; grayToObjectUrl une URL blob', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    const image = { width: 2, height: 1, data: new Uint8ClampedArray([0, 200]) };
    const base64 = await grayToJpegBase64(image, 0.8);
    expect(base64).toBe(bytesToBase64(new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01])));
    expect(base64.startsWith('data:')).toBe(false);
    expect(Array.from(canvases[0].context.put!.data)).toEqual([0, 0, 0, 255, 200, 200, 200, 255]);
    const createObjectURL = vi.fn(() => 'blob:apercu');
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL }));
    expect(await grayToObjectUrl(image)).toBe('blob:apercu');
  });

  test('bytesToBase64 traite les grands tampons', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
    expect(atob(bytesToBase64(bytes)).length).toBe(100_000);
  });
});
