// L65 — preuves intégrées de la liste patient, sur les cas que les suites L61 à L64 ne couvrent pas
// encore avec des rôles réels : accès direct à `patient_identity`, révocation APRÈS une recherche
// nominative, instantané hors ligne et journal exempts de nom, de date de naissance et de terme.
//
// Les autres lignes de la matrice P01 à P08 ont déjà leur preuve dans
// `patient-list-field-sort.test.ts`, `patient-identity-search.test.ts`,
// `patient-repository.test.ts`, `Patients.test.tsx` et `BaseHomeSort.test.tsx` ; le tableau
// complet est dans `docs/l65-preuves-liste-patients.md`. Ce fichier ne change aucun produit.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db';

/** Base d'Alice, peuplée par le seed : 10 patients « Patient Fictif N », codes NCH-00N. */
const BASE = '20000000-0000-0000-0000-000000000001';
const ALICE = '22222222-2222-2222-2222-222222222222'; // médecin, propriétaire
const EDITH = '55555555-5555-5555-5555-555555555555'; // médecin, éditrice, can_view_identity = true
const ANNA = '44444444-4444-4444-4444-444444444444'; // médecin, lectrice, can_view_identity = false
const CURATEUR = '66666666-6666-6666-6666-666666666666'; // curateur, aucun accès
const VERSION = '10000000-0000-0000-0000-0000000000a1';

/** Nom et terme volontairement distinctifs : la moindre fuite se voit par une recherche texte. */
const NOM = 'Zéphyrine Fictive-Quillard';
const TERME = 'quillard';
const NAISSANCE = '1961-03-17';

let db: TestDb;

const as = (uid: string, sql: string, args: unknown[] = []) =>
  db.asUser(uid, async (c) => (await c.query(sql, args)).rows);

const globale = (uid: string, term: string) =>
  as(uid, 'select * from public.search_patient_ids($1,$2,20,0)', [BASE, term]) as
    Promise<Array<{ patient_id: string; total: string }>>;

const identitySearchAudits = async () => Number((await db.admin.query(
  "select count(*) from public.audit_log where action = 'identity_search'",
)).rows[0].count);

/** Toute la ligne sérialisée : une fuite dans une colonne annexe compte aussi. */
const fuitDans = (value: unknown) => {
  const text = JSON.stringify(value).toLowerCase();
  return ['zéphyrine', 'zephyrine', TERME, NAISSANCE, 'patient fictif'].filter((needle) => text.includes(needle));
};

let patientId: string;

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  await db.admin.query(
    `insert into public.patient_identity (base_id, patient_code, full_name, date_of_birth, created_by)
     values ($1,'NCH-950',$2,$3,$4)`,
    [BASE, NOM, NAISSANCE, ALICE],
  );
  patientId = (await db.admin.query(
    `insert into public.patient (base_id, patient_code, template_version_id, data, collection_mode, validation_status, created_by)
     values ($1,'NCH-950',$2,'{}'::jsonb,'direct','draft',$3) returning id`,
    [BASE, VERSION, ALICE],
  )).rows[0].id;
}, 180_000);

afterAll(async () => { await db?.stop(); });

describe('L65 — accès direct à patient_identity', () => {
  test('aucun rôle client ne lit la table, même un médecin autorisé', async () => {
    for (const uid of [ALICE, EDITH, ANNA, CURATEUR]) {
      // RLS active sans policy : soit le privilège est refusé, soit rien ne remonte. Les deux
      // conviennent ; un nom renvoyé ne conviendrait jamais.
      const rows = await as(uid, 'select full_name, date_of_birth from public.patient_identity')
        .catch((error: { code?: string }) => {
          expect(error.code).toBe('42501');
          return [];
        });
      expect(rows, uid).toEqual([]);
    }
  });
});

describe('L65 — révocation après une recherche nominative', () => {
  test('le nom retrouvé hier ne remonte plus, sans trace ni indice', async () => {
    const avant = await identitySearchAudits();
    expect((await globale(EDITH, TERME)).map((row) => row.patient_id)).toEqual([patientId]);
    expect(await identitySearchAudits()).toBe(avant + 1);

    await db.admin.query(
      'update public.base_access set can_view_identity = false where base_id = $1 and user_id = $2',
      [BASE, EDITH],
    );
    try {
      // Même réponse qu'une recherche sans résultat : aucune ligne, aucun total, aucune erreur.
      expect(await globale(EDITH, TERME)).toEqual([]);
      // Le code, lui, reste cherchable par l'éditrice, et la partie nominative n'est plus tentée.
      expect((await globale(EDITH, 'NCH-950')).map((row) => row.patient_id)).toEqual([patientId]);
      expect(await identitySearchAudits()).toBe(avant + 1);
    } finally {
      await db.admin.query(
        'update public.base_access set can_view_identity = true where base_id = $1 and user_id = $2',
        [BASE, EDITH],
      );
    }
  });
});

