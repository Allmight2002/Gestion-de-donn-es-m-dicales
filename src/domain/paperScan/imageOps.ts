// Operations d'image en niveaux de gris : echantillonnage, redressement, contraste, reduction.
import { applyHomography } from './homography';
import type { GrayImage, Homography, RectMm } from './types';

/**
 * Valeur interpolee (bilineaire) au point continu (x, y), centre du pixel (i, j) en (i+0,5 ; j+0,5).
 * Les bords sont prolonges ; l'appelant decide du traitement hors image.
 */
export function sampleBilinear(image: GrayImage, x: number, y: number): number {
  const { width: w, height: h, data } = image;
  let fx = x - 0.5;
  let fy = y - 0.5;
  if (fx < 0) fx = 0;
  else if (fx > w - 1) fx = w - 1;
  if (fy < 0) fy = 0;
  else if (fy > h - 1) fy = h - 1;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const ax = fx - x0;
  const ay = fy - y0;
  const r0 = y0 * w;
  const r1 = y1 * w;
  const top = data[r0 + x0] + (data[r0 + x1] - data[r0 + x0]) * ax;
  const bottom = data[r1 + x0] + (data[r1 + x1] - data[r1 + x0]) * ax;
  return top + (bottom - top) * ay;
}

/**
 * Decoupe le rectangle `rect` (mm page) redresse a `pxPerMm` pixels par millimetre, en
 * interpolation bilineaire a travers `pageToImage`. Les pixels qui tombent hors de l'image
 * valent 255 (blanc papier).
 */
export function warpRegion(image: GrayImage, pageToImage: Homography, rect: RectMm, pxPerMm: number): GrayImage {
  const width = Math.max(1, Math.round(rect.w * pxPerMm));
  const height = Math.max(1, Math.round(rect.h * pxPerMm));
  const data = new Uint8ClampedArray(width * height);
  const sx = rect.w / width;
  const sy = rect.h / height;
  for (let j = 0; j < height; j++) {
    const py = rect.y + (j + 0.5) * sy;
    for (let i = 0; i < width; i++) {
      const p = applyHomography(pageToImage, { x: rect.x + (i + 0.5) * sx, y: py });
      data[j * width + i] =
        Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x <= image.width && p.y <= image.height
          ? Math.round(sampleBilinear(image, p.x, p.y))
          : 255;
    }
  }
  return { width, height, data };
}

/**
 * Etirement lineaire du contraste entre les centiles 2 et 98. Image uniforme : copie inchangee.
 */
export function stretchContrast(image: GrayImage): GrayImage {
  const n = image.data.length;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < n; i++) histogram[image.data[i]]++;
  const percentile = (fraction: number) => {
    const target = fraction * n;
    let cumulative = 0;
    for (let v = 0; v < 256; v++) {
      cumulative += histogram[v];
      if (cumulative > target) return v;
    }
    return 255;
  };
  const low = percentile(0.02);
  const high = percentile(0.98);
  if (n === 0 || high <= low) return { width: image.width, height: image.height, data: Uint8ClampedArray.from(image.data) };
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(((v - low) * 255) / (high - low));
  const data = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) data[i] = lut[image.data[i]];
  return { width: image.width, height: image.height, data };
}

/** Poids de reduction 1D par moyenne de surface : pour chaque sortie, (indice source, poids). */
function areaWeights(oldSize: number, newSize: number): { index: Int32Array; weight: Float64Array; start: Int32Array } {
  const ratio = oldSize / newSize;
  const start = new Int32Array(newSize + 1);
  const indices: number[] = [];
  const weights: number[] = [];
  for (let o = 0; o < newSize; o++) {
    start[o] = indices.length;
    const a = o * ratio;
    const b = Math.min(oldSize, (o + 1) * ratio);
    for (let s = Math.floor(a); s < b; s++) {
      const overlap = Math.min(b, s + 1) - Math.max(a, s);
      if (overlap > 1e-12) {
        indices.push(s);
        weights.push(overlap / ratio);
      }
    }
  }
  start[newSize] = indices.length;
  return { index: Int32Array.from(indices), weight: Float64Array.from(weights), start };
}

/**
 * Reduit l'image pour que son plus grand cote vaille au plus `maxSide` (moyenne de surface).
 * `scale` = nouvelle taille / ancienne taille (1 et image inchangee si deja assez petite).
 */
export function downscale(image: GrayImage, maxSide: number): { image: GrayImage; scale: number } {
  const longest = Math.max(image.width, image.height);
  if (longest <= maxSide || maxSide < 1) return { image, scale: 1 };
  const scale = maxSide / longest;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const wx = areaWeights(image.width, width);
  const wy = areaWeights(image.height, height);
  const tmp = new Float64Array(width * image.height);
  for (let y = 0; y < image.height; y++) {
    const row = y * image.width;
    for (let o = 0; o < width; o++) {
      let sum = 0;
      for (let k = wx.start[o]; k < wx.start[o + 1]; k++) sum += image.data[row + wx.index[k]] * wx.weight[k];
      tmp[y * width + o] = sum;
    }
  }
  const data = new Uint8ClampedArray(width * height);
  for (let o = 0; o < height; o++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = wy.start[o]; k < wy.start[o + 1]; k++) sum += tmp[wy.index[k] * width + x] * wy.weight[k];
      data[o * width + x] = Math.round(sum);
    }
  }
  return { image: { width, height, data }, scale };
}
