import { describe, expect, test } from 'vitest';
import routes from '../routes/AppRoutes.tsx?raw';
import { ANALYTICS_ROUTE_WORDS, anonymizeAnalyticsEvent, anonymizeAnalyticsUrl, anonymizePath } from './analyticsPrivacy';

const BASE = '20000000-0000-0000-0000-000000000001';
const PATIENT = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

describe('mesure d audience sans identifiant', () => {
  test('les identifiants de base, patient et rencontre deviennent :id', () => {
    expect(anonymizeAnalyticsUrl(`https://app.example.org/bases/${BASE}/patients/${PATIENT}/encounters/${PATIENT}/edit`))
      .toBe('https://app.example.org/bases/:id/patients/:id/encounters/:id/edit');
    expect(anonymizePath(`/bases/${BASE}/cohorts/42/export`)).toBe('/bases/:id/cohorts/:id/export');
    expect(anonymizePath('/')).toBe('/');
  });

  test('requete et fragment sont retires : jetons d invitation et de reinitialisation, terme cherche', () => {
    expect(anonymizeAnalyticsUrl('https://app.example.org/reset-password#access_token=secret&type=recovery'))
      .toBe('https://app.example.org/reset-password');
    expect(anonymizeAnalyticsUrl('https://app.example.org/accept-invitation?token=abc123'))
      .toBe('https://app.example.org/accept-invitation');
    expect(anonymizeAnalyticsUrl(`https://app.example.org/bases/${BASE}?q=Patient%20Fictif`))
      .toBe('https://app.example.org/bases/:id');
  });

  test('un mot inconnu, un code patient ou un nom glisse dans l adresse ne sort pas', () => {
    expect(anonymizePath('/bases/NCH-001/patients/Patient%20Fictif')).toBe('/bases/:id/patients/:id');
    expect(anonymizePath('/bases/%E0%A4%A')).toBe('/bases/:id');
    expect(anonymizePath('/BASES/x')).toBe('/bases/:id');
  });

  test('les evenements Analytics et Speed Insights gardent leur type, avec une route anonyme', () => {
    expect(anonymizeAnalyticsEvent({ type: 'pageview' as const, url: `https://a.example/bases/${BASE}` }))
      .toEqual({ type: 'pageview', url: 'https://a.example/bases/:id' });
    expect(anonymizeAnalyticsEvent({ type: 'vital' as const, url: `https://a.example/bases/${BASE}/stats?x=1`, route: `/bases/${BASE}/stats` }))
      .toEqual({ type: 'vital', url: 'https://a.example/bases/:id/stats', route: '/bases/:id/stats' });
  });

  test('chaque mot fixe des routes de l application est connu', () => {
    const words = new Set<string>();
    for (const [, path] of routes.matchAll(/path="([^"]*)"/g)) {
      for (const segment of path.split('/')) {
        if (segment && !segment.startsWith(':') && segment !== '*') words.add(segment);
      }
    }
    expect(words.size).toBeGreaterThan(20);
    expect([...words].filter((word) => !ANALYTICS_ROUTE_WORDS.has(word))).toEqual([]);
  });
});
