// @vitest-environment jsdom
// Tests de rendu de l'etape 6 (patient) avec repositories INJECTES.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { NewPatient } from './NewPatient';
import { BaseHome } from './BaseHome';
import type { BaseRepository, BaseListing } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import { escapeLikePattern } from '../../data/patients';
import type { PatientRepository, PatientListItem, PatientListQuery, NewPatientInput } from '../../data/patients';
import type { TemplateField } from '../../data/types';
import type { ViewPreferenceRepository } from '../../data/viewPreferences';
import { offlineCache, type OfflineSnapshot } from '../../data/offline';
import { setBirthDate } from '../../../test/helpers/date-picker';
import { TopBarRegistryProvider, useTopBarRegistry } from '../../components/TopBar';
import type { ReactNode } from 'react';

// NewPatient lit le role global (la voie curation est fermee aux comptes de mission).
vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ profile: { id: 'u', fullName: 'M', globalRole: 'medecin', language: 'fr' }, user: { id: 'u', email: null }, signOut: () => {} }),
}));

const ALL_PERMS = {
  canViewIdentity: true, canViewRawDocuments: true, canEditStructuredData: true,
  canExportData: true, canManageAccess: true,
};

const baseListing: BaseListing = {
  base: { id: 'b1', name: 'Registre Neuro', specialty: 'neuro', ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner',
  permissions: ALL_PERMS,
  templateName: 'Neurochirurgie',
  versionNumber: 1,
};

function field(p: Partial<TemplateField> & Pick<TemplateField, 'fieldKey' | 'label' | 'scope' | 'type'>): TemplateField {
  return {
    id: p.fieldKey,
    section: 'clinique',
    unit: null,
    allowedValues: null,
    required: false,
    minValue: null,
    maxValue: null,
    allowMissingCodes: true,
    displayOrder: 0,
    ...p,
  };
}

const baseRepo = { async getBase() { return baseListing; } } as unknown as BaseRepository;

const templateRepo = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [
        field({ fieldKey: 'sexe', label: 'Sexe', scope: 'patient', type: 'select', allowedValues: ['M', 'F'] }),
        field({ fieldKey: 'birth_year', label: 'Annee de naissance', scope: 'patient', type: 'integer', displayOrder: 1 }),
        field({ fieldKey: 'glasgow_score', label: 'Glasgow', scope: 'encounter', type: 'integer' }),
      ],
      rules: [],
    };
  },
} as unknown as TemplateRepository;

