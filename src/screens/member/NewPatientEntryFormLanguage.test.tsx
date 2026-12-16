// @vitest-environment jsdom
// L41 — le formulaire court annote les variables qu'il ajoute d'office (dependances d'affichage).
// Cette annotation etait memorisee SANS la langue en dependance : apres un changement de langue,
// elle restait dans l'ancienne langue jusqu'au prochain changement de formulaire. Donnees fictives.
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { ToastProvider } from '../../components/Toast';
import { NewPatient } from './NewPatient';
import type { BaseListing, BaseRepository } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type { PatientRepository } from '../../data/patients';
import type { EntryFormRepository } from '../../data/entryForms';
import type { TemplateField, TemplateSection, ValidationRule } from '../../data/types';

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({
    profile: { id: 'u', fullName: 'M', globalRole: 'medecin', language: 'fr' },
    user: { id: 'u', email: null }, signOut: () => {},
  }),
}));

const listing: BaseListing = {
  base: { id: 'b1', name: 'B', specialty: null, ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner',
  permissions: {
    canViewIdentity: true, canViewRawDocuments: true, canEditStructuredData: true,
    canExportData: true, canManageAccess: true,
  },
  templateName: 'Neuro', versionNumber: 1,
};

const field = (fieldKey: string, extra: Partial<TemplateField> = {}): TemplateField => ({
  id: fieldKey, fieldKey, label: fieldKey.toUpperCase(), scope: 'patient', section: 'clinique', type: 'text',
  unit: null, allowedValues: null, required: false, minValue: null, maxValue: null, allowMissingCodes: false,
  displayOrder: 0, ...extra,
});
const sections: TemplateSection[] = [{ id: 's-tc', sectionKey: 'tc', label: 'Traumatisme', displayOrder: 1 }];
const rules: ValidationRule[] = [{
  id: 'r1', message: null, severity: 'block',
  rule: { if: { field: 'pathologie', operator: 'equals', value: 'tc' }, then: { section: 'tc', operator: 'visible' } },
}];

const templates = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [
        field('pathologie', { type: 'select', allowedValues: ['tc', 'avc'] }),
        field('glasgow', { section: 'tc', type: 'integer' }),
      ],
      rules,
      sections,
    };
  },
} as unknown as TemplateRepository;

const entryForms = {
  async list() {
    return [{ id: 'f1', baseId: 'b1', name: 'Rapide', fieldKeys: ['glasgow'], requiredKeys: [], rowVersion: 1, updatedAt: '2026-01-01' }];
  },
  async getDefault() { return 'f1'; },
} as unknown as EntryFormRepository;

const patients = {
  async listPatients() { return []; },
  async findIdentityMatches() { return []; },
  async computeAge() { return null; },
} as unknown as PatientRepository;

describe('NewPatient — annotation des dependances du formulaire court (L41)', () => {
  test('suit le changement de langue', async () => {
    render(
      <I18nProvider>
        <RepositoryProvider
          bases={{ async getBase() { return listing; } } as unknown as BaseRepository}
          templates={templates}
          patients={patients}
          entryForms={entryForms}
        >
          <ToastProvider>
            <LanguageSwitcher />
            <MemoryRouter initialEntries={['/bases/b1/patients/new/manual']}>
              <Routes>
                <Route path="/bases/:id/patients/new/manual" element={<NewPatient mode="manual" />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </RepositoryProvider>
      </I18nProvider>,
    );

    // L'annotation s'affiche dans l'aide du champ « pathologie », ajoute d'office parce qu'il
    // conditionne la section ou se trouve « glasgow ».
    // Le formulaire s'affiche un bloc a la fois : ouvrir le bloc « Clinique ».
    fireEvent.click(await screen.findByRole('button', { name: 'Clinique' }));
    const [help] = await screen.findAllByRole('button', { name: /consigne de saisie/i });
    fireEvent.click(help!);
    expect(await screen.findByText(/Ajoutée automatiquement/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'language' }), { target: { value: 'en' } });
    expect(await screen.findByText(/Added automatically/)).toBeInTheDocument();
    expect(screen.queryByText(/Ajoutée automatiquement/)).not.toBeInTheDocument();
  });
});
