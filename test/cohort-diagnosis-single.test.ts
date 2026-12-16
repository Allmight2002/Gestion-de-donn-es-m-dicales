// L34 — cohortes sur une variable Diagnostic a VALEUR UNIQUE.
//
// La valeur enregistree est un couple {code, label}. Avant L34, `jsonb_matches` comparait sa
// representation JSON entiere au code fourni : « est » et « figure dans » ne retenaient
// personne, et « n'est pas » retenait TOUT LE MONDE, y compris les patients portant le
// diagnostic a exclure. Ces tests verrouillent la correction, et prouvent qu'une cohorte figee
// avant la migration ne bouge pas.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Client } from 'pg';
import { startTestDb, type TestDb } from './harness/db.js';

const L34_MIGRATION = '20261216200000_l34_jsonb_matches_code.sql';

const PREVIEW = 'select * from public.cohort_preview($1, $2::jsonb, false)';
const SNAPSHOT = 'select * from public.create_cohort_snapshot($1, $2, $3::jsonb, false)';

const TB = { code: 'A15', label: 'Tuberculose respiratoire' };
const VIH = { code: 'B20', label: 'Maladie due au VIH' };

type Op = 'eq' | 'neq' | 'in';
const filtre = (op: Op, value: string | string[]) =>
  JSON.stringify({ conditions: [{ scope: 'encounter', field: 'diag_principal', op, value }] });

interface Ctx {
  db: TestDb;
  alice: string;
  base: string;
  version: string;
}

const rowsAs = (ctx: Ctx, sql: string, params?: unknown[]) =>
  ctx.db.asUser(ctx.alice, async (client: Client) => (await client.query(sql, params)).rows);

/** Base de demonstration, avec une variable Diagnostic a valeur unique au niveau rencontre. */
async function setup(db: TestDb): Promise<Ctx> {
  const alice = (await db.admin.query("select id from auth.users where email='alice@demo.test'")).rows[0].id;
  const row = (await db.admin.query(
    'select id, current_template_version_id from public.base order by created_at limit 1',
  )).rows[0];
  await db.admin.query(
    `insert into public.template_field
       (template_version_id, field_key, label, scope, section, type, is_multiple,
        required, display_order, allow_missing_codes)
     values ($1, 'diag_principal', 'Diagnostic principal', 'encounter', 'clinique', 'terminology',
             false, false, 1960, true)`,
    [row.current_template_version_id],
  );
  return { db, alice, base: row.id, version: row.current_template_version_id };
}

