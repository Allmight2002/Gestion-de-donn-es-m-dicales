import { describe, expect, test, vi } from 'vitest';
import { makePatientRepository } from './patients';

type RpcResult = { data: unknown; error: unknown };

function fakeClient(answers: Record<string, RpcResult>) {
  const rpc = vi.fn(async (fn: string) => answers[fn] ?? { data: null, error: { code: 'XX000', message: `inattendu ${fn}` } });
  return { client: { rpc } as never, rpc };
}

describe('contexte de fiche : lecture compacte', () => {
  test('lit la version compacte, sans appeler la lecture complète', async () => {
    const context = { record_id: 'p1', fields: [] };
    const { client, rpc } = fakeClient({ read_patient_form_context_compact: { data: context, error: null } });
    const repo = makePatientRepository(client);
    expect(await repo.getPatientFormContext!('b1', 'p1')).toEqual(context);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('read_patient_form_context_compact', { p_base_id: 'b1', p_patient_id: 'p1' });
  });

  test('une rencontre lit elle aussi la version compacte', async () => {
    const context = { record_id: 'e1', fields: [] };
    const { client, rpc } = fakeClient({ read_encounter_form_context_compact: { data: context, error: null } });
    expect(await makePatientRepository(client).getEncounterFormContext!('b1', 'e1')).toEqual(context);
    expect(rpc).toHaveBeenCalledWith('read_encounter_form_context_compact', { p_base_id: 'b1', p_encounter_id: 'e1' });
  });

  test('une erreur de la lecture compacte est remontée telle quelle', async () => {
    const forbidden = { code: 'P0001', message: 'FORM_RECORD_FORBIDDEN: patient_unavailable' };
    const { client, rpc } = fakeClient({ read_patient_form_context_compact: { data: null, error: forbidden } });
    await expect(makePatientRepository(client).getPatientFormContext!('b1', 'p1')).rejects.toBe(forbidden);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
