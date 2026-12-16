// E7 — campagne intégrée de l'évolution du formulaire (docs/lots-evolution-formulaire.md §E7).
//
// Une seule fixture fictive de taille réelle (216 variables, 21 sections dont 6 sous-sections,
// 26 règles, une rubrique commune) partagée par deux bases, déroule le parcours complet sur le
// moteur serveur réel : ouverture → enregistrement → impact → application → ancien dossier
// curaté → complément → lecture compatible. Chaque étape contrôle l'absence d'écriture clinique
// non demandée, et les critères du §10 de la spécification qu'elle prouve sont notés en tête.
// Toutes les données sont fictives.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestDb, type TestDb } from './harness/db.js';

let db: TestDb;
let alice: string;
let bob: string;
let editor: string;

const FIELD_COUNT = 216;
const SECTION_COUNT = 21;
const RULE_COUNT = 26;

type Definition = Record<string, unknown> & {
  sections: Array<Record<string, unknown>>;
  commonGroups: Array<Record<string, unknown>>;
  fields: Array<Record<string, unknown>>;
  rules: Array<Record<string, unknown>>;
  diagnosisConfiguration: Array<Record<string, unknown>>;
};

type ContextField = Record<string, unknown> & { field_key: string };

interface Context {
  record_revision: number;
  record_definition_revision: string;
  active_revision: number;
  fields: ContextField[];
  values: Record<string, unknown>;
  completeness: { current_missing_field_keys: string[]; current_complete: boolean; historical_complete: boolean };
  diagnosis_coverage: {
    diagnostics: Array<{ code: string | null; status: string; blockKeys: string[] }>;
    counts: { covered: number; common_only: number; uncovered: number; unclassified: number };
  };
  validation_status: string;
  context_fingerprint: string;
}

interface Fixture {
  templateId: string;
  versionId: string;
  baseA: string;
  baseB: string;
  patients: Record<'covered' | 'multiple' | 'uncovered' | 'mixed' | 'none', string>;
  patientB: string;
}

const DIAGNOSIS_HEADERS = `select set_config('request.headers','{"x-meddata-diagnosis-contract":"1"}',true)`;

async function rpc<T>(uid: string, sql: string, params: unknown[], withDiagnosis = true): Promise<T> {
  return db.asUser(uid, async (client) => {
    if (withDiagnosis) await client.query(DIAGNOSIS_HEADERS);
    return (await client.query(sql, params)).rows[0].result as T;
  });
}

// Empreinte de tout l'état clinique, identitaire et documentaire des deux bases : chaque ligne
// entière (données, statut, révision, horodatage) et les journaux de provenance et de changement.
async function clinicalState(fixture: Fixture): Promise<Record<string, unknown>> {
  return (await db.admin.query(`
    select
      (select md5(coalesce(string_agg(to_jsonb(p)::text, '|' order by p.id), ''))
         from public.patient p where p.base_id in ($1,$2)) as patients,
      (select md5(coalesce(string_agg(to_jsonb(e)::text, '|' order by e.id), ''))
         from public.encounter e join public.patient p on p.id = e.patient_id
        where p.base_id in ($1,$2)) as encounters,
      (select count(*)::int from public.patient_identity where base_id in ($1,$2)) as identities,
      (select count(*)::int from public.raw_document where base_id in ($1,$2)) as documents,
      (select count(*)::int from public.record_field_provenance) as provenance,
      (select count(*)::int from public.field_change_log) as change_log,
      (select count(*)::int from public.base) as bases
  `, [fixture.baseA, fixture.baseB])).rows[0];
}

function fieldDefinition(
  fieldKey: string,
  scope: 'patient' | 'encounter',
  sectionKey: string | null,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    fieldKey,
    label: `Ajout ${fieldKey}`,
    scope,
    sectionKey,
    type: 'text',
    unit: null,
    allowedValues: null,
    required: false,
    minValue: null,
    maxValue: null,
    allowMissingCodes: true,
    displayOrder: 900,
    encounterTypes: null,
    description: null,
    defaultValue: null,
    missingReasons: ['non_fait', 'inconnu', 'non_applicable'],
    allowedOptions: null,
    isMultiple: false,
    formula: null,
    commonGroupKey: null,
    ...extra,
  };
}

