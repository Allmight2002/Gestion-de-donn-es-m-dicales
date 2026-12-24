// Lecture assistee des formulaires papier (spec « dossier papier vers fiche », parcours A).
//
// Ce module relie le modele papier PAP-1 a la photo d'une feuille remplie :
//   * il place les REPERES de lecture (ArUco 4x4) sur chaque page imprimee : quatre coins qui
//     disent le numero de page, et deux reperes d'EMPREINTE en bas qui disent quelle mise en page
//     exacte a ete imprimee (version du formulaire, portee, densite, orientation, langue) ;
//   * il retrouve, a partir des reperes vus sur une photo, la mise en page et la page imprimees ;
//   * il donne le rectangle de chaque champ lisible, en millimetres de page.
//
// Aucune donnee patient n'est imprimee dans les reperes. Le mode « reperes » fige les reglages
// qui ne se retrouveraient pas sur la photo : une occurrence par bloc repetable, tous les types
// de rencontre, marge de 12 mm. Pur TypeScript : aucune lecture reseau, aucun DOM.
import type { TemplateField } from '../data/types';
import {
  PAPER_TYPOGRAPHY,
  buildPaperDocument,
  type PaperCell,
  type PaperDensity,
  type PaperDocument,
  type PaperGeometry,
  type PaperLayoutInput,
  type PaperPage,
  type PaperScope,
} from './paperLayout';
import type { MarkerSpec, RectMm } from './paperScan';
import type { PaperLayoutLabels } from './paperLabels';

export type PaperLocale = 'fr' | 'en';
export type MarkedOrientation = 'portrait' | 'landscape';

/** Cote du repere imprime, bordure noire comprise. */
export const MARKER_SIZE_MM = 6;
/** Distance entre le bord de la feuille et le repere : hors des marges non imprimables courantes. */
export const MARKER_INSET_MM = 5;
/** Marge de contenu en mode reperes : laisse 1 mm de blanc autour des reperes. */
export const MARKED_MARGIN_MM = 12;
/** Ecart horizontal entre le centre de la page et chaque repere d'empreinte. */
const FINGERPRINT_OFFSET_MM = 24;
/** Les coins utilisent les identifiants 0..99 (4 par page) : 25 pages au plus. */
export const MAX_MARKED_PAGES = 25;
const FINGERPRINT_FIRST_ID = 100;
const FINGERPRINT_RANGE = 150;
/** Au-dela, le recalage n'est pas assez sur pour decouper des zones de quelques millimetres. */
export const MAX_REPROJECTION_MM = 1.5;
/** Marge ajoutee autour d'une zone decoupee, pour ne pas couper une ecriture qui deborde. */
export const CROP_PAD_MM = 1.5;
/** Resolution des decoupes envoyees au lecteur. */
export const CROP_PX_PER_MM = 8;

/** Libelles imprimes : a construire avec `paperLabels` (src/domain/paperLabels.ts) des deux cotes. */
export type PaperLabels = PaperLayoutLabels;

export interface MarkedLayoutSettings {
  scope: PaperScope;
  density: PaperDensity;
  orientation: MarkedOrientation;
  locale: PaperLocale;
}

export interface MarkedLayout extends MarkedLayoutSettings {
  document: PaperDocument;
}

export interface MarkedFormSource {
  fields: readonly TemplateField[];
  sections?: PaperLayoutInput['sections'];
  rules?: PaperLayoutInput['rules'];
  commonLayout?: PaperLayoutInput['commonLayout'];
}

/** Mise en page imprimee en mode reperes : seuls portee, densite, orientation et langue varient. */
export function buildMarkedDocument(source: MarkedFormSource, settings: MarkedLayoutSettings, labels: PaperLabels): PaperDocument {
  return buildPaperDocument({
    fields: source.fields,
    sections: source.sections ?? null,
    rules: source.rules ?? null,
    commonLayout: source.commonLayout ?? null,
    scope: settings.scope,
    encounterType: null,
    profile: { density: settings.density, orientation: settings.orientation, marginMm: MARKED_MARGIN_MM },
    occurrences: null,
    labels,
  });
}

/** Le mode reperes ne s'imprime que si chaque page a ses identifiants propres. */
export function canPrintMarkers(document: PaperDocument): boolean {
  return document.pages.length > 0 && document.pages.length <= MAX_MARKED_PAGES
    && document.geometry.marginMm >= MARKED_MARGIN_MM;
}

