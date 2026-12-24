// @vitest-environment jsdom
// UI-1 : la coquille affiche une barre laterale par ROLE (navigation persistante), les bases
// recentes de l'utilisateur, et les reglages (theme/langue) ancres en bas.
import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router';
import { I18nProvider } from '../i18n/I18nProvider';
import { AuthProvider } from '../auth/AuthProvider';
import { RepositoryProvider } from '../data/RepositoryProvider';
import { AppShell } from './AppShell';
import { useTopBar, useTopBarActions, type TopBarAction, type TopBarConfig } from './TopBar';
import { outbox, purgeAllOfflineData, setOfflineUser } from '../data/offline';
import { recordRecentBase } from '../lib/recentBases';
import type { AuthBackend } from '../auth/backend';
import type { Profile, SessionUser } from '../auth/types';

beforeAll(() => {
  vi.stubEnv('VITE_OFFLINE_MODE', 'demo');
  vi.stubEnv('VITE_OFFLINE_ADMIN_ACK', 'true');
});
afterAll(() => vi.unstubAllEnvs());

function backendFor(profile: Profile, onSignOut?: () => void): AuthBackend {
  const user: SessionUser = { id: profile.id, email: 'x@demo.test' };
  return {
    configured: true,
    async getSession() { return user; },
    onAuthChange() { return () => {}; },
    async signIn() {},
    async signOut() { onSignOut?.(); },
    async fetchProfile() { return profile; },
    async sendPasswordReset() {},
    async updatePassword() {},
  } as unknown as AuthBackend;
}

// La deconnexion relit les files locales (IndexedDB) au clic avant d'ouvrir l'avertissement :
// le dialogue arrive apres cette lecture, plus lente quand toute la suite tourne en parallele.
const findUnsyncedDialog = () => screen.findByRole(
  'dialog', { name: 'Modifications locales non synchronisées' }, { timeout: 5000 },
);

function renderShell(
  profile: Profile,
  onSignOut?: () => void,
  initialEntry = '/',
  children: ReactNode = <p>CONTENU</p>,
) {
  localStorage.setItem('meddata:offline-cache-owner', profile.id);
  return render(
    <I18nProvider>
      <AuthProvider
        backend={backendFor(profile, onSignOut)}
        initializeOffline={async (userId) => {
          setOfflineUser(userId);
          return { previousOwner: userId, ownerChanged: false, recoveredSyncing: 0, errors: [] };
        }}
      >
        <RepositoryProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <AppShell>{children}</AppShell>
          </MemoryRouter>
        </RepositoryProvider>
      </AuthProvider>
    </I18nProvider>,
  );
}

