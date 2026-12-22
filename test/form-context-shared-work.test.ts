// Ouverture d'une fiche (20261222100000) : le contexte calcule une fois les variables
// masquées et la définition du formulaire, lit la provenance des valeurs en une requête,
// lit une fois les clés historiques et celles des groupes répétables. Vérifie que le
// contexte rendu est exactement celui des définitions précédentes (corps de
// 20261216233000, rechargés ici depuis la migration d'origine), en appel direct et par
// les lectures de fiche sous RLS, avec des provenances (plusieurs lignes par clé, ex aequo,
// empreinte périmée), et que le travail ne se répète plus. Données entièrement fictives.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let v1: string;
let v2: string;
let baseId: string;

const PREVIOUS = '20261216233000_form_context_hidden_once.sql';
// Définitions précédentes, prises telles quelles dans la migration d'origine et renommées.
// L'ancienne façade de groupe appelle l'ancienne base, pour une chaîne entièrement ancienne.
function oldDefinition(header: string, name: string): string {
  const text = readFileSync(new URL(`../supabase/migrations/${PREVIOUS}`, import.meta.url), 'utf8');
  const start = text.indexOf(header);
  const end = text.indexOf('\n$$;', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end + 4)
    .replace(header, `create function public.${name}(`)
    .replaceAll('public.form_record_context_json_base(', 'public.form_record_context_json_base_old(');
}
const SIGNATURE = '(text, uuid, uuid, bigint, bigint, uuid, uuid, jsonb, text, uuid, timestamptz, text)';
const GROUP = 'form_record_context_json_group_context_base';

type FieldSpec = { key: string; scope: string; section: string; required: boolean; types?: string[] };