/** Rectangle d'une cellule en millimetres de page (meme calcul que le rendu PAP-2). */
export function cellRectMm(geometry: PaperGeometry, rowTopMm: number, cell: PaperCell): RectMm {
  return {
    x: geometry.marginMm + cell.startUnit * geometry.unitMm,
    y: geometry.marginMm + geometry.headerMm + rowTopMm,
    w: cell.span * geometry.unitMm - PAPER_TYPOGRAPHY.gutterMm,
    h: cell.heightMm,
  };
}

/** FNV-1a 32 bits : stable, sans dependance, suffisant pour distinguer des mises en page. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function pageSignature(settings: MarkedLayoutSettings, document: PaperDocument, page: PaperPage): string {
  const g = document.geometry;
  const parts = [
    'meddata-paper/1', settings.locale, settings.scope, settings.density, g.orientation,
    g.widthMm, g.heightMm, g.marginMm, document.pages.length, page.number,
  ].map(String);
  for (const item of page.items) {
    if (item.kind !== 'row') continue;
    for (const cell of item.cells) {
      const r = cellRectMm(g, item.topMm, cell);
      parts.push([cell.fieldKey, cell.occurrence ?? '', cell.part ?? '', r.x, r.y, r.w, r.h].map((v) => (typeof v === 'number' ? v.toFixed(1) : String(v))).join(':'));
    }
  }
  return parts.join('|');
}

/** Identifiants des deux reperes d'empreinte d'une page. */
export function fingerprintIds(settings: MarkedLayoutSettings, document: PaperDocument, page: PaperPage): [number, number] {
  const hash = fnv1a(pageSignature(settings, document, page));
  return [
    FINGERPRINT_FIRST_ID + (hash % FINGERPRINT_RANGE),
    FINGERPRINT_FIRST_ID + (Math.floor(hash / FINGERPRINT_RANGE) % FINGERPRINT_RANGE),
  ];
}

/** Les six reperes d'une page : quatre coins (numero de page) puis deux empreintes en bas. */
export function pageMarkers(settings: MarkedLayoutSettings, document: PaperDocument, page: PaperPage): MarkerSpec[] {
  const { widthMm: w, heightMm: h } = document.geometry;
  const far = (extent: number) => extent - MARKER_INSET_MM - MARKER_SIZE_MM;
  const first = 4 * (page.number - 1);
  const [fpLeft, fpRight] = fingerprintIds(settings, document, page);
  const marker = (id: number, xMm: number, yMm: number): MarkerSpec => ({ id, xMm, yMm, sizeMm: MARKER_SIZE_MM });
  return [
    marker(first, MARKER_INSET_MM, MARKER_INSET_MM),
    marker(first + 1, far(w), MARKER_INSET_MM),
    marker(first + 2, far(w), far(h)),
    marker(first + 3, MARKER_INSET_MM, far(h)),
    marker(fpLeft, w / 2 - FINGERPRINT_OFFSET_MM - MARKER_SIZE_MM, far(h)),
    marker(fpRight, w / 2 + FINGERPRINT_OFFSET_MM, far(h)),
  ];
}

/** Toutes les mises en page qu'une feuille marquee de ce formulaire peut avoir. */
export function candidateLayouts(source: MarkedFormSource, labels: Record<PaperLocale, PaperLabels>, scopes: readonly PaperScope[] = ['both', 'patient', 'encounter']): MarkedLayout[] {
  const out: MarkedLayout[] = [];
  for (const locale of ['fr', 'en'] as const) {
    for (const scope of scopes) {
      for (const density of ['compact', 'comfortable'] as const) {
        for (const orientation of ['portrait', 'landscape'] as const) {
          const settings = { scope, density, orientation, locale };
          const document = buildMarkedDocument(source, settings, labels[locale]);
          if (canPrintMarkers(document)) out.push({ ...settings, document });
        }
      }
    }
  }
  return out;
}

export interface PageMatch {
  layout: MarkedLayout;
  page: PaperPage;
  markers: MarkerSpec[];
}

export type PageMatchFailure = 'no_markers' | 'unknown_layout' | 'ambiguous';

