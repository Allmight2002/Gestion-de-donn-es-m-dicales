// @vitest-environment jsdom
// Test de rendu de l'export (cahier §9.2/§9.3) avec repos INJECTES.
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { ExportPanel } from './ExportPanel';
import type { BaseRepository, BaseListing, ObservationModel } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type { ExportRepository, RecordExportInput, ExportLogItem } from '../../data/exports';
import type { CohortRepository } from '../../data/cohorts';
import type { AuditRepository } from '../../data/audit';
import type { TemplateField, TemplateSection } from '../../data/types';

beforeAll(() => {
  // jsdom n'implemente pas createObjectURL ; le composant le protege deja par try/catch.
  if (!('createObjectURL' in URL)) (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => 'blob:x';
  if (!('revokeObjectURL' in URL)) (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
});

afterEach(() => {
  vi.restoreAllMocks();
});

function listingFor(observationModel: ObservationModel): BaseListing {
  return {
    base: { id: 'b1', name: 'Base', specialty: null, ownerUserId: 'u', currentTemplateVersionId: 'v1', observationModel },
    role: 'owner', permissions: { canViewIdentity: true, canViewRawDocuments: true, canEditStructuredData: true, canExportData: true, canManageAccess: true }, templateName: 'Neuro', versionNumber: 1,
  };
}
const baseListing: BaseListing = listingFor('longitudinal');
function field(p: Partial<TemplateField> & Pick<TemplateField, 'fieldKey' | 'label' | 'type' | 'scope'>): TemplateField {
  return { id: p.fieldKey, section: 'clinique', unit: null, allowedValues: null, required: false, minValue: null, maxValue: null, allowMissingCodes: false, displayOrder: 0, ...p };
}
const baseRepo = { async getBase() { return baseListing; } } as unknown as BaseRepository;
const templateRepo = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [
        field({ fieldKey: 'sexe', label: 'Sexe', scope: 'patient', type: 'select' }),
        field({ fieldKey: 'glasgow_score', label: 'Glasgow', scope: 'encounter', type: 'integer' }),
      ],
      rules: [],
    };
  },
} as unknown as TemplateRepository;

