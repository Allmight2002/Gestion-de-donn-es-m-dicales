// @vitest-environment jsdom
// L74c — une variable PERMANENTE commande l'affichage d'une variable d'occurrence (§9.2, tests
// 13, 14, 15 et 18). Données fictives uniquement.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { ToastProvider } from '../../components/Toast';
import { EditPatient } from './EditPatient';
import { NewPatient } from './NewPatient';
import { PatientDetail } from './PatientDetail';
import { EditEncounter } from './EditEncounter';
import type { BaseListing, BaseRepository } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type {
  CompatibleEncounterUpdateInput, Encounter, NewEncounterInput, PatientListItem, PatientRepository, RecordFormContext,
} from '../../data/patients';
import type { AttachmentRepository } from '../../data/attachments';
import type { TemplateField, TemplateSection, ValidationRule } from '../../data/types';

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({
    profile: { id: 'u', fullName: 'M', globalRole: 'medecin', language: 'fr' },
    user: { id: 'u', email: null }, signOut: () => {},
  }),
}));

const listing: BaseListing = {
  base: { id: 'b1', name: 'Base', specialty: null, ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner',
  permissions: {
    canViewIdentity: true, canViewRawDocuments: true, canEditStructuredData: true,
    canExportData: true, canManageAccess: true,
  },
  templateName: 'Neuro', versionNumber: 1,
};

function field(p: Partial<TemplateField> & Pick<TemplateField, 'fieldKey' | 'label' | 'type' | 'scope'>): TemplateField {
  return {
    id: p.fieldKey, section: 'clinique', unit: null, allowedValues: null, required: false,
    minValue: null, maxValue: null, allowMissingCodes: false, displayOrder: 0, ...p,
  };
}

const sections: TemplateSection[] = [
  { id: 's-clinique', sectionKey: 'clinique', label: 'Clinique', displayOrder: 0 },
  { id: 's-lesions', sectionKey: 'lesions', label: 'Lésions', displayOrder: 1, isRepeatable: true },
];

const contextRule: ValidationRule = {
  id: 'r1',
  rule: { if: { field: 'trauma', operator: 'equals', value: true }, then: { field: 'gradation_ao', operator: 'visible' } },
  message: null,
  severity: 'block',
};

function templates(rules: ValidationRule[]): TemplateRepository {
  return {
    async getVersion() {
      return {
        version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
        fields: [
          field({ fieldKey: 'trauma', label: 'Trauma', scope: 'patient', type: 'boolean' }),
          field({ fieldKey: 'niveau', label: 'Niveau', scope: 'encounter', type: 'text', section: 'lesions', displayOrder: 0 }),
          field({ fieldKey: 'gradation_ao', label: 'Gradation AO', scope: 'encounter', type: 'text', section: 'lesions', displayOrder: 1 }),
        ],
        rules,
        sections,
      };
    },
  } as unknown as TemplateRepository;
}

const occurrence = (id: string, data: Record<string, unknown>): Encounter => ({
  id, encounterType: 'autre', encounterDate: null, validationStatus: 'draft',
  ageValue: null, ageUnit: null, data,
  updatedAt: '2026-10-06T11:00:00.000Z', templateVersionId: 'v1', groupSectionKey: 'lesions',
});

function makePatients(patientData: Record<string, unknown>, rows: Encounter[], over: Partial<PatientRepository> = {}): PatientRepository {
  const patient: PatientListItem = {
    id: 'p1', code: 'P-0001', templateVersionId: 'v1', data: patientData,
    validationStatus: 'draft', version: 3, updatedAt: '2026-10-06T10:00:00.000Z', identity: null,
  };
  return {
    async getPatient() { return patient; },
    async listEncounters() { return rows; },
    async listFieldChanges() { return []; },
    async createEncounter() { return { id: 'o9' }; },
    async updateEncounter() { return { id: 'o1' }; },
    async softDeleteEncounter() {},
    ...over,
  } as unknown as PatientRepository;
}

function renderAt(path: string, patients: PatientRepository, rules: ValidationRule[] = [contextRule]) {
  return render(
    <I18nProvider>
      <ToastProvider>
        <RepositoryProvider
          bases={{ async getBase() { return listing; } } as unknown as BaseRepository}
          templates={templates(rules)}
          patients={patients}
          attachments={{ async listAttachments() { return []; } } as unknown as AttachmentRepository}
        >
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/bases/:id/patients/new/manual" element={<NewPatient mode="manual" />} />
              <Route path="/bases/:id/patients/:patientId" element={<PatientDetail />} />
              <Route path="/bases/:id/patients/:patientId/edit" element={<EditPatient />} />
              <Route path="/bases/:id/patients/:patientId/encounters/:encounterId/edit" element={<EditEncounter />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </ToastProvider>
    </I18nProvider>,
  );
}

async function openStep(user: ReturnType<typeof userEvent.setup>, name: string) {
  // Le formulaire d'occurrence porte son propre sommaire : celui de la fiche vient en premier.
  const [contents] = await screen.findAllByRole('navigation', { name: 'Sommaire du formulaire' });
  await user.click(within(contents).getByRole('button', { name }));
}

/** Le bouton Oui ou Non du champ « Trauma ». */
const trauma = (answer: 'Oui' | 'Non') =>
  within(screen.getByRole('group', { name: /Trauma/ })).getByRole('radio', { name: answer });

describe('L74c — contexte patient des occurrences', () => {
  test('§9.2 test 13 — cocher le pilote fait apparaître colonne et champ sans recharger', async () => {
    const user = userEvent.setup();
    const createEncounter = vi.fn(async (_patientId: string, _input: NewEncounterInput) => ({ id: 'o9' }));
    const getPatient = vi.fn();
    const patients = makePatients({ trauma: false }, [occurrence('o1', { niveau: 'C5' })], { createEncounter });
    const original = patients.getPatient.bind(patients);
    patients.getPatient = (async (...args: Parameters<typeof original>) => { getPatient(); return original(...args); }) as typeof patients.getPatient;
    renderAt('/bases/b1/patients/p1/edit', patients);

    await openStep(user, 'Lésions');
    let table = await screen.findByRole('table', { name: 'Occurrences de Lésions' });
    expect(within(table).queryByRole('columnheader', { name: 'Gradation AO' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ajouter une occurrence' }));
    expect(screen.queryByLabelText(/Gradation AO/)).not.toBeInTheDocument();

    // Coche « Trauma » sur la fiche, sans l'enregistrer.
    await openStep(user, 'Clinique');
    await user.click(trauma('Oui'));
    await openStep(user, 'Lésions');

    table = screen.getByRole('table', { name: 'Occurrences de Lésions' });
    expect(within(table).getByRole('columnheader', { name: 'Gradation AO' })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Niveau/), 'T3');
    await user.type(screen.getByLabelText(/Gradation AO/), 'B');
    expect(getPatient).toHaveBeenCalledTimes(1);

    // Le serveur lit la fiche ENREGISTREE (L74a) : tant que « Trauma » n'est pas enregistre,
    // rien ne part seul. L'action propose d'enregistrer la fiche puis l'occurrence (L74f,
    // `ChainedRecordSave.test.tsx`).
    expect(screen.queryByRole('button', { name: 'Enregistrer l’occurrence' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enregistrer la fiche puis l’occurrence' })).toBeInTheDocument();
    expect(createEncounter).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Gradation AO/)).toHaveValue('B');
  });

  test('§9.2 test 15 — fiche enregistrée avec le pilote : le payload est l’occurrence seule', async () => {
    const user = userEvent.setup();
    const createEncounter = vi.fn(async (_patientId: string, _input: NewEncounterInput) => ({ id: 'o9' }));
    renderAt('/bases/b1/patients/p1/edit', makePatients({ trauma: true }, [], { createEncounter }));

    await openStep(user, 'Lésions');
    await user.click(await screen.findByRole('button', { name: 'Ajouter une occurrence' }));
    await user.type(screen.getByLabelText(/Niveau/), 'T3');
    await user.type(screen.getByLabelText(/Gradation AO/), 'B');
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’occurrence' }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalledTimes(1));
    const payload = createEncounter.mock.calls[0][1].data;
    expect(payload).toEqual({ niveau: 'T3', gradation_ao: 'B' });
    expect(payload).not.toHaveProperty('trauma');
  });

  test('décocher le pilote masque de nouveau le champ en cours de saisie', async () => {
    const user = userEvent.setup();
    renderAt('/bases/b1/patients/p1/edit', makePatients({ trauma: true }, []));

    await openStep(user, 'Lésions');
    await user.click(await screen.findByRole('button', { name: 'Ajouter une occurrence' }));
    expect(screen.getByLabelText(/Gradation AO/)).toBeInTheDocument();

    await openStep(user, 'Clinique');
    await user.click(trauma('Non'));
    await openStep(user, 'Lésions');
    expect(screen.queryByLabelText(/Gradation AO/)).not.toBeInTheDocument();
  });

  test('§9.2 test 18 — un groupe sans règle de contexte s’affiche comme avant', async () => {
    const user = userEvent.setup();
    renderAt('/bases/b1/patients/p1/edit', makePatients({ trauma: false }, [occurrence('o1', { niveau: 'C5' })]), []);

    await openStep(user, 'Lésions');
    const table = await screen.findByRole('table', { name: 'Occurrences de Lésions' });
    expect(within(table).getByRole('columnheader', { name: 'Niveau' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Gradation AO' })).toBeInTheDocument();
  });

  test('la fiche en lecture retire la colonne masquée par le contexte, sauf si une ligne y porte une valeur', async () => {
    const { unmount } = renderAt('/bases/b1/patients/p1', makePatients({ trauma: false }, [occurrence('o1', { niveau: 'C5' })]));
    let table = await screen.findByRole('table', { name: 'Occurrences de Lésions' });
    expect(within(table).queryByRole('columnheader', { name: 'Gradation AO' })).not.toBeInTheDocument();
    // La colonne retirée n'est pas comptée comme un champ vide à réafficher.
    expect(screen.queryByRole('button', { name: /Afficher les champs vides/ })).not.toBeInTheDocument();
    unmount();

    renderAt('/bases/b1/patients/p1', makePatients({ trauma: false }, [occurrence('o1', { niveau: 'C5', gradation_ao: 'B' })]));
    table = await screen.findByRole('table', { name: 'Occurrences de Lésions' });
    expect(within(table).getByRole('columnheader', { name: 'Gradation AO' })).toBeInTheDocument();
  });

  test('§9.2 test 14 — création : les lignes tamponnées s’évaluent contre la fiche locale, et une ligne devenue incohérente bloque l’envoi', async () => {
    const user = userEvent.setup();
    const createPatient = vi.fn(async () => ({ id: 'p1', code: 'P-0001' }));
    const createEncounter = vi.fn(async (_patientId: string, _input: NewEncounterInput, _key: string) => ({ id: 'o1' }));
    const patients = {
      ...makePatients({}, []),
      async listPatients() { return []; },
      async findIdentityMatches() { return []; },
      async computeAge() { return null; },
      createPatient,
      createEncounter,
    } as unknown as PatientRepository;
    renderAt('/bases/b1/patients/new/manual', patients);

    await openStep(user, 'Clinique');
    await user.click(trauma('Oui'));
    await openStep(user, 'Lésions');
    await user.click(await screen.findByRole('button', { name: 'Ajouter une occurrence' }));
    await user.type(screen.getByRole('textbox', { name: /Niveau/ }), 'C5');
    await user.type(screen.getByRole('textbox', { name: /Gradation AO/ }), 'B');
    await user.click(screen.getByRole('button', { name: 'Conserver l’occurrence' }));
    const table = screen.getByRole('table', { name: 'Occurrences de Lésions' });
    expect(within(table).getByRole('columnheader', { name: 'Gradation AO' })).toBeInTheDocument();

    // Décocher le pilote rend la ligne incohérente : elle est signalée, l'envoi est refusé.
    await openStep(user, 'Clinique');
    await user.click(trauma('Non'));
    await openStep(user, 'Lésions');
    expect(screen.getByText('À revoir : la fiche a changé depuis la saisie de cette ligne.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enregistrer le patient' }));
    expect(await screen.findByText(/revoyez les lignes signalées/)).toBeInTheDocument();
    expect(createPatient).not.toHaveBeenCalled();

    // Recoché : même verdict qu'à la saisie, la fiche puis l'occurrence partent, sans clé permanente.
    await openStep(user, 'Clinique');
    await user.click(trauma('Oui'));
    await user.click(screen.getByRole('button', { name: 'Enregistrer le patient' }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalledTimes(1));
    expect(createPatient).toHaveBeenCalledTimes(1);
    expect(createEncounter.mock.calls[0][1].data).toEqual({ niveau: 'C5', gradation_ao: 'B' });
  });

  describe('correction d’une occurrence hors du tableau (EditEncounter, en ligne)', () => {
    const contextItem = (key: string): RecordFormContext['fields'][number] => ({
      field_key: key, definition_revision: 'v1', active_definition_revision: 'v1', scope: 'encounter',
      definition_state: 'defined', applicability: 'applicable', applicability_reason: 'applicable',
      repeatable_group_applicable: true, value_state: 'present', provenance: null,
      definition: { fieldKey: key }, active_definition: { fieldKey: key },
    } as RecordFormContext['fields'][number]);
    const formContext = {
      record_kind: 'encounter', record_id: 'o1', record_revision: 2, base_id: 'b1', active_revision: 1,
      record_definition_revision: 'v1',
      historical_definition: { version: { id: 'v1' } }, active_definition: { version: { id: 'v1' } },
      fields: [contextItem('niveau'), contextItem('gradation_ao')],
      values: { niveau: 'C5', gradation_ao: 'B' },
      current_obligations: [],
      completeness: {
        current_missing_field_keys: [], current_missing_count: 0, current_complete: true,
        historical_missing_field_keys: [], historical_missing_count: 0, historical_complete: true,
      },
      diagnosis_coverage: { diagnostics: [], counts: { covered: 0, common_only: 0, uncovered: 0, unclassified: 0 } },
      validation_status: 'draft', encounter_type: 'autre', context_fingerprint: `sha256:${'c'.repeat(64)}`,
    } as unknown as RecordFormContext;

    function occurrencePatients(getPatient: PatientRepository['getPatient']) {
      const updateEncounterCompatible = vi.fn(async (_input: CompatibleEncounterUpdateInput) => ({
        recordKind: 'encounter' as const, recordId: 'o1', recordRevision: 3, validationStatus: 'draft',
        operationId: 'op', activeRevision: 1, recordDefinitionRevision: 'v1', contextFingerprint: `sha256:${'d'.repeat(64)}`,
      }));
      const patients = {
        ...makePatients({ trauma: true }, []),
        getPatient,
        async getEncounter() { return occurrence('o1', { niveau: 'C5', gradation_ao: 'B' }); },
        async getEncounterFormContext() { return formContext; },
        updateEncounterCompatible,
      } as unknown as PatientRepository;
      return { patients, updateEncounterCompatible };
    }

    test('la variable pilotée par la fiche reste affichée et sa valeur n’est jamais retirée', async () => {
      const user = userEvent.setup();
      const { patients, updateEncounterCompatible } = occurrencePatients(async () => ({
        id: 'p1', code: 'P-0001', templateVersionId: 'v1', data: { trauma: true },
        validationStatus: 'draft', version: 3, identity: null,
      }) as PatientListItem);
      renderAt('/bases/b1/patients/p1/encounters/o1/edit', patients);

      expect(await screen.findByLabelText(/Gradation AO/)).toHaveValue('B');
      await user.clear(screen.getByLabelText(/Niveau/));
      await user.type(screen.getByLabelText(/Niveau/), 'T4');
      await user.type(screen.getByLabelText(/motif de la correction/i), 'correction fictive');
      await user.click(screen.getByRole('button', { name: /enregistrer/i }));

      await waitFor(() => expect(updateEncounterCompatible).toHaveBeenCalledTimes(1));
      expect(updateEncounterCompatible.mock.calls[0][0].patch).toEqual({ niveau: 'T4' });
    });

    test('fiche du patient illisible : la correction échoue plutôt que de retirer une valeur', async () => {
      const user = userEvent.setup();
      const { patients, updateEncounterCompatible } = occurrencePatients(async () => { throw new Error('réseau'); });
      renderAt('/bases/b1/patients/p1/encounters/o1/edit', patients);

      await screen.findByLabelText(/Niveau/);
      await user.type(screen.getByLabelText(/motif de la correction/i), 'correction fictive');
      await user.click(screen.getByRole('button', { name: /enregistrer/i }));
      expect(await screen.findByText(/Fiche du patient illisible/)).toBeInTheDocument();
      expect(updateEncounterCompatible).not.toHaveBeenCalled();
    });
  });
});
