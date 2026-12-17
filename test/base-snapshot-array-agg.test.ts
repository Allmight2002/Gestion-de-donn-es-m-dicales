// Téléchargement de la base (20261217050000) : `download_base_snapshot` construit ses tableaux
// avec `to_jsonb(array_agg(...))` au lieu de `jsonb_agg(...)` et calcule une seule fois les
// versions utilisées par les fiches. Vérifie que le résultat est identique, au texte près, à
// l'ancienne définition (prise telle quelle dans sa migration d'origine) sur des données
// variées : plusieurs versions, sections imbriquées et répétables, règles, fiches et
// rencontres supprimées, dates et heures de création égales, base vide, base sans version
// courante, et sous RLS pour un utilisateur qui voit la base et un autre qui ne la voit pas.
// Données fictives.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let bob: string;
const bases: string[] = [];
const versions: string[] = [];

function oldBody(): string {
  const text = readFileSync(
    new URL('../supabase/migrations/20261001101500_repeatable_group_labels.sql', import.meta.url), 'utf8');
  const header = 'create or replace function public.download_base_snapshot(';
  const start = text.indexOf(header);
  const end = text.indexOf('$$;', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end + 3).replace(header, 'create or replace function public.download_base_snapshot_old(');
}

function rng(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s >>> 8) % n;
  };
}

