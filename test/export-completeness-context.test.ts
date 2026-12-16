// Export (20261217001000) : `export_incomplete_records` calcule une fois par version la
// description du formulaire (`completion_version_context`) au lieu d'appeler
// `missing_required_fields`, et donc `visibility_hidden_fields`, fiche par fiche.
// Vérifie que les fiches écartées sont exactement celles de l'ancienne définition (prise
// telle quelle dans 20261006120000), en appel direct sur des données variées et sur une
// cohorte complète, et que le calcul des règles
// n'est plus fait par fiche. Données entièrement fictives.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let v1: string;
let v2: string;
let baseId: string;
let cohortId: string;

// Ancienne définition, prise telle quelle dans la migration d'origine et renommée.
function oldExport(): string {
  const text = readFileSync(new URL('../supabase/migrations/20261006120000_occurrence_patient_context.sql', import.meta.url), 'utf8');
  const header = 'create or replace function public.export_incomplete_records(';
  const start = text.indexOf(header);
  const end = text.indexOf('\n$$;', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end + 4).replace(header, 'create function public.export_incomplete_records_old(');
}

const show = (driver: string, value: string, target: Record<string, string>) => ({
  if: { field: driver, operator: 'equals', value },
  then: { ...target, operator: 'visible' },
});

type FieldSpec = { key: string; scope: string; section: string; required: boolean; types?: string[] };

async function publishVersion(templateId: string, number: number, fields: FieldSpec[], rules: unknown[]) {
  const version = (await db.admin.query(
    "insert into public.template_version(template_id, version_number, status, created_by) values ($1,$2,'draft',$3) returning id",
    [templateId, number, alice])).rows[0].id as string;
  await db.admin.query(
    `insert into public.template_section(template_version_id, section_key, label, display_order, is_repeatable)
     values ($1,'p0','Fiche',0,false), ($1,'p1','Bloc',1,false), ($1,'e0','Visite',2,false), ($1,'g0','Groupe',3,true)`, [version]);
  // Sous-bloc de p1 : une règle sur le bloc p1 masque aussi ses variables.
  await db.admin.query(
    `insert into public.template_section(template_version_id, section_key, label, display_order, is_repeatable, parent_section_id)
     select $1, 'p1c', 'Sous-bloc', 0, false, id from public.template_section where template_version_id = $1 and section_key = 'p1'`,
    [version]);
  await db.admin.query(
    `insert into public.template_field(template_version_id, field_key, label, scope, section, type, required, display_order, encounter_types)
     select $1, f.key, 'Libelle ' || f.key, f.scope, f.section, 'text', f.required, f.ord, f.types
       from jsonb_to_recordset($2::jsonb) as f(key text, section text, scope text, required boolean, ord integer, types text[])`,
    [version, JSON.stringify(fields.map((f, ord) => ({ ...f, ord, types: f.types ?? null })))]);
  await db.admin.query(
    `insert into public.validation_rule(template_version_id, rule, message, severity)
     select $1, r, 'Regle fictive', 'block' from jsonb_array_elements($2::jsonb) as r`,
    [version, JSON.stringify(rules)]);
  await db.asUser(alice, (c) => c.query('select public.publish_template_version($1)', [version]));
  return version;
}

const COMMON: FieldSpec[] = [
  { key: 'pa', scope: 'patient', section: 'p0', required: false },
  { key: 'pb', scope: 'patient', section: 'p0', required: true },
  { key: 'pc', scope: 'patient', section: 'p1', required: true },
  { key: 'pd', scope: 'patient', section: 'p1c', required: true },
  { key: 'pe', scope: 'patient', section: 'p0', required: true },
  { key: 'ea', scope: 'encounter', section: 'e0', required: false },
  { key: 'eb', scope: 'encounter', section: 'e0', required: true, types: ['hospitalisation'] },
  { key: 'ec', scope: 'encounter', section: 'e0', required: true },
  { key: 'ed', scope: 'encounter', section: 'e0', required: true },
  { key: 'gv', scope: 'encounter', section: 'g0', required: true },
  { key: 'gw', scope: 'encounter', section: 'g0', required: false },
];
// Cascade : pa pilote pb, pb pilote le bloc p1 et son sous-bloc ; ea pilote ec.
const COMMON_RULES = [
  show('pa', 'oui', { field: 'pb' }),
  show('pb', 'oui', { section: 'p1' }),
  show('ea', 'oui', { field: 'ec' }),
];

