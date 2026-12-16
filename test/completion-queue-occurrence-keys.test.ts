// File « À compléter » et compteur « À faire » : les occurrences de groupe répétable
// reçoivent l'ensemble des clés de portée `patient` calculé une fois par version
// (20261216220000), au lieu d'une recherche dans `template_field` par clé de la fiche et
// par occurrence. Vérifie que la fusion et la file rendent exactement le résultat de
// l'ancienne définition, et que le coût sous RLS ne grandit plus avec le nombre
// d'occurrences. Données entièrement fictives.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Client } from 'pg';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let versionId: string;
let otherVersionId: string;
let baseId: string;

// Ancienne définition (20261006120000), recopiée telle quelle comme référence.
const OLD_MERGE = (version: string, patientData: string, data: string) => `
  (select coalesce(${data}, '{}'::jsonb) || coalesce((
    select jsonb_object_agg(k.key, k.value)
      from jsonb_each(case when jsonb_typeof(${patientData}) = 'object'
                           then ${patientData} else '{}'::jsonb end) k
     where exists (
       select 1 from public.template_field tf
        where tf.template_version_id = ${version}
          and tf.field_key = k.key
          and tf.scope = 'patient'
     )
  ), '{}'::jsonb))`;

const fieldRule = (driver: string, target: string) => ({
  if: { field: driver, operator: 'equals', value: 'oui' },
  then: { field: target, operator: 'visible' },
});

async function newPublishedVersion(name: string): Promise<string> {
  const templateId = (await db.admin.query(
    'insert into public.template(name, owner_user_id, is_global) values ($1,$2,false) returning id',
    [name, alice])).rows[0].id as string;
  const version = (await db.admin.query(
    "insert into public.template_version(template_id, version_number, status, created_by) values ($1,1,'draft',$2) returning id",
    [templateId, alice])).rows[0].id as string;
  await db.admin.query(
    `insert into public.template_section(template_version_id, section_key, label, display_order, is_repeatable)
     values ($1,'p0','Fiche',0,false), ($1,'g0','Groupe',1,true), ($1,'e0','Visite',2,false)`, [version]);
  const fields = [
    { key: 'pa', scope: 'patient', section: 'p0', required: false },
    { key: 'pb', scope: 'patient', section: 'p0', required: true },
    { key: 'pc', scope: 'patient', section: 'p0', required: false },
    { key: 'g_v0', scope: 'encounter', section: 'g0', required: true },
    { key: 'g_v1', scope: 'encounter', section: 'g0', required: true },
    { key: 'g_v2', scope: 'encounter', section: 'g0', required: false },
    { key: 'ev', scope: 'encounter', section: 'e0', required: false },
  ];
  await db.admin.query(
    `insert into public.template_field(template_version_id, field_key, label, scope, section, type, required, display_order)
     select $1, f.key, 'Libelle ' || f.key, f.scope, f.section, 'text', f.required, f.ord
       from jsonb_to_recordset($2::jsonb) as f(key text, section text, scope text, required boolean, ord integer)`,
    [version, JSON.stringify(fields.map((f, ord) => ({ ...f, ord })))]);
  // Une variable permanente pilote l'affichage de variables du groupe.
  await db.admin.query(
    `insert into public.validation_rule(template_version_id, rule, message, severity)
     select $1, r, 'Regle fictive', 'block' from jsonb_array_elements($2::jsonb) as r`,
    [version, JSON.stringify([fieldRule('pa', 'g_v1'), fieldRule('pc', 'g_v2')])]);
  await db.asUser(alice, (c) => c.query('select public.publish_template_version($1)', [version]));
  return version;
}

// Fiches variées : pilotes présents, absents, vides ou codés manquants.
const patientData = (i: number) => {
  switch (i % 5) {
    case 0: return { pa: 'oui', pb: 'x', pc: 'oui' };
    case 1: return { pa: 'non', pb: 'x' };
    case 2: return { pc: 'oui' };
    case 3: return {};
    default: return { pa: 'oui', pb: '', pc: { __missing__: 'inconnu' } };
  }
};
const occurrenceData = (i: number) => {
  switch (i % 4) {
    case 0: return { g_v0: 'x', g_v1: 'x', g_v2: 'x' };
    case 1: return { g_v0: 'x' };
    case 2: return { g_v0: 'x', g_v2: '' };
    default: return {};
  }
};

