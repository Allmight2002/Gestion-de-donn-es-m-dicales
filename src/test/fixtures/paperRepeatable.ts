// PAP-5 — cas fictif « blocs repetables » du formulaire papier.
//
// Les trois cas de la campagne (PAP-0, `paperForms.ts`) n'ont aucun bloc repetable : on ne les
// modifie pas, sinon la baseline PAP-0 ne serait plus comparable. Ce cas a part exerce ce que
// PAP-5 ajoute : un bloc repetable ordinaire, un bloc repetable sous condition, et assez de
// variables pour qu'une occurrence franchisse une page quand on en demande plusieurs.
//
// Donnees ENTIEREMENT FICTIVES. Les blocs repetables sont des racines de portee rencontre, comme
// l'exige le contrat L66 (aucune sous-section dans un bloc repetable).

import type { TemplateField, TemplateSection, TemplateVersion, ValidationRule } from '../../data/types';

export interface PaperRepeatableCase {
  key: 'repetable';
  label: string;
  intent: string;
  version: TemplateVersion;
  fields: TemplateField[];
  sections: TemplateSection[];
  rules: ValidationRule[];
}

const sections: TemplateSection[] = [
  { id: 'rep-section-consultation', sectionKey: 'consultation', label: 'Consultation', displayOrder: 0, parentSectionKey: null },
  { id: 'rep-section-lesions', sectionKey: 'lesions', label: 'Lésions observées', displayOrder: 1, parentSectionKey: null, isRepeatable: true },
  { id: 'rep-section-traitements', sectionKey: 'traitements', label: 'Traitements locaux', displayOrder: 2, parentSectionKey: null, isRepeatable: true },
  { id: 'rep-section-conclusion', sectionKey: 'conclusion', label: 'Conclusion', displayOrder: 3, parentSectionKey: null },
];
const labelOf = new Map(sections.map((section) => [section.sectionKey, section.label]));

let order = 0;
function field(overrides: Partial<TemplateField> & Pick<TemplateField, 'fieldKey' | 'label'>, sectionKey: string | null): TemplateField {
  order += 1;
  return {
    id: `rep-f-${String(order).padStart(2, '0')}`,
    scope: 'encounter',
    type: 'text',
    unit: null,
    allowedValues: null,
    required: false,
    minValue: null,
    maxValue: null,
    allowMissingCodes: false,
    displayOrder: order,
    section: sectionKey,
    sectionLabel: sectionKey ? labelOf.get(sectionKey) ?? null : null,
    parentSectionKey: null,
    parentSectionLabel: null,
    ...overrides,
  };
}

function select(entries: readonly (readonly [string, string])[]): Partial<TemplateField> {
  return {
    type: 'select',
    allowedOptions: entries.map(([valueKey, label]) => ({ valueKey, label, isActive: true })),
    allowedValues: entries.map(([valueKey]) => valueKey),
  };
}

const LOCALISATION = [
  ['tete', 'Tête et cou'], ['tronc', 'Tronc'], ['membre_sup', 'Membre supérieur'],
  ['membre_inf', 'Membre inférieur'], ['main', 'Main'], ['pied', 'Pied'],
] as const;
const ASPECT = [['plane', 'Plane'], ['saillante', 'Saillante'], ['ulceree', 'Ulcérée']] as const;
const FREQUENCE = [['une_fois', 'Une fois par jour'], ['deux_fois', 'Deux fois par jour'], ['autre', 'Autre']] as const;

const fields: TemplateField[] = [
  field({ fieldKey: 'numero_dossier', label: 'Numéro de dossier (fictif)', scope: 'patient' }, null),
  field({ fieldKey: 'annee_naissance', label: 'Année de naissance', scope: 'patient', type: 'integer' }, null),
  field({ fieldKey: 'date_consultation', label: 'Date de la consultation', type: 'date', required: true }, 'consultation'),
  field({ fieldKey: 'motif', label: 'Motif de consultation' }, 'consultation'),
  field({ fieldKey: 'traitement_local', label: 'Traitement local prescrit', type: 'boolean' }, 'consultation'),
  field({ fieldKey: 'lesion_localisation', label: 'Localisation', required: true, ...select(LOCALISATION) }, 'lesions'),
  field({ fieldKey: 'lesion_taille', label: 'Plus grand diamètre', type: 'number', unit: 'mm' }, 'lesions'),
  field({ fieldKey: 'lesion_aspect', label: 'Aspect', ...select(ASPECT) }, 'lesions'),
  field({ fieldKey: 'lesion_photo', label: 'Photographie prise', type: 'boolean' }, 'lesions'),
  field({ fieldKey: 'lesion_description', label: 'Description', description: 'Couleur, bords et symptômes associés, en quelques mots.' }, 'lesions'),
  field({ fieldKey: 'traitement_produit', label: 'Produit appliqué', required: true }, 'traitements'),
  field({ fieldKey: 'traitement_frequence', label: 'Fréquence', ...select(FREQUENCE) }, 'traitements'),
  field({ fieldKey: 'traitement_duree', label: 'Durée prévue', type: 'integer', unit: 'jours' }, 'traitements'),
  field({ fieldKey: 'conclusion_texte', label: 'Conclusion' }, 'conclusion'),
];

const rules: ValidationRule[] = [
  {
    id: 'rep-rule-01',
    rule: { if: { field: 'traitement_local', operator: 'equals', value: true }, then: { section: 'traitements', operator: 'visible' } },
    message: null,
    severity: 'block',
  },
];

export const paperRepeatableCase: PaperRepeatableCase = {
  key: 'repetable',
  label: 'Suivi des lésions cutanées (fictif)',
  intent: 'Deux blocs répétables, dont un sous condition, pour le nombre d’occurrences imprimées (PAP-5).',
  version: {
    id: 'paper-repetable-version',
    templateId: 'paper-repetable-template',
    versionNumber: 1,
    status: 'published',
    fieldCount: fields.length,
  },
  fields,
  sections,
  rules,
};