// Version écrite sans les contrôles d'édition (triggers suspendus) : seul le contenu lu par
// le téléchargement compte ici.
async function version(owner: string, number: number, seed: number, nFields: number, nSections: number, nRules: number) {
  const r = rng(seed);
  const templateId = (await db.admin.query(
    "insert into public.template(name, owner_user_id, is_global) values ('Telechargement fictif',$1,false) returning id",
    [owner])).rows[0].id as string;
  const id = (await db.admin.query(
    "insert into public.template_version(template_id, version_number, status, created_by) values ($1,$2,'draft',$3) returning id",
    [templateId, number, owner])).rows[0].id as string;
  await db.admin.query('begin');
  try {
    await db.admin.query('set local session_replication_role = replica');
    const sectionIds: string[] = [];
    for (let i = 0; i < nSections; i += 1) {
      const parent = i > 0 && r(3) === 0 ? sectionIds[r(i)] : null;
      sectionIds.push((await db.admin.query(
        `insert into public.template_section(template_version_id, section_key, label, display_order, parent_section_id,
                                             is_repeatable, add_label, item_label)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [id, `s${i}`, `Section ${i}`, r(4), parent, r(4) === 0, r(2) ? 'Ajouter' : null, r(2) ? 'Élément' : null],
      )).rows[0].id as string);
    }
    const types = ['text', 'integer', 'number', 'date', 'boolean'];
    for (let i = 0; i < nFields; i += 1) {
      await db.admin.query(
        `insert into public.template_field(template_version_id, field_key, label, description, scope, section, type,
                                           required, display_order, unit, min_value, max_value)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [id, `k${i}`, `Variable ${i}`, r(3) ? null : 'Aide « fictive »', r(3) === 0 ? 'encounter' : 'patient',
          nSections && r(4) ? `s${r(nSections)}` : null, types[r(types.length)], r(2) === 0, r(5),
          r(4) ? null : 'mg', r(4) ? null : r(10), r(4) ? null : 10 + r(10)]);
    }
    for (let i = 0; i < nRules; i += 1) {
      await db.admin.query(
        `insert into public.validation_rule(template_version_id, rule, message, severity) values ($1, $2, $3, $4)`,
        [id, JSON.stringify({ if: { field: `k${r(nFields)}`, operator: 'equals', value: 'oui' },
          then: { field: `k${r(nFields)}`, operator: 'visible' } }), `Règle ${i}`, r(2) ? 'block' : 'warn']);
    }
    await db.admin.query('commit');
  } catch (e) {
    await db.admin.query('rollback');
    throw e;
  }
  return id;
}

async function base(owner: string, current: string | null, seed: number, nPatients: number, maxEncounters: number,
  recordVersions: string[]) {
  const r = rng(seed);
  const id = (await db.admin.query(
    'insert into public.base(name, owner_user_id) values ($1, $2) returning id', [`Base fictive ${seed}`, owner],
  )).rows[0].id as string;
  await db.admin.query('begin');
  try {
    await db.admin.query('set local session_replication_role = replica');
    await db.admin.query('update public.base set current_template_version_id = $2 where id = $1', [id, current]);
    const values = ['"x"', 'null', '12', '3.5', 'true', '["a","b"]', '{"__missing__": "inconnu"}', '"é\\"t"'];
    const record = () => {
      const o: Record<string, unknown> = {};
      const n = r(8);
      for (let k = 0; k < n; k += 1) o[`k${r(30)}`] = JSON.parse(values[r(values.length)]);
      if (r(5) === 0) o.groupe = [{ k1: 'x' }, { k2: null }];
      return o;
    };
    for (let i = 0; i < nPatients; i += 1) {
      const patient = (await db.admin.query(
        `insert into public.patient(base_id, patient_code, template_version_id, data, deleted_at, created_at)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [id, `T${seed}-${i}`, recordVersions[r(recordVersions.length)], JSON.stringify(record()),
          r(6) === 0 ? '2026-12-01' : null, `2026-11-0${1 + r(3)}T08:00:00Z`])).rows[0].id as string;
      const nEnc = r(maxEncounters + 1);
      for (let j = 0; j < nEnc; j += 1) {
        await db.admin.query(
          `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data,
                                        deleted_at, group_section_key, age_value, age_unit)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [patient, recordVersions[r(recordVersions.length)], r(2) ? 'consultation' : 'autre',
            `2026-09-0${1 + r(3)}`, JSON.stringify(record()), r(6) === 0 ? '2026-12-01' : null,
            r(3) === 0 ? `s${r(4)}` : null, r(2) ? 30 + r(40) : null, r(2) ? 'years' : null]);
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
  bob = (await db.admin.query("select id from auth.users where email='bob@demo.test'")).rows[0].id as string;
  const sizes: [number, number, number][] = [[40, 8, 6], [25, 0, 0], [60, 12, 15], [5, 3, 1]];
  for (const [i, [f, s, n]] of sizes.entries()) versions.push(await version(alice, i + 1, 700 + i, f, s, n));
  bases.push(await base(alice, versions[0], 801, 120, 3, [versions[0], versions[1], versions[2]]));
  bases.push(await base(alice, null, 802, 0, 0, [versions[0]]));
  bases.push(await base(alice, versions[3], 803, 0, 0, [versions[3]]));
  bases.push(await base(alice, versions[2], 804, 40, 2, [versions[2]]));
  bases.push(await base(bob, versions[3], 805, 30, 2, [versions[3], versions[0]]));
  // Versions vues seulement par une rencontre supprimée, ou par la rencontre vivante d'une
  // fiche supprimée : elles ne font pas partie du téléchargement.
  await db.admin.query('begin');
  await db.admin.query('set local session_replication_role = replica');
  const kept = (await db.admin.query(
    `insert into public.patient(base_id, patient_code, template_version_id, data) values ($1, 'T-garde', $2, '{}') returning id`,
    [bases[3], versions[2]])).rows[0].id as string;
  await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data, deleted_at)
     values ($1, $2, 'consultation', '2026-09-01', '{}', '2026-12-01')`, [kept, versions[1]]);
  const gone = (await db.admin.query(
    `insert into public.patient(base_id, patient_code, template_version_id, data, deleted_at)
     values ($1, 'T-supprimee', $2, '{}', '2026-12-01') returning id`, [bases[3], versions[3]])).rows[0].id as string;
  await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data)
     values ($1, $2, 'consultation', '2026-09-01', '{}')`, [gone, versions[0]]);
  await db.admin.query('commit');
  await db.admin.query(oldBody());
  await db.admin.query('grant execute on function public.download_base_snapshot_old(uuid) to authenticated');
}, 300_000);

afterAll(async () => { await db?.stop(); });

const both = 'select public.download_base_snapshot($1)::text now, public.download_base_snapshot_old($1)::text before';

describe('download_base_snapshot : même contenu que l\'ancienne définition', () => {
  test('pour chaque base, y compris vide ou sans version courante, et pour une base inconnue', async () => {
    const all = (await db.admin.query('select id from public.base')).rows.map((x) => x.id as string);
    expect(all.length).toBeGreaterThan(bases.length);
    for (const b of [...all, '00000000-0000-0000-0000-000000000000']) {
      const { now, before } = (await db.admin.query(both, [b])).rows[0];
      expect(now, b).toBe(before);
    }
  });

  test('appelée par un utilisateur sous RLS, rend le même contenu que l\'ancienne', async () => {
    for (const user of [alice, bob]) {
      for (const b of bases) {
        const { now, before } = (await db.asUser(user, (c) => c.query(both, [b]))).rows[0];
        expect(now, `${user} ${b}`).toBe(before);
      }
    }
  });

  test('le jeu couvre plusieurs versions, des rencontres et des tableaux vides', async () => {
    const s = (await db.admin.query('select public.download_base_snapshot($1) s', [bases[0]])).rows[0].s;
    expect(s.patients.length).toBeGreaterThan(80);
    expect(s.patients.filter((p: { encounters: unknown[] }) => p.encounters.length > 0).length).toBeGreaterThan(20);
    expect(s.patients.filter((p: { encounters: unknown[] }) => p.encounters.length === 0).length).toBeGreaterThan(5);
    expect(Object.keys(s.fieldsByVersion).length).toBe(3);
    expect(Object.keys(s.sectionsByVersion).length).toBe(2);
    expect(Object.keys(s.rulesByVersion).length).toBe(2);
    expect(s.sectionsByVersion[versions[0]].some((x: { parentSectionKey: string | null }) => x.parentSectionKey)).toBe(true);
    const only = (await db.admin.query('select public.download_base_snapshot($1) s', [bases[3]])).rows[0].s;
    expect(Object.keys(only.fieldsByVersion)).toEqual([versions[2]]);
    const empty = (await db.admin.query('select public.download_base_snapshot($1) s', [bases[1]])).rows[0].s;
    expect(empty.patients).toEqual([]);
    expect(empty.fields).toEqual([]);
    // Bob ne voit pas la base d'Alice : rien ne fuit, comme avant.
    const hidden = (await db.asUser(bob, (c) => c.query('select public.download_base_snapshot($1) s', [bases[0]]))).rows[0].s;
    expect(hidden.patients).toEqual([]);
  });
});
