// @vitest-environment jsdom
// L44 — la cle de reprise d'un envoi est gardee sur le poste tant que l'operation peut etre
// relancee, puis oubliee une fois le document persiste. Client Supabase simule, donnees fictives.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { makeAttachmentRepository } from './attachments';
import { makeCurationRepository } from './curation';

const storedKeys = () => Object.keys(localStorage).filter((key) => key.startsWith('upload-operation:'));
const pdf = () => new File([new TextEncoder().encode('%PDF-1.4\n% document fictif\n')], 'compte-rendu.pdf', { type: 'application/pdf' });

function fakeClient(options: { finalizeFails?: boolean; documentId?: string | null } = {}) {
  const calls: string[] = [];
  const client = {
    rpc: vi.fn(async (name: string) => {
      calls.push(name);
      return {
        data: { ticket_id: 'ticket-fictif', path: 'base/chemin.pdf', ticket_status: 'open', document_id: options.documentId ?? null },
        error: null,
      };
    }),
    storage: { from: () => ({ upload: vi.fn(async () => { calls.push('upload'); return { error: null }; }) }) },
    functions: {
      invoke: vi.fn(async (name: string) => {
        calls.push(name);
        return options.finalizeFails
          ? { data: null, error: new Error('Edge Function indisponible') }
          : { data: { id: 'document-fictif' }, error: null };
      }),
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

describe('cle de reprise locale d\'un envoi — L44', () => {
  afterEach(() => localStorage.clear());

  test('piece jointe : la cle est retiree une fois le document finalise', async () => {
    const { client, calls } = fakeClient();
    const result = await makeAttachmentRepository(client).addImage({
      baseId: 'base-fictive', patientId: 'patient-fictif', file: pdf(), label: 'Compte rendu', deidentificationConfirmed: true,
    });
    expect(result.id).toBe('document-fictif');
    expect(calls).toEqual(['create_upload_operation', 'upload', 'finalize-upload']);
    expect(storedKeys()).toEqual([]);
  });

  test('document source : la cle est retiree, y compris quand le serveur avait deja le document', async () => {
    const { client, calls } = fakeClient({ documentId: 'document-existant' });
    const result = await makeCurationRepository(client).addRawDocument({
      baseId: 'base-fictive', submissionId: 'soumission-fictive', file: pdf(), label: 'Source',
    });
    expect(result.id).toBe('document-existant');
    expect(calls).toEqual(['create_upload_operation']);
    expect(storedKeys()).toEqual([]);
  });

  test('echec de finalisation : la cle reste, pour que la relance retrouve la meme operation', async () => {
    const { client } = fakeClient({ finalizeFails: true });
    const repository = makeCurationRepository(client);
    const input = { baseId: 'base-fictive', submissionId: 'soumission-fictive', file: pdf(), label: 'Source' };
    await expect(repository.addRawDocument(input)).rejects.toThrow();
    const kept = storedKeys();
    expect(kept).toHaveLength(1);
    const firstKey = localStorage.getItem(kept[0]);

    await expect(repository.addRawDocument(input)).rejects.toThrow();
    expect(storedKeys()).toEqual(kept);
    expect(localStorage.getItem(kept[0])).toBe(firstKey);
  });
});
