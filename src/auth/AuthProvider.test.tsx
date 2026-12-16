// @vitest-environment jsdom
// Test de rendu du gating par role (cahier §7) avec un backend d'auth INJECTE
// (aucun reseau, aucun Supabase requis).
import 'fake-indexeddb/auto';
import { useContext } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router';
import { I18nProvider } from '../i18n/I18nProvider';
import { AuthContext, AuthProvider } from './AuthProvider';
import { AppRoutes } from '../routes/AppRoutes';
import type { AuthBackend } from './backend';
import type { Profile, SessionUser } from './types';
import {
  buildSnapshot, getOfflineUser, initializeOfflineForUser, offlineCache, outbox, purgeAllOfflineData, setOfflineUser,
  type OfflineInitializationReport,
} from '../data/offline';
import {
  enqueuePatientCreate, intakeContextCache, intakeQueue,
  type OfflineIntakeContext,
} from '../data/offlineIntake';

beforeAll(() => {
  vi.stubEnv('VITE_OFFLINE_MODE', 'demo');
  vi.stubEnv('VITE_OFFLINE_ADMIN_ACK', 'true');
  vi.stubEnv('VITE_OFFLINE_INTAKE', 'demo');
});
afterAll(() => vi.unstubAllEnvs());

const setNavigatorOnline = (online: boolean) => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: online });
};

afterEach(() => {
  setNavigatorOnline(true);
  for (let i = localStorage.length - 1; i >= 0; i -= 1) {
    const key = localStorage.key(i) ?? '';
    if (key.startsWith('meddata:offline-profile:')) localStorage.removeItem(key);
  }
});

function fakeBackend(init: { user: SessionUser | null; profile: Profile | null }): AuthBackend {
  let user = init.user;
  const listeners = new Set<(u: SessionUser | null) => void>();
  return {
    configured: true,
    async getSession() {
      return user;
    },
    onAuthChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async signIn(email) {
      user = init.user ?? { id: 'u', email };
      listeners.forEach((l) => l(user));
    },
    async signOut() {
      user = null;
      listeners.forEach((l) => l(null));
    },
    async fetchProfile() {
      return init.profile;
    },
    async sendPasswordReset() {},
    async updatePassword() {},
  };
}

const adminProfile: Profile = { id: 's', fullName: 'Admin', globalRole: 'system_admin', language: 'fr' };
const memberProfile: Profile = { id: 'm', fullName: 'Medecin', globalRole: 'medecin', language: 'fr' };
const curatorProfile: Profile = { id: 'c', fullName: 'Curateur', globalRole: 'curateur', language: 'fr' };

function renderApp(backend: AuthBackend) {
  return render(
    <I18nProvider>
      <AuthProvider
        backend={backend}
        initializeOffline={async (userId) => {
          setOfflineUser(userId);
          return { previousOwner: userId, ownerChanged: false, recoveredSyncing: 0, errors: [] };
        }}
      >
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </I18nProvider>,
  );
}

function AuthProbe() {
  const auth = useContext(AuthContext)!;
  return (
    <div>
      <p data-testid="auth-state">{auth.status}:{auth.user?.id ?? 'none'}</p>
      <p data-testid="profile-state">{auth.profile ? `${auth.profile.globalRole}:${auth.profile.fullName || 'minimal'}` : 'none'}</p>
      {auth.error && <p role="alert">{auth.error}</p>}
      <button type="button" onClick={() => void auth.signOut()}>Force sign out</button>
    </div>
  );
}

function renderAuthProbe(
  backend: AuthBackend,
  initializeOffline: (userId: string) => Promise<OfflineInitializationReport> = async (userId) => {
    setOfflineUser(userId);
    return { previousOwner: userId, ownerChanged: false, recoveredSyncing: 0, errors: [] };
  },
) {
  return render(
    <I18nProvider>
      <AuthProvider
        backend={backend}
        initializeOffline={initializeOffline}
      >
        <AuthProbe />
      </AuthProvider>
    </I18nProvider>,
  );
}