describe('NewPatient', () => {
  test('affiche identite + champs permanents (scope=patient seulement) et cree le patient', async () => {
    const user = userEvent.setup();
    const createPatient = vi.fn(async (_baseId: string, _input: NewPatientInput) => ({ id: 'p1', code: 'P-0001' }));
    const patientRepo = {
      async listPatients() { return []; },
      async findIdentityMatches() { return []; },
      createPatient,
    } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={templateRepo} patients={patientRepo}>
          <MemoryRouter initialEntries={['/bases/b1/patients/new']}>
            <Routes>
              <Route path="/bases/:id/patients/new" element={<NewPatient />} />
              <Route path="/bases/:id/patients/:patientId" element={<div>FICHE PAGE</div>} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    // Champ identite + champ permanent scope=patient affiches ; champ rencontre absent.
    expect(await screen.findByText('Nom complet')).toBeInTheDocument();
    expect(screen.getByText('Sexe')).toBeInTheDocument();
    expect(screen.getByText('Annee de naissance')).toBeInTheDocument();
    expect(screen.queryByText('Glasgow')).toBeNull();

    await user.type(screen.getByLabelText('Nom complet'), 'Marie Test');
    await setBirthDate('1995-04-03');
    await user.type(screen.getByLabelText('Téléphone'), '+235 61 00 00 00');
    await user.type(screen.getByLabelText('Adresse'), 'Adresse fictive');
    await user.type(screen.getByLabelText('Identifiant externe'), 'EXT-FICTIF-1');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le patient' }));

    expect(await screen.findByText('FICHE PAGE')).toBeInTheDocument();
    expect(createPatient).toHaveBeenCalledTimes(1);
    expect(createPatient.mock.calls[0][1]).toMatchObject({
      fullName: 'Marie Test',
      dateOfBirth: '1995-04-03',
      phone: '+235 61 00 00 00',
      address: 'Adresse fictive',
      externalIdentifier: 'EXT-FICTIF-1',
    });
    expect(createPatient.mock.calls[0][1]).not.toHaveProperty('code');
  });

  test('masque toute la zone identite sans option et envoie des valeurs nominatives nulles', async () => {
    const withoutIdentity: BaseListing = {
      ...baseListing,
      role: 'editor',
      permissions: { ...ALL_PERMS, canViewIdentity: false, canEditStructuredData: false },
      canCreateStructuredData: true,
      expiresAt: '2099-01-01T00:00:00Z',
    };
    const bases = { async getBase() { return withoutIdentity; } } as unknown as BaseRepository;
    const createPatient = vi.fn(async (_baseId: string, _input: NewPatientInput) => ({ id: 'p1', code: 'P-0001' }));
    const patients = { async listPatients() { return []; }, createPatient } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={bases} templates={templateRepo} patients={patients}>
          <MemoryRouter initialEntries={['/bases/b1/patients/new']}>
            <Routes>
              <Route path="/bases/:id/patients/new" element={<NewPatient />} />
              <Route path="/bases/:id/patients/:patientId" element={<div>FICHE PAGE</div>} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    await screen.findByText('Sexe');
    expect(screen.queryByRole('group', { name: 'Identité (zone restreinte)' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Nom complet')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le patient' }));
    await waitFor(() => expect(createPatient).toHaveBeenCalledTimes(1));
    expect(createPatient.mock.calls[0][1]).toMatchObject({
      fullName: null,
      dateOfBirth: null,
      phone: null,
      address: null,
      externalIdentifier: null,
    });
  });

  test('groupe les variables permanentes, masque les sections vides et conserve les variables sans section', async () => {
    const patientRepo = { async listPatients() { return []; } } as unknown as PatientRepository;
    const sectionsTemplateRepo = {
      async getVersion() {
        return {
          version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
          fields: [
            field({ fieldKey: 'symptome', label: 'Symptome', scope: 'patient', type: 'text', section: 'clinique' }),
            field({ fieldKey: 'imagerie', label: 'Imagerie', scope: 'patient', type: 'text', section: 'paraclinique', displayOrder: 1 }),
            { ...field({ fieldKey: 'historique', label: 'Variable historique', scope: 'patient', type: 'text', displayOrder: 2 }), section: undefined } as unknown as TemplateField,
          ],
          rules: [],
        };
      },
    } as unknown as TemplateRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={sectionsTemplateRepo} patients={patientRepo}>
          <MemoryRouter initialEntries={['/bases/b1/patients/new']}>
            <Routes>
              <Route path="/bases/:id/patients/new" element={<NewPatient />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    // La saisie s'ouvre un bloc a la fois : on demande tous les blocs pour lire le regroupement.
    await userEvent.click(await screen.findByLabelText('Un bloc à la fois'));
    const clinique = await screen.findByRole('group', { name: 'Clinique' });
    const paraclinique = screen.getByRole('group', { name: 'Paraclinique' });
    const other = screen.getByRole('group', { name: 'Autre' });
    expect(within(clinique).getByText('Symptome')).toBeInTheDocument();
    expect(within(paraclinique).getByText('Imagerie')).toBeInTheDocument();
    expect(within(other).getByText('Variable historique')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Biologie' })).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('group', { name: /^(Clinique|Biologie|Paraclinique|Autre)$/ })
        .map((group) => document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent),
    ).toEqual(['Clinique', 'Paraclinique', 'Autre']);
  });

  test('enregistre la proposition d un diagnostic permanent dans le champ compagnon seulement', async () => {
    const user = userEvent.setup();
    const createPatient = vi.fn(async (_baseId: string, _input: NewPatientInput) => ({ id: 'p1', code: 'P-0001' }));
    const terminologyTemplateRepo = {
      async getVersion() {
        return {
          version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
          fields: [
            field({ fieldKey: 'diagnostic', label: 'Diagnostic', scope: 'patient', type: 'terminology', required: true }),
            field({ fieldKey: 'diagnostic_autre', label: 'Diagnostic — valeur proposée', scope: 'patient', type: 'text', displayOrder: 1 }),
          ],
          rules: [],
        };
      },
    } as unknown as TemplateRepository;
    const patientRepo = {
      async listPatients() { return []; },
      async findIdentityMatches() { return []; },
      createPatient,
    } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={terminologyTemplateRepo} patients={patientRepo} terminology={{
          search: async () => [], activeRelease: async () => null, listEntries: async () => ({ entries: [], total: 0 }),
        } as never}>
          <MemoryRouter initialEntries={['/bases/b1/patients/new']}>
            <Routes>
              <Route path="/bases/:id/patients/new" element={<NewPatient />} />
              <Route path="/bases/:id/patients/:patientId" element={<div>FICHE PAGE</div>} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    await screen.findByLabelText('Diagnostic');
    await user.click(await screen.findByLabelText('Un bloc à la fois'));
    expect(screen.queryByLabelText('Diagnostic — valeur proposée')).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Diagnostic absent du référentiel' }));
    await user.type(screen.getByRole('textbox', { name: 'Décrivez le diagnostic introuvable :' }), 'Diagnostic fictif rare');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le patient' }));

    expect(await screen.findByText('FICHE PAGE')).toBeInTheDocument();
    expect(createPatient).toHaveBeenCalledWith('b1', expect.objectContaining({
      permanentData: { diagnostic_autre: 'Diagnostic fictif rare' },
    }));
    expect(createPatient.mock.calls[0][1].permanentData).not.toHaveProperty('diagnostic');
  });
});

describe('BaseHome (liste patients)', () => {
  // Les reglages de la base (copie hors-ligne, modele d'observation, suppression) sont
  // desormais testes dans BaseSettings.test.tsx : l'en-tete ne porte plus que la saisie.
  test('pilote Nouveau patient par la permission de creation, y compris dans l etat vide', async () => {
    const creatorListing: BaseListing = {
      ...baseListing,
      role: 'editor',
      permissions: { ...ALL_PERMS, canEditStructuredData: false, canManageAccess: false },
      canCreateStructuredData: true,
      expiresAt: '2099-01-01T00:00:00Z',
    };
    const bases = { async getBase() { return creatorListing; } } as unknown as BaseRepository;
    const patients = { async listPatientsPage() { return { rows: [], total: 0 }; } } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={bases} templates={templateRepo} patients={patients}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    // En-tete : le « + Nouveau patient » ; etat vide : les deux facons de commencer.
    expect(await screen.findAllByRole('button', { name: 'Nouveau patient' })).toHaveLength(1);
    expect(screen.getByText('Aucun patient pour l’instant.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nouvelle entrée/ })).toBeInTheDocument();
  });

  test('ne promet pas Nouveau patient a un lecteur sans permission de creation', async () => {
    const readerListing: BaseListing = {
      ...baseListing,
      role: 'viewer',
      permissions: { ...ALL_PERMS, canEditStructuredData: false, canManageAccess: false },
      canCreateStructuredData: false,
    };
    const bases = { async getBase() { return readerListing; } } as unknown as BaseRepository;
    const patients = { async listPatientsPage() { return { rows: [], total: 0 }; } } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={bases} templates={templateRepo} patients={patients}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('Aucun patient dans cette base.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nouveau patient' })).not.toBeInTheDocument();
  });

  // Audit UI mobile, lot 0 — l'encadre repetait « Préparer la saisie hors-ligne » deux fois :
  // une fois comme etat, une fois comme bouton.
  test('la saisie hors-ligne non preparee ne propose que son bouton, sans repeter le libelle', async () => {
    vi.stubEnv('VITE_OFFLINE_MODE', 'demo');
    vi.stubEnv('VITE_OFFLINE_ADMIN_ACK', 'true');
    vi.stubEnv('VITE_OFFLINE_INTAKE', 'demo');
    try {
      const bases = { async getBase() { return baseListing; } } as unknown as BaseRepository;
      const patients = { async listPatientsPage() { return { rows: [], total: 0 }; } } as unknown as PatientRepository;

      render(
        <I18nProvider>
          <RepositoryProvider bases={bases} templates={templateRepo} patients={patients}>
            <MemoryRouter initialEntries={['/bases/b1']}>
              <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
            </MemoryRouter>
          </RepositoryProvider>
        </I18nProvider>,
      );

      expect(await screen.findByRole('button', { name: 'Préparer la saisie hors-ligne' })).toBeInTheDocument();
      expect(screen.getAllByText('Préparer la saisie hors-ligne')).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test('masque la creation et l actualisation hors-ligne pour un acces a echeance mais garde le retrait', async () => {
    const snapshot: OfflineSnapshot = {
      dataType: 'analytic_snapshot',
      baseId: 'b1',
      baseName: 'Registre Neuro',
      templateVersionId: 'v1',
      fields: [],
      patients: [],
      cachedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    };
    const cached = vi.spyOn(offlineCache, 'get').mockResolvedValue(snapshot);
    const expiringListing: BaseListing = {
      ...baseListing,
      role: 'editor',
      permissions: { ...ALL_PERMS, canEditStructuredData: false, canManageAccess: false },
      canCreateStructuredData: true,
      expiresAt: '2099-01-01T00:00:00Z',
    };
    const bases = { async getBase() { return expiringListing; } } as unknown as BaseRepository;
    const patients = { async listPatientsPage() { return { rows: [], total: 0 }; } } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={bases} templates={templateRepo} patients={patients}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    expect(await screen.findByRole('button', { name: 'Retirer' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rendre disponible hors-ligne' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actualiser la copie hors-ligne' })).not.toBeInTheDocument();
    cached.mockRestore();
  });

  test('affiche une valeur de terminologie par son libelle dans la liste', async () => {
    const terminologyTemplateRepo = {
      async getVersion() {
        return {
          version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
          fields: [field({ fieldKey: 'diagnostic', label: 'Diagnostic', scope: 'patient', type: 'terminology' })],
          rules: [],
        };
      },
    } as unknown as TemplateRepository;
    const patient: PatientListItem = {
      id: 'p-terminology',
      code: 'P-TERMINOLOGY',
      templateVersionId: 'v1',
      data: { diagnostic: { code: 'C71.9', label: 'Glioblastome' } },
      validationStatus: 'curated',
      identity: null,
    };
    const patientRepo = {
      async listPatientsPage() { return { rows: [patient], total: 1 }; },
    } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={terminologyTemplateRepo} patients={patientRepo}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes>
              <Route path="/bases/:id" element={<BaseHome />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('Glioblastome')).toBeInTheDocument();
    expect(screen.queryByText('[object Object]')).not.toBeInTheDocument();
  });

  test('purge les patients precedents si la nouvelle base echoue a charger sa liste', async () => {
    const baseB: BaseListing = {
      ...baseListing,
      base: { ...baseListing.base, id: 'b2', name: 'Registre Cardio' },
    };
    const bases = {
      async getBase(baseId: string) { return baseId === 'b2' ? baseB : baseListing; },
    } as unknown as BaseRepository;
    const patientA: PatientListItem = {
      id: 'p-a', code: 'PATIENT-BASE-A', templateVersionId: 'v1', data: {},
      validationStatus: 'curated', identity: null,
    };
    const patients = {
      async listPatientsPage(baseId: string) {
        if (baseId === 'b2') throw new Error('Liste B indisponible');
        return { rows: [patientA], total: 1 };
      },
    } as unknown as PatientRepository;
    function SwitchableBaseHome() {
      const navigate = useNavigate();
      return (
        <>
          <button onClick={() => navigate('/bases/b2')}>Ouvrir base B</button>
          <BaseHome />
        </>
      );
    }

    render(
      <I18nProvider>
        <RepositoryProvider bases={bases} templates={templateRepo} patients={patients}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes>
              <Route path="/bases/:id" element={<SwitchableBaseHome />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('PATIENT-BASE-A')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir base B' }));
    expect(await screen.findByText('Registre Cardio')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Liste B indisponible');
    expect(screen.queryByText('PATIENT-BASE-A')).not.toBeInTheDocument();
  });

  test('une erreur de liste ne transforme pas une base accessible en Page introuvable', async () => {
    const patientRepo = {
      async listPatientsPage() { throw new Error('Liste temporairement indisponible'); },
    } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={templateRepo} patients={patientRepo}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes>
              <Route path="/bases/:id" element={<BaseHome />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('Registre Neuro')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Liste temporairement indisponible');
    expect(screen.queryByText('Page introuvable')).not.toBeInTheDocument();
  });

  test('liste PSEUDONYMISEE (§5.8) : affiche le code, JAMAIS le nom (meme si le repo en fournit un)', async () => {
    // Le repo renvoie volontairement une identite : on verifie que la liste ne l'expose PAS
    // (le nom n'est revele que sur la fiche patient, ou la consultation est journalisee).
    const list: PatientListItem[] = [
      {
        id: 'p1', code: 'P-0001', templateVersionId: 'v1', data: { sexe: 'M', birth_year: 1980 }, validationStatus: 'curated',
        identity: { fullName: 'Jean Avec', dateOfBirth: null, phone: null, address: null, externalIdentifier: null },
      },
      { id: 'p2', code: 'P-0002', templateVersionId: 'v1', data: { sexe: 'F', birth_year: 1990 }, validationStatus: 'curated', identity: null },
    ];
    const patientRepo = { async listPatientsPage() { return { rows: list, total: list.length }; }, async createPatient() { return { id: '', code: '' }; } } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={templateRepo} patients={patientRepo}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes>
              <Route path="/bases/:id" element={<BaseHome />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    expect(screen.getByText('P-0002')).toBeInTheDocument();
    expect(screen.queryByText('Jean Avec')).toBeNull();          // le nom n'apparait jamais dans la liste
    expect(screen.queryByText('(identité masquée)')).toBeNull(); // plus de colonne identite du tout
  });

  test('pagine : affiche "1–20 sur 25" et charge la page suivante', async () => {
    const pageRow = (n: number): PatientListItem => ({
      id: `p${n}`, code: `P-${String(n).padStart(4, '0')}`, templateVersionId: 'v1', data: {}, validationStatus: 'curated', identity: null,
    });
    const listPatientsPage = vi.fn(async (_b: string, limit: number, offset: number, options?: PatientListQuery) => ({
      rows: Array.from({ length: Math.min(limit, 25 - offset) }, (_, i) => pageRow(offset + i + 1)),
      total: 25,
      options,
    }));
    const patientRepo = { listPatientsPage, async createPatient() { return { id: '', code: '' }; } } as unknown as PatientRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={templateRepo} patients={patientRepo}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes>
              <Route path="/bases/:id" element={<BaseHome />} />
              <Route path="/bases/:id/patients/:patientId" element={<div>FICHE</div>} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    // UX-12(a) : la pagination est accessible en tete ET en pied de liste ; les deux reperes
    // portent un nom distinct, donc chaque commande reste designable sans ambiguite.
    expect(await screen.findByText('1–20 sur 25')).toBeInTheDocument();
    expect(screen.getByText('Page 1 sur 2 — 25 patient(s)')).toBeInTheDocument();
    expect(screen.getByText('P-0001')).toBeInTheDocument();
    const bas = screen.getByRole('navigation', { name: 'Pagination, bas de liste' });
    await userEvent.click(within(bas).getByRole('button', { name: 'Suivant' }));
    expect(await screen.findByText('21–25 sur 25')).toBeInTheDocument();
    expect(listPatientsPage.mock.calls.some(([, , offset]) => offset === 20)).toBe(true);
    // Le tri et la recherche voyagent avec la page : le serveur filtre AVANT de paginer.
    expect(listPatientsPage.mock.calls.every(([, , , options]) => options?.sort?.field === 'created_at')).toBe(true);
  });

  // UX-12(a)/(b) — contexte de base, recherche et tri resolus par le serveur.
  const listRow = (n: number): PatientListItem => ({
    id: `p${n}`, code: `P-${String(n).padStart(4, '0')}`, templateVersionId: 'v1', data: { sexe: 'M', birth_year: 1980 },
    validationStatus: 'curated', identity: null,
  });

  function renderList(
    patients: PatientRepository,
    bases: BaseRepository = baseRepo,
    viewPreferences?: ViewPreferenceRepository,
  ) {
    return render(
      <I18nProvider>
        <RepositoryProvider bases={bases} templates={templateRepo} patients={patients} viewPreferences={viewPreferences}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );
  }

  test('la recherche par code est resolue par le serveur, au-dela de la page affichee', async () => {
    const listPatientsPage = vi.fn(async (_b: string, limit: number, offset: number, options?: PatientListQuery) => (
      options?.codeQuery
        ? { rows: [listRow(99)], total: 1 }
        : { rows: Array.from({ length: Math.min(limit, 40 - offset) }, (_, i) => listRow(offset + i + 1)), total: 40 }
    ));
    renderList({ listPatientsPage } as unknown as PatientRepository);

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    const bas = screen.getByRole('navigation', { name: 'Pagination, bas de liste' });
    await userEvent.click(within(bas).getByRole('button', { name: 'Suivant' }));
    expect(await screen.findByText('P-0021')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Rechercher un patient'), 'P-0099');
    // La frappe seule ne lance rien : la recherche part sur Entree.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(listPatientsPage.mock.calls.some((call) => call[3]?.codeQuery)).toBe(false);
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('P-0099')).toBeInTheDocument();
    const derniere = listPatientsPage.mock.calls.at(-1)!;
    expect(derniere[2]).toBe(0);                          // toute recherche revient a la premiere page
    expect(derniere[3]?.codeQuery).toBe('P-0099');        // le filtre part au serveur, pas au tableau
    expect(screen.queryByText('P-0021')).not.toBeInTheDocument();
    // RG-9 : la liste reste presentee par code ; la recherche par identite n'est pas ouverte ici.
    expect(screen.getByText(/La recherche par identité est indisponible/)).toBeInTheDocument();
  });

  test('changer de tri revient a la premiere page et demande un ordre au serveur', async () => {
    const listPatientsPage = vi.fn(async (_b: string, limit: number, offset: number, _options?: PatientListQuery) => ({
      rows: Array.from({ length: Math.min(limit, 40 - offset) }, (_, i) => listRow(offset + i + 1)),
      total: 40,
    }));
    renderList({ listPatientsPage } as unknown as PatientRepository);

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Pagination, bas de liste' })).getByRole('button', { name: 'Suivant' }));
    expect(await screen.findByText('P-0021')).toBeInTheDocument();

    // Lot 2 (5.4-B) : le tri se regle dans un menu, a cote de la recherche.
    await userEvent.click(screen.getByRole('button', { name: 'Changer le tri' }));
    await userEvent.selectOptions(screen.getByLabelText('Trier les patients'), 'patient_code');
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[3]?.sort?.field).toBe('patient_code'));
    expect(listPatientsPage.mock.calls.at(-1)?.[2]).toBe(0);

    // La liste se relit SANS remonter l'ecran : le menu reste ouvert et le focus en place,
    // l'ordre s'inverse donc directement. L63 : deux actions explicites, etat par aria-pressed.
    expect(screen.getByRole('button', { name: 'Changer le tri' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Trier les patients')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Ordre croissant' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Ordre décroissant' }));
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[3]?.sort?.direction).toBe('desc'));
  });

  test('rechercher relit la liste sans remonter l ecran : le focus reste dans le champ', async () => {
    let release: (() => void) | null = null;
    const listPatientsPage = vi.fn(async (_b: string, limit: number, offset: number, options?: PatientListQuery) => {
      // La relecture filtree reste en attente : l'ecran doit rester en place pendant ce temps.
      if (options?.codeQuery) await new Promise<void>((resolve) => { release = resolve; });
      return { rows: Array.from({ length: Math.min(limit, 40 - offset) }, (_, i) => listRow(offset + i + 1)), total: 40 };
    });
    renderList({ listPatientsPage } as unknown as PatientRepository);
    expect(await screen.findByText('P-0001')).toBeInTheDocument();

    const box = screen.getByRole('searchbox', { name: 'Rechercher un patient' });
    await userEvent.type(box, 'P-00{Enter}');
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[3]?.codeQuery).toBe('P-00'));
    // Pendant la relecture : meme champ, toujours focalise, liste signalee occupee.
    expect(screen.getByRole('searchbox', { name: 'Rechercher un patient' })).toBe(box);
    expect(box).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Patients', level: 2 }).parentElement).toHaveAttribute('aria-busy', 'true');
    release!();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Patients', level: 2 }).parentElement).not.toHaveAttribute('aria-busy'));
    expect(box).toHaveFocus();
  });

  test('changer de base repart de la premiere page sans herite de la recherche', async () => {
    const listPatientsPage = vi.fn(async (_b: string, limit: number, offset: number, _options?: PatientListQuery) => ({
      rows: Array.from({ length: Math.min(limit, 40 - offset) }, (_, i) => listRow(offset + i + 1)),
      total: 40,
    }));
    function SwitchableBaseHome() {
      const navigate = useNavigate();
      return <><button onClick={() => navigate('/bases/b2')}>Ouvrir base B</button><BaseHome /></>;
    }
    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={templateRepo} patients={{ listPatientsPage } as unknown as PatientRepository}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes><Route path="/bases/:id" element={<SwitchableBaseHome />} /></Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Pagination, bas de liste' })).getByRole('button', { name: 'Suivant' }));
    expect(await screen.findByText('P-0021')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Rechercher un patient'), 'P-00{Enter}');

    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir base B' }));
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[0]).toBe('b2'));
    const derniere = listPatientsPage.mock.calls.at(-1)!;
    expect(derniere[2]).toBe(0);
    expect(derniere[3]?.codeQuery).toBeNull();
    expect((screen.getByLabelText('Rechercher un patient') as HTMLInputElement).value).toBe('');
  });

  test('un echec de chargement de la base propose une reprise, jamais « Page introuvable »', async () => {
    let attempts = 0;
    const bases = {
      async getBase() {
        attempts += 1;
        if (attempts === 1) throw new Error('Base temporairement indisponible');
        return baseListing;
      },
    } as unknown as BaseRepository;
    const patients = { async listPatientsPage() { return { rows: [listRow(1)], total: 1 }; } } as unknown as PatientRepository;
    renderList(patients, bases);

    expect(await screen.findByRole('alert')).toHaveTextContent('Base temporairement indisponible');
    expect(screen.queryByText('Page introuvable')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Recharger les patients' }));
    expect(await screen.findByText('P-0001')).toBeInTheDocument();
  });

  test('les colonnes affichees sont une preference par utilisateur et par base, purgee des cles disparues', async () => {
    localStorage.setItem('meddata:columns:u:b1', JSON.stringify(['sexe', 'variable_supprimee']));
    const patients = { async listPatientsPage() { return { rows: [listRow(1)], total: 1 }; } } as unknown as PatientRepository;
    renderList(patients);

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Sexe' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Annee de naissance' })).not.toBeInTheDocument();
    // La cle devenue inexistante dans la version courante est retiree du stockage.
    expect(JSON.parse(localStorage.getItem('meddata:columns:u:b1') ?? '[]')).toEqual(['sexe']);
    localStorage.removeItem('meddata:columns:u:b1');
  });

  test('P01 — le choix de colonnes est ecrit sous la cle du compte et de la base, et revient au rechargement', async () => {
    // Deux preferences VOISINES : un autre compte sur la meme base, et ce compte sur une autre
    // base. L'ecran de u/b1 ne doit ni les lire ni les reecrire (risque nomme par le lot L61).
    localStorage.setItem('meddata:columns:autre:b1', JSON.stringify(['birth_year']));
    localStorage.setItem('meddata:columns:u:b2', JSON.stringify(['birth_year']));
    const patients = { async listPatientsPage() { return { rows: [listRow(1)], total: 1 }; } } as unknown as PatientRepository;
    const vue = renderList(patients);

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Annee de naissance' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Colonnes affichées' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Annee de naissance' }));
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: 'Annee de naissance' })).not.toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem('meddata:columns:u:b1') ?? 'null')).toEqual(['sexe']);

    // Rechargement de l'ecran : la preference de CETTE paire compte/base revient telle quelle.
    vue.unmount();
    renderList(patients);
    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Sexe' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Annee de naissance' })).not.toBeInTheDocument();

    // Les preferences voisines sont intactes : aucun effacement d'un autre compte ni d'une autre base.
    expect(JSON.parse(localStorage.getItem('meddata:columns:autre:b1') ?? 'null')).toEqual(['birth_year']);
    expect(JSON.parse(localStorage.getItem('meddata:columns:u:b2') ?? 'null')).toEqual(['birth_year']);
    localStorage.clear();
  });

  test('P01 — un stockage refuse garde le choix de colonnes pour la session, sans le persister', async () => {
    // Mode prive ou quota atteint : l ecriture est refusee. L ecran annonce que la preference
    // tient alors la session ; un changement de page ne doit donc pas la ramener au defaut.
    const vrai = Storage.prototype.setItem;
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith('meddata:columns:')) throw new Error('quota');
      vrai.call(this, k, v);
    });
    const listPatientsPage = vi.fn(async (_b: string, limit: number, offset: number) => ({
      rows: Array.from({ length: Math.min(limit, 40 - offset) }, (_, i) => listRow(offset + i + 1)), total: 40,
    }));
    renderList({ listPatientsPage } as unknown as PatientRepository);
    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Colonnes affichées' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Annee de naissance' }));
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: 'Annee de naissance' })).not.toBeInTheDocument());
    // Changement de page DANS LA MEME BASE : le choix doit tenir la session.
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Pagination, bas de liste' })).getByRole('button', { name: 'Suivant' }));
    expect(await screen.findByText('P-0021')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Annee de naissance' })).not.toBeInTheDocument();
    // Rien n a ete persiste : le repli vit en memoire, il ne contourne pas le refus du navigateur.
    expect(localStorage.getItem('meddata:columns:u:b1')).toBeNull();
    setItem.mockRestore();
  });

  test('P01 — la préférence serveur suit le compte entre deux appareils et conserve un choix vide', async () => {
    let serverKeys: string[] | null = ['birth_year'];
    const getVisiblePatientFieldKeys = vi.fn(async () => serverKeys);
    const saveVisiblePatientFieldKeys = vi.fn(async (_baseId: string, keys: string[]) => {
      serverKeys = [...keys];
    });
    const viewPreferences: ViewPreferenceRepository = {
      getVisiblePatientFieldKeys,
      saveVisiblePatientFieldKeys,
    };
    const patients = { async listPatientsPage() { return { rows: [listRow(1)], total: 1 }; } } as unknown as PatientRepository;
    const firstDevice = renderList(patients, baseRepo, viewPreferences);

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Annee de naissance' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Sexe' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Colonnes affichées' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Annee de naissance' }));
    await waitFor(() => expect(saveVisiblePatientFieldKeys).toHaveBeenCalledWith('b1', []));

    // Un nouveau montage représente un autre appareil : aucune mémoire locale n'est utilisée
    // ici, seule la préférence serveur est relue.
    firstDevice.unmount();
    const secondDevice = renderList(patients, baseRepo, viewPreferences);
    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Sexe' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Annee de naissance' })).not.toBeInTheDocument();
    expect(getVisiblePatientFieldKeys).toHaveBeenCalledWith('b1');
    secondDevice.unmount();
  });

  test('P01 — les changements successifs sont enregistrés dans leur ordre', async () => {
    const saved: string[][] = [];
    const releases: (() => void)[] = [];
    const viewPreferences: ViewPreferenceRepository = {
      async getVisiblePatientFieldKeys() { return ['sexe']; },
      saveVisiblePatientFieldKeys: vi.fn(async (_baseId: string, keys: string[]) => {
        saved.push([...keys]);
        await new Promise<void>((resolve) => releases.push(resolve));
      }),
    };
    const patients = { async listPatientsPage() { return { rows: [listRow(1)], total: 1 }; } } as unknown as PatientRepository;
    const vue = renderList(patients, baseRepo, viewPreferences);
    expect(await screen.findByText('P-0001')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Colonnes affichées' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sexe' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Annee de naissance' }));
    await waitFor(() => expect(saved).toEqual([[]]));
    expect(releases).toHaveLength(1);

    releases.shift()!();
    await waitFor(() => expect(saved).toEqual([[], ['birth_year']]));
    releases.shift()!();
    vue.unmount();
  });

  test('un motif de recherche ne devient jamais un joker involontaire', () => {
    expect(escapeLikePattern('100 %')).toBe('100 \\%');
    expect(escapeLikePattern('P_1')).toBe('P\\_1');
  });
});

