// @vitest-environment jsdom
// Nouvelle rencontre : une saisie precedente non terminee attend d'etre reprise ou supprimee.
// Tant que ce choix n'est pas fait, aucune session de brouillon n'existe ; une saisie tapee
// a ce moment echouait a l'enregistrement (« brouillons serveur indisponibles »). Meme garde
// que la creation de patient et la correction (#467). Donnees fictives.
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { EncounterForm } from './EncounterForm';
import type { BaseListing, BaseRepository } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type { PatientRepository } from '../../data/patients';
import type { WorkDraft, WorkDraftRepository } from '../../data/workDrafts';

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ profile: { id: 'u', fullName: 'M', globalRole: 'medecin', language: 'fr' }, user: { id: 'u', email: null }, signOut: () => {} }),
}));

const listing: BaseListing = {
  base: { id: 'b1', name: 'Base', specialty: null, ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner',
  permissions: { canViewIdentity: true, canViewRawDocuments: true, canEditStructuredData: true, canExportData: true, canManageAccess: true },
  templateName: 'Neuro', versionNumber: 1,
};
const templates = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [{ id: 'score', fieldKey: 'score', label: 'Score', scope: 'encounter', section: null, type: 'integer', unit: null,
        allowedValues: null, required: false, minValue: 0, maxValue: 20, allowMissingCodes: false, displayOrder: 0 }],
      rules: [],
    };
  },
} as unknown as TemplateRepository;

const earlierDraft: WorkDraft = {
  id: 'd-old', revision: 1, state: 'active',
  updatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  context: { baseId: 'b1', kind: 'encounter_create', targetId: 'p1', templateVersionId: 'v1', entityRevision: null },
  payload: { values: { score: 7 }, encounterType: 'consultation', encounterDate: '', status: 'draft', ageUnit: 'years' },
};

function drafts() {
  return {
    available: true,
    list: vi.fn(async () => [earlierDraft]),
    save: vi.fn(async (...args: Parameters<WorkDraftRepository['save']>) => ({ id: args[1], revision: args[2] + 1,
      updatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86_400_000).toISOString() })),
    commit: vi.fn<WorkDraftRepository['commit']>(async () => ({ id: 'e1' })),
    discard: vi.fn<WorkDraftRepository['discard']>(async () => undefined),
  } satisfies WorkDraftRepository;
}

describe('nouvelle rencontre avec une saisie precedente en attente', () => {
  test('les champs et l enregistrement attendent le choix de la personne', async () => {
    const repo = drafts();
    const patients = { async listPatients() { return []; }, async computeAge() { return 44; }, createEncounter: vi.fn() } as unknown as PatientRepository;
    render(
      <I18nProvider>
        <RepositoryProvider workDrafts={repo} bases={{ async getBase() { return listing; } } as unknown as BaseRepository} templates={templates} patients={patients}>
          <MemoryRouter initialEntries={['/bases/b1/patients/p1/encounters/new']}>
            <Routes>
              <Route path="/bases/:id/patients/:patientId/encounters/new" element={<EncounterForm />} />
              <Route path="/bases/:id/patients/:patientId" element={<p>Fiche du patient</p>} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    await screen.findByRole('button', { name: 'Commencer une autre saisie' });
    expect(screen.getByLabelText('Score')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Enregistrer la rencontre' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Commencer une autre saisie' }));
    expect(screen.getByLabelText('Score')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Enregistrer la rencontre' })).toBeEnabled();
    expect(repo.commit).not.toHaveBeenCalled();
  });
});
