import { describe, expect, test, vi } from 'vitest';
import { makePatientRepository } from './patients';

type RpcResult = { data: unknown; error: unknown };

function fakeClient(answers: Record<string, RpcResult>) {
  const rpc = vi.fn(async (fn: string) => answers[fn] ?? { data: null, error: { code: 'XX000', message: `inattendu ${fn}` } });
  return { client: { rpc } as never, rpc };
}

const missing = (fn: string) => ({
  data: null,
  error: { code: 'PGRST202', message: `Could not find the function public.${fn}(p_base_id, p_patient_id) in the schema cache` },
});

describe('contexte de fiche : lecture compacte', () => {
  test('lit la version compacte, sans appeler la lecture complète', async () => {
    const context = { record_id: 'p1', fields: [] };
    const { client, rpc } = fakeClient({ read_patient_form_context_compact: { data: context, error: null } });
    const repo = makePatientRepository(client);
    expect(await repo.getPatientFormContext!('b1', 'p1')).toEqual(context);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('read_patient_form_context_compact', { p_base_id: 'b1', p_patient_id: 'p1' });
  });

  test('face à un serveur antérieur, revient à la lecture complète puis ne retente plus la compacte', async () => {
    const context = { record_id: 'e1', fields: [] };
    const { client, rpc } = fakeClient({
      read_encounter_form_context_compact: missing('read_encounter_form_context_compact'),
      read_patient_form_context_compact: missing('read_patient_form_context_compact'),
      read_encounter_form_context: { data: context, error: null },
      read_patient_form_context: { data: { record_id: 'p1', fields: [] }, error: null },
    });
    const repo = makePatientRepository(client);
    expect(await repo.getEncounterFormContext!('b1', 'e1')).toEqual(context);
    expect(await repo.getEncounterFormContext!('b1', 'e1')).toEqual(context);
    expect(await repo.getPatientFormContext!('b1', 'p1')).toEqual({ record_id: 'p1', fields: [] });
    expect(rpc.mock.calls.map(([fn]) => fn)).toEqual([
      'read_encounter_form_context_compact',
      'read_encounter_form_context',
      'read_encounter_form_context',
      'read_patient_form_context',
    ]);
  });

  test('toute autre erreur de la lecture compacte est remontée, sans repli', async () => {
    const forbidden = { code: 'P0001', message: 'FORM_RECORD_FORBIDDEN: patient_unavailable' };
    const { client, rpc } = fakeClient({
      read_patient_form_context_compact: { data: null, error: forbidden },
      read_patient_form_context: { data: { record_id: 'p1' }, error: null },
    });
    await expect(makePatientRepository(client).getPatientFormContext!('b1', 'p1')).rejects.toBe(forbidden);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  test('une fonction absente qui n est pas la compacte ne déclenche pas de repli', async () => {
    const other = missing('autre_fonction');
    const { client, rpc } = fakeClient({ read_patient_form_context_compact: other });
    await expect(makePatientRepository(client).getPatientFormContext!('b1', 'p1')).rejects.toBe(other.error);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
