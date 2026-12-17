// Module paperScan : dictionnaire ArUco, detection, homographies, recalage et decoupe, sur des
// photos SYNTHETIQUES (page fictive rendue puis deformee, floutee, bruitee, eclairage inegal).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  ARUCO_4X4_250,
  alignToMarkers,
  applyHomography,
  detectMarkers,
  downscale,
  invertHomography,
  solveHomography,
  stretchContrast,
  warpRegion,
  type DetectedMarker,
  type GrayImage,
  type Homography,
  type MarkerSpec,
  type Point,
  type RectMm,
} from './index';

// ---------------------------------------------------------------------------------------------
// Generateur de photos synthetiques

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(next() || 1e-12)) * Math.cos(2 * Math.PI * next());
  return { next, gauss };
}

interface Page {
  widthMm: number;
  heightMm: number;
  markers: MarkerSpec[];
  /** Rectangles pleins noirs. */
  fills: RectMm[];
  /** Cadres vides (cases a cocher, zones d'ecriture), trait de 0,3 mm. */
  frames: RectMm[];
}

function cornerMarkers(widthMm: number, heightMm: number, firstId: number, sizeMm = 6, offsetMm = 5): MarkerSpec[] {
  const far = (size: number) => size - offsetMm - sizeMm;
  return [
    { id: firstId, xMm: offsetMm, yMm: offsetMm, sizeMm },
    { id: firstId + 1, xMm: far(widthMm), yMm: offsetMm, sizeMm },
    { id: firstId + 2, xMm: far(widthMm), yMm: far(heightMm), sizeMm },
    { id: firstId + 3, xMm: offsetMm, yMm: far(heightMm), sizeMm },
  ];
}

/** Texte factice (lignes de petits blocs), cases a cocher et un aplat, hors des marges des reperes. */
function clutter(widthMm: number, heightMm: number, seed: number): Pick<Page, 'fills' | 'frames'> {
  const r = rng(seed);
  const fills: RectMm[] = [];
  const frames: RectMm[] = [];
  for (let y = 16; y < heightMm - 18; y += 7) {
    let x = 16;
    while (x < widthMm - 20) {
      const w = 0.4 + r.next() * 1.8;
      const h = 1.5 + r.next() * 1.2;
      fills.push({ x, y: y + (2.7 - h), w, h });
      x += w + 0.3 + (r.next() < 0.15 ? 2 : r.next() * 0.6);
    }
    if (r.next() < 0.5) frames.push({ x: widthMm - 18, y, w: 4, h: 4 });
  }
  fills.push({ x: widthMm / 2 - 6, y: heightMm - 16, w: 12, h: 8 });
  frames.push({ x: 20, y: heightMm - 15, w: 30, h: 8 });
  return { fills, frames };
}

function rasterizePage(page: Page, res: number): { w: number; h: number; data: Uint8Array } {
  const w = Math.ceil(page.widthMm * res);
  const h = Math.ceil(page.heightMm * res);
  const data = new Uint8Array(w * h).fill(235);
  const fill = (rect: RectMm) => {
    const x0 = Math.max(0, Math.round(rect.x * res));
    const x1 = Math.min(w, Math.round((rect.x + rect.w) * res));
    const y0 = Math.max(0, Math.round(rect.y * res));
    const y1 = Math.min(h, Math.round((rect.y + rect.h) * res));
    for (let y = y0; y < y1; y++) data.fill(25, y * w + x0, y * w + x1);
  };
  for (const rect of page.fills) fill(rect);
  for (const f of page.frames) {
    const t = 0.3;
    fill({ x: f.x, y: f.y, w: f.w, h: t });
    fill({ x: f.x, y: f.y + f.h - t, w: f.w, h: t });
    fill({ x: f.x, y: f.y, w: t, h: f.h });
    fill({ x: f.x + f.w - t, y: f.y, w: t, h: f.h });
  }
  for (const m of page.markers) {
    const bits = ARUCO_4X4_250[m.id];
    const module = m.sizeMm / 6;
    for (let i = 0; i < 36; i++) {
      if (bits[i] === '1') fill({ x: m.xMm + (i % 6) * module, y: m.yMm + Math.floor(i / 6) * module, w: module, h: module });
    }
  }
  return { w, h, data };
}

