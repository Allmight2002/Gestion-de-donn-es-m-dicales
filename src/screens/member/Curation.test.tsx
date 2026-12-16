// @vitest-environment jsdom
// Tests de rendu du POOL de curation (cahier v3.0) avec repos INJECTES.
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { CurationPool } from './CurationPool';
import { CurationTask } from './CurationTask';
import { CurationBoard } from './CurationBoard';
import type { CurationRepository, TaskBundle, CurationTaskItem } from '../../data/curation';
import type { TemplateRepository } from '../../data/templates';
import type { GlobalRole } from '../../auth/types';

const auth = vi.hoisted(() => ({ role: 'curateur' as GlobalRole, id: 'cur' }));
vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ profile: { id: auth.id, fullName: 'X', globalRole: auth.role, language: 'fr' }, user: { id: auth.id, email: null }, signOut: () => {} }),
}));
beforeEach(() => { auth.role = 'curateur'; auth.id = 'cur'; });

const templateRepo = {
  async getVersion() {
    return { version: { id: 'v1', templateId: 't1', versionNumber: 1, status: 'draft' as const }, fields: [], rules: [] };
  },
} as unknown as TemplateRepository;

const openTask: CurationTaskItem = {
  id: 'tk1', baseId: 'b1', submissionId: 's1', status: 'open', caseCode: 'CASE-AB12', scope: 'patient',
  templateVersionId: 'v1', assignedTo: null, assignedName: null, targetPatientId: null, targetPatientCode: null, externalRef: null,
};
const bundle = (status: string, taskStatus: string): TaskBundle => ({
  task: { ...openTask, status: taskStatus, assignedTo: 'cur', assignedName: 'Carl' },
  documents: [{ id: 'd1', label: 'CR (deident.)', storagePath: 'b1/s1/cr.pdf', mimeType: 'application/pdf', inspectionStatus: 'accepted' }],
  draft: {
    id: 'dr1',
    taskId: 'tk1',
    patientData: {},
    encounters: [],
    status,
    revision: 4,
    updatedAt: '2026-07-13T12:00:00Z',
  },
  patientIdentity: null,
  clarifications: [],
});

