// @vitest-environment jsdom
// Saisie directe depuis une feuille papier (spec dossier papier vers fiche, §2.1) : sur l'ecran
// « Nouveau patient », la photo propose des valeurs ; seule une valeur confirmee part avec la
// fiche, et la lecture est rattachee a la fiche creee. Donnees fictives.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { ToastProvider } from '../../components/Toast';
import { NewPatient } from './NewPatient';
import type { BaseListing, BaseRepository } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type { PatientRepository } from '../../data/patients';
import type { EntryFormRepository } from '../../data/entryForms';
import type { PaperReadingRepository, ReadEntryPageInput } from '../../data/paperReading';
import type { TemplateField } from '../../data/types';

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({
    profile: { id: 'u', fullName: 'M', globalRole: 'medecin', language: 'fr' },
    user: { id: 'u', email: null }, signOut: () => {},
  }),
}));

// La preparation de la photo (canvas) est remplacee : deux zones, dont une de rencontre.
vi.mock('../../lib/paperPhoto', () => ({
  preparePaperPhoto: async () => ({
    ok: true,
    page: {
      layout: { scope: 'both', density: 'compact', orientation: 'portrait', locale: 'fr' },
      page: 1,
      totalPages: 1,
      homography: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      reprojectionMm: 0.3,
      zones: ['poids', 'tension'].map((fieldKey) => ({ fieldKey, cell: {}, image: '/9j/zone', previewUrl: `blob:${fieldKey}` })),
    },
  }),
}));

const listing: BaseListing = {
  base: { id: 'b1', name: 'B', specialty: null, ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner',
  permissions: {
    canViewIdentity: false, canViewRawDocuments: true, canEditStructuredData: true,
    canExportData: true, canManageAccess: true,
  },
  templateName: 'Suivi', versionNumber: 1,
};

const field = (fieldKey: string, extra: Partial<TemplateField> = {}): TemplateField => ({
  id: fieldKey, fieldKey, label: fieldKey.toUpperCase(), scope: 'patient', section: null, type: 'number',
  unit: null, allowedValues: null, required: false, minValue: null, maxValue: null, allowMissingCodes: false,
  displayOrder: 0, ...extra,
});

const templates = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [field('poids', { displayOrder: 1 }), field('tension', { scope: 'encounter', type: 'integer', displayOrder: 2 })],
      rules: [],
      sections: [],
    };
  },
} as unknown as TemplateRepository;

const entryForms = {
  async list() { return []; },
  async getDefault() { return null; },
} as unknown as EntryFormRepository;

describe('NewPatient — lecture d une feuille papier dans la saisie', () => {
  test('la valeur confirmee part avec la fiche, puis la lecture est rattachee a la fiche', async () => {
    const createPatient = vi.fn(async () => ({ id: 'pat-1', code: 'P-001' }));
    const patients = {
      async listPatients() { return []; },
      async findIdentityMatches() { return []; },
      async computeAge() { return null; },
      createPatient,
    } as unknown as PatientRepository;
    const entryReads: ReadEntryPageInput[] = [];
    const linkEntryReadings = vi.fn(async (ids: readonly string[]) => ids.length);
    const paperReading = {
      readEntryPage: vi.fn(async (input: ReadEntryPageInput) => {
        entryReads.push(input);
        return { readingId: 'entry-1', results: [{ fieldKey: 'poids', outcome: 'proposed' as const, value: 72.5, reason: null }] };
      }),
      listEntryProposals: vi.fn(async () => [{
        id: 'p-poids', readingId: 'entry-1', fieldKey: 'poids', outcome: 'proposed' as const, value: 72.5,
        reason: null, readText: '72,5', reviewStatus: 'pending' as const,
      }]),
      reviewEntryProposals: vi.fn(async () => 1),
      linkEntryReadings,
      readPage: vi.fn(), listReadings: vi.fn(async () => []), listProposals: vi.fn(), reviewProposals: vi.fn(),
    } as unknown as PaperReadingRepository;

    render(
      <I18nProvider>
        <RepositoryProvider
          bases={{ async getBase() { return listing; } } as unknown as BaseRepository}
          templates={templates}
          patients={patients}
          entryForms={entryForms}
          paperReading={paperReading}
        >
          <ToastProvider>
            <MemoryRouter initialEntries={['/bases/b1/patients/new/manual']}>
              <Routes>
                <Route path="/bases/:id/patients/new/manual" element={<NewPatient mode="manual" />} />
                <Route path="/bases/:id/patients/:patientId" element={<p>fiche ouverte</p>} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </RepositoryProvider>
      </I18nProvider>,
    );

    await userEvent.upload(await screen.findByTestId('paper-photo-file'), new File(['photo'], 'feuille.jpg', { type: 'image/jpeg' }));
    const proposal = await screen.findByText('Lu : 72.5');
    // Seul le champ de la fiche patient part a la lecture ; la tension se saisit sur la rencontre.
    expect(entryReads[0]).toMatchObject({ baseId: 'b1', templateVersionId: 'v1', scope: 'patient' });
    expect(entryReads[0].zones.map((z) => z.fieldKey)).toEqual(['poids']);
    expect(screen.getByLabelText(/POIDS/)).toHaveValue(null);

    const row = proposal.closest('[data-paper-proposal]') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: 'Confirmer' }));
    expect(screen.getByLabelText(/POIDS/)).toHaveValue(72.5);

    await userEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    await screen.findByText('fiche ouverte');
    expect(createPatient).toHaveBeenCalledWith('b1', expect.objectContaining({ permanentData: { poids: 72.5 } }));
    await waitFor(() => expect(linkEntryReadings).toHaveBeenCalledWith(['entry-1'], 'pat-1'));
  });
});
