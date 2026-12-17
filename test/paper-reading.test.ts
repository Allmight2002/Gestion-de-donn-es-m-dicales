// Tests DB de la LECTURE ASSISTEE DES FEUILLES PAPIER (spec dossier papier vers fiche) :
//   * le contexte d'une lecture n'est donne qu'au curateur affecte, cas en cours ;
//   * les propositions ne s'ecrivent que par le service (jamais par un compte) ;
//   * seul le curateur affecte les lit, et l'acces se referme quand le cas n'est plus en cours ;
//   * la decision du curateur (provenance) ne touche pas le brouillon ;
//   * la finalisation reste celle d'aujourd'hui.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Client } from 'pg';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let aliceId: string;
let curator1Id: string;
let curator2Id: string;
let baseId: string;

const rowsAs = (uid: string, sql: string, params?: unknown[]) =>
  db.asUser(uid, async (c: Client) => (await c.query(sql, params)).rows);

const H = JSON.stringify([1, 0, 0, 0, 1, 0, 0, 0, 1]);
const LAYOUT = JSON.stringify({ scope: 'both', density: 'compact', orientation: 'portrait', locale: 'fr' });

interface Case { taskId: string; subId: string; documentId: string; fieldKey: string }

let counter = 0;
async function claimedCase(): Promise<Case> {
  counter += 1;
  const patient = (await db.admin.query(
    'select id from public.patient where base_id = $1 order by patient_code limit 1 offset $2', [baseId, counter],
  )).rows[0];
  const task = await rowsAs(aliceId, 'select * from public.create_curation_submission($1,$2,$3)', [baseId, patient.id, `PAP-${counter}`]);
  const taskId = task[0].id as string;
  const subId = task[0].submission_id as string;
  const doc = await db.admin.query(
    "insert into public.raw_document(submission_id, base_id, label, storage_path, mime_type) values($1,$2,'feuille',$3,'image/jpeg') returning id",
    [subId, baseId, `${baseId}/${subId}/feuille-${counter}.jpg`],
  );
  await rowsAs(aliceId, 'select * from public.submit_curation_request($1)', [taskId]);
  await rowsAs(curator1Id, 'select * from public.claim_curation_task($1)', [taskId]);
  const field = (await db.admin.query(
    `select f.field_key from public.template_field f join public.raw_submission s on s.template_version_id = f.template_version_id
      where s.id = $1 and f.type = 'number' order by f.display_order limit 1`, [subId],
  )).rows[0];
  return { taskId, subId, documentId: doc.rows[0].id as string, fieldKey: field.field_key as string };
}

async function record(c: Case, actor: string, proposals: unknown[]) {
  return (await db.admin.query(
    'select * from public.record_paper_reading($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10,$11,$12::jsonb)',
    [actor, c.taskId, c.documentId, 1, LAYOUT, H, 0.2, 'anthropic', 'modele-test', 1200, 300, JSON.stringify(proposals)],
  )).rows[0] as { outcome: string; reading_id: string | null };
}

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  const byEmail = new Map<string, string>(
    (await db.admin.query('select email, id from auth.users')).rows.map((r) => [r.email, r.id]),
  );
  aliceId = byEmail.get('alice@demo.test')!;
  curator1Id = byEmail.get('curator1@demo.test')!;
  curator2Id = byEmail.get('curator2@demo.test')!;
  baseId = (await db.admin.query('select id from public.base limit 1')).rows[0].id;
}, 180_000);

afterAll(async () => {
  await db?.stop();
});

describe('contexte de lecture', () => {
  test('donne la version du formulaire au seul curateur affecte, cas en cours', async () => {
    const c = await claimedCase();
    const [ok] = await rowsAs(curator1Id, 'select * from public.paper_reading_context($1,$2)', [c.taskId, c.documentId]);
    expect(ok.outcome).toBe('ok');
    expect(ok.template_version_id).toBeTruthy();
    expect(ok.mime_type).toBe('image/jpeg');
    expect((await rowsAs(curator2Id, 'select * from public.paper_reading_context($1,$2)', [c.taskId, c.documentId]))[0].outcome).toBe('forbidden');
    expect((await rowsAs(aliceId, 'select * from public.paper_reading_context($1,$2)', [c.taskId, c.documentId]))[0].outcome).toBe('forbidden');
  });

  test('refuse un document d une autre soumission', async () => {
    const a = await claimedCase();
    const b = await claimedCase();
    expect((await rowsAs(curator1Id, 'select * from public.paper_reading_context($1,$2)', [a.taskId, b.documentId]))[0].outcome)
      .toBe('document_unavailable');
  });
});