async function createFixture(): Promise<Fixture> {
  const templateId = randomUUID();
  const versionId = randomUUID();
  const baseA = randomUUID();
  const baseB = randomUUID();
  const groupId = randomUUID();
  const patients = {
    covered: randomUUID(), multiple: randomUUID(), uncovered: randomUUID(), mixed: randomUUID(), none: randomUUID(),
  };
  const patientB = randomUUID();

  // 21 sections : le bloc diagnostique, 14 sections racines et 6 sous-sections.
  const sections: Array<{ id: string; key: string; parent: string | null; order: number }> = [];
  sections.push({ id: randomUUID(), key: 'bloc_cible', parent: null, order: 0 });
  for (let i = 1; i <= 14; i++) {
    sections.push({ id: randomUUID(), key: `sec${String(i).padStart(2, '0')}`, parent: null, order: i });
  }
  for (let i = 1; i <= 6; i++) {
    sections.push({ id: randomUUID(), key: `sec${String(i).padStart(2, '0')}_sub`, parent: `sec${String(i).padStart(2, '0')}`, order: 14 + i });
  }
  const sectionByKey = new Map(sections.map((section) => [section.key, section]));
  const fillerSections = sections.filter((section) => section.key !== 'bloc_cible');

  // 216 variables : 2 communes, 1 obligatoire, 2 dans le bloc diagnostique, puis 40 de rencontre
  // et 171 de patient réparties sur les 20 autres sections (texte, entier, liste).
  type FieldRow = [string, string, string | null, string | null, string, string | null, boolean, number, string | null];
  const fields: FieldRow[] = [
    ['diagnosis_driver', 'patient', null, null, 'multiselect', '["target","other","common_code"]', false, 0, groupId],
    ['diagnosis_driver_autre', 'patient', null, null, 'text', null, false, 1, groupId],
    ['sexe', 'patient', 'sec01', sectionByKey.get('sec01')!.id, 'select', '["M","F"]', true, 2, null],
    ['bloc_val', 'patient', 'bloc_cible', sectionByKey.get('bloc_cible')!.id, 'text', null, false, 3, null],
    ['bloc_finding', 'patient', 'bloc_cible', sectionByKey.get('bloc_cible')!.id, 'text', null, false, 4, null],
  ];
  const textFillers: string[] = [];
  for (let i = 0; fields.length < FIELD_COUNT; i++) {
    const scope = i < 40 ? 'encounter' : 'patient';
    const section = fillerSections[i % fillerSections.length];
    const type = ['text', 'integer', 'select'][i % 3];
    const key = `${scope === 'patient' ? 'p' : 'e'}_var_${String(i).padStart(3, '0')}`;
    if (type === 'text' && scope === 'patient') textFillers.push(key);
    fields.push([key, scope, section.key, section.id, type, type === 'select' ? '["a","b"]' : null, false, 10 + i, null]);
  }

  // 26 règles : chaque variable texte de patient renseignée « x » rend la suivante requise.
  const rules = Array.from({ length: RULE_COUNT }, (_, i) => JSON.stringify({
    if: { field: textFillers[i], operator: 'equals', value: 'x' },
    then: { field: textFillers[i + 1], operator: 'required' },
  }));

  await db.admin.query('begin');
  try {
    await db.admin.query("select set_config('app.setting_common_layout','on',true)");
    await db.admin.query(
      `insert into public.template(id,name,specialty,owner_user_id,is_global) values($1,'E7 campagne','e7-test',$2,false)`,
      [templateId, alice],
    );
    await db.admin.query(
      `insert into public.template_version(id,template_id,version_number,status,created_by) values($1,$2,1,'draft',$3)`,
      [versionId, templateId, alice],
    );
    await db.admin.query(`
      insert into public.template_section(id,template_version_id,section_key,label,display_order)
      select s.id, $1, s.key, 'Section ' || s.key, s.ord
        from unnest($2::uuid[], $3::text[], $4::int[]) as s(id, key, ord)
    `, [versionId, sections.map((s) => s.id), sections.map((s) => s.key), sections.map((s) => s.order)]);
    for (const section of sections.filter((s) => s.parent)) {
      await db.admin.query('update public.template_section set parent_section_id=$1 where id=$2',
        [sectionByKey.get(section.parent!)!.id, section.id]);
    }
    await db.admin.query(`
      insert into public.template_common_group(id,template_version_id,group_key,label,display_order,anchor_order,is_default)
      values($1,$2,'contexte','Contexte',0,0,true)
    `, [groupId, versionId]);
    await db.admin.query(`
      insert into public.template_field(
        template_version_id,field_key,label,scope,section,section_id,type,allowed_values,
        required,allow_missing_codes,display_order,common_group_id
      )
      select $1, f.key, 'Variable ' || f.key, f.scope, f.section, f.section_id, f.type, f.allowed::jsonb,
             f.required, true, f.ord, f.group_id
        from unnest($2::text[], $3::text[], $4::text[], $5::uuid[], $6::text[], $7::text[], $8::boolean[], $9::int[], $10::uuid[])
          as f(key, scope, section, section_id, type, allowed, required, ord, group_id)
    `, [versionId, ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((column) => fields.map((row) => row[column]))]);
    await db.admin.query(`
      insert into public.validation_rule(template_version_id,rule,message,severity)
      select $1, r::jsonb, 'Règle E7', 'warn' from unnest($2::text[]) as r
    `, [versionId, rules]);
    await db.admin.query(`
      insert into public.base(id,name,specialty,owner_user_id,current_template_version_id)
      values($1,'Base E7 A','e7-test',$3,$5),($2,'Base E7 B','e7-test',$4,$5)
    `, [baseA, baseB, alice, bob, versionId]);
    await db.admin.query(`
      insert into public.base_access(base_id,user_id,access_role,can_view_identity,can_edit_structured_data,granted_by)
      values($1,$2,'editor',false,true,$3)
      on conflict (base_id,user_id) do update set access_role='editor', can_edit_structured_data=true, revoked_at=null
    `, [baseA, editor, alice]);

    const patientRows: Array<[string, string, string, Record<string, unknown>]> = [
      [patients.covered, baseA, 'E7-COUVERT', { sexe: 'F', diagnosis_driver: ['target'], bloc_val: 'bloc renseigné', p_var_042: 'ancienne valeur' }],
      [patients.multiple, baseA, 'E7-MULTIPLE', { sexe: 'M', diagnosis_driver: ['target', 'other'], bloc_val: 'bloc multiple' }],
      [patients.uncovered, baseA, 'E7-SANS-BLOC', { sexe: 'F', diagnosis_driver: ['other'], bloc_val: 'historique masqué' }],
      [patients.mixed, baseA, 'E7-MIXTE', { sexe: 'M', diagnosis_driver: ['target', 'common_code'] }],
      [patients.none, baseA, 'E7-AUCUN', { sexe: 'F', p_var_045: { __missing__: 'non_fait' } }],
      [patientB, baseB, 'E7-B-001', { sexe: 'M', diagnosis_driver: ['target'] }],
    ];
    for (const [id, baseId, code, data] of patientRows) {
      await db.admin.query(`
        insert into public.patient(id,base_id,patient_code,template_version_id,data,collection_mode,validation_status,created_by)
        values($1,$2,$3,$4,$5::jsonb,'direct','curated',$6)
      `, [id, baseId, code, versionId, JSON.stringify(data), baseId === baseA ? alice : bob]);
      await db.admin.query(`
        insert into public.encounter(patient_id,template_version_id,encounter_type,encounter_date,data,collection_mode,validation_status,created_by)
        values($1,$2,'consultation','2026-09-01','{"e_var_000":"rencontre initiale"}'::jsonb,'direct','curated',$3)
      `, [id, versionId, baseId === baseA ? alice : bob]);
    }
    await db.admin.query('commit');
  } catch (error) {
    await db.admin.query('rollback');
    throw error;
  }
  return { templateId, versionId, baseA, baseB, patients, patientB };
}

