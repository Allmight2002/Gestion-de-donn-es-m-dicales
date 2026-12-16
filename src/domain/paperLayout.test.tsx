// PAP-1 — tests purs du modele de document papier, sans navigateur.
//
// Ils portent sur les trois cas de PAP-0 et sur des formulaires construits pour un seul
// comportement. Ils verifient les CLES et l'ORDRE de sortie, pas seulement le nombre de pages.

import { describe, expect, it } from 'vitest';
import type { FieldType, TemplateField, TemplateSection } from '../data/types';
import { PAPER_FORM_CASES, paperLargeCase, paperMediumCase, paperShortCase, type PaperFormCase } from '../test/fixtures/paperForms';
import {
  buildPaperDocument,
  paperGeometry,
  printedFieldKeys,
  DEFAULT_PAPER_PROFILE,
  type PaperCell,
  type PaperDocument,
  type PaperLayoutInput,
  type PaperRow,
} from './paperLayout';
import paperLayoutSource from './paperLayout.ts?raw';

function field(overrides: Partial<TemplateField> & Pick<TemplateField, 'fieldKey'>): TemplateField {
  return {
    id: `id-${overrides.fieldKey}`,
    label: overrides.fieldKey,
    scope: 'encounter',
    section: null,
    type: 'text',
    unit: null,
    allowedValues: null,
    required: false,
    minValue: null,
    maxValue: null,
    allowMissingCodes: false,
    displayOrder: 0,
    ...overrides,
  };
}

const fromCase = (entry: PaperFormCase, extra: Partial<PaperLayoutInput> = {}): PaperLayoutInput => ({
  fields: entry.fields,
  sections: entry.sections,
  rules: entry.rules,
  commonLayout: entry.version.commonLayout ?? null,
  scope: 'both',
  ...extra,
});

const rows = (document: PaperDocument): PaperRow[] =>
  document.pages.flatMap((page) => page.items.filter((item): item is PaperRow => item.kind === 'row'));
const cells = (document: PaperDocument): PaperCell[] => rows(document).flatMap((row) => row.cells);
const cellOf = (document: PaperDocument, key: string) => cells(document).find((cell) => cell.fieldKey === key);
const pageOf = (document: PaperDocument, key: string) =>
  document.pages.find((page) => page.items.some((item) => item.kind === 'row' && item.cells.some((cell) => cell.fieldKey === key)))?.number;

describe('PAP-1 — presence et ordre sur les trois cas de PAP-0', () => {
  it.each(PAPER_FORM_CASES.flatMap((entry) => (['compact', 'comfortable'] as const).map((density) => [entry.key, density, entry] as const)))(
    'imprime chaque variable du cas %s une seule fois (%s)',
    (_key, density, entry) => {
      const document = buildPaperDocument(fromCase(entry, { profile: { density } }));
      const printed = printedFieldKeys(document);
      expect(new Set(printed).size).toBe(printed.length);
      expect([...printed].sort()).toEqual(entry.fields.map((f) => f.fieldKey).sort());
      // L'ordre des pages est exactement l'ordre de construction.
      expect(printed).toEqual(document.fieldKeys);
    },
  );

  it('suit l’ordre du cas court : portee patient, puis blocs racines, puis sous-sections', () => {
    const document = buildPaperDocument(fromCase(paperShortCase));
    expect(document.fieldKeys).toEqual([
      'numero_dossier',
      'date_consultation', 'type_consultation', 'motif', 'adresse_par',
      'douleur_presente', 'douleur_cote', 'douleur_intensite', 'examen_general', 'conclusion', 'suivi_prevu', 'date_prochain_rdv',
      'poids', 'taille', 'tension_systolique', 'tension_diastolique', 'temperature', 'imc',
    ]);
    const headings = document.pages.flatMap((page) => page.items)
      .filter((item) => item.kind === 'heading')
      .map((item) => `${item.level}:${item.key}`);
    expect(headings).toEqual(['scope:patient', 'common:__common__', 'scope:encounter', 'block:contexte', 'block:examen', 'subsection:constantes']);
  });

  it('place les rubriques communes du cas moyen avant les blocs racines, selon leur ancre', () => {
    const document = buildPaperDocument(fromCase(paperMediumCase, { scope: 'patient' }));
    expect(document.fieldKeys.slice(0, 5)).toEqual(['code_inclusion', 'date_inclusion', 'diagnostics', 'diagnostics_autre', 'centre']);
    const levels = document.pages[0].items.filter((item) => item.kind === 'heading').map((item) => item.level);
    expect(levels).toContain('common');
  });

  it('imprime la valeur proposee juste apres sa source, avec son rattachement', () => {
    const document = buildPaperDocument(fromCase(paperMediumCase, { scope: 'patient' }));
    const order = document.fieldKeys;
    expect(order.indexOf('diagnostics_autre')).toBe(order.indexOf('diagnostics') + 1);
    expect(cellOf(document, 'diagnostics_autre')?.companionOf).toBe('diagnostics');
  });

  it('respecte les plafonds de pages de PAP-0 en profil compact (estimation du modele)', () => {
    // 2, 6 et 13 pages a contenu complet (docs/pap-0-baseline-formulaire-papier.md §5.1).
    // C'est une estimation : le PDF Chromium de PAP-2 reste la preuve imprimee.
    const ceilings = { court: 2, moyen: 6, volumineux: 13 } as const;
    for (const entry of PAPER_FORM_CASES) {
      expect(buildPaperDocument(fromCase(entry)).pages.length, entry.key).toBeLessThanOrEqual(ceilings[entry.key]);
    }
  });

  it('demande plus de place en profil confortable, sans retirer de variable', () => {
    const compact = buildPaperDocument(fromCase(paperLargeCase));
    const comfortable = buildPaperDocument(fromCase(paperLargeCase, { profile: { density: 'comfortable' } }));
    expect(comfortable.pages.length).toBeGreaterThan(compact.pages.length);
    expect(comfortable.fieldKeys).toEqual(compact.fieldKeys);
  });
});

