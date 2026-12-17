// PAP-5 — blocs repetables sur le formulaire papier vierge : nombre d'occurrences choisi a
// l'impression. Tests purs, sans navigateur : cles, ordre, pagination et bornes.

import { describe, expect, it } from 'vitest';
import { paperRepeatableCase } from '../test/fixtures/paperRepeatable';
import {
  MAX_PAPER_OCCURRENCES,
  buildPaperDocument,
  printedFieldKeys,
  type PaperCell,
  type PaperDocument,
  type PaperHeading,
  type PaperLayoutInput,
  type PaperRow,
} from './paperLayout';

const base = (extra: Partial<PaperLayoutInput> = {}): PaperLayoutInput => ({
  fields: paperRepeatableCase.fields,
  sections: paperRepeatableCase.sections,
  rules: paperRepeatableCase.rules,
  scope: 'both',
  ...extra,
});

const items = (document: PaperDocument) => document.pages.flatMap((page) => page.items);
const rows = (document: PaperDocument): PaperRow[] => items(document).filter((item): item is PaperRow => item.kind === 'row');
const cells = (document: PaperDocument): PaperCell[] => rows(document).flatMap((row) => row.cells);
const headings = (document: PaperDocument): PaperHeading[] => items(document).filter((item): item is PaperHeading => item.kind === 'heading');
const lesionKeys = paperRepeatableCase.fields.filter((field) => field.section === 'lesions').map((field) => field.fieldKey);
const inputKeys = new Set(paperRepeatableCase.fields.map((field) => field.fieldKey));
// Comme a la saisie, les blocs repetables appartiennent a la fiche patient : fiche et rencontre
// imprimees ensemble, ils suivent les variables patient, dans l'ordre declare des sections.
const repeatableKeys = new Set(['lesions', 'traitements']);
const expectedKeys = [
  ...paperRepeatableCase.fields.filter((field) => field.scope === 'patient' || repeatableKeys.has(field.section ?? '')),
  ...paperRepeatableCase.fields.filter((field) => field.scope === 'encounter' && !repeatableKeys.has(field.section ?? '')),
].map((field) => field.fieldKey);

/** Invariants de pagination communs a tous les reglages. */
function expectSoundPages(document: PaperDocument) {
  const capacity = document.geometry.contentHeightMm;
  for (const page of document.pages) {
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.usedMm).toBeLessThanOrEqual(capacity + 1e-6);
    // Aucun titre seul en bas de page.
    expect(page.items[page.items.length - 1].kind).toBe('row');
    // Une page ne s'ouvre jamais sur une rangee d'occurrence sans son titre.
    const first = page.items[0];
    if (first.kind === 'row') expect(first.occurrence).toBeNull();
  }
  // Un titre d'occurrence (repete ou non) est suivi, sur sa page, d'une rangee de la meme occurrence.
  for (const page of document.pages) page.items.forEach((item, index) => {
    if (item.kind !== 'heading' || item.level !== 'occurrence') return;
    const next = page.items[index + 1];
    expect(next?.kind).toBe('row');
    if (next?.kind === 'row') {
      expect(next.sectionKey).toBe(item.key);
      expect(next.occurrence).toBe(item.occurrence);
    }
  });
}

describe('PAP-5 — une occurrence par defaut', () => {
  it('imprime chaque bloc repetable avec une occurrence numerotee, sans changer les cles', () => {
    const document = buildPaperDocument(base());
    expect(document.repeatableGroups).toEqual([
      { sectionKey: 'lesions', label: 'Lésions observées', occurrences: 1 },
      { sectionKey: 'traitements', label: 'Traitements locaux', occurrences: 1 },
    ]);
    expect(document.fieldKeys).toEqual(expectedKeys);
    expect(printedFieldKeys(document)).toEqual(document.fieldKeys);
    const lesions = headings(document).filter((heading) => heading.key === 'lesions');
    expect(lesions.map((heading) => [heading.level, heading.occurrence, heading.occurrenceCount])).toEqual([
      ['block', null, 1],
      ['occurrence', 1, 1],
    ]);
    expect(document.warnings).toEqual([]);
    expectSoundPages(document);
  });

  it('marque le bloc sous condition comme conditionnel ET repetable', () => {
    const document = buildPaperDocument(base());
    const block = headings(document).find((heading) => heading.key === 'traitements' && heading.level === 'block');
    expect(block).toMatchObject({ repeatable: true, conditional: true, occurrenceCount: 1 });
  });

  it('retire un bloc repetable que le scenario masque, et le retire de la liste des reglages', () => {
    const document = buildPaperDocument(base({ scenario: { traitement_local: false }, occurrences: { traitements: 4 } }));
    expect(document.repeatableGroups.map((group) => group.sectionKey)).toEqual(['lesions']);
    const treatmentKeys = paperRepeatableCase.fields.filter((field) => field.section === 'traitements').map((field) => field.fieldKey);
    expect(cells(document).some((cell) => treatmentKeys.includes(cell.fieldKey))).toBe(false);
  });

  it('n’annonce aucun bloc repetable quand seule la fiche patient est imprimee', () => {
    const document = buildPaperDocument(base({ scope: 'patient' }));
    expect(document.repeatableGroups).toEqual([]);
    expect(headings(document).some((heading) => heading.level === 'occurrence')).toBe(false);
  });
});