const show = (driver: string, value: string, target: Record<string, string>) => ({
  if: { field: driver, operator: 'equals', value },
  then: { ...target, operator: 'visible' },
});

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
  { pa: 'non', pe: 'z' }, { pa: 'oui', pb: 'oui', pf: 'w', pe: '', pc: { __missing__: 'inconnu' } },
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
    "insert into public.template(name, owner_user_id, is_global) values ('Ouverture fiche',$1,false) returning id",
    [alice])).rows[0].id as string;
  // V1 porte pf (retiré en V2) ; V2 ajoute pg et rend pe conditionnel.
  v1 = await publishVersion(templateId, 1,
    [...COMMON, { key: 'pf', scope: 'patient', section: 'p0', required: true }], COMMON_RULES);
  v2 = await publishVersion(templateId, 2,
    [...COMMON, { key: 'pg', scope: 'patient', section: 'p0', required: true }],
    [...COMMON_RULES, show('pa', 'non', { field: 'pe' })]);
  baseId = (await db.admin.query(
    "insert into public.base(name, owner_user_id, current_template_version_id) values ('Ouverture fiche',$1,$2) returning id",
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
     select $1, 'OUV-' || lpad(d.ord::text, 3, '0'), (d.p ->> 'version')::uuid, d.p -> 'data'
       from jsonb_array_elements($2::jsonb) with ordinality as d(p, ord)`,
    [baseId, JSON.stringify(patients)]);
  await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data)
     select p.id, p.template_version_id, t.t, '2026-09-01', ($2::jsonb) -> ((row_number() over (order by p.patient_code, t.t) % 4)::int)
       from public.patient p cross join unnest(array['consultation','hospitalisation']) t(t)
      where p.base_id = $1`,
    [baseId, JSON.stringify(ENCOUNTERS)]);
  // Occurrences du groupe répétable : le filtre de groupe du contexte s'applique.
  await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, group_section_key, data)
     select p.id, p.template_version_id, 'autre', 'g0', ($2::jsonb) -> ((row_number() over (order by p.patient_code) % 3)::int)
       from public.patient p where p.base_id = $1`,
    [baseId, JSON.stringify(OCCURRENCES)]);
  // Provenances : plusieurs lignes par clé (la plus récente l'emporte, ex aequo départagés
  // par l'identifiant), une empreinte périmée plus récente que la bonne, une clé absente.
  await db.admin.query(
    `insert into public.record_field_provenance(record_kind, record_id, field_key, origin, captured_by, captured_at,
                                                definition_revision, operation_id, value_fingerprint)
     select 'patient', p.id, k.key, o.origin, $2, o.at, p.template_version_id, o.op,
            case when o.stale then public.form_record_value_fingerprint('"perime"'::jsonb)
                 else public.form_record_value_fingerprint(k.value) end
       from public.patient p
       cross join lateral jsonb_each(p.data) k
       cross join (values ('initial', timestamptz '2026-09-01 08:00', null::uuid, false),
                          ('completion', timestamptz '2026-09-02 08:00', gen_random_uuid(), false),
                          ('correction', timestamptz '2026-09-02 08:00', gen_random_uuid(), false),
                          ('correction', timestamptz '2026-09-03 08:00', gen_random_uuid(), true)) o(origin, at, op, stale)
      where p.base_id = $1 and (abs(hashtext(p.id::text || k.key)) % 3) <> 0`,
    [baseId, alice]);
  await db.admin.query(
    `insert into public.record_field_provenance(record_kind, record_id, field_key, origin, captured_by, captured_at,
                                                definition_revision, value_fingerprint)
     select 'encounter', e.id, k.key, 'completion', $2, timestamptz '2026-09-04 08:00' + (k.ord || ' minutes')::interval,
            e.template_version_id, public.form_record_value_fingerprint(k.value)
       from public.encounter e
       join public.patient p on p.id = e.patient_id
       cross join lateral jsonb_each(e.data) with ordinality k(key, value, ord)
      where p.base_id = $1 and (abs(hashtext(e.id::text || k.key)) % 2) = 0`,
    [baseId, alice]);
  // Appels directs : provenances pour des clés des données d'essai sur la première fiche et
  // les premières visites (pour qu'elles concernent les valeurs comparées), et une clé
  // jamais présente dans les données.
  await db.admin.query(
    `with ids as (
       select (select id from public.patient where base_id = $1 order by patient_code limit 1) as pid,
              (select e.id from public.encounter e join public.patient p on p.id = e.patient_id
                where p.base_id = $1 and e.group_section_key is null order by p.patient_code, e.encounter_type limit 1) as plain_id,
              (select e.id from public.encounter e join public.patient p on p.id = e.patient_id
                where p.base_id = $1 and e.group_section_key is not null order by p.patient_code limit 1) as group_id
     )
     insert into public.record_field_provenance(record_kind, record_id, field_key, origin, captured_by, captured_at,
                                                definition_revision, value_fingerprint)
     select r.kind, r.id, v.key, 'import', $2, timestamptz '2026-10-01 08:00' + (v.n || ' minutes')::interval, $3,
            public.form_record_value_fingerprint(v.value)
       from ids
       cross join lateral (values ('patient', ids.pid), ('encounter', ids.plain_id), ('encounter', ids.group_id)) r(kind, id)
       cross join (values ('pa', '"oui"'::jsonb, 1), ('pa', '"non"', 2), ('pc', '{"__missing__":"inconnu"}', 3),
                          ('pe', '"z"', 4), ('ea', '"oui"', 5), ('ec', '"r"', 6), ('gv', '"x"', 7),
                          ('gw', '"y"', 8), ('absente', '"a"', 9)) v(key, value, n)`,
    [baseId, alice, v2]);
  await db.admin.query(oldDefinition('create or replace function public.form_record_context_json_base(',
    'form_record_context_json_base_old'));
  await db.admin.query(oldDefinition(`create or replace function public.${GROUP}(`, `${GROUP}_old`));
  await db.admin.query('analyze');
}, 300_000);

afterAll(async () => { await db?.stop(); });

// Remplace la façade de groupe actuelle par l'ancienne (qui appelle l'ancienne base).
const swapToOld = async () => db.admin.query(`
  alter function public.${GROUP}${SIGNATURE} rename to ${GROUP}_new;
  alter function public.${GROUP}_old${SIGNATURE} rename to ${GROUP};`);
const swapBack = async () => db.admin.query(`
  alter function public.${GROUP}${SIGNATURE} rename to ${GROUP}_old;
  alter function public.${GROUP}_new${SIGNATURE} rename to ${GROUP};`);

const PAIRS = `pairs(h, a) as (values ($2::uuid, $3::uuid), ($3, $3), ($2, $2), ($3, $2), (null::uuid, $3), ($3, null::uuid))`;
const PAIR_COUNT = 6;

describe('contexte d une fiche, travail partagé', () => {
  test('base du contexte : même résultat que l ancienne définition, provenances comprises', async () => {
    const rows = (await db.admin.query(
      `with ids as (
         select (select id from public.patient where base_id = $1 order by patient_code limit 1) as patient_id,
                (select e.id from public.encounter e join public.patient p on p.id = e.patient_id
                  where p.base_id = $1 and e.group_section_key is null order by p.patient_code, e.encounter_type limit 1) as plain_id
       ), recs as (
         select 'patient' as kind, ids.patient_id as id, d.data, null::text as etype
           from ids, jsonb_array_elements($5::jsonb) d(data)
         union all
         select 'encounter', ids.plain_id, d.data, t.t
           from ids, jsonb_array_elements($5::jsonb) d(data)
           cross join unnest(array[null, 'consultation', 'hospitalisation']) t(t)
       ), ${PAIRS}
       select r.kind, r.data, r.etype, pairs.h::text as h, pairs.a::text as a,
              public.form_record_context_json_base(r.kind, r.id, $1, 1, 1, pairs.h, pairs.a, r.data, 'draft', $4, '2026-09-01', r.etype) as fresh,
              public.form_record_context_json_base_old(r.kind, r.id, $1, 1, 1, pairs.h, pairs.a, r.data, 'draft', $4, '2026-09-01', r.etype) as old
         from recs r cross join pairs`,
      [baseId, v1, v2, alice, JSON.stringify(DIRECT_DATA)])).rows as Array<{ kind: string; data: unknown; etype: string | null;
        h: string | null; a: string | null; fresh: unknown; old: unknown }>;
    expect(rows.length).toBe(DIRECT_DATA.length * 4 * PAIR_COUNT);
    for (const r of rows) {
      expect(r.fresh, `${r.kind} ${JSON.stringify(r.data)} ${r.etype} ${r.h} ${r.a}`).toEqual(r.old);
    }
    // Garde-fou : des provenances lues en base apparaissent bien (origine import, ex aequo).
    const text = JSON.stringify(rows.map((r) => r.fresh));
    expect(text).toContain('"origin":"import"');
    expect(text).toContain('"origin":"initial"');
  });

  test('façade de groupe : même résultat que l ancienne chaîne, pour chaque fiche et paire de versions', async () => {
    const rows = (await db.admin.query(
      `with ids as (
         select (select id from public.patient where base_id = $1 order by patient_code limit 1) as patient_id,
                (select e.id from public.encounter e join public.patient p on p.id = e.patient_id
                  where p.base_id = $1 and e.group_section_key is null order by p.patient_code, e.encounter_type limit 1) as plain_id,
                (select e.id from public.encounter e join public.patient p on p.id = e.patient_id
                  where p.base_id = $1 and e.group_section_key is not null order by p.patient_code limit 1) as group_id
       ), recs as (
         select 'patient' as kind, ids.patient_id as id, d.data, null::text as etype
           from ids, jsonb_array_elements($5::jsonb) d(data)
         union all
         select 'encounter', r.id, d.data, t.t
           from ids cross join lateral (values (ids.plain_id), (ids.group_id)) r(id)
           cross join jsonb_array_elements($5::jsonb) d(data)
           cross join unnest(array[null, 'consultation', 'hospitalisation']) t(t)
       ), ${PAIRS}
       select r.kind, r.data, r.etype, pairs.h::text as h, pairs.a::text as a,
              public.${GROUP}(r.kind, r.id, $1, 1, 1, pairs.h, pairs.a, r.data, 'draft', $4, '2026-09-01', r.etype) as fresh,
              public.${GROUP}_old(r.kind, r.id, $1, 1, 1, pairs.h, pairs.a, r.data, 'draft', $4, '2026-09-01', r.etype) as old
         from recs r cross join pairs`,
      [baseId, v1, v2, alice, JSON.stringify([...DIRECT_DATA, ...OCCURRENCES])])).rows as Array<{
        kind: string; data: unknown; etype: string | null; h: string | null; a: string | null; fresh: unknown; old: unknown }>;
    expect(rows.length).toBe((DIRECT_DATA.length + OCCURRENCES.length) * 7 * PAIR_COUNT);
    for (const r of rows) {
      expect(r.fresh, `${r.kind} ${JSON.stringify(r.data)} ${r.etype} ${r.h} ${r.a}`).toEqual(r.old);
    }
    const text = JSON.stringify(rows.map((r) => r.fresh));
    expect(text).toContain('"applicability_reason":"repeatable_group"');
    expect(text).toContain('"origin":"import"');
  });

  test('parcours complet sous RLS : lectures de fiche patient et de visite inchangées', async () => {
    const readAll = async () => {
      const ids = (await db.admin.query(
        `select 'p' as k, p.id from public.patient p where p.base_id = $1
         union all
         select 'e', e.id from public.encounter e join public.patient p on p.id = e.patient_id where p.base_id = $1
         order by 1, 2`, [baseId])).rows as Array<{ k: string; id: string }>;
      return db.asUser(alice, async (c) => {
        const out: unknown[] = [];
        for (const r of ids) {
          const fn = r.k === 'p' ? 'read_patient_form_context' : 'read_encounter_form_context';
          out.push((await c.query(`select public.${fn}($1, $2) as r`, [baseId, r.id])).rows[0].r);
        }
        return out;
      });
    };
    const fresh = await readAll();
    await swapToOld();
    let old: unknown[];
    try {
      old = await readAll();
    } finally {
      await swapBack();
    }
    expect(fresh.length).toBe(PATIENTS_V1.length * 2 * 4);
    expect(fresh).toEqual(old);
    const text = JSON.stringify(fresh);
    expect(text).toContain('"applicability_reason":"repeatable_group"');
    expect(text).toContain('"origin":"correction"');
    expect(text).toContain('"origin":"completion"');
  });

  test('ouvrir une fiche ne refait plus le même travail', async () => {
    const pid = (await db.admin.query(
      "select id from public.patient where base_id = $1 and template_version_id = $2 order by patient_code limit 1",
      [baseId, v2])).rows[0].id as string;
    const eid = (await db.admin.query(
      `select e.id from public.encounter e join public.patient p on p.id = e.patient_id
        where p.base_id = $1 and e.template_version_id = $2 and e.group_section_key is null
        order by p.patient_code, e.encounter_type limit 1`,
      [baseId, v2])).rows[0].id as string;
    const countCalls = async (fn: string, id: string) => db.asUser(alice, async (c) => {
      await c.query('reset role');
      await c.query("set local track_functions = 'all'");
      await c.query('set local role authenticated');
      await c.query(`select public.${fn}($1, $2)`, [baseId, id]);
      const rows = (await c.query(
        `select funcname, sum(calls)::int as n from pg_stat_xact_user_functions
          where funcname in ('visibility_hidden_fields', 'form_preparation_source_definition', 'template_section_field_keys')
          group by funcname`)).rows as Array<{ funcname: string; n: number }>;
      return Object.fromEntries(rows.map((r) => [r.funcname, r.n])) as Record<string, number>;
    });
    const freshPatient = await countCalls('read_patient_form_context', pid);
    const freshEncounter = await countCalls('read_encounter_form_context', eid);
    await swapToOld();
    let oldPatient: Record<string, number>;
    let oldEncounter: Record<string, number>;
    try {
      oldPatient = await countCalls('read_patient_form_context', pid);
      oldEncounter = await countCalls('read_encounter_form_context', eid);
    } finally {
      await swapBack();
    }
    // Fiche sur la version active : une évaluation des règles et une définition du formulaire.
    expect(freshPatient.visibility_hidden_fields).toBe(1);
    expect(freshPatient.form_preparation_source_definition).toBe(1);
    expect(oldPatient.visibility_hidden_fields).toBeGreaterThanOrEqual(3);
    expect(oldPatient.form_preparation_source_definition).toBe(2);
    // Visite : les clés des groupes répétables ne sont plus relues champ par champ dans le
    // contexte (les appels restants viennent du filtre final, inchangé).
    expect(freshEncounter.template_section_field_keys).toBeLessThan(oldEncounter.template_section_field_keys);
    expect(freshEncounter.visibility_hidden_fields).toBe(1);
  });
});
