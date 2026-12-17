// @vitest-environment jsdom
// Monter / Descendre dans « Modifier le formulaire » : la variable change de place DANS sa
// section, meme quand sa voisine dans la liste complete appartient a une autre section.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import type { BaseListing } from '../../data/bases';
import type {
  FormDefinition,
  FormPreparation,
  FormPreparationOpenResult,
  FormPreparationReceipt,
  FormPreparationRepository,
  FormPreparationSave,
} from '../../data/formPreparations';
import type { TemplateField, TemplateSection, TemplateVersion } from '../../data/types';
import type { TemplateRepository } from '../../data/templates';
import { FormPreparationEditor } from './FormPreparationEditor';

const version: TemplateVersion = {
  id: 'version-source', templateId: 'template-source', versionNumber: 4, status: 'published',
  diagnosisConfiguration: [], diagnosisContext: [],
};

const sections: TemplateSection[] = [
  { id: 'section-clinical', sectionKey: 'clinical', label: 'Clinique', displayOrder: 0, parentSectionKey: null },
  { id: 'section-bio', sectionKey: 'bio', label: 'Biologie', displayOrder: 1, parentSectionKey: null },
];

// Ordre global entrelace : Poids (Clinique), Creatinine (Biologie), Temperature (Clinique).
const field = (key: string, label: string, section: 'clinical' | 'bio', displayOrder: number): TemplateField => ({
  id: `field-${key}`, fieldKey: key, label, scope: 'encounter', section,
  sectionId: `section-${section}`, sectionLabel: section === 'bio' ? 'Biologie' : 'Clinique',
  sectionOrder: section === 'bio' ? 1 : 0, parentSectionKey: null,
  type: 'number', unit: null, allowedValues: null, allowedOptions: null, required: false,
  minValue: null, maxValue: null, allowMissingCodes: false, displayOrder, encounterTypes: null, inUse: true,
});
const fields: TemplateField[] = [
  field('weight', 'Poids', 'clinical', 0), field('creat', 'Creatinine', 'bio', 1), field('temp', 'Temperature', 'clinical', 2),
];

const definition: FormDefinition = {
  sections: [
    { sectionKey: 'clinical', label: 'Clinique', displayOrder: 0, parentSectionKey: null },
    { sectionKey: 'bio', label: 'Biologie', displayOrder: 1, parentSectionKey: null },
  ],
  commonGroups: [],
  fields: fields.map((f) => ({
    fieldKey: f.fieldKey, label: f.label, scope: 'encounter', sectionKey: f.section, type: 'number',
    unit: null, allowedValues: null, allowedOptions: null, required: false, minValue: null, maxValue: null,
    allowMissingCodes: false, displayOrder: f.displayOrder, encounterTypes: null, description: null, defaultValue: null,
    missingReasons: null, isMultiple: false, formula: null, commonGroupKey: null,
  })),
  rules: [],
  diagnosisConfiguration: [],
};

const source = { version, fields, rules: [], sections };
const listing: BaseListing = {
  base: {
    id: 'base-1', name: 'Registre fictif', specialty: null, ownerUserId: 'owner-1',
    currentTemplateVersionId: version.id, observationModel: 'longitudinal',
  },
  role: 'owner',
  permissions: { canViewIdentity: true, canViewRawDocuments: true, canEditStructuredData: true, canExportData: true, canManageAccess: true },
  templateName: 'Registre fictif', versionNumber: version.versionNumber,
};

function preparation(payload: FormDefinition, state: FormPreparation['state'] = 'active', revision = 1): FormPreparation {
  return {
    id: 'preparation-1', baseId: 'base-1', sourceTemplateVersionId: version.id,
    sourceRevision: 7, sourceFingerprint: 'sha256:source-fingerprint', preparationRevision: revision,
    contentFingerprint: 'sha256:content-fingerprint', classification: 'additive', state,
    createdAt: '2026-09-17T08:00:00.000Z', updatedAt: '2026-09-17T08:00:00.000Z',
    expiresAt: '2026-09-18T08:00:00.000Z', payload,
  };
}

function receipt(
  next: FormPreparation,
  operationId: string,
  operationKind: FormPreparationReceipt['operationKind'],
  impact?: Record<string, unknown>,
  application?: Record<string, unknown>,
): FormPreparationReceipt {
  return {
    preparation: next,
    operationId,
    operationKind,
    audit: {
      sourceRevision: next.sourceRevision, sourceFingerprint: next.sourceFingerprint,
      contentFingerprint: next.contentFingerprint, preparationRevision: next.preparationRevision,
      state: next.state, classification: next.classification,
    },
    ...(impact ? { impact } : {}),
    ...(application ? { application } : {}),
  };
}

