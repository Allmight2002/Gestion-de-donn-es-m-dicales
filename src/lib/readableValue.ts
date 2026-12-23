import { displayFieldValue, terminologyMarks, type OptionCarrier } from '../data/types';
import { isMissing, missingCodeOf } from '../domain/validation';
import type { Language, MessageKey } from '../i18n/messages';

/**
 * Valeur saisie rendue pour un lecteur : une valeur manquante codee donne son libelle
 * (« Non applicable ») au lieu de son objet brut, un booleen donne ✓ / ✗ comme les listes,
 * une option son libelle et une date le format de la langue.
 */
export function readableValue(
  v: unknown, field: OptionCarrier | null | undefined, lang: Language, t: (key: MessageKey) => string, empty = '—',
): string {
  if (isMissing(v)) return t(`missing.${missingCodeOf(v)!}` as MessageKey);
  if (typeof v === 'boolean') return v ? '✓' : '✗';
  return displayFieldValue(v, empty, field ?? null, lang, terminologyMarks(t));
}