function renderAt(path: string, curation: CurationRepository) {
  return render(
    <I18nProvider>
      <RepositoryProvider templates={templateRepo} curation={curation}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/curation" element={<CurationPool />} />
            <Route path="/curation/:taskId" element={<CurationTask />} />
            <Route path="/bases/:id/curation" element={<div>SUIVI</div>} />
          </Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

describe('CurationPool (staff)', () => {
  test('un curateur voit le pool (code opaque) et reserve un cas ouvert', async () => {
    const claimTask = vi.fn(async (_id: string) => {});
    const curation = { async listPool() { return [openTask]; }, claimTask } as unknown as CurationRepository;
    renderAt('/curation', curation);
    expect(await screen.findByText('CASE-AB12')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Réserver' }));
    await waitFor(() => expect(claimTask).toHaveBeenCalledWith('tk1'));
  });

  test('un medecin (non staff) ne voit pas le pool', async () => {
    auth.role = 'medecin';
    const curation = { async listPool() { return []; } } as unknown as CurationRepository;
    renderAt('/curation', curation);
    expect(await screen.findByText(/réservé aux curateurs/i)).toBeInTheDocument();
  });
});

describe('CurationTask (pool)', () => {
  test('le curateur affecte FINALISE (enregistre puis finalise -> finalizeTask)', async () => {
    auth.role = 'curateur'; auth.id = 'cur';
    const saveDraft = vi.fn(async () => {});
    const finalizeTask = vi.fn(async () => {});
    const curation = { async getTaskBundle() { return bundle('draft', 'in_progress'); }, saveDraft, finalizeTask } as unknown as CurationRepository;
    renderAt('/curation/tk1', curation);
    await userEvent.click(await screen.findByRole('button', { name: 'Finaliser la curation' }));
    await waitFor(() => expect(finalizeTask).toHaveBeenCalledWith('tk1'));
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft).toHaveBeenCalledWith('dr1', {}, [], 4);
  });

  test('un refus d ecriture est visible et aucun message de succes n est affiche', async () => {
    const saveDraft = vi.fn(async () => {
      throw new Error('WRITE_FORBIDDEN');
    });
    const curation = {
      async getTaskBundle() {
        return bundle('draft', 'in_progress');
      },
      saveDraft,
    } as unknown as CurationRepository;
    renderAt('/curation/tk1', curation);
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer le brouillon' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/droits ou votre affectation/i);
    expect(screen.queryByText('Brouillon enregistrÃ©.')).not.toBeInTheDocument();
  });
});

describe('CurationTask (clarification §4.3)', () => {
  test('le curateur affecte DEMANDE une clarification', async () => {
    auth.role = 'curateur'; auth.id = 'cur';
    const requestClarification = vi.fn(async () => {});
    const curation = { async getTaskBundle() { return bundle('draft', 'in_progress'); }, requestClarification } as unknown as CurationRepository;
    renderAt('/curation/tk1', curation);
    await screen.findByText('CASE-AB12');
    await userEvent.type(screen.getByPlaceholderText(/votre question au médecin/i), 'Date d’admission absente ?');
    await userEvent.click(screen.getByRole('button', { name: 'Demander une clarification' }));
    await waitFor(() => expect(requestClarification).toHaveBeenCalledWith('tk1', 'Date d’admission absente ?'));
  });

  test('apres une action, le cas reste affiche pendant le rechargement (pas de squelette)', async () => {
    auth.role = 'curateur'; auth.id = 'cur';
    let calls = 0;
    let releaseReload: (() => void) | null = null;
    const curation = {
      async getTaskBundle() {
        calls += 1;
        if (calls > 1) await new Promise<void>((resolve) => { releaseReload = resolve; });
        return bundle('draft', 'in_progress');
      },
      requestClarification: vi.fn(async () => {}),
    } as unknown as CurationRepository;
    renderAt('/curation/tk1', curation);
    await screen.findByText('CASE-AB12');
    await userEvent.type(screen.getByPlaceholderText(/votre question au médecin/i), 'Poids manquant ?');
    await userEvent.click(screen.getByRole('button', { name: 'Demander une clarification' }));
    await waitFor(() => expect(calls).toBe(2));
    expect(screen.getByText('CASE-AB12')).toBeInTheDocument();
    act(() => releaseReload?.());
    await waitFor(() => expect(screen.getByText('CASE-AB12')).toBeInTheDocument());
  });

  test('le medecin proprietaire REPOND a la clarification ouverte', async () => {
    auth.role = 'medecin'; auth.id = 'doc';
    const answerClarification = vi.fn(async () => {});
    const ownerBundle: TaskBundle = {
      task: { ...openTask, status: 'clarification_requested', targetPatientCode: 'P-0001' },
      documents: [], draft: null,
      patientIdentity: { fullName: 'Marie Test', dateOfBirth: '1990-01-01' },
      clarifications: [{ id: 'cl1', question: 'Date d’admission ?', askedAt: '2024-06-01', answer: null, answeredAt: null, status: 'open' }],
    };
    const curation = { async getTaskBundle() { return ownerBundle; }, answerClarification } as unknown as CurationRepository;
    renderAt('/curation/tk1', curation);
    expect(await screen.findByText(/date d’admission \?/i)).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText(/votre réponse/i), 'Admission le 3 mai');
    await userEvent.click(screen.getByRole('button', { name: 'Répondre' }));
    await waitFor(() => expect(answerClarification).toHaveBeenCalledWith('cl1', 'Admission le 3 mai'));
  });
});

describe('CurationTask (medecin proprietaire : envoi au pool)', () => {
  const ownerBundle = (documents: TaskBundle['documents']): TaskBundle => ({
    task: { ...openTask, status: 'preparing', targetPatientCode: 'P-0001' },
    documents, draft: null,
    patientIdentity: { fullName: 'Marie Test', dateOfBirth: '1990-01-01' },
    clarifications: [],
  });

  test('voit l identite minimale (lecture seule) et soumet la demande au pool', async () => {
    auth.role = 'medecin'; auth.id = 'doc';
    const submitRequest = vi.fn(async () => {});
    const docs = [{ id: 'd1', label: 'CR', storagePath: 'b1/s1/cr.pdf', mimeType: 'application/pdf', inspectionStatus: 'accepted' as const }];
    const curation = { async getTaskBundle() { return ownerBundle(docs); }, submitRequest } as unknown as CurationRepository;
    renderAt('/curation/tk1', curation);
    expect(await screen.findByText('Marie Test')).toBeInTheDocument(); // identite minimale visible
    await userEvent.click(screen.getByRole('button', { name: 'Soumettre la demande au staff' }));
    await waitFor(() => expect(submitRequest).toHaveBeenCalledWith('tk1'));
    expect(await screen.findByText('SUIVI')).toBeInTheDocument(); // redirige vers le Suivi
  });

  test('sans document, le bouton Soumettre est desactive', async () => {
    auth.role = 'medecin'; auth.id = 'doc';
    const curation = { async getTaskBundle() { return ownerBundle([]); } } as unknown as CurationRepository;
    renderAt('/curation/tk1', curation);
    expect(await screen.findByRole('button', { name: 'Soumettre la demande au staff' })).toBeDisabled();
  });

  test('§11 l URL d un document est generee au CLIC (jamais au chargement) puis ouverte', async () => {
    auth.role = 'medecin'; auth.id = 'doc';
    const documentUrl = vi.fn(async () => 'http://x/cr.pdf');
    const docs = [{ id: 'd1', label: 'CR', storagePath: 'b1/s1/cr.pdf', mimeType: 'application/pdf', inspectionStatus: 'accepted' as const }];
    const curation = { async getTaskBundle() { return ownerBundle(docs); }, documentUrl } as unknown as CurationRepository;
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    renderAt('/curation/tk1', curation);

    const link = await screen.findByRole('button', { name: 'CR' });
    expect(documentUrl).not.toHaveBeenCalled(); // §11 : aucune URL signee au chargement de la liste
    await userEvent.click(link);
    await waitFor(() => expect(documentUrl).toHaveBeenCalledWith('d1', 'b1/s1/cr.pdf'));
    expect(openSpy).toHaveBeenCalled(); // ouverture dans un onglet, au clic seulement
    openSpy.mockRestore();
  });
});

describe('CurationBoard (suivi : suppression d une demande)', () => {
  function renderBoardRepo(curation: CurationRepository) {
    return render(
      <I18nProvider>
        <RepositoryProvider curation={curation}>
          <MemoryRouter initialEntries={['/bases/b1/curation']}>
            <Routes><Route path="/bases/:id/curation" element={<CurationBoard />} /></Routes>
          </MemoryRouter>
        </RepositoryProvider>
      </I18nProvider>,
    );
  }

  function renderBoard(deleteRequest: CurationRepository['deleteRequest']) {
    let deleted = false;
    const curation = {
      async listBaseSubmissions() { return deleted ? [] : [{ ...openTask, status: 'preparing', targetPatientCode: 'P-0001' }]; },
      async deleteRequest(...args: Parameters<NonNullable<CurationRepository['deleteRequest']>>) { await deleteRequest!(...args); deleted = true; },
    } as unknown as CurationRepository;
    return renderBoardRepo(curation);
  }

  test('supprime LA DEMANDE seulement (apres saisie du motif)', async () => {
    auth.role = 'medecin'; auth.id = 'doc';
    const deleteRequest = vi.fn(async () => {});
    renderBoard(deleteRequest);
    expect(await screen.findByText('CASE-AB12')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la demande' }));
    await userEvent.type(screen.getByLabelText('Motif de la suppression'), 'doublon');
    await userEvent.click(screen.getByRole('button', { name: 'La demande seulement' }));
    await waitFor(() => expect(deleteRequest).toHaveBeenCalledWith('tk1', 'doublon', false));
  });

  test('supprime LE PATIENT + la demande', async () => {
    auth.role = 'medecin'; auth.id = 'doc';
    const deleteRequest = vi.fn(async () => {});
    renderBoard(deleteRequest);
    await screen.findByText('CASE-AB12');
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la demande' }));
    await userEvent.type(screen.getByLabelText('Motif de la suppression'), 'cree par erreur');
    await userEvent.click(screen.getByRole('button', { name: 'Le patient + la demande' }));
    await waitFor(() => expect(deleteRequest).toHaveBeenCalledWith('tk1', 'cree par erreur', true));
  });

  test('garde le motif et le dialogue ouverts quand la suppression est refusée', async () => {
    auth.role = 'medecin'; auth.id = 'doc';
    const deleteRequest = vi.fn(async () => { throw new Error('Accès refusé'); });
    renderBoard(deleteRequest);
    await screen.findByText('CASE-AB12');
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la demande' }));
    await userEvent.type(screen.getByLabelText('Motif de la suppression'), 'doublon');
    await userEvent.click(screen.getByRole('button', { name: 'La demande seulement' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Accès refusé');
    expect(screen.getByLabelText('Motif de la suppression')).toHaveValue('doublon');
    expect(deleteRequest).toHaveBeenCalledTimes(1);
  });

  test('réconcilie une réponse perdue : recharge la liste, la ligne disparaît, sans rejouer la RPC', async () => {
    auth.role = 'medecin'; auth.id = 'doc';
    let serverHasTask = true;
    // Le serveur a bien commité la suppression, mais la réponse est perdue (timeout réseau).
    const deleteRequest = vi.fn(async () => { serverHasTask = false; throw new Error('Network request failed'); });
    const listBaseSubmissions = vi.fn(async () =>
      serverHasTask ? [{ ...openTask, status: 'preparing', targetPatientCode: 'P-0001' }] : [],
    );
    renderBoardRepo({ listBaseSubmissions, deleteRequest } as unknown as CurationRepository);

    expect(await screen.findByText('CASE-AB12')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la demande' }));
    await userEvent.type(screen.getByLabelText('Motif de la suppression'), 'doublon');
    await userEvent.click(screen.getByRole('button', { name: 'La demande seulement' }));

    // La vérification serveur confirme l'absence -> menu fermé + rechargement -> la ligne disparaît.
    await waitFor(() => expect(screen.queryByText('CASE-AB12')).not.toBeInTheDocument());
    expect(screen.queryByLabelText('Motif de la suppression')).not.toBeInTheDocument();
    expect(deleteRequest).toHaveBeenCalledTimes(1); // aucun rejeu de la suppression
    // Montée initiale + vérification de réconciliation + rechargement de la liste.
    expect(listBaseSubmissions.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
});
