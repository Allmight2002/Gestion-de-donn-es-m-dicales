// Pluriels : « 1 variable » et non « 1 variables », « Créer la règle » et non « Créer la règle ».
import { describe, expect, test } from 'vitest';
import { messages as fr } from './messages.fr';
import { messages as en } from './messages.en';
import { countKey, KEYS_WITH_ONE } from './plural';

describe('countKey', () => {
  test('singulier pour 0 et 1 en francais, pour 1 seulement en anglais', () => {
    expect(countKey('entryform.count', 0, 'fr')).toBe('entryform.count_one');
    expect(countKey('entryform.count', 1, 'fr')).toBe('entryform.count_one');
    expect(countKey('entryform.count', 2, 'fr')).toBe('entryform.count');
    expect(countKey('entryform.count', 0, 'en')).toBe('entryform.count');
    expect(countKey('entryform.count', 1, 'en')).toBe('entryform.count_one');
    // Un libelle sans nombre ne passe au singulier que pour un seul element, jamais pour zero.
    expect(countKey('rulebatch.confirm', 0, 'fr')).toBe('rulebatch.confirm');
    expect(countKey('rulebatch.confirm', 1, 'fr')).toBe('rulebatch.confirm_one');
  });

  test('une cle sans forme au singulier reste telle quelle', () => {
    expect(countKey('stats.total', 1, 'fr')).toBe('stats.total');
  });

  test('chaque forme au singulier existe dans les deux catalogues', () => {
    for (const key of KEYS_WITH_ONE) {
      expect(fr).toHaveProperty(`${key}_one`);
      expect(en).toHaveProperty(`${key}_one`);
    }
    expect(fr['rulebatch.confirm_one']).toBe('Créer la règle');
    expect(fr['entryform.count_one'].replace('{n}', '1')).toBe('1 variable');
  });

  test('aucun « (s) » dans les compteurs corriges', () => {
    for (const key of KEYS_WITH_ONE) {
      expect(fr[key]).not.toContain('(s)');
      expect(en[key]).not.toContain('(s)');
    }
  });
});
