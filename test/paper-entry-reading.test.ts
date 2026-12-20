// Tests DB de la LECTURE D'UNE FEUILLE PAPIER DANS LA SAISIE (spec dossier papier vers fiche,
// parcours direct, sans curateur) :
//   * le contexte n'est donne qu'a un compte qui peut saisir dans la base, sur la version courante ;
//   * les propositions ne s'ecrivent que par le service, qui re-verifie l'acteur ;
//   * seule la personne qui a lu voit ses propositions et note sa decision ;
//   * le rattachement a la fiche enregistree fige les decisions et refuse une fiche etrangere.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Client } from 'pg';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let aliceId: string;
let bobId: string;
let editorId: string;
let annaId: string;
let baseId: string;
let versionId: string;
let patientKey: string;
let encounterKey: string;

const rowsAs = (uid: string, sql: string, params?: unknown[]) =>
  db.asUser(uid, async (c: Client) => (await c.query(sql, params)).rows);

const H = JSON.stringify([1, 0, 0, 0, 1, 0, 0, 0, 1]);
const LAYOUT = JSON.stringify({ scope: 'both', density: 'compact', orientation: 'portrait', locale: 'fr' });

async function record(actor: string, scope: string, proposals: unknown[], version = versionId) {
  return (await db.admin.query(
    'select * from public.record_paper_entry_reading($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12,$13::jsonb)',
    [actor, baseId, version, scope, 1, LAYOUT, H, 0.2, 'deepseek', 'modele-test', 1200, 300, JSON.stringify(proposals)],
  )).rows[0] as { outcome: string; reading_id: string | null };
}

let patientCounter = 0;
async function patientBy(owner: string, base = baseId): Promise<string> {
  patientCounter += 1;
  return (await db.admin.query(
    `insert into public.patient(base_id, patient_code, template_version_id, data, created_by)
     select $1, $2, b.current_template_version_id, '{}'::jsonb, $3 from public.base b where b.id = $1 returning id`,
    [base, `PAPENT-${patientCounter}`, owner],
  )).rows[0].id as string;
}

async function encounterBy(owner: string, patientId: string): Promise<string> {
  return (await db.admin.query(
    `insert into public.encounter(patient_id, template_version_id, encounter_type, encounter_date, data, created_by)
     select p.id, p.template_version_id, 'consultation', current_date, '{}'::jsonb, $2 from public.patient p where p.id = $1 returning id`,
    [patientId, owner],
  )).rows[0].id as string;
}

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  const byEmail = new Map<string, string>(
    (await db.admin.query('select email, id from auth.users')).rows.map((r) => [r.email, r.id]),
  );
  aliceId = byEmail.get('alice@demo.test')!;
  bobId = byEmail.get('bob@demo.test')!;
  editorId = byEmail.get('editor@demo.test')!;
  annaId = byEmail.get('anna.analyst@demo.test')!;
  const base = (await db.admin.query(
    'select id, current_template_version_id from public.base where owner_user_id = $1 and current_template_version_id is not null limit 1',
    [aliceId],
  )).rows[0];
  baseId = base.id;
  versionId = base.current_template_version_id;
  const keyOf = async (scope: string) => (await db.admin.query(
    `select field_key from public.template_field where template_version_id = $1 and scope = $2 and type = 'number'
      order by display_order limit 1`, [versionId, scope],
  )).rows[0]?.field_key as string;
  patientKey = await keyOf('patient') ?? (await db.admin.query(
    "select field_key from public.template_field where template_version_id = $1 and scope = 'patient' order by display_order limit 1",
    [versionId],
  )).rows[0].field_key;
  encounterKey = await keyOf('encounter');
}, 180_000);

afterAll(async () => {
  await db?.stop();
});

describe('contexte de lecture', () => {
  test('ouvert a qui peut saisir dans la base, sur la version courante seulement', async () => {
    expect(await rowsAs(aliceId, 'select * from public.paper_entry_context($1,$2)', [baseId, versionId])).toEqual([{ outcome: 'ok' }]);
    expect((await rowsAs(bobId, 'select * from public.paper_entry_context($1,$2)', [baseId, versionId]))[0].outcome).toBe('forbidden');
    expect((await rowsAs(annaId, 'select * from public.paper_entry_context($1,$2)', [baseId, versionId]))[0].outcome).toBe('forbidden');
    expect((await rowsAs(aliceId, 'select * from public.paper_entry_context($1,$2)', [baseId, '00000000-0000-4000-8000-000000000000']))[0].outcome)
      .toBe('version_changed');
  });
});

