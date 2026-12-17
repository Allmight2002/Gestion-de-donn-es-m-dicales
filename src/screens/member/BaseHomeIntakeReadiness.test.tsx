// @vitest-environment jsdom
// Preuves navigateur — « Saisie hors-ligne prête » ne s'affichait qu'au vu du contexte telecharge.
// Au premier passage, le service worker est encore en installation : l'application ne
// rouvrait pas sans reseau malgre l'annonce. L'etat « prete » attend desormais la coquille.
import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { BaseHome } from './BaseHome';
import { setOfflineUser } from '../../data/offline';
import { intakeContextCache } from '../../data/offlineIntake';
import type { BaseRepository, BaseListing } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type { PatientRepository } from '../../data/patients';
import type { AppShellReadiness } from '../../pwa/appShell';

const checkAppShellReady = vi.fn<() => Promise<AppShellReadiness>>();
vi.mock('../../pwa/appShell', () => ({ checkAppShellReady: () => checkAppShellReady() }));

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ profile: { id: 'u', fullName: 'M', globalRole: 'medecin', language: 'fr' }, user: { id: 'u', email: null }, signOut: () => {} }),
}));

const BASE_ID = 'b-shell';
const listing: BaseListing = {
  base: { id: BASE_ID, name: 'Registre fictif', specialty: 'neuro', ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner',
  permissions: { canViewIdentity: false, canViewRawDocuments: false, canEditStructuredData: true, canExportData: false, canManageAccess: false },
  templateName: 'Gabarit fictif',
  versionNumber: 1,
};
const bases = { async getBase() { return listing; } } as unknown as BaseRepository;
const templates = {
  async getVersion() {
    return { version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const }, fields: [], rules: [] };
  },
} as unknown as TemplateRepository;
const patients = { async listPatientsPage() { return { rows: [], total: 0 }; } } as unknown as PatientRepository;

function renderHome() {
  window.localStorage.setItem('registre.lang', 'fr');
  return render(
    <I18nProvider>
      <RepositoryProvider bases={bases} templates={templates} patients={patients}>
        <MemoryRouter initialEntries={[`/bases/${BASE_ID}`]}>
          <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

async function prepare() {
  renderHome();
  const [button] = await screen.findAllByRole('button', { name: 'Préparer la saisie hors-ligne' });
  await userEvent.click(button);
}

const READY = /Saisie hors-ligne prête/;

beforeAll(() => {
  vi.stubEnv('VITE_OFFLINE_MODE', 'demo');
  vi.stubEnv('VITE_OFFLINE_ADMIN_ACK', 'true');
  vi.stubEnv('VITE_OFFLINE_INTAKE', 'demo');
  setOfflineUser('shell-web-user');
});

beforeEach(async () => {
  checkAppShellReady.mockReset();
  await intakeContextCache.remove(BASE_ID);
});

afterAll(async () => {
  await intakeContextCache.remove(BASE_ID);
  setOfflineUser(null);
  vi.unstubAllEnvs();
});

describe('saisie hors-ligne : « prête » suppose une coquille applicative prouvée', () => {
  test('coquille non activee : pas de « prête », le manque est dit avec une nouvelle verification', async () => {
    checkAppShellReady.mockResolvedValue({ ready: false, missing: ['not_activated'] });
    await prepare();

    expect(await screen.findByText('Préparation hors-ligne incomplète')).toBeInTheDocument();
    expect(screen.getByText('L’installation de l’application n’est pas terminée.')).toBeInTheDocument();
    expect(screen.queryByText(READY)).toBeNull();

    // Une fois l'installation terminee, la reverification suffit a annoncer « prête ».
    checkAppShellReady.mockResolvedValue({ ready: true, missing: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Vérifier à nouveau' }));
    expect(await screen.findByText(READY)).toBeInTheDocument();
    expect(screen.queryByText('Préparation hors-ligne incomplète')).toBeNull();
  });

  test('coquille prete : « prête » apparait, sans bandeau', async () => {
    checkAppShellReady.mockResolvedValue({ ready: true, missing: [] });
    await prepare();

    expect(await screen.findByText(READY)).toBeInTheDocument();
    expect(screen.queryByText('Préparation hors-ligne incomplète')).toBeNull();
    await waitFor(() => expect(checkAppShellReady).toHaveBeenCalled());
  });

  test('pendant la verification, l ecran dit qu il verifie au lieu d annoncer « prête »', async () => {
    checkAppShellReady.mockReturnValue(new Promise(() => {}));
    await prepare();

    expect(await screen.findByText('Vérification…')).toBeInTheDocument();
    expect(screen.queryByText(READY)).toBeNull();
  });
});
