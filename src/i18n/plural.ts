import type { Language, MessageKey } from './messages';

/** Cles qui ont une forme `<cle>_one` dans les deux catalogues (verifie par plural.test.tsx). */
export const KEYS_WITH_ONE = [
  'admin.variable_count',
  'entryform.count',
  'form.required_remaining',
  'form.section_required_count',
  'rulebatch.confirm',
  'rulebatch.select_shown',
  'stats.completeness_full',
  'stats.completeness_partial',
] as const satisfies readonly MessageKey[];

const WITH_ONE: ReadonlySet<string> = new Set(KEYS_WITH_ONE);

/** Libelles sans nombre affiche (« Créer la règle ») : a zero, le singulier tromperait. */
const ONE_ONLY: ReadonlySet<string> = new Set(['rulebatch.confirm', 'rulebatch.select_shown']);

/**
 * Cle a employer pour un nombre : `<cle>_one` quand le nombre demande le singulier (0 et 1 en
 * francais, 1 en anglais ; 1 seulement pour un libelle sans nombre), sinon la cle donnee. Evite « 1 variables » ou « Créer les 1 règles ».
 */
export function countKey(key: MessageKey, n: number, lang: Language): MessageKey {
  const singular = lang === 'fr' && !ONE_ONLY.has(key) ? n < 2 : n === 1;
  return singular && WITH_ONE.has(key) ? `${key}_one` as MessageKey : key;
}
