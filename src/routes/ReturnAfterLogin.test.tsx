// @vitest-environment jsdom
// Un lien d'invitation ouvert deconnecte doit etre rouvert apres la connexion, jeton
// compris. Les autres pages (patient, base) ne sont PAS rouvertes : sur un appareil
// partage, la personne suivante ne doit pas atterrir sur la page de la precedente.
import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { AuthContext, type AuthContextValue } from '../auth/AuthProvider';
import { I18nProvider } from '../i18n/I18nProvider';
import { ProtectedRoute, PublicOnly } from './ProtectedRoute';

const profile = { id: 'u-fictif', fullName: 'Dr Fictif', globalRole: 'medecin' as const, language: 'fr' };

function auth(status: AuthContextValue['status']): AuthContextValue {
  return {
    status, user: status === 'signed_in' ? { id: profile.id, email: null } : null,
    profile: status === 'signed_in' ? profile : null, error: null, busy: false,
    async signIn() { return true; }, async signOut() {},
    async sendPasswordReset() { return true; }, async updatePassword() { return true; },
  };
}

function Where() {
  const location = useLocation();
  return <output aria-label="ici">{`${location.pathname}${location.search}`}</output>;
}

function LoginProbe() {
  const location = useLocation();
  return <output aria-label="retour">{JSON.stringify(location.state)}</output>;
}

describe('retour apres connexion', () => {
  test('deconnecte, le lien d invitation emporte son adresse vers la connexion', () => {
    render(
      <I18nProvider>
        <AuthContext.Provider value={auth('signed_out')}>
          <MemoryRouter initialEntries={['/accept-invitation?token=jeton-fictif']}>
            <Routes>
              <Route path="/login" element={<LoginProbe />} />
              <Route path="/accept-invitation" element={<ProtectedRoute area="member"><p>invitation</p></ProtectedRoute>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </I18nProvider>,
    );
    expect(JSON.parse(screen.getByRole('status', { name: 'retour' }).textContent ?? 'null'))
      .toEqual({ from: { pathname: '/accept-invitation', search: '?token=jeton-fictif' } });
  });

  test.each([
    [{ pathname: '/accept-invitation', search: '?token=jeton-fictif' }, '/accept-invitation?token=jeton-fictif'],
    [{ pathname: '/bases/b1/patients/p1', search: '' }, '/'],
    [{ pathname: '//ailleurs.example', search: '' }, '/'],
    [undefined, '/'],
  ])('une fois connecte, %j mene a %s', (from, expected) => {
    render(
      <I18nProvider>
        <AuthContext.Provider value={auth('signed_in')}>
          <MemoryRouter initialEntries={[{ pathname: '/login', state: from ? { from } : null }]}>
            <Routes>
              <Route path="/login" element={<PublicOnly><p>connexion</p></PublicOnly>} />
              <Route path="*" element={<Where />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </I18nProvider>,
    );
    expect(screen.getByRole('status', { name: 'ici' })).toHaveTextContent(expected);
  });
});
