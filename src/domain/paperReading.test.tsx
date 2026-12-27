// Lecture assistee des feuilles papier : reperes imprimes, empreinte de mise en page,
// reconnaissance de la page d'une photo et zones lisibles. La derniere preuve photographie
// SYNTHETIQUEMENT une vraie page marquee (deformee, bruitee) et la retrouve.
import { describe, expect, test } from 'vitest';
import { paperFormCase } from '../test/fixtures/paperForms';
import {
  MARKED_MARGIN_MM,
  MAX_REPROJECTION_MM,
  buildMarkedDocument,
  canPrintMarkers,
  candidateLayouts,
  fingerprintIds,
  matchPage,
  normalizePageCode,
  pageCodeRect,
  pageMarkers,
  readableZones,
  type MarkedLayout,
  type MarkedLayoutSettings,
  type PaperLabels,
} from './paperReading';
import { ARUCO_4X4_250, applyHomography, invertHomography, solveHomography, type GrayImage, type Homography } from './paperScan';
import { locatePage } from '../lib/paperPhoto';

const entry = paperFormCase('moyen');
const source = { fields: entry.fields, sections: entry.sections, rules: entry.rules, commonLayout: entry.version.commonLayout ?? null };
const LABELS: Record<'fr' | 'en', PaperLabels> = {
  fr: { yes: 'Oui', no: 'Non', missingReason: (code) => `fr:${code}` },
  en: { yes: 'Yes', no: 'No', missingReason: (code) => `en:${code}` },
};
const SETTINGS: MarkedLayoutSettings = { scope: 'both', density: 'compact', orientation: 'portrait', locale: 'fr' };
const layout = (settings = SETTINGS): MarkedLayout => ({ ...settings, document: buildMarkedDocument(source, settings, LABELS[settings.locale]) });

describe('reperes imprimes', () => {
  test('mode reperes : marge de 12 mm, imprimable, empreinte stable et dans 100..249', () => {
    const marked = layout();
    expect(marked.document.geometry.marginMm).toBe(MARKED_MARGIN_MM);
    expect(canPrintMarkers(marked.document)).toBe(true);
    for (const page of marked.document.pages) {
      const ids = fingerprintIds(marked, marked.document, page);
      expect(ids).toEqual(fingerprintIds(layout(), layout().document, layout().document.pages[page.number - 1]));
      for (const id of ids) {
        expect(id).toBeGreaterThanOrEqual(100);
        expect(id).toBeLessThan(250);
      }
    }
  });

  test('six reperes par page, dans la feuille et hors de la zone de contenu', () => {
    const marked = layout();
    const { widthMm: w, heightMm: h, marginMm } = marked.document.geometry;
    for (const page of marked.document.pages) {
      const markers = pageMarkers(marked, marked.document, page);
      expect(markers).toHaveLength(6);
      expect(markers.slice(0, 4).map((m) => m.id)).toEqual([0, 1, 2, 3].map((i) => 4 * (page.number - 1) + i));
      for (const m of markers) {
        expect(m.xMm).toBeGreaterThanOrEqual(0);
        expect(m.yMm).toBeGreaterThanOrEqual(0);
        expect(m.xMm + m.sizeMm).toBeLessThanOrEqual(w);
        expect(m.yMm + m.sizeMm).toBeLessThanOrEqual(h);
        // Dans la marge : haut, bas, gauche ou droite, jamais sur une question.
        const inMargin = m.yMm + m.sizeMm <= marginMm || m.yMm >= h - marginMm || m.xMm + m.sizeMm <= marginMm || m.xMm >= w - marginMm;
        expect(inMargin).toBe(true);
      }
    }
  });

  test('une autre langue ou densite change l empreinte', () => {
    const base = layout();
    const english = layout({ ...SETTINGS, locale: 'en' });
    const comfortable = layout({ ...SETTINGS, density: 'comfortable' });
    const first = (l: MarkedLayout) => fingerprintIds(l, l.document, l.document.pages[0]);
    expect(first(english)).not.toEqual(first(base));
    expect(first(comfortable)).not.toEqual(first(base));
  });
});

