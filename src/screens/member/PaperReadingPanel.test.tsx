// @vitest-environment jsdom
// Panneau de lecture d'une feuille papier : rien n'entre dans le brouillon sans confirmation,
// chaque decision est enregistree (provenance), une correction a la main est reperee, et un
// lecteur non configure ou une photo sans repere donnent un message clair.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import type { PaperReadingRepository, ReadEntryPageInput, ReadPageInput } from '../../data/paperReading';
import type { DraftEncounter } from '../../data/curation';
import type { TemplateField } from '../../data/types';
import { EdgeFunctionError } from '../../lib/edgeFunctionError';
import type { PreparedPage } from '../../lib/paperPhoto';
import { PaperReadingPanel } from './PaperReadingPanel';

const field = (overrides: Partial<TemplateField> & Pick<TemplateField, 'fieldKey' | 'label' | 'type'>): TemplateField => ({
  id: overrides.fieldKey,
  scope: 'patient',
  section: null,
  unit: null,
  allowedValues: null,
  required: false,
  minValue: null,
  maxValue: null,
  allowMissingCodes: false,
  displayOrder: 0,
  ...overrides,
});

const FIELDS: TemplateField[] = [
  field({ fieldKey: 'poids', label: 'Poids', type: 'number', displayOrder: 1 }),
  field({ fieldKey: 'fumeur', label: 'Fumeur', type: 'boolean', displayOrder: 2 }),
  field({ fieldKey: 'taille', label: 'Taille', type: 'number', displayOrder: 3 }),
  field({ fieldKey: 'tension', label: 'Tension', type: 'integer', scope: 'encounter', displayOrder: 4 }),
];

const PAGE: PreparedPage = {
  layout: { scope: 'both', density: 'compact', orientation: 'portrait', locale: 'fr' },
  page: 1,
  totalPages: 2,
  homography: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  reprojectionMm: 0.3,
  zones: ['poids', 'fumeur', 'taille', 'tension'].map((fieldKey) => ({
    fieldKey, cell: {} as never, image: '/9j/zone', previewUrl: `blob:${fieldKey}`,
  })),
};

function fakeRepository(overrides: Partial<PaperReadingRepository> = {}) {
  const reviews: { id: string; status: string }[][] = [];
  const entryReviews: { readingId: string; reviews: { id: string; status: string }[] }[] = [];
  const reads: ReadPageInput[] = [];
  const entryReads: ReadEntryPageInput[] = [];
  const repository: PaperReadingRepository = {
    readPage: vi.fn(async (input: ReadPageInput) => {
      reads.push(input);
      return {
        readingId: 'reading-1',
        results: [
          { fieldKey: 'poids', outcome: 'proposed' as const, value: 72.5, reason: null },
          { fieldKey: 'fumeur', outcome: 'proposed' as const, value: true, reason: null },
          { fieldKey: 'taille', outcome: 'none' as const, value: null, reason: 'desaccord' },
          { fieldKey: 'tension', outcome: 'proposed' as const, value: 12, reason: null },
        ],
      };
    }),
    listReadings: vi.fn(async () => []),
    listProposals: vi.fn(async () => ['poids', 'fumeur', 'taille', 'tension'].map((fieldKey) => ({
      id: `p-${fieldKey}`, readingId: 'reading-1', fieldKey, outcome: 'proposed' as const, value: null,
      reason: null, readText: null, reviewStatus: 'pending' as const,
    }))),
    reviewProposals: vi.fn(async (_task: string, updates: { id: string; status: string }[]) => {
      reviews.push(updates);
      return updates.length;
    }),
    readEntryPage: vi.fn(async (input: ReadEntryPageInput) => {
      entryReads.push(input);
      const values: Record<string, unknown> = { poids: 72.5, fumeur: true, taille: 170, tension: 12 };
      return {
        readingId: `entry-${entryReads.length}`,
        results: input.zones.map((z) => ({ fieldKey: z.fieldKey, outcome: 'proposed' as const, value: values[z.fieldKey], reason: null })),
      };
    }),
    listEntryProposals: vi.fn(async (readingId: string) => ['poids', 'fumeur', 'taille', 'tension'].map((fieldKey) => ({
      id: `${readingId}-${fieldKey}`, readingId, fieldKey, outcome: 'proposed' as const, value: null,
      reason: null, readText: null, reviewStatus: 'pending' as const,
    }))),
    reviewEntryProposals: vi.fn(async (readingId: string, updates: { id: string; status: string }[]) => {
      entryReviews.push({ readingId, reviews: updates });
      return updates.length;
    }),
    linkEntryReadings: vi.fn(async (ids: readonly string[]) => ids.length),
    readEntryCodes: vi.fn(async (input: ReadEntryPageInput) => input.zones.map((z) => ({
      fieldKey: z.fieldKey, outcome: 'proposed' as const, value: 'A-12', reason: null,
    }))),
    ...overrides,
  };
  return { repository, reviews, reads, entryReads, entryReviews };
}

