// @vitest-environment jsdom
// Vitesse : à la première ouverture d'une base, les colonnes choisies sont lues en même temps
// que la base et la page de patients, et non après les champs du gabarit (un aller-retour
// réseau de moins). Le résultat affiché ne change pas, y compris quand la lecture échoue.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { BaseHome } from './BaseHome';
import type { BaseRepository, BaseListing } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type { PatientRepository, PatientListItem } from '../../data/patients';
import type { ViewPreferenceRepository } from '../../data/viewPreferences';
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
      ],
      rules: [],
    };
  },
} as unknown as TemplateRepository;
const row: PatientListItem = { id: 'p1', code: 'P-0001', templateVersionId: 'v1', data: { birth_year: 1980 }, validationStatus: 'draft', identity: null };
const patients = { async listPatientsPage() { return { rows: [row], total: 1 }; } } as unknown as PatientRepository;

function setup(read: () => Promise<string[] | null>) {
  window.localStorage.clear();
  let releaseBase!: () => void;
  const baseGate = new Promise<void>((resolve) => { releaseBase = resolve; });
  const order: string[] = [];
  const bases = {
    async getBase() {
      order.push('base:start');
      await baseGate;
      order.push('base:end');
      return baseListing;
    },
  } as unknown as BaseRepository;
  const getVisiblePatientFieldKeys = vi.fn(async () => { order.push('columns:start'); return read(); });
  const viewPreferences = {
    getVisiblePatientFieldKeys,
    saveVisiblePatientFieldKeys: vi.fn(async () => {}),
  } as unknown as ViewPreferenceRepository;
  render(
    <I18nProvider>
      <RepositoryProvider bases={bases} templates={templateRepo} patients={patients} viewPreferences={viewPreferences}>
        <MemoryRouter initialEntries={['/bases/b1']}>
          <Routes><Route path="/bases/:id" element={<BaseHome />} /></Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
  return { order, releaseBase, getVisiblePatientFieldKeys };
}

describe('liste des patients : colonnes lues dès la première vague', () => {
  test('la lecture des colonnes part avant la réponse de la base, une seule fois', async () => {
    const { order, releaseBase, getVisiblePatientFieldKeys } = setup(async () => ['birth_year']);
    await vi.waitFor(() => expect(order).toContain('columns:start'));
    expect(order).not.toContain('base:end');
    releaseBase();
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: /Année de naissance/ })).toBeTruthy();
    expect(within(table).queryByRole('columnheader', { name: /Sexe/ })).toBeNull();
    expect(getVisiblePatientFieldKeys).toHaveBeenCalledTimes(1);
  });

  test('un échec de lecture des colonnes garde la liste et les colonnes par défaut', async () => {
    const { releaseBase } = setup(async () => { throw new Error('transport'); });
    releaseBase();
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: /Sexe/ })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: /Année de naissance/ })).toBeTruthy();
  });
});
