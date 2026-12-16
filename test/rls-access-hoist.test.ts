// Lecture des dossiers et rencontres sous RLS : le controle d'acces est evalue une fois par
// requete (`accessible_base_ids`) et non plus ligne par ligne, sans changer qui voit quoi.
// Donnees entierement fictives.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

const ALICE = '22222222-2222-2222-2222-222222222222';
const SEED_BASE = '20000000-0000-0000-0000-000000000001';
const VERSION = '10000000-0000-0000-0000-0000000000a1';

let db: TestDb;
let users: string[];
let deletedBase: string;
let revokedBase: string;
let expiredBase: string;
let otherBase: string;

const uid = async (email: string) =>
  (await db.admin.query('select id from auth.users where email = $1', [email])).rows[0].id as string;

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  users = (await db.admin.query('select id from auth.users order by email')).rows.map((r) => r.id as string);
  const bob = await uid('bob@demo.test');
  const newBase = async (name: string, owner: string) => (await db.admin.query(
    'insert into public.base(name, owner_user_id, current_template_version_id) values ($1,$2,$3) returning id',
    [name, owner, VERSION])).rows[0].id as string;

  // Cas limites de la regle d'acces : base supprimee, acces revoque, acces expire, base d'autrui.
  deletedBase = await newBase('Supprimee', ALICE);
  await db.admin.query('update public.base set deleted_at = now() where id = $1', [deletedBase]);
  revokedBase = await newBase('Revoquee', bob);
  expiredBase = await newBase('Expiree', bob);
  otherBase = await newBase('Autrui', bob);
  await db.admin.query(
    `insert into public.base_access(base_id, user_id, access_role, granted_by, revoked_at, expires_at)
     values ($1,$3,'viewer',$4, now(), null), ($2,$3,'viewer',$4, null, now() - interval '1 day')`,
    [revokedBase, expiredBase, ALICE, bob]);

  // Un dossier par base, avec une rencontre ; un dossier supprime logiquement garde la sienne.
  for (const base of [SEED_BASE, deletedBase, revokedBase, expiredBase, otherBase]) {
    const patient = (await db.admin.query(
      `insert into public.patient(base_id, patient_code, template_version_id, data)
       values ($1, $3, $2, '{}'::jsonb) returning id`, [base, VERSION, `HOIST-${base.slice(0, 8)}`])).rows[0].id as string;
    await db.admin.query(
      `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data)
       values ($1,$2,'consultation','2026-01-01','{}'::jsonb)`, [patient, VERSION]);
  }
  const softDeleted = (await db.admin.query(
    `insert into public.patient(base_id, patient_code, template_version_id, data)
     values ($1,'HOIST-SUPPR',$2,'{}'::jsonb) returning id`, [SEED_BASE, VERSION])).rows[0].id as string;
  await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data)
     values ($1,$2,'consultation','2026-01-02','{}'::jsonb)`, [softDeleted, VERSION]);
  await db.admin.query('update public.patient set deleted_at = now() where id = $1', [softDeleted]);
}, 180_000);

afterAll(async () => { await db?.stop(); });

describe('RLS dossiers et rencontres : controle d acces evalue une fois par requete', () => {
  test('accessible_base_ids renvoie exactement les bases ou has_base_access est vrai, pour chaque compte', async () => {
    const allBases = (await db.admin.query('select id from public.base order by id')).rows.map((r) => r.id as string);
    for (const user of users) {
      const { hoisted, perBase } = await db.asUser(user, async (c) => ({
        hoisted: (await c.query('select x from public.accessible_base_ids() x order by 1')).rows.map((r) => r.x as string),
        perBase: (await c.query('select x from unnest($1::uuid[]) x where public.has_base_access(x) order by 1', [allBases]))
          .rows.map((r) => r.x as string),
      }));
      expect(hoisted, user).toEqual(perBase);
    }
  });

  test('chaque compte voit les memes dossiers et rencontres que la regle ligne par ligne', async () => {
    // Toutes les lignes, lues sans RLS, avec la base qu'evaluait l'ancienne expression.
    const patients = (await db.admin.query(
      'select id, base_id, deleted_at is not null as deleted from public.patient')).rows;
    const encounters = (await db.admin.query(
      `select e.id, public.base_of_patient(e.patient_id) as base_id, e.deleted_at is not null as deleted
         from public.encounter e`)).rows;
    const expectedAs = async (c: import('pg').Client, rows: Array<Record<string, unknown>>) => (await c.query(
      `select r.id from jsonb_to_recordset($1::jsonb) as r(id uuid, base_id uuid, deleted boolean)
        where public.has_base_access(r.base_id) and not r.deleted order by 1`,
      [JSON.stringify(rows)])).rows.map((r) => r.id as string);
    let visibleSomewhere = 0;
    for (const user of users) {
      const seen = await db.asUser(user, async (c) => ({
        patients: (await c.query('select id from public.patient order by id')).rows.map((r) => r.id as string),
        encounters: (await c.query('select id from public.encounter order by id')).rows.map((r) => r.id as string),
        expectedPatients: await expectedAs(c, patients),
        expectedEncounters: await expectedAs(c, encounters),
      }));
      expect(seen.patients, user).toEqual(seen.expectedPatients);
      expect(seen.encounters, user).toEqual(seen.expectedEncounters);
      visibleSomewhere += seen.patients.length;
    }
    // La fixture exerce bien des comptes qui voient des lignes et d'autres qui n'en voient pas.
    expect(visibleSomewhere).toBeGreaterThan(0);
    const aliceSees = await db.asUser(ALICE, async (c) =>
      (await c.query('select base_id from public.patient')).rows.map((r) => r.base_id as string));
    expect(aliceSees).toContain(SEED_BASE);
    for (const hidden of [deletedBase, revokedBase, expiredBase, otherBase]) expect(aliceSees).not.toContain(hidden);
  });

  test('le plan ne rappelle plus has_base_access pour chaque ligne', async () => {
    const plan = async (sql: string, params: unknown[]) => (await db.asUser(ALICE, (c) =>
      c.query(`explain (verbose, format text) ${sql}`, params))).rows.map((r) => r['QUERY PLAN'] as string).join('\n');
    const patientPlan = await plan(
      'select count(*) from public.patient where base_id = $1 and deleted_at is null', [SEED_BASE]);
    const encounterPlan = await plan('select count(*) from public.encounter where deleted_at is null', []);
    for (const text of [patientPlan, encounterPlan]) {
      expect(text).toMatch(/hashed SubPlan/);
      expect(text).toContain('accessible_base_ids()');
      expect(text).not.toMatch(/has_base_access\(/);
    }
  });
});
