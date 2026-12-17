// Detection des reperes ArUco DICT_4X4_250 dans une photo en niveaux de gris, sans dependance.
//
// Etapes : seuillage adaptatif (image integrale), composantes connexes des pixels sombres
// (parcours iteratif, 8-connexite), quadrilatere par la methode des points les plus eloignes,
// affinage sous-pixel des cotes (ajustement de droites sur les bords), lecture des 6x6 modules
// et comparaison exacte au dictionnaire dans les quatre rotations.
import { ARUCO_4X4_250 } from './arucoDictionary';
import { applyHomography, squareToQuad } from './homography';
import { sampleBilinear } from './imageOps';
import type { DetectedMarker, GrayImage, Point } from './types';

type Quad = [Point, Point, Point, Point];

const GRID = 6;
const THRESHOLD_OFFSET = 7;
const MIN_MARKER_PX = 12;
const MIN_CONTRAST = 20;

/** Code des 16 bits interieurs (bit 15 = module interieur haut-gauche) -> id. */
const CODE_TO_ID: ReadonlyMap<number, number> = (() => {
  const map = new Map<number, number>();
  ARUCO_4X4_250.forEach((entry, id) => {
    map.set(innerCode((r, c) => entry[r * GRID + c] === '1'), id);
  });
  return map;
})();

function innerCode(isBlack: (row: number, col: number) => boolean): number {
  let code = 0;
  for (let r = 1; r < GRID - 1; r++) {
    for (let c = 1; c < GRID - 1; c++) code = (code << 1) | (isBlack(r, c) ? 1 : 0);
  }
  return code;
}

/** Image binaire : 1 = pixel sombre (moyenne 3x3 sous la moyenne locale moins un decalage). */
function adaptiveThreshold(image: GrayImage): Uint8Array {
  const { width: w, height: h, data } = image;
  const stride = w + 1;
  const big = w * h * 255 >= 2 ** 32;
  const integral = big ? new Float64Array(stride * (h + 1)) : new Uint32Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const src = y * w;
    const dst = (y + 1) * stride;
    for (let x = 0; x < w; x++) {
      rowSum += data[src + x];
      integral[dst + x + 1] = integral[dst - stride + x + 1] + rowSum;
    }
  }
  const window = Math.max(15, Math.round(Math.min(w, h) / 40)) | 1;
  const half = window >> 1;
  const binary = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = y - half < 0 ? 0 : y - half;
    const y1 = y + half + 1 > h ? h : y + half + 1;
    const s0 = y - 1 < 0 ? 0 : y - 1;
    const s1 = y + 2 > h ? h : y + 2;
    const top = y0 * stride;
    const bottom = y1 * stride;
    const sTop = s0 * stride;
    const sBottom = s1 * stride;
    for (let x = 0; x < w; x++) {
      const x0 = x - half < 0 ? 0 : x - half;
      const x1 = x + half + 1 > w ? w : x + half + 1;
      const sum = integral[bottom + x1] - integral[bottom + x0] - integral[top + x1] + integral[top + x0];
      const area = (x1 - x0) * (y1 - y0);
      const a0 = x - 1 < 0 ? 0 : x - 1;
      const a1 = x + 2 > w ? w : x + 2;
      const small = integral[sBottom + a1] - integral[sBottom + a0] - integral[sTop + a1] + integral[sTop + a0];
      const smallArea = (a1 - a0) * (s1 - s0);
      if (small * area < (sum - THRESHOLD_OFFSET * area) * smallArea) binary[y * w + x] = 1;
    }
  }
  return binary;
}

const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Quadrilatere convexe, oriente dans le sens horaire a l'ecran (y vers le bas), assez carre. */
function plausibleQuad(q: Quad): boolean {
  for (let i = 0; i < 4; i++) {
    if (!(cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]) > 0)) return false;
  }
  const sides = q.map((p, i) => dist(p, q[(i + 1) % 4]));
  const minSide = Math.min(...sides);
  const maxSide = Math.max(...sides);
  if (minSide < MIN_MARKER_PX * 0.8 || minSide < 0.3 * maxSide) return false;
  const d1 = dist(q[0], q[2]);
  const d2 = dist(q[1], q[3]);
  return Math.min(d1, d2) >= 0.5 * Math.max(d1, d2);
}