/** Ecran de saisie d'une fiche patient : seuls ses champs sont remplissables. */
function EntryHarness({ repository, online = true, fillable = ['poids', 'fumeur'], prepare, onReading, initialPhotos, onPhotosUsed }: {
  repository: PaperReadingRepository;
  online?: boolean;
  fillable?: string[];
  prepare?: Parameters<typeof PaperReadingPanel>[0]['preparePhoto'];
  onReading?: (id: string) => void;
  initialPhotos?: Blob[];
  onPhotosUsed?: (count: number) => void;
}) {
  const [values, setValues] = useState<Record<string, unknown>>({});
  return (
    <RepositoryProvider paperReading={repository}>
      <PaperReadingPanel
        entry={{ baseId: 'base-1', templateVersionId: 'version-1', scope: 'patient', online, fillableKeys: new Set(fillable), onReading, initialPhotos, onPhotosUsed }}
        fields={FIELDS}
        sections={[]}
        rules={[]}
        encounters={[]}
        patientAllowed
        valueOf={(f) => values[f.fieldKey]}
        onApply={(f, value) => setValues((v) => ({ ...v, [f.fieldKey]: value }))}
        preparePhoto={prepare ?? (async () => ({ ok: true as const, page: PAGE }))}
        loadLabels={async () => ({
          fr: { yes: 'Oui', no: 'Non', missingReason: (c) => c },
          en: { yes: 'Yes', no: 'No', missingReason: (c) => c },
        })}
      />
      <output data-testid="values">{JSON.stringify(values)}</output>
      <button type="button" onClick={() => setValues((v) => ({ ...v, poids: 73 }))}>corriger le poids</button>
    </RepositoryProvider>
  );
}

const photo = () => new File(['photo'], 'feuille.jpg', { type: 'image/jpeg' });

function Harness({ repository, encountersInit = [], patientAllowed = true, prepare }: {
  repository: PaperReadingRepository;
  encountersInit?: DraftEncounter[];
  patientAllowed?: boolean;
  prepare?: Parameters<typeof PaperReadingPanel>[0]['preparePhoto'];
}) {
  const [patientData, setPatientData] = useState<Record<string, unknown>>({});
  const [encounters, setEncounters] = useState<DraftEncounter[]>(encountersInit);
  return (
    <RepositoryProvider paperReading={repository}>
      <PaperReadingPanel
        taskId="task-1"
        documents={[
          { id: 'doc-pdf', label: 'Compte rendu', storagePath: 'a.pdf', mimeType: 'application/pdf', readable: true },
          { id: 'doc-photo', label: 'Feuille photographiée', storagePath: 'b.jpg', mimeType: 'image/jpeg', readable: true },
        ]}
        loadDocument={async () => 'https://storage.example/photo.jpg'}
        fields={FIELDS}
        sections={[]}
        rules={[]}
        encounters={encounters}
        patientAllowed={patientAllowed}
        valueOf={(f, i) => (f.scope === 'encounter' ? encounters[i]?.data[f.fieldKey] : patientData[f.fieldKey])}
        onApply={(f, value, i) => {
          if (f.scope === 'encounter') setEncounters((list) => list.map((e, k) => (k === i ? { ...e, data: { ...e.data, [f.fieldKey]: value } } : e)));
          else setPatientData((d) => ({ ...d, [f.fieldKey]: value }));
        }}
        preparePhoto={prepare ?? (async () => ({ ok: true as const, page: PAGE }))}
        loadLabels={async () => ({
          fr: { yes: 'Oui', no: 'Non', missingReason: (c) => c },
          en: { yes: 'Yes', no: 'No', missingReason: (c) => c },
        })}
      />
      <output data-testid="draft">{JSON.stringify({ patientData, encounters: encounters.map((e) => e.data) })}</output>
      <button type="button" onClick={() => setPatientData((d) => ({ ...d, poids: 73 }))}>corriger le poids</button>
    </RepositoryProvider>
  );
}

