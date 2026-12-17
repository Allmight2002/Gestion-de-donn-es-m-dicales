// Homographies planes : estimation par DLT normalisee (moindres carres), application, inversion.
import type { Homography, Point } from './types';

type Mat3 = [number, number, number, number, number, number, number, number, number];

function multiply(a: readonly number[], b: readonly number[]): Mat3 {
  const r = new Array<number>(9).fill(0) as Mat3;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    }
  }
  return r;
}

/** Normalisation de Hartley : centre les points et ramene leur distance moyenne a sqrt(2). */
function normalization(points: readonly Point[]): { t: Mat3; inv: Mat3 } | null {
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  cx /= points.length;
  cy /= points.length;
  let mean = 0;
  for (const p of points) mean += Math.hypot(p.x - cx, p.y - cy);
  mean /= points.length;
  if (!(mean > 1e-12) || !Number.isFinite(mean)) return null;
  const s = Math.SQRT2 / mean;
  return {
    t: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1],
    inv: [1 / s, 0, cx, 0, 1 / s, cy, 0, 0, 1],
  };
}

/** Valeurs et vecteurs propres d'une matrice symetrique n x n (methode de Jacobi cyclique). */
function symmetricEigen(input: Float64Array, n: number): { values: number[]; vectors: Float64Array } {
  const a = Float64Array.from(input);
  const v = new Float64Array(n * n);
  for (let i = 0; i < n; i++) v[i * n + i] = 1;
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    let total = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const sq = a[i * n + j] * a[i * n + j];
        total += sq;
        if (i !== j) off += sq;
      }
    }
    if (off <= 1e-30 * total || off === 0) break;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p * n + q];
        if (apq === 0) continue;
        const theta = (a[q * n + q] - a[p * n + p]) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k * n + p];
          const akq = a[k * n + q];
          a[k * n + p] = c * akp - s * akq;
          a[k * n + q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p * n + k];
          const aqk = a[q * n + k];
          a[p * n + k] = c * apk - s * aqk;
          a[q * n + k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k * n + p];
          const vkq = v[k * n + q];
          v[k * n + p] = c * vkp - s * vkq;
          v[k * n + q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const values: number[] = [];
  for (let i = 0; i < n; i++) values.push(a[i * n + i]);
  return { values, vectors: v };
}

function finalize(m: readonly number[]): Homography | null {
  if (!m.every(Number.isFinite)) return null;
  const norm = Math.hypot(...m);
  if (!(norm > 0)) return null;
  const scale = Math.abs(m[8]) > 1e-12 * norm ? 1 / m[8] : 1 / norm;
  const h = m.map((x) => x * scale);
  const det =
    h[0] * (h[4] * h[8] - h[5] * h[7]) - h[1] * (h[3] * h[8] - h[5] * h[6]) + h[2] * (h[3] * h[7] - h[4] * h[6]);
  const hn = Math.hypot(...h);
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12 * hn * hn * hn) return null;
  return h as unknown as Homography;
}

/**
 * Estime l'homographie qui envoie `src[i]` sur `dst[i]` (au moins 4 paires) par DLT normalisee,
 * au sens des moindres carres algebriques. Renvoie null si la configuration est degeneree
 * (points alignes ou confondus, nombre de paires insuffisant ou different).
 */
export function solveHomography(src: readonly Point[], dst: readonly Point[]): Homography | null {
  if (src.length !== dst.length || src.length < 4) return null;
  for (let i = 0; i < src.length; i++) {
    if (![src[i].x, src[i].y, dst[i].x, dst[i].y].every(Number.isFinite)) return null;
  }
  const ns = normalization(src);
  const nd = normalization(dst);
  if (!ns || !nd) return null;
  const ata = new Float64Array(81);
  const row = new Float64Array(9);
  const accumulate = () => {
    for (let i = 0; i < 9; i++) {
      const ri = row[i];
      if (ri === 0) continue;
      for (let j = 0; j < 9; j++) ata[i * 9 + j] += ri * row[j];
    }
  };
  for (let i = 0; i < src.length; i++) {
    const x = ns.t[0] * src[i].x + ns.t[2];
    const y = ns.t[4] * src[i].y + ns.t[5];
    const u = nd.t[0] * dst[i].x + nd.t[2];
    const v = nd.t[4] * dst[i].y + nd.t[5];
    row.set([-x, -y, -1, 0, 0, 0, u * x, u * y, u]);
    accumulate();
    row.set([0, 0, 0, -x, -y, -1, v * x, v * y, v]);
    accumulate();
  }
  const { values, vectors } = symmetricEigen(ata, 9);
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const largest = order[8].value;
  // Rang < 8 : deux valeurs propres quasi nulles, la solution n'est pas unique.
  if (!(largest > 0) || order[1].value <= 1e-10 * largest) return null;
  const k = order[0].index;
  const hn: number[] = [];
  for (let i = 0; i < 9; i++) hn.push(vectors[i * 9 + k]);
  return finalize(multiply(nd.inv, multiply(hn, ns.t)));
}

/** Applique l'homographie a un point (coordonnees homogenes divisees). */
export function applyHomography(h: Homography, p: Point): Point {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

/** Inverse de l'homographie (adjointe / determinant), ou null si elle est singuliere. */
export function invertHomography(h: Homography): Homography | null {
  const [a, b, c, d, e, f, g, i, j] = h;
  const adj = [
    e * j - f * i,
    c * i - b * j,
    b * f - c * e,
    f * g - d * j,
    a * j - c * g,
    c * d - a * f,
    d * i - e * g,
    b * g - a * i,
    a * e - b * d,
  ];
  const det = a * adj[0] + b * adj[3] + c * adj[6];
  if (!Number.isFinite(det) || det === 0) return null;
  return finalize(adj.map((x) => x / det));
}

/** Homographie du carre unite vers un quadrilatere (formule fermee de Heckbert). */
export function squareToQuad(q: readonly [Point, Point, Point, Point]): Homography | null {
  const [p0, p1, p2, p3] = q;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) < 1e-12) return null;
  const g = (sx * dy2 - dx2 * sy) / den;
  const hh = (dx1 * sy - sx * dy1) / den;
  return finalize([
    p1.x - p0.x + g * p1.x,
    p3.x - p0.x + hh * p3.x,
    p0.x,
    p1.y - p0.y + g * p1.y,
    p3.y - p0.y + hh * p3.y,
    p0.y,
    g,
    hh,
    1,
  ]);
}