/** Coins approximatifs d'une composante (indices de pixels) : methode des points les plus eloignes. */
function roughCorners(pixels: Int32Array, start: number, end: number, w: number): Quad | null {
  let cx = 0;
  let cy = 0;
  for (let k = start; k < end; k++) {
    cx += (pixels[k] % w) + 0.5;
    cy += Math.floor(pixels[k] / w) + 0.5;
  }
  const n = end - start;
  cx /= n;
  cy /= n;
  const farthestFrom = (px: number, py: number): Point => {
    let best = -1;
    let bx = 0;
    let by = 0;
    for (let k = start; k < end; k++) {
      const x = (pixels[k] % w) + 0.5;
      const y = Math.floor(pixels[k] / w) + 0.5;
      const d = (x - px) * (x - px) + (y - py) * (y - py);
      if (d > best) {
        best = d;
        bx = x;
        by = y;
      }
    }
    return { x: bx, y: by };
  };
  const a = farthestFrom(cx, cy);
  const c = farthestFrom(a.x, a.y);
  let maxCross = 0;
  let minCross = 0;
  let b: Point = a;
  let d: Point = a;
  for (let k = start; k < end; k++) {
    const p = { x: (pixels[k] % w) + 0.5, y: Math.floor(pixels[k] / w) + 0.5 };
    const v = cross(a, c, p);
    if (v > maxCross) {
      maxCross = v;
      b = p;
    } else if (v < minCross) {
      minCross = v;
      d = p;
    }
  }
  const diagonal2 = (c.x - a.x) ** 2 + (c.y - a.y) ** 2;
  if (maxCross < 0.15 * diagonal2 || -minCross < 0.15 * diagonal2) return null;
  // y vers le bas : d (produit vectoriel negatif) suit a dans le sens horaire, puis c, puis b.
  return [a, d, c, b];
}

/** Ajuste une droite (centre + direction principale) aux points ; null si trop peu de points. */
function fitLine(points: Point[]): { p: Point; d: Point } | null {
  if (points.length < 4) return null;
  let mx = 0;
  let my = 0;
  for (const p of points) {
    mx += p.x;
    my += p.y;
  }
  mx /= points.length;
  my /= points.length;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
    syy += (p.y - my) ** 2;
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { p: { x: mx, y: my }, d: { x: Math.cos(angle), y: Math.sin(angle) } };
}

function intersect(l1: { p: Point; d: Point }, l2: { p: Point; d: Point }): Point | null {
  const den = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((l2.p.x - l1.p.x) * l2.d.y - (l2.p.y - l1.p.y) * l2.d.x) / den;
  return { x: l1.p.x + t * l1.d.x, y: l1.p.y + t * l1.d.y };
}

/**
 * Affinage sous-pixel : pour chaque cote, cherche le long de la normale le maximum de gradient
 * (sombre vers clair en sortant), interpole par parabole, puis ajuste une droite ; les coins sont
 * les intersections des droites voisines.
 */
function refineQuad(image: GrayImage, q: Quad): Quad | null {
  const center = {
    x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4,
    y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4,
  };
  const lines: { p: Point; d: Point }[] = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const len = dist(a, b);
    const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    let normal = { x: dir.y, y: -dir.x };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (normal.x * (mid.x - center.x) + normal.y * (mid.y - center.y) < 0) normal = { x: -normal.x, y: -normal.y };
    const reach = Math.max(3, (len / GRID) * 0.9);
    const step = 0.25;
    const steps = Math.ceil(reach / step);
    const samples = Math.min(40, Math.max(6, Math.round(len / 2)));
    const profile = new Float64Array(2 * steps + 1);
    const edges: Point[] = [];
    for (let j = 0; j < samples; j++) {
      const t = 0.15 + (0.7 * j) / (samples - 1);
      const px = a.x + t * (b.x - a.x);
      const py = a.y + t * (b.y - a.y);
      let lo = 255;
      let hi = 0;
      for (let k = -steps; k <= steps; k++) {
        const v = sampleBilinear(image, px + k * step * normal.x, py + k * step * normal.y);
        profile[k + steps] = v;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo < MIN_CONTRAST) continue;
      // Barycentre du gradient autour de son maximum : l'interpolation bilineaire donne un
      // profil lineaire par morceaux, dont le gradient forme des plateaux ; prendre l'argmax
      // biaiserait le bord jusqu'a un demi-pixel.
      let best = 0;
      let bestK = -1;
      for (let k = 1; k < profile.length - 1; k++) {
        const g = profile[k + 1] - profile[k - 1];
        if (g > best) {
          best = g;
          bestK = k;
        }
      }
      if (bestK < 0) continue;
      const floor = 0.25 * best;
      let lowK = bestK;
      while (lowK > 1 && profile[lowK] - profile[lowK - 2] > floor) lowK--;
      let highK = bestK;
      while (highK < profile.length - 2 && profile[highK + 2] - profile[highK] > floor) highK++;
      if (lowK <= 1 || highK >= profile.length - 2) continue;
      let weight = 0;
      let moment = 0;
      for (let k = lowK; k <= highK; k++) {
        const g = profile[k + 1] - profile[k - 1] - floor;
        weight += g;
        moment += g * k;
      }
      const s = (moment / weight - steps) * step;
      edges.push({ x: px + s * normal.x, y: py + s * normal.y });
    }
    const line = fitLine(edges);
    if (!line) return null;
    lines.push(line);
  }
  const refined: Point[] = [];
  for (let i = 0; i < 4; i++) {
    const corner = intersect(lines[(i + 3) % 4], lines[i]);
    if (!corner || dist(corner, q[i]) > Math.max(3, dist(q[i], q[(i + 2) % 4]) * 0.15)) return null;
    refined.push(corner);
  }
  return refined as Quad;
}