describe('PAP-1 — determinisme et purete', () => {
  it('produit exactement le meme document pour les memes entrees', () => {
    for (const entry of PAPER_FORM_CASES) {
      expect(buildPaperDocument(fromCase(entry))).toEqual(buildPaperDocument(fromCase(entry)));
    }
  });

  it('ne modifie pas la version recue', () => {
    const before = JSON.stringify([paperMediumCase.fields, paperMediumCase.sections, paperMediumCase.rules, paperMediumCase.version]);
    buildPaperDocument(fromCase(paperMediumCase, { overrides: { fields: { diagnostics: { width: 'half' } } } }));
    expect(JSON.stringify([paperMediumCase.fields, paperMediumCase.sections, paperMediumCase.rules, paperMediumCase.version])).toBe(before);
  });

  it('n’importe ni acces aux donnees, ni terminologie, ni horloge', () => {
    const imports = [...paperLayoutSource.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
    expect(imports.sort()).toEqual([
      '../data/types', './fieldOptions', './proposalField', './templateRules', './templateSections', './validation',
    ]);
    expect(paperLayoutSource).toMatch(/import type \{[^}]*\} from '\.\.\/data\/types'/);
    expect(paperLayoutSource).not.toMatch(/supabase|Date\.now|new Date|Math\.random/);
  });
});

