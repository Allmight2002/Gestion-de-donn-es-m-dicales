// Application Android : une fiche de la copie hors ligne rendue en lignes « libelle : valeur ».
// Memes libelles d'options, dates, valeurs manquantes et calculs que sur le site.
import { evaluateFormulaText, formulaFieldIndex } from './export';
import { FORMULA_TIME_UNITS, formulaUsesTemporalOperands, normalizeFormulaTimeUnit } from './fieldFormula';
import { isMissing } from './validation';
import { formatCalculatedNumber } from '../lib/formatValue';
import { readableValue } from '../lib/readableValue';
import type { Language, MessageKey } from '../i18n/messages';

export interface CopyField {
  fieldKey: string;
  label: string;
  scope: string; // 'patient' | 'encounter'
  type?: string;
  unit?: string | null;
  formula?: string | null;
  allowedOptions?: unknown[] | null;
  allowedValues?: string[] | null;
  displayOrder: number;
}

export interface RecordRow {
  key: string;
  label: string;
  value: string;
}

const refs = (fields: readonly CopyField[]) => fields.map((field) => ({
  fieldKey: field.fieldKey,
  type: field.type ?? '',
  formula: field.formula ?? null,
}));

function displayUnit(field: CopyField, fields: readonly CopyField[], t: (key: MessageKey) => string): string | null {
  const temporal = Boolean(field.formula && formulaUsesTemporalOperands(field.formula, refs(fields)));
  const unit = temporal ? normalizeFormulaTimeUnit(field.unit) : field.unit;
  return temporal && unit && (FORMULA_TIME_UNITS as readonly string[]).includes(unit)
    ? t(`form.unit_${unit}` as MessageKey)
    : unit ?? null;
}

function calculatedText(
  field: CopyField,
  fields: readonly CopyField[],
  data: Record<string, unknown>,
  lang: Language,
  t: (key: MessageKey) => string,
): string | null {
  const result = evaluateFormulaText(field.formula!, data, formulaFieldIndex(refs(fields)), field.unit);
  if (result === null) return null;
  const unit = displayUnit(field, fields, t);
  const text = formatCalculatedNumber(Number(result), lang);
  return unit ? `${text} ${unit}` : text;
}

const isEmpty = (value: unknown) =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

/**
 * Seules les variables renseignees sont rendues. Une valeur enregistree sans variable connue
 * reste affichee sous sa cle : rien n'est cache en silence dans une fiche medicale.
 */
export function recordRows(
  fields: readonly CopyField[],
  data: Record<string, unknown>,
  scope: 'patient' | 'encounter',
  lang: Language,
  t: (key: MessageKey) => string,
): RecordRow[] {
  const scoped = fields.filter((field) => field.scope === scope).sort((a, b) => a.displayOrder - b.displayOrder);
  const rows: RecordRow[] = [];
  for (const field of scoped) {
    if (field.formula) {
      const value = calculatedText(field, scoped, data, lang, t);
      if (value !== null) rows.push({ key: field.fieldKey, label: field.label, value });
      continue;
    }
    const raw = data[field.fieldKey];
    if (isEmpty(raw)) continue;
    const text = readableValue(raw, field, lang, t);
    const unit = isMissing(raw) ? null : displayUnit(field, scoped, t);
    rows.push({ key: field.fieldKey, label: field.label, value: unit ? `${text} ${unit}` : text });
  }
  const known = new Set(scoped.map((field) => field.fieldKey));
  for (const [key, raw] of Object.entries(data)) {
    if (known.has(key) || isEmpty(raw)) continue;
    rows.push({ key, label: key, value: typeof raw === 'object' ? JSON.stringify(raw) : String(raw) });
  }
  return rows;
}