async function addOccurrences(count: number, offset: number) {
  await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, group_section_key, data)
     select p.id, $2, 'autre', 'g0', (($3::jsonb) -> ((p.n + $4) % 4)::int)
       from (select id, row_number() over (order by patient_code) n from public.patient where base_id = $1) p
      where p.n <= $5`,
    [baseId, versionId, JSON.stringify([0, 1, 2, 3].map(occurrenceData)), offset, count]);
  await db.admin.query('analyze public.encounter');
}

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  alice = (await db.admin.query("select id from auth.users where email='alice@demo.test'")).rows[0].id as string;
  versionId = await newPublishedVersion('Occurrences cles');
  otherVersionId = await newPublishedVersion('Autre version');
  baseId = (await db.admin.query(
    "insert into public.base(name, owner_user_id, current_template_version_id) values ('Occurrences cles',$1,$2) returning id",
    [alice, versionId])).rows[0].id as string;
  await db.admin.query(
    `insert into public.patient(base_id, patient_code, template_version_id, data)
     select $1, 'OCC-' || lpad(d.ord::text, 3, '0'), $2, d.data
       from jsonb_array_elements($3::jsonb) with ordinality as d(data, ord)`,
    [baseId, versionId, JSON.stringify(Array.from({ length: 20 }, (_, i) => patientData(i)))]);
  await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data)
     select id, $2, 'consultation', '2026-09-01', '{"ev":"x"}'::jsonb from public.patient where base_id = $1`,
    [baseId, versionId]);
  await addOccurrences(20, 0);
  await db.admin.query('analyze');
}, 300_000);

afterAll(async () => { await db?.stop(); });

describe('fusion du contexte patient, ensemble de clés fourni', () => {
  test('rend exactement l ancienne fusion, sous RLS, pour chaque cas', async () => {
    type Case = { pd: unknown; d: unknown };
    const cases: Case[] = [
      ...Array.from({ length: 5 }, (_, i) => patientData(i)),
      // Clé d'une variable de visite et clé inconnue : jamais fusionnées.
      { pc: 'oui', ev: 'cle de visite', zz: 'cle inconnue' },
      null, 'texte', [1, 2],
    ].flatMap((pd): Case[] => [0, 1, 2, 3].map((o) => ({ pd, d: occurrenceData(o) })));
    cases.push({ pd: { pa: 'oui' }, d: null });
    // Même clé dans la fiche et l'occurrence : la fiche l'emporte, comme avant.
    cases.push({ pd: { pa: 'oui' }, d: { g_v0: 'x', pa: 'non' } });
    const versions = [versionId, otherVersionId, '00000000-0000-0000-0000-000000000000', null];
    const rows = await db.asUser(alice, async (c: Client) => (await c.query(
      `select x.n, v.v::text as version,
              public.occurrence_evaluation_data(v.v, x.pd, x.d) as fn,
              public.occurrence_evaluation_data_in_context(public.occurrence_patient_field_keys(v.v), x.pd, x.d) as ctx,
              ${OLD_MERGE('v.v', 'x.pd', 'x.d')} as old
         from jsonb_array_elements($1::jsonb) with ordinality as c(e, n)
         cross join lateral (select c.n, c.e -> 'pd' as pd, c.e -> 'd' as d) x
         cross join unnest($2::uuid[]) as v(v)`,
      [JSON.stringify(cases.map((c) => ({ pd: c.pd, d: c.d }))), versions])).rows);
    expect(rows.length).toBe(cases.length * versions.length);
    for (const r of rows) {
      expect(r.fn, `cas ${r.n} version ${r.version}`).toEqual(r.old);
      expect(r.ctx, `cas ${r.n} version ${r.version}`).toEqual(r.old);
    }
    // Garde-fou : la fixture exerce bien une fusion non vide et un filtrage.
    expect(rows.some((r) => r.old && 'pa' in (r.old as object) && r.version === versionId)).toBe(true);
    expect(rows.some((r) => r.old && 'zz' in (r.old as object))).toBe(false);
  });

  test('sans droit de lecture sur le modèle, aucune clé n est fusionnée, comme avant', async () => {
    const outsider = (await db.admin.query("select id from auth.users where email <> 'alice@demo.test' order by email limit 1")).rows[0].id as string;
    const [r] = await db.asUser(outsider, async (c: Client) => (await c.query(
      `select public.occurrence_evaluation_data($1, '{"pa":"oui"}', '{"g_v0":"x"}') as fn,
              ${OLD_MERGE('$1::uuid', `'{"pa":"oui"}'::jsonb`, `'{"g_v0":"x"}'::jsonb`)} as old`,
      [versionId])).rows);
    expect(r.fn).toEqual(r.old);
  });
});