describe('PAP-1 — grille de 12 unites et presentation par type', () => {
  it('place chaque rangee dans les 12 unites, sans cellule sous le tiers de ligne', () => {
    for (const entry of PAPER_FORM_CASES) for (const density of ['compact', 'comfortable'] as const) {
      for (const row of rows(buildPaperDocument(fromCase(entry, { profile: { density } })))) {
        let next = 0;
        for (const cell of row.cells) {
          expect([4, 6, 12]).toContain(cell.span);
          expect(cell.startUnit).toBe(next);
          next += cell.span;
        }
        expect(next).toBeLessThanOrEqual(12);
      }
    }
  });

  it('donne a chaque type connu une presentation non vide', () => {
    const types: FieldType[] = ['number', 'integer', 'text', 'date', 'datetime', 'boolean', 'select', 'multiselect', 'time', 'terminology'];
    const fields = types.map((type, index) => field({
      fieldKey: `v_${type}`, type, displayOrder: index,
      allowedOptions: type === 'select' || type === 'multiselect'
        ? [{ value_key: 'a', label: 'Option A', is_active: true }, { value_key: 'b', label: 'Option B', is_active: false }]
        : null,
    }));
    fields.push(field({ fieldKey: 'v_formula', type: 'number', formula: 'v_number / v_integer', displayOrder: 99 }));
    const document = buildPaperDocument({ fields, scope: 'encounter' });
    const by = (key: string) => cellOf(document, key)!;
    expect(by('v_number').presentation).toBe('short_entry');
    expect(by('v_date').presentation).toBe('short_entry');
    expect(by('v_time').presentation).toBe('short_entry');
    expect(by('v_boolean').presentation).toBe('yes_no');
    expect(by('v_boolean').optionColumns).toBe(2);
    expect(by('v_select').presentation).toBe('choices');
    // Seules les options actives sont imprimees, avec leur libelle.
    expect(by('v_select').options).toEqual([{ valueKey: 'a', label: 'Option A' }]);
    expect(by('v_terminology').presentation).toBe('terminology');
    expect(by('v_terminology').answerLines).toBeGreaterThanOrEqual(1);
    expect(by('v_text').presentation).toBe('writing_lines');
    expect(by('v_text').answerLines).toBe(1);
    expect(by('v_formula').presentation).toBe('calculated');
    for (const cell of cells(document)) expect(cell.heightMm).toBeGreaterThan(0);
  });

  it('regroupe des mesures courtes sur une meme ligne, sans reordonner', () => {
    const document = buildPaperDocument(fromCase(paperShortCase, { scope: 'encounter' }));
    const constantes = rows(document).filter((row) => row.sectionKey === 'constantes');
    expect(constantes[0].cells.map((cell) => cell.fieldKey)).toEqual(['poids', 'taille', 'tension_systolique']);
    expect(constantes.flatMap((row) => row.cells.map((cell) => cell.fieldKey)))
      .toEqual(['poids', 'taille', 'tension_systolique', 'tension_diastolique', 'temperature', 'imc']);
  });

  it('imprime les raisons de valeur manquante proposees par la variable', () => {
    const document = buildPaperDocument(fromCase(paperMediumCase, { scope: 'encounter' }));
    expect(cellOf(document, 'pertes_sanguines')?.missingReasons).toEqual(['non_documente']);
    expect(cellOf(document, 'pertes_sanguines')?.span).toBeGreaterThanOrEqual(6);
  });

  it('met en pleine largeur une consigne longue, seule sur sa ligne', () => {
    const document = buildPaperDocument(fromCase(paperMediumCase, { scope: 'encounter' }));
    const row = rows(document).find((candidate) => candidate.cells.some((cell) => cell.fieldKey === 'compte_rendu_operatoire'))!;
    expect(row.cells).toHaveLength(1);
    expect(row.cells[0].span).toBe(12);
    expect(row.cells[0].description).toMatch(/Description libre/);
  });

  it('masque les consignes quand le profil le demande, sans retirer la question', () => {
    const document = buildPaperDocument(fromCase(paperMediumCase, { profile: { showDescriptions: 'none' } }));
    expect(cells(document).every((cell) => cell.description === null)).toBe(true);
    expect(printedFieldKeys(document)).toHaveLength(paperMediumCase.fields.length);
  });

  it('applique les lignes de texte du profil et la surcharge bornee a 12', () => {
    const fields = [field({ fieldKey: 'note' }), field({ fieldKey: 'resume', displayOrder: 1 })];
    expect(cellOf(buildPaperDocument({ fields, scope: 'encounter' }), 'note')?.answerLines).toBe(1);
    expect(cellOf(buildPaperDocument({ fields, scope: 'encounter', profile: { density: 'comfortable' } }), 'note')?.answerLines).toBe(2);
    const overridden = buildPaperDocument({ fields, scope: 'encounter', overrides: { fields: { note: { answerLines: 20 }, resume: { answerLines: 0 } } } });
    expect(cellOf(overridden, 'note')?.answerLines).toBe(12);
    expect(cellOf(overridden, 'resume')?.answerLines).toBe(0);
    expect(overridden.warnings).toContainEqual({ code: 'answer_lines_clamped', fieldKey: 'note', requested: 20, used: 12 });
  });

  it('ramene un tiers de ligne a une demi-largeur quand le contenu n’y tient pas', () => {
    const fields = [field({
      fieldKey: 'liste', type: 'select',
      allowedOptions: ['Première option longue', 'Deuxième option longue', 'Troisième option longue', 'Quatrième option longue']
        .map((label, index) => ({ value_key: `o${index}`, label, is_active: true })),
    })];
    const document = buildPaperDocument({ fields, scope: 'encounter', overrides: { fields: { liste: { width: 'third' } } } });
    expect(cellOf(document, 'liste')?.span).toBe(6);
    expect(document.warnings).toContainEqual({ code: 'width_adjusted', fieldKey: 'liste', requested: 'third', span: 6 });
  });

  it('ne change ni les cles ni l’ordre quand une largeur est surchargee', () => {
    const base = buildPaperDocument(fromCase(paperMediumCase));
    const forced = buildPaperDocument(fromCase(paperMediumCase, { overrides: { fields: { poids_admission: { width: 'full' }, provenance: { width: 'third' } } } }));
    expect(forced.fieldKeys).toEqual(base.fieldKeys);
    expect(cellOf(forced, 'poids_admission')?.span).toBe(12);
  });
});

