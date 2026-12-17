// Import et enregistrement d'une fiche (20261217020000) : `visibility_hidden_fields` calcule
// les cibles de toutes ses règles en une requête, `assert_block_hidden_values` s'arrête
// quand aucune valeur n'est masquée, `form_record_assert_no_changed_hidden_values` s'arrête
// quand aucune valeur n'est réécrite, et `form_record_assert_known_data` cherche la première
// clé fautive en une requête. Vérifie que chaque fonction rend exactement le résultat, ou
// l'erreur, de son ancienne définition (prise telle quelle dans sa migration d'origine), sur
// des données variées, qu'un import complet donne le même compte rendu et les mêmes fiches,
// et que les appels répétés ont disparu. Données entièrement fictives.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let v1: string;
let v2: string;
let baseId: string;

const OLD = [
  { file: '20260905160000_block_visibility.sql', name: 'visibility_hidden_fields' },
  { file: '20260905160000_block_visibility.sql', name: 'assert_block_hidden_values' },
  { file: '20260916140000_form_compatible_records.sql', name: 'form_record_assert_known_data' },
  { file: '20260916140000_form_compatible_records.sql', name: 'form_record_assert_no_changed_hidden_values' },
];

// Ancienne définition, prise telle quelle dans sa migration d'origine. Avec `suffix`, elle
// est renommée et appelle l'ancienne `visibility_hidden_fields` renommée de même.
function oldBody(file: string, name: string, suffix: string): string {
  const text = readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
  const header = `create or replace function public.${name}(`;
  const start = text.indexOf(header);
  const end = text.indexOf('$$;', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end + 3)
    .replace(header, `create or replace function public.${name}${suffix}(`)
    .replace(/public\.visibility_hidden_fields\(/g, `public.visibility_hidden_fields${suffix}(`);
}

const show = (driver: string, operator: string, value: unknown, target: Record<string, string>) => ({
  if: { field: driver, operator, value },
  then: { ...target, operator: 'visible' },
});

type FieldSpec = { key: string; scope: string; section: string };

async function publishVersion(templateId: string, number: number, fields: FieldSpec[], rules: unknown[]) {
  const version = (await db.admin.query(
    "insert into public.template_version(template_id, version_number, status, created_by) values ($1,$2,'draft',$3) returning id",
    [templateId, number, alice])).rows[0].id as string;
  await db.admin.query(
    `insert into public.template_section(template_version_id, section_key, label, display_order, is_repeatable)
     values ($1,'p0','Fiche',0,false), ($1,'p1','Bloc',1,false), ($1,'e0','Visite',2,false),
            ($1,'e1','Bloc visite',3,false), ($1,'g0','Groupe',4,true)`, [version]);
  // Sous-blocs : p1c et e1c suivent leur bloc ; e1r, répétable, n'en fait pas partie.
  await db.admin.query(
    `insert into public.template_section(template_version_id, section_key, label, display_order, is_repeatable, parent_section_id)
     select $1, x.k, 'Sous-bloc', x.o, x.r, s.id
       from public.template_section s
       join (values ('p1', 'p1c', 0, false), ('e1', 'e1c', 0, false), ('e1', 'e1r', 1, true)) x(parent, k, o, r)
         on s.section_key = x.parent
      where s.template_version_id = $1`,
    [version]);
  await db.admin.query(
    `insert into public.template_field(template_version_id, field_key, label, scope, section, type, required, display_order)
     select $1, f.key, 'Libelle ' || f.key, f.scope, f.section, 'text', false, f.ord
       from jsonb_to_recordset($2::jsonb) as f(key text, section text, scope text, ord integer)`,
    [version, JSON.stringify(fields.map((f, ord) => ({ ...f, ord })))]);
  await db.admin.query(
    `insert into public.validation_rule(template_version_id, rule, message, severity)
     select $1, r.r, 'Regle fictive', 'block' from jsonb_array_elements($2::jsonb) with ordinality as r(r, o) order by r.o`,
    [version, JSON.stringify(rules)]);
  await db.asUser(alice, (c) => c.query('select public.publish_template_version($1)', [version]));
  return version;
}

const FIELDS: FieldSpec[] = [
  { key: 'pa', scope: 'patient', section: 'p0' },
  { key: 'pb', scope: 'patient', section: 'p0' },
  { key: 'pc', scope: 'patient', section: 'p1' },
  { key: 'pd', scope: 'patient', section: 'p1c' },
  { key: 'pe', scope: 'patient', section: 'p0' },
  { key: 'ea', scope: 'encounter', section: 'e0' },
  { key: 'eb', scope: 'encounter', section: 'e0' },
  { key: 'ec', scope: 'encounter', section: 'e1' },
  { key: 'ed', scope: 'encounter', section: 'e0' },
  { key: 'ee', scope: 'encounter', section: 'e1c' },
  { key: 'er', scope: 'encounter', section: 'e1r' },
  { key: 'gv', scope: 'encounter', section: 'g0' },
];
// Chaîne pa → pb → bloc p1 (avec pd) → pe, écrite à l'envers pour exiger plusieurs passes.
const RULES = [
  show('pd', 'equals', 'x', { field: 'pe' }),
  show('pb', 'not_equals', 'non', { section: 'p1' }),
  show('pa', 'in', ['oui', 'peut-etre'], { field: 'pb' }),
  // Chaîne ea → bloc e1 (ec) → ed → eb, écrite à l'envers elle aussi.
  show('ed', 'equals', 'oui', { field: 'eb' }),
  show('ec', 'equals', 'c', { field: 'ed' }),
  show('ea', 'equals', 'oui', { section: 'e1' }),
];

// Combinaisons de valeurs : absente, nulle, ou chacune des valeurs utiles.
const PATIENT_DATA = `
  select jsonb_strip_nulls(jsonb_build_object('pa', pa, 'pb', pb, 'pd', pd))
         || case when pa is null then '{"pa": null}'::jsonb else '{}'::jsonb end
         || coalesce(extra, '{}'::jsonb) as d
    from unnest(array['"oui"', '"non"', '"peut-etre"', null]::jsonb[]) pa,
         unnest(array['"oui"', '"non"', null]::jsonb[]) pb,
         unnest(array['"x"', '"y"', null]::jsonb[]) pd,
         unnest(array[null, '{"pc": "c"}', '{"pe": "e"}', '{"pc": null, "pe": {"__missing__": "inconnu"}}']::jsonb[]) extra`;
const ENCOUNTER_DATA = `
  select jsonb_strip_nulls(jsonb_build_object('ea', ea, 'eb', eb, 'ed', ed)) || coalesce(extra, '{}'::jsonb) as d
    from unnest(array['"oui"', '"non"', null]::jsonb[]) ea,
         unnest(array['"oui"', '"non"', null]::jsonb[]) eb,
         unnest(array['"oui"', null]::jsonb[]) ed,
         unnest(array[null, '{"ec": "c"}', '{"ec": "d"}', '{"ee": "e"}', '{"er": "r"}', '{"gv": "g"}']::jsonb[]) extra`;

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  alice = (await db.admin.query("select id from auth.users where email='alice@demo.test'")).rows[0].id as string;
  const templateId = (await db.admin.query(
    "insert into public.template(name, owner_user_id, is_global) values ('Import controles',$1,false) returning id",
    [alice])).rows[0].id as string;
  // V1 porte sx côté patient ; V2 la déplace côté visite et ajoute pz.
  v1 = await publishVersion(templateId, 1, [...FIELDS, { key: 'sx', scope: 'patient', section: 'p0' }], RULES);
  v2 = await publishVersion(templateId, 2,
    [...FIELDS, { key: 'sx', scope: 'encounter', section: 'e0' }, { key: 'pz', scope: 'patient', section: 'p0' }],
    [...RULES, show('pa', 'equals', 'non', { field: 'pz' })]);
  baseId = (await db.admin.query(
    "insert into public.base(name, owner_user_id, current_template_version_id) values ('Import controles',$1,$2) returning id",
    [alice, v2])).rows[0].id as string;

  for (const { file, name } of OLD) await db.admin.query(oldBody(file, name, '_old'));
  // Résultat d'un appel : 'ok', ou l'erreur complète (état, message, détail, indice).
  await db.admin.query(`
    create function public.zz_outcome(p_sql text) returns text language plpgsql as $f$
    declare v_detail text; v_hint text;
    begin
      execute p_sql;
      return 'ok';
    exception when others then
      get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
      return sqlstate || ' | ' || sqlerrm || ' | ' || coalesce(v_detail, '') || ' | ' || coalesce(v_hint, '');
    end $f$`);
}, 300_000);

