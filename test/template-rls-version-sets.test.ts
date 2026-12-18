// Lecture des variables, sections et règles d'un formulaire sous RLS (20261218010000) : le
// contrôle d'accès est évalué une fois par requête (`readable_template_version_ids`,
// `owned_template_version_ids`) et non plus ligne par ligne, sans changer qui voit ou modifie
// quoi. Comparé, pour chaque compte de la graine et un compte inconnu, à `can_read_template`
// et `owns_template` appelés version par version, sur des cas limites : gabarit global, privé
// d'un autre médecin, lu par un accès à une base (actif, révoqué, expiré, base supprimée),
// version ancienne d'un gabarit lu par sa version courante. Données entièrement fictives.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

const ALICE = '22222222-2222-2222-2222-222222222222';

let db: TestDb;
let users: string[];
const created: Record<string, string> = {};

const uid = async (email: string) =>
  (await db.admin.query('select id from auth.users where email = $1', [email])).rows[0].id as string;

// Gabarit et versions écrits sans les contrôles d'édition (triggers suspendus) : seuls le
// propriétaire, le caractère global et le rattachement aux bases comptent ici.
async function template(name: string, owner: string, isGlobal: boolean, versions: number) {
  const id = (await db.admin.query(
    'insert into public.template(name, owner_user_id, is_global) values ($1,$2,$3) returning id',
    [name, owner, isGlobal])).rows[0].id as string;
  const ids: string[] = [];
  await db.admin.query('begin');
  try {
    await db.admin.query('set local session_replication_role = replica');
    for (let n = 1; n <= versions; n += 1) {
      const v = (await db.admin.query(
        "insert into public.template_version(template_id, version_number, status, created_by) values ($1,$2,'draft',$3) returning id",
        [id, n, owner])).rows[0].id as string;
      for (let k = 0; k < 3; k += 1) {
        await db.admin.query(
          `insert into public.template_field(template_version_id, field_key, label, scope, type, required, display_order)
           values ($1, $2, 'Libelle', 'patient', 'text', false, $3)`, [v, `v${k}`, k]);
      }
      await db.admin.query(
        `insert into public.template_section(template_version_id, section_key, label, display_order) values ($1, 's0', 'Section', 0)`, [v]);
      await db.admin.query(
        `insert into public.validation_rule(template_version_id, rule, message, severity) values ($1, $2, 'Regle', 'block')`,
        [v, JSON.stringify({ if: { field: 'v0', operator: 'equals', value: 'oui' }, then: { field: 'v1', operator: 'visible' } })]);
      ids.push(v);
    }
    await db.admin.query('commit');
  } catch (e) {
    await db.admin.query('rollback');
    throw e;
  }
  return ids;
}

async function base(name: string, owner: string, version: string) {
  const id = (await db.admin.query(
    'insert into public.base(name, owner_user_id) values ($1,$2) returning id', [name, owner])).rows[0].id as string;
  await db.admin.query('begin');
  await db.admin.query('set local session_replication_role = replica');
  await db.admin.query('update public.base set current_template_version_id = $2 where id = $1', [id, version]);
  await db.admin.query('commit');
  return id;
}

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  const bob = await uid('bob@demo.test');
  const curator = await uid('curator1@demo.test');
  // Gabarits privés de Bob lus par Alice via une base partagée (accès actif), ou pas (accès
  // révoqué, expiré, base supprimée) ; un gabarit global ; un gabarit privé d'Alice.
  const shared = await template('Partage actif', bob, false, 2);
  const revoked = await template('Partage revoque', bob, false, 1);
  const expired = await template('Partage expire', bob, false, 1);
  const deleted = await template('Base supprimee', bob, false, 1);
  const lonely = await template('Prive de Bob', bob, false, 2);
  await template('Global de Bob', bob, true, 2);
  await template('Prive d Alice', ALICE, false, 1);
  await template('Prive du curateur', curator, false, 1);
  // La base partagée pointe la DEUXIÈME version : la première reste lisible par le gabarit.
  created.shared = await base('Partagee', bob, shared[1]);
  created.revoked = await base('Revoquee', bob, revoked[0]);
  created.expired = await base('Expiree', bob, expired[0]);
  created.deleted = await base('Supprimee', ALICE, deleted[0]);
  created.lonelyVersion = lonely[0];
  created.sharedOld = shared[0];
  await db.admin.query('update public.base set deleted_at = now() where id = $1', [created.deleted]);
  await db.admin.query(
    `insert into public.base_access(base_id, user_id, access_role, granted_by, revoked_at, expires_at)
     values ($1,$4,'viewer',$5, null, null), ($2,$4,'viewer',$5, now(), null), ($3,$4,'viewer',$5, null, now() - interval '1 day')`,
    [created.shared, created.revoked, created.expired, ALICE, bob]);
  users = [
    ...(await db.admin.query('select id from auth.users order by email')).rows.map((r) => r.id as string),
    '00000000-0000-0000-0000-00000000dead',
  ];
}, 180_000);

