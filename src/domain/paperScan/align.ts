// Recalage page (mm) -> image (px) a partir des reperes detectes.
import { applyHomography, invertHomography, solveHomography } from './homography';
import type { Alignment, DetectedMarker, Homography, MarkerSpec, Point } from './types';

const OUTLIER_MM = 1.0;

function specCorners(spec: MarkerSpec): Point[] {
  const { xMm: x, yMm: y, sizeMm: s } = spec;
  return [
    { x, y },
    { x: x + s, y },
    { x: x + s, y: y + s },
    { x, y: y + s },
  ];
}

interface Pair {
  id: number;
  page: Point[];
  image: Point[];
}

/** Ecart maximal (mm page) de chaque repere : coins detectes ramenes par l'inverse de H. */
function errorsMm(h: Homography, pairs: Pair[]): number[] | null {
  const inverse = invertHomography(h);
  if (!inverse) return null;
  return pairs.map((pair) =>
    Math.max(
      ...pair.image.map((p, i) => {
        const back = applyHomography(inverse, p);
        return Math.hypot(back.x - pair.page[i].x, back.y - pair.page[i].y);
      }),
    ),
  );
}

function fit(pairs: Pair[]): Homography | null {
  return solveHomography(
    pairs.flatMap((p) => p.page),
    pairs.flatMap((p) => p.image),
  );
}

/**
 * Repere a ecarter. L'ajustement aux moindres carres repartit l'erreur d'un repere deplace sur
 * ses voisins, si bien que l'ecart individuel le plus fort peut designer un repere correct : on
 * retire donc celui dont l'absence rend les autres les plus coherents (plus petit ecart maximal
 * de l'ajustement fait sans lui). A defaut d'ajustement possible, l'ecart individuel decide.
 */
function worstMarker(pairs: Pair[], errors: number[]): number {
  let worst = errors.indexOf(Math.max(...errors));
  let bestRest = Infinity;
  pairs.forEach((_, i) => {
    const others = pairs.filter((__, k) => k !== i);
    const h = fit(others);
    const rest = h && errorsMm(h, others);
    const residual = rest ? Math.max(...rest) : Infinity;
    if (residual < bestRest) {
      bestRest = residual;
      worst = i;
    }
  });
  return worst;
}

/** Associe les reperes detectes aux reperes attendus (par id), calcule page(mm) -> image(px). */
export function alignToMarkers(detected: readonly DetectedMarker[], expected: readonly MarkerSpec[]): Alignment | null {
  const specs = new Map(expected.map((spec) => [spec.id, spec]));
  const counts = new Map<number, number>();
  for (const marker of detected) counts.set(marker.id, (counts.get(marker.id) ?? 0) + 1);
  let pairs: Pair[] = detected
    .filter((marker) => specs.has(marker.id) && counts.get(marker.id) === 1)
    .map((marker) => ({ id: marker.id, page: specCorners(specs.get(marker.id) as MarkerSpec), image: [...marker.corners] }));
  if (pairs.length < 2) return null;
  let h = fit(pairs);
  if (!h) return null;
  let errors = errorsMm(h, pairs);
  if (!errors) return null;
  while (pairs.length > 2 && Math.max(...errors) > OUTLIER_MM) {
    const worst = worstMarker(pairs, errors);
    const remaining = pairs.filter((_, i) => i !== worst);
    const next = fit(remaining);
    const nextErrors = next && errorsMm(next, remaining);
    if (!next || !nextErrors) return null;
    pairs = remaining;
    h = next;
    errors = nextErrors;
  }
  return {
    pageToImage: h,
    reprojectionMm: Math.max(...errors),
    markerIds: pairs.map((p) => p.id).sort((a, b) => a - b),
  };
}
