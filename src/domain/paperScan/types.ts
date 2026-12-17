// Types publics de la lecture des feuilles papier photographiees (module paperScan).
//
// Convention de coordonnees image : le pixel d'indice (i, j) couvre le carre [i, i+1) x [j, j+1),
// son centre est donc en (i + 0,5 ; j + 0,5). Les coins detectes, les homographies et
// `warpRegion` utilisent tous cette convention. Les coordonnees page sont en millimetres,
// origine au coin haut-gauche de la page telle qu'imprimee, y vers le bas.

/** Image en niveaux de gris : 1 octet par pixel, lignes de haut en bas. */
export interface GrayImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Point du plan (pixels image ou millimetres page selon le contexte). */
export interface Point {
  x: number;
  y: number;
}

/** Coins dans l'orientation du repere tel qu'imprime : haut-gauche, haut-droit, bas-droit, bas-gauche. */
export interface DetectedMarker {
  id: number;
  corners: [Point, Point, Point, Point];
}

/** Matrice 3x3 lue ligne par ligne. */
export type Homography = readonly [number, number, number, number, number, number, number, number, number];

/** Repere imprime : coin haut-gauche du carre exterieur et cote, en mm, repere droit. */
export interface MarkerSpec {
  id: number;
  xMm: number;
  yMm: number;
  sizeMm: number;
}

/** Rectangle en millimetres page. */
export interface RectMm {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Resultat du recalage : page (mm) -> image (px), erreur maximale en mm, reperes retenus. */
export interface Alignment {
  pageToImage: Homography;
  reprojectionMm: number;
  markerIds: number[];
}
