// @vitest-environment jsdom
// Tests de rendu de la saisie de rencontre (cahier §8.5, §10) avec repos INJECTES.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { EncounterForm } from './EncounterForm';
import { TopBarRegistryProvider, useTopBarRegistry } from '../../components/TopBar';
import type { ReactNode } from 'react';
import { saveDraft, loadDraft } from '../../data/drafts';
import { setOfflineUser } from '../../data/offline';
import type { BaseRepository, BaseListing } from '../../data/bases';
import type { TemplateRepository } from '../../data/templates';
import type { PatientRepository, NewEncounterInput } from '../../data/patients';
import type { TemplateField } from '../../data/types';

// L'en-tete propose « confier au staff », fermee aux comptes de mission : le formulaire lit
// donc le role global. Profil de medecin par defaut pour ces tests de saisie.
vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ profile: { id: 'u', fullName: 'M', globalRole: 'medecin', language: 'fr' }, user: { id: 'u', email: null }, signOut: () => {} }),
}));

const baseListing: BaseListing = {
  base: { id: 'b1', name: 'Base', specialty: null, ownerUserId: 'u', currentTemplateVersionId: 'v1' },
  role: 'owner', permissions: { canViewIdentity: true, canViewRawDocuments: true, canEditStructuredData: true, canExportData: true, canManageAccess: true }, templateName: 'Neuro', versionNumber: 1,
};

function field(p: Partial<TemplateField> & Pick<TemplateField, 'fieldKey' | 'label' | 'type'>): TemplateField {
  return {
    id: p.fieldKey, scope: 'encounter', section: 'clinique', unit: null, allowedValues: null,
    required: false, minValue: null, maxValue: null, allowMissingCodes: false, displayOrder: 0, ...p,
  };
}

const baseRepo = { async getBase() { return baseListing; } } as unknown as BaseRepository;
const templateRepo = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [
        field({ fieldKey: 'admission_date', label: 'Admission', type: 'date', displayOrder: 0 }),
        field({ fieldKey: 'discharge_date', label: 'Sortie', type: 'date', displayOrder: 1 }),
        field({ fieldKey: 'glasgow_score', label: 'Glasgow', type: 'integer', required: true, minValue: 3, maxValue: 15, displayOrder: 2 }),
        field({ fieldKey: 'hemoglobin', label: 'Hemoglobine', type: 'number', allowMissingCodes: true, section: 'biologie', displayOrder: 3 }),
      ],
      rules: [
        { id: 'r1', rule: { operator: 'greater_or_equal', left_field: 'discharge_date', right_field: 'admission_date' }, message: 'sortie >= admission', severity: 'block' as const },
      ],
    };
  },
} as unknown as TemplateRepository;

function makePatientRepo(createEncounter: PatientRepository['createEncounter']): PatientRepository {
  return {
    async listPatients() { return []; },
    async createPatient() { return { id: '', code: '' }; },
    async computeAge() { return 44; },
    createEncounter,
  } as unknown as PatientRepository;
}

