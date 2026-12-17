// Lisibilite du formulaire papier : conditions en clair, unites traduites, choix unique ou
// multiple, raisons de valeur manquante a part, listes courtes a la suite, controles alignes.
// Tests purs du modele, sans navigateur ; donnees fictives.

import { describe, expect, it } from 'vitest';
import type { TemplateField, TemplateSection } from '../data/types';
import { buildPaperDocument, defaultPaperConditionText, type PaperCell, type PaperDocument, type PaperLayoutInput } from './paperLayout';

function field(overrides: Partial<TemplateField> & Pick<TemplateField, 'fieldKey'>): TemplateField {
  return {
    id: `id-${overrides.fieldKey}`,
    label: overrides.fieldKey,
    scope: 'encounter',
    section: 'bloc',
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

const sections: TemplateSection[] = [{ id: 's-bloc', sectionKey: 'bloc', label: 'Bloc', displayOrder: 1 }];
/** Liste a choix dans la forme portee par la base : options avec libelle, et leurs cles. */
const choices = (...labels: string[]): Pick<TemplateField, 'allowedOptions' | 'allowedValues'> => ({
  allowedOptions: labels.map((label, index) => ({ valueKey: `o${index + 1}`, label, isActive: true })),
  allowedValues: labels.map((_label, index) => `o${index + 1}`),
});

const build = (fields: TemplateField[], extra: Partial<PaperLayoutInput> = {}): PaperDocument =>
  buildPaperDocument({ fields, sections, scope: 'both', labels: { yes: 'Oui', no: 'Non' }, ...extra });
const cellOf = (document: PaperDocument, key: string): PaperCell => {
  const found = document.pages.flatMap((page) => page.items)
    .flatMap((item) => (item.kind === 'row' ? item.cells : []))
    .find((cell) => cell.fieldKey === key);
  if (!found) throw new Error(`cellule absente : ${key}`);
  return found;
};

describe('Papier — conditions en clair', () => {
  it('nomme la question pilote et les reponses qui ouvrent la question', () => {
    const document = build([
      field({ fieldKey: 'evolution', label: 'Évolution', type: 'select', ...choices('Vivant', 'Décès', 'Transféré'), displayOrder: 1 }),
      field({ fieldKey: 'date_sortie', label: 'Date de sortie', type: 'date', displayOrder: 2 }),
    ], {
      rules: [{ rule: { if: { field: 'evolution', operator: 'in', value: ['o1', 'o3'] }, then: { field: 'date_sortie', operator: 'visible' } } }],
    });
    expect(cellOf(document, 'date_sortie').conditionNote).toBe('Si « Évolution » : Vivant ou Transféré');
  });

  it('dit Oui ou Non pour une question pilote oui/non', () => {
    const document = build([
      field({ fieldKey: 'douleur', label: 'Douleur', type: 'boolean', displayOrder: 1 }),
      field({ fieldKey: 'intensite', label: 'Intensité', type: 'integer', displayOrder: 2 }),
    ], {
      rules: [{ rule: { if: { field: 'douleur', operator: 'equals', value: true }, then: { field: 'intensite', operator: 'visible' } } }],
    });
    expect(cellOf(document, 'intensite').conditionNote).toBe('Si « Douleur » : Oui');
  });

  it('decrit les comparaisons et le bloc conditionnel par defaut', () => {
    expect(defaultPaperConditionText([{ fieldKey: 'age', label: 'Âge', operator: 'greater_than', values: ['18'] }], 'field'))
      .toBe('Si « Âge » > 18');
    expect(defaultPaperConditionText([{ fieldKey: 'x', label: 'X', operator: 'equals', values: ['A'] }], 'block'))
      .toBe('Bloc à remplir si « X » : A');
  });
});

describe('Papier — controles', () => {
  it('affiche l’unite traduite sans changer l’unite enregistree', () => {
    const duree = field({ fieldKey: 'duree', label: 'Durée', type: 'integer', unit: 'days' });
    const document = build([duree], { labels: { yes: 'Oui', no: 'Non', unit: (f) => (f.unit === 'days' ? 'jours' : f.unit) } });
    expect(cellOf(document, 'duree').unit).toBe('jours');
    expect(duree.unit).toBe('days');
  });

  it('distingue choix unique et choix multiple', () => {
    const document = build([
      field({ fieldKey: 'sexe', label: 'Sexe', type: 'select', ...choices('Masculin', 'Féminin'), displayOrder: 1 }),
      field({ fieldKey: 'atcd', label: 'Antécédents', type: 'multiselect', ...choices('HTA', 'Diabète'), displayOrder: 2 }),
    ]);
    expect(cellOf(document, 'sexe').multiple).toBe(false);
    expect(cellOf(document, 'atcd').multiple).toBe(true);
  });

  it('met les options courtes a la suite et lit une longue liste colonne par colonne', () => {
    const document = build([
      field({ fieldKey: 'niveau', label: 'Niveau', type: 'select', ...choices('Faible', 'Moyen', 'Élevé'), displayOrder: 1 }),
      field({
        fieldKey: 'classes', label: 'Classes', type: 'multiselect', displayOrder: 2,
        ...choices(...Array.from({ length: 14 }, (_, index) => `Classe thérapeutique numéro ${index + 1}`)),
      }),
    ]);
    expect(cellOf(document, 'niveau').optionFlow).toBe('flow');
    const classes = cellOf(document, 'classes');
    expect(classes.optionFlow).toBe('columns');
    expect(classes.optionColumns).toBeGreaterThan(1);
    // Une longue liste n'est plus empilee sur 14 lignes.
    expect(classes.optionRowLines.length).toBeLessThan(14);
  });

  it('separe les raisons de valeur manquante des options', () => {
    const document = build([
      field({ fieldKey: 'atcd', label: 'Antécédents', type: 'multiselect', ...choices('HTA', 'Diabète'), allowMissingCodes: true }),
    ], { labels: { yes: 'Oui', no: 'Non', missingReason: (code) => code } });
    const cell = cellOf(document, 'atcd');
    expect(cell.options.map((option) => option.label)).toEqual(['HTA', 'Diabète']);
    expect(cell.missingReasons.length).toBeGreaterThan(0);
    expect(cell.reasonLines).toBeGreaterThan(0);
  });

  it('aligne les controles d’une rangee quand les mentions different', () => {
    const document = build([
      field({ fieldKey: 'evolution', label: 'Évolution', type: 'select', ...choices('Vivant', 'Décès', 'Transféré vers une autre structure de soins'), displayOrder: 1 }),
      field({ fieldKey: 'date_sortie', label: 'Date de sortie', type: 'date', displayOrder: 2 }),
      field({ fieldKey: 'heure_sortie', label: 'Heure de sortie', type: 'text', displayOrder: 3 }),
    ], {
      rules: [{ rule: { if: { field: 'evolution', operator: 'in', value: ['o1', 'o3'] }, then: { field: 'date_sortie', operator: 'visible' } } }],
    });
    const date = cellOf(document, 'date_sortie');
    const heure = cellOf(document, 'heure_sortie');
    const row = document.pages.flatMap((page) => page.items).find((item) => item.kind === 'row' && item.cells.includes(date));
    expect(row?.kind === 'row' && row.cells.includes(heure)).toBe(true);
    // Celle sans mention recoit l'espace qui aligne son controle sur l'autre.
    expect(heure.alignMm).toBeGreaterThan(0);
    expect(date.alignMm).toBe(0);
  });
});

describe('Papier — place des blocs repetables', () => {
  it('imprime un bloc repetable a son rang parmi les blocs de la fiche, pas sous la rencontre', () => {
    const order: TemplateSection[] = [
      { id: 's1', sectionKey: 'cliniques', label: 'Données cliniques', displayOrder: 0 },
      { id: 's2', sectionKey: 'lesion', label: 'Lésion', displayOrder: 1, isRepeatable: true },
      { id: 's3', sectionKey: 'evolution', label: 'Évolution', displayOrder: 2 },
    ];
    const document = buildPaperDocument({
      sections: order,
      scope: 'both',
      fields: [
        field({ fieldKey: 'examen', scope: 'patient', section: 'cliniques', displayOrder: 1 }),
        field({ fieldKey: 'lesion_siege', scope: 'encounter', section: 'lesion', displayOrder: 2 }),
        field({ fieldKey: 'sortie', scope: 'patient', section: 'evolution', displayOrder: 3 }),
        field({ fieldKey: 'motif_visite', scope: 'encounter', section: null, displayOrder: 4 }),
      ],
    });
    expect(document.fieldKeys).toEqual(['examen', 'lesion_siege', 'sortie', 'motif_visite']);
    const headings = document.pages.flatMap((page) => page.items)
      .filter((item) => item.kind === 'heading' && item.level !== 'occurrence')
      .map((item) => (item.kind === 'heading' ? `${item.level}:${item.key}` : ''));
    expect(headings.indexOf('block:lesion')).toBeLessThan(headings.indexOf('scope:encounter'));
    expect(headings.indexOf('block:lesion')).toBeGreaterThan(headings.indexOf('block:cliniques'));
    expect(headings.indexOf('block:lesion')).toBeLessThan(headings.indexOf('block:evolution'));
  });
});