interface View {
  /** Pixels par mm approximatifs. */
  ppm: number;
  /** Quarts de tour horaires de la page dans la photo. */
  rotation: 0 | 1 | 2 | 3;
  /** Amplitude de la perspective (fraction de la taille). */
  perspective: number;
  marginPx?: number;
}

function viewHomography(page: Page, view: View): { width: number; height: number; h: Homography } {
  const m = view.marginPx ?? 40;
  const pw = page.widthMm * view.ppm;
  const ph = page.heightMm * view.ppm;
  const [vw, vh] = view.rotation % 2 === 0 ? [pw, ph] : [ph, pw];
  const p = view.perspective;
  const visual: Point[] = [
    { x: m + p * vw, y: m + 0.5 * p * vh },
    { x: m + vw - 0.3 * p * vw, y: m },
    { x: m + vw, y: m + vh - 0.4 * p * vh },
    { x: m + 0.6 * p * vw, y: m + vh },
  ];
  const pageCorners: Point[] = [
    { x: 0, y: 0 },
    { x: page.widthMm, y: 0 },
    { x: page.widthMm, y: page.heightMm },
    { x: 0, y: page.heightMm },
  ];
  const h = solveHomography(
    pageCorners,
    pageCorners.map((_, i) => visual[(i + view.rotation) % 4]),
  );
  if (!h) throw new Error('vue degeneree');
  return { width: Math.ceil(vw + 2 * m), height: Math.ceil(vh + 2 * m), h };
}

function photograph(page: Page, view: View, seed = 1, options: { noise?: number; supersample?: number } = {}) {
  const { width, height, h } = viewHomography(page, view);
  const inverse = invertHomography(h) as Homography;
  const res = view.ppm * 3;
  const raster = rasterizePage(page, res);
  const ss = options.supersample ?? 3;
  const out = new Float32Array(width * height);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      let sum = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const q = applyHomography(inverse, { x: i + (sx + 0.5) / ss, y: j + (sy + 0.5) / ss });
          const rx = Math.floor(q.x * res);
          const ry = Math.floor(q.y * res);
          sum += rx >= 0 && ry >= 0 && rx < raster.w && ry < raster.h ? raster.data[ry * raster.w + rx] : 70;
        }
      }
      // Eclairage inegal : de 60 % a 100 % en diagonale.
      const light = 0.6 + 0.4 * ((i / width) * 0.7 + (j / height) * 0.3);
      out[j * width + i] = (sum / (ss * ss)) * light;
    }
  }
  // Leger flou gaussien separable [1 2 1] / 4.
  const blurred = new Float32Array(out.length);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const l = out[j * width + Math.max(0, i - 1)];
      const r = out[j * width + Math.min(width - 1, i + 1)];
      blurred[j * width + i] = (l + 2 * out[j * width + i] + r) / 4;
    }
  }
  const r = rng(seed);
  const noise = options.noise ?? 4;
  const data = new Uint8ClampedArray(out.length);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const u = blurred[Math.max(0, j - 1) * width + i];
      const d = blurred[Math.min(height - 1, j + 1) * width + i];
      data[j * width + i] = Math.round((u + 2 * blurred[j * width + i] + d) / 4 + noise * r.gauss());
    }
  }
  return { image: { width, height, data } as GrayImage, h };
}

function expectedCorners(spec: MarkerSpec, h: Homography): Point[] {
  const { xMm: x, yMm: y, sizeMm: s } = spec;
  return [
    { x, y },
    { x: x + s, y },
    { x: x + s, y: y + s },
    { x, y: y + s },
  ].map((p) => applyHomography(h, p));
}

function cornerError(found: DetectedMarker[], page: Page, h: Homography): number {
  let worst = 0;
  for (const spec of page.markers) {
    const marker = found.find((m) => m.id === spec.id);
    if (!marker) return Infinity;
    expectedCorners(spec, h).forEach((p, i) => {
      worst = Math.max(worst, Math.hypot(p.x - marker.corners[i].x, p.y - marker.corners[i].y));
    });
  }
  return worst;
}

