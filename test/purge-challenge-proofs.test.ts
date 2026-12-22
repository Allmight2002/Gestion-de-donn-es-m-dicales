// E7, critere 16 : la suppression definitive exige le code a cinq caracteres, cote serveur.
// Changement de base, droits retires, base restauree entre-temps, code perime et appel direct
// de la preparation sans code. PostgreSQL embarque et donnees fictives uniquement.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Client } from 'pg';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let aliceId: string;
let bobId: string;
let templateVersionId: string;

const rowsAs = (uid: string, sql: string, params: unknown[] = []) =>
  db.asUser(uid, async (c: Client) => (await c.query(sql, params)).rows);

type Challenge = { challengeId: string; code: string; baseId: string };

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  const ids = new Map<string, string>(
    (await db.admin.query('select email,id from auth.users')).rows.map((row) => [row.email, row.id]),
  );
  aliceId = ids.get('alice@demo.test')!;
  bobId = ids.get('bob@demo.test')!;
  templateVersionId = (await db.admin.query("select id from public.template_version where status='published' limit 1")).rows[0].id;
}, 180_000);

afterAll(async () => { await db?.stop(); });

async function deletedBase(name: string, owner = aliceId): Promise<string> {
  const id = (await db.admin.query(
    'insert into public.base(name, owner_user_id, current_template_version_id) values($1,$2,$3) returning id',
    [name, owner, templateVersionId],
  )).rows[0].id as string;
  await rowsAs(owner, "select public.soft_delete_base($1,'E7 critere 16 fictif')", [id]);
  return id;
}

async function issue(baseId: string, uid = aliceId): Promise<Challenge> {
  return (await rowsAs(uid, 'select public.issue_base_purge_challenge($1,$2) as result', [baseId, randomUUID()]))[0].result;
}

const confirm = (baseId: string, challenge: Challenge, code = challenge.code, uid = aliceId) =>
  rowsAs(uid, 'select public.confirm_base_purge_challenge($1,$2,$3,$4) as result', [baseId, challenge.challengeId, code, randomUUID()]);

const prepare = async (baseId: string, uid = aliceId, operationId = randomUUID()) =>
  (await rowsAs(uid, 'select * from public.prepare_base_purge($1,$2)', [baseId, operationId]))[0];

async function untouched(baseId: string) {
  const base = (await db.admin.query('select purge_status, deleted_at from public.base where id=$1', [baseId])).rows[0];
  expect(base).toMatchObject({ purge_status: 'none' });
  expect(base.deleted_at).not.toBeNull();
  expect((await db.admin.query('select 1 from public.base_purge_operation where base_reference_id=$1', [baseId])).rows).toHaveLength(0);
}

const consumed = async (challengeId: string) =>
  (await db.admin.query('select consumed_at from public.base_purge_challenge where challenge_id=$1', [challengeId])).rows[0].consumed_at;