function openResult(next: FormPreparation | null = null): FormPreparationOpenResult {
  return {
    preparation: next,
    persisted: next !== null,
    context: {
      baseId: 'base-1', sourceTemplateVersionId: version.id, sourceRevision: 7,
      sourceFingerprint: 'sha256:source-fingerprint', definition,
    },
  };
}

function makePreparationRepository(options: {
  initial?: FormPreparation | null;
  save?: (input: FormPreparationSave) => Promise<FormPreparationReceipt>;
  preview?: FormPreparationRepository['preview'];
  apply?: FormPreparationRepository['apply'];
} = {}): FormPreparationRepository {
  let current = options.initial ?? null;
  const repository = {
    available: true,
    openOrResume: vi.fn(async () => openResult(current)),
    read: vi.fn(async () => current!),
    save: vi.fn(async (input: FormPreparationSave) => {
      if (options.save) return options.save(input);
      current = preparation(input.payload, 'active', (current?.preparationRevision ?? 0) + 1);
      return receipt(current, input.operationId, 'save');
    }),
    preview: vi.fn(async (...args: Parameters<NonNullable<typeof options.preview>>) => {
      if (options.preview) return options.preview(...args);
      current = preparation(current!.payload, 'ready', current!.preparationRevision + 1);
      return receipt(current, args[0].operationId, 'preview', {
        serverCounts: { patients: 2, encounters: 3 },
        addedFields: ['weight'], addedSections: [], addedCommonGroups: [], addedRules: [], addedDiagnosisAssociations: [],
        clinicalWrites: { patients: 0, encounters: 0, values: 0 }, identityWrites: 0, documentWrites: 0,
      });
    }),
    apply: vi.fn(async (...args: Parameters<NonNullable<typeof options.apply>>) => {
      if (options.apply) return options.apply(...args);
      current = preparation(current!.payload, 'applied', current!.preparationRevision + 1);
      return receipt(current, args[0].operationId, 'apply', undefined, { baseId: 'base-1', targetRevision: 8 });
    }),
    resume: vi.fn(async (input) => {
      current = preparation(current!.payload, 'active', current!.preparationRevision + 1);
      return receipt(current, input.operationId, 'resume');
    }),
    discard: vi.fn(async (input) => {
      current = preparation(current!.payload, 'discarded', current!.preparationRevision + 1);
      return receipt(current, input.operationId, 'discard');
    }),
    issuePurgeChallenge: vi.fn(async () => ({ challengeId: 'not-used', baseId: 'base-1', expiresAt: '', code: 'K7M3R' })),
    preparePurgeChallenge: vi.fn(async () => ({ challengeId: 'not-used', baseId: 'base-1', expiresAt: '' })),
    confirmPurgeChallenge: vi.fn(async () => ({ confirmed: true as const, baseId: 'base-1', challengeId: 'not-used', operationId: 'not-used' })),
  } as unknown as FormPreparationRepository;
  return repository;
}

function renderEditor(repository: FormPreparationRepository, templates: TemplateRepository = {
  getVersion: vi.fn(async () => source),
} as unknown as TemplateRepository) {
  return render(
    <I18nProvider>
      <RepositoryProvider templates={templates} formPreparations={repository}>
        <FormPreparationEditor baseId="base-1" listing={listing} onBack={() => undefined} />
      </RepositoryProvider>
    </I18nProvider>,
  );
}



describe('FormPreparationEditor — fleches monter et descendre', () => {
  test('monter une variable dont la voisine globale est dans une autre section', async () => {
    const user = userEvent.setup();
    renderEditor(makePreparationRepository());
    await user.click(await screen.findByRole('button', { name: 'Modifier le formulaire' }));
    await screen.findByRole('heading', { name: 'Registre fictif' });
    const labels = () => screen.getAllByRole('button', { name: /^Modifier la variable · / })
      .map((button) => button.getAttribute('aria-label')?.replace('Modifier la variable · ', ''));
    expect(labels()).toEqual(['Poids', 'Temperature']);
    await user.click(screen.getByRole('button', { name: 'Monter · Temperature' }));
    await waitFor(() => expect(labels()).toEqual(['Temperature', 'Poids']));
    expect(screen.getByRole('button', { name: 'Monter · Temperature' })).toBeDisabled();
  });
});