describe('enregistrement des propositions', () => {
  test('reserve au service : un compte authentifie ne peut ni appeler la fonction ni ecrire les tables', async () => {
    const c = await claimedCase();
    await expect(rowsAs(curator1Id,
      'select * from public.record_paper_reading($1,$2,$3,1,$4::jsonb,$5::jsonb,0.2,$6,$7,0,0,$8::jsonb)',
      [curator1Id, c.taskId, c.documentId, LAYOUT, H, 'anthropic', 'x', JSON.stringify([{ field_key: c.fieldKey, outcome: 'blank' }])],
    )).rejects.toThrow();
    await expect(rowsAs(curator1Id,
      'insert into public.paper_reading(task_id, document_id, page, layout, homography, reprojection_mm, provider, model, created_by) values($1,$2,1,$3::jsonb,$4::jsonb,0.1,$5,$6,$7)',
      [c.taskId, c.documentId, LAYOUT, H, 'anthropic', 'x', curator1Id],
    )).rejects.toThrow();
  });

  test('verifie l acteur, la cle de champ et la forme des propositions', async () => {
    const c = await claimedCase();
    expect((await record(c, curator2Id, [{ field_key: c.fieldKey, outcome: 'blank' }])).outcome).toBe('forbidden');
    expect((await record(c, aliceId, [{ field_key: c.fieldKey, outcome: 'blank' }])).outcome).toBe('forbidden');
    expect((await record(c, curator1Id, [{ field_key: 'cle_inconnue', outcome: 'blank' }])).outcome).toBe('invalid');
    expect((await record(c, curator1Id, [])).outcome).toBe('invalid');
    // Valeur sans proposition : refusee par la contrainte de la table.
    await expect(record(c, curator1Id, [{ field_key: c.fieldKey, outcome: 'blank', value: 3 }])).resolves.toMatchObject({ outcome: 'ok' });
    const stored = (await db.admin.query('select value from public.paper_field_proposal where task_id = $1', [c.taskId])).rows;
    expect(stored).toEqual([{ value: null }]);
  });

  test('enregistre une lecture et n ecrit rien dans le brouillon', async () => {
    const c = await claimedCase();
    const draftBefore = (await db.admin.query('select count(*)::int as n from public.curation_draft where task_id = $1', [c.taskId])).rows[0].n;
    const result = await record(c, curator1Id, [
      { field_key: c.fieldKey, outcome: 'proposed', value: 72.5, read_text: '72,5' },
    ]);
    expect(result.outcome).toBe('ok');
    const seen = await rowsAs(curator1Id, 'select field_key, outcome, value, review_status from public.paper_field_proposal where task_id = $1', [c.taskId]);
    expect(seen).toEqual([{ field_key: c.fieldKey, outcome: 'proposed', value: 72.5, review_status: 'pending' }]);
    expect((await db.admin.query('select count(*)::int as n from public.curation_draft where task_id = $1', [c.taskId])).rows[0].n).toBe(draftBefore);
    // Un autre curateur et le medecin proprietaire ne voient rien.
    expect(await rowsAs(curator2Id, 'select id from public.paper_field_proposal where task_id = $1', [c.taskId])).toHaveLength(0);
    expect(await rowsAs(aliceId, 'select id from public.paper_field_proposal where task_id = $1', [c.taskId])).toHaveLength(0);
    expect(await rowsAs(aliceId, 'select id from public.paper_reading where task_id = $1', [c.taskId])).toHaveLength(0);
  });
});

