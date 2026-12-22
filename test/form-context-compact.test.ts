// Lecture compacte du contexte d'une fiche (20261222120000) : même contexte que les
// lectures complètes, sans les copies de définition du formulaire que l'application ne lit
// pas. Vérifie, sous RLS et pour chaque fiche et visite, que la lecture compacte est
// exactement la lecture complète privée de ces seules clés (empreinte comprise), que les
// droits sont ceux de la lecture complète, et ce que l'on gagne en taille. Données fictives.
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let v1: string;
let v2: string;
let baseId: string;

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
  await db.admin.query('analyze');
}, 300_000);

afterAll(async () => { await db?.stop(); });

type Context = Record<string, unknown> & { fields: Array<Record<string, unknown>> };
// Ce que la lecture compacte doit être : la lecture complète sans les copies de définition.
function stripped(full: Context): Context {
  const header = (d: unknown) => {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return d;
    const { definitionRevision, version } = d as Record<string, unknown>;
    return {
      ...(definitionRevision === undefined ? {} : { definitionRevision }),
      ...(version === undefined ? {} : { version }),
    };
  };
  return {
    ...full,
    historical_definition: header(full.historical_definition),
    active_definition: header(full.active_definition),
    fields: full.fields.map(({ definition: _d, active_definition: _a, ...rest }) => rest),
  };
}

async function recordIds() {
  return (await db.admin.query(
    `select 'p' as k, p.id from public.patient p where p.base_id = $1
     union all
     select 'e', e.id from public.encounter e join public.patient p on p.id = e.patient_id where p.base_id = $1
     order by 1, 2`, [baseId])).rows as Array<{ k: string; id: string }>;
}

describe('lecture compacte du contexte d une fiche', () => {
  test('sous RLS : la lecture complète sans ses seules copies de définition', async () => {
    const ids = await recordIds();
    const pairs = await db.asUser(alice, async (c) => {
      const out: Array<{ full: Context; compact: Context }> = [];
      for (const r of ids) {
        const fn = r.k === 'p' ? 'read_patient_form_context' : 'read_encounter_form_context';
        const full = (await c.query(`select public.${fn}($1, $2) as r`, [baseId, r.id])).rows[0].r as Context;
        const compact = (await c.query(`select public.${fn}_compact($1, $2) as r`, [baseId, r.id])).rows[0].r as Context;
        out.push({ full, compact });
      }
      return out;
    });
    expect(pairs.length).toBe(PATIENTS_V1.length * 2 * 4);
    for (const { full, compact } of pairs) {
      expect(compact).toEqual(stripped(full));
      // Ce que l'application lit reste là, à l'identique.
      expect(compact.context_fingerprint).toBe(full.context_fingerprint);
      expect((compact.active_definition as { version: { id: string } }).version.id)
        .toBe((full.active_definition as { version: { id: string } }).version.id);
      expect(compact.fields.map((f) => [f.field_key, f.definition_state, f.applicability, f.applicability_reason]))
        .toEqual(full.fields.map((f) => [f.field_key, f.definition_state, f.applicability, f.applicability_reason]));
      expect(compact.fields.every((f) => !('definition' in f) && !('active_definition' in f))).toBe(true);
    }
    // Garde-fou : la fixture exerce des fiches sur une ancienne version et des occurrences.
    expect(pairs.some(({ full }) => full.record_definition_revision === v1)).toBe(true);
    expect(JSON.stringify(pairs.map((p) => p.compact))).toContain('"applicability_reason":"repeatable_group"');
  });

  test('mêmes droits que la lecture complète', async () => {
    const pid = (await db.admin.query(
      'select id from public.patient where base_id = $1 order by patient_code limit 1', [baseId])).rows[0].id as string;
    const bob = (await db.admin.query("select id from auth.users where email='bob@demo.test'")).rows[0].id as string;
    const errorOf = async (uid: string, fn: string) => db.asUser(uid, async (c) => {
      try {
        await c.query('savepoint s');
        await c.query(`select public.${fn}($1, $2)`, [baseId, pid]);
        return null;
      } catch (e) {
        await c.query('rollback to savepoint s');
        return (e as Error).message;
      }
    });
    const full = await errorOf(bob, 'read_patient_form_context');
    expect(full).not.toBeNull();
    expect(await errorOf(bob, 'read_patient_form_context_compact')).toBe(full);
    // Le rôle anonyme ne peut appeler ni l'une ni l'autre.
    const anon = (await db.admin.query(
      `select has_function_privilege('anon', 'public.read_patient_form_context_compact(uuid, uuid)', 'execute') as p,
              has_function_privilege('anon', 'public.read_encounter_form_context_compact(uuid, uuid)', 'execute') as e,
              has_function_privilege('anon', 'public.form_record_context_compact(jsonb)', 'execute') as h`)).rows[0];
    expect(anon).toEqual({ p: false, e: false, h: false });
    // Les lectures compactes ne contournent rien : elles s'exécutent avec les droits de l'appelant.
    const definer = (await db.admin.query(
      `select bool_or(prosecdef) as d from pg_proc
        where pronamespace = 'public'::regnamespace
          and proname in ('read_patient_form_context_compact', 'read_encounter_form_context_compact', 'form_record_context_compact')`,
    )).rows[0].d;
    expect(definer).toBe(false);
  });

  test('cas limites de la réduction', async () => {
    const compact = async (value: unknown) => (await db.admin.query(
      'select public.form_record_context_compact($1::jsonb) as r', [JSON.stringify(value)])).rows[0].r;
    expect((await db.admin.query('select public.form_record_context_compact(null) as r')).rows[0].r).toBeNull();
    expect(await compact([1, 2])).toEqual([1, 2]);
    expect(await compact({ a: 1 })).toEqual({ a: 1 });
    expect(await compact({ fields: [], active_definition: null })).toEqual({ fields: [], active_definition: null });
    expect(await compact({ fields: [{ field_key: 'x', definition: { a: 1 }, active_definition: null, value: 2 }, 'y'] }))
      .toEqual({ fields: [{ field_key: 'x', value: 2 }, 'y'] });
    // L'ordre des champs est celui du contexte complet, pas un ordre de clés.
    expect(await compact({ fields: [{ field_key: 'z', definition: {} }, { field_key: 'a' }, { field_key: 'm' }] }))
      .toEqual({ fields: [{ field_key: 'z' }, { field_key: 'a' }, { field_key: 'm' }] });
    expect(await compact({ historical_definition: { definitionRevision: 'r', version: { id: 'v' }, fields: [1], sections: [] } }))
      .toEqual({ historical_definition: { definitionRevision: 'r', version: { id: 'v' } } });
  });

  test('taille : la fiche transite sans les copies du formulaire', async () => {
    const pid = (await db.admin.query(
      'select id from public.patient where base_id = $1 order by patient_code limit 1', [baseId])).rows[0].id as string;
    const [full, compact] = await db.asUser(alice, async (c) => Promise.all([
      c.query('select public.read_patient_form_context($1, $2)::text as r', [baseId, pid]),
      c.query('select public.read_patient_form_context_compact($1, $2)::text as r', [baseId, pid]),
    ]).then(([a, b]) => [a.rows[0].r as string, b.rows[0].r as string]));
    expect(compact.length).toBeLessThan(full.length / 2);
    expect(gzipSync(compact).length).toBeLessThan(gzipSync(full).length);
  });
});