/** Ecart maximal (mm) entre le recalage estime et le vrai sur une grille de points de la page. */
function alignmentErrorMm(estimated: Homography, truth: Homography, page: Page): number {
  const back = invertHomography(estimated) as Homography;
  let worst = 0;
  for (let y = 0; y <= page.heightMm; y += page.heightMm / 8) {
    for (let x = 0; x <= page.widthMm; x += page.widthMm / 8) {
      const q = applyHomography(back, applyHomography(truth, { x, y }));
      worst = Math.max(worst, Math.hypot(q.x - x, q.y - y));
    }
  }
  return worst;
}

const PAGE: Page = { widthMm: 150, heightMm: 110, markers: cornerMarkers(150, 110, 12), ...clutter(150, 110, 7) };

// ---------------------------------------------------------------------------------------------

describe('dictionnaire ArUco DICT_4X4_250', () => {
  test('250 grilles 6x6 a bordure noire, conformes a markers.json pour les ids 0..39', () => {
    expect(ARUCO_4X4_250).toHaveLength(250);
    for (const entry of ARUCO_4X4_250) {
      expect(entry).toMatch(/^[01]{36}$/);
      for (let i = 0; i < 36; i++) {
        const r = Math.floor(i / 6);
        const c = i % 6;
        if (r === 0 || c === 0 || r === 5 || c === 5) expect(entry[i]).toBe('1');
      }
    }
    expect(new Set(ARUCO_4X4_250).size).toBe(250);
    const reference = JSON.parse(readFileSync(resolve(process.cwd(), 'scripts/num0/markers.json'), 'utf8')) as {
      markers: Record<string, string[]>;
    };
    const ids = Object.keys(reference.markers).map(Number);
    expect(ids.length).toBeGreaterThanOrEqual(40);
    for (let id = 0; id < 40; id++) expect(ARUCO_4X4_250[id]).toBe(reference.markers[String(id)].join(''));
  });
});

describe('homographies', () => {
  const truth: Homography = [1.2, 0.1, 30, -0.05, 0.9, 12, 0.0004, -0.0002, 1];

  test('exacte sur 4 points, inverse aller-retour', () => {
    const src = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 80 },
      { x: 0, y: 80 },
    ];
    const h = solveHomography(
      src,
      src.map((p) => applyHomography(truth, p)),
    ) as Homography;
    expect(h).not.toBeNull();
    h.forEach((v, i) => expect(v).toBeCloseTo(truth[i], 8));
    const inv = invertHomography(h) as Homography;
    for (const p of [{ x: 13, y: 47 }, { x: 99, y: 2 }]) {
      const q = applyHomography(inv, applyHomography(h, p));
      expect(q.x).toBeCloseTo(p.x, 8);
      expect(q.y).toBeCloseTo(p.y, 8);
    }
  });

  test('moindres carres sur 16 points bruites', () => {
    const r = rng(3);
    const src: Point[] = [];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) src.push({ x: i * 30, y: j * 25 });
    const dst = src.map((p) => {
      const q = applyHomography(truth, p);
      return { x: q.x + 0.05 * r.gauss(), y: q.y + 0.05 * r.gauss() };
    });
    const h = solveHomography(src, dst) as Homography;
    for (const p of src) {
      const a = applyHomography(h, p);
      const b = applyHomography(truth, p);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.1);
    }
  });

  test('configurations degenerees', () => {
    const line = [0, 1, 2, 3, 4].map((i) => ({ x: i, y: 2 * i }));
    expect(solveHomography(line, line)).toBeNull();
    expect(solveHomography(line.slice(0, 3), line.slice(0, 3))).toBeNull();
    expect(invertHomography([1, 2, 3, 2, 4, 6, 0, 0, 0])).toBeNull();
  });
});