const draft = () => JSON.parse(screen.getByTestId('draft').textContent ?? '{}');
const row = (key: string) => document.querySelector<HTMLElement>(`[data-paper-proposal="${key}"]`)!;

describe('PaperReadingPanel', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['x'], { type: 'image/jpeg' }))));
  });
  afterEach(() => vi.unstubAllGlobals());

  test('seules les photos sont proposees ; la lecture envoie les decoupes et ne remplit rien', async () => {
    const { repository, reads } = fakeRepository();
    render(<I18nProvider><Harness repository={repository} /></I18nProvider>);
    const select = await screen.findByLabelText('Photo de la feuille');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Feuille photographiée']);
    await userEvent.click(screen.getByRole('button', { name: 'Lire la photo' }));
    await screen.findByText(/Page 1 sur 2/);
    expect(reads[0]).toMatchObject({ taskId: 'task-1', documentId: 'doc-photo', page: 1, reprojectionMm: 0.3 });
    expect(reads[0].zones.map((z) => z.fieldKey)).toEqual(['poids', 'fumeur', 'taille', 'tension']);
    expect(draft()).toEqual({ patientData: {}, encounters: [] });
    expect(within(row('poids')).getByText('Lu : 72.5')).toBeInTheDocument();
    expect(within(row('fumeur')).getByText('Lu : Oui')).toBeInTheDocument();
    expect(within(row('taille')).getByText(/les deux lectures ne concordent pas/)).toBeInTheDocument();
    expect(within(row('taille')).queryByRole('button')).toBeNull();
    expect(within(row('poids')).getByRole('img')).toHaveAttribute('src', 'blob:poids');
  });

  test('confirmer remplit le brouillon et enregistre la decision ; ecarter ne remplit rien', async () => {
    const { repository, reviews } = fakeRepository();
    render(<I18nProvider><Harness repository={repository} /></I18nProvider>);
    await userEvent.click(await screen.findByRole('button', { name: 'Lire la photo' }));
    await screen.findByText(/Page 1 sur 2/);
    await userEvent.click(within(row('poids')).getByRole('button', { name: 'Confirmer' }));
    await userEvent.click(within(row('fumeur')).getByRole('button', { name: 'Écarter' }));
    expect(draft().patientData).toEqual({ poids: 72.5 });
    expect(within(row('poids')).getByText('Confirmée')).toBeInTheDocument();
    expect(within(row('fumeur')).getByText('Écartée')).toBeInTheDocument();
    expect(reviews).toEqual([[{ id: 'p-poids', status: 'accepted' }], [{ id: 'p-fumeur', status: 'dismissed' }]]);
    // Modifiee ensuite a la main : la provenance devient « corrigee ».
    await userEvent.click(screen.getByRole('button', { name: 'corriger le poids' }));
    await waitFor(() => expect(within(row('poids')).getByText('Corrigée')).toBeInTheDocument());
    expect(reviews.at(-1)).toEqual([{ id: 'p-poids', status: 'corrected' }]);
  });

  test('Entree confirme la valeur selectionnee et passe a la suivante', async () => {
    const { repository } = fakeRepository();
    render(<I18nProvider><Harness repository={repository} /></I18nProvider>);
    await userEvent.click(await screen.findByRole('button', { name: 'Lire la photo' }));
    await screen.findByText(/Page 1 sur 2/);
    row('poids').focus();
    await userEvent.keyboard('{Enter}');
    expect(draft().patientData).toEqual({ poids: 72.5 });
    expect(row('fumeur')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(draft().patientData).toEqual({ poids: 72.5, fumeur: true });
  });

  test('un champ de rencontre attend une rencontre, puis va dans celle choisie', async () => {
    const { repository } = fakeRepository();
    const { unmount } = render(<I18nProvider><Harness repository={repository} /></I18nProvider>);
    await userEvent.click(await screen.findByRole('button', { name: 'Lire la photo' }));
    await screen.findByText(/Ajoutez d’abord une rencontre/);
    expect(within(row('tension')).getByRole('button', { name: 'Confirmer' })).toBeDisabled();
    unmount();
    const encounters: DraftEncounter[] = [
      { encounter_type: 'consultation', encounter_date: '2026-01-02', age_unit: 'years', data: {} },
      { encounter_type: 'suivi', encounter_date: '2026-03-04', age_unit: 'years', data: {} },
    ];
    render(<I18nProvider><Harness repository={repository} encountersInit={encounters} /></I18nProvider>);
    await userEvent.click(await screen.findByRole('button', { name: 'Lire la photo' }));
    await userEvent.selectOptions(await screen.findByLabelText('Rencontre qui reçoit les valeurs de rencontre'), '1');
    await userEvent.click(within(row('tension')).getByRole('button', { name: 'Confirmer' }));
    expect(draft().encounters).toEqual([{}, { tension: 12 }]);
  });

  test('cas de portee rencontre : les donnees permanentes ne se confirment pas', async () => {
    const { repository } = fakeRepository();
    render(<I18nProvider><Harness repository={repository} patientAllowed={false} /></I18nProvider>);
    await userEvent.click(await screen.findByRole('button', { name: 'Lire la photo' }));
    await screen.findByText(/Page 1 sur 2/);
    expect(within(row('poids')).getByRole('button', { name: 'Confirmer' })).toBeDisabled();
  });

  test('messages clairs : lecteur non configure, photo sans repere', async () => {
    const unavailable = fakeRepository({
      readPage: vi.fn(async () => {
        throw new EdgeFunctionError({ message: 'x', code: 'READER_UNAVAILABLE', status: 503, fromServer: true, body: null });
      }),
    });
    const { unmount } = render(<I18nProvider><Harness repository={unavailable.repository} /></I18nProvider>);
    await userEvent.click(await screen.findByRole('button', { name: 'Lire la photo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La lecture automatique n’est pas encore configurée');
    unmount();
    const { repository } = fakeRepository();
    render(<I18nProvider><Harness repository={repository} prepare={async () => ({ ok: false as const, reason: 'no_markers' as const })} /></I18nProvider>);
    await userEvent.click(await screen.findByRole('button', { name: 'Lire la photo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Aucun repère trouvé');
    expect(repository.readPage).not.toHaveBeenCalled();
  });

  test('la derniere lecture du cas est reprise avec ses decisions', async () => {
    const { repository } = fakeRepository({
      listReadings: vi.fn(async () => [{ id: 'reading-0', documentId: 'doc-photo', page: 1, createdAt: '2026-12-17T00:00:00Z' }]),
      listProposals: vi.fn(async () => [
        { id: 'p1', readingId: 'reading-0', fieldKey: 'poids', outcome: 'proposed' as const, value: 70, reason: null, readText: '70', reviewStatus: 'accepted' as const },
        { id: 'p2', readingId: 'reading-0', fieldKey: 'fumeur', outcome: 'proposed' as const, value: false, reason: null, readText: null, reviewStatus: 'pending' as const },
      ]),
    });
    render(<I18nProvider><Harness repository={repository} /></I18nProvider>);
    await screen.findByText(/Dernière lecture de ce cas : 1 valeur/);
    expect(within(row('poids')).getByText('Confirmée')).toBeInTheDocument();
    expect(within(row('fumeur')).getByRole('button', { name: 'Confirmer' })).toBeEnabled();
  });

  test('la reprise garde l ordre du formulaire, meme quand la base rend les decisions en fin de liste', async () => {
    // Fictif : une proposition confirmee revient apres les autres, comme une ligne mise a jour.
    const { repository } = fakeRepository({
      listReadings: vi.fn(async () => [{ id: 'reading-0', documentId: 'doc-photo', page: 1, createdAt: '2026-12-17T00:00:00Z' }]),
      listProposals: vi.fn(async () => ['taille', 'tension', 'fumeur', 'poids'].map((fieldKey) => ({
        id: `p-${fieldKey}`, readingId: 'reading-0', fieldKey, outcome: 'proposed' as const, value: 1,
        reason: null, readText: null, reviewStatus: (fieldKey === 'poids' ? 'accepted' : 'pending') as 'accepted' | 'pending',
      }))),
    });
    render(<I18nProvider><Harness repository={repository} /></I18nProvider>);
    await screen.findByText(/Dernière lecture de ce cas/);
    const order = [...document.querySelectorAll<HTMLElement>('[data-paper-proposal]')].map((el) => el.dataset.paperProposal);
    expect(order).toEqual(['poids', 'fumeur', 'taille', 'tension']);
  });

  test('la reprise rassemble une page lue en plusieurs envois, la lecture la plus recente l emportant', async () => {
    // Fictif : la meme page lue en deux envois (reading-2 puis reading-3), apres une lecture plus
    // ancienne de cette page (reading-1) et la lecture d'une autre page (reading-0).
    const proposal = (readingId: string, fieldKey: string, value: number) => ({
      id: `${readingId}-${fieldKey}`, readingId, fieldKey, outcome: 'proposed' as const, value,
      reason: null, readText: null, reviewStatus: 'pending' as const,
    });
    const byReading: Record<string, ReturnType<typeof proposal>[]> = {
      'reading-3': [proposal('reading-3', 'taille', 180), proposal('reading-3', 'tension', 13)],
      'reading-2': [proposal('reading-2', 'poids', 71), proposal('reading-2', 'fumeur', 0)],
      'reading-1': [proposal('reading-1', 'poids', 50), proposal('reading-1', 'taille', 150)],
      'reading-0': [proposal('reading-0', 'poids', 99)],
    };
    const { repository } = fakeRepository({
      listReadings: vi.fn(async () => [
        { id: 'reading-3', documentId: 'doc-photo', page: 1, createdAt: '2026-12-19T08:00:02Z' },
        { id: 'reading-2', documentId: 'doc-photo', page: 1, createdAt: '2026-12-19T08:00:01Z' },
        { id: 'reading-0', documentId: 'doc-photo', page: 2, createdAt: '2026-12-19T07:30:00Z' },
        { id: 'reading-1', documentId: 'doc-photo', page: 1, createdAt: '2026-12-19T07:00:00Z' },
      ]),
      listProposals: vi.fn(async (readingId: string) => byReading[readingId] ?? []),
    });
    render(<I18nProvider><Harness repository={repository} /></I18nProvider>);
    await screen.findByText(/Dernière lecture de ce cas/);
    const order = [...document.querySelectorAll<HTMLElement>('[data-paper-proposal]')].map((el) => el.dataset.paperProposal);
    expect(order).toEqual(['poids', 'fumeur', 'taille', 'tension']);
    expect(within(row('poids')).getByText('Lu : 71')).toBeInTheDocument();
    expect(within(row('taille')).getByText('Lu : 180')).toBeInTheDocument();
    expect(repository.listProposals).not.toHaveBeenCalledWith('reading-0');
  });
});

describe('PaperReadingPanel dans la saisie (sans curateur)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['x'], { type: 'image/jpeg' }))));
  });
  afterEach(() => vi.unstubAllGlobals());

  test('la photo de l appareil est lue ; seuls les champs de l ecran partent', async () => {
    const { repository, entryReads } = fakeRepository();
    const prepare = vi.fn(async (_photo: Blob) => ({ ok: true as const, page: PAGE }));
    const onReading = vi.fn();
    render(<I18nProvider><EntryHarness repository={repository} prepare={prepare} onReading={onReading} /></I18nProvider>);
    expect(screen.getByText('Sélectionner une photo')).toBeInTheDocument();
    const file = photo();
    await userEvent.upload(screen.getByTestId('paper-photo-file'), file);
    await screen.findByText(/1 page\(s\) lue\(s\) sur 2 : 2 valeur/);
    expect(prepare.mock.calls[0][0]).toBe(file);
    // Aucune photo stockee ni telechargee : rien ne passe par le stockage.
    expect(fetch).not.toHaveBeenCalled();
    expect(repository.readPage).not.toHaveBeenCalled();
    expect(entryReads[0]).toMatchObject({ baseId: 'base-1', templateVersionId: 'version-1', scope: 'patient', page: 1 });
    expect(entryReads[0].zones.map((z) => z.fieldKey)).toEqual(['poids', 'fumeur']);
    expect(screen.getByText(/2 champ\(s\) de cette page se saisissent sur un autre écran/)).toBeInTheDocument();
    expect(onReading).toHaveBeenCalledWith('entry-1');
    expect(screen.getByTestId('values').textContent).toBe('{}');
    expect(row('taille')).toBeNull();
  });

  test('chaque valeur attend la confirmation de la personne ; sa decision est notee', async () => {
    const { repository, entryReviews } = fakeRepository();
    render(<I18nProvider><EntryHarness repository={repository} /></I18nProvider>);
    await userEvent.upload(screen.getByTestId('paper-photo-file'), photo());
    await screen.findByText(/1 page\(s\) lue\(s\)/);
    await userEvent.click(within(row('poids')).getByRole('button', { name: 'Confirmer' }));
    await userEvent.click(within(row('fumeur')).getByRole('button', { name: 'Écarter' }));
    expect(JSON.parse(screen.getByTestId('values').textContent ?? '{}')).toEqual({ poids: 72.5 });
    expect(entryReviews).toEqual([
      { readingId: 'entry-1', reviews: [{ id: 'entry-1-poids', status: 'accepted' }] },
      { readingId: 'entry-1', reviews: [{ id: 'entry-1-fumeur', status: 'dismissed' }] },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'corriger le poids' }));
    await waitFor(() => expect(within(row('poids')).getByText('Corrigée')).toBeInTheDocument());
    expect(entryReviews.at(-1)).toEqual({ readingId: 'entry-1', reviews: [{ id: 'entry-1-poids', status: 'corrected' }] });
  });

  test('une seconde page complete la liste sans effacer la premiere', async () => {
    const { repository } = fakeRepository();
    const pages = [
      { ...PAGE, zones: PAGE.zones.filter((z) => z.fieldKey === 'poids') },
      { ...PAGE, page: 2, zones: PAGE.zones.filter((z) => z.fieldKey === 'fumeur') },
    ];
    let n = 0;
    render(<I18nProvider><EntryHarness repository={repository} prepare={async () => ({ ok: true as const, page: pages[n++] })} /></I18nProvider>);
    await userEvent.upload(screen.getByTestId('paper-photo-file'), photo());
    await screen.findByText(/1 page\(s\) lue\(s\)/);
    expect(screen.getByText('Ajouter une page')).toBeInTheDocument();
    await userEvent.upload(screen.getByTestId('paper-photo-file'), photo());
    await screen.findByText(/2 page\(s\) lue\(s\) sur 2/);
    expect([...document.querySelectorAll<HTMLElement>('[data-paper-proposal]')].map((el) => el.dataset.paperProposal)).toEqual(['poids', 'fumeur']);
  });

  test('hors ligne : rien ne s affiche, la saisie a la main reste', async () => {
    const { repository } = fakeRepository();
    render(<I18nProvider><EntryHarness repository={repository} online={false} /></I18nProvider>);
    expect(screen.queryByTestId('paper-photo-file')).toBeNull();
  });

  test('messages clairs : aucun champ de l ecran sur la page, formulaire change, feuille d une autre base', async () => {
    const { repository } = fakeRepository();
    const { unmount } = render(<I18nProvider><EntryHarness repository={repository} fillable={['autre']} /></I18nProvider>);
    await userEvent.upload(screen.getByTestId('paper-photo-file'), photo());
    expect(await screen.findByRole('alert')).toHaveTextContent('Aucun champ de cette page ne se saisit sur cet écran');
    expect(repository.readEntryPage).not.toHaveBeenCalled();
    unmount();
    const changed = fakeRepository({
      readEntryPage: vi.fn(async () => {
        throw new EdgeFunctionError({ message: 'x', code: 'VERSION_CHANGED', status: 409, fromServer: true, body: null });
      }),
    });
    const second = render(<I18nProvider><EntryHarness repository={changed.repository} /></I18nProvider>);
    await userEvent.upload(screen.getByTestId('paper-photo-file'), photo());
    expect(await screen.findByRole('alert')).toHaveTextContent('Le formulaire de la base a changé');
    second.unmount();
    render(<I18nProvider><EntryHarness repository={repository} prepare={async () => ({ ok: false as const, reason: 'unknown_layout' as const })} /></I18nProvider>);
    await userEvent.upload(screen.getByTestId('paper-photo-file'), photo());
    expect(await screen.findByRole('alert')).toHaveTextContent('ne correspond pas au formulaire de cette base');
  });
});

