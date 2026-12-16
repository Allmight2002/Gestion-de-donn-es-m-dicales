import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { formatDate, formatDateTime, formatDay } from './formatDate';

// Une date du calendrier (« 2026-08-17 ») ne doit pas reculer d'un jour a l'ouest d'UTC.
describe('formatDate : date sans heure', () => {
  let previousTz: string | undefined;
  beforeEach(() => {
    previousTz = process.env.TZ;
    process.env.TZ = 'America/New_York';
  });
  afterEach(() => {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  });

  test('une date de rencontre garde son jour', () => {
    expect(formatDate('2026-08-17', 'fr')).toBe('17 août 2026');
    expect(formatDate('2027-01-01', 'en')).toBe('1 Jan 2027');
    expect(formatDay('2026-08-17', 'fr', new Date(2026, 5, 1))).toBe('17 août');
  });

  test('un horodatage reste converti dans le fuseau local', () => {
    // 2026-08-17T02:00Z = 16 août 22:00 a New York.
    expect(formatDate('2026-08-17T02:00:00Z', 'fr')).toBe('16 août 2026');
    expect(formatDateTime('2026-08-17T02:00:00Z', 'fr')).toMatch(/^16 août 2026/);
  });

  test('une valeur illisible est rendue telle quelle', () => {
    expect(formatDate('2026-13-45x', 'fr')).toBe('2026-13-45x');
    expect(formatDate('2026-02-30', 'fr')).toBe('2026-02-30');
  });
});