describe('reconnaissance de la page', () => {
  const layouts = candidateLayouts(source, LABELS);
  const target = layouts.find((l) => l.scope === 'both' && l.density === 'compact' && l.orientation === 'portrait' && l.locale === 'fr')!;
  const ids = (l: MarkedLayout, index: number) => new Set(pageMarkers(l, l.document, l.document.pages[index]).map((m) => m.id));

  test('chaque page candidate de ce formulaire est reconnue sans ambiguite', () => {
    expect(layouts.length).toBeGreaterThan(1);
    for (const l of layouts) {
      for (const [index, page] of l.document.pages.entries()) {
        const found = matchPage(ids(l, index), layouts);
        expect(typeof found).toBe('object');
        if (typeof found === 'object') {
          expect(found.layout).toBe(l);
          expect(found.page).toBe(page);
        }
      }
    }
  });

  test('suffit des deux empreintes et d un coin', () => {
    const [corner, , , , left, right] = [...ids(target, 0)];
    const found = matchPage(new Set([corner, left, right]), layouts);
    expect(typeof found === 'object' && found.page.number).toBe(1);
    expect(matchPage(new Set([left, right]), layouts)).toBe('unknown_layout');
  });

  test('refus explicites : aucun repere, mise en page inconnue, deux feuilles, ambiguite', () => {
    expect(matchPage(new Set(), layouts)).toBe('no_markers');
    expect(matchPage(new Set([0, 1, 2, 3]), layouts)).toBe('unknown_layout');
    const withForeign = ids(target, 0);
    withForeign.add(99);
    expect(matchPage(withForeign, layouts)).toBe('unknown_layout');
    expect(matchPage(ids(target, 0), [target, { ...target }])).toBe('ambiguous');
  });
});

