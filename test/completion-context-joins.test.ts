// Préparation du formulaire pour la complétude (20261217030000) : `completion_version_context`
// construit les masques `hiders` avec des bits posés puis réunis, agrège les blocs de chaque
// variable une fois, remplace la jointure sur `a ou b` par deux jointures par égalité et lit
// `template_field` une seule fois. Vérifie que le JSON rendu est identique, au caractère
// près, à celui de l'ancienne définition (prise telle quelle dans sa migration d'origine),
// en administrateur et en utilisateur sous RLS, sur une version publiée et sur des
// structures tirées au hasard (blocs imbriqués, groupes répétables, variables rattachées par
// identifiant ou par clé, règles en cascade, en cycle ou vers une cible inconnue). Données
// entièrement fictives.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let templateId: string;
const versions: string[] = [];

function oldBody(): string {
  const text = readFileSync(
    new URL('../supabase/migrations/20261005090000_completion_queue_version_context.sql', import.meta.url), 'utf8');
  const header = 'create or replace function public.completion_version_context(';
  const start = text.indexOf(header);
  const end = text.indexOf('$$;', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end + 3).replace(header, 'create or replace function public.completion_version_context_old(');
}

// Générateur pseudo-aléatoire reproductible.
function rng(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

const show = (driver: string, value: string, target: Record<string, string>) => ({
  if: { field: driver, operator: 'equals', value },
  then: { ...target, operator: 'visible' },
});

async function newVersion(number: number) {
  return (await db.admin.query(
    "insert into public.template_version(template_id, version_number, status, created_by) values ($1,$2,'draft',$3) returning id",
    [templateId, number, alice])).rows[0].id as string;
}

// Version publiée par le chemin normal, triggers et contrôles compris.
async function publishedVersion() {
  const version = await newVersion(1);
  await db.admin.query(
    `insert into public.template_section(template_version_id, section_key, label, display_order, is_repeatable)
     values ($1,'p0','Fiche',0,false), ($1,'p1','Bloc',1,false), ($1,'e0','Visite',2,false),
            ($1,'e1','Bloc visite',3,false), ($1,'g0','Groupe',4,true)`, [version]);
  await db.admin.query(
    `insert into public.template_section(template_version_id, section_key, label, display_order, is_repeatable, parent_section_id)
     select $1, x.k, 'Sous-bloc', x.o, x.r, s.id
       from public.template_section s
       join (values ('p1', 'p1c', 0, false), ('e1', 'e1c', 0, false), ('e1', 'e1r', 1, true)) x(parent, k, o, r)
         on s.section_key = x.parent
      where s.template_version_id = $1`, [version]);
  const fields = [
    ['pa', 'patient', 'p0', true, null], ['pb', 'patient', 'p0', false, null], ['pc', 'patient', 'p1', true, null],
    ['pd', 'patient', 'p1c', false, null], ['pe', 'patient', 'p0', true, null],
    ['ea', 'encounter', 'e0', true, null], ['eb', 'encounter', 'e0', false, ['suivi']], ['ec', 'encounter', 'e1', true, []],
    ['ed', 'encounter', 'e0', false, ['suivi', 'consultation']], ['ee', 'encounter', 'e1c', true, null],
    ['er', 'encounter', 'e1r', false, null], ['gv', 'encounter', 'g0', true, null],
    ['n1', 'encounter', 'e0', false, null], ['n2', 'encounter', 'e0', false, null],
  ];
  await db.admin.query(
    `insert into public.template_field(template_version_id, field_key, label, scope, section, type, required, display_order, encounter_types)
     select $1, f.k, 'Libelle ' || f.k, f.s, f.sec, case when f.k in ('n1','n2') then 'integer' else 'text' end,
            f.req, f.o, f.types
       from jsonb_to_recordset($2::jsonb) as f(k text, s text, sec text, req boolean, types text[], o integer)`,
    [version, JSON.stringify(fields.map(([k, s, sec, req, types], o) => ({ k, s, sec, req, types, o })))]);
  // Variable calculée : exclue des variables proposées, mais présente dans les blocs.
  await db.admin.query(
    `insert into public.template_field(template_version_id, field_key, label, scope, section, type, required, display_order, formula)
     values ($1, 'somme', 'Somme', 'encounter', 'e0', 'integer', false, 99, 'n1 + n2')`, [version]);
  const rules = [
    show('pd', 'x', { field: 'pe' }), show('pb', 'oui', { section: 'p1' }), show('pa', 'oui', { field: 'pb' }),
    show('ed', 'oui', { field: 'eb' }), show('ec', 'c', { field: 'ed' }), show('ea', 'oui', { section: 'e1' }),
  ];
  await db.admin.query(
    `insert into public.validation_rule(template_version_id, rule, message, severity)
     select $1, r.r, 'Regle fictive', 'block' from jsonb_array_elements($2::jsonb) with ordinality as r(r, o) order by r.o`,
    [version, JSON.stringify(rules)]);
  await db.asUser(alice, (c) => c.query('select public.publish_template_version($1)', [version]));
  return version;
}

// Structure tirée au hasard, écrite sans les contrôles d'édition (triggers suspendus) pour
// couvrir aussi ce qu'ils refuseraient : cycles, cibles inconnues, rattachements croisés.
async function randomVersion(number: number, seed: number, nSections: number, nFields: number, nRules: number) {
  const r = rng(seed);
  const version = await newVersion(number);
  await db.admin.query('begin');
  try {
    await db.admin.query('set local session_replication_role = replica');
    const sections: { key: string; id: string }[] = [];
    for (let i = 0; i < nSections; i += 1) {
      const parent = i > 0 && r(3) > 0 ? sections[r(sections.length)].id : null;
      const id = (await db.admin.query(
        `insert into public.template_section(template_version_id, section_key, label, display_order, is_repeatable, parent_section_id)
         values ($1, $2, 'Bloc fictif', $3, $4, $5) returning id`,
        [version, `s${i}`, i, r(4) === 0, parent])).rows[0].id as string;
      sections.push({ key: `s${i}`, id });
    }
    const keys: string[] = [];
    for (let i = 0; i < nFields; i += 1) {
      const key = `f${i}`;
      keys.push(key);
      const how = r(5); // 0 : aucun bloc ; 1 : clé ; 2 : identifiant ; 3 : les deux ; 4 : deux blocs différents
      const a = sections[r(sections.length)];
      const b = sections[r(sections.length)];
      const section = how === 1 || how === 3 ? a.key : how === 4 ? b.key : null;
      const sectionId = how === 2 || how === 3 || how === 4 ? a.id : null;
      const types = [null, [], ['suivi'], ['suivi', 'consultation']][r(4)];
      const formula = i > 0 && r(10) === 0 ? 'f0' : null;
      await db.admin.query(
        `insert into public.template_field(template_version_id, field_key, label, scope, section, section_id, type, required,
                                           display_order, encounter_types, formula)
         values ($1, $2, $3, $4, $5, $6, case when $10::text is null then 'text' else 'integer' end, $7, $8, $9, $10)`,
        [version, key, r(6) === 0 ? key : `Libelle ${key}`, r(2) === 0 ? 'patient' : 'encounter', section, sectionId,
         r(2) === 0, r(5), types, formula]);
    }
    const rules: unknown[] = [];
    for (let i = 0; i < nRules; i += 1) {
      const driver = r(15) === 0 ? 'inconnue' : keys[r(keys.length)];
      const kind = r(10);
      if (kind < 5) rules.push(show(driver, 'oui', { field: r(15) === 0 ? 'absente' : keys[r(keys.length)] }));
      else if (kind < 9) rules.push(show(driver, 'oui', { section: r(15) === 0 ? 'absent' : sections[r(sections.length)].key }));
      else rules.push({ if: { field: driver, operator: 'equals', value: 'oui' }, then: { field: keys[r(keys.length)], operator: 'required' } });
    }
    await db.admin.query(
      `insert into public.validation_rule(template_version_id, rule, message, severity)
       select $1, r.r, 'Regle fictive', 'block' from jsonb_array_elements($2::jsonb) with ordinality as r(r, o) order by r.o`,
      [version, JSON.stringify(rules)]);
    await db.admin.query('commit');
  } catch (e) {
    await db.admin.query('rollback');
    throw e;
  }
  return version;
}

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  alice = (await db.admin.query("select id from auth.users where email='alice@demo.test'")).rows[0].id as string;
  templateId = (await db.admin.query(
    "insert into public.template(name, owner_user_id, is_global) values ('Contexte fictif',$1,false) returning id",
    [alice])).rows[0].id as string;
  versions.push(await publishedVersion());
  const sizes: [number, number, number][] = [[4, 10, 6], [8, 30, 25], [15, 60, 60], [25, 120, 150], [3, 5, 0], [10, 40, 80]];
  for (const [i, [s, f, n]] of sizes.entries()) versions.push(await randomVersion(i + 2, 1000 + i, s, f, n));
  await db.admin.query(oldBody());
  await db.admin.query('grant execute on function public.completion_version_context_old(uuid) to authenticated');
}, 300_000);