// Fiches enregistrées : seulement des valeurs visibles, comme l'exige l'écriture.
const PATIENTS_V1: Record<string, unknown>[] = [
  {}, { pa: 'oui' }, { pa: 'oui', pb: 'oui' }, { pa: 'oui', pb: 'oui', pc: 'x', pd: 'y' },
  { pa: 'non', pe: 'z' }, { pa: 'non', pe: 'z', pf: 'w' }, { pa: 'oui', pb: 'oui', pf: 'w', pe: '', pc: { __missing__: 'inconnu' } },
];
const ENCOUNTERS: Record<string, unknown>[] = [{}, { ea: 'oui' }, { ea: 'oui', ec: '', eb: 'x' }, { ea: 'non', ed: 'q' }];
const OCCURRENCES: Record<string, unknown>[] = [{}, { gv: 'x' }, { gv: '', gw: 'y' }];
// Appels directs : on ajoute des données que l'écriture refuserait (valeurs dans un
// champ ou un bloc masqué, pilote absent), pour couvrir la cascade.
const DIRECT_DATA: Record<string, unknown>[] = [
  ...PATIENTS_V1, { pa: 'oui', pb: 'non', pc: 'x' }, { pb: 'oui', pc: '' }, { pa: 'oui', pe: 'z', pg: 'g' },
  ...ENCOUNTERS, { ea: 'non', ed: 'q', ec: 'r' }, { ec: 'r', eb: '' },
];

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  alice = (await db.admin.query("select id from auth.users where email='alice@demo.test'")).rows[0].id as string;
  const templateId = (await db.admin.query(
    "insert into public.template(name, owner_user_id, is_global) values ('Export completude',$1,false) returning id",
    [alice])).rows[0].id as string;
  // V1 porte pf (retiré en V2) ; V2 ajoute pg et rend pe conditionnel.
  v1 = await publishVersion(templateId, 1,
    [...COMMON, { key: 'pf', scope: 'patient', section: 'p0', required: true }], COMMON_RULES);
  v2 = await publishVersion(templateId, 2,
    [...COMMON, { key: 'pg', scope: 'patient', section: 'p0', required: true }],
    [...COMMON_RULES, show('pa', 'non', { field: 'pe' })]);
  baseId = (await db.admin.query(
    "insert into public.base(name, owner_user_id, current_template_version_id) values ('Export completude',$1,$2) returning id",
    [alice, v2])).rows[0].id as string;
  const patients = [
    ...PATIENTS_V1.map((data) => ({ version: v1, data })),
    ...PATIENTS_V1.map((data) => {
      const { pf: _pf, pe, ...rest } = data;
      // En V2, pe n'est affichée que si pa vaut « non ».
      return { version: v2, data: { ...rest, ...(data.pa === 'non' ? { pe } : {}), ...(data.pa === 'oui' ? { pg: 'g' } : {}) } };
    }),
  ];
  await db.admin.query(
    `insert into public.patient(base_id, patient_code, template_version_id, data)
     select $1, 'EXP-' || lpad(d.ord::text, 3, '0'), (d.p ->> 'version')::uuid, d.p -> 'data'
       from jsonb_array_elements($2::jsonb) with ordinality as d(p, ord)`,
    [baseId, JSON.stringify(patients)]);
  await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data)
     select p.id, p.template_version_id, t.t, '2026-09-01', ($2::jsonb) -> ((row_number() over (order by p.patient_code, t.t) % 4)::int)
       from public.patient p cross join unnest(array['consultation','hospitalisation']) t(t)
      where p.base_id = $1`,
    [baseId, JSON.stringify(ENCOUNTERS)]);
  await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, group_section_key, data)
     select p.id, p.template_version_id, 'autre', 'g0', ($2::jsonb) -> ((row_number() over (order by p.patient_code) % 3)::int)
       from public.patient p where p.base_id = $1`,
    [baseId, JSON.stringify(OCCURRENCES)]);

  // Cohorte : tous les patients sauf les deux derniers ; une visite d'un patient non
  // membre y est ajoutée seule ; un patient et une visite membres sont supprimés.
  cohortId = (await db.admin.query(
    "insert into public.cohort(base_id, name, created_by) values ($1,'Export fictif',$2) returning id",
    [baseId, alice])).rows[0].id as string;
  await db.admin.query(
    `insert into public.cohort_member(cohort_id, patient_id)
     select $1, id from public.patient where base_id = $2 order by patient_code offset 0
      limit (select count(*) - 2 from public.patient where base_id = $2)`, [cohortId, baseId]);
  await db.admin.query(
    `insert into public.cohort_encounter_member(cohort_id, encounter_id)
     select $1, e.id from public.encounter e join public.patient p on p.id = e.patient_id
      where p.base_id = $2 and p.id not in (select patient_id from public.cohort_member where cohort_id = $1)
      order by e.data::text desc limit 2`, [cohortId, baseId]);
  await db.admin.query(
    `update public.patient set deleted_at = now()
      where id = (select patient_id from public.cohort_member where cohort_id = $1 order by patient_id limit 1)`, [cohortId]);
  await db.admin.query(
    `update public.encounter set deleted_at = now()
      where id = (select e.id from public.encounter e join public.cohort_member cm on cm.patient_id = e.patient_id
                   where cm.cohort_id = $1 and e.deleted_at is null order by e.id desc limit 1)`, [cohortId]);
  await db.admin.query(oldExport());
  await db.admin.query('analyze');
}, 300_000);