describe('zones lisibles', () => {
  test('types lus seulement, une zone par champ, dans la zone de contenu', () => {
    const marked = layout();
    const { widthMm: w, heightMm: h, marginMm } = marked.document.geometry;
    const byKey = new Map(entry.fields.map((f) => [f.fieldKey, f]));
    const seen = new Set<string>();
    for (const page of marked.document.pages) {
      for (const zone of readableZones(marked.document, page)) {
        const field = byKey.get(zone.fieldKey)!;
        expect(['number', 'integer', 'date', 'time', 'datetime', 'boolean', 'select', 'multiselect', 'text']).toContain(field.type);
        expect(field.formula ?? null).toBeNull();
        expect(seen.has(zone.fieldKey)).toBe(false);
        seen.add(zone.fieldKey);
        expect(zone.rect.x).toBeGreaterThanOrEqual(marginMm - 0.01);
        expect(zone.rect.x + zone.rect.w).toBeLessThanOrEqual(w - marginMm + 0.01);
        expect(zone.rect.y + zone.rect.h).toBeLessThanOrEqual(h - marginMm + 0.01);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Photo synthetique d'une page marquee : seuls les reperes sont dessines (le reste de la page
// est blanc), deformation en perspective, eclairage inegal et bruit.

function photographMarkers(l: MarkedLayout, pageIndex: number, ppm: number): { image: GrayImage; truth: Homography } {
  const { widthMm: w, heightMm: h } = l.document.geometry;
  const markers = pageMarkers(l, l.document, l.document.pages[pageIndex]);
  const margin = 30;
  const pw = w * ppm;
  const ph = h * ppm;
  const truth = solveHomography(
    [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }],
    [{ x: margin + 0.04 * pw, y: margin }, { x: margin + pw, y: margin + 0.02 * ph }, { x: margin + 0.96 * pw, y: margin + ph }, { x: margin, y: margin + 0.97 * ph }],
  ) as Homography;
  const inverse = invertHomography(truth) as Homography;
  const width = Math.ceil(pw + 2 * margin);
  const height = Math.ceil(ph + 2 * margin);
  const data = new Uint8ClampedArray(width * height);
  let seed = 12345;
  const noise = () => { seed = (seed * 1103515245 + 12345) >>> 0; return ((seed >>> 16) % 9) - 4; };
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      let sum = 0;
      for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const q = applyHomography(inverse, { x: i + sx, y: j + sy });
        let value = q.x >= 0 && q.y >= 0 && q.x < w && q.y < h ? 235 : 70;
        for (const m of markers) {
          const u = (q.x - m.xMm) / (m.sizeMm / 6);
          const v = (q.y - m.yMm) / (m.sizeMm / 6);
          if (u >= 0 && v >= 0 && u < 6 && v < 6 && ARUCO_4X4_250[m.id][Math.floor(v) * 6 + Math.floor(u)] === '1') value = 25;
        }
        sum += value;
      }
      const light = 0.7 + 0.3 * (i / width);
      data[j * width + i] = Math.round((sum / 4) * light + noise());
    }
  }
  return { image: { width, height, data }, truth };
}

describe('photo d une feuille marquee', () => {
  test('retrouve la mise en page, la page et un recalage precis', () => {
    const layouts = candidateLayouts(source, LABELS);
    const target = layouts.find((l) => l.scope === 'both' && l.density === 'comfortable' && l.orientation === 'portrait' && l.locale === 'en')!;
    const pageIndex = target.document.pages.length > 1 ? 1 : 0;
    const { image, truth } = photographMarkers(target, pageIndex, 4);
    const located = locatePage(image, layouts);
    expect(located.ok).toBe(true);
    if (!located.ok) return;
    expect(located.layout).toBe(target);
    expect(located.pageIndex).toBe(pageIndex);
    expect(located.reprojectionMm).toBeLessThan(MAX_REPROJECTION_MM);
    // Le centre de la page tombe au meme endroit que la verite, a moins d'un millimetre.
    const center = { x: target.document.geometry.widthMm / 2, y: target.document.geometry.heightMm / 2 };
    const a = applyHomography(located.homography as unknown as Homography, center);
    const b = applyHomography(truth, center);
    expect(Math.hypot(a.x - b.x, a.y - b.y) / 4).toBeLessThan(1);
  }, 60_000);

  test('une photo sans repere est refusee', () => {
    const blank: GrayImage = { width: 400, height: 300, data: new Uint8ClampedArray(400 * 300).fill(220) };
    expect(locatePage(blank, candidateLayouts(source, LABELS))).toEqual({ ok: false, reason: 'no_markers' });
  });
});

describe('case « code patient »', () => {
  test('en haut a droite de chaque page, hors des reperes et des zones de reponse', () => {
    const marked = layout();
    expect(marked.document.pages.length).toBeGreaterThan(1);
    const rect = pageCodeRect(marked.document)!;
    const g = marked.document.geometry;
    expect(rect.x + rect.w).toBeCloseTo(g.marginMm + g.contentWidthMm);
    expect(rect.y).toBeGreaterThanOrEqual(g.marginMm);
    expect(rect.y + rect.h).toBeLessThanOrEqual(g.marginMm + g.headerMm);
    for (const page of marked.document.pages) {
      for (const m of pageMarkers(marked, marked.document, page)) {
        const apart = m.xMm + m.sizeMm <= rect.x || m.xMm >= rect.x + rect.w || m.yMm + m.sizeMm <= rect.y || m.yMm >= rect.y + rect.h;
        expect(apart).toBe(true);
      }
      for (const zone of readableZones(marked.document, page)) expect(zone.rect.y).toBeGreaterThanOrEqual(rect.y + rect.h);
    }
  });

  test('aucune case pour une page unique', () => {
    const marked = layout();
    expect(pageCodeRect({ ...marked.document, pages: marked.document.pages.slice(0, 1) })).toBeNull();
  });

  test('codes compares sans casse, espaces ni tirets', () => {
    expect(normalizePageCode(' a-12 ')).toBe('A12');
    expect(normalizePageCode('A 12')).toBe('A12');
    expect(normalizePageCode('')).toBeNull();
    expect(normalizePageCode(12)).toBeNull();
  });
});
