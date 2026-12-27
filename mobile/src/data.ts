// Branchements de l'application : le serveur (Supabase) et le telephone (base chiffree). Les
// regles (qui garde une copie, combien de temps) sont dans ../../src/domain/offlineAccess.
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { authEmail } from '../../src/auth/logic';
import {
  isCopyFresh, keepsOfflineCopy, refreshOfflineData,
  type BaseSummary, type OfflineServer, type OfflineStore,
} from '../../src/domain/offlineAccess';
import type { CopyField } from '../../src/domain/offlineRecord';
import * as db from './db';
import { supabase } from './supabase';

/** Forme rendue par `download_base_snapshot` (partie utile a la consultation). */
export interface Snapshot {
  base: { id: string; name: string; templateVersionId: string | null };
  fields: CopyField[];
  fieldsByVersion?: Record<string, CopyField[]>;
  patients: {
    id: string;
    code: string;
    templateVersionId: string;
    data: Record<string, unknown>;
    encounters: {
      id: string;
      encounterType: string;
      encounterDate: string | null;
      templateVersionId?: string | null;
      data: Record<string, unknown>;
    }[];
  }[];
}

export interface Copy {
  cachedAt: number;
  snapshot: Snapshot;
}

/** Le telechargement rend les variables de la version, ou rien : jamais celles d'une autre. */
export function fieldsFor(snapshot: Snapshot, versionId: string | null | undefined): CopyField[] {
  if (!versionId) return [];
  return snapshot.fieldsByVersion?.[versionId]
    ?? (versionId === snapshot.base.templateVersionId ? snapshot.fields : []);
}

export class SessionEnded extends Error {}

const client = () => {
  if (!supabase) throw new Error('NON_CONFIGUREE');
  return supabase;
};

/** Toute lecture passe par la session : une session refusee efface le telephone. */
async function sessionUserId(): Promise<string> {
  const { data, error } = await client().auth.getSession();
  if (data.session) return data.session.user.id;
  if (error && isAuthRetryableFetchError(error)) throw error;
  throw new SessionEnded();
}

function server(userId: string): OfflineServer<Snapshot> {
  let role: Promise<string | null> | null = null;
  const globalRole = () => (role ??= (async () => {
    const { data, error } = await client().from('profiles').select('global_role').eq('id', userId).single();
    if (error) throw error;
    return (data as { global_role: string | null }).global_role;
  })());

  return {
    async listBases() {
      const { data, error } = await client()
        .from('base').select('id, name').is('deleted_at', null).order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
    async countPatients(baseId) {
      const { count, error } = await client()
        .from('patient').select('id', { count: 'exact', head: true }).eq('base_id', baseId).is('deleted_at', null);
      if (error) throw error;
      return count ?? 0;
    },
    async keepsCopy(baseId) {
      const { data, error } = await client().rpc('can_write_identity', { p_base: baseId });
      if (error) throw error;
      return keepsOfflineCopy(await globalRole(), data === true);
    },
    async downloadCopy(baseId) {
      const { data, error } = await client().rpc('download_base_snapshot', { p_base_id: baseId });
      if (error) throw error;
      const snapshot = data as Snapshot | null;
      return snapshot?.base ? snapshot : null;
    },
  };
}

const store: OfflineStore<Snapshot> = {
  saveBases: (bases) => db.setItem('bases', JSON.stringify(bases)),
  saveCopy: (baseId, snapshot, cachedAt) => db.setItem(`copy:${baseId}`, JSON.stringify({ cachedAt, snapshot })),
  async deleteCopiesExcept(baseIds) {
    const keep = new Set(baseIds.map((id) => `copy:${id}`));
    for (const key of await db.keysStartingWith('copy:')) if (!keep.has(key)) await db.removeItem(key);
  },
};

export async function refresh(): Promise<BaseSummary[]> {
  return refreshOfflineData(server(await sessionUserId()), store);
}

export async function localBases(): Promise<BaseSummary[]> {
  await dropExpiredCopies();
  const raw = await db.getItem('bases');
  return raw ? (JSON.parse(raw) as BaseSummary[]) : [];
}

/** La copie d'une base, ou null si elle n'existe pas ou a expire (elle est alors effacee). */
export async function localCopy(baseId: string): Promise<Copy | null> {
  const raw = await db.getItem(`copy:${baseId}`);
  if (!raw) return null;
  const copy = JSON.parse(raw) as Copy;
  if (isCopyFresh(copy.cachedAt, Date.now())) return copy;
  await db.removeItem(`copy:${baseId}`);
  return null;
}

async function dropExpiredCopies(): Promise<void> {
  for (const key of await db.keysStartingWith('copy:')) await localCopy(key.slice('copy:'.length));
}

export async function signedInUser(): Promise<string | null> {
  return db.getItem('user');
}

export async function signIn(identifier: string, password: string): Promise<void> {
  // Un autre compte ne doit rien retrouver du precedent.
  await db.wipe();
  const { data, error } = await client().auth.signInWithPassword({ email: authEmail(identifier), password });
  if (error) throw error;
  await db.setItem('user', data.user.id);
}

export async function signOut(): Promise<void> {
  // Fonctionne aussi sans reseau : la session de ce telephone seulement, puis tout est efface.
  await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
  await db.wipe();
}