// UX-12(c) — recherche nominative. L'écran ne reçoit jamais de nom : l'opération auditée rend
// des identifiants, et la liste reste présentée par code et variables analytiques (RG-9).
describe('BaseHome — recherche nominative (UX-12(c))', () => {
  const listRow = (n: number): PatientListItem => ({
    id: `p${n}`, code: `P-${String(n).padStart(4, '0')}`, templateVersionId: 'v1', data: { sexe: 'M', birth_year: 1980 },
    validationStatus: 'curated', identity: null,
  });

  function renderList(patients: PatientRepository, bases: BaseRepository = baseRepo) {
    return render(
      <I18nProvider>
        <RepositoryProvider bases={bases} templates={templateRepo} patients={patients}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );
  }

  const pageRepo = () => vi.fn(async (_b: string, limit: number, offset: number, options?: PatientListQuery) => (
    options?.ids
      ? { rows: options.ids.map((id) => listRow(Number(id.replace('p', '')))), total: options.ids.length }
      : { rows: Array.from({ length: Math.min(limit, 40 - offset) }, (_, i) => listRow(offset + i + 1)), total: 40 }
  ));

  test('P05 — un seul champ cherche code ET nom, et seul le code revient à l\'écran', async () => {
    const listPatientsPage = pageRepo();
    // Le serveur rend les identifiants dans SON ordre ; l'écran ne le réinvente pas.
    const searchPatientIds = vi.fn(async () => ({ ids: ['p33', 'p7'], total: 2 }));
    renderList({ listPatientsPage, searchPatientIds } as unknown as PatientRepository);

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    // Aucun choix préalable « code » ou « identité » n'est demandé.
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Rechercher un patient'), 'Fictif');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(searchPatientIds).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => expect(searchPatientIds).toHaveBeenCalled());
    expect(searchPatientIds.mock.calls.at(-1)).toEqual(['b1', 'Fictif', 20, 0]);
    expect(await screen.findByText('P-0033')).toBeInTheDocument();
    // L'ordre du serveur est conservé : P-0033 avant P-0007.
    const codes = screen.getAllByText(/^P-00(33|07)$/).map((node) => node.textContent);
    expect(codes).toEqual(['P-0033', 'P-0007']);
    // La page analytique est relue par le chemin habituel, restreinte à ces identifiants.
    expect(listPatientsPage.mock.calls.at(-1)?.[3]?.ids).toEqual(['p33', 'p7']);
    // Aucun nom n'est affiché : la liste reste pseudonymisée.
    expect(screen.queryByText(/^Fictif$/)).not.toBeInTheDocument();
  });

  test('P06 — sans droit d\'identité sur cette base, la recherche reste celle du code', async () => {
    const sansIdentite: BaseListing = { ...baseListing, role: 'editor', permissions: { ...ALL_PERMS, canViewIdentity: false } };
    const searchPatientIds = vi.fn(async () => ({ ids: [], total: 0 }));
    const listPatientsPage = pageRepo();
    renderList(
      { listPatientsPage, searchPatientIds } as unknown as PatientRepository,
      { async getBase() { return sansIdentite; } } as unknown as BaseRepository,
    );

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    expect(screen.getByText(/La recherche par identité est indisponible/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Rechercher un patient'), 'P-0099{Enter}');
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[3]?.codeQuery).toBe('P-0099'));
    expect(searchPatientIds).not.toHaveBeenCalled();
  });

  test('P07 — un droit retiré ramène la recherche au code, sans requête nominative de plus', async () => {
    let permis = true;
    const searchPatientIds = vi.fn(async () => ({ ids: ['p7'], total: 1 }));
    const listPatientsPage = pageRepo();
    const bases = {
      async getBase() {
        return permis ? baseListing : { ...baseListing, permissions: { ...ALL_PERMS, canViewIdentity: false } };
      },
    } as unknown as BaseRepository;
    renderList({ listPatientsPage, searchPatientIds } as unknown as PatientRepository, bases);

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Rechercher un patient'), 'Fictif{Enter}');
    await waitFor(() => expect(searchPatientIds).toHaveBeenCalledTimes(1));

    // Le droit est retiré côté serveur ; le prochain chargement l'apprend.
    permis = false;
    await userEvent.click(screen.getByRole('button', { name: 'Effacer la recherche' }));
    expect(await screen.findByText(/La recherche par identité est indisponible/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Rechercher un patient'), 'Fictif{Enter}');
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[3]?.codeQuery).toBe('Fictif'));
    expect(searchPatientIds).toHaveBeenCalledTimes(1);
  });
});