describe('PAP-5 — plusieurs occurrences', () => {
  it('recopie les memes cellules, dans le meme ordre, sous des titres numerotes', () => {
    const document = buildPaperDocument(base({ occurrences: { lesions: 3 } }));
    const lesionCells = cells(document).filter((cell) => lesionKeys.includes(cell.fieldKey) && (cell.part === null || cell.part === 1));
    expect(lesionCells.map((cell) => [cell.occurrence, cell.fieldKey])).toEqual(
      [1, 2, 3].flatMap((occurrence) => lesionKeys.map((key) => [occurrence, key])),
    );
    // Aucune cle inventee, aucune colonne numerotee.
    for (const cell of cells(document)) expect(inputKeys.has(cell.fieldKey)).toBe(true);
    // Le modele continue de lister chaque variable une seule fois.
    expect(document.fieldKeys).toEqual(expectedKeys);
    expect(printedFieldKeys(document)).toEqual(document.fieldKeys);
    const titles = headings(document).filter((heading) => heading.key === 'lesions' && heading.level === 'occurrence' && !heading.continued);
    expect(titles.map((heading) => [heading.occurrence, heading.occurrenceCount])).toEqual([[1, 3], [2, 3], [3, 3]]);
    // Les autres blocs ne sont pas touches.
    expect(cells(document).filter((cell) => cell.fieldKey === 'traitement_produit').map((cell) => cell.occurrence)).toEqual([1]);
    expect(cells(document).filter((cell) => cell.fieldKey === 'motif').map((cell) => cell.occurrence)).toEqual([null]);
    expectSoundPages(document);
  });

  it('garde des occurrences de meme hauteur : une occurrence n’est pas compactee differemment', () => {
    const document = buildPaperDocument(base({ occurrences: { lesions: 2 } }));
    const heightOf = (occurrence: number) => rows(document)
      .filter((row) => row.sectionKey === 'lesions' && row.occurrence === occurrence)
      .map((row) => row.cells.map((cell) => [cell.fieldKey, cell.span, cell.heightMm]));
    expect(heightOf(2)).toEqual(heightOf(1));
  });

  it('est deterministe', () => {
    const input = base({ occurrences: { lesions: 7, traitements: 4 }, profile: { density: 'comfortable' } });
    expect(buildPaperDocument(input)).toEqual(buildPaperDocument(input));
  });
});

describe('PAP-5 — occurrence a cheval sur deux pages', () => {
  it.each([
    ['compact', 'portrait'],
    ['compact', 'landscape'],
    ['comfortable', 'portrait'],
    ['comfortable', 'landscape'],
  ] as const)('repete le titre de l’occurrence en haut de la page suivante (%s, %s)', (density, orientation) => {
    const document = buildPaperDocument(base({
      occurrences: { lesions: MAX_PAPER_OCCURRENCES, traitements: MAX_PAPER_OCCURRENCES },
      profile: { density, orientation },
    }));
    expect(document.pages.length).toBeGreaterThan(1);
    expectSoundPages(document);
    const continued = headings(document).filter((heading) => heading.continued);
    expect(continued.length).toBeGreaterThan(0);
    for (const heading of continued) {
      expect(heading).toMatchObject({ level: 'occurrence', topMm: 0 });
      const page = document.pages.find((candidate) => candidate.items[0] === heading);
      expect(page).toBeDefined();
      // La page precedente s'arrete au milieu de cette meme occurrence.
      const previous = document.pages[(page?.number ?? 1) - 2];
      const lastRow = previous.items[previous.items.length - 1] as PaperRow;
      expect([lastRow.sectionKey, lastRow.occurrence]).toEqual([heading.key, heading.occurrence]);
    }
  });

  it('coupe une grande zone de texte d’occurrence et reprend le titre avec la suite', () => {
    const document = buildPaperDocument(base({
      occurrences: { lesions: 4 },
      overrides: { fields: { lesion_description: { answerLines: 12 } } },
      profile: { density: 'comfortable' },
    }));
    expectSoundPages(document);
    const pieces = cells(document).filter((cell) => cell.fieldKey === 'lesion_description' && cell.part !== null && cell.part > 1);
    expect(pieces.length).toBeGreaterThan(0);
    for (const page of document.pages) {
      const firstRow = page.items.find((item): item is PaperRow => item.kind === 'row');
      const piece = firstRow?.cells.find((cell) => cell.fieldKey === 'lesion_description' && (cell.part ?? 0) > 1);
      if (!piece) continue;
      expect(page.items[0]).toMatchObject({ level: 'occurrence', continued: true, occurrence: piece.occurrence });
    }
    // Chaque occurrence garde ses douze lignes, reparties entre les morceaux.
    for (const occurrence of [1, 2, 3, 4]) {
      const lines = cells(document)
        .filter((cell) => cell.fieldKey === 'lesion_description' && cell.occurrence === occurrence)
        .reduce((sum, cell) => sum + cell.answerLines, 0);
      expect(lines).toBe(12);
    }
  });
});

describe('PAP-5 — bornes du reglage', () => {
  it.each([
    [0, 1],
    [-3, 1],
    [2.7, 2],
    [42, MAX_PAPER_OCCURRENCES],
    [Number.NaN, 1],
  ])('ramene %s occurrence(s) demandee(s) a %s, et le signale', (requested, used) => {
    const document = buildPaperDocument(base({ occurrences: { lesions: requested } }));
    expect(document.repeatableGroups[0]).toMatchObject({ sectionKey: 'lesions', occurrences: used });
    expect(document.warnings).toContainEqual({ code: 'occurrences_clamped', sectionKey: 'lesions', requested, used });
  });

  it('ignore un nombre demande pour un bloc qui n’est pas repetable', () => {
    const document = buildPaperDocument(base({ occurrences: { consultation: 5, inconnu: 3 } }));
    expect(cells(document).filter((cell) => cell.fieldKey === 'motif')).toHaveLength(1);
    expect(document.warnings).toEqual([]);
  });
});
