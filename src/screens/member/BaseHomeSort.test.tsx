// @vitest-environment jsdom
// L63 — commande de tri clinique de la liste patients, au-dessus du contrat serveur L62.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { BaseHome } from './BaseHome';
import type { BaseRepository, BaseListing } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import { PatientSortUnavailableError } from '../../data/patients';
import type { PatientRepository, PatientListItem, PatientListQuery } from '../../data/patients';
import type { TemplateField } from '../../data/types';

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ profile: { id: 'u', fullName: 'M', globalRole: 'medecin', language: 'fr' }, user: { id: 'u', email: null }, signOut: () => {} }),
}));

const baseListing: BaseListing = {
  base: { id: 'b1', name: 'Registre Neuro', specialty: 'neuro', ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner',
  permissions: { canViewIdentity: false, canViewRawDocuments: false, canEditStructuredData: true, canExportData: false, canManageAccess: false },
  templateName: 'Neurochirurgie',
  versionNumber: 1,
};
const baseRepo = { async getBase() { return baseListing; } } as unknown as BaseRepository;

function field(p: Partial<TemplateField> & Pick<TemplateField, 'fieldKey' | 'label' | 'scope' | 'type'>): TemplateField {
  return { id: p.fieldKey, section: 'clinique', unit: null, allowedValues: null, required: false, minValue: null, maxValue: null, allowMissingCodes: false, displayOrder: 0, ...p };
}
const templateRepo = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [
        field({ fieldKey: 'sexe', label: 'Sexe', scope: 'patient', type: 'select', allowedValues: ['M', 'F'] }),
        field({ fieldKey: 'birth_year', label: 'Année de naissance', scope: 'patient', type: 'integer', displayOrder: 1 }),
        field({ fieldKey: 'antecedents', label: 'Antécédents', scope: 'patient', type: 'multiselect', isMultiple: true, displayOrder: 2 }),
        field({ fieldKey: 'diag', label: 'Diagnostic', scope: 'patient', type: 'terminology', displayOrder: 3 }),
        field({ fieldKey: 'glasgow', label: 'Glasgow', scope: 'encounter', type: 'integer', displayOrder: 4 }),
      ],
      rules: [],
    };
  },
} as unknown as TemplateRepository;

const row = (n: number): PatientListItem => ({
  id: `p${n}`, code: `P-${String(n).padStart(4, '0')}`, templateVersionId: 'v1', data: {}, validationStatus: 'draft', identity: null,
});

function renderList(patients: PatientRepository, lang: 'fr' | 'en' = 'fr') {
  window.localStorage.setItem('registre.lang', lang);
  return render(
    <I18nProvider>
      <RepositoryProvider bases={baseRepo} templates={templateRepo} patients={patients}>
        <MemoryRouter initialEntries={['/bases/b1']}>
          <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

const pages = () => vi.fn(async (_b: string, limit: number, offset: number, _o?: PatientListQuery) => ({
  rows: Array.from({ length: Math.min(limit, 40 - offset) }, (_, i) => row(offset + i + 1)),
  total: 40,
}));

describe('L63 — tri de la liste patients par variable', () => {
  test('ne propose que les variables patient que le serveur sait ordonner', async () => {
    renderList({ listPatientsPage: pages() } as unknown as PatientRepository);
    await screen.findByText('P-0001');
    await userEvent.click(screen.getByRole('button', { name: 'Changer le tri' }));

    const select = screen.getByLabelText('Trier les patients');
    const group = within(select).getByRole('group', { name: 'Variables du patient' });
    expect(within(group).getAllByRole('option').map((o) => o.textContent)).toEqual(['Sexe', 'Année de naissance']);
  });

  test('choisir une variable et un sens repart de la premiere page et envoie la cle au serveur', async () => {
    const listPatientsPage = pages();
    renderList({ listPatientsPage } as unknown as PatientRepository);
    await screen.findByText('P-0001');
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Pagination, bas de liste' })).getByRole('button', { name: 'Suivant' }));
    await screen.findByText('P-0021');

    await userEvent.click(screen.getByRole('button', { name: 'Changer le tri' }));
    await userEvent.selectOptions(screen.getByLabelText('Trier les patients'), 'field:birth_year');
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[3]?.sort).toEqual({ variable: 'birth_year', direction: 'asc' }));
    expect(listPatientsPage.mock.calls.at(-1)?.[2]).toBe(0);

    // Le menu reste ouvert pendant la relecture : le sens se choisit sans le rouvrir.
    expect(screen.getByRole('button', { name: 'Changer le tri' })).toHaveAttribute('aria-expanded', 'true');
    const decroissant = screen.getByRole('button', { name: 'Ordre décroissant' });
    expect(decroissant).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(decroissant);
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[3]?.sort).toEqual({ variable: 'birth_year', direction: 'desc' }));
    // L'ordre actif est dit en clair, avec le libelle de la variable.
    expect(await screen.findByText(/tri : Année de naissance, ordre décroissant/)).toBeInTheDocument();
  });

  test('un tri refuse par le serveur revient a l ordre de creation et le dit', async () => {
    const listPatientsPage = vi.fn(async (_b: string, limit: number, offset: number, options?: PatientListQuery) => {
      if (options?.sort && 'variable' in options.sort && options.sort.variable) throw new PatientSortUnavailableError();
      return { rows: Array.from({ length: Math.min(limit, 40 - offset) }, (_, i) => row(offset + i + 1)), total: 40 };
    });
    renderList({ listPatientsPage } as unknown as PatientRepository);
    await screen.findByText('P-0001');

    await userEvent.click(screen.getByRole('button', { name: 'Changer le tri' }));
    await userEvent.selectOptions(screen.getByLabelText('Trier les patients'), 'field:sexe');

    expect(await screen.findByText(/Ce tri n’est plus disponible/)).toHaveAttribute('role', 'status');
    await waitFor(() => expect(listPatientsPage.mock.calls.at(-1)?.[3]?.sort).toEqual({ field: 'created_at', direction: 'asc' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await screen.findByText('P-0001')).toBeInTheDocument();
  });

  test('en anglais, les commandes et le resume sont traduits', async () => {
    const listPatientsPage = pages();
    renderList({ listPatientsPage } as unknown as PatientRepository, 'en');
    await screen.findByText('P-0001');
    await userEvent.click(screen.getByRole('button', { name: 'Change sort order' }));
    expect(within(screen.getByLabelText('Sort patients')).getByRole('group', { name: 'Patient variables' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Sort patients'), 'field:sexe');
    expect(await screen.findByText(/sorted by Sexe, ascending order/)).toBeInTheDocument();
  });
});