// Audit UI mobile, lot 2 (5.4-B) : sur telephone, la liste arrive sous les onglets. Le nom de
// la base et les actions d'alimentation passent dans la barre haute, « Nouveau patient »
// devient un bouton flottant, et chaque patient une carte.
describe('BaseHome — téléphone (audit UI mobile, lot 2)', () => {
  // Les colonnes choisies sont une preference conservee : un test precedent ne doit pas
  // decider de celles que ces cartes affichent.
  beforeEach(() => localStorage.clear());
  const row = (n: number): PatientListItem => ({
    id: `p${n}`, code: `P-${String(n).padStart(4, '0')}`, templateVersionId: 'v1', data: { sexe: 'M', birth_year: 1980 },
    validationStatus: 'curated', identity: null,
  });
  const twoPatients = { async listPatientsPage() { return { rows: [row(1), row(2)], total: 2 }; } } as unknown as PatientRepository;

  function TopBarProbe({ children }: { children: ReactNode }) {
    const { active, actions, registry } = useTopBarRegistry();
    return (
      <TopBarRegistryProvider registry={registry}>
        {children}
        <p data-testid="barre-titre">{active?.title ?? 'aucun titre'}</p>
        <p data-testid="barre-actions">{actions.map((action) => action.label).join(' | ') || 'aucune action'}</p>
      </TopBarRegistryProvider>
    );
  }

  function renderPhoneList(bases: BaseRepository = baseRepo, patients: PatientRepository = twoPatients) {
    return render(
      <I18nProvider>
        <RepositoryProvider bases={bases} templates={templateRepo} patients={patients}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <TopBarProbe>
              <Routes>
                <Route path="/bases/:id" element={<BaseHome />} />
                <Route path="/bases/:id/patients/:patientId" element={<div>FICHE PAGE</div>} />
                <Route path="/bases/:id/patients/:patientId/encounters/new" element={<div>NOUVELLE RENCONTRE</div>} />
              </Routes>
            </TopBarProbe>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );
  }

  function withNarrowViewport(run: () => Promise<void>) {
    return async () => {
      const original = window.matchMedia;
      window.matchMedia = ((query: string) => ({
        matches: query === '(max-width: 767px)', media: query, onchange: null,
        addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
      })) as unknown as typeof window.matchMedia;
      try { await run(); } finally { window.matchMedia = original; }
    };
  }

  test('sous 768 px, une carte par patient ouvre sa fiche, et + ouvre une rencontre', withNarrowViewport(async () => {
    renderPhoneList();
    const card = await screen.findByRole('button', { name: /^P-0001/ });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    // Les valeurs choisies dans « Colonnes affichées », libellees pour les lecteurs d'ecran.
    expect(card).toHaveTextContent('P-0001Sexe : M · Annee de naissance : 1980');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter une rencontre — P-0002' }));
    expect(await screen.findByText('NOUVELLE RENCONTRE')).toBeInTheDocument();
  }));

  test('le nom de la base passe dans la barre haute, les actions d’alimentation dans ⋯', async () => {
    renderPhoneList();
    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Registre Neuro' })).toHaveClass('max-lg:sr-only');
    expect(screen.getByTestId('barre-actions')).toHaveTextContent('Importer');
    // La meme action reste dans la page a partir de lg.
    expect(screen.getByRole('button', { name: 'Importer' }).parentElement?.parentElement).toHaveClass('max-lg:hidden');
    expect(screen.getByText(/2 patient\(s\) dans cette base · tri : Date de création, ordre croissant/)).toBeInTheDocument();
  });

  test('un compte de mission n’a rien à importer, donc rien dans ⋯', async () => {
    const missionRepo = { async getBase() { return { ...baseListing, expiresAt: '2099-01-01T00:00:00.000Z' }; } } as unknown as BaseRepository;
    renderPhoneList(missionRepo);
    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    expect(screen.getByTestId('barre-actions')).toHaveTextContent('aucune action');
  });

  test('« Nouveau patient » devient un bouton flottant sous lg quand la liste a des patients', async () => {
    renderPhoneList();
    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: 'Nouveau patient' });
    expect(buttons).toHaveLength(2);
    const floating = buttons.map((button) => button.closest('.fixed')).find(Boolean);
    expect(floating).toHaveClass('lg:hidden');
  });
});