function renderForm(patientRepo: PatientRepository) {
  return render(
    <I18nProvider>
      <RepositoryProvider bases={baseRepo} templates={templateRepo} patients={patientRepo}>
        <MemoryRouter initialEntries={['/bases/b1/patients/p1/encounters/new']}>
          <Routes>
            <Route path="/bases/:id/patients/:patientId/encounters/new" element={<EncounterForm />} />
            <Route path="/bases/:id/patients/:patientId" element={<div>FICHE PAGE</div>} />
          </Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

// Audit UI mobile, lot 1 : sonde qui montre ce que le formulaire inscrit dans la barre haute.
function TopBarProbe({ children }: { children: ReactNode }) {
  const { active, actions, registry } = useTopBarRegistry();
  return (
    <TopBarRegistryProvider registry={registry}>
      {children}
      <p data-testid="barre-haute">{active ? `${active.title}${active.scrolls ? ' · défile' : ''}` : 'vide'}</p>
      <p data-testid="barre-actions">{actions.map((action) => action.label).join(' | ') || 'aucune action'}</p>
      {active?.onClose && <button type="button" onClick={active.onClose}>✕ barre haute</button>}
    </TopBarRegistryProvider>
  );
}

// Une variable de gabarit de type date se saisit par le calendrier interne
// (`DatePickerInput`) : il n'y a plus de champ texte a changer directement. Le calendrier
// s'ouvre sur le mois courant tant que la variable est vide, d'ou un jour de ce mois-la.
async function pickDayOfCurrentMonth(fieldLabel: string, day: number) {
  await userEvent.click(screen.getByRole('button', { name: fieldLabel }));
  const picker = await screen.findByRole('dialog');
  await userEvent.click(within(picker).getByRole('button', { name: new RegExp(`^${day} `) }));
}

describe('EncounterForm', () => {
  beforeEach(() => setOfflineUser('u'));
  afterEach(() => localStorage.clear()); // A4 : pas de fuite de brouillon entre tests

  test('affiche les champs de rencontre, l apercu d age et le selecteur de valeur manquante', async () => {
    renderForm(makePatientRepo(vi.fn(async () => ({ id: 'e1' }))));
    expect(await screen.findByText('Glasgow')).toBeInTheDocument();
    // Apercu d'age calcule (computeAge mock = 44) apres saisie de la date.
    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });
    expect(await screen.findByText('44')).toBeInTheDocument();
    // Selecteur de valeur manquante present pour un champ qui l'autorise.
    expect(screen.getByLabelText(/valeur manquante/i)).toBeInTheDocument();
  });

  test('cree la rencontre quand la saisie est valide', async () => {
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    renderForm(makePatientRepo(createEncounter));
    await screen.findByText('Glasgow');
    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });
    fireEvent.change(screen.getByLabelText('Glasgow'), { target: { value: '10' } });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    expect(await screen.findByText('FICHE PAGE')).toBeInTheDocument();
    expect(createEncounter).toHaveBeenCalledTimes(1);
  });

  test('un draft incomplet est accepte mais une valeur renseignee hors bornes reste refusee', async () => {
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    renderForm(makePatientRepo(createEncounter));
    await screen.findByText('Glasgow');
    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });

    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalledTimes(1));
    expect(createEncounter.mock.calls[0][1]).toEqual(expect.objectContaining({
      validationStatus: 'draft',
      data: {},
    }));

    const invalidCreate = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e2' }));
    renderForm(makePatientRepo(invalidCreate));
    await screen.findAllByText('Glasgow');
    const dates = screen.getAllByLabelText('Date de la rencontre');
    const glasgows = screen.getAllByLabelText('Glasgow');
    fireEvent.change(dates.at(-1)!, { target: { value: '2024-06-02' } });
    fireEvent.change(glasgows.at(-1)!, { target: { value: '99' } });
    const saveButtons = screen.getAllByRole('button', { name: 'Enregistrer la rencontre' });
    await userEvent.click(saveButtons.at(-1)!);
    expect(glasgows.at(-1)!).toHaveAccessibleDescription(/valeur maximale/i);
    expect(invalidCreate).not.toHaveBeenCalled();
  });

  test('curated incomplet est refuse et curated conforme est accepte', async () => {
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    renderForm(makePatientRepo(createEncounter));
    await screen.findByText('Glasgow');
    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });
    fireEvent.change(screen.getByLabelText(/statut du dossier/i), { target: { value: 'curated' } });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    expect(screen.getByLabelText('Glasgow')).toHaveAccessibleDescription(/champ obligatoire/i);
    expect(createEncounter).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Glasgow'), { target: { value: '10' } });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalledTimes(1));
    expect(createEncounter.mock.calls[0][1]).toEqual(expect.objectContaining({ validationStatus: 'curated' }));
  });

  test('complete incomplet est refuse et complete conforme est accepte', async () => {
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    renderForm(makePatientRepo(createEncounter));
    await screen.findByText('Glasgow');
    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });
    // La soumission ('complete') exige desormais la completude, comme 'curated'.
    fireEvent.change(screen.getByLabelText(/statut du dossier/i), { target: { value: 'complete' } });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    expect(screen.getByLabelText('Glasgow')).toHaveAccessibleDescription(/champ obligatoire/i);
    expect(createEncounter).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Glasgow'), { target: { value: '10' } });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalledTimes(1));
    expect(createEncounter.mock.calls[0][1]).toEqual(expect.objectContaining({ validationStatus: 'complete' }));
  });

  test('A2 : Ctrl+Entrée enregistre la rencontre depuis le clavier', async () => {
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    const { container } = renderForm(makePatientRepo(createEncounter));
    await screen.findByText('Glasgow');
    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });
    fireEvent.change(screen.getByLabelText('Glasgow'), { target: { value: '10' } });
    // Ctrl+Entrée depuis le formulaire (sans cliquer le bouton) déclenche le même enregistrement.
    // Audit UI mobile, lot 0 : le raccourci reste actif, mais son aide est masquee au doigt.
    expect(screen.getByText('Ctrl + Entrée pour enregistrer')).toHaveClass('keyboard-hint');
    fireEvent.keyDown(container.querySelector('form')!, { key: 'Enter', ctrlKey: true });
    expect(await screen.findByText('FICHE PAGE')).toBeInTheDocument();
    expect(createEncounter).toHaveBeenCalledTimes(1);
  });

  test('le panneau du brouillon local suit la langue de l application', async () => {
    localStorage.setItem('registre.lang', 'en');
    saveDraft('encounter', 'p1', { templateVersionId: 'v1', encounterType: 'suivi', encounterDate: '2024-05-05', status: 'draft', values: { glasgow_score: 12 } });
    renderForm(makePatientRepo(vi.fn(async () => ({ id: 'e1' }))));
    expect(await screen.findByRole('button', { name: 'Resume local draft' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete local draft' })).toBeInTheDocument();
    expect(screen.getByText(/A draft from this device, dated/)).toBeInTheDocument();
    expect(screen.queryByText(/brouillon/i)).not.toBeInTheDocument();
  });

  test('A4 : restaure un brouillon local et l efface a l enregistrement', async () => {
    // Brouillon pre-existant (analytique) pour ce patient (owner vide : pas d'AuthProvider ici).
    saveDraft('encounter', 'p1', { templateVersionId: 'v1', encounterType: 'suivi', encounterDate: '2024-05-05', status: 'draft', values: { glasgow_score: 12 } });
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    renderForm(makePatientRepo(createEncounter));

    // Reprise explicite : la présence de la copie ne remplace pas automatiquement la saisie.
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre le brouillon local' }));
    expect(await screen.findByText(/brouillon récupéré/i)).toBeInTheDocument();
    expect((screen.getByLabelText('Date de la rencontre') as HTMLInputElement).value).toBe('2024-05-05');
    expect((screen.getByLabelText('Glasgow') as HTMLInputElement).value).toBe('12');

    // Enregistrement reussi -> le brouillon est efface.
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalledTimes(1));
    expect(loadDraft('encounter', 'p1')).toBeNull();
  });

  test('une regle de coherence bloquante empeche l enregistrement', async () => {
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    renderForm(makePatientRepo(createEncounter));
    await screen.findByText('Glasgow');
    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });
    fireEvent.change(screen.getByLabelText(/statut du dossier/i), { target: { value: 'curated' } });
    fireEvent.change(screen.getByLabelText('Glasgow'), { target: { value: '10' } });
    // Sortie AVANT admission : la regle bloquante doit refuser l'enregistrement.
    await pickDayOfCurrentMonth('Admission', 10);
    await pickDayOfCurrentMonth('Sortie', 5);
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    expect(screen.getByRole('button', { name: 'Sortie' })).toHaveAccessibleDescription('sortie >= admission');
    expect(createEncounter).not.toHaveBeenCalled();
  });
});