/**
 * Retrouve la mise en page et la page d'une photo a partir des identifiants detectes. Il faut
 * les DEUX reperes d'empreinte et au moins un coin de la page : sans eux, rien ne garantit que
 * la feuille vient de cette version du formulaire, et la decoupe tomberait a cote.
 */
export function matchPage(detectedIds: ReadonlySet<number>, layouts: readonly MarkedLayout[]): PageMatch | PageMatchFailure {
  if (detectedIds.size === 0) return 'no_markers';
  const matches: PageMatch[] = [];
  for (const layout of layouts) {
    for (const page of layout.document.pages) {
      const markers = pageMarkers(layout, layout.document, page);
      const [, , , , fpLeft, fpRight] = markers;
      if (!detectedIds.has(fpLeft.id) || !detectedIds.has(fpRight.id)) continue;
      if (!markers.slice(0, 4).some((m) => detectedIds.has(m.id))) continue;
      // Un coin d'une AUTRE page sur la photo : deux feuilles se chevauchent.
      const own = new Set(markers.map((m) => m.id));
      const foreignCorner = [...detectedIds].some((id) => id < FINGERPRINT_FIRST_ID && !own.has(id));
      if (foreignCorner) continue;
      matches.push({ layout, page, markers });
    }
  }
  if (matches.length === 0) return 'unknown_layout';
  // Meme geometrie sous deux reglages (empreinte identique) : on ne choisit pas au hasard.
  if (matches.length > 1) return 'ambiguous';
  return matches[0];
}

/** Presentations lues automatiquement ; le reste se saisit a la main (terminologie, calcul). */
const READABLE: Record<string, readonly string[]> = {
  short_entry: ['number', 'integer', 'date', 'time', 'datetime'],
  yes_no: ['boolean'],
  choices: ['select', 'multiselect'],
  writing_lines: ['text'],
};

export interface ReadableZone {
  fieldKey: string;
  cell: PaperCell;
  rect: RectMm;
}

/**
 * Zones lues d'une page. Ecartees en v1 : terminologie (le referentiel fait foi), resultats
 * calcules, occurrences de blocs repetables et morceaux de grands textes fractionnes.
 */
export function readableZones(document: PaperDocument, page: PaperPage): ReadableZone[] {
  const zones: ReadableZone[] = [];
  const seen = new Set<string>();
  for (const item of page.items) {
    if (item.kind !== 'row') continue;
    for (const cell of item.cells) {
      if (!READABLE[cell.presentation]?.includes(cell.type)) continue;
      if (cell.occurrence !== null || cell.part !== null || seen.has(cell.fieldKey)) continue;
      seen.add(cell.fieldKey);
      zones.push({ fieldKey: cell.fieldKey, cell, rect: cellRectMm(document.geometry, item.topMm, cell) });
    }
  }
  return zones;
}

/** Largeur de la case « code patient » imprimee dans l'en-tete, et de son libelle a gauche. */
export const PAGE_CODE_BOX_MM = 32;
export const PAGE_CODE_LABEL_MM = 30;

/**
 * Case « code patient » d'une page, en millimetres : en haut a droite de l'en-tete, seulement
 * pour un formulaire de plusieurs pages imprime avec ses reperes. La personne y ecrit le meme
 * code (jamais un nom) sur chaque page ; l'application compare les codes lus pour ne pas
 * melanger deux patients. Hors de toute zone de reponse, elle ne change pas l'empreinte.
 */
export function pageCodeRect(document: PaperDocument): RectMm | null {
  if (document.pages.length < 2 || !canPrintMarkers(document)) return null;
  const g = document.geometry;
  return { x: g.marginMm + g.contentWidthMm - PAGE_CODE_BOX_MM, y: g.marginMm + 0.6, w: PAGE_CODE_BOX_MM, h: g.headerMm - 1.6 };
}

/** Code lu, ramene a une forme comparable : majuscules, sans espaces ni tirets. */
export function normalizePageCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.normalize('NFKC').toUpperCase().replace(/[\s\-_./]+/g, '');
  return code === '' ? null : code;
}

/** Zone agrandie de la marge de decoupe. */
export function paddedRect(rect: RectMm, padMm = CROP_PAD_MM): RectMm {
  return { x: rect.x - padMm, y: rect.y - padMm, w: rect.w + 2 * padMm, h: rect.h + 2 * padMm };
}