afterAll(async () => { await db?.stop(); });

describe('contrôles des variables masquées à l’écriture', () => {
  test('visibility_hidden_fields : mêmes variables masquées, dans le même ordre', async () => {
    const r = (await db.admin.query(`
      with data as (${PATIENT_DATA} union all ${ENCOUNTER_DATA} union all select '{}'::jsonb union all select null),
           calls as (
             select v, d, public.visibility_hidden_fields(v, d) as now_result, public.visibility_hidden_fields_old(v, d) as old_result
               from data, unnest(array[$1::uuid, $2::uuid, null]) v)
      select count(*)::int as n,
             count(*) filter (where now_result is distinct from old_result)::int as diff,
             count(distinct old_result)::int as distinct_results,
             max(cardinality(old_result))::int as most_hidden
        from calls`, [v1, v2])).rows[0];
    expect(r.diff).toBe(0);
    expect(r.n).toBeGreaterThan(500);
    // Les données couvrent des résultats variés, dont des cascades sur plusieurs passes.
    expect(r.distinct_results).toBeGreaterThan(20);
    expect(r.most_hidden).toBeGreaterThanOrEqual(6);
  });

  test('assert_block_hidden_values : mêmes refus, mêmes messages', async () => {
    const r = (await db.admin.query(`
      with data as (${PATIENT_DATA} union all ${ENCOUNTER_DATA} union all select '{}'::jsonb union all select null),
           calls as (
             select public.zz_outcome(format('select public.assert_block_hidden_values(%L::uuid, %L, %L::jsonb)', v, s, d)) as now_result,
                    public.zz_outcome(format('select public.assert_block_hidden_values_old(%L::uuid, %L, %L::jsonb)', v, s, d)) as old_result
               from data, unnest(array[$1::uuid, $2::uuid]) v, unnest(array['patient', 'encounter']) s)
      select count(*)::int as n,
             count(*) filter (where now_result is distinct from old_result)::int as diff,
             count(*) filter (where old_result <> 'ok')::int as refused
        from calls`, [v1, v2])).rows[0];
    expect(r.diff).toBe(0);
    expect(r.refused).toBeGreaterThan(50);
    expect(r.refused).toBeLessThan(r.n);
  });

  test('form_record_assert_no_changed_hidden_values : mêmes refus pour chaque réécriture', async () => {
    const r = (await db.admin.query(`
      with data as (${PATIENT_DATA} union all ${ENCOUNTER_DATA}),
           pairs as (
             select d as before_data, d as after_data from data
             union all select null, d from data
             union all select d, d || '{"pc": "autre", "ec": "autre"}' from data
             union all select d || '{"pc": "c", "ec": "c", "pe": "e"}', d from data
             union all select d, d - 'pc' - 'ec' from data
             union all select d, '{}'::jsonb from data),
           calls as (
             select public.zz_outcome(format('select public.form_record_assert_no_changed_hidden_values(%L::uuid, %L, %L::jsonb, %L::jsonb)', v, s, p.before_data, p.after_data)) as now_result,
                    public.zz_outcome(format('select public.form_record_assert_no_changed_hidden_values_old(%L::uuid, %L, %L::jsonb, %L::jsonb)', v, s, p.before_data, p.after_data)) as old_result
               from pairs p, unnest(array[$1::uuid, $2::uuid]) v, unnest(array['patient', 'encounter']) s)
      select count(*)::int as n,
             count(*) filter (where now_result is distinct from old_result)::int as diff,
             count(*) filter (where old_result <> 'ok')::int as refused
        from calls`, [v1, v2])).rows[0];
    expect(r.diff).toBe(0);
    expect(r.refused).toBeGreaterThan(50);
    expect(r.refused).toBeLessThan(r.n);
  });

  test('form_record_assert_known_data : même première clé fautive, même erreur', async () => {
    const r = (await db.admin.query(`
      with data(d) as (values
             (null::jsonb), ('{}'), ('{"pa": "oui"}'), ('{"ea": "oui"}'), ('{"inconnue": 1}'),
             ('{"pa": "oui", "inconnue": 1}'), ('{"inconnue": 1, "ea": "oui"}'), ('{"sx": "s"}'),
             ('{"pz": "z"}'), ('{"pz": "z", "ea": "oui"}'), ('{"ea": "oui", "sx": "s", "pa": "oui"}'),
             ('{"zz": 1, "sx": "s"}'), ('{"pa": "oui", "pb": "non", "pc": "c", "pd": "x", "pe": "e"}')),
           calls as (
             select public.zz_outcome(format('select public.form_record_assert_known_data(%L::uuid, %L::uuid, %L, %L::jsonb)', h, a, s, d)) as now_result,
                    public.zz_outcome(format('select public.form_record_assert_known_data_old(%L::uuid, %L::uuid, %L, %L::jsonb)', h, a, s, d)) as old_result
               from data, (values ($1::uuid, $1::uuid), ($1, $2), ($2, $1), ($2, $2)) vv(h, a),
                    unnest(array['patient', 'encounter']) s)
      select count(*)::int as n,
             count(*) filter (where now_result is distinct from old_result)::int as diff,
             count(distinct old_result)::int as outcomes
        from calls`, [v1, v2])).rows[0];
    expect(r.diff).toBe(0);
    // ok, clé inconnue, portée historique et portée active incompatibles.
    expect(r.outcomes).toBe(4);
  });

  test('un import donne le même compte rendu et les mêmes fiches qu’avant', async () => {
    const rows = (await db.admin.query(`
      select jsonb_agg(jsonb_build_object(
               'patient_code', 'IMP-' || lpad(n::text, 3, '0'), 'identity', null,
               'patient_data', p.d,
               'encounter', jsonb_build_object('encounter_type', 'consultation', 'encounter_date', '2026-09-01',
                                               'data', e.d - 'gv' - 'er'))) as rows
        from (select row_number() over () n, d from (${PATIENT_DATA}) x) p
        join (select row_number() over () n2, d from (${ENCOUNTER_DATA}) y) e on e.n2 = 1 + (p.n % 108)`)).rows[0].rows;
    const runImport = async (useOld: boolean) => {
      await db.admin.query('begin');
      try {
        if (useOld) for (const { file, name } of OLD) await db.admin.query(oldBody(file, name, ''));
        await db.admin.query(
          `select set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated')::text, true)`,
          [alice]);
        await db.admin.query('set local role authenticated');
        const report = (await db.admin.query(
          'select public.import_records($1, $2::jsonb, false, $3, $4, null, $5) as r',
          [baseId, JSON.stringify(rows), 'draft', 'skip', v2])).rows[0].r;
        await db.admin.query('reset role');
        const stored = (await db.admin.query(`
          select p.patient_code, p.data as patient, p.validation_status, e.data as encounter
            from public.patient p left join public.encounter e on e.patient_id = p.id
           where p.base_id = $1 order by p.patient_code`, [baseId])).rows;
        return { report, stored };
      } finally {
        await db.admin.query('rollback');
      }
    };
    const before = await runImport(true);
    const after = await runImport(false);
    expect(after).toEqual(before);
    // Les lignes avec une valeur masquée sont refusées, les autres importées.
    expect(before.report.error_count).toBeGreaterThan(0);
    expect(before.stored.length).toBeGreaterThan(0);
    // La nouvelle définition est de nouveau en place après le retour arrière.
    const current = (await db.admin.query(
      "select prosrc from pg_proc where proname = 'visibility_hidden_fields' and pronamespace = 'public'::regnamespace")).rows[0].prosrc;
    expect(current).toContain('v_is_hidden');
  });

  test('plus aucun appel répété : cibles en une requête, et rien à recalculer sans valeur réécrite', async () => {
    await db.admin.query('begin');
    try {
      await db.admin.query("set local track_functions = 'all'");
      const count = async () => Object.fromEntries((await db.admin.query(
        `select funcname, calls from pg_stat_xact_user_functions
          where funcname in ('template_section_field_keys', 'visibility_hidden_fields')`)).rows
        .map((x: { funcname: string; calls: string }) => [x.funcname, Number(x.calls)]));
      const delta = async (sql: string, params: unknown[]) => {
        const a = await count();
        await db.admin.query(sql, params);
        const b = await count();
        return {
          keys: (b.template_section_field_keys ?? 0) - (a.template_section_field_keys ?? 0),
          hidden: (b.visibility_hidden_fields ?? 0) - (a.visibility_hidden_fields ?? 0),
        };
      };
      expect(await delta('select public.visibility_hidden_fields($1, $2::jsonb)', [v2, '{"pa": "non"}']))
        .toEqual({ keys: 0, hidden: 1 });
      expect(await delta('select public.form_record_assert_no_changed_hidden_values($1, $2, $3::jsonb, $3::jsonb)',
        [v2, 'patient', '{"pa": "non", "pc": "c"}'])).toEqual({ keys: 0, hidden: 0 });
      // Une valeur réécrite garde le contrôle complet.
      expect(await delta('select public.zz_outcome(format($f$select public.form_record_assert_no_changed_hidden_values(%L::uuid, %L, %L::jsonb, %L::jsonb)$f$, $1::uuid, $2::text, $3::jsonb, $4::jsonb))',
        [v2, 'patient', '{"pa": "non"}', '{"pa": "non", "pc": "c"}'])).toEqual({ keys: 0, hidden: 1 });
    } finally {
      await db.admin.query('rollback');
    }
  });
});
