// Règles d'affichage de la file « À compléter » (20261216230000) : `equals`,
// `not_equals` et `in` sont évalués en expression au lieu d'un appel de
// `rule_apply_op` par règle et par dossier. Vérifie, pour chaque opérateur et chaque
// forme de valeur, que le masque des règles déclenchées est exactement celui de
// l'ancienne définition (20261005090000), recopiée ici en référence. Données fictives.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;

// Ancienne définition, recopiée telle quelle.
const OLD_FIRED = (rules: string, data: string) => `
  (select coalesce(string_agg(case
           when d.v is null then '1'
           when jsonb_typeof(d.v) = 'null' then '1'
           when jsonb_typeof(d.v) = 'object' and d.v ? '__missing__' then '1'
           when jsonb_typeof(d.v) = 'string' and (d.v #>> '{}') = '' then '1'
           when jsonb_typeof(d.v) = 'array' and jsonb_array_length(d.v) = 0 then '1'
           when (x.e ->> 'op') = 'contains_any' then
             case when coalesce(not (coalesce((x.e ->> 'valid')::boolean, false)
                                     and public.rule_contains_any_hit(d.v, x.e -> 'value')), false)
                  then '1' else '0' end
           when coalesce(not public.rule_apply_op(x.e ->> 'op', d.v, x.e -> 'value'), false) then '1'
           else '0'
         end, '' order by x.n), '')::varbit
    from jsonb_array_elements(case when jsonb_typeof(${rules}) = 'array' then ${rules} else '[]'::jsonb end)
           with ordinality as x(e, n)
    cross join lateral (select ${data} -> (x.e ->> 'driver') as v) d)`;

const OPS = ['equals', 'not_equals', 'in', 'contains_any', 'greater_than', 'greater_or_equal',
  'less_than', 'less_or_equal', 'inconnu', null];
// Valeurs cibles d'une règle, y compris mal formées.
const TARGETS: unknown[] = ['oui', '', '12', 12, 3.5, true, false, ['oui', 'non'], ['12', 'x'], [], [1, 2],
  { code: 'A01' }, ['A01', 'B02'], null, undefined];
// Valeurs saisies dans le dossier.
const VALUES: unknown[] = ['oui', 'non', 'OUI', ' oui', '12', '012', 12, 12.0, 3.5, true, false, 'true',
  ['oui'], ['A01'], [{ code: 'A01', label: 'Libelle' }], { code: 'A01', label: 'Libelle' },
  { __missing__: 'inconnu' }, '', [], null, undefined, '2026-01-01'];

beforeAll(async () => {
  db = await startTestDb({ seed: false });
}, 300_000);

afterAll(async () => { await db?.stop(); });

describe('règles d affichage évaluées en expression', () => {
  test('même masque que l ancienne définition pour chaque opérateur et chaque valeur', async () => {
    const rules = OPS.flatMap((op) => TARGETS.map((value, i) => {
      const rule: Record<string, unknown> = { driver: `d${i % 3}` };
      if (op !== null) rule.op = op;
      if (value !== undefined) rule.value = value;
      if (op === 'contains_any') rule.valid = Array.isArray(value) && value.length > 0;
      return rule;
    }));
    // Chaque valeur saisie est essayée sous chacun des trois pilotes.
    const records = VALUES.map((_, i) => {
      const r: Record<string, unknown> = {};
      for (let k = 0; k < 3; k += 1) {
        const value = VALUES[(i + k) % VALUES.length];
        if (value !== undefined) r[`d${k}`] = value;
      }
      return r;
    });
    const rows = (await db.admin.query(
      `select r.n,
              public.visibility_fired_rules_in_context($1::jsonb, r.d)::text as now,
              ${OLD_FIRED('$1::jsonb', 'r.d')}::text as old
         from jsonb_array_elements($2::jsonb) with ordinality as r(d, n)`,
      [JSON.stringify(rules), JSON.stringify(records)])).rows as Array<{ n: number; now: string; old: string }>;
    expect(rows.length).toBe(records.length);
    for (const r of rows) expect(r.now, `dossier ${r.n}`).toBe(r.old);
    // La fixture exerce bien des règles déclenchées et non déclenchées.
    expect(rows.some((r) => r.old.includes('1'))).toBe(true);
    expect(rows.some((r) => r.old.includes('0'))).toBe(true);
  });

  test('equals, not_equals et in n appellent plus rule_apply_op', async () => {
    const calls = await db.admin.query('begin').then(async () => {
      try {
        await db.admin.query("set local track_functions = 'all'");
        await db.admin.query(
          `select public.visibility_fired_rules_in_context($1::jsonb, '{"a":"oui","b":"x"}'::jsonb)`,
          [JSON.stringify([
            { driver: 'a', op: 'equals', value: 'oui' },
            { driver: 'a', op: 'not_equals', value: 'oui' },
            { driver: 'b', op: 'in', value: ['x', 'y'] },
            { driver: 'b', op: 'greater_than', value: 'a' },
          ])]);
        return Number((await db.admin.query(
          "select coalesce(pg_stat_get_xact_function_calls('public.rule_apply_op(text, jsonb, jsonb)'::regprocedure), 0) as n",
        )).rows[0].n);
      } finally {
        await db.admin.query('rollback');
      }
    });
    // Seule la comparaison `greater_than` passe encore par la fonction.
    expect(calls).toBe(1);
  });

  test('règles vides ou absentes : masque vide, comme avant', async () => {
    const rows = (await db.admin.query(
      `select public.visibility_fired_rules_in_context(x.r, '{"a":"oui"}')::text as now,
              ${OLD_FIRED('x.r', `'{"a":"oui"}'::jsonb`)}::text as old
         from (values ('[]'::jsonb), ('{}'::jsonb), (null::jsonb), ('"texte"'::jsonb)) x(r)`)).rows;
    for (const r of rows) expect(r.now).toBe(r.old);
  });
});