describe('L65 — rien de nominatif ne sort de la recherche', () => {
  test('le journal, l\'instantané hors ligne et la page triée restent analytiques', async () => {
    await globale(ALICE, TERME);

    const journal = (await db.admin.query(
      "select action, entity, entity_id, metadata from public.audit_log where action = 'identity_search'",
    )).rows;
    expect(journal.length).toBeGreaterThan(0);
    expect(fuitDans(journal)).toEqual([]);

    const snapshot = (await as(ALICE, 'select public.download_base_snapshot($1) as s', [BASE]))[0].s as {
      patients: Array<Record<string, unknown>>;
    };
    expect(snapshot.patients.some((patient) => patient.id === patientId)).toBe(true);
    expect(fuitDans(snapshot)).toEqual([]);

    const page = await as(ALICE, "select public.list_patients_by_field($1,'sexe','asc',50,0) as p", [BASE]);
    expect(fuitDans(page)).toEqual([]);
  });

  test('ni la lectrice sans droit ni le curateur ne reçoivent un nom par l\'instantané', async () => {
    const lectrice = await as(ANNA, 'select public.download_base_snapshot($1) as s', [BASE])
      .catch(() => [{ s: null }]);
    expect(fuitDans(lectrice)).toEqual([]);
    const curateur = await as(CURATEUR, 'select public.download_base_snapshot($1) as s', [BASE])
      .catch(() => [{ s: null }]);
    expect(fuitDans(curateur)).toEqual([]);
  });
});

// Mesure, pas un seuil : `L65_PERF=1 npx vitest run --project db test/l65-patient-list-proofs.test.ts -t mesure`.
// Le rapport est écrit dans `<tmpdir>/l65-mesure.txt`.
describe.skipIf(!process.env.L65_PERF)('L65 — mesure de la recherche sur fixture représentative', () => {
  test('temps de recherche code et nom, par taille de base', async () => {
    const { writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const report: string[] = [];
    for (const size of [2_000, 20_000]) {
      const base = `65000000-0000-0000-0000-0000000${String(size).padStart(5, '0')}`;
      await db.admin.query(
        `insert into public.base (id, name, specialty, owner_user_id, current_template_version_id)
         values ($1, 'Base mesure L65 (fictive)', 'test', $2, $3)`, [base, ALICE, VERSION],
      );
      const insertStart = performance.now();
      await db.admin.query(
        `insert into public.patient_identity (base_id, patient_code, full_name, created_by)
         select $1, 'M-' || lpad(g::text, 6, '0'),
                'Fictif ' || (array['Ébène','Andrée','Noël','Zoé','Bastien'])[1 + g % 5] || ' ' || md5(g::text),
                $2
           from generate_series(1, $3) g`, [base, ALICE, size],
      );
      await db.admin.query(
        `insert into public.patient (base_id, patient_code, template_version_id, data, collection_mode, validation_status, created_by)
         select $1, 'M-' || lpad(g::text, 6, '0'), $2, '{}'::jsonb, 'direct', 'draft', $3
           from generate_series(1, $4) g`, [base, VERSION, ALICE, size],
      );
      const insertMs = (performance.now() - insertStart).toFixed(0);
      await db.admin.query('analyze public.patient');
      await db.admin.query('analyze public.patient_identity');
      // Médiane de 5 exécutions sur une connexion authentifiée, après une exécution à blanc.
      const time = (term: string, offset = 0) => db.asUser(ALICE, async (c) => {
        const sql = 'select * from public.search_patient_ids($1,$2,20,$3)';
        await c.query(sql, [base, term, offset]);
        const samples: number[] = [];
        for (let i = 0; i < 5; i += 1) {
          const start = performance.now();
          await c.query(sql, [base, term, offset]);
          samples.push(performance.now() - start);
        }
        return samples.sort((a, b) => a - b)[2].toFixed(1);
      });
      report.push(`${size} patients (insertion ${insertMs} ms) :`
        + ` code exact ${await time('M-000042')} ms,`
        + ` code préfixe ${await time('M-00')} ms,`
        + ` nom fréquent p1 ${await time('andree')} ms,`
        + ` nom fréquent profonde ${await time('andree', Math.floor(size / 5) - 20)} ms,`
        + ` nom absent ${await time('inexistant')} ms`);
    }
    writeFileSync(join(tmpdir(), 'l65-mesure.txt'), `${report.join('\n')}\n`);
    expect(report).toHaveLength(2);
  }, 300_000);
});