describe('AppShell (UI-1, barre laterale)', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setOfflineUser(null);
  });

  test('medecin : navigation complete + bases recentes + profil en bas', async () => {
    setOfflineUser('u-med');
    recordRecentBase('b1', 'Gliomes 2026');
    renderShell({ id: 'u-med', fullName: 'Dr Mbassi', globalRole: 'medecin', language: 'fr' });

    expect(await screen.findByRole('link', { name: /Tableau de bord/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Groupes de recherche/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Mes jeux de variables/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Corbeille/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Synchronisation/ })).toBeInTheDocument();
    // Base recente de CE compte : elle est rendue apres la resolution asynchrone du profil.
    expect(await screen.findByRole('link', { name: /Gliomes 2026/ })).toBeInTheDocument();
    // Profil + deconnexion + contenu de la page.
    const profileName = screen.getByText('Dr Mbassi');
    expect(profileName).toBeInTheDocument();
    expect(profileName.closest('.surface-muted')).toBeInTheDocument();
    expect(screen.getByText('Médecin')).toHaveClass('font-medium', 'text-slate-600');
    expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeInTheDocument();
    expect(screen.getByText('CONTENU')).toBeInTheDocument();
    expect(screen.getByText('Ctrl K')).toHaveClass('text-slate-700');
    // Audit UI mobile, lot 0 : l'aide clavier est masquee sur ecran tactile (pointer: coarse).
    expect(screen.getByText('Ctrl K')).toHaveClass('keyboard-hint');
  });

  test('la navigation defile dans une zone distincte du profil et des reglages', async () => {
    renderShell({ id: 'u-layout', fullName: 'Dr Layout', globalRole: 'medecin', language: 'fr' });

    await screen.findByText('Dr Layout');
    const sidebar = screen.getByRole('complementary');
    const navigation = sidebar.querySelector('nav[aria-label="Navigation principale"]');
    expect(navigation).not.toBeNull();
    const scrollRegion = navigation?.parentElement;
    expect(scrollRegion).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto');
    const footer = scrollRegion?.nextElementSibling;
    expect(footer).toHaveClass('shrink-0');
    expect(footer).toContainElement(sidebar.querySelector('[aria-label="language"]'));
    expect(footer).toContainElement(sidebar.querySelector('[aria-label="Se déconnecter"]'));

    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    const drawer = screen.getByRole('dialog', { name: 'Ouvrir le menu' });
    const drawerNavigation = drawer.querySelector('nav[aria-label="Navigation principale"]');
    expect(drawerNavigation).not.toBeNull();
    const drawerScrollRegion = drawerNavigation?.parentElement;
    expect(drawerScrollRegion).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto');
    const drawerFooter = drawerScrollRegion?.nextElementSibling;
    expect(drawerFooter).toHaveClass('shrink-0');
    expect(drawerFooter).toContainElement(drawer.querySelector('[aria-label="language"]'));
    expect(drawerFooter).toContainElement(drawer.querySelector('[aria-label="Se déconnecter"]'));
  });

  test('l editeur peut masquer la barre laterale, regagne la largeur et conserve la saisie', async () => {
    const user = userEvent.setup();
    renderShell(
      { id: 'u-editor', fullName: 'Dr Editor', globalRole: 'medecin', language: 'fr' },
      undefined,
      '/bases/base-editor/template',
      <label>Valeur en cours <input defaultValue="saisie preservee" /></label>,
    );

    await screen.findByText('Dr Editor');
    const sidebar = screen.getByRole('complementary');
    const contentColumn = screen.getByRole('main').parentElement;
    const input = screen.getByRole('textbox', { name: 'Valeur en cours' });
    const editorHeader = document.querySelector('header');
    expect(sidebar).toHaveClass('lg:flex');
    expect(contentColumn).toHaveClass('lg:pl-60');
    expect(editorHeader).toHaveClass('relative');
    expect(editorHeader).not.toHaveClass('sticky');

    await user.click(screen.getByRole('button', { name: 'Masquer la barre latérale' }));

    expect(sidebar).toHaveClass('lg:hidden');
    // La gouttiere laissee libre est celle du bouton de reouverture, pas la largeur de la barre.
    expect(contentColumn).toHaveClass('lg:pl-20');
    expect(input).toHaveValue('saisie preservee');
    expect(sessionStorage.getItem('meddata:desktop-sidebar')).toBe('closed');
    expect(screen.getByRole('button', { name: 'Afficher la barre latérale' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Afficher la barre latérale' }));
    expect(sidebar).toHaveClass('lg:flex');
    expect(contentColumn).toHaveClass('lg:pl-60');
    expect(input).toHaveValue('saisie preservee');
    expect(screen.getByRole('button', { name: 'Masquer la barre latérale' })).toBeInTheDocument();

    // Le changement de route garde l état du shell et le footer de l aside reste ancré.
    await user.click(screen.getByRole('link', { name: /Groupes de recherche/ }));
    expect(sidebar).toHaveClass('lg:flex');
    expect(input).toHaveValue('saisie preservee');
    const navigation = sidebar.querySelector('nav[aria-label="Navigation principale"]');
    const scrollRegion = navigation?.parentElement;
    expect(scrollRegion?.nextElementSibling).toHaveClass('shrink-0');
    expect(scrollRegion?.nextElementSibling).toContainElement(sidebar.querySelector('[aria-label="language"]'));
    expect(scrollRegion?.nextElementSibling).toContainElement(sidebar.querySelector('[aria-label="Se déconnecter"]'));
  });

  test('la preference de barre laterale est restauree a la navigation suivante', async () => {
    sessionStorage.setItem('meddata:desktop-sidebar', 'closed');
    renderShell({ id: 'u-persist', fullName: 'Dr Persist', globalRole: 'medecin', language: 'fr' });

    await screen.findByText('Dr Persist');
    expect(screen.getByRole('complementary')).toHaveClass('lg:hidden');
    expect(screen.getByRole('button', { name: 'Afficher la barre latérale' })).toBeInTheDocument();
  });

  test('le parcours editeur sous /templates garde aussi l entete mobile dans le flux', async () => {
    renderShell({ id: 'u-templates', fullName: 'Dr Templates', globalRole: 'medecin', language: 'fr' }, undefined, '/templates');

    await screen.findByText('Dr Templates');
    const header = document.querySelector('header');
    expect(header).toHaveClass('relative');
    expect(header).not.toHaveClass('sticky', 'top-0');
  });

  test('curateur : navigation reduite (pool + synchro), pas de gabarits/groupes', async () => {
    renderShell({ id: 'u-cur', fullName: 'Curateur T', globalRole: 'curateur', language: 'fr' });
    expect(await screen.findByRole('link', { name: /Liste des requêtes/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Mes jeux de variables/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Groupes de recherche/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Corbeille/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /^Mode Terrain/ })).not.toBeInTheDocument();
  });

  test('saisisseur : barre laterale limitee au tableau de bord et a la synchronisation', async () => {
    renderShell({ id: 'u-mission', fullName: 'Saisie Fictive', globalRole: 'saisisseur', language: 'fr' });
    expect(await screen.findByRole('link', { name: /Tableau de bord/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Synchronisation/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Groupes de recherche/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Mes jeux de variables/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Comptes de mission/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Corbeille/ })).not.toBeInTheDocument();
    // Lot 8 : sa base n'a deja qu'un onglet, le mode Terrain n'a rien a lui retirer.
    expect(screen.queryByRole('switch', { name: 'Mode Terrain' })).not.toBeInTheDocument();
  });

  // Audit UI mobile, lot 8 : le mode Terrain se regle dans le menu, pour cet appareil seulement.
  test('medecin : l interrupteur Terrain est en bas du menu et se retient sur l appareil', async () => {
    renderShell({ id: 'u-terrain', fullName: 'Dr Terrain', globalRole: 'medecin', language: 'fr' });
    await screen.findByText('Dr Terrain');
    const sidebar = screen.getByRole('complementary');
    const toggle = within(sidebar).getByRole('switch', { name: /^Mode Terrain/ });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toHaveAccessibleDescription('Dans une base : Patients d’abord, le reste dans « Plus ».');
    expect(toggle.closest('.shrink-0')).toContainElement(sidebar.querySelector('[aria-label="Se déconnecter"]'));

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(localStorage.getItem('meddata:terrain')).toBe('1');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(localStorage.getItem('meddata:terrain')).toBeNull();
  });

  test('logout avec outbox vide se deconnecte sans confirmation', async () => {
    await purgeAllOfflineData();
    const signedOut = vi.fn();
    renderShell({ id: 'logout-empty', fullName: 'Dr Empty', globalRole: 'medecin', language: 'fr' }, signedOut);
    await screen.findByText('Dr Empty');
    await userEvent.click(screen.getByRole('button', { name: /Se d.connecter/ }));
    await waitFor(() => expect(signedOut).toHaveBeenCalledTimes(1));
  });

  test('logout avec outbox non vide avertit, permet d annuler puis exige la destruction explicite', async () => {
    await purgeAllOfflineData();
    const signedOut = vi.fn();
    renderShell({ id: 'logout-full', fullName: 'Dr Full', globalRole: 'medecin', language: 'fr' }, signedOut);
    await screen.findByText('Dr Full');
    await act(async () => {
      await outbox.put({
        id: 'logout-entry', dataType: 'analytic_outbox', baseId: 'b', patientId: 'p', encounterId: 'e', data: { score: 3 },
        reason: 'locale', validationStatus: 'draft', baseUpdatedAt: null, createdAt: Date.now(), expiresAt: Date.now() + 60_000,
        state: 'rejected', ownerUserId: 'logout-full', attemptCount: 1, lastError: 'permission denied',
      });
    });
    await waitFor(() => expect(screen.getAllByText('1').length).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole('button', { name: /Se d.connecter/ }));
    expect(await findUnsyncedDialog()).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(signedOut).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /Se d.connecter/ }));
    await findUnsyncedDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Détruire et se déconnecter' }));
    await waitFor(() => expect(signedOut).toHaveBeenCalledTimes(1));
  });

  // O6 : un patient cree hors-ligne, encore en attente, est detruit par la deconnexion. Il doit
  // declencher le meme avertissement que les modifications (sinon perte silencieuse).
  test('logout avec un patient cree hors-ligne en attente avertit avant la destruction', async () => {
    await purgeAllOfflineData();
    const signedOut = vi.fn();
    renderShell({ id: 'logout-intake', fullName: 'Dr Intake', globalRole: 'medecin', language: 'fr' }, signedOut);
    await screen.findByText('Dr Intake');
    await act(async () => {
      const createdAt = Date.now();
      await outbox.put({
        dataType: 'intake_outbox', kind: 'patient_create', id: 'intake-logout', baseId: 'b', state: 'pending',
        fingerprint: 'f', localPatientId: 'local-1',
        payload: { code: 'OFF-1', fullName: 'Fictif Un', dateOfBirth: '1990-01-01', permanentData: {} },
        createdAt, expiresAt: createdAt + 60_000, attemptCount: 0, ownerUserId: 'logout-intake',
      } as unknown as Parameters<typeof outbox.put>[0]);
    });
    await userEvent.click(screen.getByRole('button', { name: /Se d.connecter/ }));
    expect(await findUnsyncedDialog()).toBeInTheDocument();
    expect(signedOut).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Détruire et se déconnecter' }));
    await waitFor(() => expect(signedOut).toHaveBeenCalledTimes(1));
  });

  test('logout juste apres une saisie hors ligne : la file est relue au clic, rien n est detruit sans avertir', async () => {
    // La liste affichee se met a jour apres une lecture asynchrone ; on la fige ici pour
    // reproduire un clic qui arrive avant elle.
    const offlineIntake = await import('../data/offlineIntake');
    const stale = vi.spyOn(offlineIntake, 'useIntakeQueue').mockReturnValue([]);
    const visible = vi.spyOn(offlineIntake.intakeQueue, 'visible').mockResolvedValue([
      { kind: 'patient_create', id: 'intake-race', state: 'pending' } as unknown as Awaited<ReturnType<typeof offlineIntake.intakeQueue.visible>>[number],
    ]);
    await purgeAllOfflineData();
    const signedOut = vi.fn();
    renderShell({ id: 'logout-race', fullName: 'Dr Course', globalRole: 'medecin', language: 'fr' }, signedOut);
    await screen.findByText('Dr Course');
    await userEvent.click(screen.getByRole('button', { name: /Se d.connecter/ }));
    expect(await findUnsyncedDialog()).toBeInTheDocument();
    expect(signedOut).not.toHaveBeenCalled();
    stale.mockRestore();
    visible.mockRestore();
  });

  // D2 : le tiroir mobile est une modale (aria-modal). Sans verrou, la page defilait derriere,
  // la barre d'adresse mobile se repliait et un espace vide apparaissait sous le panneau.
  test('le tiroir mobile verrouille le defilement de la page puis le restaure', async () => {
    setOfflineUser('u-med');
    renderShell({ id: 'u-med', fullName: 'Dr Mbassi', globalRole: 'medecin', language: 'fr' });
    await screen.findByRole('link', { name: /Tableau de bord/ });
    expect(document.body.style.overflow).toBe('');

    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    expect(screen.getByRole('dialog', { name: 'Ouvrir le menu' })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(document.body.style.overflow).toBe(''));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

// Audit UI mobile, lot 1 (T1-B) : un ecran inscrit son contexte dans la barre haute mobile
// (retour ou fermeture + ce qu'on consulte) a la place du logo, et le retire en partant.
function ContextPage({ config, actions = null }: { config: TopBarConfig; actions?: TopBarAction[] | null }) {
  useTopBar(config);
  useTopBarActions(actions);
  return <p>PAGE</p>;
}

describe('AppShell — barre haute contextuelle (T1-B)', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setOfflineUser(null);
  });

  test('un écran de base remplace le logo par le retour et son nom', async () => {
    setOfflineUser('u-ctx');
    renderShell({ id: 'u-ctx', fullName: 'Dr Contexte', globalRole: 'medecin', language: 'fr' }, undefined, '/bases/b1',
      <ContextPage config={{ title: 'Gliomes 2026', backTo: '/', backLabel: 'Retour : Tableau de bord' }} />);
    await screen.findByText('Dr Contexte');

    const header = within(document.querySelector('header')!);
    expect(header.getByRole('link', { name: 'Retour : Tableau de bord' })).toHaveAttribute('href', '/');
    expect(header.getByText('Gliomes 2026')).toBeInTheDocument();
    expect(header.queryByText('Registre clinique')).not.toBeInTheDocument();
    expect(header.getByRole('button', { name: 'Ouvrir le menu' })).toBeInTheDocument();
    expect(document.querySelector('header')).toHaveClass('sticky', 'top-0');
  });

  test('un formulaire affiche ✕, qui annule, et libère la hauteur en laissant la barre défiler', async () => {
    const onClose = vi.fn();
    setOfflineUser('u-form');
    renderShell({ id: 'u-form', fullName: 'Dr Formulaire', globalRole: 'medecin', language: 'fr' }, undefined, '/bases/b1/patients/new',
      <ContextPage config={{ title: 'Nouveau patient', onClose, scrolls: true }} />);
    await screen.findByText('Dr Formulaire');

    const header = document.querySelector('header')!;
    expect(header).toHaveClass('relative');
    expect(header).not.toHaveClass('sticky');
    await userEvent.click(within(header).getByRole('button', { name: 'Annuler' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(within(header).getByText('Nouveau patient')).toBeInTheDocument();
  });

  // Lot 2 : les actions secondaires d'un ecran se rangent dans « ⋯ », a cote du menu.
  test('les actions secondaires se rangent dans ⋯ et s’y déclenchent', async () => {
    const importer = vi.fn();
    setOfflineUser('u-actions');
    renderShell({ id: 'u-actions', fullName: 'Dr Actions', globalRole: 'medecin', language: 'fr' }, undefined, '/bases/b1',
      <ContextPage
        config={{ title: 'Gliomes 2026', backTo: '/' }}
        actions={[{ label: 'Importer', onSelect: importer }, { label: 'Préparer la saisie hors-ligne', onSelect: vi.fn(), disabled: true }]}
      />);
    await screen.findByText('Dr Actions');

    const header = within(document.querySelector('header')!);
    const more = header.getByRole('button', { name: 'Plus d’actions' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(more);
    expect(header.getByRole('button', { name: 'Préparer la saisie hors-ligne' })).toBeDisabled();
    await userEvent.click(header.getByRole('button', { name: 'Importer' }));
    expect(importer).toHaveBeenCalledTimes(1);
    expect(more).toHaveAttribute('aria-expanded', 'false');
  });

  test('sans écran inscrit, la barre garde le logo', async () => {
    setOfflineUser('u-logo');
    renderShell({ id: 'u-logo', fullName: 'Dr Logo', globalRole: 'medecin', language: 'fr' });
    await screen.findByText('Dr Logo');
    const header = within(document.querySelector('header')!);
    expect(header.getByRole('link', { name: 'Registre clinique' })).toHaveAttribute('href', '/');
    expect(header.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument();
    expect(header.queryByRole('button', { name: 'Plus d’actions' })).not.toBeInTheDocument();
  });
});

describe('AppShell : tiroir mobile', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setOfflineUser(null);
    vi.unstubAllGlobals();
    document.body.style.overflow = '';
  });

  function GoElsewhere() {
    const navigate = useNavigate();
    return <button type="button" onClick={() => navigate('/templates')}>Aller ailleurs</button>;
  }

  test('une navigation hors du tiroir (retour arriere) le ferme et libere le defilement', async () => {
    setOfflineUser('u-drawer');
    renderShell({ id: 'u-drawer', fullName: 'Dr Drawer', globalRole: 'medecin', language: 'fr' }, undefined, '/', <GoElsewhere />);
    await screen.findByText('Dr Drawer');
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    expect(screen.getByRole('dialog', { name: 'Ouvrir le menu' })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    await userEvent.click(screen.getByRole('button', { name: 'Aller ailleurs' }));
    expect(screen.queryByRole('dialog', { name: 'Ouvrir le menu' })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
  });

  test('passer en grand ecran (tablette tournee) ferme le tiroir masque', async () => {
    const listeners = new Set<() => void>();
    const media = {
      matches: false,
      media: '(min-width: 1024px)',
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    };
    vi.stubGlobal('matchMedia', (query: string) => (query === '(min-width: 1024px)'
      ? media
      : { matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    setOfflineUser('u-rotate');
    renderShell({ id: 'u-rotate', fullName: 'Dr Rotate', globalRole: 'medecin', language: 'fr' });
    await screen.findByText('Dr Rotate');
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    expect(document.body.style.overflow).toBe('hidden');
    act(() => {
      media.matches = true;
      listeners.forEach((listener) => listener());
    });
    expect(screen.queryByRole('dialog', { name: 'Ouvrir le menu' })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
    expect(listeners.size).toBe(0);
  });
});

describe('AppShell : bandeau hors connexion quand le mode hors-ligne est interdit', () => {
  afterEach(() => {
    vi.stubEnv('VITE_OFFLINE_MODE', 'demo');
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
    localStorage.clear();
    sessionStorage.clear();
    setOfflineUser(null);
  });

  // Ce bandeau etait ecrit en dur, en francais et sans accents, meme en anglais.
  test('le bandeau suit la langue choisie', async () => {
    vi.stubEnv('VITE_OFFLINE_MODE', 'disabled');
    localStorage.setItem('registre.lang', 'en');
    setOfflineUser('u-en');
    renderShell({ id: 'u-en', fullName: 'Dr English', globalRole: 'medecin', language: 'en' });
    await screen.findByText('Dr English');
    act(() => {
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
      window.dispatchEvent(new Event('offline'));
    });
    expect(await screen.findByText('Offline: local storage of medical data is disabled by the security policy.'))
      .toBeInTheDocument();
    expect(screen.queryByText(/stockage local/)).not.toBeInTheDocument();
  });
});