/** Seuil d'Otsu sur un petit echantillon ; null si le contraste entre les deux classes est trop faible. */
function otsu(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const total = sorted.reduce((s, v) => s + v, 0);
  let best = -1;
  let threshold: number | null = null;
  let low = 0;
  for (let k = 1; k < n; k++) {
    low += sorted[k - 1];
    if (sorted[k] === sorted[k - 1]) continue;
    const m0 = low / k;
    const m1 = (total - low) / (n - k);
    const between = k * (n - k) * (m1 - m0) ** 2;
    if (between > best && m1 - m0 >= MIN_CONTRAST) {
      best = between;
      threshold = (sorted[k - 1] + sorted[k]) / 2;
    }
  }
  return threshold;
}

/** Lit la grille 6x6 (vrai = noir) a travers le quadrilatere, ou null si le contraste manque. */
function readGrid(image: GrayImage, q: Quad): boolean[] | null {
  const h = squareToQuad(q);
  if (!h) return null;
  const values: number[] = [];
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const p = applyHomography(h, { x: (c + 0.5 + dx * 0.2) / GRID, y: (r + 0.5 + dy * 0.2) / GRID });
          sum += sampleBilinear(image, p.x, p.y);
        }
      }
      values.push(sum / 9);
    }
  }
  const threshold = otsu(values);
  if (threshold === null) return null;
  return values.map((v) => v < threshold);
}

/** Decode une grille lue : id et rotation (nombre de quarts de tour) ou null. */
function decode(grid: boolean[]): { id: number; rotation: number } | null {
  let wrongBorder = 0;
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      if ((r === 0 || c === 0 || r === GRID - 1 || c === GRID - 1) && !grid[r * GRID + c]) wrongBorder++;
    }
  }
  if (wrongBorder > 1) return null;
  let current = grid;
  for (let rotation = 0; rotation < 4; rotation++) {
    const id = CODE_TO_ID.get(innerCode((r, c) => current[r * GRID + c]));
    if (id !== undefined) return { id, rotation };
    // Grille vue depuis le coin suivant : nouveau (r, c) = ancien (c, 5 - r).
    const previous = current;
    current = previous.map((_, index) => previous[(index % GRID) * GRID + (GRID - 1 - Math.floor(index / GRID))]);
  }
  return null;
}

/**
 * Detecte les reperes ArUco DICT_4X4_250 (correspondance exacte des 16 bits interieurs).
 * `allowedIds` restreint les ids renvoyes. Les coins sont en pixels image, sous-pixel.
 */
export function detectMarkers(image: GrayImage, options: { allowedIds?: ReadonlySet<number> } = {}): DetectedMarker[] {
  const { width: w, height: h } = image;
  if (w < MIN_MARKER_PX || h < MIN_MARKER_PX || image.data.length < w * h) return [];
  const maxMarker = Math.min(w, h) / 4;
  const binary = adaptiveThreshold(image);
  const queue = new Int32Array(w * h);
  const found: DetectedMarker[] = [];
  for (let seed = 0; seed < w * h; seed++) {
    if (binary[seed] !== 1) continue;
    // Parcours en largeur iteratif ; les pixels visites passent a 2.
    let head = 0;
    let tail = 0;
    queue[tail++] = seed;
    binary[seed] = 2;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const np = ny * w + nx;
          if (binary[np] === 1) {
            binary[np] = 2;
            queue[tail++] = np;
          }
        }
      }
    }
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (Math.max(bw, bh) < MIN_MARKER_PX || Math.max(bw, bh) > maxMarker || Math.min(bw, bh) < 0.25 * Math.max(bw, bh)) continue;
    if (tail < 2 * MIN_MARKER_PX) continue;
    const rough = roughCorners(queue, 0, tail, w);
    if (!rough || !plausibleQuad(rough)) continue;
    const refined = refineQuad(image, rough);
    const quad = refined && plausibleQuad(refined) ? refined : rough;
    const grid = readGrid(image, quad);
    const decoded = grid && decode(grid);
    if (!decoded) continue;
    if (options.allowedIds && !options.allowedIds.has(decoded.id)) continue;
    const r = decoded.rotation;
    const corners: Quad = [quad[r % 4], quad[(r + 1) % 4], quad[(r + 2) % 4], quad[(r + 3) % 4]];
    const center = { x: (corners[0].x + corners[2].x) / 2, y: (corners[0].y + corners[2].y) / 2 };
    const duplicate = found.some(
      (m) => m.id === decoded.id && dist({ x: (m.corners[0].x + m.corners[2].x) / 2, y: (m.corners[0].y + m.corners[2].y) / 2 }, center) < dist(corners[0], corners[1]) / 2,
    );
    if (!duplicate) found.push({ id: decoded.id, corners });
  }
  return found;
}