describe('decision du curateur (provenance)', () => {
  test('accepte, corrige ou ecarte ; seul le curateur affecte, cas en cours', async () => {
    const c = await claimedCase();
    await record(c, curator1Id, [{ field_key: c.fieldKey, outcome: 'proposed', value: 72.5 }]);
    const [p] = await rowsAs(curator1Id, 'select id from public.paper_field_proposal where task_id = $1', [c.taskId]);
    const review = (uid: string, status: string, id = p.id) =>
      rowsAs(uid, 'select * from public.review_paper_proposals($1,$2::jsonb)', [c.taskId, JSON.stringify([{ id, status }])]);
    expect((await review(curator2Id, 'accepted'))[0].outcome).toBe('forbidden');
    expect((await review(curator1Id, 'invente'))[0].outcome).toBe('invalid');
    expect((await review(curator1Id, 'accepted', '00000000-0000-4000-8000-000000000000'))[0].outcome).toBe('invalid');
    expect(await review(curator1Id, 'corrected')).toEqual([{ outcome: 'ok', updated: 1 }]);
    const row = (await db.admin.query('select review_status, reviewed_by from public.paper_field_proposal where id = $1', [p.id])).rows[0];
    expect(row).toEqual({ review_status: 'corrected', reviewed_by: curator1Id });
    // Une seconde decision identique ne compte rien.
    expect(await review(curator1Id, 'corrected')).toEqual([{ outcome: 'ok', updated: 0 }]);
  });

  test('une zone sans proposition ne peut pas etre acceptee', async () => {
    const c = await claimedCase();
    await record(c, curator1Id, [{ field_key: c.fieldKey, outcome: 'none', reason: 'desaccord', read_text: '7?' }]);
    const [p] = await rowsAs(curator1Id, 'select id from public.paper_field_proposal where task_id = $1', [c.taskId]);
    const out = await rowsAs(curator1Id, 'select * from public.review_paper_proposals($1,$2::jsonb)', [c.taskId, JSON.stringify([{ id: p.id, status: 'accepted' }])]);
    expect(out[0].outcome).toBe('invalid');
  });

  test('l acces se referme quand le cas est libere, et l ecriture aussi', async () => {
    const c = await claimedCase();
    await record(c, curator1Id, [{ field_key: c.fieldKey, outcome: 'blank' }]);
    await rowsAs(curator1Id, 'select * from public.release_curation_task($1)', [c.taskId]);
    expect(await rowsAs(curator1Id, 'select id from public.paper_field_proposal where task_id = $1', [c.taskId])).toHaveLength(0);
    expect((await record(c, curator1Id, [{ field_key: c.fieldKey, outcome: 'blank' }])).outcome).toBe('forbidden');
    expect((await rowsAs(curator1Id, 'select * from public.paper_reading_context($1,$2)', [c.taskId, c.documentId]))[0].outcome).toBe('forbidden');
  });
});

test('privileges : seules les fonctions prevues sont executables', async () => {
  const rows = (await db.admin.query(`
    select
      has_function_privilege('authenticated', 'public.paper_reading_context(uuid,uuid)', 'execute') as ctx,
      has_function_privilege('authenticated', 'public.review_paper_proposals(uuid,jsonb)', 'execute') as review,
      has_function_privilege('authenticated', 'public.record_paper_reading(uuid,uuid,uuid,integer,jsonb,jsonb,numeric,text,text,integer,integer,jsonb)', 'execute') as record_user,
      has_function_privilege('anon', 'public.paper_reading_context(uuid,uuid)', 'execute') as ctx_anon,
      has_function_privilege('service_role', 'public.record_paper_reading(uuid,uuid,uuid,integer,jsonb,jsonb,numeric,text,text,integer,integer,jsonb)', 'execute') as record_service,
      has_table_privilege('authenticated', 'public.paper_field_proposal', 'insert') as insert_user,
      has_table_privilege('authenticated', 'public.paper_field_proposal', 'update') as update_user`)).rows[0];
  expect(rows).toEqual({ ctx: true, review: true, record_user: false, ctx_anon: false, record_service: true, insert_user: false, update_user: false });
});