describe('enregistrement des propositions', () => {
  test('reserve au service : un compte ne peut ni appeler la fonction ni ecrire les tables', async () => {
    await expect(rowsAs(aliceId,
      'select * from public.record_paper_entry_reading($1,$2,$3,$4,1,$5::jsonb,$6::jsonb,0.2,$7,$8,0,0,$9::jsonb)',
      [aliceId, baseId, versionId, 'patient', LAYOUT, H, 'deepseek', 'x', JSON.stringify([{ field_key: patientKey, outcome: 'blank' }])],
    )).rejects.toThrow();
    await expect(rowsAs(aliceId,
      'insert into public.paper_entry_reading(base_id, template_version_id, scope, page, layout, homography, reprojection_mm, provider, model, created_by) values($1,$2,$3,1,$4::jsonb,$5::jsonb,0.1,$6,$7,$8)',
      [baseId, versionId, 'patient', LAYOUT, H, 'deepseek', 'x', aliceId],
    )).rejects.toThrow();
  });

  test('verifie l acteur, la version, la portee et la cle de chaque champ', async () => {
    const blank = [{ field_key: patientKey, outcome: 'blank' }];
    expect((await record(bobId, 'patient', blank)).outcome).toBe('forbidden');
    expect((await record(annaId, 'patient', blank)).outcome).toBe('forbidden');
    expect((await record(aliceId, 'patient', blank, '00000000-0000-4000-8000-000000000000')).outcome).toBe('version_changed');
    expect((await record(aliceId, 'patient', [{ field_key: 'cle_inconnue', outcome: 'blank' }])).outcome).toBe('invalid');
    // Une variable de rencontre ne se lit pas depuis l'ecran du patient.
    expect((await record(aliceId, 'patient', [{ field_key: encounterKey, outcome: 'blank' }])).outcome).toBe('invalid');
    expect((await record(aliceId, 'autre', blank)).outcome).toBe('invalid');
    expect((await record(aliceId, 'patient', [])).outcome).toBe('invalid');
  });

  test('enregistre la lecture ; seule la personne qui a lu la voit', async () => {
    const result = await record(aliceId, 'patient', [{ field_key: patientKey, outcome: 'proposed', value: 72.5, read_text: '72,5' }]);
    expect(result.outcome).toBe('ok');
    const seen = await rowsAs(aliceId,
      'select field_key, outcome, value, read_text, review_status from public.paper_entry_proposal where reading_id = $1', [result.reading_id]);
    expect(seen).toEqual([{ field_key: patientKey, outcome: 'proposed', value: 72.5, read_text: '72,5', review_status: 'pending' }]);
    for (const other of [editorId, bobId, annaId]) {
      expect(await rowsAs(other, 'select id from public.paper_entry_proposal where reading_id = $1', [result.reading_id])).toHaveLength(0);
      expect(await rowsAs(other, 'select id from public.paper_entry_reading where id = $1', [result.reading_id])).toHaveLength(0);
    }
  });

  test('un collaborateur qui peut saisir lit pour lui-meme', async () => {
    const result = await record(editorId, 'encounter', [{ field_key: encounterKey, outcome: 'blank' }]);
    expect(result.outcome).toBe('ok');
    expect(await rowsAs(editorId, 'select id from public.paper_entry_reading where id = $1', [result.reading_id])).toHaveLength(1);
    expect(await rowsAs(aliceId, 'select id from public.paper_entry_reading where id = $1', [result.reading_id])).toHaveLength(0);
  });
});

describe('decision de la personne qui a lu (provenance)', () => {
  test('accepte, corrige ou ecarte ; personne d autre', async () => {
    const { reading_id: readingId } = await record(aliceId, 'patient', [{ field_key: patientKey, outcome: 'proposed', value: 3 }]);
    const [p] = await rowsAs(aliceId, 'select id from public.paper_entry_proposal where reading_id = $1', [readingId]);
    const review = (uid: string, status: string, id = p.id) =>
      rowsAs(uid, 'select * from public.review_paper_entry_proposals($1,$2::jsonb)', [readingId, JSON.stringify([{ id, status }])]);
    expect((await review(editorId, 'accepted'))[0].outcome).toBe('forbidden');
    expect((await review(aliceId, 'invente'))[0].outcome).toBe('invalid');
    expect((await review(aliceId, 'accepted', '00000000-0000-4000-8000-000000000000'))[0].outcome).toBe('invalid');
    expect(await review(aliceId, 'accepted')).toEqual([{ outcome: 'ok', updated: 1 }]);
    expect(await review(aliceId, 'corrected')).toEqual([{ outcome: 'ok', updated: 1 }]);
    expect(await review(aliceId, 'corrected')).toEqual([{ outcome: 'ok', updated: 0 }]);
    const row = (await db.admin.query('select review_status, reviewed_at is not null as reviewed from public.paper_entry_proposal where id = $1', [p.id])).rows[0];
    expect(row).toEqual({ review_status: 'corrected', reviewed: true });
  });

  test('une zone sans proposition ne peut pas etre acceptee', async () => {
    const { reading_id: readingId } = await record(aliceId, 'patient', [{ field_key: patientKey, outcome: 'none', reason: 'desaccord' }]);
    const [p] = await rowsAs(aliceId, 'select id from public.paper_entry_proposal where reading_id = $1', [readingId]);
    const out = await rowsAs(aliceId, 'select * from public.review_paper_entry_proposals($1,$2::jsonb)', [readingId, JSON.stringify([{ id: p.id, status: 'accepted' }])]);
    expect(out[0].outcome).toBe('invalid');
  });
});

