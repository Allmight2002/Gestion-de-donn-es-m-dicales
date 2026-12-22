// @vitest-environment jsdom
// E3 : le centre de synchronisation affiche un panneau « état du système » (connexion, version,
// bases hors-ligne, anomalies) en plus de la file d'attente de synchronisation.
import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { SyncCenter } from './SyncCenter';
import type { PatientRepository } from '../../data/patients';
import { outbox, purgeAllOfflineData, setOfflineUser, type OutboxEntry } from '../../data/offline';

beforeAll(() => {
  vi.stubEnv('VITE_OFFLINE_MODE', 'demo');
  vi.stubEnv('VITE_OFFLINE_ADMIN_ACK', 'true');
  setOfflineUser('sync-ui-user');
});
afterAll(() => { setOfflineUser(null); vi.unstubAllEnvs(); });

const patients = {} as unknown as PatientRepository;

function renderSync() {
  return render(
    <I18nProvider>
      <RepositoryProvider patients={patients}>
        <MemoryRouter>
          <SyncCenter />
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

describe('SyncCenter — état du système (E3)', () => {
  test('affiche connexion, version (injectée), bases hors-ligne et la section anomalies', async () => {
    renderSync();
    // Audit UI mobile, lot 0 : la page porte le nom de son entree de menu, et les informations
    // de build (support) sont repliees dans « Détails techniques » au lieu d'occuper l'ecran.
    expect(await screen.findByRole('heading', { level: 1, name: 'Synchronisation' })).toBeInTheDocument();
    expect(screen.getByText('Connexion')).toBeInTheDocument();
    expect(screen.getByText('En ligne')).toBeInTheDocument(); // navigator.onLine = true par défaut (jsdom)
    const technical = screen.getByText('Détails techniques').closest('details')!;
    expect(technical).not.toHaveAttribute('open');
    expect(technical).toContainElement(screen.getByText('test-commit'));
    expect(screen.getByText('Version')).toBeInTheDocument();
    expect(screen.getByText('Commit')).toBeInTheDocument();
    expect(screen.getByText('test-commit')).toBeInTheDocument();
    expect(screen.getByText('Branche')).toBeInTheDocument();
    expect(screen.getByText('test-branch')).toBeInTheDocument();
    expect(screen.getByText('2026-07-07T00:00:00.000Z')).toBeInTheDocument();
    expect(screen.getByText(/test · test/)).toBeInTheDocument(); // __APP_VERSION__='test' · MODE='test'
    // La section anomalies est presente (repliable) ; aucune anomalie au rendu initial.
    expect(screen.getByText(/Anomalies techniques récentes/)).toBeInTheDocument();
  });

  test('affiche pending, syncing, conflict et rejected avec metadonnees et actions', async () => {
    await purgeAllOfflineData();
    setOfflineUser('sync-ui-user');
    const base: Omit<OutboxEntry, 'id' | 'state'> = {
      dataType: 'analytic_outbox', baseId: 'base-ui', patientId: 'patient-ui', encounterId: 'encounter-ui',
      data: { score: 4 }, reason: 'test UI', validationStatus: 'draft', baseUpdatedAt: null,
      groupSectionKey: null,
      createdAt: Date.now(), expiresAt: Date.now() + 60_000, ownerUserId: 'sync-ui-user', attemptCount: 2,
    };
    await outbox.put({ ...base, id: 'ui-pending', state: 'pending', lastError: 'reseau indisponible' });
    await outbox.put({ ...base, id: 'ui-syncing', state: 'syncing', syncingStartedAt: Date.now() });
    await outbox.put({ ...base, id: 'ui-conflict', state: 'conflict', lastError: 'CONFLIT_VERSION' });
    await outbox.put({ ...base, id: 'ui-rejected', state: 'rejected', lastError: 'permission denied' });

    renderSync();
    expect(await screen.findByRole('heading', { name: /En attente \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Synchronisation en cours \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Conflits \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Rejets définitifs \(1\)/ })).toBeInTheDocument();
    expect(screen.getAllByText('encounter-ui')).toHaveLength(4);
    expect(screen.getByText(/permission denied/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Retenter' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Copier les données' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Supprimer' }).length).toBeGreaterThan(0);
    await purgeAllOfflineData();
    setOfflineUser(null);
  });
});

// L25 : la troisieme issue n'est PROPOSEE que lorsqu'elle change quelque chose. Un conflit qui ne
// porte que sur des champs a valeur unique n'a rien a fusionner, et un bouton qui promettrait un
// sauvetage sans l'accomplir serait pire que pas de bouton du tout.
describe('SyncCenter — issue « garder les deux » (L25)', () => {
  const HED = { code: 'S06.4', label: 'Hematome extradural' };
  const FEMUR = { code: 'S72.0', label: 'Fracture du femur' };

  const conflit = (
    data: Record<string, unknown>,
    serverData: Record<string, unknown>,
  ): OutboxEntry => ({
    dataType: 'analytic_outbox', id: 'ui-keep-both', baseId: 'base-ui', patientId: 'patient-ui',
    encounterId: 'encounter-ui', data, serverData, reason: 'test UI', validationStatus: 'curated',
    baseUpdatedAt: null, groupSectionKey: null, createdAt: Date.now(), expiresAt: Date.now() + 60_000,
    state: 'conflict', ownerUserId: 'sync-ui-user',
  });

  test('proposee, avec un apercu, quand les deux listes de diagnostics different', async () => {
    await purgeAllOfflineData();
    setOfflineUser('sync-ui-user');
    await outbox.put(conflit({ diagnostic: [HED], glasgow_score: 12 }, { diagnostic: [FEMUR], glasgow_score: 14 }));

    renderSync();

    expect(await screen.findByRole('button', { name: 'Garder les deux' })).toBeInTheDocument();
    // UX-15 : la difference se lit champ par champ, plus dans deux blocs JSON. L'apercu montre
    // exactement ce que l'action ecrira : les deux codes, et MON glasgow.
    const glasgow = screen.getByRole('rowheader', { name: 'glasgow_score' }).closest('tr')!;
    expect(within(glasgow).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['12', '14', '12']);
    const diagnostic = screen.getByRole('rowheader', { name: 'diagnostic' }).closest('tr')!;
    expect(diagnostic.textContent).toMatch(/S06\.4/);
    expect(diagnostic.textContent).toMatch(/S72\.0/);
    expect(screen.getByText(/Valeurs récupérées : 1/)).toBeInTheDocument();
    await purgeAllOfflineData();
    setOfflineUser(null);
  });

  test('absente quand le conflit ne porte que sur des champs a valeur unique', async () => {
    await purgeAllOfflineData();
    setOfflineUser('sync-ui-user');
    await outbox.put(conflit({ glasgow_score: 12 }, { glasgow_score: 14 }));

    renderSync();

    expect(await screen.findByRole('button', { name: 'Garder ma version' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Garder la version serveur' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Garder les deux' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Résultat de la fusion/)).not.toBeInTheDocument();
    await purgeAllOfflineData();
    setOfflineUser(null);
  });

  test('cache les valeurs et bloque les résolutions locales sans marqueur de portée', async () => {
    await purgeAllOfflineData();
    setOfflineUser('sync-ui-user');
    // Entrée mise en file AVANT le marqueur de groupe : rien ne dit à quelle portée elle appartient.
    const { groupSectionKey: _absent, ...sansMarqueur } = conflit(
      { glasgow_score: 12, group_marker: 'LOCAL-SENTINEL' },
      { glasgow_score: 14, group_marker: 'SERVER-SENTINEL' },
    );
    void _absent;
    await outbox.put(sansMarqueur as OutboxEntry);

    renderSync();

    expect(await screen.findByText(/non synchronisée : reconnectez-vous/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Garder ma version' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Garder les deux' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Garder la version serveur' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copier les données' })).not.toBeInTheDocument();
    expect(screen.queryByText(/LOCAL-SENTINEL|SERVER-SENTINEL/)).not.toBeInTheDocument();
    await purgeAllOfflineData();
    setOfflineUser(null);
  });

  test('L71 : une occurrence groupée garde toutes ses issues de conflit', async () => {
    await purgeAllOfflineData();
    setOfflineUser('sync-ui-user');
    await outbox.put({
      ...conflit({ glasgow_score: 12, group_marker: 'LOCAL-SENTINEL' }, { glasgow_score: 14, group_marker: 'SERVER-SENTINEL' }),
      groupSectionKey: 'group-a',
    });

    renderSync();

    expect(await screen.findByRole('button', { name: 'Garder ma version' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Garder la version serveur' })).toBeInTheDocument();
    expect(screen.queryByText(/non synchronisée : reconnectez-vous/i)).not.toBeInTheDocument();
    await purgeAllOfflineData();
    setOfflineUser(null);
  });

  // Une valeur manquante codee ou un booleen ne s'affichent plus en objet brut ou « true ».
  test('les valeurs du conflit et de la file se lisent comme sur la fiche', async () => {
    await purgeAllOfflineData();
    setOfflineUser('sync-ui-user');
    await outbox.put(conflit({ tabac: true, glasgow_score: { __missing__: 'non_fait' } }, { tabac: false, glasgow_score: 14 }));
    await outbox.put({ ...conflit({ tabac: false, poids: { __missing__: 'refus' } }, {}), id: 'ui-pending-values', state: 'pending' });

    renderSync();

    const tabac = (await screen.findByRole('rowheader', { name: 'tabac' })).closest('tr')!;
    expect(within(tabac).getAllByRole('cell').slice(0, 2).map((cell) => cell.textContent)).toEqual(['✓', '✗']);
    const glasgow = screen.getByRole('rowheader', { name: 'glasgow_score' }).closest('tr')!;
    expect(within(glasgow).getAllByRole('cell')[0]).toHaveTextContent('Non fait');
    expect(glasgow.textContent).not.toMatch(/__missing__/);

    const enAttente = screen.getByLabelText('Valeurs en attente');
    expect(within(enAttente).getByText('Refus du patient')).toBeInTheDocument();
    expect(within(enAttente).getByText('✗')).toBeInTheDocument();
    expect(enAttente.textContent).not.toMatch(/__missing__|false|\{/);
    await purgeAllOfflineData();
    setOfflineUser(null);
  });
});