function evolve(source: Definition): Definition {
  const payload = JSON.parse(JSON.stringify(source)) as Definition;
  payload.fields.push(
    fieldDefinition('e7_facultatif', 'patient', 'sec01_sub'),
    fieldDefinition('e7_obligatoire', 'patient', 'sec02', { required: true }),
  );
  // Association diagnostique : le bloc devient conditionné au code `target`, `common_code` reste
  // commun seulement ; aucune valeur n'est créée.
  payload.rules.push({
    rule: {
      if: { field: 'diagnosis_driver', operator: 'contains_any', value: ['target'] },
      then: { section: 'bloc_cible', operator: 'visible' },
    },
    message: 'Bloc cible',
    severity: 'warn',
  });
  payload.diagnosisConfiguration.push({
    scope: 'patient', diagnosisFieldKey: 'diagnosis_driver', terminologyReleaseId: null, commonOnlyCodes: ['common_code'],
  });
  return payload;
}

function item(context: Context, key: string): ContextField {
  const found = context.fields.find((candidate) => candidate.field_key === key);
  if (!found) throw new Error(`Champ absent du contexte : ${key}`);
  return found;
}

const readPatient = (fixture: Fixture, patientId: string, uid = alice) =>
  rpc<Context>(uid, 'select public.read_patient_form_context($1,$2) as result', [fixture.baseA, patientId], false);