describe('detection des reperes', () => {
  const cases: [number, 0 | 1 | 2 | 3, number][] = [
    [8, 0, 0.06],
    [8, 1, 0.08],
    [8, 2, 0.05],
    [8, 3, 0.1],
    [4, 0, 0.06],
    [4, 1, 0.04],
    [4, 2, 0.08],
    [4, 3, 0.05],
  ];
  test.each(cases)('%d px/mm, %d quart(s) de tour, perspective %d', (ppm, rotation, perspective) => {
    const { image, h } = photograph(PAGE, { ppm, rotation, perspective }, ppm * 10 + rotation);
    const found = detectMarkers(image);
    expect(found.map((m) => m.id).sort((a, b) => a - b)).toEqual([12, 13, 14, 15]);
    const error = cornerError(found, PAGE, h);
    expect(error).toBeLessThan(0.6);
    const alignment = alignToMarkers(found, PAGE.markers);
    expect(alignment).not.toBeNull();
    expect(alignment?.markerIds).toEqual([12, 13, 14, 15]);
    expect(alignmentErrorMm(alignment!.pageToImage, h, PAGE)).toBeLessThan(0.3);
    expect(alignment!.reprojectionMm).toBeLessThan(0.3);
  });

  test('aucun faux repere sur du texte factice, des cases et des aplats', () => {
    const page: Page = { ...PAGE, markers: [], ...clutter(150, 110, 99) };
    const r = rng(5);
    for (let i = 0; i < 300; i++) {
      page.fills.push({ x: 10 + r.next() * 125, y: 10 + r.next() * 90, w: 0.5 + r.next() * 6, h: 0.5 + r.next() * 6 });
    }
    for (const ppm of [4, 8]) {
      const { image } = photograph(page, { ppm, rotation: 0, perspective: 0.05 }, 11 + ppm);
      expect(detectMarkers(image)).toEqual([]);
    }
  });

  test('allowedIds filtre les ids renvoyes', () => {
    const { image } = photograph(PAGE, { ppm: 6, rotation: 0, perspective: 0.03 }, 21);
    expect(detectMarkers(image, { allowedIds: new Set([13, 15, 200]) }).map((m) => m.id).sort()).toEqual([13, 15]);
    expect(detectMarkers(image, { allowedIds: new Set([0]) })).toEqual([]);
  });

  test('une image vide ou trop petite ne contient aucun repere', () => {
    expect(detectMarkers({ width: 8, height: 8, data: new Uint8ClampedArray(64) })).toEqual([]);
    expect(detectMarkers({ width: 200, height: 100, data: new Uint8ClampedArray(20_000).fill(200) })).toEqual([]);
  });

  test('photo de 3000 x 2250 traitee en temps raisonnable', () => {
    const a4: Page = { widthMm: 210, heightMm: 297, markers: cornerMarkers(210, 297, 40), ...clutter(210, 297, 3) };
    const ppm = (3000 - 80) / 297;
    const { image, h } = photograph(a4, { ppm, rotation: 1, perspective: 0.03 }, 5, { supersample: 2 });
    expect(image.width).toBeGreaterThanOrEqual(2990);
    const started = performance.now();
    const found = detectMarkers(image);
    const elapsed = performance.now() - started;
    console.info(`detection 3000x2250 : ${elapsed.toFixed(0)} ms`);
    expect(found.map((m) => m.id).sort((a, b) => a - b)).toEqual([40, 41, 42, 43]);
    expect(cornerError(found, a4, h)).toBeLessThan(0.6);
    expect(elapsed).toBeLessThan(5000);
  });
});

