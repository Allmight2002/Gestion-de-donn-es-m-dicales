import { describe, expect, it } from 'vitest';
import {
  isCopyFresh, keepsOfflineCopy, OFFLINE_COPY_TTL_MS, refreshOfflineData,
  type BaseSummary, type OfflineServer, type OfflineStore,
} from './offlineAccess';
import { recordRows, type CopyField } from './offlineRecord';
import { messages } from '../i18n/messages.fr';

describe('application Android : copie hors ligne', () => {
  it('reserve la copie a qui peut modifier les identites, hors compte de mission', () => {
    expect(keepsOfflineCopy('medecin', true)).toBe(true);
    expect(keepsOfflineCopy('medecin', false)).toBe(false);
    // `can_write_identity` admet des comptes de mission : le role global les ecarte.
    expect(keepsOfflineCopy('saisisseur', true)).toBe(false);
    expect(keepsOfflineCopy(null, true)).toBe(false);
  });

  it('expire apres 24 h et refuse une horloge reculee', () => {
    const now = 1_000_000_000_000;
    expect(isCopyFresh(now, now)).toBe(true);
    expect(isCopyFresh(now - OFFLINE_COPY_TTL_MS + 1, now)).toBe(true);
    expect(isCopyFresh(now - OFFLINE_COPY_TTL_MS, now)).toBe(false);
    expect(isCopyFresh(now + 60 * 60 * 1000, now)).toBe(false);
  });

  function fakes(rights: Record<string, boolean>, failingDownload?: string) {
    const copies = new Map<string, string>([['b', 'ancienne'], ['partie', 'ancienne']]);
    let saved: BaseSummary[] = [];
    const forms: string[] = [];
    const server: OfflineServer<string, string> = {
      listBases: async () => Object.keys(rights).map((id) => ({ id, name: id.toUpperCase(), canEnter: id === 'b' })),
      countPatients: async () => 7,
      keepsCopy: async (id) => rights[id],
      downloadCopy: async (id) => {
        if (id === failingDownload) throw new Error('reseau');
        return `copie ${id}`;
      },
      downloadForm: async (id) => `formulaire ${id}`,
    };
    const store: OfflineStore<string, string> = {
      saveForm: async (_id, form) => { forms.push(form); },
      deleteFormsExcept: async () => {},
      saveBases: async (bases) => { saved = bases; },
      saveCopy: async (id, snapshot) => { copies.set(id, snapshot); },
      deleteCopiesExcept: async (keep) => {
        for (const id of [...copies.keys()]) if (!keep.includes(id)) copies.delete(id);
      },
    };
    return { server, store, copies, forms, saved: () => saved };
  }

  it('ne garde que les bases autorisees, et le nombre de patients pour toutes', async () => {
    const f = fakes({ a: true, b: false });
    await refreshOfflineData(f.server, f.store);
    expect([...f.copies]).toEqual([['a', 'copie a']]);
    expect(f.forms).toEqual(['formulaire b']);
    expect(f.saved()).toEqual([
      { id: 'a', name: 'A', patientCount: 7, keepsCopy: true, canEnter: false },
      { id: 'b', name: 'B', patientCount: 7, keepsCopy: false, canEnter: true },
    ]);
  });

  it('efface les droits retires meme si un telechargement echoue ensuite', async () => {
    const f = fakes({ a: true, b: false }, 'a');
    await expect(refreshOfflineData(f.server, f.store)).rejects.toThrow('reseau');
    expect([...f.copies.keys()]).toEqual([]);
  });
});

describe('application Android : lignes d’une fiche', () => {
  const t = (key: keyof typeof messages) => messages[key];
  const field = (fieldKey: string, over: Partial<CopyField> = {}): CopyField =>
    ({ fieldKey, label: fieldKey.toUpperCase(), scope: 'patient', type: 'text', displayOrder: 0, ...over });

  it('rend libelles d’options, unites, calculs et valeurs manquantes', () => {
    const rows = recordRows(
      [
        field('sexe', { type: 'select', allowedOptions: [{ value_key: 'f', label: 'Femme' }], displayOrder: 1 }),
        field('poids', { type: 'number', unit: 'kg', displayOrder: 2 }),
        field('taille', { type: 'number', unit: 'm', displayOrder: 3 }),
        field('imc', { type: 'number', formula: 'poids / taille', displayOrder: 4 }),
        field('vide', { displayOrder: 5 }),
        field('visite', { scope: 'encounter' }),
      ],
      { sexe: 'f', poids: 80, taille: 2, vide: '', ancienne_cle: 'gardee' },
      'patient',
      'fr',
      t,
    );
    expect(rows.map((row) => [row.label, row.value])).toEqual([
      ['SEXE', 'Femme'],
      ['POIDS', '80 kg'],
      ['TAILLE', '2 m'],
      ['IMC', '40'],
      ['ancienne_cle', 'gardee'],
    ]);
  });
});
