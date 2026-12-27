// Preparation, dans le navigateur, de la photo d'une feuille papier remplie avant sa lecture :
// reperes -> page imprimee -> recalage -> decoupe de chaque zone lisible.
//
// La photo entiere ne quitte jamais l'appareil : seules les decoupes des zones de reponse
// partent a la fonction de lecture. Les etapes pures (detection, recalage, decoupe) vivent dans
// src/domain/paperScan et src/domain/paperReading ; ce module ne fait que les enchainer et
// encoder les decoupes.
import {
  CROP_PX_PER_MM,
  MAX_REPROJECTION_MM,
  matchPage,
  paddedRect,
  pageCodeRect,
  pageMarkers,
  readableZones,
  type MarkedLayout,
  type MarkedLayoutSettings,
} from '../domain/paperReading';
import type { PaperCell } from '../domain/paperLayout';
import { alignToMarkers, detectMarkers, stretchContrast, warpRegion, type GrayImage } from '../domain/paperScan';
import { grayToJpegBase64, grayToObjectUrl, loadGrayImage } from './paperScanBrowser';

export type PaperPhotoFailure = 'no_markers' | 'unknown_layout' | 'ambiguous' | 'imprecise' | 'no_zones';

export interface PreparedZone {
  fieldKey: string;
  cell: PaperCell;
  /** Decoupe JPEG en base64, sans prefixe : ce qui part au lecteur. */
  image: string;
  /** Meme decoupe, affichee a cote de la proposition (preuve visuelle). */
  previewUrl: string;
}

export interface PreparedPage {
  layout: MarkedLayoutSettings;
  page: number;
  totalPages: number;
  homography: number[];
  reprojectionMm: number;
  zones: PreparedZone[];
  /** Case « code patient » de la page (formulaire de plusieurs pages), decoupee a part. */
  code?: { image: string; previewUrl: string };
}

export type PreparedResult = { ok: true; page: PreparedPage } | { ok: false; reason: PaperPhotoFailure };

/** Identifiants de reperes que ce formulaire peut porter : tout autre motif de la photo est ignore. */
export function expectedMarkerIds(layouts: readonly MarkedLayout[]): Set<number> {
  const ids = new Set<number>();
  for (const layout of layouts) {
    for (const page of layout.document.pages) {
      for (const marker of pageMarkers(layout, layout.document, page)) ids.add(marker.id);
    }
  }
  return ids;
}

/** Etapes pures a partir d'une image deja en niveaux de gris (testable sans navigateur). */
export function locatePage(image: GrayImage, layouts: readonly MarkedLayout[]):
  | { ok: true; layout: MarkedLayout; pageIndex: number; homography: number[]; reprojectionMm: number }
  | { ok: false; reason: PaperPhotoFailure } {
  const detected = detectMarkers(image, { allowedIds: expectedMarkerIds(layouts) });
  const match = matchPage(new Set(detected.map((m) => m.id)), layouts);
  if (typeof match === 'string') return { ok: false, reason: match };
  const alignment = alignToMarkers(detected, match.markers);
  if (!alignment || !(alignment.reprojectionMm <= MAX_REPROJECTION_MM)) return { ok: false, reason: 'imprecise' };
  return {
    ok: true,
    layout: match.layout,
    pageIndex: match.layout.document.pages.indexOf(match.page),
    homography: [...alignment.pageToImage],
    reprojectionMm: alignment.reprojectionMm,
  };
}

export async function preparePaperPhoto(photo: Blob, layouts: readonly MarkedLayout[]): Promise<PreparedResult> {
  const image = await loadGrayImage(photo);
  const located = locatePage(image, layouts);
  if (!located.ok) return located;
  const { layout } = located;
  const page = layout.document.pages[located.pageIndex];
  const homography = located.homography as unknown as Parameters<typeof warpRegion>[1];
  const zones: PreparedZone[] = [];
  for (const zone of readableZones(layout.document, page)) {
    const crop = stretchContrast(warpRegion(image, homography, paddedRect(zone.rect), CROP_PX_PER_MM));
    zones.push({
      fieldKey: zone.fieldKey,
      cell: zone.cell,
      image: await grayToJpegBase64(crop),
      previewUrl: await grayToObjectUrl(crop),
    });
  }
  if (zones.length === 0) return { ok: false, reason: 'no_zones' };
  const codeRect = pageCodeRect(layout.document);
  let code: PreparedPage['code'];
  if (codeRect) {
    const crop = stretchContrast(warpRegion(image, homography, paddedRect(codeRect, 0.5), CROP_PX_PER_MM));
    code = { image: await grayToJpegBase64(crop), previewUrl: await grayToObjectUrl(crop) };
  }
  return {
    ok: true,
    page: {
      layout: { scope: layout.scope, density: layout.density, orientation: layout.orientation, locale: layout.locale },
      page: page.number,
      totalPages: layout.document.pages.length,
      homography: located.homography,
      reprojectionMm: Math.round(located.reprojectionMm * 1000) / 1000,
      zones,
      ...(code ? { code } : {}),
    },
  };
}