afterAll(async () => { await db?.stop(); });

describe('complétude des fiches d un export', () => {
  test('appel direct : même réponse que missing_required_fields, pour chaque version, portée, type et groupe', async () => {
    const rows = (await db.admin.query(
      `with versions(v) as (values ($1::uuid), ($2::uuid)),
       recs as (
         select 'patient' as scope, d.data, null::text as etype, null::text as gkey
           from jsonb_array_elements($3::jsonb) d(data)
         union all
         select 'encounter', d.data, t.t, g.g
           from jsonb_array_elements($3::jsonb) d(data)
           cross join unnest(array[null, 'consultation', 'hospitalisation', 'autre']) t(t)
           cross join unnest(array[null, 'g0', 'e0', 'p1']) g(g)
       )
       select v.v = $1 as is_v1, r.scope, r.data, r.etype, r.gkey,
              exists (select 1 from public.missing_required_fields(v.v, r.scope, r.data, r.etype, r.gkey)) as old,
              public.export_record_missing_required_in_context(
                public.completion_version_context(v.v), r.scope, r.data, r.etype, r.gkey) as fresh,
              exists (select 1 from public.template_field f
                       where f.template_version_id = v.v and f.scope = r.scope and f.required
                         and coalesce(r.data ->> f.field_key, '') = '') as any_required_empty
         from versions v cross join recs r`,
      [v1, v2, JSON.stringify([...DIRECT_DATA, ...OCCURRENCES])])).rows as Array<{ is_v1: boolean; scope: string; data: unknown;
        etype: string | null; gkey: string | null; old: boolean; fresh: boolean; any_required_empty: boolean }>;
    expect(rows.length).toBe(2 * (DIRECT_DATA.length + OCCURRENCES.length) * (1 + 16));
    for (const r of rows) {
      expect(r.fresh, `${r.is_v1 ? 'v1' : 'v2'} ${r.scope} ${JSON.stringify(r.data)} ${r.etype} ${r.gkey}`).toBe(r.old);
    }
    // Garde-fous : des fiches complètes et incomplètes ; des patients complets alors qu'un
    // champ obligatoire est vide, parce qu'il est masqué (cascade vers le sous-bloc) ; des
    // occurrences de groupe complètes alors que des champs obligatoires hors du groupe
    // sont vides.
    expect(rows.some((r) => r.old)).toBe(true);
    expect(rows.some((r) => !r.old)).toBe(true);
    expect(rows.some((r) => r.scope === 'patient' && !r.old && r.any_required_empty)).toBe(true);
    expect(rows.some((r) => r.scope === 'encounter' && r.gkey === 'g0' && !r.old && r.any_required_empty)).toBe(true);
  });

  test('cohorte : mêmes fiches écartées que l ancienne définition', async () => {
    const old = (await db.admin.query(
      'select record_kind, record_id from public.export_incomplete_records_old($1) order by 1, 2', [cohortId])).rows;
    const fresh = await db.admin.query(
      'select record_kind, record_id from public.export_incomplete_records($1) order by 1, 2', [cohortId]);
    expect(fresh.rows).toEqual(old);
    // Garde-fous : la cohorte écarte des patients, des visites simples et des occurrences
    // de groupe, et en garde aussi.
    const kinds = (await db.admin.query(
      `select count(*) filter (where o.record_kind = 'patient') as patients,
              count(*) filter (where e.group_section_key is null and o.record_kind = 'encounter') as visits,
              count(*) filter (where e.group_section_key is not null) as occurrences
         from public.export_incomplete_records_old($1) o
         left join public.encounter e on e.id = o.record_id`, [cohortId])).rows[0];
    expect(Number(kinds.patients)).toBeGreaterThan(0);
    expect(Number(kinds.visits)).toBeGreaterThan(0);
    expect(Number(kinds.occurrences)).toBeGreaterThan(0);
    const members = (await db.admin.query(
      `select (select count(*) from public.cohort_member cm join public.patient p on p.id = cm.patient_id
                where cm.cohort_id = $1 and p.deleted_at is null) as patients`, [cohortId])).rows[0];
    expect(Number(kinds.patients)).toBeLessThan(Number(members.patients));
  });

  test('les règles ne sont plus recalculées fiche par fiche', async () => {
    // Les compteurs d'une session peuvent garder des appels d'une transaction précédente :
    // on mesure l'écart autour de l'appel.
    const counts = async () => Object.fromEntries((await db.admin.query(
      `select funcname, calls from pg_stat_xact_user_functions
        where funcname in ('missing_required_fields', 'visibility_hidden_fields', 'completion_version_context')`))
      .rows.map((r) => [r.funcname as string, Number(r.calls)]));
    const calls = async (fn: string) => {
      try {
        await db.admin.query('begin');
        await db.admin.query("set local track_functions = 'all'");
        const start = await counts();
        await db.admin.query(`select count(*) from public.${fn}($1)`, [cohortId]);
        const end = await counts();
        return Object.fromEntries(Object.keys(end).map((k) => [k, end[k] - (start[k] ?? 0)]));
      } finally {
        await db.admin.query('rollback');
      }
    };
    const before = await calls('export_incomplete_records_old');
    expect(before.visibility_hidden_fields).toBeGreaterThan(10);
    const after = await calls('export_incomplete_records');
    expect(after.missing_required_fields ?? 0).toBe(0);
    expect(after.visibility_hidden_fields ?? 0).toBe(0);
    // Une description par version présente dans la cohorte.
    expect(after.completion_version_context).toBe(2);
  });
});