describe('PAP-1 — conditions sur un formulaire vierge', () => {
  it('garde en mode generique une question conditionnelle, avec sa mention', () => {
    const document = buildPaperDocument(fromCase(paperShortCase));
    expect(cellOf(document, 'date_prochain_rdv')?.conditions).toEqual(['rule']);
  });

  it('retire seulement ce qu’un scenario papier resout entierement', () => {
    const hidden = buildPaperDocument(fromCase(paperShortCase, { scenario: { suivi_prevu: false } }));
    expect(hidden.fieldKeys).not.toContain('date_prochain_rdv');
    expect(hidden.fieldKeys).toHaveLength(paperShortCase.fields.length - 1);
    const shown = buildPaperDocument(fromCase(paperShortCase, { scenario: { suivi_prevu: true } }));
    expect(cellOf(shown, 'date_prochain_rdv')?.conditions).toEqual([]);
  });

  it('retire en cascade la cible d’une variable pilote retiree par le scenario', () => {
    const fields = [
      field({ fieldKey: 'a', type: 'boolean' }),
      field({ fieldKey: 'b', type: 'boolean', displayOrder: 1 }),
      field({ fieldKey: 'c', displayOrder: 2 }),
    ];
    const rules = [
      { rule: { if: { field: 'a', operator: 'equals', value: true }, then: { field: 'b', operator: 'visible' } } },
      { rule: { if: { field: 'b', operator: 'equals', value: true }, then: { field: 'c', operator: 'visible' } } },
    ];
    expect(buildPaperDocument({ fields, rules, scope: 'encounter', scenario: { a: false } }).fieldKeys).toEqual(['a']);
    expect(buildPaperDocument({ fields, rules, scope: 'encounter' }).fieldKeys).toEqual(['a', 'b', 'c']);
  });

  it('garde un bloc conditionnel avec la mention sur son titre', () => {
    const document = buildPaperDocument(fromCase(paperMediumCase));
    const heading = document.pages.flatMap((page) => page.items).find((item) => item.kind === 'heading' && item.key === 'biologie');
    expect(heading).toMatchObject({ level: 'block', conditional: true });
    expect(cellOf(document, 'hemoglobine_preop')?.conditions).toEqual(['block_rule']);
  });

  it('filtre par type de rencontre, ou signale la restriction quand tous les types sont imprimes', () => {
    const fields = [
      field({ fieldKey: 'commun' }),
      field({ fieldKey: 'urgence_seulement', encounterTypes: ['urgence'], displayOrder: 1 }),
    ];
    expect(buildPaperDocument({ fields, scope: 'encounter', encounterType: 'suivi' }).fieldKeys).toEqual(['commun']);
    expect(cellOf(buildPaperDocument({ fields, scope: 'encounter', encounterType: 'urgence' }), 'urgence_seulement')?.conditions).toEqual([]);
    expect(cellOf(buildPaperDocument({ fields, scope: 'encounter' }), 'urgence_seulement')?.conditions).toEqual(['encounter_type']);
  });
});

