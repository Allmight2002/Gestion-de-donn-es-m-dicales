// @vitest-environment jsdom
// L65 — P07/P08 côté écran : après une recherche nominative, le terme saisi ne se retrouve ni
// dans l'adresse, ni dans le stockage du navigateur, et changer de base ne le rejoue pas.
// La non-divulgation côté serveur, avec des rôles réels, est prouvée par
// `test/l65-patient-list-proofs.test.ts` ; ce test ne remplace pas un parcours navigateur.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { BaseHome } from './BaseHome';
import type { BaseRepository, BaseListing } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type { PatientRepository, PatientListItem, PatientListQuery } from '../../data/patients';
import type { TemplateField } from '../../data/types';

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ profile: { id: 'u', fullName: 'M', globalRole: 'medecin', language: 'fr' }, user: { id: 'u', email: null }, signOut: () => {} }),
}));

const TERME = 'Quillard';

const ALL_PERMS = {
  canViewIdentity: true, canViewRawDocuments: true, canEditStructuredData: true,
  canExportData: true, canManageAccess: true,
};
const listing = (id: string): BaseListing => ({
  base: { id, name: `Registre ${id}`, specialty: 'neuro', ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner',
  permissions: ALL_PERMS,
  templateName: 'Neurochirurgie',
  versionNumber: 1,
});

const field = (p: Pick<TemplateField, 'fieldKey' | 'label' | 'scope' | 'type'> & Partial<TemplateField>): TemplateField => ({
  id: p.fieldKey, section: 'clinique', unit: null, allowedValues: null, required: false,
  minValue: null, maxValue: null, allowMissingCodes: true, displayOrder: 0, ...p,
});
const templateRepo = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [field({ fieldKey: 'sexe', label: 'Sexe', scope: 'patient', type: 'select', allowedValues: ['M', 'F'] })],
      rules: [],
    };
  },
} as unknown as TemplateRepository;

const row = (n: number): PatientListItem => ({
  id: `p${n}`, code: `P-${String(n).padStart(4, '0')}`, templateVersionId: 'v1', data: { sexe: 'M' },
  validationStatus: 'curated', identity: null,
});

let location = '';
function LocationProbe() {
  const current = useLocation();
  location = `${current.pathname}${current.search}${current.hash}`;
  return null;
}
let goTo: (path: string) => void = () => {};
function Navigator() {
  const navigate = useNavigate();
  goTo = (path) => { navigate(path); };
  return null;
}

/** Tout ce que le navigateur garde : une fuite du terme dans une clé ou une valeur compte. */
const storageText = () => {
  const dump: string[] = [];
  for (const storage of [localStorage, sessionStorage]) {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i) ?? '';
      dump.push(key, storage.getItem(key) ?? '');
    }
  }
  return dump.join('\n').toLowerCase();
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('L65 — la recherche nominative ne laisse pas de trace dans le navigateur', () => {
  test('ni l\'adresse, ni le stockage, ni la base suivante ne gardent le terme', async () => {
    const listPatientsPage = vi.fn(async (_b: string, limit: number, offset: number, options?: PatientListQuery) => (
      options?.ids
        ? { rows: options.ids.map((id) => row(Number(id.replace('p', '')))), total: options.ids.length }
        : { rows: Array.from({ length: Math.min(limit, 30 - offset) }, (_, i) => row(offset + i + 1)), total: 30 }
    ));
    const searchPatientIds = vi.fn(async () => ({ ids: ['p12'], total: 1 }));
    const bases = { async getBase(id: string) { return listing(id); } } as unknown as BaseRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={bases} templates={templateRepo} patients={{ listPatientsPage, searchPatientIds } as unknown as PatientRepository}>
          <MemoryRouter initialEntries={['/bases/b1']}>
            <LocationProbe />
            <Navigator />
            <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('P-0001')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Rechercher un patient'), `${TERME}{Enter}`);
    await waitFor(() => expect(searchPatientIds).toHaveBeenCalledWith('b1', TERME, 20, 0));
    expect(await screen.findByText('P-0012')).toBeInTheDocument();

    // Le résultat est montré par son code ; le terme n'est que dans le champ que l'on vient de taper.
    expect(screen.queryAllByText(new RegExp(TERME, 'i'))).toEqual([]);
    expect(location).toBe('/bases/b1');
    expect(location.toLowerCase()).not.toContain(TERME.toLowerCase());
    expect(storageText()).not.toContain(TERME.toLowerCase());

    // Une autre base repart sans le terme et sans nouvelle requête nominative.
    goTo('/bases/b2');
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[0]).toBe('b2'));
    expect(screen.getByLabelText('Rechercher un patient')).toHaveValue('');
    expect(listPatientsPage.mock.calls.at(-1)?.[3]?.ids).toBeUndefined();
    expect(searchPatientIds).toHaveBeenCalledTimes(1);
    expect(storageText()).not.toContain(TERME.toLowerCase());
  });
});
