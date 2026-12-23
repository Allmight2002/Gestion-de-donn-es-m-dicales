import { describe, expect, test } from 'vitest';
import { readableValue } from './readableValue';
import type { MessageKey } from '../i18n/messages';

const t = (key: MessageKey) => ({
  'missing.non_applicable': 'Non applicable',
  'terminology.to_confirm': 'à confirmer',
  'terminology.uncoded': 'non codé',
} as Record<string, string>)[key] ?? key;

describe('readableValue', () => {
  test('une valeur manquante codee donne son libelle, pas un objet brut', () => {
    expect(readableValue({ __missing__: 'non_applicable' }, null, 'fr', t)).toBe('Non applicable');
  });

  test('un booleen se lit ✓ / ✗, jamais « true » / « false »', () => {
    expect(readableValue(true, null, 'fr', t)).toBe('✓');
    expect(readableValue(false, null, 'fr', t)).toBe('✗');
  });

  test('une option donne son libelle et une date le format de la langue', () => {
    const select = { type: 'select', allowedOptions: [{ valueKey: 'opt_1', label: 'Fracture ouverte', isActive: true }] };
    expect(readableValue('opt_1', select, 'fr', t)).toBe('Fracture ouverte');
    expect(readableValue('2024-06-02', { type: 'date' }, 'fr', t)).not.toBe('2024-06-02');
    expect(readableValue(null, null, 'fr', t)).toBe('—');
  });
});