afterAll(async () => { await db?.stop(); });

const compare = `
  select v.id, public.completion_version_context(v.id)::text as now,
         public.completion_version_context_old(v.id)::text as before
    from unnest($1::uuid[]) v(id)`;

describe('completion_version_context : même JSON que l\'ancienne définition', () => {
  test('en administrateur, sur chaque version', async () => {
    const rows = (await db.admin.query(compare, [versions])).rows;
    expect(rows).toHaveLength(versions.length);
    for (const row of rows) expect(row.now, row.id).toBe(row.before);
  });

  test('en utilisateur sous RLS, sur chaque version et sur une version illisible', async () => {
    const other = (await db.admin.query("select id from auth.users where email <> 'alice@demo.test' order by email limit 1")).rows[0].id as string;
    for (const user of [alice, other]) {
      const rows = (await db.asUser(user, (c) => c.query(compare, [versions]))).rows;
      for (const row of rows) expect(row.now, `${user} ${row.id}`).toBe(row.before);
    }
  });

  test('les versions couvrent cascades, blocs multiples, groupes répétables et variables calculées', async () => {
    const stats = (await db.admin.query(`
      select count(*) filter (where length(replace(f ->> 'hiders', '0', '')) > 1) as multi_hiders,
             count(*) filter (where jsonb_array_length(f -> 'sections') > 1) as multi_sections,
             count(*) filter (where (f ->> 'inRepeatable')::boolean) as repeatable,
             count(*) filter (where not f ? 'hiders') as never_hidden
        from unnest($1::uuid[]) v(id),
             jsonb_each(public.completion_version_context(v.id) -> 'fieldsByScope') s(scope, fields),
             jsonb_array_elements(s.fields) f`, [versions])).rows[0];
    expect(Number(stats.multi_hiders)).toBeGreaterThan(10);
    expect(Number(stats.multi_sections)).toBeGreaterThan(5);
    expect(Number(stats.repeatable)).toBeGreaterThan(5);
    expect(Number(stats.never_hidden)).toBeGreaterThan(5);
    const published = (await db.admin.query('select public.completion_version_context($1) c', [versions[0]])).rows[0].c;
    expect(published.fieldsByScope.encounter.map((f: { key: string }) => f.key)).not.toContain('somme');
  });
});