describe('PAP-1 — sections, zone de secours et blocs repetables', () => {
  const sections: TemplateSection[] = [
    { id: 's1', sectionKey: 'bloc', label: 'Bloc', displayOrder: 0, parentSectionKey: null },
    { id: 's2', sectionKey: 'sous', label: 'Sous-section', displayOrder: 1, parentSectionKey: 'bloc' },
    { id: 's3', sectionKey: 'lesions', label: 'Lésions', displayOrder: 2, parentSectionKey: null, isRepeatable: true },
  ];

  it('imprime les variables de section inconnue dans une zone de secours, en dernier', () => {
    const fields = [
      field({ fieldKey: 'perdue', section: 'section_supprimee', sectionLabel: 'Ancienne section', displayOrder: 0 }),
      field({ fieldKey: 'vide', section: '', displayOrder: 1 }),
      field({ fieldKey: 'rangee', section: 'bloc', displayOrder: 2 }),
    ];
    const document = buildPaperDocument({ fields, sections, scope: 'encounter' });
    expect(document.fieldKeys[0]).toBe('rangee');
    expect(document.fieldKeys.slice(1).sort()).toEqual(['perdue', 'vide']);
    const levels = document.pages[0].items.filter((item) => item.kind === 'heading').map((item) => [item.key, item.level]);
    expect(levels).toEqual([['bloc', 'block'], ['section_supprimee', 'fallback'], ['other', 'fallback']]);
  });

  it('garde le titre d’un parent pour porter ses sous-sections, et omet les sections vides', () => {
    const fields = [field({ fieldKey: 'enfant', section: 'sous', parentSectionKey: 'bloc' })];
    const document = buildPaperDocument({ fields, sections, scope: 'encounter' });
    const headings = document.pages[0].items.filter((item) => item.kind === 'heading').map((item) => item.key);
    expect(headings).toEqual(['bloc', 'sous']);
  });

  it('imprime une seule occurrence modele d’un bloc repetable, signalee comme telle', () => {
    const fields = [
      field({ fieldKey: 'siege', section: 'lesions' }),
      field({ fieldKey: 'taille_lesion', section: 'lesions', type: 'number', unit: 'mm', displayOrder: 1 }),
    ];
    const document = buildPaperDocument({ fields, sections, scope: 'encounter' });
    expect(document.fieldKeys).toEqual(['siege', 'taille_lesion']);
    expect(document.pages[0].items[0]).toMatchObject({ kind: 'heading', key: 'lesions', repeatable: true });
  });
});

