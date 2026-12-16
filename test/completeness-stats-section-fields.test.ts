// Statistiques de complétude (20261217010000) : les variables de chaque bloc sont
// calculées une fois au lieu d'appeler `template_section_field_keys` pour chaque valeur
// de visite, les tests de valeur sont écrits en expression et les données des fiches
// sont lues une fois. Vérifie que le résultat est exactement celui de l'ancienne définition (prise
// telle quelle dans 20260918191752), pour les trois modes, lu sous RLS, et qu'aucune
// fonction n'est plus appelée par valeur. Données entièrement fictives.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let v1: string;
let v2: string;
let baseId: string;

// Ancienne définition, prise telle quelle dans la migration d'origine et renommée.
function oldStats(): string {
  const text = readFileSync(new URL('../supabase/migrations/20260918191752_repeatable_groups.sql', import.meta.url), 'utf8');
  const header = 'create or replace function public.base_completeness_stats(';
  const start = text.indexOf(header);
  const end = text.indexOf('\n$$;', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end + 4).replace(header, 'create function public.base_completeness_stats_old(');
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

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  alice = (await db.admin.query("select id from auth.users where email='alice@demo.test'")).rows[0].id as string;
  const templateId = (await db.admin.query(
    "insert into public.template(name, owner_user_id, is_global) values ('Statistiques completude',$1,false) returning id",
    [alice])).rows[0].id as string;
  // V1 porte pf (retiré en V2) ; V2 ajoute pg et rend pe conditionnel.
  v1 = await publishVersion(templateId, 1,
    [...COMMON, { key: 'pf', scope: 'patient', section: 'p0', required: true }], COMMON_RULES);
  v2 = await publishVersion(templateId, 2,
    [...COMMON, { key: 'pg', scope: 'patient', section: 'p0', required: true }],
    [...COMMON_RULES, show('pa', 'non', { field: 'pe' })]);
  baseId = (await db.admin.query(
    "insert into public.base(name, owner_user_id, current_template_version_id) values ('Statistiques completude',$1,$2) returning id",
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
     select $1, 'STA-' || lpad(d.ord::text, 3, '0'), (d.p ->> 'version')::uuid, d.p -> 'data'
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

  // Une occurrence et une visite enregistrées avec une donnée manquante codée, et un
  // patient supprimé, pour couvrir les trois comptes et le filtre de suppression.
  await db.admin.query(
    `update public.encounter set data = data || '{"gw": {"__missing__": "inconnu"}}'
      where id = (select e.id from public.encounter e join public.patient p on p.id = e.patient_id
                   where p.base_id = $1 and e.group_section_key = 'g0' order by p.patient_code limit 1)`, [baseId]);
  await db.admin.query(
    `update public.patient set deleted_at = now()
      where id = (select id from public.patient where base_id = $1 order by patient_code desc limit 1)`, [baseId]);
  await db.admin.query(oldStats());
  await db.admin.query('grant execute on function public.base_completeness_stats_old(uuid, text) to authenticated');
  await db.admin.query('analyze');
}, 300_000);

afterAll(async () => { await db?.stop(); });

type Item = Record<string, unknown>;
const sorted = (items: Item[]) => [...items].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

describe('statistiques de complétude d une base', () => {
  test.each(['historical', 'current', 'both'])('mode %s : même résultat que l ancienne définition, lu sous RLS', async (mode) => {
    const { fresh, old } = await db.asUser(alice, async (c) => ({
      fresh: (await c.query('select public.base_completeness_stats($1, $2) r', [baseId, mode])).rows[0].r as Item[],
      old: (await c.query('select public.base_completeness_stats_old($1, $2) r', [baseId, mode])).rows[0].r as Item[],
    }));
    expect(sorted(fresh)).toEqual(sorted(old));
    // Même ordre, aux égalités de tri près : les mêmes clés de tri se suivent.
    const key = (i: Item) => `${i.mode}|${i.label}|${i.versionNumber}`;
    expect(fresh.map(key)).toEqual(old.map(key));
    // Garde-fous : variables de visite simple, de groupe répétable et de patient présentes,
    // avec des totaux non nuls.
    const keys = new Set(fresh.map((i) => i.fieldKey));
    for (const k of ['pb', 'eb', 'ec', 'gv', 'gw']) expect(keys.has(k), k).toBe(true);
    expect(fresh.some((i) => i.fieldKey === 'gw' && Number(i.missingCoded) > 0)).toBe(true);
    expect(fresh.some((i) => i.fieldKey === 'eb' && Number(i.total) > 0)).toBe(true);
  });

  test('aucune fonction n est plus appelée pour chaque valeur', async () => {
    const counts = async () => Object.fromEntries((await db.admin.query(
      `select funcname, calls from pg_stat_xact_user_functions
        where funcname in ('template_section_field_keys', 'rule_value_present', 'value_missing_code')`))
      .rows.map((r) => [r.funcname as string, Number(r.calls)]));
    const FNS = ['template_section_field_keys', 'rule_value_present', 'value_missing_code'];
    const calls = async (fn: string) => {
      try {
        await db.admin.query('begin');
        await db.admin.query("set local track_functions = 'all'");
        const start = await counts();
        await db.admin.query(`select public.${fn}($1, 'both')`, [baseId]);
        const end = await counts();
        return Object.fromEntries(FNS.map((f) => [f, (end[f] ?? 0) - (start[f] ?? 0)]));
      } finally {
        await db.admin.query('rollback');
      }
    };
    const before = await calls('base_completeness_stats_old');
    for (const f of FNS) expect(before[f], f).toBeGreaterThan(50);
    expect(await calls('base_completeness_stats')).toEqual(Object.fromEntries(FNS.map((f) => [f, 0])));
  });
});