describe('file « À compléter » et compteur « À faire »', () => {
  const queueAsAlice = async () => (await db.asUser(alice, (c) =>
    c.query('select public.base_completion_queue_page($1, 500, 0) as q', [baseId]))).rows[0].q as
    { items: Array<Record<string, unknown>>; total: number };

  test('la file suit la définition par dossier avec l ancienne fusion', async () => {
    const queue = await queueAsAlice();
    const expected = (await db.admin.query(
      `with ctx as (select public.completion_version_context($2) as c)
       select x.* from (
         select p.patient_code as code, 0 as rank, p.created_at, null::uuid as encounter_id,
                public.record_completion_summary_in_context(ctx.c, 'patient', p.data) as s
           from public.patient p, ctx where p.base_id = $1
         union all
         select p.patient_code, 1, e.created_at, e.id,
                public.record_completion_summary_in_context(ctx.c, 'encounter',
                  case when e.group_section_key is null then e.data
                       else ${OLD_MERGE('e.template_version_id', 'p.data', 'e.data')} end,
                  e.encounter_type, e.group_section_key)
           from public.encounter e join public.patient p on p.id = e.patient_id, ctx where p.base_id = $1
       ) x where (x.s ->> 'needsCompletion')::boolean
       order by x.code, x.rank, x.created_at`, [baseId, versionId])).rows as Array<{
        code: string; encounter_id: string | null; s: { missing: string[]; filled: number; displayed: number } }>;
    expect(queue.total).toBe(expected.length);
    expect(queue.items.map((i) => [i.code, i.encounterId ?? null, i.missing, i.filledFields, i.displayedFields]))
      .toEqual(expected.map((e) => [e.code, e.encounter_id, e.s.missing, e.s.filled, e.s.displayed]));
    // Le contexte patient change bien le résultat : au moins une occurrence voit une
    // variable du groupe affichée grâce à la fiche.
    expect(queue.items.some((i) => i.kind === 'encounter'
      && (i.missing as string[]).includes('Libelle g_v1'))).toBe(true);
  });

  test('le compteur suit la même définition', async () => {
    const counts = (await db.asUser(alice, (c) => c.query('select public.my_todo_counts() as c'))).rows[0].c as
      Array<{ baseId: string; incomplete: number }>;
    const queue = await queueAsAlice();
    expect(counts.find((r) => r.baseId === baseId)?.incomplete).toBe(Math.min(queue.total, 100));
  });

  test('les lectures du modèle sous RLS ne grandissent plus avec le nombre d occurrences', async () => {
    // Lignes de `template_field` lues pendant un appel : chacune relance la politique
    // de lecture du modèle sous RLS.
    const fieldReads = async (sql: string, params: unknown[]) => db.asUser(alice, async (c: Client) => {
      await c.query(sql, params);
      return Number((await c.query(
        `select coalesce(sum(coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0)), 0) as n
           from pg_stat_xact_user_tables where relid = 'public.template_field'::regclass`,
      )).rows[0].n);
    });
    const queueBefore = await fieldReads('select public.base_completion_queue_page($1, 50, 0)', [baseId]);
    const todoBefore = await fieldReads('select public.my_todo_counts()', []);
    await addOccurrences(20, 1);
    await addOccurrences(20, 2);
    const queueAfter = await fieldReads('select public.base_completion_queue_page($1, 50, 0)', [baseId]);
    const todoAfter = await fieldReads('select public.my_todo_counts()', []);
    expect(queueBefore).toBeGreaterThan(0);
    expect(queueAfter).toBe(queueBefore);
    expect(todoAfter).toBe(todoBefore);
  });
});
