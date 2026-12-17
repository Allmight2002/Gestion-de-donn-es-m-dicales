// Lecture des feuilles papier photographiees : reperes ArUco, recalage, decoupe des zones.
// Pur TypeScript, sans dependance ; voir types.ts pour les conventions de coordonnees.
export type { Alignment, DetectedMarker, GrayImage, Homography, MarkerSpec, Point, RectMm } from './types';
export { ARUCO_4X4_250 } from './arucoDictionary';
export { applyHomography, invertHomography, solveHomography } from './homography';
export { detectMarkers } from './detect';
export { alignToMarkers } from './align';
export { downscale, stretchContrast, warpRegion } from './imageOps';