// L28 : la valeur PROPOSEE. Elle epargne une frappe a la creation ; elle n'est jamais
// reinjectee par le serveur, et effacee elle ne laisse rien.
const proposedTemplateRepo = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [
        field({ fieldKey: 'pays', label: 'Pays', type: 'text', defaultValue: 'Tchad', displayOrder: 0 }),
        field({ fieldKey: 'motif', label: 'Motif', type: 'text', displayOrder: 1 }),
      ],
      rules: [],
    };
  },
} as unknown as TemplateRepository;

function renderProposedForm(patientRepo: PatientRepository) {
  return render(
    <I18nProvider>
      <RepositoryProvider bases={baseRepo} templates={proposedTemplateRepo} patients={patientRepo}>
        <MemoryRouter initialEntries={['/bases/b1/patients/p1/encounters/new']}>
          <Routes>
            <Route path="/bases/:id/patients/:patientId/encounters/new" element={<EncounterForm />} />
            <Route path="/bases/:id/patients/:patientId" element={<div>FICHE PAGE</div>} />
          </Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

describe('EncounterForm — valeur proposée (L28)', () => {
  afterEach(() => localStorage.clear());

  test('la variable est préremplie et signalée « proposé » jusqu à ce qu on y touche', async () => {
    renderProposedForm(makePatientRepo(vi.fn(async () => ({ id: 'e1' }))));
    expect(await screen.findByLabelText('Pays')).toHaveValue('Tchad');
    expect(screen.getByText('proposé')).toBeInTheDocument();
    // Les variables sans proposition ne sont ni preremplies ni signalees.
    expect(screen.getByLabelText('Motif')).toHaveValue('');

    fireEvent.change(screen.getByLabelText('Pays'), { target: { value: 'Tchad ' } });
    await waitFor(() => expect(screen.queryByText('proposé')).toBeNull());
  });

  test('une proposition non touchée est enregistrée comme une valeur ordinaire', async () => {
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    renderProposedForm(makePatientRepo(createEncounter));
    await screen.findByLabelText('Pays');
    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalledTimes(1));
    expect(createEncounter.mock.calls[0][1].data).toEqual({ pays: 'Tchad' });
  });

  // Le coeur du lot : effacer la proposition doit laisser le champ VIDE, pas le remplir.
  test('une proposition effacée n est pas enregistrée du tout', async () => {
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    renderProposedForm(makePatientRepo(createEncounter));
    await screen.findByLabelText('Pays');
    fireEvent.change(screen.getByLabelText('Pays'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalledTimes(1));
    expect(createEncounter.mock.calls[0][1].data).toEqual({});
  });

  // Un brouillon garde la saisie telle qu'elle a ete laissee : une valeur effacee hier ne
  // doit pas reapparaitre aujourd'hui parce que le gabarit la propose.
  test('un brouillon restauré n est pas recouvert par la proposition', async () => {
    setOfflineUser('u');
    saveDraft('encounter', 'p1', { templateVersionId: 'v1', encounterType: 'consultation', encounterDate: '2024-06-01', status: 'draft', values: { motif: 'Controle' } });
    renderProposedForm(makePatientRepo(vi.fn(async () => ({ id: 'e1' }))));
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre le brouillon local' }));
    expect(await screen.findByLabelText('Motif')).toHaveValue('Controle');
    expect(screen.getByLabelText('Pays')).toHaveValue('');
    expect(screen.queryByText('proposé')).toBeNull();
  });
});

// F5 — une liste a SOUPAPE (« valeur hors liste ») rend le champ source et son compagnon
// ENSEMBLE. Choisir une valeur controlee emet donc DEUX mises a jour dans le meme
// gestionnaire : poser la valeur, puis effacer la proposition. Construites toutes deux sur
// l'instantane du rendu, la seconde repartait d'un etat qui ignorait la premiere et
// l'ecrasait : la case se decochait seule, et aucun bloc conditionnel ne s'ouvrait.
const valveTemplateRepo = {
  async getVersion() {
    return {
      version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'published' as const },
      fields: [
        field({
          fieldKey: 'diagnostic', label: 'Diagnostics', type: 'multiselect', displayOrder: 0,
          allowedValues: ['tuberculose_pulmonaire', 'paludisme_grave'],
          allowedOptions: [
            { valueKey: 'tuberculose_pulmonaire', label: 'Tuberculose pulmonaire', isActive: true },
            { valueKey: 'paludisme_grave', label: 'Paludisme grave', isActive: true },
          ],
        }),
        // Sa seule presence declenche le rendu couple (`ChoiceWithProposal`).
        field({ fieldKey: 'diagnostic_autre', label: 'Diagnostics — valeur proposée', type: 'text', displayOrder: 1 }),
      ],
      rules: [],
    };
  },
} as unknown as TemplateRepository;

function renderValveForm(patientRepo: PatientRepository) {
  return render(
    <I18nProvider>
      <RepositoryProvider bases={baseRepo} templates={valveTemplateRepo} patients={patientRepo}>
        <MemoryRouter initialEntries={['/bases/b1/patients/p1/encounters/new']}>
          <Routes>
            <Route path="/bases/:id/patients/:patientId/encounters/new" element={<EncounterForm />} />
            <Route path="/bases/:id/patients/:patientId" element={<div>FICHE PAGE</div>} />
          </Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

describe('EncounterForm — liste à soupape (F5)', () => {
  afterEach(() => localStorage.clear());

  test('une option cochée le reste, et part dans la fiche', async () => {
    const createEncounter = vi.fn(async (_id: string, _input: NewEncounterInput) => ({ id: 'e1' }));
    renderValveForm(makePatientRepo(createEncounter));

    const option = await screen.findByLabelText('Tuberculose pulmonaire');
    await userEvent.click(option);
    expect(option).toBeChecked();

    fireEvent.change(screen.getByLabelText('Date de la rencontre'), { target: { value: '2024-06-01' } });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la rencontre' }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalledTimes(1));
    expect(createEncounter.mock.calls[0][1].data).toEqual({ diagnostic: ['tuberculose_pulmonaire'] });
  });

  test('une seconde option s ajoute à la première', async () => {
    renderValveForm(makePatientRepo(vi.fn(async () => ({ id: 'e1' }))));

    await userEvent.click(await screen.findByLabelText('Tuberculose pulmonaire'));
    await userEvent.click(screen.getByLabelText('Paludisme grave'));
    expect(screen.getByLabelText('Tuberculose pulmonaire')).toBeChecked();
    expect(screen.getByLabelText('Paludisme grave')).toBeChecked();
  });
});

// Audit UI mobile, lot 1 (T1-B, T6) : sous `lg`, ✕ et le titre passent dans la barre haute ;
// « Retour », le titre de page et « Annuler » n'y sont plus repetes, et la barre d'action tient
// sur une ligne. Le titre reste un vrai titre pour les lecteurs d'ecran.
describe('EncounterForm — barre haute et barre d’action (lot 1)', () => {
  test('✕ ramène à la fiche, comme Retour et Annuler', async () => {
    render(
      <I18nProvider>
        <RepositoryProvider bases={baseRepo} templates={templateRepo} patients={makePatientRepo(vi.fn())}>
          <MemoryRouter initialEntries={['/bases/b1/patients/p1/encounters/new']}>
            <TopBarProbe>
              <Routes>
                <Route path="/bases/:id/patients/:patientId/encounters/new" element={<EncounterForm />} />
                <Route path="/bases/:id/patients/:patientId" element={<div>FICHE PAGE</div>} />
              </Routes>
            </TopBarProbe>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );
    await screen.findByText('Glasgow');

    expect(screen.getByTestId('barre-haute')).toHaveTextContent('Nouvelle rencontre · défile');
    expect(screen.getByRole('button', { name: /Retour/ })).toHaveClass('max-lg:hidden');
    expect(screen.getByRole('heading', { level: 1, name: 'Nouvelle rencontre' })).toHaveClass('max-lg:sr-only');
    expect(screen.getByRole('button', { name: 'Annuler' })).toHaveClass('max-lg:hidden');
    expect(screen.getByRole('button', { name: 'Enregistrer la rencontre' })).toHaveClass('max-sm:flex-1');
    // Lot 2 (5.6-B) : confier au staff, sortie de secours, passe dans « ⋯ » sous lg.
    expect(screen.getByTestId('barre-actions')).toHaveTextContent('Confier les documents au staff');
    expect(screen.getByRole('button', { name: /Confier les documents au staff/ })).toHaveClass('max-lg:hidden');

    await userEvent.click(screen.getByRole('button', { name: '✕ barre haute' }));
    expect(await screen.findByText('FICHE PAGE')).toBeInTheDocument();
    expect(screen.getByTestId('barre-haute')).toHaveTextContent('vide');
  });
});