/** Patient fictif et sa rencontre ; `diag` undefined = cle absente. */
async function addCase(ctx: Ctx, code: string, diag?: unknown) {
  const patient = (await ctx.db.admin.query(
    'insert into public.patient(base_id, patient_code, template_version_id, data) values($1,$2,$3,$4) returning id',
    [ctx.base, code, ctx.version, JSON.stringify({ sexe: 'M', birth_year: 1990 })],
  )).rows[0].id;
  await ctx.db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data)
     values($1, $2, 'consultation', '2026-12-16', $3)`,
    [patient, ctx.version, JSON.stringify(diag === undefined ? {} : { diag_principal: diag })],
  );
}

async function preview(ctx: Ctx, op: Op, value: string | string[]) {
  const row = (await rowsAs(ctx, PREVIEW, [ctx.base, filtre(op, value)]))[0];
  return { patients: Number(row.patient_count), encounters: Number(row.encounter_count) };
}

async function frozen(ctx: Ctx, name: string, op: Op, value: string | string[]) {
  return (await rowsAs(ctx, SNAPSHOT, [ctx.base, name, filtre(op, value)]))[0].id as string;
}

/** Patients L34 d'une cohorte figee (les patients de demonstration sont ecartes). */
async function l34Members(ctx: Ctx, cohortId: string) {
  return (await rowsAs(
    ctx,
    `select p.patient_code from public.cohort_member m join public.patient p on p.id = m.patient_id
     where m.cohort_id = $1 and p.patient_code like 'L34-%' order by p.patient_code`,
    [cohortId],
  )).map((r: { patient_code: string }) => r.patient_code);
}

async function memberCounts(ctx: Ctx, cohortId: string) {
  const count = async (table: string) => Number((await rowsAs(
    ctx, `select count(*)::int as n from public.${table} where cohort_id=$1`, [cohortId],
  ))[0].n);
  return { patients: await count('cohort_member'), encounters: await count('cohort_encounter_member') };
}

describe('L34 — variable Diagnostic a valeur unique', () => {
  let ctx: Ctx;

  beforeAll(async () => {
    ctx = await setup(await startTestDb({ seed: true }));
    await addCase(ctx, 'L34-A', TB);
    await addCase(ctx, 'L34-B', VIH);
    await addCase(ctx, 'L34-C', { __missing__: 'non_fait' });
    await addCase(ctx, 'L34-D'); // cle absente
    await addCase(ctx, 'L34-E', { raw: 'tuberculose ?', coding: { status: 'unmatched' } });
  });

  afterAll(async () => {
    await ctx?.db.stop();
  });

  test('« est » retient le patient portant le code, et lui seul', async () => {
    expect(await l34Members(ctx, await frozen(ctx, 'L34 est TB', 'eq', TB.code))).toEqual(['L34-A']);
    expect((await preview(ctx, 'eq', TB.code)).encounters).toBe(1);
    expect((await preview(ctx, 'eq', 'CODE-ABSENT')).encounters).toBe(0);
  });

  test('« figure dans » compare les codes de la liste', async () => {
    expect(await l34Members(ctx, await frozen(ctx, 'L34 dans', 'in', [TB.code, VIH.code])))
      .toEqual(['L34-A', 'L34-B']);
    expect((await preview(ctx, 'in', [VIH.code])).encounters).toBe(1);
  });

  // Le cas dangereux d'avant L34 : « n'est pas » retenait aussi les porteurs du diagnostic.
  test('« n est pas » exclut les porteurs, la donnee manquante et le texte non code', async () => {
    const members = await l34Members(ctx, await frozen(ctx, 'L34 n est pas TB', 'neq', TB.code));
    // A porte TB ; C est « non fait » et E n'est pas code : ni l'un ni l'autre n'est « un autre
    // diagnostic ». D n'a aucune valeur : comme avant L34 et comme « ne porte aucun de ».
    expect(members).toEqual(['L34-B', 'L34-D']);
  });

  test('un code de donnee manquante ne correspond a aucune comparaison de code', async () => {
    for (const op of ['eq', 'neq'] as const) {
      const members = await l34Members(ctx, await frozen(ctx, `L34 manquant ${op}`, op, 'non_fait'));
      expect(members).not.toContain('L34-C');
    }
    expect(await l34Members(ctx, await frozen(ctx, 'L34 manquant in', 'in', ['non_fait']))).toEqual([]);
  });

  test('l apercu et le figeage rendent la meme population', async () => {
    for (const [op, value] of [['eq', TB.code], ['neq', TB.code], ['in', [TB.code, VIH.code]]] as const) {
      const annonce = await preview(ctx, op, value as string | string[]);
      const fige = await memberCounts(ctx, await frozen(ctx, `L34 egalite ${op}`, op, value as string | string[]));
      expect(fige).toEqual(annonce);
    }
  });

  test('les variables scalaires gardent leur comportement', async () => {
    const one = (data: unknown, op: Op, value: string | string[]) => ctx.db.admin.query(
      'select public.jsonb_matches($1::jsonb, $2::jsonb) as result',
      [JSON.stringify({ sexe: data }), JSON.stringify([{ field: 'sexe', op, value }])],
    ).then((r) => r.rows[0].result as boolean);
    expect(await one('M', 'eq', 'M')).toBe(true);
    expect(await one('F', 'neq', 'M')).toBe(true);
    expect(await one('M', 'neq', 'M')).toBe(false);
    expect(await one('F', 'in', ['F', 'M'])).toBe(true);
  });
});

describe('L34 — une cohorte figee avant la migration ne bouge pas', () => {
  let ctx: Ctx;

  beforeAll(async () => {
    ctx = await setup(await startTestDb({ seed: true, beforeMigration: L34_MIGRATION }));
    await addCase(ctx, 'L34-A', TB);
    await addCase(ctx, 'L34-B', VIH);
  });

  afterAll(async () => {
    await ctx?.db.stop();
  });

  test('les membres figes restent ceux calcules avec l ancienne comparaison', async () => {
    // Avant L34 : « n'est pas TB » retient aussi A, qui porte TB. C'est le defaut corrige.
    const cohort = await frozen(ctx, 'L34 figee avant', 'neq', TB.code);
    const before = await memberCounts(ctx, cohort);
    expect(await l34Members(ctx, cohort)).toEqual(['L34-A', 'L34-B']);
    const previewBefore = await preview(ctx, 'neq', TB.code);

    await ctx.db.admin.query(readFileSync(`supabase/migrations/${L34_MIGRATION}`, 'utf8'));

    // La cohorte figee est enregistree, pas recalculee : rien ne bouge.
    expect(await memberCounts(ctx, cohort)).toEqual(before);
    expect(await l34Members(ctx, cohort)).toEqual(['L34-A', 'L34-B']);
    // Le meme critere, recalcule, exclut desormais le porteur de TB.
    const previewAfter = await preview(ctx, 'neq', TB.code);
    expect(previewAfter.encounters).toBe(previewBefore.encounters - 1);
    expect(await l34Members(ctx, await frozen(ctx, 'L34 figee apres', 'neq', TB.code))).toEqual(['L34-B']);
  });
});
