import { expect, test } from 'vitest';
import { foldForSearch } from './searchText';

test('la recherche ignore la casse, les accents, les ligatures et les apostrophes typographiques', () => {
  expect(foldForSearch('Fièvre')).toBe('fievre');
  expect(foldForSearch('  ÉTAT   général ')).toBe('etat general');
  expect(foldForSearch('Œdème')).toBe('oedeme');
  expect(foldForSearch('Cæcum')).toBe('caecum');
  expect(foldForSearch('Date d’admission')).toBe("date d'admission");
  expect(foldForSearch('oedeme')).toBe(foldForSearch('Œdème'));
});