describe('recalage', () => {
  const { image, h } = photograph(PAGE, { ppm: 6, rotation: 2, perspective: 0.06 }, 31);
  const found = detectMarkers(image);

  test('ecarte un repere deplace et garde les autres', () => {
    // Avec 4 reperes seulement, une homographie (8 degres de liberte) absorbe le deplacement
    // d'un repere entier : il faut des reperes surnumeraires pour le reperer.
    const page: Page = {
      ...PAGE,
      markers: [...PAGE.markers, { id: 16, xMm: 72, yMm: 5, sizeMm: 6 }, { id: 17, xMm: 100, yMm: 99, sizeMm: 6 }],
    };
    const shot = photograph(page, { ppm: 6, rotation: 0, perspective: 0.05 }, 33);
    const detected = detectMarkers(shot.image);
    expect(detected).toHaveLength(6);
    const shifted = detected.map((m) =>
      m.id === 14 ? { ...m, corners: m.corners.map((p) => ({ x: p.x + 18, y: p.y - 12 })) as DetectedMarker['corners'] } : m,
    );
    const alignment = alignToMarkers(shifted, page.markers);
    expect(alignment?.markerIds).toEqual([12, 13, 15, 16, 17]);
    expect(alignment!.reprojectionMm).toBeLessThan(0.3);
    expect(alignmentErrorMm(alignment!.pageToImage, shot.h, page)).toBeLessThan(0.3);
  });

  test('recalage sur des reperes non deplaces, photo retournee', () => {
    const alignment = alignToMarkers(found, PAGE.markers);
    expect(alignment?.markerIds).toEqual([12, 13, 14, 15]);
    expect(alignmentErrorMm(alignment!.pageToImage, h, PAGE)).toBeLessThan(0.3);
  });

  test('null avec moins de deux reperes utilisables ; ignore ids inconnus et doublons', () => {
    expect(alignToMarkers(found.slice(0, 1), PAGE.markers)).toBeNull();
    expect(alignToMarkers([], PAGE.markers)).toBeNull();
    const m12 = found.find((m) => m.id === 12)!;
    const m13 = found.find((m) => m.id === 13)!;
    expect(alignToMarkers([m12, m12, m13], PAGE.markers)).toBeNull();
    expect(alignToMarkers([m12, { ...m13, id: 99 }], PAGE.markers)).toBeNull();
    const two = alignToMarkers([m12, m13], PAGE.markers);
    expect(two?.markerIds).toEqual([12, 13]);
  });

  test('warpRegion place un rectangle dessine au bon endroit, blanc hors image', () => {
    const page: Page = { ...PAGE, fills: [{ x: 60, y: 40, w: 20, h: 10 }], frames: [] };
    const shot = photograph(page, { ppm: 6, rotation: 1, perspective: 0.05 }, 41);
    const alignment = alignToMarkers(detectMarkers(shot.image), page.markers)!;
    const ppm = 10;
    const crop = warpRegion(shot.image, alignment.pageToImage, { x: 55, y: 35, w: 30, h: 20 }, ppm);
    expect([crop.width, crop.height]).toEqual([300, 200]);
    const at = (xMm: number, yMm: number) => crop.data[Math.floor((yMm - 35) * ppm) * crop.width + Math.floor((xMm - 55) * ppm)];
    for (const [x, y] of [[61, 41], [79, 41], [79, 49], [61, 49], [70, 45]]) expect(at(x, y)).toBeLessThan(90);
    for (const [x, y] of [[59, 39], [81, 45], [70, 51], [56, 54], [84, 36]]) expect(at(x, y)).toBeGreaterThan(110);
    const outside = warpRegion(shot.image, alignment.pageToImage, { x: -900, y: -900, w: 10, h: 5 }, 4);
    expect([outside.width, outside.height]).toEqual([40, 20]);
    expect(outside.data.every((v) => v === 255)).toBe(true);
  });
});

describe('operations d image', () => {
  test('stretchContrast etire 2..98 % et laisse une image uniforme inchangee', () => {
    const data = new Uint8ClampedArray(1000);
    for (let i = 0; i < 1000; i++) data[i] = 100 + Math.floor(i / 20);
    const out = stretchContrast({ width: 100, height: 10, data });
    expect(out.data[0]).toBe(0);
    expect(out.data[999]).toBe(255);
    expect(out.data[500]).toBeGreaterThan(110);
    expect(out.data[500]).toBeLessThan(145);
    const flat = { width: 4, height: 4, data: new Uint8ClampedArray(16).fill(77) };
    expect(Array.from(stretchContrast(flat).data)).toEqual(Array.from(flat.data));
  });

  test('downscale moyenne les surfaces et renvoie le facteur', () => {
    const data = new Uint8ClampedArray(400 * 200);
    for (let y = 0; y < 200; y++) for (let x = 0; x < 400; x++) data[y * 400 + x] = (x + y) % 2 ? 200 : 0;
    const { image, scale } = downscale({ width: 400, height: 200, data }, 100);
    expect(scale).toBe(0.25);
    expect([image.width, image.height]).toEqual([100, 50]);
    expect(image.data.every((v) => v === 100)).toBe(true);
    const small = { width: 50, height: 40, data: new Uint8ClampedArray(2000) };
    const same = downscale(small, 100);
    expect(same.scale).toBe(1);
    expect(same.image).toBe(small);
    const odd = downscale({ width: 7, height: 3, data: new Uint8ClampedArray(21).fill(90) }, 5);
    expect(odd.image.width).toBe(5);
    expect(odd.image.data.every((v) => v === 90)).toBe(true);
  });
});