describe('ExportPanel', () => {
  test('genere et conserve un export CSV (trace recordExport)', async () => {
    const recordExport = vi.fn(async (_i: RecordExportInput): Promise<ExportLogItem> => ({
      id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 1, encounterCount: 1, fileHash: 'deadbeef', storedFilePath: null,
    }));
    const exportsRepo = {
      recordExport,
      async listExports() { return []; },
    } as unknown as ExportRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={templateRepo} exports={exportsRepo}>
          <MemoryRouter initialEntries={['/bases/b1/cohorts/c1/export']}>
            <Routes>
              <Route path="/bases/:id/cohorts/:cohortId/export" element={<ExportPanel />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    await screen.findByText('Exporter une cohorte');
    await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));

    await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
    const arg = recordExport.mock.calls[0][0];
    expect(arg.format).toBe('csv');
    expect(arg.profile).toBe('analysis');
    expect(arg.options).toMatchObject({ mode: 'encounter', rule: 'last', scope: 'matching' });
    expect('content' in arg).toBe(false);
  });

  // La forme des lignes n'est une QUESTION que la ou elle en est une : le modele
  // d'observation est verrouille des la premiere saisie, l'ecran en deduit le reste.
  async function exportWithModel(observationModel: ObservationModel) {
    const recordExport = vi.fn(async (_i: RecordExportInput): Promise<ExportLogItem> => ({
      id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 1, encounterCount: 1, fileHash: 'deadbeef', storedFilePath: null,
    }));
    const modelRepo = { async getBase() { return listingFor(observationModel); } } as unknown as BaseRepository;
    const exportsRepo = { recordExport, async listExports() { return []; } } as unknown as ExportRepository;
    render(
      <I18nProvider>
        <RepositoryProvider bases={modelRepo} templates={templateRepo} exports={exportsRepo}>
          <MemoryRouter initialEntries={['/bases/b1/cohorts/c1/export']}>
            <Routes>
              <Route path="/bases/:id/cohorts/:cohortId/export" element={<ExportPanel />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );
    await screen.findByText('Exporter une cohorte');
    return recordExport;
  }

  test('une seule saisie par participant : la forme est annoncee, plus demandee', async () => {
    const recordExport = await exportWithModel('cross_sectional');
    // Audit UI mobile, lot 4 (5.8-A) : une phrase, pas un champ ; son aide derriere un ⓘ.
    const shape = (await screen.findByText('Une ligne par participant')).closest('p');
    expect(shape).toHaveTextContent('Forme du fichier : Une ligne par participant');
    expect(screen.queryByRole('combobox', { name: /type d'export/i })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /agrégation/i })).toBeNull();
    await userEvent.click(within(shape as HTMLElement).getByRole('button', { name: 'À propos de « Forme du fichier »' }));
    expect(screen.getByRole('dialog', { name: 'À propos de « Forme du fichier »' }))
      .toHaveTextContent('Déterminée par le modèle d’observation de la base.');
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));

    await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
    await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
    expect(recordExport.mock.calls[0][0].options).toMatchObject({ mode: 'patient', scope: 'matching' });
  });

  test('registre d\'evenements : une ligne par evenement, sans question', async () => {
    const recordExport = await exportWithModel('event_registry');
    await screen.findByText('Une ligne par événement');
    expect(screen.queryByRole('combobox', { name: /type d'export/i })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
    await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
    expect(recordExport.mock.calls[0][0].options).toMatchObject({ mode: 'encounter' });
  });

  test('suivi repete : une ligne par rencontre, sans question', async () => {
    const recordExport = await exportWithModel('longitudinal');
    await screen.findByText('Une ligne par rencontre, variables du patient répétées');
    expect(screen.queryByRole('combobox', { name: /type d'export/i })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /agrégation/i })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
    await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
    expect(recordExport.mock.calls[0][0].options).toMatchObject({ mode: 'encounter' });
  });

  test('l aide du profil passe derriere un ⓘ et decrit toujours le champ', async () => {
    await exportWithModel('longitudinal');
    const profile = screen.getByRole('combobox', { name: 'Profil de données' });
    expect(profile).toHaveAccessibleDescription(/Analyse est le profil par défaut/);
    await userEvent.click(screen.getByRole('button', { name: 'À propos de « Profil de données »' }));
    expect(screen.getByRole('dialog', { name: 'À propos de « Profil de données »' }))
      .toHaveTextContent(/Complet conserve la structure historique/);
  });

  test('permet de choisir le profil complet et le format XLSX', async () => {
    const recordExport = await exportWithModel('longitudinal');
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /profil de données/i }),
      'complete',
    );
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /format/i }), 'xlsx');

    await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
    await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
    expect(recordExport.mock.calls[0][0]).toMatchObject({ profile: 'complete', format: 'xlsx' });
  });

  test('CSV pour Excel en francais : un CSV dont la forme est demandee au serveur ; le CSV simple ne la demande pas', async () => {
    const recordExport = await exportWithModel('longitudinal');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /format/i }), 'csv_excel');
    await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
    await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
    expect(recordExport.mock.calls[0][0]).toMatchObject({ format: 'csv', options: { csvDialect: 'excel_fr' } });

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /format/i }), 'csv');
    await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
    await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(2));
    expect(recordExport.mock.calls[1][0].format).toBe('csv');
    expect('csvDialect' in recordExport.mock.calls[1][0].options).toBe(false);
  });

  // Parcours principal : l'export ne demande plus de constituer une cohorte. Le figeage a
  // toujours lieu -- il cesse d'etre une demarche a la charge du medecin.
  test('sans cohorte : la population est figee a la volee, puis exportee', async () => {
    const createSnapshot = vi.fn(async () => ({ id: 'auto-1' }));
    const recordExport = vi.fn(async (_i: RecordExportInput): Promise<ExportLogItem> => ({
      id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 4, encounterCount: 6, fileHash: 'deadbeef', storedFilePath: null,
    }));
    const listBaseExports = vi.fn(async () => []);
    const exportsRepo = { recordExport, async listExports() { return []; }, listBaseExports } as unknown as ExportRepository;
    const cohortsRepo = { createSnapshot } as unknown as CohortRepository;

    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={templateRepo} exports={exportsRepo} cohorts={cohortsRepo}>
          <MemoryRouter initialEntries={['/bases/b1/export']}>
            <Routes>
              <Route path="/bases/:id/export" element={<ExportPanel />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    await screen.findByRole('heading', { name: 'Exporter les données' });
    // L'historique est celui de la BASE : sans cohorte, il n'y a pas de cohorte a interroger.
    await waitFor(() => expect(listBaseExports).toHaveBeenCalledWith('b1'));

    await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
    await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
    expect(createSnapshot).toHaveBeenCalledWith(
      'b1',
      expect.stringContaining('Toutes les données'),
      { conditions: [] },
      false,
    );
    expect(recordExport.mock.calls[0][0].cohortId).toBe('auto-1');
    expect(recordExport.mock.calls[0][0].profile).toBe('analysis');
  });

  test('telecharge un export conserve via URL signee (et trace best-effort en local)', async () => {
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const getExportDownloadUrl = vi.fn(async () => 'https://signed.test/export.csv');
    const logExportRead = vi.fn(async () => {});
    const exportsRepo = {
      async recordExport() {
        return {
          id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 0, encounterCount: 0, fileHash: 'deadbeef', storedFilePath: 'p',
        };
      },
      async listExports() {
        return [{
          id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 1, encounterCount: 2, fileHash: 'deadbeef', storedFilePath: 'b/c/export.csv',
          fileName: 'meddata_base_cohorte_patients_2024-01-01_08-30-00Z.csv',
          profile: 'complete',
        }];
      },
      getExportDownloadUrl,
    } as unknown as ExportRepository;

    render(
      <I18nProvider>
        <RepositoryProvider
          bases={baseRepo}
          templates={templateRepo}
          exports={exportsRepo}
          audit={{ logExportRead } as unknown as AuditRepository}
        >
          <MemoryRouter initialEntries={['/bases/b1/cohorts/c1/export']}>
            <Routes>
              <Route path="/bases/:id/cohorts/:cohortId/export" element={<ExportPanel />} />
            </Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );

    const historyHash = await screen.findByText(/deadbeef/);
    const historyEntry = historyHash.closest('li');
    expect(historyEntry).not.toBeNull();
    expect(within(historyEntry as HTMLLIElement).getByText(/Complet — structure actuelle/)).toBeTruthy();
    await userEvent.click(within(historyEntry as HTMLLIElement).getByRole('button', { name: 'Télécharger' }));
    await waitFor(() => expect(getExportDownloadUrl).toHaveBeenCalledWith('x', 'b/c/export.csv'));
    expect(anchorClick).toHaveBeenCalledOnce();
    const downloadLink = anchorClick.mock.instances[0] as HTMLAnchorElement;
    expect(downloadLink.href).toBe('https://signed.test/export.csv');
    expect(downloadLink.download).toBe('meddata_base_cohorte_patients_2024-01-01_08-30-00Z.csv');
    expect(downloadLink.rel).toBe('noopener');
    // En local/demo (pas d'Edge), le telechargement laisse une trace via la RPC log_export_read.
    await waitFor(() => expect(logExportRead).toHaveBeenCalledWith('x'));
  });

  // L53 — projection d'export par BLOCS. L'ecran ne propose que les sections RACINES de la
  // version courante ; les sous-sections suivent leur bloc et ne se choisissent jamais seules.
  describe('projection par blocs (L53)', () => {
    const SECTIONS: TemplateSection[] = [
      { id: 's1', sectionKey: 'tuberculose', label: 'Tuberculose', displayOrder: 0, parentSectionKey: null },
      { id: 's2', sectionKey: 'tb_biologie', label: 'Biologie', displayOrder: 1, parentSectionKey: 'tuberculose' },
      { id: 's3', sectionKey: 'malnutrition', label: 'Malnutrition', displayOrder: 2, parentSectionKey: null },
    ];

    async function renderWithSections(sections: TemplateSection[] | Error) {
      const recordExport = vi.fn(async (_i: RecordExportInput): Promise<ExportLogItem> => ({
        id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 1, encounterCount: 1, fileHash: 'deadbeef', storedFilePath: null,
      }));
      const repo = {
        ...templateRepo,
        async getSections() {
          if (sections instanceof Error) throw sections;
          return sections;
        },
      } as unknown as TemplateRepository;
      const exportsRepo = { recordExport, async listExports() { return []; } } as unknown as ExportRepository;
      render(
        <I18nProvider>
          <RepositoryProvider bases={baseRepo} templates={repo} exports={exportsRepo}>
            <MemoryRouter initialEntries={['/bases/b1/cohorts/c1/export']}>
              <Routes>
                <Route path="/bases/:id/cohorts/:cohortId/export" element={<ExportPanel />} />
              </Routes>
            </MemoryRouter>
          </RepositoryProvider>
        </I18nProvider>,
      );
      await screen.findByText('Exporter une cohorte');
      return recordExport;
    }

    test('seules les sections RACINES sont proposees, jamais les sous-sections', async () => {
      await renderWithSections(SECTIONS);
      await userEvent.selectOptions(screen.getByRole('combobox', { name: /blocs à exporter/i }), 'selected');
      expect(screen.getByRole('checkbox', { name: 'Tuberculose' })).toBeTruthy();
      expect(screen.getByRole('checkbox', { name: 'Malnutrition' })).toBeTruthy();
      // `tb_biologie` suit son bloc : elle n'a pas de case a elle.
      expect(screen.queryByRole('checkbox', { name: 'Biologie' })).toBeNull();
      // Le tronc commun est annonce comme toujours inclus, donc jamais decochable.
      expect(screen.getByText(/tronc commun/i)).toBeTruthy();
    });

    test('la projection choisie part telle quelle dans les options', async () => {
      const recordExport = await renderWithSections(SECTIONS);
      await userEvent.selectOptions(screen.getByRole('combobox', { name: /blocs à exporter/i }), 'selected');
      await userEvent.click(screen.getByRole('checkbox', { name: 'Tuberculose' }));
      await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
      await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
      expect(recordExport.mock.calls[0][0].options).toMatchObject({
        sectionProjection: { mode: 'selected', blockKeys: ['tuberculose'] },
      });
    });

    test('par defaut la projection resolue est `all` : le fichier ne change pas', async () => {
      const recordExport = await renderWithSections(SECTIONS);
      await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
      await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
      expect(recordExport.mock.calls[0][0].options).toMatchObject({ sectionProjection: { mode: 'all' } });
    });

    test('selection vide : l export est retenu et l ecran dit pourquoi', async () => {
      const recordExport = await renderWithSections(SECTIONS);
      await userEvent.selectOptions(screen.getByRole('combobox', { name: /blocs à exporter/i }), 'selected');
      expect(screen.getByRole('button', { name: 'Exporter les données' })).toHaveProperty('disabled', true);
      expect(screen.getByText(/Choisissez au moins un bloc/)).toBeTruthy();
      expect(recordExport).not.toHaveBeenCalled();
    });

    test('aucune section : l ecran ne propose pas de projection', async () => {
      await renderWithSections([]);
      expect(screen.queryByRole('combobox', { name: /blocs à exporter/i })).toBeNull();
    });

    test('lecture des sections en echec : l export complet reste possible', async () => {
      // Le choix des blocs est un confort ; il ne doit jamais bloquer l'export.
      const recordExport = await renderWithSections(new Error('sections illisibles'));
      expect(screen.queryByRole('combobox', { name: /blocs à exporter/i })).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
      await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
      expect(recordExport.mock.calls[0][0].options).toMatchObject({ sectionProjection: { mode: 'all' } });
    });
  });

  // Avec des dizaines de blocs, on choisit une categorie diagnostique : ses blocs associes
  // (regles d'affichage canoniques) sont coches et seuls eux restent affiches.
  describe('projection par categorie diagnostique', () => {
    const SECTIONS: TemplateSection[] = [
      { id: 's1', sectionKey: 'tuberculose', label: 'Tuberculose', displayOrder: 0, parentSectionKey: null },
      { id: 's2', sectionKey: 'malnutrition', label: 'Malnutrition', displayOrder: 1, parentSectionKey: null },
      { id: 's3', sectionKey: 'vih', label: 'VIH', displayOrder: 2, parentSectionKey: null },
    ];
    const show = (codes: string[], section: string) => ({ id: section, message: null, severity: 'error' as const,
      rule: { if: { field: 'diag', operator: 'contains_any', value: codes }, then: { section, operator: 'visible' } } });
    const repo = {
      async getSections() { return SECTIONS; },
      async getVersion() {
        return {
          version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const,
            diagnosisContext: [{ scope: 'encounter', diagnosisFieldKey: 'diag', terminologyReleaseId: null,
              commonOnlyCodes: [], proposalFieldKey: 'diag_autre', recognizedCodes: ['TB', 'HIV'] }] },
          fields: [
            field({ fieldKey: 'diag', label: 'Diagnostic', scope: 'encounter', type: 'multiselect',
              allowedOptions: [{ valueKey: 'TB', label: 'Tuberculose pulmonaire', isActive: true },
                { valueKey: 'HIV', label: 'Infection VIH', isActive: true }] } as Parameters<typeof field>[0]),
            field({ fieldKey: 'crachat', label: 'Crachat', scope: 'encounter', type: 'text', section: 'tuberculose' }),
            field({ fieldKey: 'poids', label: 'Poids', scope: 'encounter', type: 'number', section: 'malnutrition' }),
            field({ fieldKey: 'cd4', label: 'CD4', scope: 'encounter', type: 'integer', section: 'vih' }),
          ],
          rules: [show(['TB'], 'tuberculose'), show(['TB', 'HIV'], 'malnutrition'), show(['HIV'], 'vih')],
          sections: SECTIONS,
        };
      },
    } as unknown as TemplateRepository;

    test('une categorie coche et limite les blocs, la projection part restreinte', async () => {
      const recordExport = vi.fn(async (_i: RecordExportInput): Promise<ExportLogItem> => ({
        id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 1, encounterCount: 1, fileHash: 'deadbeef', storedFilePath: null,
      }));
      const exportsRepo = { recordExport, async listExports() { return []; } } as unknown as ExportRepository;
      render(
        <I18nProvider>
          <RepositoryProvider bases={baseRepo} templates={repo} exports={exportsRepo}>
            <MemoryRouter initialEntries={['/bases/b1/cohorts/c1/export']}>
              <Routes>
                <Route path="/bases/:id/cohorts/:cohortId/export" element={<ExportPanel />} />
              </Routes>
            </MemoryRouter>
          </RepositoryProvider>
        </I18nProvider>,
      );
      await screen.findByText('Exporter une cohorte');
      await userEvent.selectOptions(await screen.findByRole('combobox', { name: /blocs à exporter/i }), 'selected');
      await userEvent.click(await screen.findByRole('checkbox', { name: /Tuberculose pulmonaire/ }));

      expect(screen.getByRole('checkbox', { name: 'Tuberculose' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Malnutrition' })).toBeChecked();
      expect(screen.queryByRole('checkbox', { name: 'VIH' })).toBeNull();
      expect(screen.getByText(/2 bloc\(s\) exporté\(s\)/)).toBeInTheDocument();

      // Un bloc reste decochable un par un.
      await userEvent.click(screen.getByRole('checkbox', { name: 'Malnutrition' }));
      await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
      await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
      expect(recordExport.mock.calls[0][0].options).toMatchObject({
        sectionProjection: { mode: 'selected', blockKeys: ['tuberculose'] },
      });
    });

    async function renderBaseExport() {
      const createSnapshot = vi.fn(async () => ({ id: 'tous' }));
      const createSnapshotByDiagnosis = vi.fn(async () => ({ id: 'par-categorie' }));
      const recordExport = vi.fn(async (_i: RecordExportInput): Promise<ExportLogItem> => ({
        id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 1, encounterCount: 2, fileHash: 'deadbeef', storedFilePath: null,
      }));
      const exportsRepo = { recordExport, async listBaseExports() { return []; } } as unknown as ExportRepository;
      const cohortsRepo = { createSnapshot, createSnapshotByDiagnosis } as unknown as CohortRepository;
      render(
        <I18nProvider>
          <RepositoryProvider bases={baseRepo} templates={repo} exports={exportsRepo} cohorts={cohortsRepo}>
            <MemoryRouter initialEntries={['/bases/b1/export']}>
              <Routes>
                <Route path="/bases/:id/export" element={<ExportPanel />} />
              </Routes>
            </MemoryRouter>
          </RepositoryProvider>
        </I18nProvider>,
      );
      await screen.findByRole('heading', { name: 'Exporter les données' });
      await userEvent.selectOptions(await screen.findByRole('combobox', { name: /blocs à exporter/i }), 'selected');
      await userEvent.click(await screen.findByRole('checkbox', { name: /Tuberculose pulmonaire/ }));
      return { createSnapshot, createSnapshotByDiagnosis, recordExport };
    }

    test('par defaut, tous les patients partent, meme sans categorie', async () => {
      const { createSnapshot, createSnapshotByDiagnosis, recordExport } = await renderBaseExport();
      expect(screen.getByRole('radio', { name: /Tous les patients/ })).toBeChecked();
      await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
      await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
      expect(createSnapshot).toHaveBeenCalledWith('b1', expect.stringContaining('Toutes les données'), { conditions: [] }, false);
      expect(createSnapshotByDiagnosis).not.toHaveBeenCalled();
      expect(recordExport.mock.calls[0][0].cohortId).toBe('tous');
    });

    test('seulement les patients des categories cochees : population figee par diagnostic', async () => {
      const { createSnapshot, createSnapshotByDiagnosis, recordExport } = await renderBaseExport();
      await userEvent.click(screen.getByRole('radio', { name: /Seulement les patients des catégories cochées/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
      await waitFor(() => expect(recordExport).toHaveBeenCalledTimes(1));
      expect(createSnapshotByDiagnosis).toHaveBeenCalledWith(
        'b1', expect.stringContaining('Tuberculose pulmonaire'), ['TB'], false,
      );
      expect(createSnapshot).not.toHaveBeenCalled();
      expect(recordExport.mock.calls[0][0].cohortId).toBe('par-categorie');
    });
  });

  // UX-15 — etat d'execution, echec pres de l'action, bilan lisible de l'historique.
  describe('etat d execution et bilan (UX-15)', () => {
    const SECTIONS: TemplateSection[] = [
      { id: 's1', sectionKey: 'tuberculose', label: 'Tuberculose', displayOrder: 0, parentSectionKey: null },
      { id: 's3', sectionKey: 'malnutrition', label: 'Malnutrition', displayOrder: 2, parentSectionKey: null },
    ];
    const withSections = {
      ...templateRepo,
      async getSections() { return SECTIONS; },
    } as unknown as TemplateRepository;

    function renderExport(exportsRepo: ExportRepository, templates: TemplateRepository = withSections) {
      return render(
        <I18nProvider>
          <RepositoryProvider bases={baseRepo} templates={templates} exports={exportsRepo}>
            <MemoryRouter initialEntries={['/bases/b1/cohorts/c1/export']}>
              <Routes>
                <Route path="/bases/:id/cohorts/:cohortId/export" element={<ExportPanel />} />
              </Routes>
            </MemoryRouter>
          </RepositoryProvider>
        </I18nProvider>,
      );
    }

    test('la generation annonce son etat, sans progression chiffree, puis son resultat', async () => {
      let finish: ((item: ExportLogItem) => void) | null = null;
      const exportsRepo = {
        recordExport: () => new Promise<ExportLogItem>((resolve) => { finish = resolve; }),
        async listExports() { return []; },
      } as unknown as ExportRepository;
      renderExport(exportsRepo);

      await screen.findByText('Exporter une cohorte');
      await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
      const enCours = await screen.findByRole('button', { name: 'Génération en cours…' });
      expect(enCours).toBeDisabled();
      expect(enCours).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByRole('status')).toHaveTextContent(/sans progression chiffrée/);
      expect(screen.queryByText('%')).not.toBeInTheDocument();

      finish!({ id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 1, encounterCount: 1, fileHash: 'abc', storedFilePath: null });
      expect(await screen.findByText(/Export terminé/)).toHaveTextContent(/Exports conservés/);
    });

    test('un echec de generation reste pres de l action et se relance', async () => {
      let attempts = 0;
      const exportsRepo = {
        async recordExport(): Promise<ExportLogItem> {
          attempts += 1;
          if (attempts === 1) throw new Error('Edge indisponible');
          return { id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 1, encounterCount: 1, fileHash: 'abc', storedFilePath: null };
        },
        async listExports() { return []; },
      } as unknown as ExportRepository;
      renderExport(exportsRepo);

      await screen.findByText('Exporter une cohorte');
      await userEvent.click(screen.getByRole('button', { name: 'Exporter les données' }));
      const refus = await screen.findByRole('alert');
      expect(refus).toHaveTextContent(/La génération n’a pas abouti/);
      expect(refus).toHaveTextContent('Edge indisponible');

      await userEvent.click(screen.getByRole('button', { name: 'Relancer la génération' }));
      expect(await screen.findByText(/Export terminé/)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    test('un telechargement en echec ne dit pas que l export a echoue et garde l historique', async () => {
      const exportsRepo = {
        async recordExport(): Promise<ExportLogItem> { throw new Error('non utilise'); },
        async listExports(): Promise<ExportLogItem[]> {
          return [{
            id: 'x', format: 'csv', exportedAt: '2024-01-01', patientCount: 3, encounterCount: 7, fileHash: 'deadbeef',
            storedFilePath: 'b/c/export.csv', profile: 'analysis', rowShape: 'encounter',
            projection: { mode: 'selected', blockKeys: ['tuberculose', 'bloc_disparu'] },
            excluded: { patients: 2, encounters: 1 },
          }];
        },
        async getExportDownloadUrl() { throw new Error('URL non signee'); },
      } as unknown as ExportRepository;
      renderExport(exportsRepo);

      const ligne = (await screen.findByText(/3 patient\(s\)/)).closest('li') as HTMLLIElement;
      expect(within(ligne).getByText(/Une ligne par rencontre/)).toBeInTheDocument();
      // Audit UI mobile, lot 4 : l'empreinte revient a la ligne au lieu d'elargir la page.
      expect(within(ligne).getByText('deadbeef')).toHaveClass('break-all');
      // Un bloc disparu de la version courante garde sa cle, sans libelle invente.
      expect(within(ligne).getByText(/Blocs choisis : Tuberculose, bloc_disparu/)).toBeInTheDocument();
      expect(within(ligne).getByText(/2 patient\(s\) et 1 rencontre\(s\) écartés/)).toBeInTheDocument();

      await userEvent.click(within(ligne).getByRole('button', { name: 'Télécharger' }));
      expect(await within(ligne).findByRole('alert')).toHaveTextContent(/téléchargement a échoué/);
      // L'historique reste lisible : l'export conserve n'est pas efface par cet echec.
      expect(within(ligne).getByText(/3 patient\(s\)/)).toBeInTheDocument();
    });

    test('un export ancien sans projection consignee le dit au lieu d en inventer une', async () => {
      const exportsRepo = {
        async recordExport(): Promise<ExportLogItem> { throw new Error('non utilise'); },
        async listExports(): Promise<ExportLogItem[]> {
          return [{
            id: 'y', format: 'xlsx', exportedAt: '2023-01-01', patientCount: 1, encounterCount: 1,
            fileHash: null, storedFilePath: null,
          }];
        },
      } as unknown as ExportRepository;
      renderExport(exportsRepo);

      expect(await screen.findByText(/Projection non consignée/)).toBeInTheDocument();
    });
  });
});