describe('PAP-1 — pagination', () => {
  const geometry = paperGeometry(DEFAULT_PAPER_PROFILE);

  it('decrit l’A4 portrait par defaut, et le paysage sur demande', () => {
    expect(geometry).toMatchObject({ orientation: 'portrait', widthMm: 210, heightMm: 297, contentWidthMm: 190 });
    expect(geometry.contentHeightMm).toBe(297 - 20 - geometry.headerMm - geometry.footerMm);
    const landscape = paperGeometry({ ...DEFAULT_PAPER_PROFILE, orientation: 'landscape', marginMm: 12 });
    expect(landscape).toMatchObject({ orientation: 'landscape', widthMm: 297, heightMm: 210, contentWidthMm: 273 });
  });

  it.each(PAPER_FORM_CASES.map((entry) => [entry.key, entry] as const))(
    'ne coupe aucune rangee, ne laisse aucun titre seul et ne cree aucune page vide (%s)',
    (_key, entry) => {
      for (const density of ['compact', 'comfortable'] as const) {
        const document = buildPaperDocument(fromCase(entry, { profile: { density } }));
        expect(document.warnings.filter((warning) => warning.code === 'oversized')).toEqual([]);
        document.pages.forEach((page, index) => {
          expect(page.number).toBe(index + 1);
          expect(page.items.length).toBeGreaterThan(0);
          expect(page.items.at(-1)?.kind).toBe('row');
          for (const item of page.items) expect(item.topMm + item.heightMm).toBeLessThanOrEqual(document.geometry.contentHeightMm + 0.05);
          // Les positions ne se chevauchent pas.
          for (let i = 1; i < page.items.length; i += 1) {
            const previous = page.items[i - 1];
            expect(page.items[i].topMm).toBeGreaterThanOrEqual(previous.topMm + previous.heightMm - 0.05);
          }
        });
      }
    },
  );

  it('commence la portee rencontre sur une page neuve, sauf demande contraire', () => {
    const separate = buildPaperDocument(fromCase(paperShortCase));
    expect(pageOf(separate, 'date_consultation')).toBe(pageOf(separate, 'numero_dossier')! + 1);
    const joined = buildPaperDocument(fromCase(paperShortCase, { profile: { encounterOnNewPage: false } }));
    expect(pageOf(joined, 'date_consultation')).toBe(pageOf(joined, 'numero_dossier'));
  });

  it('utilise l’espace restant pour le bloc suivant plutot que de le repousser entier', () => {
    const document = buildPaperDocument(fromCase(paperLargeCase));
    // Hors derniere page de chaque portee, les pages sont bien remplies.
    const full = document.pages.slice(0, -1).filter((page) => page.usedMm / document.geometry.contentHeightMm >= 0.75);
    expect(full.length).toBeGreaterThanOrEqual(document.pages.length - 3);
  });

  it('applique un saut de page demande sur une section ou une variable, sans page vide', () => {
    const fields = Array.from({ length: 6 }, (_, index) => field({
      fieldKey: `f${index}`, section: index < 3 ? 'bloc' : 'sous', parentSectionKey: index < 3 ? null : 'bloc', displayOrder: index,
    }));
    const sections: TemplateSection[] = [
      { id: 's1', sectionKey: 'bloc', label: 'Bloc', displayOrder: 0, parentSectionKey: null },
      { id: 's2', sectionKey: 'sous', label: 'Sous', displayOrder: 1, parentSectionKey: 'bloc' },
    ];
    const bySection = buildPaperDocument({ fields, sections, scope: 'encounter', overrides: { sections: { sous: { breakBefore: true }, bloc: { breakBefore: true } } } });
    expect(bySection.pages).toHaveLength(2);
    expect(bySection.pages[1].items[0]).toMatchObject({ kind: 'heading', key: 'sous' });
    const byField = buildPaperDocument({ fields, sections, scope: 'encounter', overrides: { fields: { f1: { breakBefore: true } } } });
    expect(pageOf(byField, 'f0')).toBe(1);
    expect(pageOf(byField, 'f1')).toBe(2);
  });

  it('fractionne une grande zone de texte entre deux lignes d’ecriture, avec sa suite', () => {
    // On fait varier le contenu qui precede pour que la zone tombe a toutes les hauteurs de page.
    let splitSeen = 0;
    for (let count = 1; count <= 16; count += 1) {
      const filler = Array.from({ length: count }, (_, index) => field({ fieldKey: `rempli_${index}`, displayOrder: index, description: 'x'.repeat(100) }));
      const fields = [...filler, field({ fieldKey: 'observation', displayOrder: 50 })];
      const document = buildPaperDocument({ fields, scope: 'encounter', overrides: { fields: { observation: { answerLines: 12 } } } });
      const parts = cells(document).filter((cell) => cell.fieldKey === 'observation');
      expect(printedFieldKeys(document).filter((key) => key === 'observation')).toHaveLength(1);
      expect(parts.reduce((sum, cell) => sum + cell.answerLines, 0)).toBe(12);
      expect(document.warnings).toEqual([]);
      if (parts.length === 1) {
        expect(parts[0].part).toBeNull();
        continue;
      }
      splitSeen += 1;
      expect(parts.map((cell) => cell.part)).toEqual(parts.map((_, index) => index + 1));
      for (const cell of parts) expect(cell.answerLines).toBeGreaterThanOrEqual(2);
      // La suite est en haut de la page suivante, sans consigne repetee.
      const pages = document.pages.filter((page) => page.items.some((item) => item.kind === 'row' && item.cells[0].fieldKey === 'observation'));
      expect(pages.map((page) => page.number)).toEqual(pages.map((_, index) => pages[0].number + index));
      expect(pages[1].items[0]).toMatchObject({ kind: 'row', topMm: 0 });
      expect(parts.slice(1).every((cell) => cell.description === null)).toBe(true);
    }
    expect(splitSeen).toBeGreaterThan(0);
  });

  it('signale un element plus haut qu’une page, sans le tronquer ni le perdre', () => {
    const allowedOptions = Array.from({ length: 400 }, (_, index) => ({ value_key: `o${index}`, label: `Option numéro ${index}`, is_active: true }));
    const document = buildPaperDocument({ fields: [field({ fieldKey: 'avant' }), field({ fieldKey: 'enorme', type: 'select', allowedOptions, displayOrder: 1 })], scope: 'encounter' });
    expect(document.warnings).toContainEqual({ code: 'oversized', fieldKey: 'enorme' });
    expect(cellOf(document, 'enorme')?.options).toHaveLength(400);
    expect(pageOf(document, 'enorme')).toBe(2);
  });
});