describe('PaperReadingPanel : photos choisies depuis la base', () => {
  const pageOf = (n: number, total: number, keys: string[]): PreparedPage => ({
    ...PAGE, page: n, totalPages: total, zones: PAGE.zones.filter((z) => keys.includes(z.fieldKey)),
  });
  const photos = (n: number) => Array.from({ length: n }, (_, i) => new File([`p${i}`], `p${i}.jpg`, { type: 'image/jpeg' }));

  test('formulaire d une page : seule la premiere photo fait cette fiche', async () => {
    const { repository, entryReads } = fakeRepository();
    const onPhotosUsed = vi.fn();
    const prepare = vi.fn(async () => ({ ok: true as const, page: pageOf(1, 1, ['poids', 'fumeur']) }));
    render(<I18nProvider><EntryHarness repository={repository} prepare={prepare} initialPhotos={photos(3)} onPhotosUsed={onPhotosUsed} /></I18nProvider>);
    await screen.findByText(/1 page\(s\) lue\(s\) sur 1/);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(entryReads).toHaveLength(1);
    await waitFor(() => expect(onPhotosUsed).toHaveBeenCalledWith(1));
  });

  test('formulaire de plusieurs pages : les photos sont les pages d une fiche, un manque est signale', async () => {
    const { repository, entryReads } = fakeRepository();
    const onPhotosUsed = vi.fn();
    const pages = [pageOf(3, 3, ['fumeur']), pageOf(1, 3, ['poids'])];
    let n = 0;
    render(<I18nProvider><EntryHarness repository={repository} prepare={async () => ({ ok: true as const, page: pages[n++] })}
      initialPhotos={photos(2)} onPhotosUsed={onPhotosUsed} /></I18nProvider>);
    await screen.findByText(/2 page\(s\) lue\(s\) sur 3/);
    expect(screen.getByText('Pages manquantes : 2.')).toBeInTheDocument();
    // Lues dans l'ordre des pages, la liste dans l'ordre du formulaire.
    expect(entryReads.map((r) => r.page)).toEqual([1, 3]);
    expect([...document.querySelectorAll<HTMLElement>('[data-paper-proposal]')].map((el) => el.dataset.paperProposal)).toEqual(['poids', 'fumeur']);
    await waitFor(() => expect(onPhotosUsed).toHaveBeenCalledWith(2));
  });

  test('deux photos de la meme page : rien n est lu, pour ne pas melanger deux patients', async () => {
    const { repository } = fakeRepository();
    const pages = [pageOf(1, 2, ['poids']), pageOf(2, 2, ['fumeur']), pageOf(1, 2, ['poids'])];
    let n = 0;
    render(<I18nProvider><EntryHarness repository={repository} prepare={async () => ({ ok: true as const, page: pages[n++] })}
      initialPhotos={photos(3)} /></I18nProvider>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Page 1 en double');
    expect(repository.readEntryPage).not.toHaveBeenCalled();
  });

  test('une photo d une autre mise en page : rien n est lu', async () => {
    const { repository } = fakeRepository();
    const pages = [pageOf(1, 2, ['poids']), { ...pageOf(2, 2, ['fumeur']), layout: { ...PAGE.layout, density: 'comfortable' as const } }];
    let n = 0;
    render(<I18nProvider><EntryHarness repository={repository} prepare={async () => ({ ok: true as const, page: pages[n++] })}
      initialPhotos={photos(2)} /></I18nProvider>);
    expect(await screen.findByRole('alert')).toHaveTextContent('pas de la même mise en page');
    expect(repository.readEntryPage).not.toHaveBeenCalled();
  });
});

describe('PaperReadingPanel : code patient sur chaque page', () => {
  const coded = (n: number, keys: string[]): PreparedPage => ({
    ...PAGE, page: n, totalPages: 2, zones: PAGE.zones.filter((z) => keys.includes(z.fieldKey)),
    code: { image: `/9j/code${n}`, previewUrl: `blob:code${n}` },
  });
  const photos = (n: number) => Array.from({ length: n }, (_, i) => new File([`p${i}`], `p${i}.jpg`, { type: 'image/jpeg' }));
  const prepareFrom = (pages: PreparedPage[]) => { let n = 0; return async () => ({ ok: true as const, page: pages[n++] }); };

  test('meme code sur les pages (a la casse et aux tirets pres) : la fiche est lue', async () => {
    const { repository, entryReads } = fakeRepository({
      readEntryCodes: vi.fn(async () => [
        { fieldKey: '__code_1', outcome: 'proposed' as const, value: 'a-12', reason: null },
        { fieldKey: '__code_2', outcome: 'proposed' as const, value: 'A 12', reason: null },
      ]),
    });
    render(<I18nProvider><EntryHarness repository={repository} prepare={prepareFrom([coded(1, ['poids']), coded(2, ['fumeur'])])} initialPhotos={photos(2)} /></I18nProvider>);
    await screen.findByText(/2 page\(s\) lue\(s\) sur 2/);
    expect(repository.readEntryCodes).toHaveBeenCalledWith(expect.objectContaining({
      baseId: 'base-1', scope: 'patient',
      zones: [{ fieldKey: '__code_1', image: '/9j/code1' }, { fieldKey: '__code_2', image: '/9j/code2' }],
    }));
    expect(entryReads).toHaveLength(2);
  });

  test('codes differents : rien n est lu, pour ne pas melanger deux patients', async () => {
    const { repository } = fakeRepository({
      readEntryCodes: vi.fn(async () => [
        { fieldKey: '__code_1', outcome: 'proposed' as const, value: 'A12', reason: null },
        { fieldKey: '__code_2', outcome: 'proposed' as const, value: 'B07', reason: null },
      ]),
    });
    render(<I18nProvider><EntryHarness repository={repository} prepare={prepareFrom([coded(1, ['poids']), coded(2, ['fumeur'])])} initialPhotos={photos(2)} /></I18nProvider>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Codes patient différents selon la page (1 : A12, 2 : B07)');
    expect(repository.readEntryPage).not.toHaveBeenCalled();
  });

  test('code illisible sur une page : la fiche est lue, la page est signalee', async () => {
    const { repository } = fakeRepository({
      readEntryCodes: vi.fn(async () => [
        { fieldKey: '__code_1', outcome: 'proposed' as const, value: 'A12', reason: null },
        { fieldKey: '__code_2', outcome: 'none' as const, value: null, reason: 'illisible' },
      ]),
    });
    render(<I18nProvider><EntryHarness repository={repository} prepare={prepareFrom([coded(1, ['poids']), coded(2, ['fumeur'])])} initialPhotos={photos(2)} /></I18nProvider>);
    await screen.findByText(/2 page\(s\) lue\(s\) sur 2/);
    expect(screen.getByText(/Code patient non lu page 2/)).toBeInTheDocument();
  });
});
