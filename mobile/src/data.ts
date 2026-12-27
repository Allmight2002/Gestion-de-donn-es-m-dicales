// Branchements de l'application : le serveur (Supabase) et le telephone (base chiffree). Les
// regles (qui garde une copie, combien de temps) sont dans ../../src/domain/offlineAccess.
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { authEmail } from '../../src/auth/logic';
import {
  mapField, mapRule, mapSection, SECTION_COLUMNS, withSections,
  type FieldRow, type RuleRow, type SectionRow,
} from '../../src/data/templateMapping';
import type { TemplateField, TemplateSection, ValidationRule } from '../../src/data/types';
import {
  canEnterPatients, sendPendingPatients,
  type EntryInput, type NewPatientPayload, type PatientQueue, type PendingPatient,
} from '../../src/domain/newPatient';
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

/** Formulaire d'un nouveau patient, prepare en ligne. Aucune donnee de patient. */
export interface EntryForm {
  baseId: string;
  baseName: string;
  /** La personne peut renseigner l'identite (sinon ces champs ne sont pas proposes). */
  identity: boolean;
  fields: TemplateField[];
  rules: ValidationRule[];
  sections: TemplateSection[];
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

function server(userId: string): OfflineServer<Snapshot, EntryForm> {
  let role: Promise<string | null> | null = null;
  const globalRole = () => (role ??= (async () => {
    const { data, error } = await client().from('profiles').select('global_role').eq('id', userId).single();
    if (error) throw error;
    return (data as { global_role: string | null }).global_role;
  })());
  const writesIdentity = async (baseId: string) => {
    const { data, error } = await client().rpc('can_write_identity', { p_base: baseId });
    if (error) throw error;
    return data === true;
  };

  return {
    async listBases() {
      const [bases, access] = await Promise.all([
        client().from('base').select('id, name, owner_user_id, current_template_version_id')
          .is('deleted_at', null).order('created_at', { ascending: true }),
        client().from('base_access').select('base_id, can_edit_structured_data, can_create_structured_data, expires_at')
          .eq('user_id', userId).is('revoked_at', null),
      ]);
      if (bases.error) throw bases.error;
      if (access.error) throw access.error;
      const mine = new Map((access.data ?? []).map((row) => [row.base_id as string, row]));
      const currentRole = await globalRole();
      return (bases.data ?? []).map((base) => {
        const row = mine.get(base.id as string);
        const canEnter = base.current_template_version_id !== null && canEnterPatients(currentRole, {
          isOwner: base.owner_user_id === userId,
          canCreate: row?.can_create_structured_data === true,
          canEdit: row?.can_edit_structured_data === true,
          expiresAt: (row?.expires_at as string | null | undefined) ?? null,
        });
        return { id: base.id as string, name: base.name as string, canEnter };
      });
    },
    async countPatients(baseId) {
      const { count, error } = await client()
        .from('patient').select('id', { count: 'exact', head: true }).eq('base_id', baseId).is('deleted_at', null);
      if (error) throw error;
      return count ?? 0;
    },
    async keepsCopy(baseId) {
      return keepsOfflineCopy(await globalRole(), await writesIdentity(baseId));
    },
    async downloadCopy(baseId) {
      const { data, error } = await client().rpc('download_base_snapshot', { p_base_id: baseId });
      if (error) throw error;
      const snapshot = data as Snapshot | null;
      return snapshot?.base ? snapshot : null;
    },
    async downloadForm(baseId) {
      const base = await client().from('base').select('name, current_template_version_id').eq('id', baseId).single();
      if (base.error) throw base.error;
      const version = base.data.current_template_version_id as string | null;
      if (!version) return null;
      const [fields, rules, sections, identity] = await Promise.all([
        client().from('template_field').select('*').eq('template_version_id', version).order('display_order'),
        client().from('validation_rule').select('id, rule, message, severity').eq('template_version_id', version),
        client().from('template_section').select(SECTION_COLUMNS).eq('template_version_id', version).order('display_order'),
        writesIdentity(baseId),
      ]);
      if (fields.error) throw fields.error;
      if (rules.error) throw rules.error;
      if (sections.error) throw sections.error;
      const mapped = ((sections.data ?? []) as unknown as SectionRow[]).map((row, _index, rows) => mapSection(row, rows));
      return {
        baseId,
        baseName: base.data.name as string,
        identity,
        fields: withSections(((fields.data ?? []) as unknown as FieldRow[]).map(mapField), mapped),
        rules: ((rules.data ?? []) as unknown as RuleRow[]).map(mapRule),
        sections: mapped,
      };
    },
  };
}

async function deleteExcept(prefix: string, ids: readonly string[]): Promise<void> {
  const keep = new Set(ids.map((id) => `${prefix}${id}`));
  for (const key of await db.keysStartingWith(prefix)) if (!keep.has(key)) await db.removeItem(key);
}

const store: OfflineStore<Snapshot, EntryForm> = {
  saveBases: (bases) => db.setItem('bases', JSON.stringify(bases)),
  saveCopy: (baseId, snapshot, cachedAt) => db.setItem(`copy:${baseId}`, JSON.stringify({ cachedAt, snapshot })),
  saveForm: (baseId, form, cachedAt) => db.setItem(`form:${baseId}`, JSON.stringify({ cachedAt, form })),
  deleteCopiesExcept: (baseIds) => deleteExcept('copy:', baseIds),
  deleteFormsExcept: (baseIds) => deleteExcept('form:', baseIds),
};

// Les saisies en attente sont rangees par compte : un autre compte ne les voit ni ne les envoie.
const queuePrefix = async () => `queue:${(await db.getItem('user')) ?? ''}:`;

const queue: PatientQueue = {
  async list() {
    const entries: PendingPatient[] = [];
    for (const key of await db.keysStartingWith(await queuePrefix())) {
      const raw = await db.getItem(key);
      if (raw) entries.push(JSON.parse(raw) as PendingPatient);
    }
    return entries;
  },
  save: async (entry) => db.setItem(`${await queuePrefix()}${entry.operationId}`, JSON.stringify(entry)),
  remove: async (operationId) => db.removeItem(`${await queuePrefix()}${operationId}`),
};

export const pendingPatients = async () => (await queue.list()).sort((a, b) => a.createdAt - b.createdAt);

export const discardPatient = (operationId: string) => queue.remove(operationId);

async function send(entry: PendingPatient): Promise<void> {
  const { error } = await client().rpc('replay_patient_create', {
    p_operation_id: entry.operationId,
    p_base_id: entry.baseId,
    p_patient_code: entry.payload.code,
    p_full_name: entry.payload.fullName,
    p_date_of_birth: entry.payload.dateOfBirth,
    p_phone: entry.payload.phone,
    p_address: entry.payload.address,
    p_external_identifier: entry.payload.externalIdentifier,
    p_permanent_data: entry.payload.permanentData,
  });
  if (error) throw error;
}

let sending: Promise<number> = Promise.resolve(0);

/** Les envois se suivent, jamais en parallele. Sans reseau, les saisies restent en attente. */
export function sendPending(force?: string): Promise<number> {
  sending = sending.catch(() => 0).then(() => sendPendingPatients(queue, send, { force }));
  return sending;
}

/**
 * Garde la saisie (chiffree) AVANT tout envoi, puis tente de l'envoyer. `replaces` designe la
 * saisie refusee que celle-ci corrige.
 */
export async function addPatient(
  baseId: string,
  payload: Omit<NewPatientPayload, 'code'> & { code: string },
  inputs: Record<string, EntryInput>,
  replaces?: string,
): Promise<{ code: string; waiting: boolean }> {
  const operationId = Crypto.randomUUID();
  const code = payload.code.trim() || `H-${(await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256, `patient-code:${operationId}`,
  )).slice(0, 8).toUpperCase()}`;
  await queue.save({ operationId, baseId, createdAt: Date.now(), payload: { ...payload, code }, inputs });
  if (replaces) await queue.remove(replaces);
  await sendPending().catch(() => {});
  return { code, waiting: (await queue.list()).some((entry) => entry.operationId === operationId) };
}

export async function refresh(): Promise<BaseSummary[]> {
  const userId = await sessionUserId();
  // Les saisies partent d'abord, pour que les nombres et les copies les comptent.
  await sendPending();
  return refreshOfflineData(server(userId), store);
}

export async function localForm(baseId: string): Promise<EntryForm | null> {
  const raw = await db.getItem(`form:${baseId}`);
  if (!raw) return null;
  const stored = JSON.parse(raw) as { cachedAt: number; form: EntryForm };
  if (isCopyFresh(stored.cachedAt, Date.now())) return stored.form;
  await db.removeItem(`form:${baseId}`);
  return null;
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

/** Efface tout ce qui appartient a la session, sauf les saisies pas encore envoyees. */
async function forgetSession(): Promise<void> {
  await db.removeItem('user');
  await db.removeItem('bases');
  for (const prefix of ['copy:', 'form:', 'auth:']) await deleteExcept(prefix, []);
}

export async function signIn(identifier: string, password: string): Promise<void> {
  // Un autre compte ne doit rien retrouver du precedent.
  await forgetSession();
  const { data, error } = await client().auth.signInWithPassword({ email: authEmail(identifier), password });
  if (error) throw error;
  await db.setItem('user', data.user.id);
}

/** Session refusee par le serveur : les saisies restent, chiffrees, pour la prochaine connexion. */
export async function endSession(): Promise<void> {
  await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
  await forgetSession();
}

/** Quitter volontairement efface aussi les saisies de ce compte (l'ecran le dit avant). */
export async function signOut(): Promise<void> {
  await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
  await deleteExcept(await queuePrefix(), []);
  await forgetSession();
  // Plus rien a garder : la base chiffree et sa cle disparaissent.
  if ((await db.keysStartingWith('queue:')).length === 0) await db.wipe();
}
