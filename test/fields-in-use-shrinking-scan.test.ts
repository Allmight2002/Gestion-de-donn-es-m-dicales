// Éditeur de formulaire (20261217040000) : `template_version_fields_in_use` part des clés des
// variables et les retire au fil des dossiers lus, au lieu d'énumérer toutes les clés de
// toutes les fiches. Vérifie que les variables rendues sont exactement celles de l'ancienne
// définition (prise telle quelle dans sa migration d'origine) sur des données variées :
// clés dans la mauvaise portée, dossiers supprimés, autres versions, valeurs nulles ou
// codées manquantes, variables jamais saisies, version sans dossier. Données fictives.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let baseId: string;
const versions: string[] = [];

function oldBody(): string {
  const text = readFileSync(
    new URL('../supabase/migrations/20260920170000_template_editor_in_use_scan.sql', import.meta.url), 'utf8');
  const header = 'create or replace function public.template_version_fields_in_use(';
  const start = text.indexOf(header);
  const end = text.indexOf('$$;', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end + 3).replace(header, 'create or replace function public.template_version_fields_in_use_old(');
}

function rng(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

// Version et dossiers écrits sans les contrôles d'édition (triggers suspendus) : seule la
// présence des clés compte ici.
async function version(number: number, seed: number, nFields: number, nPatients: number, nEncounters: number) {
  const r = rng(seed);
  const templateId = (await db.admin.query(
    "insert into public.template(name, owner_user_id, is_global) values ('Utilisees fictif',$1,false) returning id",
    [alice])).rows[0].id as string;
  const id = (await db.admin.query(
    "insert into public.template_version(template_id, version_number, status, created_by) values ($1,$2,'draft',$3) returning id",
    [templateId, number, alice])).rows[0].id as string;
  await db.admin.query('begin');
  try {
    await db.admin.query('set local session_replication_role = replica');
    // Les fiches et les rencontres portent les mêmes clés : seule la portée de la variable
    // dit où sa clé compte.
    const fields = Array.from({ length: nFields }, (_, i) => ({
      key: `k${i}`, scope: i % 3 === 0 ? 'encounter' : 'patient', o: i,
    }));
    await db.admin.query(
      `insert into public.template_field(template_version_id, field_key, label, scope, type, required, display_order)
       select $1, f.key, 'Libelle', f.scope, 'text', false, f.o from jsonb_to_recordset($2::jsonb) f(key text, scope text, o int)`,
      [id, JSON.stringify(fields)]);
    // Valeurs : texte, nulle, code manquant ; quelques clés étrangères au formulaire.
    const values = ['"x"', 'null', '{"__missing__": "inconnu"}', '[]', '""'];
    const record = () => {
      const o: Record<string, unknown> = {};
      const n = r(6);
      for (let k = 0; k < n; k += 1) o[`k${r(nFields)}`] = JSON.parse(values[r(values.length)]);
      if (r(4) === 0) o.hors_formulaire = 'y';
      return o;
    };
    for (let i = 0; i < nPatients; i += 1) {
      const patient = (await db.admin.query(
        `insert into public.patient(base_id, patient_code, template_version_id, data, deleted_at)
         values ($1, $2, $3, $4, $5) returning id`,
        [baseId, `U${number}-${i}`, r(8) === 0 ? versions[0] ?? id : id, JSON.stringify(record()),
         r(5) === 0 ? '2026-12-01' : null])).rows[0].id as string;
      for (let j = 0; j < nEncounters; j += 1) {
        await db.admin.query(
          `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data, deleted_at)
           values ($1, $2, 'consultation', '2026-09-01', $3, $4)`,
          [patient, r(8) === 0 ? versions[0] ?? id : id, JSON.stringify(record()), r(5) === 0 ? '2026-12-01' : null]);
      }
    }
    await db.admin.query('commit');
  } catch (e) {
    await db.admin.query('rollback');
    throw e;
  }
  return id;
}

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  alice = (await db.admin.query("select id from auth.users where email='alice@demo.test'")).rows[0].id as string;
  baseId = (await db.admin.query(
    "insert into public.base(name, owner_user_id) values ('Utilisees fictive', $1) returning id", [alice])).rows[0].id as string;
  const sizes: [number, number, number][] = [[30, 40, 2], [12, 0, 0], [60, 5, 1], [8, 60, 3], [100, 25, 2], [20, 3, 0]];
  for (const [i, [f, p, e]] of sizes.entries()) versions.push(await version(i + 1, 500 + i, f, p, e));
  await db.admin.query(oldBody());
}, 300_000);

afterAll(async () => { await db?.stop(); });

const sorted = (sfx: string) =>
  `select coalesce(array_agg(x order by x), '{}') a from public.template_version_fields_in_use${sfx}($1) x`;

describe('template_version_fields_in_use : mêmes variables que l\'ancienne définition', () => {
  test('sur chaque version, y compris sans dossier et sur une version inconnue', async () => {
    let used = 0;
    let unused = 0;
    for (const v of [...versions, '00000000-0000-0000-0000-000000000000']) {
      const now = (await db.admin.query(sorted(''), [v])).rows[0].a as string[];
      const before = (await db.admin.query(sorted('_old'), [v])).rows[0].a as string[];
      expect(now, v).toEqual(before);
      const total = Number((await db.admin.query(
        'select count(*) n from public.template_field where template_version_id = $1', [v])).rows[0].n);
      used += now.length;
      unused += total - now.length;
    }
    // Le jeu couvre des variables saisies et des variables jamais saisies.
    expect(used).toBeGreaterThan(20);
    expect(unused).toBeGreaterThan(20);
  });

  test('appelée par un utilisateur, rend le même résultat', async () => {
    for (const v of versions) {
      const now = (await db.asUser(alice, (c) => c.query(sorted(''), [v]))).rows[0].a;
      const before = (await db.admin.query(sorted('_old'), [v])).rows[0].a;
      expect(now, v).toEqual(before);
    }
  });

  test('une clé saisie dans l\'autre portée, ou seulement dans un dossier supprimé, ne compte pas', async () => {
    const v = versions[0];
    await db.admin.query('begin');
    try {
      await db.admin.query('set local session_replication_role = replica');
      const field = (await db.admin.query(
        `insert into public.template_field(template_version_id, field_key, label, scope, type, required, display_order)
         values ($1, 'seule_rencontre', 'Libelle', 'encounter', 'text', false, 999) returning id`, [v])).rows[0].id as string;
      await db.admin.query(
        `insert into public.patient(base_id, patient_code, template_version_id, data) values ($1, 'U-portee', $2, '{"seule_rencontre": "x"}')`,
        [baseId, v]);
      const patient = (await db.admin.query(
        `insert into public.patient(base_id, patient_code, template_version_id, data) values ($1, 'U-supprime', $2, '{}') returning id`,
        [baseId, v])).rows[0].id as string;
      await db.admin.query(
        `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data, deleted_at)
         values ($1, $2, 'consultation', '2026-09-01', '{"seule_rencontre": "x"}', '2026-12-01')`, [patient, v]);
      const ids = (await db.admin.query('select array_agg(x) a from public.template_version_fields_in_use($1) x', [v])).rows[0].a ?? [];
      expect(ids).not.toContain(field);
      await db.admin.query(
        `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data)
         values ($1, $2, 'consultation', '2026-09-02', '{"seule_rencontre": null}')`, [patient, v]);
      const after = (await db.admin.query('select array_agg(x) a from public.template_version_fields_in_use($1) x', [v])).rows[0].a;
      expect(after).toContain(field);
    } finally {
      await db.admin.query('rollback');
    }
  });
});