afterAll(async () => { await db?.stop(); });

const ids = (rows: Array<Record<string, unknown>>) => rows.map((r) => r.x as string);

describe('RLS des formulaires : contrôle d\'accès évalué une fois par requête', () => {
  test('les ensembles rendent exactement les versions de can_read_template et owns_template, pour chaque compte', async () => {
    const distinctReadable = new Set<string>();
    const distinctOwned = new Set<string>();
    for (const user of users) {
      const r = await db.asUser(user, async (c) => ({
        readable: ids((await c.query('select x from public.readable_template_version_ids() x order by 1')).rows),
        owned: ids((await c.query('select x from public.owned_template_version_ids() x order by 1')).rows),
        canRead: ids((await c.query(
          'select tv.id x from public.template_version tv where public.can_read_template(tv.template_id) order by 1')).rows),
        owns: ids((await c.query(
          'select tv.id x from public.template_version tv where public.owns_template(tv.template_id) order by 1')).rows),
      }));
      expect(r.readable, user).toEqual(r.canRead);
      expect(r.owned, user).toEqual(r.owns);
      distinctReadable.add(r.readable.join());
      distinctOwned.add(r.owned.join());
    }
    // Les comptes ne lisent ni ne modifient tous les mêmes versions : le jeu exerce bien les
    // différentes branches (administrateur, curateur, propriétaire, accès à une base, global).
    expect(distinctReadable.size).toBeGreaterThan(3);
    expect(distinctOwned.size).toBeGreaterThan(3);
  });

  test('chaque compte voit les mêmes variables, sections et règles que la règle ligne par ligne', async () => {
    for (const table of ['template_field', 'template_section', 'validation_rule']) {
      const rows = (await db.admin.query(`select id, template_version_id v from public.${table}`)).rows;
      for (const user of users) {
        const seen = await db.asUser(user, async (c) => ({
          visible: ids((await c.query(`select id x from public.${table} order by 1`)).rows),
          expected: ids((await c.query(
            `select r.id x from jsonb_to_recordset($1::jsonb) r(id uuid, v uuid)
              where public.can_read_template(public.template_of_version(r.v))
                 or public.owns_template(public.template_of_version(r.v)) order by 1`,
            [JSON.stringify(rows)])).rows),
        }));
        expect(seen.visible, `${table} ${user}`).toEqual(seen.expected);
      }
    }
  });

  test('cas limites d\'Alice : accès actif lu, y compris l\'ancienne version ; révoqué, expiré, supprimé, privé exclus', async () => {
    const readable = await db.asUser(ALICE, async (c) =>
      ids((await c.query('select x from public.readable_template_version_ids() x')).rows));
    const versionOf = async (b: string) =>
      (await db.admin.query('select current_template_version_id v from public.base where id = $1', [b])).rows[0].v as string;
    expect(readable).toContain(await versionOf(created.shared));
    expect(readable).toContain(created.sharedOld);
    for (const b of [created.revoked, created.expired, created.deleted]) expect(readable).not.toContain(await versionOf(b));
    expect(readable).not.toContain(created.lonelyVersion);
  });

  test('le plan ne rappelle plus can_read_template ni owns_template pour chaque ligne', async () => {
    const version = (await db.admin.query('select template_version_id v from public.template_field limit 1')).rows[0].v;
    for (const table of ['template_field', 'template_section', 'validation_rule']) {
      const text = (await db.asUser(ALICE, (c) => c.query(
        `explain (verbose, format text) select count(*) from public.${table} where template_version_id = $1`, [version])))
        .rows.map((r) => r['QUERY PLAN'] as string).join('\n');
      expect(text).toMatch(/hashed SubPlan/);
      expect(text).toContain('readable_template_version_ids()');
      expect(text).toContain('owned_template_version_ids()');
      expect(text).not.toMatch(/can_read_template\(|owns_template\(/);
    }
  });
});
