import type { MessageKey } from '../i18n/messages';
import type { TemplateField } from '../data/types';
import { FORMULA_TIME_UNITS, formulaUsesTemporalOperands, normalizeFormulaTimeUnit } from './fieldFormula';
import type { PaperConditionClause, PaperLayoutInput } from './paperLayout';

// Libelles imprimes sur la feuille. Ils changent la hauteur des cellules : l'impression et la
// relecture d'une photo (poste de curation) doivent donc les construire de la meme facon,
// sinon les zones decoupees ne tombent plus sur les cases.

export type PaperLayoutLabels = NonNullable<PaperLayoutInput['labels']>;
export type PaperTranslate = (key: MessageKey) => string;

const CONDITION_SIGNS: Record<string, string> = {
  not_equals: '≠', greater_than: '>', greater_or_equal: '≥', less_than: '<', less_or_equal: '≤',
};

/**
 * Condition d'une question ou d'un bloc, en clair : « Si « Déficit moteur » : Monoplégie ou
 * Monoparésie ». Le papier vierge ne peut pas evaluer la regle ; il dit donc a qui remplit
 * QUELLE reponse ouvre la question, au lieu d'un « selon une reponse precedente ».
 */
export function conditionText(
  t: PaperTranslate,
  clauses: readonly PaperConditionClause[],
  target: 'field' | 'block',
): string {
  const parts = clauses.map((clause) => {
    const field = t('paper.cond_quote').replace('{field}', clause.label);
    const values = clause.values.join(t('paper.cond_or'));
    if (values === '') return t('paper.cond_answered').replace('{field}', field);
    const sign = CONDITION_SIGNS[clause.operator];
    return (sign ? t('paper.cond_clause_sign').replace('{sign}', sign) : t('paper.cond_clause'))
      .replace('{field}', field)
      .replace('{values}', values);
  });
  return t(target === 'block' ? 'paper.cond_block' : 'paper.cond_field').replace('{conditions}', parts.join(t('paper.cond_and')));
}

/** Libelles de la mise en page papier dans une langue donnee. */
export function paperLabels(t: PaperTranslate, fields: readonly TemplateField[]): PaperLayoutLabels {
  return {
    yes: t('common.yes'),
    no: t('common.no'),
    missingReason: (code) => t(`missing.${code}` as MessageKey),
    // Meme unite affichee qu'a l'ecran : une formule temporelle imprime « jours », pas `days`.
    unit: (field) => {
      const temporal = Boolean(field.formula && formulaUsesTemporalOperands(field.formula, fields));
      const unit = temporal ? normalizeFormulaTimeUnit(field.unit) : field.unit;
      return temporal && unit && (FORMULA_TIME_UNITS as readonly string[]).includes(unit)
        ? t(`form.unit_${unit}` as MessageKey)
        : unit;
    },
    multipleHint: t('paper.multiple_hint'),
    reasonsPrefix: t('paper.reasons_prefix'),
    condition: (clauses, target) => conditionText(t, clauses, target),
    ifEncounterType: t('paper.if_type'),
  };
}

/**
 * Libelles des deux langues pour reconstruire les mises en page d'une feuille photographiee.
 * Meme traduction que `useI18n().t` (cle absente : la cle elle-meme), donc memes hauteurs.
 */
export async function loadPaperLabels(fields: readonly TemplateField[]): Promise<Record<'fr' | 'en', PaperLayoutLabels>> {
  const [fr, en] = await Promise.all([import('../i18n/messages.fr'), import('../i18n/messages.en')]);
  const translate = (dictionary: Record<string, string>): PaperTranslate => (key) => dictionary[key] ?? key;
  return {
    fr: paperLabels(translate(fr.messages as unknown as Record<string, string>), fields),
    en: paperLabels(translate(en.messages as unknown as Record<string, string>), fields),
  };
}
