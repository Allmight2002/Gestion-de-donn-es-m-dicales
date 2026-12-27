// Lignes de la base -> forme des ecrans, pour une definition de formulaire. Module PUR, partage
// par le site (data/templates.ts) et l'application Android.
import type { MissingCode } from '../domain/export';
import type { RuleSeverity, TemplateField, TemplateSection, ValidationRule } from './types';

export type FieldRow = {
  id: string; field_key: string; label: string; scope: TemplateField['scope']; section: TemplateField['section'];
  description: string | null;
  default_value: string | null;
  type: TemplateField['type']; is_multiple: boolean | null;
  unit: string | null; allowed_values: unknown[] | null;
  allowed_options: unknown[] | null; required: boolean;
  min_value: number | null; max_value: number | null; allow_missing_codes: boolean;
  missing_reasons: MissingCode[] | null;
  /** Variable calculee (L35). Absente d'une reponse anterieure au lot -> variable saisie. */
  formula?: string | null;
  display_order: number;
  encounter_types: string[] | null;
};
export type RuleRow = { id: string; rule: unknown; message: string | null; severity: RuleSeverity };
export type SectionRow = { parent_section_id?: string | null; id: string; section_key: string; label: string; display_order: number; is_repeatable?: boolean | null; add_label?: string | null; item_label?: string | null };

export const mapSection = (r: SectionRow, rows: SectionRow[] = []): TemplateSection => ({
  parentSectionKey: rows.find((p) => p.id === r.parent_section_id)?.section_key ?? null,
  id: r.id, sectionKey: r.section_key, label: r.label, displayOrder: r.display_order,
  isRepeatable: r.is_repeatable === true,
  addLabel: r.add_label ?? null, itemLabel: r.item_label ?? null,
});

export const SECTION_COLUMNS = 'parent_section_id, id, section_key, label, display_order, is_repeatable, add_label, item_label';
/**
 * Attache a chaque variable le libelle et le rang de SA section (L31), pour que les ecrans
 * de saisie n'aient pas a charger les sections separement.
 *
 * Une variable dont la section n'est pas dans la liste ressort telle quelle : elle garde
 * son code et retombe sur le filet a l'affichage, au lieu de disparaitre.
 */
export const withSections = <T extends { section?: string | null }>(fields: T[], sections: readonly TemplateSection[]): T[] => {
  if (sections.length === 0) return fields;
  const bySectionKey = new Map(sections.map((s) => [s.sectionKey, s]));
  return fields.map((field) => {
    const section = bySectionKey.get(field.section ?? '');
    return section
      ? { ...field, sectionId: section.id, parentSectionKey: section.parentSectionKey, parentSectionLabel: bySectionKey.get(section.parentSectionKey ?? '')?.label, sectionLabel: section.label, sectionOrder: section.displayOrder }
      : field;
  });
};
export const mapField = (r: FieldRow): TemplateField => ({
  id: r.id, fieldKey: r.field_key, label: r.label, description: r.description, defaultValue: r.default_value,
  scope: r.scope, section: r.section, type: r.type, isMultiple: r.is_multiple ?? false,
  unit: r.unit, allowedValues: r.allowed_values, allowedOptions: r.allowed_options,
  required: r.required, minValue: r.min_value,
  maxValue: r.max_value, allowMissingCodes: r.allow_missing_codes, missingReasons: r.missing_reasons,
  formula: r.formula ?? null,
  displayOrder: r.display_order,
  encounterTypes: r.encounter_types,
});
export const mapRule = (r: RuleRow): ValidationRule => ({ id: r.id, rule: r.rule, message: r.message, severity: r.severity });