describe('gating par role', () => {
  test('non connecte -> ecran de connexion', async () => {
    renderApp(fakeBackend({ user: null, profile: null }));
    expect(await screen.findByRole('button', { name: 'Se connecter' })).toBeInTheDocument();
  });

  test('echec de getSession -> etat deconnecte sans rejet non gere', async () => {
    let rejectSession: ((reason?: unknown) => void) | null = null;
    const session = new Promise<SessionUser | null>((_, reject) => {
      rejectSession = reject;
    });
    const backend = fakeBackend({ user: null, profile: null });
    backend.getSession = () => session;
    const unhandled: unknown[] = [];
    const onProcessUnhandled = (reason: unknown) => unhandled.push(reason);
    const onWindowUnhandled = (event: PromiseRejectionEvent) => {
      unhandled.push(event.reason);
      event.preventDefault();
    };
    process.on('unhandledRejection', onProcessUnhandled);
    window.addEventListener('unhandledrejection', onWindowUnhandled);

    try {
      renderAuthProbe(backend);
      await act(async () => {
        rejectSession?.(new Error('session unavailable'));
        await Promise.resolve();
      });
      await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_out:none'));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toHaveLength(0);
    } finally {
      process.off('unhandledRejection', onProcessUnhandled);
      window.removeEventListener('unhandledrejection', onWindowUnhandled);
    }
  });

  test('echec du callback onAuthChange -> etat deconnecte sans rejet non gere', async () => {
    let notify: ((user: SessionUser | null) => void) | null = null;
    const backend = fakeBackend({ user: null, profile: null });
    backend.onAuthChange = (callback) => {
      notify = callback;
      return () => {};
    };
    const initializeOffline = vi.fn(async () => {
      throw new Error('offline initialization unavailable');
    });
    const unhandled: unknown[] = [];
    const onProcessUnhandled = (reason: unknown) => unhandled.push(reason);
    const onWindowUnhandled = (event: PromiseRejectionEvent) => {
      unhandled.push(event.reason);
      event.preventDefault();
    };
    process.on('unhandledRejection', onProcessUnhandled);
    window.addEventListener('unhandledrejection', onWindowUnhandled);

    try {
      renderAuthProbe(backend, initializeOffline);
      await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_out:none'));
      await act(async () => {
        notify?.({ id: 'callback-user', email: 'callback@demo.test' });
        await Promise.resolve();
      });
      await waitFor(() => expect(initializeOffline).toHaveBeenCalledWith('callback-user'));
      await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_out:none'));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toHaveLength(0);
    } finally {
      process.off('unhandledRejection', onProcessUnhandled);
      window.removeEventListener('unhandledrejection', onWindowUnhandled);
    }
  });

  test('getSession reussi -> session et profil restaures', async () => {
    renderAuthProbe(fakeBackend({ user: { id: 'm', email: 'm@demo.test' }, profile: memberProfile }));
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_in:m'));
    expect(screen.getByTestId('profile-state')).toHaveTextContent('medecin:Medecin');
  });

  // UI-1 : le libelle apparait aussi dans la barre laterale -> on vise le TITRE de page (heading).
  test('connecte system_admin -> administration des gabarits', async () => {
    renderApp(fakeBackend({ user: { id: 's', email: 's@demo.test' }, profile: adminProfile }));
    expect(await screen.findByRole('heading', { name: 'Administration des modèles' }, { timeout: 5000 })).toBeInTheDocument();
  });

  test('connecte membre -> tableau de bord', async () => {
    renderApp(fakeBackend({ user: { id: 'm', email: 'm@demo.test' }, profile: memberProfile }));
    expect(await screen.findByRole('heading', { name: 'Tableau de bord' }, { timeout: 5000 })).toBeInTheDocument();
  });

  // La coquille applicative n'appartient pas a la session : la deconnexion efface les
  // donnees locales, mais ne desinstalle pas l'application. Sans cette garantie, un
  // lancement hors connexion sans session restaurable n'avait plus rien a servir.
  test('la deconnexion purge les donnees sans desinstaller l application', async () => {
    const unregister = vi.fn(async () => true);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistrations: vi.fn(async () => [{ unregister }]) },
      configurable: true,
    });
    renderAuthProbe(fakeBackend({ user: { id: 'm', email: 'm@demo.test' }, profile: memberProfile }));
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_in:m'));

    await userEvent.click(screen.getByRole('button', { name: 'Force sign out' }));
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_out:none'));
    expect(localStorage.getItem('meddata:offline-cache-owner')).toBeNull();
    expect(unregister).not.toHaveBeenCalled();
  });

  test('le fallback hors-ligne ne conserve qu un marqueur medecin minimal et borne', async () => {
    setNavigatorOnline(true);
    renderAuthProbe(fakeBackend({ user: { id: 'm', email: 'm@demo.test' }, profile: memberProfile }));
    await waitFor(() => expect(screen.getByTestId('profile-state')).toHaveTextContent('medecin:Medecin'));

    const marker = JSON.parse(localStorage.getItem('meddata:offline-profile:m') ?? '{}') as Record<string, unknown>;
    expect(marker).toMatchObject({ version: 1, userId: 'm', globalRole: 'medecin', language: 'fr' });
    expect(marker.expiresAt).toEqual(expect.any(Number));
    expect(marker).not.toHaveProperty('fullName');
    expect(marker).not.toHaveProperty('email');
    expect(marker).not.toHaveProperty('token');
  });

  test('un profil serveur inaccessible reste ferme en ligne malgre le marqueur local', async () => {
    localStorage.setItem('meddata:offline-profile:m', JSON.stringify({
      version: 1, userId: 'm', globalRole: 'medecin', language: 'fr', expiresAt: Date.now() + 60_000,
    }));
    setNavigatorOnline(true);
    const backend = {
      ...fakeBackend({ user: { id: 'm', email: 'm@demo.test' }, profile: memberProfile }),
      async fetchProfile() { throw new Error('Supabase inaccessible'); },
    };
    renderAuthProbe(backend);
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_in:m'));
    expect(screen.getByTestId('profile-state')).toHaveTextContent('none');
  });

  test('un refresh hors-ligne reutilise le marqueur minimal puis reconcilie le profil au retour reseau', async () => {
    localStorage.setItem('meddata:offline-profile:m', JSON.stringify({
      version: 1, userId: 'm', globalRole: 'medecin', language: 'fr', expiresAt: Date.now() + 60_000,
    }));
    let offline = true;
    setNavigatorOnline(false);
    const backend = {
      ...fakeBackend({ user: { id: 'm', email: 'm@demo.test' }, profile: memberProfile }),
      async fetchProfile() {
        if (offline) throw new Error('offline');
        return memberProfile;
      },
    };
    renderAuthProbe(backend);
    await waitFor(() => expect(screen.getByTestId('profile-state')).toHaveTextContent('medecin:minimal'));

    offline = false;
    setNavigatorOnline(true);
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(screen.getByTestId('profile-state')).toHaveTextContent('medecin:Medecin'));
  });

  test('un marqueur hors-ligne expire est refuse et supprime', async () => {
    localStorage.setItem('meddata:offline-profile:m', JSON.stringify({
      version: 1, userId: 'm', globalRole: 'medecin', language: 'fr', expiresAt: Date.now() - 1,
    }));
    setNavigatorOnline(false);
    const backend = {
      ...fakeBackend({ user: { id: 'm', email: 'm@demo.test' }, profile: memberProfile }),
      async fetchProfile() { throw new Error('offline'); },
    };
    renderAuthProbe(backend);
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_in:m'));
    expect(screen.getByTestId('profile-state')).toHaveTextContent('none');
    expect(localStorage.getItem('meddata:offline-profile:m')).toBeNull();
  });

  test('un curateur ne peut pas ouvrir directement l export d une cohorte', async () => {
    window.history.replaceState({}, '', '/bases/b1/cohorts/c1/export');
    renderApp(fakeBackend({ user: { id: 'c', email: 'c@demo.test' }, profile: curatorProfile }));
    await waitFor(() => expect(window.location.pathname).toBe('/curation'));
    expect(screen.queryByRole('heading', { name: /Exporter une cohorte/i })).not.toBeInTheDocument();
    window.history.replaceState({}, '', '/');
  });

  test('deconnexion -> retour a l ecran de connexion', async () => {
    renderApp(fakeBackend({ user: { id: 'm', email: 'm@demo.test' }, profile: memberProfile }));
    await screen.findByRole('heading', { name: 'Tableau de bord' });
    expect(localStorage.getItem('meddata:offline-profile:m')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    expect(await screen.findByRole('button', { name: 'Se connecter' })).toBeInTheDocument();
    expect(localStorage.getItem('meddata:offline-profile:m')).toBeNull();
  });
  test('ignore une reponse profil arrivee apres deconnexion', async () => {
    let user: SessionUser | null = { id: 'm', email: 'm@demo.test' };
    let resolveProfile: ((profile: Profile | null) => void) | null = null;
    const listeners = new Set<(u: SessionUser | null) => void>();
    const backend: AuthBackend = {
      configured: true,
      async getSession() {
        return user;
      },
      onAuthChange(cb) {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      async signIn() {},
      async signOut() {
        user = null;
        listeners.forEach((l) => l(null));
      },
      async fetchProfile() {
        return new Promise<Profile | null>((resolve) => {
          resolveProfile = resolve;
        });
      },
      async sendPasswordReset() {},
      async updatePassword() {},
    };

    render(
      <I18nProvider>
        <AuthProvider backend={backend}>
          <AuthProbe />
        </AuthProvider>
      </I18nProvider>,
    );

    await waitFor(() => expect(resolveProfile).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Force sign out' }));
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_out:none'));

    await act(async () => {
      resolveProfile?.(memberProfile);
      await Promise.resolve();
    });
    expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_out:none');
  });

  test('montage neuf A vers B purge toutes les donnees avant d activer le cache de B', async () => {
    await purgeAllOfflineData();
    expect((await initializeOfflineForUser('fresh-A')).errors).toHaveLength(0);
    await offlineCache.save(buildSnapshot(
      { id: 'fresh-base-A', name: 'A', templateVersionId: null }, [], {}, [], Date.now(),
    ));
    await outbox.put({
      id: 'fresh-outbox-A', dataType: 'analytic_outbox', baseId: 'fresh-base-A', patientId: 'pA', encounterId: 'eA',
      data: { score: 1 }, reason: 'A', validationStatus: 'draft', baseUpdatedAt: null,
      createdAt: Date.now(), expiresAt: Date.now() + 60_000, state: 'pending', ownerUserId: 'fresh-A',
    });
    // Saisie hors-ligne : identite EN ATTENTE + contexte, dans la MEME IndexedDB cloisonnee.
    setOfflineUser('fresh-A');
    const intakeCtx: OfflineIntakeContext = {
      dataType: 'intake_context', baseId: 'fresh-base-A', baseName: 'A', templateVersionId: 'v1',
      observationModel: 'longitudinal', fields: [], rules: [],
      permissions: { canCreateStructuredData: true, canEditStructuredData: true, canViewIdentity: true },
      preparedAt: Date.now(), expiresAt: Date.now() + 3600_000,
    };
    await intakeContextCache.save(intakeCtx);
    const intakeEntry = await enqueuePatientCreate({
      baseId: 'fresh-base-A', operationKey: 'fresh-intake-A',
      payload: { code: 'H-FRESH001', fullName: 'Identite A En Attente', dateOfBirth: '1990-01-01', phone: null, address: null, externalIdentifier: null, permanentData: {} },
    });
    expect((await intakeQueue.list()).map((e) => e.id)).toContain('fresh-intake-A');
    setOfflineUser(null); // nouveau chargement du module : plus d ancien utilisateur en memoire

    render(
      <I18nProvider>
        <AuthProvider backend={fakeBackend({ user: { id: 'fresh-B', email: 'b@demo.test' }, profile: memberProfile })}>
          <AuthProbe />
        </AuthProvider>
      </I18nProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_in:fresh-B'));
    expect(localStorage.getItem('meddata:offline-cache-owner')).toBe('fresh-B');
    expect(await offlineCache.get('fresh-base-A')).toBeNull();
    expect(await outbox.count()).toBe(0);
    // L'identite en attente du compte A ne survit PAS au changement de compte (invariant §9).
    setOfflineUser('fresh-B'); // le filtre du compte courant est celui de la session active
    expect(await intakeQueue.get(intakeEntry.id)).toBeNull();
    expect(await intakeContextCache.get('fresh-base-A')).toBeNull();
    await purgeAllOfflineData();
    setOfflineUser(null);
  });

  test('une purge inter-comptes partielle est remontee a l interface et bloque le cache', async () => {
    render(
      <I18nProvider>
        <AuthProvider
          backend={fakeBackend({ user: { id: 'purge-B', email: 'b@demo.test' }, profile: memberProfile })}
          initializeOffline={async () => ({ previousOwner: 'purge-A', ownerChanged: true, recoveredSyncing: 0, errors: ['IndexedDB bloquee'] })}
        >
          <AuthProbe />
        </AuthProvider>
      </I18nProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_in:purge-B'));
    expect(screen.getByRole('alert')).toHaveTextContent(/Purge locale incomplete.*IndexedDB bloquee/i);
  });

  test('une purge partielle conserve l ancien proprietaire pour imposer une nouvelle tentative', async () => {
    localStorage.setItem('meddata:offline-cache-owner', 'owner-A');
    const report = await initializeOfflineForUser('owner-B', {
      purgeAll: async () => ({
        indexedDb: false, localStorage: true, cacheStorage: true,
        errors: ['IndexedDB bloquee'],
      }),
    });
    expect(report.ownerChanged).toBe(true);
    expect(report.errors).toContain('IndexedDB bloquee');
    expect(localStorage.getItem('meddata:offline-cache-owner')).toBe('owner-A');
    expect(getOfflineUser()).toBeNull();
  });
});

// UX-8 — poste partage. La purge inter-comptes ci-dessus depend du marqueur de proprietaire en
// localStorage. Perdu — quota, navigation privee, localStorage vide sans IndexedDB — aucun
// changement de compte n'etait detecte : la file et les brouillons du compte precedent
// restaient sur l'appareil, invisibles pour l'application mais lisibles dans l'inspecteur.
describe('UX-8 — ouverture de session sans marqueur de proprietaire', () => {
  test('les traces d un autre compte quittent l appareil des la connexion', async () => {
    await purgeAllOfflineData();
    setOfflineUser('shared-A');
    localStorage.setItem('meddata:draft:encounter:shared-A:p1', JSON.stringify({
      at: Date.now(), createdAt: Date.now(),
      data: { templateVersionId: 'v1', encounterType: 'consultation', encounterDate: '2026-09-12', status: 'draft', values: { score: 1 } },
    }));
    await outbox.put({
      id: 'shared-outbox-A', dataType: 'analytic_outbox', baseId: 'shared-base-A', patientId: 'pA', encounterId: 'eA',
      data: { score: 1 }, reason: 'A', validationStatus: 'draft', baseUpdatedAt: null,
      createdAt: Date.now(), expiresAt: Date.now() + 60_000, state: 'pending', ownerUserId: 'shared-A',
    });
    // Le marqueur manque : rien ne signalera le changement de compte.
    localStorage.removeItem('meddata:offline-cache-owner');
    setOfflineUser(null);

    render(
      <I18nProvider>
        <AuthProvider backend={fakeBackend({ user: { id: 'shared-B', email: 'b@demo.test' }, profile: memberProfile })}>
          <AuthProbe />
        </AuthProvider>
      </I18nProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('auth-state')).toHaveTextContent('signed_in:shared-B'));

    expect(localStorage.getItem('meddata:draft:encounter:shared-A:p1')).toBeNull();
    // Le balayage IndexedDB est une defense en profondeur, volontairement non attendue par
    // l'ouverture de session : on attend donc son effet, pas son ordonnancement.
    await waitFor(async () => expect(await outbox.get('shared-outbox-A')).toBeNull());
    await purgeAllOfflineData();
    setOfflineUser(null);
  });
});

describe('messages d erreur de connexion', () => {
  // Forme d'une AuthApiError de Supabase : message anglais, code stable.
  const supabaseError = (code: string, message: string, status = 400) =>
    Object.assign(new Error(message), { name: 'AuthApiError', code, status });

  async function failSignIn(error: unknown) {
    const backend = fakeBackend({ user: null, profile: null });
    backend.signIn = async () => { throw error; };
    renderApp(backend);
    await userEvent.type(await screen.findByLabelText(/Identifiant|Identifier/i), 'mission-neuro-01');
    await userEvent.type(screen.getByLabelText(/^(Mot de passe|Password)$/i), 'secret-fictif');
    await userEvent.click(screen.getByRole('button', { name: /^(Se connecter|Sign in)$/i }));
    return screen.findByRole('alert');
  }

  afterEach(() => localStorage.removeItem('registre.lang'));

  test('un mauvais mot de passe est explique en francais, sans le message anglais du serveur', async () => {
    const alert = await failSignIn(supabaseError('invalid_credentials', 'Invalid login credentials'));
    expect(alert).toHaveTextContent('Identifiant ou mot de passe incorrect.');
    expect(alert).not.toHaveTextContent(/Invalid login/i);
  });

  test('le message suit la langue de l interface', async () => {
    localStorage.setItem('registre.lang', 'en');
    const alert = await failSignIn(supabaseError('over_request_rate_limit', 'Request rate limit reached', 429));
    expect(alert).toHaveTextContent('Too many attempts. Wait a few minutes before trying again.');
  });

  test('une erreur sans message affiche un repli traduit', async () => {
    const alert = await failSignIn({});
    expect(alert).toHaveTextContent('La connexion a échoué.');
  });
});