describe('E7 critere 16 — le serveur exige le code avant une purge', () => {
  test('sans code confirme, la preparation refuse et n ecrit rien ; la fonction interne est fermee aux clients', async () => {
    const baseId = await deletedBase('E7 sans code');
    expect(await prepare(baseId)).toMatchObject({ status: 'rejected', code: 'PURGE_CONFIRMATION_REQUIRED', base_id: baseId });
    await untouched(baseId);

    // Un challenge seulement emis (code non recopie) ne suffit pas non plus.
    await issue(baseId);
    expect((await prepare(baseId)).code).toBe('PURGE_CONFIRMATION_REQUIRED');
    await untouched(baseId);

    const privileges = (await db.admin.query(`select
      has_function_privilege('authenticated','public.prepare_base_purge_after_confirmation(uuid,uuid)','execute') as inner_auth,
      has_function_privilege('anon','public.prepare_base_purge_after_confirmation(uuid,uuid)','execute') as inner_anon,
      has_function_privilege('authenticated','public.prepare_base_purge(uuid,uuid)','execute') as outer_auth,
      has_function_privilege('anon','public.prepare_base_purge(uuid,uuid)','execute') as outer_anon`)).rows[0];
    expect(privileges).toEqual({ inner_auth: false, inner_anon: false, outer_auth: true, outer_anon: false });
    await expect(rowsAs(aliceId, 'select * from public.prepare_base_purge_after_confirmation($1,$2)', [baseId, randomUUID()]))
      .rejects.toThrow('permission denied');
    await untouched(baseId);
  });

  test('avec le code recopie, la purge se prepare ; sa reprise ne redemande pas de code', async () => {
    const baseId = await deletedBase('E7 avec code');
    const challenge = await issue(baseId);
    await confirm(baseId, challenge, challenge.code.toLowerCase());
    const operationId = randomUUID();
    expect(await prepare(baseId, aliceId, operationId)).toMatchObject({ status: 'ready', code: 'PURGE_PREPARED' });
    // Reprise apres une reponse perdue, meme bien apres l expiration du code.
    await db.admin.query("update public.base_purge_challenge set consumed_at = consumed_at - interval '1 hour' where base_id=$1", [baseId]);
    expect(await prepare(baseId, aliceId, operationId)).toMatchObject({ status: 'pending', code: 'PURGE_IN_PROGRESS', operation_id: operationId });
  });

  test('changement de base : le code d une base ne vaut ni pour le challenge ni pour la purge d une autre', async () => {
    const baseA = await deletedBase('E7 base A');
    const baseB = await deletedBase('E7 base B');
    const challengeA = await issue(baseA);
    const challengeB = await issue(baseB);

    // Le code affiche pour A, recopie dans le dialogue de B.
    if (challengeA.code !== challengeB.code) {
      await expect(confirm(baseB, challengeB, challengeA.code)).rejects.toThrow('PURGE_CHALLENGE_MISMATCH');
    }
    // Le challenge de A presente pour B.
    await expect(confirm(baseB, challengeA)).rejects.toThrow('PURGE_CHALLENGE_MISMATCH');
    expect(await consumed(challengeA.challengeId)).toBeNull();
    expect(await consumed(challengeB.challengeId)).toBeNull();

    // A confirmee : B reste protegee.
    await confirm(baseA, challengeA);
    expect((await prepare(baseB)).code).toBe('PURGE_CONFIRMATION_REQUIRED');
    await untouched(baseB);
    expect((await prepare(baseA)).code).toBe('PURGE_PREPARED');
  });

  test('droits retires apres l affichage du code : refus, rien de consomme ; droits rendus : le meme code fonctionne', async () => {
    const baseId = await deletedBase('E7 droits retires');
    const challenge = await issue(baseId);
    await db.admin.query("update public.profiles set global_role='curateur' where id=$1", [aliceId]);
    try {
      await expect(confirm(baseId, challenge)).rejects.toThrow('PURGE_CHALLENGE_FORBIDDEN');
      expect(await consumed(challenge.challengeId)).toBeNull();
      expect((await prepare(baseId)).code).toBe('PURGE_CONFIRMATION_REQUIRED');
      await untouched(baseId);
    } finally {
      await db.admin.query("update public.profiles set global_role='medecin' where id=$1", [aliceId]);
    }
    await confirm(baseId, challenge);
    expect((await prepare(baseId)).code).toBe('PURGE_PREPARED');
  });

  test('un autre compte ne peut ni confirmer ni profiter du code du proprietaire', async () => {
    const baseId = await deletedBase('E7 autre compte');
    const challenge = await issue(baseId);
    await expect(confirm(baseId, challenge, challenge.code, bobId)).rejects.toThrow(/PURGE_CHALLENGE_FORBIDDEN|PURGE_CHALLENGE_MISMATCH/);
    expect(await consumed(challenge.challengeId)).toBeNull();
    await confirm(baseId, challenge);
    expect((await prepare(baseId, bobId)).code).toBe('OWNER_REQUIRED');
    await untouched(baseId);
  });

  test('base restauree entre l affichage du code et sa recopie : refus, challenge intact', async () => {
    const baseId = await deletedBase('E7 restauree');
    const challenge = await issue(baseId);
    await rowsAs(aliceId, 'select public.restore_deleted_base($1)', [baseId]);
    await expect(confirm(baseId, challenge)).rejects.toThrow('BASE_ACTIVE');
    expect(await consumed(challenge.challengeId)).toBeNull();
    expect((await prepare(baseId)).code).toBe('BASE_ACTIVE');
  });

  test('un code confirme il y a plus de dix minutes ne lance plus de nouvelle purge', async () => {
    const baseId = await deletedBase('E7 code perime');
    const challenge = await issue(baseId);
    await confirm(baseId, challenge);
    await db.admin.query("update public.base_purge_challenge set consumed_at = clock_timestamp() - interval '11 minutes' where challenge_id=$1", [challenge.challengeId]);
    expect((await prepare(baseId)).code).toBe('PURGE_CONFIRMATION_REQUIRED');
    await untouched(baseId);
  });
});
