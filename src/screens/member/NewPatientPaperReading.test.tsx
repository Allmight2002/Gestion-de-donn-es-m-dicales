// @vitest-environment jsdom
// Saisie directe depuis des photos de feuilles papier (spec dossier papier vers fiche, §2.1) :
// photos choisies depuis le « + » de la base, une photo par fiche pour un formulaire d'une
// page. Seule une valeur confirmee part avec la fiche, la lecture est rattachee a la fiche
// creee, puis la photo suivante ouvre un formulaire neuf. Donnees fictives.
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
import { paperPhotoQueue } from '../../data/paperPhotoQueue';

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

function makeRepos() {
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
      return { readingId: `entry-${entryReads.length}`, results: [{ fieldKey: 'poids', outcome: 'proposed' as const, value: 72.5, reason: null }] };
    }),
    listEntryProposals: vi.fn(async (readingId: string) => [{
      id: `p-${readingId}`, readingId, fieldKey: 'poids', outcome: 'proposed' as const, value: 72.5,
      reason: null, readText: '72,5', reviewStatus: 'pending' as const,
    }]),
    reviewEntryProposals: vi.fn(async () => 1),
    linkEntryReadings,
    readPage: vi.fn(), listReadings: vi.fn(async () => []), listProposals: vi.fn(), reviewProposals: vi.fn(),
  } as unknown as PaperReadingRepository;
  return { paperReading, patients, createPatient, linkEntryReadings, entryReads };
}

function renderAt(path: string, paperReading: PaperReadingRepository, patients: PatientRepository) {
  return render(
    <I18nProvider>
      <RepositoryProvider
        bases={{ async getBase() { return listing; } } as unknown as BaseRepository}
        templates={templates}
        patients={patients}
        entryForms={entryForms}
        paperReading={paperReading}
      >
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/bases/:id/patients/new/manual" element={<NewPatient mode="manual" />} />
              <Route path="/bases/:id/patients/:patientId" element={<p>fiche ouverte</p>} />
              <Route path="/bases/:id" element={<p>accueil de la base</p>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

describe('NewPatient — photos de feuilles papier', () => {
  test('sans photo choisie, l ecran de saisie reste sans bloc de lecture', async () => {
    const { paperReading, patients } = makeRepos();
    renderAt('/bases/b1/patients/new/manual', paperReading, patients);
    await screen.findByLabelText(/POIDS/);
    expect(screen.queryByTestId('paper-photo-file')).toBeNull();
  });

  test('une photo, une fiche : la valeur confirmee part avec la fiche, puis la photo suivante', async () => {
    const { paperReading, patients, createPatient, linkEntryReadings, entryReads } = makeRepos();
    paperPhotoQueue.start('b1', [new File(['a'], 'a.jpg', { type: 'image/jpeg' }), new File(['b'], 'b.jpg', { type: 'image/jpeg' })]);
    renderAt('/bases/b1/patients/new/manual?photo=1', paperReading, patients);
    expect(await screen.findByText('Photo 1 sur 2')).toBeInTheDocument();
    const proposal = await screen.findByText('Lu : 72.5');
    // Seul le champ de la fiche patient part a la lecture ; la tension se saisit sur la rencontre.
    expect(entryReads[0]).toMatchObject({ baseId: 'b1', templateVersionId: 'v1', scope: 'patient' });
    expect(entryReads[0].zones.map((z) => z.fieldKey)).toEqual(['poids']);
    expect(screen.getByLabelText(/POIDS/)).toHaveValue(null);

    const row = proposal.closest('[data-paper-proposal]') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: 'Confirmer' }));
    expect(screen.getByLabelText(/POIDS/)).toHaveValue(72.5);

    await userEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    expect(createPatient).toHaveBeenCalledWith('b1', expect.objectContaining({ permanentData: { poids: 72.5 } }));
    await waitFor(() => expect(linkEntryReadings).toHaveBeenCalledWith(['entry-1'], 'pat-1'));
    // Photo suivante : formulaire neuf, lu aussitot.
    expect(await screen.findByText('Photo 2 sur 2')).toBeInTheDocument();
    await waitFor(() => expect(entryReads).toHaveLength(2));
    expect(screen.getByLabelText(/POIDS/)).toHaveValue(null);
    // Passer la derniere photo ramene a la base, et la file est videe.
    await userEvent.click(screen.getByRole('button', { name: 'Passer' }));
    await screen.findByText('accueil de la base');
    expect(paperPhotoQueue.current('b1')).toBeNull();
  });
});