describe('rattachement a la fiche enregistree', () => {
  const link = (uid: string, ids: string[], recordId: string) =>
    rowsAs(uid, 'select * from public.link_paper_entry_reading($1::uuid[],$2)', [ids, recordId]);

  test('rattache a une fiche patient creee par la meme personne, puis fige les decisions', async () => {
    const a = (await record(aliceId, 'patient', [{ field_key: patientKey, outcome: 'proposed', value: 4 }])).reading_id!;
    const b = (await record(aliceId, 'patient', [{ field_key: patientKey, outcome: 'blank' }])).reading_id!;
    const patientId = await patientBy(aliceId);
    expect(await link(aliceId, [a, b], patientId)).toEqual([{ outcome: 'ok', linked: 2 }]);
    // Idempotent pour la meme fiche ; refuse pour une autre.
    expect(await link(aliceId, [a], patientId)).toEqual([{ outcome: 'ok', linked: 0 }]);
    expect((await link(aliceId, [a], await patientBy(aliceId)))[0].outcome).toBe('already_linked');
    const [p] = await rowsAs(aliceId, 'select id from public.paper_entry_proposal where reading_id = $1', [a]);
    const out = await rowsAs(aliceId, 'select * from public.review_paper_entry_proposals($1,$2::jsonb)', [a, JSON.stringify([{ id: p.id, status: 'accepted' }])]);
    expect(out[0].outcome).toBe('linked');
    const stored = (await db.admin.query('select record_id from public.paper_entry_reading where id = $1', [a])).rows[0];
    expect(stored.record_id).toBe(patientId);
  });

  test('refuse la lecture d un autre, une fiche d un autre et une fiche de mauvaise portee', async () => {
    const a = (await record(aliceId, 'patient', [{ field_key: patientKey, outcome: 'blank' }])).reading_id!;
    const alicePatient = await patientBy(aliceId);
    expect((await link(editorId, [a], alicePatient))[0].outcome).toBe('forbidden');
    expect((await link(aliceId, [a], await patientBy(editorId)))[0].outcome).toBe('record_unavailable');
    expect((await link(aliceId, [a], await encounterBy(aliceId, alicePatient)))[0].outcome).toBe('record_unavailable');
    expect((await link(aliceId, ['00000000-0000-4000-8000-000000000000'], alicePatient))[0].outcome).toBe('forbidden');
    expect((await link(aliceId, [], alicePatient))[0].outcome).toBe('invalid');
  });

  test('rattache une lecture de rencontre a la rencontre creee', async () => {
    const e = (await record(aliceId, 'encounter', [{ field_key: encounterKey, outcome: 'blank' }])).reading_id!;
    const encounterId = await encounterBy(aliceId, await patientBy(aliceId));
    expect(await link(aliceId, [e], encounterId)).toEqual([{ outcome: 'ok', linked: 1 }]);
  });
});

test('privileges : seules les fonctions prevues sont executables', async () => {
  const rows = (await db.admin.query(`
    select
      has_function_privilege('authenticated', 'public.paper_entry_context(uuid,uuid)', 'execute') as ctx,
      has_function_privilege('authenticated', 'public.review_paper_entry_proposals(uuid,jsonb)', 'execute') as review,
      has_function_privilege('authenticated', 'public.link_paper_entry_reading(uuid[],uuid)', 'execute') as link,
      has_function_privilege('authenticated', 'public.record_paper_entry_reading(uuid,uuid,uuid,text,integer,jsonb,jsonb,numeric,text,text,integer,integer,jsonb)', 'execute') as record_user,
      has_function_privilege('anon', 'public.paper_entry_context(uuid,uuid)', 'execute') as ctx_anon,
      has_function_privilege('service_role', 'public.record_paper_entry_reading(uuid,uuid,uuid,text,integer,jsonb,jsonb,numeric,text,text,integer,integer,jsonb)', 'execute') as record_service,
      has_table_privilege('authenticated', 'public.paper_entry_proposal', 'insert') as insert_user,
      has_table_privilege('authenticated', 'public.paper_entry_reading', 'update') as update_user`)).rows[0];
  expect(rows).toEqual({
    ctx: true, review: true, link: true, record_user: false, ctx_anon: false, record_service: true, insert_user: false, update_user: false,
  });
});
