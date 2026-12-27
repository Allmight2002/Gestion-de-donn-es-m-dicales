import { describe, expect, it } from 'vitest';
import type { TemplateField, TemplateSection } from '../data/types';
import {
  canEnterPatients, isoDate, patientData, patientEntryFields, PENDING_MAX_AGE_MS, sendPendingPatients,
  type PatientQueue, type PendingPatient,
} from './newPatient';

const field = (fieldKey: string, over: Partial<TemplateField> = {}): TemplateField => ({
  id: fieldKey, fieldKey, label: fieldKey, scope: 'patient', section: null, type: 'text', unit: null,
  allowedValues: null, required: false, minValue: null, maxValue: null, allowMissingCodes: false,
  displayOrder: 0, ...over,
} as TemplateField);

describe('application Android : nouveau patient', () => {
  it('reserve la saisie aux medecins, sans copie locale pour un acces a echeance', () => {
    const access = { isOwner: false, canCreate: true, canEdit: false, expiresAt: null };
    expect(canEnterPatients('medecin', access)).toBe(true);
    expect(canEnterPatients('medecin', { ...access, canCreate: false })).toBe(false);
    expect(canEnterPatients('medecin', { ...access, expiresAt: '2030-01-01' })).toBe(false);
    expect(canEnterPatients('saisisseur', access)).toBe(false);
  });

  it('laisse au site ce que le telephone ne sait pas saisir', () => {
    const sections = [{ id: 's', sectionKey: 'g', label: 'G', displayOrder: 1, isRepeatable: true }] as TemplateSection[];
    const result = patientEntryFields([
      field('nom_usage'),
      field('diag', { type: 'terminology' }),
      field('ligne', { section: 'g' }),
      field('calcul', { type: 'number', formula: 'a + b' }),
      field('visite', { scope: 'encounter' }),
    ], sections);
    expect(result.editable.map((f) => f.fieldKey)).toEqual(['nom_usage']);
    expect(result.onSite.map((f) => f.fieldKey)).toEqual(['diag', 'ligne']);
  });

  it('lit les dates reelles seulement', () => {
    expect(isoDate('5/3/1990')).toBe('1990-03-05');
    expect(isoDate('1990-03-05')).toBe('1990-03-05');
    expect(isoDate('31/02/1990')).toBeNull();
    expect(isoDate('1990')).toBeNull();
  });

  it('convertit la saisie, retire les variables masquees et signale les erreurs', () => {
    const fields = [
      field('fume', { type: 'boolean' }),
      field('paquets', { type: 'number', minValue: 0 }),
      field('poids', { type: 'number', maxValue: 300 }),
      field('entree', { type: 'date' }),
    ];
    const rules = [{ rule: { if: { field: 'fume', operator: 'equals', value: true }, then: { field: 'paquets', operator: 'visible' } } }];
    const result = patientData(fields, [], rules, { fume: false, paquets: '3', poids: '900', entree: '02/01/2026' });
    expect(result.data).toEqual({ fume: false, poids: 900, entree: '2026-01-02' });
    expect(result.errors.map((error) => error.fieldKey)).toEqual(['poids']);
  });

  function queueOf(...entries: PendingPatient[]) {
    const stored = new Map(entries.map((entry) => [entry.operationId, entry]));
    const queue: PatientQueue = {
      list: async () => [...stored.values()],
      save: async (entry) => { stored.set(entry.operationId, entry); },
      remove: async (id) => { stored.delete(id); },
    };
    return { queue, stored };
  }
  const pending = (operationId: string, createdAt: number): PendingPatient => ({
    operationId, baseId: 'b', createdAt, inputs: {},
    payload: { code: operationId, fullName: null, dateOfBirth: null, phone: null, address: null, externalIdentifier: null, permanentData: {} },
  });

  it('ne retire que ce que le serveur a accepte', async () => {
    const f = queueOf(pending('ok', 1), pending('coupure', 2), pending('doublon', 3));
    const sent = await sendPendingPatients(f.queue, async (entry) => {
      if (entry.operationId === 'coupure') throw new TypeError('Network request failed');
      if (entry.operationId === 'doublon') throw { code: '23505', message: 'duplicate key' };
    }, { now: () => 10 });
    expect(sent).toBe(1);
    expect(f.stored.get('coupure')).toMatchObject({ error: 'OFFLINE_NETWORK', rejected: false });
    expect(f.stored.get('doublon')).toMatchObject({ error: 'OFFLINE_IDENTITY_DUPLICATE', rejected: true });
  });

  it('n’envoie pas seule une saisie de plus de 24 h, sans l’effacer', async () => {
    const f = queueOf(pending('ancienne', 0));
    const now = () => PENDING_MAX_AGE_MS;
    expect(await sendPendingPatients(f.queue, async () => {}, { now })).toBe(0);
    expect(f.stored.size).toBe(1);
    expect(await sendPendingPatients(f.queue, async () => {}, { now, force: 'ancienne' })).toBe(1);
  });
});