const completePatient = (fixture: Fixture, patientId: string, context: Context, patch: Record<string, unknown>,
  operationId: string, uid = alice) =>
  rpc<Record<string, unknown>>(uid,
    'select public.update_patient_compatible($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9) as result',
    [fixture.baseA, patientId, JSON.stringify(patch), context.validation_status, null,
      context.record_revision, context.record_definition_revision, operationId, context.context_fingerprint],
    false);

beforeAll(async () => {
  db = await startTestDb({ seed: true });
  const ids = new Map<string, string>(
    (await db.admin.query('select email,id from auth.users')).rows.map((row) => [row.email, row.id]),
  );
  alice = ids.get('alice@demo.test')!;
  bob = ids.get('bob@demo.test')!;
  editor = ids.get('editor@demo.test')!;
}, 180_000);

afterAll(async () => { await db?.stop(); });

describe('E7 campagne intégrée : 216 variables, 21 sections, 26 règles, deux bases', () => {
  let fixture: Fixture;
  let targetVersionId: string;

  test('la fixture a la taille annoncée et les deux bases partagent le jeu initial', async () => {
    fixture = await createFixture();
    const counts = (await db.admin.query(`
      select
        (select count(*)::int from public.template_field where template_version_id=$1) as fields,
        (select count(*)::int from public.template_section where template_version_id=$1) as sections,
        (select count(*)::int from public.template_section where template_version_id=$1 and parent_section_id is not null) as subsections,
        (select count(*)::int from public.validation_rule where template_version_id=$1) as rules,
        (select count(*)::int from public.template_common_group where template_version_id=$1) as groups,
        (select count(distinct current_template_version_id)::int from public.base where id in ($2,$3)) as shared
    `, [fixture.versionId, fixture.baseA, fixture.baseB])).rows[0];
    expect(counts).toEqual({ fields: FIELD_COUNT, sections: SECTION_COUNT, subsections: 6, rules: RULE_COUNT, groups: 1, shared: 1 });
  });

  // Critères 1, 5, 7 (refus sémantique couvert ailleurs), 9, 10, 12.
  test('ouverture, préparation, impact, refus aux non-gestionnaires, application et rejeu', async () => {
    const before = await clinicalState(fixture);

    // Critère 10 : ouvrir n'enregistre rien et n'écrit aucune donnée clinique.
    const opened = await rpc<{ persisted: boolean; context: { sourceRevision: number; sourceFingerprint: string; definition: Definition } }>(
      alice, 'select public.open_or_resume_form_preparation($1) as result', [fixture.baseA]);
    expect(opened.persisted).toBe(false);
    expect(opened.context.definition.fields).toHaveLength(FIELD_COUNT);
    expect(opened.context.definition.sections).toHaveLength(SECTION_COUNT);
    expect(opened.context.definition.rules).toHaveLength(RULE_COUNT);
    expect(await clinicalState(fixture)).toEqual(before);

    // Critère 12 : un membre qui peut saisir ne peut ni ouvrir ni enregistrer la préparation.
    await expect(rpc(editor, 'select public.open_or_resume_form_preparation($1) as result', [fixture.baseA]))
      .rejects.toThrow('FORM_PREPARATION_FORBIDDEN');

    const payload = evolve(opened.context.definition);
    const source = [opened.context.sourceRevision, opened.context.sourceFingerprint] as const;

    // Critère 10 : une préparation abandonnée n'écrit rien de clinique.
    const discardedId = randomUUID();
    await rpc(alice, 'select public.save_form_preparation($1,$2,$3,$4,$5,$6,$7::jsonb) as result',
      [discardedId, fixture.baseA, 0, ...source, randomUUID(), JSON.stringify(payload)]);
    await rpc(alice, 'select public.discard_form_preparation($1,$2,$3,$4,$5) as result',
      [discardedId, 1, ...source, randomUUID()]);
    expect(await clinicalState(fixture)).toEqual(before);

    const preparationId = randomUUID();
    const saved = await rpc<{ preparation: { state: string; classification: string } }>(alice,
      'select public.save_form_preparation($1,$2,$3,$4,$5,$6,$7::jsonb) as result',
      [preparationId, fixture.baseA, 0, ...source, randomUUID(), JSON.stringify(payload)]);
    expect(saved.preparation).toMatchObject({ state: 'active', classification: 'additive_required' });
    await expect(rpc(editor, 'select public.preview_form_preparation($1,$2,$3,$4,$5) as result',
      [preparationId, 1, ...source, randomUUID()])).rejects.toThrow('FORM_PREPARATION_FORBIDDEN');

    // Critère 10 : l'aperçu d'impact compte les fiches du serveur sans les modifier.
    const previewed = await rpc<{ preparation: { state: string }; impact: Record<string, unknown> }>(alice,
      'select public.preview_form_preparation($1,$2,$3,$4,$5) as result', [preparationId, 1, ...source, randomUUID()]);
    expect(previewed.preparation.state).toBe('ready');
    expect(previewed.impact).toMatchObject({
      clinicalWrites: { patients: 0, encounters: 0, values: 0 },
      identityWrites: 0,
      documentWrites: 0,
      serverCounts: { patients: 5, encounters: 5 },
    });
    expect(previewed.impact.addedFields).toHaveLength(2);
    expect(previewed.impact.addedDiagnosisAssociations).toEqual([
      expect.objectContaining({ scope: 'patient', diagnosisFieldKey: 'diagnosis_driver', commonOnlyCodeCount: 1 }),
    ]);
    expect(await clinicalState(fixture)).toEqual(before);

    // Critère 9 : le rejeu de la même opération rend le même reçu et n'applique qu'une fois.
    const operationId = randomUUID();
    const applied = await rpc<{ operationId: string; application: { targetTemplateVersionId: string; targetRevision: number } }>(alice,
      'select public.apply_form_preparation($1,$2,$3,$4,$5) as result', [preparationId, 1, ...source, operationId]);
    const replayed = await rpc<typeof applied>(alice,
      'select public.apply_form_preparation($1,$2,$3,$4,$5) as result', [preparationId, 1, ...source, operationId]);
    expect(replayed.application.targetTemplateVersionId).toBe(applied.application.targetTemplateVersionId);
    expect(Number(applied.application.targetRevision)).toBe(2);
    targetVersionId = applied.application.targetTemplateVersionId;
    const versions = (await db.admin.query(
      'select count(*)::int as n from public.template_version where derived_from_preparation_id=$1', [preparationId],
    )).rows[0].n;
    expect(versions).toBe(1);

    // Critères 1 et 2 : aucune base ni fiche nouvelle, aucune valeur clinique écrite ; seule A
    // change de révision et B garde le jeu initial.
    const after = await clinicalState(fixture);
    expect(after).toEqual(before);
    const bases = (await db.admin.query(
      'select id,current_template_version_id from public.base where id in ($1,$2)', [fixture.baseA, fixture.baseB],
    )).rows;
    expect(Object.fromEntries(bases.map((row) => [row.id, row.current_template_version_id]))).toEqual({
      [fixture.baseA]: targetVersionId,
      [fixture.baseB]: fixture.versionId,
    });
    const target = (await db.admin.query(`
      select
        (select count(*)::int from public.template_field where template_version_id=$1) as fields,
        (select count(*)::int from public.template_section where template_version_id=$1) as sections,
        (select count(*)::int from public.validation_rule where template_version_id=$1) as rules
    `, [targetVersionId])).rows[0];
    expect(target).toEqual({ fields: FIELD_COUNT + 2, sections: SECTION_COUNT, rules: RULE_COUNT + 1 });
  }, 120_000);

  // Critères 2, 4, 5, 6, 11.
  test('les anciennes fiches curatées voient les ajouts vides, la couverture et les quatre états', async () => {
    const covered = await readPatient(fixture, fixture.patients.covered);
    expect(covered.validation_status).toBe('curated');
    expect(covered.record_definition_revision).toBe(fixture.versionId);
    expect(covered.active_revision).toBe(2);
    // Critère 2 : la variable ajoutée est présente mais vide, sans valeur inventée.
    expect(item(covered, 'e7_facultatif')).toMatchObject({ definition_state: 'not_defined', value_state: 'empty' });
    expect(item(covered, 'e7_facultatif')).not.toHaveProperty('value');
    // Critère 4 : l'obligatoire ajoutée est « à compléter » sans invalider le statut ni le passé.
    expect(covered.completeness).toMatchObject({ historical_complete: true, current_complete: false });
    expect(covered.completeness.current_missing_field_keys).toContain('e7_obligatoire');
    expect(covered.completeness.current_missing_field_keys).not.toContain('e7_facultatif');

    // Critère 4 : chaque fiche compte l'ajout obligatoire dans son propre contexte ; la file
    // « A compléter » de la base n'en fait pas une obligation rétroactive des fiches curatées.
    for (const id of Object.values(fixture.patients)) {
      expect((await readPatient(fixture, id)).completeness.current_missing_field_keys).toContain('e7_obligatoire');
    }
    const queue = await rpc<{ items: Array<{ kind: string; patientId: string }> }>(alice,
      'select public.base_completion_queue_page($1,500,0) as result', [fixture.baseA], false);
    expect(queue.items.filter((entry) => entry.kind === 'patient')).toEqual([]);
    const statuses = (await db.admin.query(
      'select distinct validation_status from public.patient where base_id=$1', [fixture.baseA],
    )).rows.map((row) => row.validation_status);
    expect(statuses).toEqual(['curated']);

    // Critères 5 et 6 : couvert, multiple, sans bloc, mixte et aucun diagnostic.
    const coverage = async (id: string) => (await readPatient(fixture, id)).diagnosis_coverage;
    expect((await coverage(fixture.patients.covered)).diagnostics)
      .toEqual([{ code: 'target', status: 'covered', blockKeys: ['bloc_cible'] }]);
    expect((await coverage(fixture.patients.multiple)).counts)
      .toEqual({ covered: 1, common_only: 0, uncovered: 1, unclassified: 0 });
    expect((await coverage(fixture.patients.uncovered)).diagnostics)
      .toEqual([{ code: 'other', status: 'uncovered', blockKeys: [] }]);
    expect((await coverage(fixture.patients.mixed)).counts)
      .toEqual({ covered: 1, common_only: 1, uncovered: 0, unclassified: 0 });
    expect((await coverage(fixture.patients.none)).diagnostics).toEqual([]);

    // Critère 11 : non définie à la révision, définie vide, non applicable, absence codée.
    const uncovered = await readPatient(fixture, fixture.patients.uncovered);
    expect(item(uncovered, 'bloc_val')).toMatchObject({
      definition_state: 'defined', applicability: 'not_applicable', value_state: 'not_applicable',
    });
    expect(uncovered.values).not.toHaveProperty('bloc_val');
    const none = await readPatient(fixture, fixture.patients.none);
    expect(item(none, 'p_var_045')).toMatchObject({ definition_state: 'defined', value_state: 'explicit_missing' });
    expect(item(none, 'p_var_048')).toMatchObject({ definition_state: 'defined', value_state: 'empty' });
    expect(item(none, 'e7_facultatif')).toMatchObject({ definition_state: 'not_defined', value_state: 'empty' });

    // La valeur historique masquée reste en base : rien n'est supprimé par l'association.
    const stored = (await db.admin.query('select data from public.patient where id=$1', [fixture.patients.uncovered])).rows[0].data;
    expect(stored.bloc_val).toBe('historique masqué');
  });

  // Critères 3, 9, 12, 14.
  test('compléter une ancienne fiche garde les valeurs, trace l’auteur et reste idempotent', async () => {
    const before = await readPatient(fixture, fixture.patients.covered);
    const storedBefore = (await db.admin.query('select data from public.patient where id=$1', [fixture.patients.covered])).rows[0].data;
    const operationId = randomUUID();
    const receipt = await completePatient(fixture, fixture.patients.covered, before,
      { e7_facultatif: 'complément fictif', e7_obligatoire: 'renseigné' }, operationId, editor);
    const replay = await completePatient(fixture, fixture.patients.covered, before,
      { e7_facultatif: 'complément fictif', e7_obligatoire: 'renseigné' }, operationId, editor);
    expect(replay).toEqual(receipt);

    const row = (await db.admin.query(
      'select data,validation_status,row_version from public.patient where id=$1', [fixture.patients.covered],
    )).rows[0];
    expect(row.validation_status).toBe('curated');
    expect(Number(row.row_version)).toBe(Number(before.record_revision) + 1);
    expect(row.data).toEqual({ ...storedBefore, e7_facultatif: 'complément fictif', e7_obligatoire: 'renseigné' });

    const provenance = (await db.admin.query(`
      select field_key, origin, captured_by from public.record_field_provenance
       where record_kind='patient' and record_id=$1 and field_key like 'e7_%' order by field_key
    `, [fixture.patients.covered])).rows;
    expect(provenance).toEqual([
      expect.objectContaining({ field_key: 'e7_facultatif', origin: 'completion', captured_by: editor }),
      expect.objectContaining({ field_key: 'e7_obligatoire', origin: 'completion', captured_by: editor }),
    ]);

    const after = await readPatient(fixture, fixture.patients.covered);
    expect(after.completeness.current_complete).toBe(true);
    expect(item(after, 'e7_facultatif')).toMatchObject({ value_state: 'present', value: 'complément fictif' });

    // Critère 14 : un champ inconnu est refusé sans écriture, même avec un contexte frais.
    await expect(completePatient(fixture, fixture.patients.covered, after, { champ_inconnu: 'x' }, randomUUID(), editor))
      .rejects.toMatchObject({ code: 'P0001' });
    const unchanged = (await db.admin.query('select data,row_version from public.patient where id=$1', [fixture.patients.covered])).rows[0];
    expect(unchanged).toEqual({ data: row.data, row_version: row.row_version });

    // Base B : aucune variable ajoutée, fiche intacte.
    const patientB = (await db.admin.query('select data,template_version_id from public.patient where id=$1', [fixture.patientB])).rows[0];
    expect(patientB).toEqual({ data: { sexe: 'M', diagnosis_driver: ['target'] }, template_version_id: fixture.versionId });
  });
});
