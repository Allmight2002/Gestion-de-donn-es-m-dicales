import { assert, assertAlmostEquals, assertEquals, assertStringIncludes, assertThrows } from '@std/assert';
import * as XLSX from 'xlsx';
import {
  assertExportShapeWithinLimits,
  buildExportFilename,
  EXPORT_LIMITS,
  exportFilenameSegment,
  type GenerateExportDeps,
  handleGenerateExport,
} from './handler.ts';
import {
  type DbResult,
  errorResult,
  fakeSupabaseClient,
  type FromCall,
  makeRequest,
  okResult,
  readResponse,
  type Responder,
} from '../_shared/testing.ts';
import { assertNoIdentity } from './exportContract.ts';
import L72D_BASELINE from './l72dBaseline.json' with { type: 'json' };

const COHORT = '123e4567-e89b-42d3-a456-426614174000';
const BASE = '223e4567-e89b-42d3-a456-426614174000';
const TV = '323e4567-e89b-42d3-a456-426614174000';
const SOURCE_REVISION = `v1:${BASE}:0:0:0:0`;
const SERVICE_KEY = 'sb_secret_service_role_key_value';

const ENCOUNTER = {
  id: 'e1',
  patient_id: 'p1',
  template_version_id: TV,
  encounter_date: '2020-01-01',
  encounter_type: 'visit',
  age_value: 3,
  age_unit: 'y',
  // Trois cas metier : nombre negatif legitime, formule CSV dangereuse, valeur manquante codifiee.
  data: { sbp: -5, danger: '=SUM(A1)', miss: { __missing__: 'inconnu' } },
};
const FIELDS = [
  {
    id: 'f1',
    template_version_id: TV,
    field_key: 'sbp',
    label: 'SBP',
    description: 'Mesure assise apres cinq minutes de repos',
    scope: 'encounter',
    section: 'vitals',
    type: 'number',
    unit: 'mmHg',
    allowed_values: null,
    display_order: 1,
  },
  {
    id: 'f2',
    template_version_id: TV,
    field_key: 'danger',
    label: 'D',
    scope: 'encounter',
    section: 'x',
    type: 'text',
    unit: null,
    allowed_values: null,
    display_order: 2,
  },
  {
    id: 'f3',
    template_version_id: TV,
    field_key: 'miss',
    label: 'M',
    scope: 'encounter',
    section: 'x',
    type: 'text',
    unit: null,
    allowed_values: null,
    display_order: 3,
  },
];

// L31 : les sections de la version. Le dictionnaire les nomme ; sans elles, la lecture
// echoue franchement plutot que de produire un dictionnaire aux sections anonymes.
const SECTIONS = [
  { id: 's1', template_version_id: TV, section_key: 'vitals', label: 'Constantes', display_order: 0 },
  { id: 's2', template_version_id: TV, section_key: 'x', label: 'Divers', display_order: 1 },
];

// E6 : les revisions de definition de la base, reliees par `derived_from`. Par defaut une
// seule : la cohorte ne melange alors aucune revision et le fichier reste celui d'avant le lot.
const VERSIONS = [
  {
    id: TV,
    version_number: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    applied_at: null,
    derived_from_template_version_id: null,
  },
];

interface Opts {
  user?: { data: { user: { id: string } | null }; error?: unknown };
  cohort?: unknown;
  base?: unknown;
  canExport?: unknown;
  uploadError?: unknown;
  insertError?: unknown;
  throwBuild?: boolean;
  onStorage?: (method: string, args: unknown[]) => void;
  memberRows?: Array<{ patient_id: string }>;
  patientRows?: unknown[];
  encounterMemberRows?: Array<{ encounter_id: string }>;
  encounterRows?: unknown[];
  /** UX-16 : rubriques communes servies par la doublure ; vide = aucune rubrique declaree. */
  commonGroupRows?: Array<Record<string, unknown>>;
  /** E6 : revisions de definition servies par la doublure. */
  versionRows?: Array<Record<string, unknown>>;
  /** E6 : origines de valeur servies par la doublure ; vide = aucun complement enregistre. */
  provenanceRows?: Array<Record<string, unknown>>;
  /** E6 : comptes servant a nommer l'auteur d'un complement. */
  profileRows?: Array<Record<string, unknown>>;
  /** E6 : variables servies par la doublure, toutes revisions confondues. */
  fieldRows?: Array<Record<string, unknown>>;
  /** E6 : sections servies par la doublure. */
  sectionRows?: Array<Record<string, unknown>>;
  incompleteRecords?: Array<{ record_kind: string; record_id: string }>;
  incompleteError?: unknown;
  revisionResults?: DbResult[];
  fromResponder?: (call: FromCall) => DbResult | undefined;
}

function queriedRows<T extends Record<string, unknown>>(
  call: FromCall,
  input: T[],
  orderKey: keyof T,
): DbResult {
  let rows = [...input];
  // Les filtres `eq` ne sont appliques qu'aux lignes qui PORTENT la colonne : la doublure sert
  // des tables dont certaines n'ont pas la colonne de jointure du vrai schema, et les filtrer
  // sur une colonne absente les ferait toutes disparaitre.
  for (const op of call.ops.filter((candidate) => candidate.m === 'eq')) {
    const [column, expected] = op.a as [string, unknown];
    rows = rows.filter((row) => !(column in row) || row[column] === expected);
  }
  for (const op of call.ops.filter((candidate) => candidate.m === 'in')) {
    const [column, rawValues] = op.a as [string, unknown[]];
    const values = new Set(rawValues);
    rows = rows.filter((row) => values.has(row[column]));
  }
  rows.sort((left, right) => String(left[orderKey]).localeCompare(String(right[orderKey])));
  const total = rows.length;
  const range = call.ops.findLast((op) => op.m === 'range');
  if (range) {
    const [from, to] = range.a as [number, number];
    rows = rows.slice(from, to + 1);
  }
  return okResult(rows, total);
}

function deps(opts: Opts = {}): GenerateExportDeps {
  const cohort = 'cohort' in opts
    ? opts.cohort
    : { id: COHORT, base_id: BASE, name: 'Traumatismes craniens', cohort_type: 'snapshot' };
  const base = 'base' in opts ? opts.base : { name: 'Urgences pediatriques', current_template_version_id: TV };
  const userResponder: Responder = (call) =>
    call.kind === 'rpc' && call.rpc === 'can_export_data' ? okResult(opts.canExport ?? true) : okResult(null);
  const adminResponder: Responder = (call) => {
    // Filtre de completude : par defaut aucune fiche ecartee.
    if (call.kind === 'rpc' && call.rpc === 'export_source_revision') {
      return opts.revisionResults?.shift() ?? okResult(SOURCE_REVISION);
    }
    if (call.kind === 'rpc' && call.rpc === 'export_incomplete_records') {
      return opts.incompleteError ? errorResult(opts.incompleteError) : okResult(opts.incompleteRecords ?? []);
    }
    if (call.kind === 'storage') {
      opts.onStorage?.(call.method, call.args);
      if (call.method === 'upload') return opts.uploadError ? errorResult(opts.uploadError) : okResult({ path: 'p' });
      return okResult([{}]);
    }
    if (call.kind === 'from') {
      const override = opts.fromResponder?.(call);
      if (override) return override;
      switch (call.table) {
        case 'cohort':
          return okResult(cohort);
        case 'base':
          return okResult(base);
        case 'cohort_member':
          return queriedRows(call, opts.memberRows ?? [{ patient_id: 'p1' }], 'patient_id');
        case 'patient':
          return queriedRows(
            call,
            (opts.patientRows ?? [{ id: 'p1', patient_code: 'P001', template_version_id: TV, data: {} }]) as Array<
              Record<string, unknown>
            >,
            'id',
          );
        case 'cohort_encounter_member':
          return queriedRows(call, opts.encounterMemberRows ?? [{ encounter_id: 'e1' }], 'encounter_id');
        case 'encounter':
          return queriedRows(call, (opts.encounterRows ?? [ENCOUNTER]) as Array<Record<string, unknown>>, 'id');
        case 'template_field':
          return queriedRows(call, (opts.fieldRows ?? FIELDS) as Array<Record<string, unknown>>, 'id');
        case 'template_section':
          return queriedRows(call, (opts.sectionRows ?? SECTIONS) as Array<Record<string, unknown>>, 'id');
        case 'template_version':
          return queriedRows(call, (opts.versionRows ?? VERSIONS) as Array<Record<string, unknown>>, 'id');
        case 'record_field_provenance':
          return queriedRows(call, (opts.provenanceRows ?? []) as Array<Record<string, unknown>>, 'id');
        case 'profiles':
          return queriedRows(call, (opts.profileRows ?? []) as Array<Record<string, unknown>>, 'id');
        case 'template_common_group':
          return queriedRows(call, opts.commonGroupRows ?? [], 'id');
        case 'export_log':
          return opts.insertError ? errorResult(opts.insertError) : okResult({
            id: 'exp1',
            format: 'csv',
            patient_count: 1,
            encounter_count: 1,
            stored_file_path: 'x',
            generation_mode: 'server',
          });
      }
    }
    return okResult(null);
  };
  const asUser = fakeSupabaseClient({
    role: 'user',
    user: opts.user ?? { data: { user: { id: 'u1' } } },
    responder: userResponder,
  });
  const admin = fakeSupabaseClient({ role: 'admin', responder: adminResponder });
  return {
    buildClients: () => {
      if (opts.throwBuild) throw new Error(`Configuration serveur manquante: ${SERVICE_KEY}`);
      return { asUser, admin };
    },
    newId: () => 'fixed-uuid',
    now: () => 1_700_000_000_000,
    nowIso: () => '2026-07-12T00:00:00.000Z',
  };
}

const body = (format: 'csv' | 'xlsx' = 'csv') => ({ cohortId: COHORT, format });

for (const format of ['csv', 'xlsx'] as const) {
  for (const component of [2, 3, 4, 5]) {
    Deno.test(`generate-export: ${format} refuse une revision modifiee (${component}) sans upload ni journal`, async () => {
      const changed = SOURCE_REVISION.split(':');
      changed[component] = '1';
      const effects: string[] = [];
      const response = await handleGenerateExport(
        makeRequest({ body: body(format) }),
        deps({
          revisionResults: [okResult(SOURCE_REVISION), okResult(changed.join(':'))],
          onStorage: (method) => effects.push(method),
          fromResponder: (call) => {
            if (call.table === 'export_log') effects.push('export_log');
            return undefined;
          },
        }),
      );
      const { status, body: result } = await readResponse(response);
      assertEquals(status, 409);
      assertEquals(result.code, 'EXPORT_SOURCE_CHANGED');
      assertEquals(effects, []);
    });
  }
}

for (const atEnd of [false, true]) {
  for (
    const bad of [errorResult({ message: 'RPC indisponible' }), okResult(null), okResult(0), okResult('v1:invalid')]
  ) {
    Deno.test(`generate-export: revision illisible refusee (${atEnd ? 'fin' : 'debut'}, ${JSON.stringify(bad)})`, async () => {
      const effects: string[] = [];
      const response = await handleGenerateExport(
        makeRequest({ body: body() }),
        deps({
          revisionResults: [...(atEnd ? [okResult(SOURCE_REVISION)] : []), bad],
          onStorage: (method) => effects.push(method),
        }),
      );
      const { status, body: result } = await readResponse(response);
      assertEquals(status, bad.error ? 500 : 409);
      assertEquals(result.resource, 'source_revision');
      assertEquals(effects, []);
    });
  }
}

Deno.test('generate-export: nom de cohorte relu apres ouverture de la fenetre controlee et revision journalisee', async () => {
  let reads = 0;
  let log: Record<string, unknown> | undefined;
  const response = await handleGenerateExport(
    makeRequest({ body: body() }),
    deps({
      fromResponder: (call) => {
        if (call.table === 'cohort') {
          reads++;
          return okResult({
            id: COHORT,
            base_id: BASE,
            name: reads === 1 ? 'Ancien nom' : 'Nom courant',
            cohort_type: 'snapshot',
          });
        }
        if (call.table === 'export_log') {
          log = call.ops.find((op) => op.m === 'insert')?.a[0] as Record<string, unknown>;
        }
        return undefined;
      },
    }),
  );
  assertEquals(response.status, 200);
  assertEquals(log?.cohort_name, 'Nom courant');
  assertEquals((log?.export_options as Record<string, unknown>).source_revision, SOURCE_REVISION);
});

Deno.test('generate-export: mutation pendant la derniere lecture de provenance detectee', async () => {
  const revisions = [okResult(SOURCE_REVISION)];
  const effects: string[] = [];
  let provenanceRead = false;
  const response = await handleGenerateExport(
    makeRequest({ body: body('xlsx') }),
    deps({
      revisionResults: revisions,
      onStorage: (method) => effects.push(method),
      fromResponder: (call) => {
        if (call.table === 'record_field_provenance') {
          provenanceRead = true;
          revisions.push(okResult(`v1:${BASE}:1:0:0:0`));
        }
        if (call.table === 'export_log') effects.push('export_log');
        return undefined;
      },
    }),
  );
  assertEquals(provenanceRead, true);
  assertEquals(response.status, 409);
  assertEquals((await readResponse(response)).body.code, 'EXPORT_SOURCE_CHANGED');
  assertEquals(effects, []);
});

Deno.test('generate-export: rattachement de cohorte modifie apres autorisation refuse', async () => {
  let reads = 0;
  const effects: string[] = [];
  const response = await handleGenerateExport(
    makeRequest({ body: body() }),
    deps({
      onStorage: (method) => effects.push(method),
      fromResponder: (call) => {
        if (call.table === 'cohort') {
          reads++;
          return okResult({
            id: COHORT,
            base_id: reads === 1 ? BASE : TV,
            name: 'Synthetique',
            cohort_type: 'snapshot',
          });
        }
        return undefined;
      },
    }),
  );
  assertEquals(response.status, 409);
  assertEquals(effects, []);
});

Deno.test('nom export : base, cohorte, mode, profil, horodatage et format sont lisibles', () => {
  assertEquals(
    buildExportFilename(
      'Urgences pediatriques',
      'Traumatismes craniens',
      'encounter',
      'analysis',
      '2026-07-28T06:15:09.123Z',
      'xlsx',
    ),
    'meddata_urgences-pediatriques_traumatismes-craniens_rencontres_analyse_2026-07-28_06-15-09Z.xlsx',
  );
  assertEquals(
    buildExportFilename(
      'Base',
      'Cohorte',
      'patient',
      'complete',
      '2026-07-28T06:15:09.123Z',
      'csv',
    ),
    'meddata_base_cohorte_patients_complet_2026-07-28_06-15-09Z.csv',
  );
});

Deno.test('nom export : accents, separateurs et contenu hostile sont neutralises', () => {
  assertEquals(exportFilenameSegment('  Etude / Cœur : ete 2026  ', 'base'), 'etude-coeur-ete-2026');
  assertEquals(exportFilenameSegment('../..\\CON?.xlsx', 'cohorte'), 'con-xlsx');
  assertEquals(exportFilenameSegment('***', 'cohorte'), 'cohorte');
});

Deno.test('generate-export: auth absente -> 401', async () => {
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ auth: null, body: body() }), deps()));
  assertEquals(status, 401);
});

Deno.test('generate-export: config indisponible -> 500', async () => {
  const { status } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body() }), deps({ throwBuild: true })),
  );
  assertEquals(status, 500);
});

Deno.test('generate-export: permission insuffisante -> 403', async () => {
  const { status, body: b } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body() }), deps({ canExport: false })),
  );
  assertEquals(status, 403);
  assertEquals(b.error, 'Acces export refuse');
});

Deno.test('generate-export: le chemin conserve un identifiant unique et expose un nom lisible', async () => {
  let uploadedPath = '';
  let downloadFilename = '';
  const { status, body: responseBody } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: { ...body('csv'), options: { mode: 'patient' } } }),
      deps({
        cohort: {
          id: COHORT,
          base_id: BASE,
          name: 'Diabete / suivi annuel',
          cohort_type: 'snapshot',
        },
        base: { name: 'Hopital Central de Yaounde' },
        onStorage: (method, args) => {
          if (method === 'upload') uploadedPath = args[0] as string;
        },
        fromResponder: (call) => {
          if (call.table !== 'export_log') return undefined;
          const insert = call.ops.find((operation) => operation.m === 'insert');
          const row = insert?.a[0] as { export_options?: { download_filename?: string } } | undefined;
          downloadFilename = row?.export_options?.download_filename ?? '';
          return undefined;
        },
      }),
    ),
  );
  assertEquals(status, 200);
  assertEquals(
    uploadedPath,
    `${BASE}/${COHORT}/1700000000000-fixed-uuid.csv`,
  );
  assertEquals(
    downloadFilename,
    'meddata_hopital-central-de-yaounde_diabete-suivi-annuel_patients_analyse_2026-07-12_00-00-00Z.csv',
  );
  assertEquals(responseBody.stored_file_path, 'x');
});

Deno.test('generate-export: profil par defaut = analyse, journalise et identifiable dans le nom (L45)', async () => {
  let logged: Record<string, unknown> | undefined;
  const d = deps({
    fromResponder: (call) => {
      if (call.table !== 'export_log') return undefined;
      logged = call.ops.find((operation) => operation.m === 'insert')?.a[0] as Record<string, unknown>;
      return undefined;
    },
  });
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body() }), d));
  assertEquals(status, 200);
  const options = (logged?.export_options ?? {}) as { profile?: unknown; download_filename?: unknown };
  // Un appel sans profil (compatibilite ancienne) est bien un export Analyse.
  assertEquals(options.profile, 'analysis');
  assertStringIncludes(String(options.download_filename), '_analyse_');
});

Deno.test('generate-export: profil explicite complete conserve la structure et le journal (L45)', async () => {
  let logged: Record<string, unknown> | undefined;
  const d = deps({
    fromResponder: (call) => {
      if (call.table !== 'export_log') return undefined;
      logged = call.ops.find((operation) => operation.m === 'insert')?.a[0] as Record<string, unknown>;
      return undefined;
    },
  });
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: { ...body('csv'), options: { profile: 'complete' } } }),
      d,
    ),
  );
  assertEquals(status, 200);
  const options = (logged?.export_options ?? {}) as { profile?: unknown; download_filename?: unknown };
  assertEquals(options.profile, 'complete');
  assertStringIncludes(String(options.download_filename), '_complet_');
});

Deno.test('generate-export: profil inconnu -> 400 (refus explicite, aucun export possible)', async () => {
  const { status, body: b } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: { ...body('csv'), options: { profile: 'cible' } } }),
      deps(),
    ),
  );
  assertEquals(status, 400);
  assertEquals(b.error, 'options invalides');
});

Deno.test('generate-export: cohorte inexistante -> 404', async () => {
  const { status } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body() }), deps({ cohort: null })),
  );
  assertEquals(status, 404);
});

Deno.test('generate-export: cohorte non figee -> 409', async () => {
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: body() }),
      deps({ cohort: { id: COHORT, base_id: BASE, cohort_type: 'live' } }),
    ),
  );
  assertEquals(status, 409);
});

Deno.test('generate-export: patient historique hors perimetre ou masque -> export complet refuse', async () => {
  const { status, body: b, text } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: body() }),
      deps({ memberRows: [{ patient_id: 'p-other-base' }], patientRows: [] }),
    ),
  );
  assertEquals(status, 409);
  assertEquals(b.code, 'EXPORT_INCOMPLETE');
  assertEquals(b.resource, 'patients');
  assert(!text.includes('p-other-base'));
});

Deno.test('generate-export: rencontre historique absente ou hors base -> aucun sous-ensemble silencieux', async () => {
  const { status, body: b, text } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: body() }),
      deps({ encounterMemberRows: [{ encounter_id: 'e-other-base' }], encounterRows: [] }),
    ),
  );
  assertEquals(status, 409);
  assertEquals(b.code, 'EXPORT_INCOMPLETE');
  assertEquals(b.resource, 'encounters');
  assert(!text.includes('e-other-base'));
});

Deno.test('generate-export: rencontre valide sans cohort_member charge son parent dans la meme base', async () => {
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: { ...body(), options: { scope: 'matching' } } }),
      deps({
        memberRows: [],
        patientRows: [{ id: 'p2', patient_code: 'P002' }],
        encounterRows: [{ ...ENCOUNTER, patient_id: 'p2' }],
      }),
    ),
  );
  assertEquals(status, 200);
});

Deno.test('generate-export: plus de 1000 patients sont pagines sans doublon et les filtres sont segmentes', async () => {
  const patientRows = Array.from({ length: 1_205 }, (_, index) => ({
    id: `p${String(index).padStart(4, '0')}`,
    patient_code: `P${String(index).padStart(4, '0')}`,
    template_version_id: TV,
    data: {},
  }));
  const memberRows = patientRows.map((patient) => ({ patient_id: patient.id }));
  let memberPages = 0;
  let largestIn = 0;
  let uploaded: Blob | null = null;
  const d = deps({
    memberRows,
    patientRows,
    encounterMemberRows: [],
    fromResponder: (call) => {
      if (call.table === 'cohort_member' && call.ops.some((op) => op.m === 'range')) memberPages += 1;
      for (const op of call.ops.filter((candidate) => candidate.m === 'in')) {
        largestIn = Math.max(largestIn, (op.a[1] as unknown[]).length);
      }
      return undefined;
    },
    onStorage: (method, args) => {
      if (method === 'upload') uploaded = args[1] as Blob;
    },
  });

  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: { ...body(), options: { mode: 'patient', scope: 'matching' } } }),
      d,
    ),
  );
  assertEquals(status, 200);
  assert(memberPages >= 3);
  assert(largestIn <= 200);
  const uploadedBlob = uploaded as Blob | null;
  assert(uploadedBlob !== null);
  const lines = (await uploadedBlob.text()).split('\n');
  assertEquals(lines.length, patientRows.length + 1);
  assertEquals(new Set(lines.slice(1).map((line) => line.split(',')[0])).size, patientRows.length);
});

Deno.test('generate-export: plus de 1000 rencontres sont paginees exhaustivement', async () => {
  const encounterRows = Array.from({ length: 1_205 }, (_, index) => ({
    ...ENCOUNTER,
    id: `e${String(index).padStart(4, '0')}`,
  }));
  const encounterMemberRows = encounterRows.map((encounter) => ({ encounter_id: encounter.id }));
  let encounterMemberPages = 0;
  let largestIn = 0;
  const d = deps({
    encounterRows,
    encounterMemberRows,
    fromResponder: (call) => {
      if (call.table === 'cohort_encounter_member' && call.ops.some((op) => op.m === 'range')) {
        encounterMemberPages += 1;
      }
      for (const op of call.ops.filter((candidate) => candidate.m === 'in')) {
        largestIn = Math.max(largestIn, (op.a[1] as unknown[]).length);
      }
      return undefined;
    },
  });
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body() }), d));
  assertEquals(status, 200);
  assert(encounterMemberPages >= 3);
  assert(largestIn <= 200);
});

Deno.test('generate-export: erreur sur une page intermediaire -> export refuse', async () => {
  const members = Array.from({ length: 1_001 }, (_, index) => ({ patient_id: `p${index}` }));
  let uploads = 0;
  const d = deps({
    fromResponder: (call) => {
      if (call.table !== 'cohort_member') return undefined;
      const range = call.ops.findLast((op) => op.m === 'range');
      if (!range) return undefined;
      const [from, to] = range.a as [number, number];
      return from === 500
        ? errorResult({ message: 'page unavailable' })
        : okResult(members.slice(from, to + 1), members.length);
    },
    onStorage: (method) => {
      if (method === 'upload') uploads += 1;
    },
  });
  const { status, body: responseBody, text } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body() }), d),
  );
  assertEquals(status, 500);
  assertEquals(responseBody.code, 'EXPORT_READ_FAILED');
  assertEquals(responseBody.resource, 'patients');
  assertEquals(uploads, 0);
  assert(!text.includes('page unavailable'));
});

Deno.test('generate-export: page tronquee malgre le compte exact -> export refuse', async () => {
  const members = Array.from({ length: 1_001 }, (_, index) => ({ patient_id: `p${index}` }));
  const d = deps({
    fromResponder: (call) => {
      if (call.table !== 'cohort_member') return undefined;
      const range = call.ops.findLast((op) => op.m === 'range');
      if (!range) return undefined;
      const [from, to] = range.a as [number, number];
      if (from >= 900) return okResult([], members.length);
      const rows = from === 500 ? members.slice(500, 900) : members.slice(from, to + 1);
      return okResult(rows, members.length);
    },
  });
  const { status, body: responseBody } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body() }), d),
  );
  assertEquals(status, 409);
  assertEquals(responseBody.code, 'EXPORT_INCOMPLETE');
});

Deno.test('generate-export: doublon entre deux pages -> export refuse', async () => {
  const members = Array.from({ length: 1_000 }, (_, index) => ({ patient_id: `p${index}` }));
  const d = deps({
    fromResponder: (call) => {
      if (call.table !== 'cohort_member') return undefined;
      const range = call.ops.findLast((op) => op.m === 'range');
      if (!range) return undefined;
      const [from, to] = range.a as [number, number];
      if (from === 500) return okResult([members[499], ...members.slice(500, 999)], members.length);
      return okResult(members.slice(from, to + 1), members.length);
    },
  });
  const { status, body: responseBody } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body() }), d),
  );
  assertEquals(status, 409);
  assertEquals(responseBody.code, 'EXPORT_INCOMPLETE');
});

Deno.test('generate-export: limite produit depassee -> 413 explicite avant chargement complet', async () => {
  const d = deps({
    fromResponder: (call) => {
      if (call.table !== 'cohort_member') return undefined;
      return okResult([{ patient_id: 'p0' }], EXPORT_LIMITS.patients + 1);
    },
  });
  const { status, body: responseBody } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body() }), d),
  );
  assertEquals(status, 413);
  assertEquals(responseBody.code, 'EXPORT_LIMIT_EXCEEDED');
  assertEquals(responseBody.resource, 'patients');
  assertEquals(responseBody.limit, EXPORT_LIMITS.patients);
  assertEquals(responseBody.observed, EXPORT_LIMITS.patients + 1);
  assertStringIncludes(responseBody.error as string, 'patients');
  assertStringIncludes(responseBody.error as string, '10\u202f001');
  assertStringIncludes(responseBody.error as string, '10\u202f000');
  assertStringIncludes(responseBody.error as string, 'Réduisez la population');
});

Deno.test('generate-export: les colonnes de code de terminologie comptent dans la limite CSV', async () => {
  const terminologyFields = Array.from({ length: 498 }, (_, index) => ({
    id: `terminology-${index.toString().padStart(3, '0')}`,
    template_version_id: TV,
    field_key: `diagnostic_${index}`,
    label: `Diagnostic ${index}`,
    scope: 'encounter' as const,
    section: 'clinique',
    type: 'terminology',
    unit: null,
    allowed_values: null,
    display_order: index,
  }));
  const d = deps({
    fromResponder: (call) => call.table === 'template_field' ? queriedRows(call, terminologyFields, 'id') : undefined,
  });
  const { status, body: responseBody } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body('csv') }), d),
  );
  assertEquals(status, 413);
  assertEquals(responseBody.code, 'EXPORT_LIMIT_EXCEEDED');
  assertEquals(responseBody.resource, 'columns');
  assertEquals(responseBody.limit, EXPORT_LIMITS.csvColumns);
  assertEquals(responseBody.observed, 7 + terminologyFields.length * 2);
  assertStringIncludes(responseBody.error as string, 'colonnes');
  assertStringIncludes(responseBody.error as string, 'Sélectionnez moins de blocs');
});

Deno.test('generate-export: XLSX de 591 variables et 13 patients conserve toutes les colonnes', async () => {
  const fields = Array.from({ length: 591 }, (_, index) => ({
    ...FIELDS[0],
    id: `wide-${index.toString().padStart(3, '0')}`,
    field_key: `variable_${index}`,
    label: `Variable ${index}`,
    display_order: index,
  }));
  const patients = Array.from({ length: 13 }, (_, index) => ({
    id: `p${index.toString().padStart(2, '0')}`,
    patient_code: `P${index}`,
    template_version_id: TV,
    data: {},
  }));
  const encounters = patients.map((patient, index) => ({
    ...ENCOUNTER,
    id: `e${index.toString().padStart(2, '0')}`,
    patient_id: patient.id,
    data: Object.fromEntries(fields.map((field, fieldIndex) => [field.field_key, index * 1_000 + fieldIndex])),
  }));
  let uploaded: Blob | null = null;
  const d = deps({
    fieldRows: fields,
    memberRows: patients.map((patient) => ({ patient_id: patient.id })),
    patientRows: patients,
    encounterMemberRows: encounters.map((encounter) => ({ encounter_id: encounter.id })),
    encounterRows: encounters,
    onStorage: (method, args) => {
      if (method === 'upload') uploaded = args[1] as Blob;
    },
  });
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body('xlsx') }), d));
  assertEquals(status, 200);
  assert(uploaded);
  const wb = XLSX.read(await (uploaded as Blob).arrayBuffer(), { type: 'array' });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['Données'], { header: 1 }) as unknown[][];
  assertEquals(rows.length, 14);
  assertEquals(rows[0].length, 7 + fields.length);
  // Toutes les valeurs, y compris la derniere colonne, survivent a la relecture du XLSX.
  // L'ordre des lignes depend du code patient, pas de l'ordre de creation des fiches.
  const values = rows.slice(1).map((row) => row.slice(7)) as number[][];
  values.sort((left, right) => left[0] - right[0]);
  assertEquals(values, patients.map((_, index) => fields.map((__, fieldIndex) => index * 1_000 + fieldIndex)));
});

for (const format of ['csv', 'xlsx'] as const) {
  Deno.test(`generate-export: ${format} conserve les plafonds de colonnes et de cellules`, () => {
    const columns = format === 'xlsx' ? EXPORT_LIMITS.xlsxColumns : EXPORT_LIMITS.csvColumns;
    assertExportShapeWithinLimits(1, columns, format);
    assertThrows(() => assertExportShapeWithinLimits(1, columns + 1, format));
    assertThrows(() => assertExportShapeWithinLimits(1_000, 1_000, format));
  });
}

Deno.test('generate-export: les cellules des feuilles multivaluees depassent proprement le plafond', () => {
  const longSheetCells = (Math.ceil(EXPORT_LIMITS.cells / 5) + 1) * 5;
  assertThrows(
    () => assertExportShapeWithinLimits(1, 1, 'xlsx', longSheetCells),
    Error,
  );
});

Deno.test('generate-export: CSV genere respecte le contrat anti-formule/negatifs/manquants', async () => {
  let uploaded: Uint8Array | null = null;
  // On intercepte l'upload via un responder qui capture les octets reellement ecrits.
  const adminResponder: Responder = (call) => {
    if (call.kind === 'rpc' && call.rpc === 'export_source_revision') return okResult(SOURCE_REVISION);
    if (call.kind === 'rpc' && call.rpc === 'export_incomplete_records') return okResult([]);
    if (call.kind === 'storage' && call.method === 'upload') {
      const blob = call.args[1] as Blob;
      return blob.arrayBuffer().then((buf) => {
        uploaded = new Uint8Array(buf);
        return okResult({ path: 'p' });
      });
    }
    if (call.kind === 'storage') return okResult([{}]);
    if (call.kind === 'from') {
      switch (call.table) {
        case 'cohort':
          return okResult({ id: COHORT, base_id: BASE, name: 'Cohorte de test', cohort_type: 'snapshot' });
        case 'base':
          return okResult({ name: 'Base de test', current_template_version_id: TV });
        case 'cohort_member':
          return okResult([{ patient_id: 'p1' }]);
        case 'patient':
          return okResult([{ id: 'p1', patient_code: 'P001', template_version_id: TV, data: {} }]);
        case 'cohort_encounter_member':
          return okResult([{ encounter_id: 'e1' }]);
        case 'encounter':
          return okResult([ENCOUNTER]);
        case 'template_field':
          return okResult(FIELDS);
        case 'template_section':
          return okResult(SECTIONS);
        case 'template_common_group':
          return okResult([]);
        case 'template_version':
          return okResult(VERSIONS);
        case 'record_field_provenance':
          return okResult([]);
        case 'profiles':
          return okResult([]);
        case 'export_log':
          return okResult({ id: 'exp1', format: 'csv' });
      }
    }
    return okResult(null);
  };
  const admin = fakeSupabaseClient({ role: 'admin', responder: adminResponder });
  const asUser = fakeSupabaseClient({
    role: 'user',
    user: { data: { user: { id: 'u1' } } },
    responder: (c) => c.kind === 'rpc' ? okResult(true) : okResult(null),
  });
  const custom: GenerateExportDeps = {
    buildClients: () => ({ asUser, admin }),
    newId: () => 'fixed-uuid',
    now: () => 1_700_000_000_000,
    nowIso: () => '2026-07-12T00:00:00.000Z',
  };
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body('csv') }), custom));
  assertEquals(status, 200);
  assert(uploaded !== null);
  const csv = new TextDecoder().decode(uploaded!);
  assertStringIncludes(csv, 'inconnu'); // valeur manquante codifiee
  assertStringIncludes(csv, '-5'); // nombre negatif legitime preserve
  assertStringIncludes(csv, "'=SUM(A1)"); // formule CSV neutralisee par apostrophe
});

Deno.test('generate-export: XLSX -> 200 avec feuilles multivaluees et types natifs', async () => {
  let uploadedBytes: Uint8Array | null = null;
  const multiField = {
    id: 'f_diag',
    template_version_id: TV,
    field_key: 'diagnostics',
    label: 'Diagnostics',
    scope: 'encounter',
    section: 'vitals',
    type: 'terminology',
    is_multiple: true,
    unit: null,
    allowed_values: null,
    display_order: 4,
  };
  const optionMultiField = {
    id: 'f_signes',
    template_version_id: TV,
    field_key: 'signes',
    label: 'Signes',
    scope: 'encounter',
    section: 'vitals',
    type: 'multiselect',
    unit: null,
    allowed_values: ['fievre'],
    allowed_options: [{ value_key: 'fievre', label: 'Fièvre', is_active: true }],
    display_order: 5,
  };
  const encWithMulti = {
    ...ENCOUNTER,
    data: {
      ...ENCOUNTER.data,
      diagnostics: [
        { code: '1A00', label: 'Cholera' },
        { code: 'BA00', label: 'Hypertension' },
      ],
      signes: ['code_historique_inconnu', 'fievre'],
    },
  };

  const adminResponder: Responder = (call) => {
    if (call.kind === 'rpc' && call.rpc === 'export_source_revision') return okResult(SOURCE_REVISION);
    if (call.kind === 'rpc' && call.rpc === 'export_incomplete_records') return okResult([]);
    if (call.kind === 'storage' && call.method === 'upload') {
      const blob = call.args[1] as Blob;
      return blob.arrayBuffer().then((buf) => {
        uploadedBytes = new Uint8Array(buf);
        return okResult({ path: 'p' });
      });
    }
    if (call.kind === 'storage') return okResult([{}]);
    if (call.kind === 'from') {
      switch (call.table) {
        case 'cohort':
          return okResult({ id: COHORT, base_id: BASE, name: 'Cohorte Test', cohort_type: 'snapshot' });
        case 'base':
          return okResult({ name: 'Base Test', current_template_version_id: TV });
        case 'cohort_member':
          return okResult([{ patient_id: 'p1' }]);
        case 'patient':
          return okResult([{ id: 'p1', patient_code: 'P0001', template_version_id: TV, data: {} }]);
        case 'cohort_encounter_member':
          return okResult([{ encounter_id: 'e1' }]);
        case 'encounter':
          return okResult([encWithMulti]);
        case 'template_field':
          return okResult([...FIELDS, multiField, optionMultiField]);
        case 'template_section':
          return okResult(SECTIONS);
        case 'template_common_group':
          return okResult([]);
        case 'template_version':
          return okResult(VERSIONS);
        case 'record_field_provenance':
          return okResult([]);
        case 'profiles':
          return okResult([]);
        case 'export_log':
          return okResult({ id: 'exp1', format: 'xlsx' });
      }
    }
    return okResult(null);
  };
  const admin = fakeSupabaseClient({
    role: 'admin',
    responder: adminResponder,
  });
  const asUser = fakeSupabaseClient({
    role: 'user',
    user: { data: { user: { id: 'u1' } } },
    responder: (c) => c.kind === 'rpc' ? okResult(true) : okResult(null),
  });
  const custom: GenerateExportDeps = {
    buildClients: () => ({ asUser, admin }),
    newId: () => 'fixed-uuid',
    now: () => 1_700_000_000_000,
    nowIso: () => '2026-07-12T00:00:00.000Z',
  };

  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body('xlsx') }), custom));
  assertEquals(status, 200);
  assert(uploadedBytes !== null);

  const wb = XLSX.read(uploadedBytes!, { type: 'array' });
  assertEquals(wb.SheetNames.includes('Données'), true);
  assertEquals(wb.SheetNames.includes('Dictionnaire'), true);
  assertEquals(wb.SheetNames.includes('diagnostics'), true);

  const diagSheet = XLSX.utils.sheet_to_json(wb.Sheets['diagnostics']) as Record<string, unknown>[];
  assertEquals(diagSheet.length, 2);
  assertEquals(diagSheet[0].patient_code, 'P0001');
  assertEquals(diagSheet[0].rang, 1);
  assertEquals(diagSheet[0].code, '1A00');
  assertEquals(diagSheet[0].label, 'Cholera');
  assertEquals(diagSheet[1].rang, 2);
  assertEquals(diagSheet[1].code, 'BA00');
  assertEquals(diagSheet[1].label, 'Hypertension');

  // L47 : le profil Analyse n'exprime pas un multiselect par une feuille relationnelle ni par
  // des colonnes concatennees — uniquement par ses indicatrices binaires (0/1 numeriques).
  assertEquals(wb.SheetNames.includes('signes'), false);
  const exportSheet = XLSX.utils.sheet_to_json(wb.Sheets['Données']) as Record<string, unknown>[];
  assertEquals(exportSheet[0]['has__encounter__signes__code_historique_inconnu'], 1);
  assertEquals(exportSheet[0]['has__encounter__signes__fievre'], 1);
  assertEquals(typeof exportSheet[0]['has__encounter__signes__fievre'], 'number');
  assertEquals('nb__encounter__signes' in exportSheet[0], false);
  assertEquals('option_code__encounter__signes' in exportSheet[0], false);

  // L47 : en `complete`, toutes les formes du multiselect restent presentes, sans perte : la
  // feuille relationnelle, le libelle concatenne, le compteur, les codes et les indicatrices.
  uploadedBytes = null;
  const completeRes = await readResponse(
    await handleGenerateExport(makeRequest({ body: { ...body('xlsx'), options: { profile: 'complete' } } }), custom),
  );
  assertEquals(completeRes.status, 200);
  assert(uploadedBytes !== null);
  const wbComplete = XLSX.read(uploadedBytes!, { type: 'array' });

  assertEquals(wbComplete.SheetNames.includes('signes'), true);
  const signsSheet = XLSX.utils.sheet_to_json(wbComplete.Sheets['signes']) as Record<string, unknown>[];
  assertEquals(signsSheet, [
    {
      patient_code: 'P0001',
      encounter_id: 'e1',
      rang: 1,
      code: 'code_historique_inconnu',
      label: 'code_historique_inconnu',
    },
    {
      patient_code: 'P0001',
      encounter_id: 'e1',
      rang: 2,
      code: 'fievre',
      label: 'Fièvre',
    },
  ]);
  const completeMain = XLSX.utils.sheet_to_json(wbComplete.Sheets['Export']) as Record<string, unknown>[];
  assertEquals(completeMain[0]['encounter__signes'], 'code_historique_inconnu; Fièvre');
  assertEquals(completeMain[0]['option_code__encounter__signes'], 'code_historique_inconnu; fievre');
  assertEquals(completeMain[0]['nb__encounter__signes'], 2);
  assertEquals(completeMain[0]['has__encounter__signes__fievre'], 1);
  assertEquals(completeMain[0]['has__encounter__signes__code_historique_inconnu'], 1);
});

Deno.test('generate-export: XLSX -> dates natives (serie + format), date invalide conservee en texte (L48)', async () => {
  let uploadedBytes: Uint8Array | null = null;
  const symptomesField = {
    id: 'f_sym',
    template_version_id: TV,
    field_key: 'debut_symptomes',
    label: 'Debut des symptomes',
    scope: 'encounter',
    section: 'vitals',
    type: 'date',
    unit: null,
    allowed_values: null,
    display_order: 6,
  } as const;
  const debutVisiteField = {
    id: 'f_dv',
    template_version_id: TV,
    field_key: 'debut_visite',
    label: 'Debut de visite',
    scope: 'encounter',
    section: 'vitals',
    type: 'datetime',
    unit: null,
    allowed_values: null,
    display_order: 7,
  } as const;
  const validEncounter = {
    ...ENCOUNTER,
    id: 'e1',
    data: { ...ENCOUNTER.data, debut_symptomes: '2020-01-01', debut_visite: '2020-01-01T12:30:00Z' },
  };
  // Date invalide : elle reste TEXTE lisible dans le classeur, jamais masquee par un zero.
  const invalidEncounter = {
    ...ENCOUNTER,
    id: 'e2',
    encounter_date: '2020-13-01',
    data: { ...ENCOUNTER.data, debut_symptomes: '2020-13-01', debut_visite: '2020-01-01T12:30:00Z' },
  };

  const adminResponder: Responder = (call) => {
    if (call.kind === 'rpc' && call.rpc === 'export_source_revision') return okResult(SOURCE_REVISION);
    if (call.kind === 'rpc' && call.rpc === 'export_incomplete_records') return okResult([]);
    if (call.kind === 'storage' && call.method === 'upload') {
      const blob = call.args[1] as Blob;
      return blob.arrayBuffer().then((buf) => {
        uploadedBytes = new Uint8Array(buf);
        return okResult({ path: 'p' });
      });
    }
    if (call.kind === 'storage') return okResult([{}]);
    if (call.kind === 'from') {
      switch (call.table) {
        case 'cohort':
          return okResult({ id: COHORT, base_id: BASE, name: 'Cohorte Test', cohort_type: 'snapshot' });
        case 'base':
          return okResult({ name: 'Base Test', current_template_version_id: TV });
        case 'cohort_member':
          return okResult([{ patient_id: 'p1' }]);
        case 'patient':
          return okResult([{ id: 'p1', patient_code: 'P0001', template_version_id: TV, data: {} }]);
        case 'cohort_encounter_member':
          return okResult([{ encounter_id: 'e1' }, { encounter_id: 'e2' }]);
        case 'encounter':
          return okResult([validEncounter, invalidEncounter]);
        case 'template_field':
          return okResult([...FIELDS, symptomesField, debutVisiteField]);
        case 'template_section':
          return okResult(SECTIONS);
        case 'template_common_group':
          return okResult([]);
        case 'template_version':
          return okResult(VERSIONS);
        case 'record_field_provenance':
          return okResult([]);
        case 'profiles':
          return okResult([]);
        case 'export_log':
          return okResult({ id: 'exp1', format: 'xlsx' });
      }
    }
    return okResult(null);
  };
  const admin = fakeSupabaseClient({ role: 'admin', responder: adminResponder });
  const asUser = fakeSupabaseClient({
    role: 'user',
    user: { data: { user: { id: 'u1' } } },
    responder: (c) => c.kind === 'rpc' ? okResult(true) : okResult(null),
  });
  const custom: GenerateExportDeps = {
    buildClients: () => ({ asUser, admin }),
    newId: () => 'fixed-uuid',
    now: () => 1_700_000_000_000,
    nowIso: () => '2026-07-12T00:00:00.000Z',
  };

  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body('xlsx') }), custom));
  assertEquals(status, 200);
  assert(uploadedBytes !== null);
  const wb = XLSX.read(uploadedBytes!, { type: 'array' });
  const exportRows = XLSX.utils.sheet_to_json(wb.Sheets['Données']) as Record<string, unknown>[];

  // Valeurs relues : les dates valides sont des NOMBRES natifs (serie Excel), pas des textes.
  assertEquals(exportRows[0]['encounter_date'], 43_831);
  assertEquals(exportRows[0]['encounter__debut_symptomes'], 43_831);
  assertAlmostEquals(exportRows[0]['encounter__debut_visite'] as number, 43_831.5208333, 0.000_001);
  // La date invalide reste telle quelle en texte ; la datetime, elle, grandit en serie.
  assertEquals(exportRows[1]['encounter_date'], '2020-13-01');
  assertEquals(exportRows[1]['encounter__debut_symptomes'], '2020-13-01');
  assertAlmostEquals(exportRows[1]['encounter__debut_visite'] as number, 43_831.5208333, 0.000_001);

  // Formats de cellule poses (z) : date lisible, datetime lisible avec les secondes.
  const sheetCells = wb.Sheets['Données'] as Record<string, unknown> & { '!ref'?: string };
  const range = XLSX.utils.decode_range(sheetCells['!ref']!);
  const headerIndex = (name: string): number => {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = sheetCells[XLSX.utils.encode_cell({ r: 0, c })] as { v?: unknown } | undefined;
      if (cell?.v === name) return c;
    }
    throw new Error(`Colonne absente du classeur : ${name}`);
  };
  const cellAt = (name: string, row: number): { t?: string; z?: string } | undefined => {
    const address = XLSX.utils.encode_cell({ r: row, c: headerIndex(name) });
    const cell = sheetCells[address];
    return cell as { t?: string; z?: string } | undefined;
  };
  // Type natif des cellules : nombres (t:n), pas de texte. La plage de serie est le chiffrage.
  assertEquals(cellAt('encounter_date', 1)?.t, 'n');
  // Le classeur contient bien le flux de styles (xl/styles.xml) : SheetJS n'y ecrit les formats
  // de date (cellules `z`) que lorsque cellStyles est actif. C'est lui qui rend lisible les
  // series « yyyy-mm-dd » et « yyyy-mm-dd hh:mm:ss » au lieu d'un entier nu.
  const latin = new TextDecoder('latin1').decode(uploadedBytes!);
  assertStringIncludes(latin, 'xl/styles.xml');
  // La ligne invalide reste du texte (t:s), sans valeur inventeepar la conversion.
  assertEquals(cellAt('encounter__debut_symptomes', 2)?.t, 's');
  assertEquals(cellAt('encounter_date', 2)?.t, 's');
});

Deno.test('generate-export: Analyse produit la feuille Modalites, pas Complet (L46)', async () => {
  let uploadedBytes: Uint8Array | null = null;
  const selectField = {
    id: 'f_evo',
    template_version_id: TV,
    field_key: 'evolution',
    label: 'Evolution',
    scope: 'encounter',
    section: 'vitals',
    type: 'select',
    unit: null,
    allowed_values: ['gueri', 'deces'],
    allowed_options: [
      { value_key: 'gueri', label: 'Gueri', is_active: true },
      { value_key: 'deces', label: 'Deces', is_active: false },
    ],
    display_order: 6,
  };
  const enc = { ...ENCOUNTER, data: { ...ENCOUNTER.data, evolution: 'gueri' } };

  const run = (profile?: 'analysis' | 'complete'): Promise<Response> => {
    const adminResponder: Responder = (call) => {
      if (call.kind === 'rpc' && call.rpc === 'export_source_revision') return okResult(SOURCE_REVISION);
      if (call.kind === 'rpc' && call.rpc === 'export_incomplete_records') return okResult([]);
      if (call.kind === 'storage' && call.method === 'upload') {
        const blob = call.args[1] as Blob;
        return blob.arrayBuffer().then((buf) => {
          uploadedBytes = new Uint8Array(buf);
          return okResult({ path: 'p' });
        });
      }
      if (call.kind === 'storage') return okResult([{}]);
      if (call.kind === 'from') {
        switch (call.table) {
          case 'cohort':
            return okResult({ id: COHORT, base_id: BASE, name: 'Cohorte Test', cohort_type: 'snapshot' });
          case 'base':
            return okResult({ name: 'Base Test', current_template_version_id: TV });
          case 'cohort_member':
            return okResult([{ patient_id: 'p1' }]);
          case 'patient':
            return okResult([{ id: 'p1', patient_code: 'P0001', template_version_id: TV, data: {} }]);
          case 'cohort_encounter_member':
            return okResult([{ encounter_id: 'e1' }]);
          case 'encounter':
            return okResult([enc]);
          case 'template_field':
            return okResult([...FIELDS, selectField]);
          case 'template_section':
            return okResult(SECTIONS);
          case 'template_common_group':
            return okResult([]);
          case 'template_version':
            return okResult(VERSIONS);
          case 'record_field_provenance':
            return okResult([]);
          case 'profiles':
            return okResult([]);
          case 'export_log':
            return okResult({ id: 'exp1', format: 'xlsx' });
        }
      }
      return okResult(null);
    };
    const admin = fakeSupabaseClient({ role: 'admin', responder: adminResponder });
    const asUser = fakeSupabaseClient({
      role: 'user',
      user: { data: { user: { id: 'u1' } } },
      responder: (c) => (c.kind === 'rpc' ? okResult(true) : okResult(null)),
    });
    const custom: GenerateExportDeps = {
      buildClients: () => ({ asUser, admin }),
      newId: () => 'fixed-uuid',
      now: () => 1_700_000_000_000,
      nowIso: () => '2026-07-12T00:00:00.000Z',
    };
    const payload = profile ? { ...body('xlsx'), options: { profile } } : body('xlsx');
    return handleGenerateExport(makeRequest({ body: payload }), custom);
  };

  const analysisRes = await readResponse(await run());
  assertEquals(analysisRes.status, 200);
  assert(uploadedBytes !== null);
  const wb = XLSX.read(uploadedBytes!, { type: 'array' });
  assertEquals(wb.SheetNames.includes('Modalités'), true);
  const sheet = XLSX.utils.sheet_to_json(wb.Sheets['Modalités']) as Record<string, unknown>[];
  assertEquals(sheet, [
    { variable: 'encounter__evolution', code: 'gueri', label: 'Gueri', order: 1, is_active: 'true' },
    { variable: 'encounter__evolution', code: 'deces', label: 'Deces', order: 2, is_active: 'false' },
  ]);
  // Analyse : la colonne principale du select porte le code stable, pas de colonne de code separee.
  const mainSheet = XLSX.utils.sheet_to_json(wb.Sheets['Données']) as Record<string, unknown>[];
  assertEquals(mainSheet[0]['encounter__evolution'], 'gueri');
  assertEquals('option_code__encounter__evolution' in mainSheet[0], false);

  uploadedBytes = null;
  const completeRes = await readResponse(await run('complete'));
  assertEquals(completeRes.status, 200);
  assert(uploadedBytes !== null);
  const wbComplete = XLSX.read(uploadedBytes!, { type: 'array' });
  assertEquals(wbComplete.SheetNames.includes('Modalités'), false);
  // Complet : libelle en colonne principale, code dans sa colonne dediee (reimportation).
  const completeMain = XLSX.utils.sheet_to_json(wbComplete.Sheets['Export']) as Record<string, unknown>[];
  assertEquals(completeMain[0]['encounter__evolution'], 'Gueri');
  assertEquals(completeMain[0]['option_code__encounter__evolution'], 'gueri');
});

Deno.test('generate-export: XLSX Analyse -> Donnees, Dictionnaire simplifie, Modalites, Metadonnees (L49)', async () => {
  let uploadedBytes: Uint8Array | null = null;
  const selectEvo = {
    id: 'f_evo',
    template_version_id: TV,
    field_key: 'evolution',
    label: 'Evolution',
    scope: 'encounter',
    section: 'vitals',
    type: 'select',
    unit: null,
    allowed_values: ['gueri', 'deces'],
    allowed_options: [
      { value_key: 'gueri', label: 'Gueri', is_active: true },
      { value_key: 'deces', label: 'Deces', is_active: false },
    ],
    display_order: 4,
  } as const;
  const multiSignes = {
    id: 'f_signes',
    template_version_id: TV,
    field_key: 'signes',
    label: 'Signes',
    scope: 'encounter',
    section: 'vitals',
    type: 'multiselect',
    unit: null,
    allowed_values: ['fievre'],
    allowed_options: [{ value_key: 'fievre', label: 'Fievre', is_active: true }],
    display_order: 5,
  } as const;
  const encounter = {
    ...ENCOUNTER,
    data: { ...ENCOUNTER.data, evolution: 'gueri', signes: ['fievre'] },
  };

  const adminResponder: Responder = (call) => {
    if (call.kind === 'rpc' && call.rpc === 'export_source_revision') return okResult(SOURCE_REVISION);
    if (call.kind === 'rpc' && call.rpc === 'export_incomplete_records') return okResult([]);
    if (call.kind === 'storage' && call.method === 'upload') {
      const blob = call.args[1] as Blob;
      return blob.arrayBuffer().then((buf) => {
        uploadedBytes = new Uint8Array(buf);
        return okResult({ path: 'p' });
      });
    }
    if (call.kind === 'storage') return okResult([{}]);
    if (call.kind === 'from') {
      switch (call.table) {
        case 'cohort':
          return okResult({ id: COHORT, base_id: BASE, name: 'Cohorte Test', cohort_type: 'snapshot' });
        case 'base':
          return okResult({ name: 'Base Test', current_template_version_id: TV });
        case 'cohort_member':
          return okResult([{ patient_id: 'p1' }]);
        case 'patient':
          return okResult([{ id: 'p1', patient_code: 'P0001', template_version_id: TV, data: {} }]);
        case 'cohort_encounter_member':
          return okResult([{ encounter_id: 'e1' }]);
        case 'encounter':
          return okResult([encounter]);
        case 'template_field':
          return okResult([...FIELDS, selectEvo, multiSignes]);
        case 'template_section':
          return okResult(SECTIONS);
        case 'template_common_group':
          return okResult([]);
        case 'template_version':
          return okResult(VERSIONS);
        case 'record_field_provenance':
          return okResult([]);
        case 'profiles':
          return okResult([]);
        case 'export_log':
          return okResult({ id: 'exp1', format: 'xlsx' });
      }
    }
    return okResult(null);
  };
  const admin = fakeSupabaseClient({ role: 'admin', responder: adminResponder });
  const asUser = fakeSupabaseClient({
    role: 'user',
    user: { data: { user: { id: 'u1' } } },
    responder: (c) => c.kind === 'rpc' ? okResult(true) : okResult(null),
  });
  const custom: GenerateExportDeps = {
    buildClients: () => ({ asUser, admin }),
    newId: () => 'fixed-uuid',
    now: () => 1_700_000_000_000,
    nowIso: () => '2026-07-12T00:00:00.000Z',
  };

  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body('xlsx') }), custom));
  assertEquals(status, 200);
  assert(uploadedBytes !== null);
  const wb = XLSX.read(uploadedBytes!, { type: 'array' });
  // L49 : les quatre feuilles du profil Analyse, dans l'ordre du classeur autonome.
  assertEquals(wb.SheetNames.slice(0, 4), ['Données', 'Dictionnaire', 'Modalités', 'Métadonnées']);

  const rows = XLSX.utils.sheet_to_json(wb.Sheets['Données']) as Record<string, unknown>[];
  assertEquals(rows[0]['encounter__evolution'], 'gueri');
  assertEquals(rows[0]['has__encounter__signes__fievre'], 1);
  assertEquals('nb__encounter__signes' in rows[0], false);
  assertEquals('option_code__encounter__signes' in rows[0], false);

  // Dictionnaire Analyse : reduit aux proprietes d'interpretation, sans identifiants techniques.
  const dictRows = XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire']) as Record<string, unknown>[];
  const dictColumns = Object.keys(dictRows[0]);
  for (
    const kept of [
      'column_id',
      'label',
      'description',
      'section',
      'type',
      'formula',
      'unit',
      'allowed_values',
      'missing_reasons',
    ]
  ) {
    assertEquals(dictColumns.includes(kept), true, `colonne ${kept} attendue`);
  }
  for (const removed of ['field_key', 'scope', 'is_multiple', 'template_versions']) {
    assertEquals(dictColumns.includes(removed), false, `colonne ${removed} absente`);
  }
  const evoRow = dictRows.find((r) => r.column_id === 'encounter__evolution');
  assertEquals(evoRow?.allowed_values, 'Gueri; Deces (inactif)');
  const indicatorRow = dictRows.find((r) => r.column_id === 'has__encounter__signes__fievre');
  assertEquals(indicatorRow?.type, 'computed_indicator');
  assertEquals(indicatorRow?.allowed_values, 'fievre');

  // Metadonnees : le fichier s'explique seul (population, versions, exclusions, regle).
  const meta = new Map(
    (XLSX.utils.sheet_to_json(wb.Sheets['Métadonnées']) as Array<{ attribute: string; value: unknown }>)
      .map((r) => [r.attribute, r.value]),
  );
  assertEquals(meta.get('export_profile'), 'analysis');
  assertEquals(meta.get('base_name'), 'Base Test');
  assertEquals(meta.get('cohort_name'), 'Cohorte Test');
  assertEquals(meta.get('export_mode'), 'encounter');
  assertEquals(meta.get('selection_rule'), 'last');
  assertEquals(meta.get('template_versions'), TV);
  assertEquals(meta.get('row_count'), 1);
  assertEquals(meta.get('excluded_patients_incomplete'), 0);
  assertEquals(meta.get('excluded_encounters_incomplete'), 0);

  // Complet : pas de Metadonnees, dictionnaire detaille (versions et portee conserves).
  uploadedBytes = null;
  const completeRes = await readResponse(
    await handleGenerateExport(makeRequest({ body: { ...body('xlsx'), options: { profile: 'complete' } } }), custom),
  );
  assertEquals(completeRes.status, 200);
  assert(uploadedBytes !== null);
  const wbComplete = XLSX.read(uploadedBytes!, { type: 'array' });
  assertEquals(wbComplete.SheetNames.includes('Métadonnées'), false);
  const completeDict = XLSX.utils.sheet_to_json(wbComplete.Sheets['Dictionnaire']) as Record<string, unknown>[];
  for (const kept of ['field_key', 'scope', 'is_multiple', 'template_versions']) {
    assertEquals(Object.keys(completeDict[0]).includes(kept), true, `complete colonne ${kept}`);
  }
});

Deno.test('generate-export: Analyse refuse un multiselect au-dela de 100 codes, pas Complet (L47)', async () => {
  const codes = Array.from({ length: 101 }, (_, index) => `code_${index}`);
  const hugeField = {
    id: 'f_signes',
    template_version_id: TV,
    field_key: 'signes',
    label: 'Signes',
    scope: 'encounter',
    section: 'vitals',
    type: 'multiselect',
    unit: null,
    allowed_values: codes,
    allowed_options: null,
    display_order: 6,
  };
  const enc = {
    ...ENCOUNTER,
    data: { ...ENCOUNTER.data, signes: codes },
  };

  const makeRun = (responder: Responder) => {
    const admin = fakeSupabaseClient({ role: 'admin', responder });
    const asUser = fakeSupabaseClient({
      role: 'user',
      user: { data: { user: { id: 'u1' } } },
      responder: (c) => (c.kind === 'rpc' ? okResult(true) : okResult(null)),
    });
    const custom: GenerateExportDeps = {
      buildClients: () => ({ asUser, admin }),
      newId: () => 'fixed-uuid',
      now: () => 1_700_000_000_000,
      nowIso: () => '2026-07-12T00:00:00.000Z',
    };
    return (payload: unknown) => handleGenerateExport(makeRequest({ body: payload }), custom);
  };

  const runWith = async (profile?: 'analysis' | 'complete') =>
    readResponse(
      await makeRun((call) => {
        if (call.kind === 'rpc' && call.rpc === 'export_source_revision') return okResult(SOURCE_REVISION);
        if (call.kind === 'rpc' && call.rpc === 'export_incomplete_records') return okResult([]);
        if (call.kind === 'storage' && call.method === 'upload') return okResult({ path: 'p' });
        if (call.kind === 'storage') return okResult([{}]);
        if (call.kind === 'from') {
          switch (call.table) {
            case 'cohort':
              return okResult({ id: COHORT, base_id: BASE, name: 'Cohorte Test', cohort_type: 'snapshot' });
            case 'base':
              return okResult({ name: 'Base Test', current_template_version_id: TV });
            case 'cohort_member':
              return okResult([{ patient_id: 'p1' }]);
            case 'patient':
              return okResult([{ id: 'p1', patient_code: 'P0001', template_version_id: TV, data: {} }]);
            case 'cohort_encounter_member':
              return okResult([{ encounter_id: 'e1' }]);
            case 'encounter':
              return okResult([enc]);
            case 'template_field':
              return okResult([...FIELDS, hugeField]);
            case 'template_section':
              return okResult(SECTIONS);
            case 'template_common_group':
              return okResult([]);
            case 'template_version':
              return okResult(VERSIONS);
            case 'record_field_provenance':
              return okResult([]);
            case 'profiles':
              return okResult([]);
            case 'export_log':
              return okResult({ id: 'exp1', format: 'xlsx' });
          }
        }
        return okResult(null);
      })(profile ? { ...body('xlsx'), options: { profile } } : body('xlsx')),
    );

  // Analyse : jamais de fichier tronque silencieusement, refus explicite du seuil.
  const refused = await runWith();
  assertEquals(refused.status, 413);
  assertEquals(refused.body.code, 'EXPORT_INDICATOR_CARDINALITY');
  assertEquals(refused.body.limit, 100);
  assertEquals(refused.body.fields, ['signes']);

  // Complet : les codes concatenes conservent l'information sans seuil a faire respecter.
  const complete = await runWith('complete');
  assertEquals(complete.status, 200);
});

Deno.test('generate-export: XLSX -> 200', async () => {
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body('xlsx') }), deps()));
  assertEquals(status, 200);
});

Deno.test('generate-export: echec upload -> 500', async () => {
  const { status, body: b } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body() }), deps({ uploadError: { message: 'storage down' } })),
  );
  assertEquals(status, 500);
  assertEquals(b.error, 'Ecriture de l export impossible');
});

Deno.test('generate-export: echec insert export_log -> rollback fichier + 500', async () => {
  const removed: string[] = [];
  const d = deps({
    insertError: { message: 'insert failed' },
    onStorage: (method, args) => {
      if (method === 'remove') removed.push(...(args[0] as string[]));
    },
  });
  const { status, body: b, text } = await readResponse(await handleGenerateExport(makeRequest({ body: body() }), d));
  assertEquals(status, 500);
  assertEquals(b.error, 'Journalisation de l export impossible');
  assertEquals(removed.length, 1); // le fichier uploade est bien supprime (rollback)
  assert(!text.includes('insert failed')); // aucun detail interne dans la reponse
});

// ---------------------------------------------------------------------------
// La porte de l'export : completude, plus statut de validation (decision 2026-08-17)
// ---------------------------------------------------------------------------

Deno.test('generate-export: aucune lecture ne filtre sur le statut de validation', async () => {
  const filtered: string[] = [];
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: body() }),
      deps({
        fromResponder: (call) => {
          for (const op of call.ops.filter((candidate) => candidate.m === 'eq')) {
            if ((op.a as [string, unknown])[0] === 'validation_status') filtered.push(call.table);
          }
          return undefined;
        },
      }),
    ),
  );
  assertEquals(status, 200);
  // Un brouillon complet doit pouvoir sortir : plus aucun `validation_status = 'curated'`.
  assertEquals(filtered, []);
});

Deno.test('generate-export: fiche incomplete ecartee, comptee et tracee -- sans faire echouer l export', async () => {
  let logged: Record<string, unknown> | undefined;
  const { status, body: b } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: { cohortId: COHORT, format: 'csv', options: { mode: 'patient' } } }),
      deps({
        memberRows: [{ patient_id: 'p1' }, { patient_id: 'p2' }],
        patientRows: [
          { id: 'p1', patient_code: 'P001', template_version_id: TV, data: {} },
          { id: 'p2', patient_code: 'P002', template_version_id: TV, data: {} },
        ],
        incompleteRecords: [{ record_kind: 'patient', record_id: 'p2' }],
        fromResponder: (call) => {
          if (call.table !== 'export_log') return undefined;
          logged = call.ops.find((operation) => operation.m === 'insert')?.a[0] as Record<string, unknown>;
          return undefined;
        },
      }),
    ),
  );
  assertEquals(status, 200);
  assertEquals(b.error, undefined);
  assertEquals(logged?.patient_count, 1);
  assertEquals((logged?.export_options as { excluded_records?: unknown }).excluded_records, {
    reason: 'required_fields_missing',
    patients: 1,
    encounters: 0,
  });
});

Deno.test('generate-export: rencontre incomplete absente du fichier', async () => {
  let uploaded: Blob | null = null;
  const d = deps({
    encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }],
    encounterRows: [ENCOUNTER, { ...ENCOUNTER, id: 'e2', data: {} }],
    incompleteRecords: [{ record_kind: 'encounter', record_id: 'e2' }],
    onStorage: (method, args) => {
      if (method === 'upload') uploaded = args[1] as Blob;
    },
  });
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body() }), d));
  assertEquals(status, 200);
  const text = await uploaded!.text();
  assertStringIncludes(text, 'e1');
  assertEquals(text.includes('e2'), false);
});

Deno.test('generate-export: filtre de completude illisible -> refus (aucun export non verifie)', async () => {
  const { status, body: b } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body() }), deps({ incompleteError: { message: 'rpc down' } })),
  );
  assertEquals(status, 500);
  assertEquals(b.code, 'EXPORT_READ_FAILED');
  assertEquals(b.resource, 'completeness');
});

// ---------------------------------------------------------------------------
// L53 — projection d'export par BLOCS, bout en bout.
//
// La projection choisit des COLONNES. Elle ne touche jamais la population, les variables du
// tronc commun traversent toutes les projections, et la projection RESOLUE est journalisee.
// ---------------------------------------------------------------------------

const TV2 = '423e4567-e89b-42d3-a456-426614174000';

/** Base a DEUX niveaux : `tb_biologie` est une sous-section de `tuberculose`. */
const BLOCK_SECTIONS = [
  {
    id: 'sb1',
    template_version_id: TV,
    section_key: 'tuberculose',
    label: 'Tuberculose',
    parent_section_id: null,
    display_order: 0,
  },
  {
    id: 'sb2',
    template_version_id: TV,
    section_key: 'tb_biologie',
    label: 'Biologie',
    parent_section_id: 'sb1',
    display_order: 1,
  },
  {
    id: 'sb3',
    template_version_id: TV,
    section_key: 'malnutrition',
    label: 'Malnutrition',
    parent_section_id: null,
    display_order: 2,
  },
];

const blockField = (
  id: string,
  fieldKey: string,
  section: string | null,
  order: number,
  versionId = TV,
) => ({
  id,
  template_version_id: versionId,
  field_key: fieldKey,
  label: fieldKey,
  description: null,
  scope: 'encounter',
  section,
  type: 'number',
  is_multiple: false,
  unit: null,
  allowed_values: null,
  allowed_options: null,
  missing_reasons: null,
  formula: null,
  display_order: order,
});

const BLOCK_FIELDS = [
  // L54 : tronc commun explicite — aucune section, donc aucun bloc, donc jamais decochable.
  blockField('bf1', 'age', null, 1),
  blockField('bf2', 'tb_statut', 'tuberculose', 2),
  blockField('bf3', 'tb_crp', 'tb_biologie', 3),
  blockField('bf4', 'poids', 'malnutrition', 4),
];

const BLOCK_ENCOUNTER = {
  ...ENCOUNTER,
  data: { age: 7, tb_statut: 1, tb_crp: 12, poids: 9 },
};

Deno.test('L56/L53 : un diagnostic non couvert eligible reste exporte avec le socle, sans dispenser de completude', async () => {
  let uploaded: Blob | null = null;
  const diagnostics = {
    ...blockField('diagnosis', 'diagnostics', null, 0),
    type: 'select',
    allowed_values: ['A', 'B'],
    allowed_options: [
      { value_key: 'A', label: 'Fictif couvert', is_active: true },
      { value_key: 'B', label: 'Fictif sans bloc', is_active: true },
    ],
  };
  // La RPC SQL de completude est doublee ici : ce test exerce le vrai handler Edge,
  // sa projection et son CSV. Les refus et l'eligibilite SQL sont testes dans PostgreSQL.
  const d = blocDeps({
    fields: [diagnostics, ...BLOCK_FIELDS],
    encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }, { encounter_id: 'e3' }],
    encounterRows: [
      { ...ENCOUNTER, id: 'e1', data: { diagnostics: 'A', age: 7, tb_statut: 1, tb_crp: 12 } },
      { ...ENCOUNTER, id: 'e2', data: { diagnostics: 'B', age: 9 } },
      { ...ENCOUNTER, id: 'e3', data: { diagnostics: 'B' } },
    ],
    incompleteRecords: [{ record_kind: 'encounter', record_id: 'e3' }],
    onStorage: (method, args) => {
      if (method === 'upload') uploaded = args[1] as Blob;
    },
  });
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: { ...body('csv'), options: { sectionProjection: { mode: 'selected', blockKeys: ['tuberculose'] } } },
      }),
      d,
    ),
  );
  assertEquals(status, 200);
  const result = uploaded as Blob | null;
  assert(result !== null);
  const csv = await result.text();
  const rows = csv.trim().split('\n');
  assertEquals(rows.length, 3);
  assertStringIncludes(rows[0], 'encounter__diagnostics');
  assertStringIncludes(rows[0], 'encounter__age');
  assertEquals(rows[0].includes('encounter__poids'), false);
  assert(rows.some((row) => row.includes(',e2,') && row.includes(',B,')));
  assertEquals(rows.some((row) => row.includes(',e3,')), false);
});

/** Cohorte a deux niveaux, avec des surcharges de gabarit quand le cas l'exige. */
function blocDeps(
  opts: Opts & { fields?: unknown[]; sections?: unknown[]; commonGroups?: unknown[] } = {},
): GenerateExportDeps {
  const fields = opts.fields ?? BLOCK_FIELDS;
  const sections = opts.sections ?? BLOCK_SECTIONS;
  return deps({
    ...opts,
    encounterRows: opts.encounterRows ?? [BLOCK_ENCOUNTER],
    fromResponder: (call) => {
      if (call.table === 'template_field') {
        return queriedRows(call, fields as Array<Record<string, unknown>>, 'id');
      }
      if (call.table === 'template_section') {
        return queriedRows(call, sections as Array<Record<string, unknown>>, 'id');
      }
      if (call.table === 'template_common_group') {
        return queriedRows(call, (opts.commonGroups ?? []) as Array<Record<string, unknown>>, 'id');
      }
      return opts.fromResponder?.(call);
    },
  });
}

Deno.test('L53 : projeter un bloc filtre les COLONNES, jamais la population, et se journalise', async () => {
  let uploaded: Blob | null = null;
  let logged: Record<string, unknown> | undefined;
  const d = blocDeps({
    onStorage: (method, args) => {
      if (method === 'upload') uploaded = args[1] as Blob;
    },
    fromResponder: (call) => {
      if (call.table !== 'export_log') return undefined;
      logged = call.ops.find((operation) => operation.m === 'insert')?.a[0] as Record<string, unknown>;
      return undefined;
    },
  });
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: {
          ...body('csv'),
          options: { profile: 'complete', sectionProjection: { mode: 'selected', blockKeys: ['tuberculose'] } },
        },
      }),
      d,
    ),
  );
  assertEquals(status, 200);
  const uploadedBlob = uploaded as Blob | null;
  assert(uploadedBlob !== null);
  const csv = await uploadedBlob.text();
  const entete = csv.split('\n')[0];
  // Le tronc commun est la, le bloc choisi aussi — sous-section comprise. L'autre bloc, non.
  assertStringIncludes(entete, 'encounter__age');
  assertStringIncludes(entete, 'encounter__tb_statut');
  assertStringIncludes(entete, 'encounter__tb_crp');
  assertEquals(entete.includes('encounter__poids'), false);
  // La POPULATION ne bouge pas : une rencontre dans la cohorte, une ligne dans le fichier.
  assertEquals(csv.trim().split('\n').length, 2);
  assertEquals(logged?.encounter_count, 1);
  const options = (logged?.export_options ?? {}) as { sectionProjection?: unknown };
  assertEquals(options.sectionProjection, { mode: 'selected', blockKeys: ['tuberculose'] });
});

Deno.test('L53 : sans projection, le journal porte la projection RESOLUE `all`', async () => {
  let logged: Record<string, unknown> | undefined;
  const d = blocDeps({
    fromResponder: (call) => {
      if (call.table !== 'export_log') return undefined;
      logged = call.ops.find((operation) => operation.m === 'insert')?.a[0] as Record<string, unknown>;
      return undefined;
    },
  });
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body() }), d));
  assertEquals(status, 200);
  const options = (logged?.export_options ?? {}) as { sectionProjection?: unknown };
  assertEquals(options.sectionProjection, { mode: 'all' });
});

Deno.test('L53 : les cles sont dedupliquees et triees avant journalisation', async () => {
  let logged: Record<string, unknown> | undefined;
  const d = blocDeps({
    fromResponder: (call) => {
      if (call.table !== 'export_log') return undefined;
      logged = call.ops.find((operation) => operation.m === 'insert')?.a[0] as Record<string, unknown>;
      return undefined;
    },
  });
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: {
          ...body('csv'),
          options: {
            sectionProjection: { mode: 'selected', blockKeys: ['tuberculose', 'malnutrition', 'tuberculose'] },
          },
        },
      }),
      d,
    ),
  );
  assertEquals(status, 200);
  const options = (logged?.export_options ?? {}) as { sectionProjection?: { blockKeys?: string[] } };
  assertEquals(options.sectionProjection?.blockKeys, ['malnutrition', 'tuberculose']);
});

Deno.test('L53 : refus 400 — `selected` sans blockKeys utilisable, avant toute generation', async () => {
  for (const projection of [{ mode: 'selected' }, { mode: 'selected', blockKeys: [] }, { mode: 'ciblee' }]) {
    let uploaded = false;
    const d = blocDeps({
      onStorage: (method) => {
        if (method === 'upload') uploaded = true;
      },
    });
    const { status, body: b } = await readResponse(
      await handleGenerateExport(
        makeRequest({ body: { ...body('csv'), options: { sectionProjection: projection } } }),
        d,
      ),
    );
    assertEquals(status, 400);
    assertEquals(b.error, 'sectionProjection invalide');
    assertEquals(uploaded, false);
  }
});

Deno.test('L53 : refus 400 — bloc inconnu de toutes les versions de la cohorte', async () => {
  let uploaded = false;
  const d = blocDeps({
    onStorage: (method) => {
      if (method === 'upload') uploaded = true;
    },
  });
  const { status, body: b } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: { ...body('csv'), options: { sectionProjection: { mode: 'selected', blockKeys: ['paludisme'] } } },
      }),
      d,
    ),
  );
  assertEquals(status, 400);
  assertEquals(b.code, 'EXPORT_PROJECTION_UNKNOWN_BLOCK');
  assertEquals(b.blocks, ['paludisme']);
  // Aucun fichier n'a ete produit : le refus precede la generation.
  assertEquals(uploaded, false);
});

Deno.test('L53 : refus 400 — la cle designe une SOUS-SECTION, pas un bloc', async () => {
  const { status, body: b } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: { ...body('csv'), options: { sectionProjection: { mode: 'selected', blockKeys: ['tb_biologie'] } } },
      }),
      blocDeps(),
    ),
  );
  assertEquals(status, 400);
  assertEquals(b.code, 'EXPORT_PROJECTION_NOT_A_BLOCK');
  assertEquals(b.blocks, ['tb_biologie']);
});

Deno.test('L53 : refus 400 — role racine/feuille divergent entre versions', async () => {
  // `malnutrition` est racine en v1 et sous-section de `tuberculose` en v2 : le bloc designe
  // par cette cle depend de la version lue, donc la projection ne veut plus rien dire.
  const sections = [
    ...BLOCK_SECTIONS,
    {
      id: 'sc1',
      template_version_id: TV2,
      section_key: 'tuberculose',
      label: 'Tuberculose',
      parent_section_id: null,
      display_order: 0,
    },
    {
      id: 'sc2',
      template_version_id: TV2,
      section_key: 'malnutrition',
      label: 'Malnutrition',
      parent_section_id: 'sc1',
      display_order: 1,
    },
  ];
  const fields = [...BLOCK_FIELDS, blockField('bf5', 'poids', 'malnutrition', 4, TV2)];
  const { status, body: b } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: { ...body('csv'), options: { sectionProjection: { mode: 'selected', blockKeys: ['malnutrition'] } } },
      }),
      blocDeps({
        sections,
        fields,
        encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }],
        encounterRows: [BLOCK_ENCOUNTER, { ...BLOCK_ENCOUNTER, id: 'e2', template_version_id: TV2 }],
      }),
    ),
  );
  assertEquals(status, 400);
  assertEquals(b.code, 'EXPORT_PROJECTION_NOT_A_BLOCK');
});

Deno.test('L53 : refus 409 — une variable rattachee a des BLOCS differents selon les versions', async () => {
  const sections = [
    ...BLOCK_SECTIONS,
    {
      id: 'sc1',
      template_version_id: TV2,
      section_key: 'tuberculose',
      label: 'Tuberculose',
      parent_section_id: null,
      display_order: 0,
    },
    {
      id: 'sc2',
      template_version_id: TV2,
      section_key: 'malnutrition',
      label: 'Malnutrition',
      parent_section_id: null,
      display_order: 1,
    },
  ];
  // `tb_crp` vit sous `tuberculose` en v1 et sous `malnutrition` en v2 : la fusion la classerait
  // au hasard de l'ordre de lecture.
  const fields = [...BLOCK_FIELDS, blockField('bf6', 'tb_crp', 'malnutrition', 3, TV2)];
  const { status, body: b } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: { ...body('csv'), options: { sectionProjection: { mode: 'selected', blockKeys: ['tuberculose'] } } },
      }),
      blocDeps({
        sections,
        fields,
        encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }],
        encounterRows: [BLOCK_ENCOUNTER, { ...BLOCK_ENCOUNTER, id: 'e2', template_version_id: TV2 }],
      }),
    ),
  );
  assertEquals(status, 409);
  assertEquals(b.code, 'EXPORT_BLOCK_AMBIGUOUS');
  assertEquals(b.fields, ['encounter__tb_crp']);
});

Deno.test('L53 : PAS de refus — deplacement entre SOUS-SECTIONS du meme bloc', async () => {
  const sections = [
    ...BLOCK_SECTIONS,
    {
      id: 'sd1',
      template_version_id: TV2,
      section_key: 'tuberculose',
      label: 'Tuberculose',
      parent_section_id: null,
      display_order: 0,
    },
    {
      id: 'sd2',
      template_version_id: TV2,
      section_key: 'tb_imagerie',
      label: 'Imagerie',
      parent_section_id: 'sd1',
      display_order: 1,
    },
  ];
  // `tb_crp` passe de `tb_biologie` a `tb_imagerie` : la FEUILLE change, le BLOC non.
  const fields = [...BLOCK_FIELDS, blockField('bf7', 'tb_crp', 'tb_imagerie', 3, TV2)];
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: { ...body('csv'), options: { sectionProjection: { mode: 'selected', blockKeys: ['tuberculose'] } } },
      }),
      blocDeps({
        sections,
        fields,
        encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }],
        encounterRows: [BLOCK_ENCOUNTER, { ...BLOCK_ENCOUNTER, id: 'e2', template_version_id: TV2 }],
      }),
    ),
  );
  assertEquals(status, 200);
});

Deno.test('L53 : base historique PLATE sans projection — acceptee malgre un changement de section', async () => {
  // Aucune sous-section, aucune projection : le nouveau controle de bloc reste eteint et
  // l'export continue de reussir, exactement comme avant le lot.
  const sections = [
    {
      id: 'sp1',
      template_version_id: TV,
      section_key: 'clinique',
      label: 'Clinique',
      parent_section_id: null,
      display_order: 0,
    },
    {
      id: 'sp2',
      template_version_id: TV,
      section_key: 'biologie',
      label: 'Biologie',
      parent_section_id: null,
      display_order: 1,
    },
    {
      id: 'sp3',
      template_version_id: TV2,
      section_key: 'clinique',
      label: 'Clinique',
      parent_section_id: null,
      display_order: 0,
    },
    {
      id: 'sp4',
      template_version_id: TV2,
      section_key: 'biologie',
      label: 'Biologie',
      parent_section_id: null,
      display_order: 1,
    },
  ];
  const fields = [
    blockField('pf1', 'crp', 'clinique', 1),
    blockField('pf2', 'crp', 'biologie', 1, TV2),
  ];
  let uploadedBlob: Blob | null = null;
  const d = blocDeps({
    sections,
    fields,
    encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }],
    encounterRows: [
      { ...BLOCK_ENCOUNTER, data: { crp: 5 } },
      { ...BLOCK_ENCOUNTER, id: 'e2', template_version_id: TV2, data: { crp: 6 } },
    ],
    onStorage: (method, args) => {
      if (method === 'upload') uploadedBlob = args[1] as Blob;
    },
  });
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body('xlsx') }), d));
  assertEquals(status, 200);
  const blob1 = uploadedBlob as Blob | null;
  assert(blob1 !== null);
  const uploadedBytes = new Uint8Array(await blob1.arrayBuffer());
  const wb = XLSX.read(uploadedBytes, { type: 'array' });
  const entetes = (XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire'], { header: 1 }) as string[][])[0];
  // Le dictionnaire garde STRICTEMENT sa forme d'avant L53 : aucune colonne de bloc.
  assertEquals(entetes.includes('block'), false);
  assertEquals(entetes.includes('block_label'), false);
});

Deno.test('L53 : XLSX — dictionnaire aux deux niveaux et Metadonnees porteuse de la projection', async () => {
  let uploadedBlob: Blob | null = null;
  const d = blocDeps({
    onStorage: (method, args) => {
      if (method === 'upload') uploadedBlob = args[1] as Blob;
    },
  });
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: {
          ...body('xlsx'),
          options: { sectionProjection: { mode: 'selected', blockKeys: ['tuberculose'] } },
        },
      }),
      d,
    ),
  );
  assertEquals(status, 200);
  const blob2 = uploadedBlob as Blob | null;
  assert(blob2 !== null);
  const uploadedBytes = new Uint8Array(await blob2.arrayBuffer());
  const wb = XLSX.read(uploadedBytes, { type: 'array' });
  const dictionnaire = XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire']) as Record<string, unknown>[];
  const parCle = new Map(dictionnaire.map((r) => [r.column_id, r]));
  // La sous-section garde SA feuille et porte le bloc racine.
  assertEquals(parCle.get('encounter__tb_crp')?.section, 'tb_biologie');
  assertEquals(parCle.get('encounter__tb_crp')?.block, 'tuberculose');
  assertEquals(parCle.get('encounter__tb_crp')?.block_label, 'Tuberculose');
  // Le bloc exclu n'est plus documente : le dictionnaire decrit le fichier, pas le gabarit.
  assertEquals(parCle.has('encounter__poids'), false);
  const metadonnees = XLSX.utils.sheet_to_json(wb.Sheets['Métadonnées']) as Record<string, unknown>[];
  const parAttribut = new Map(metadonnees.map((r) => [r.attribute, r.value]));
  assertEquals(parAttribut.get('section_projection_blocks'), 'tuberculose');
});

Deno.test('L53 : hash de fichier — stable a projection egale, distinct a projection differente', async () => {
  const hashPour = async (projection: unknown) => {
    let logged: Record<string, unknown> | undefined;
    const d = blocDeps({
      fromResponder: (call) => {
        if (call.table !== 'export_log') return undefined;
        logged = call.ops.find((operation) => operation.m === 'insert')?.a[0] as Record<string, unknown>;
        return undefined;
      },
    });
    const { status } = await readResponse(
      await handleGenerateExport(
        makeRequest({ body: { ...body('csv'), options: { sectionProjection: projection } } }),
        d,
      ),
    );
    assertEquals(status, 200);
    return String(logged?.file_hash);
  };
  const tb = { mode: 'selected', blockKeys: ['tuberculose'] };
  assertEquals(await hashPour(tb), await hashPour(tb));
  // Deux projections differentes ne peuvent pas produire le meme fichier.
  assert((await hashPour(tb)) !== (await hashPour({ mode: 'all' })));
});

Deno.test('L53 : les gardes de sortie voient le jeu FILTRE, meta comprise', async () => {
  let uploaded: Blob | null = null;
  const d = blocDeps({
    onStorage: (method, args) => {
      if (method === 'upload') uploaded = args[1] as Blob;
    },
  });
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: {
          ...body('csv'),
          options: { profile: 'complete', sectionProjection: { mode: 'selected', blockKeys: ['malnutrition'] } },
        },
      }),
      d,
    ),
  );
  assertEquals(status, 200);
  const gardeBlob = uploaded as Blob | null;
  assert(gardeBlob !== null);
  const csv = await gardeBlob.text();
  // Le jeu de colonnes soumis a `assertNoIdentity` et aux limites est exactement celui-ci :
  // meta de rencontre, tronc commun, bloc choisi. Rien du bloc ecarte.
  assertEquals(csv.split('\n')[0].split(','), [
    'patient_code',
    'encounter_id',
    'encounter_date',
    'encounter_type',
    'age_value',
    'age_unit',
    'group_section_key',
    'encounter__age',
    'encounter__poids',
  ]);
});

// UX-16 — la rubrique commune traverse le handler jusqu'au dictionnaire, dans SES colonnes.
// Ce test protege la lecture par version : sans elle, le classeur nommerait une rubrique par
// son code interne, ou pire, la rangerait dans la colonne des blocs cliniques.
Deno.test('UX-16 : le dictionnaire XLSX nomme la rubrique commune sans la confondre avec un bloc', async () => {
  let uploaded: Blob | null = null;
  const d = blocDeps({
    fields: [
      { ...blockField('bf1', 'age', null, 1), common_group_id: 'g1' },
      blockField('bf2', 'tb_statut', 'tuberculose', 2),
    ],
    commonGroups: [{ id: 'g1', template_version_id: TV, group_key: 'contexte', label: 'Contexte de la consultation' }],
    onStorage: (method, args) => {
      if (method === 'upload') uploaded = args[1] as Blob;
    },
  });
  const { status } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body('xlsx') }), d),
  );
  assertEquals(status, 200);
  const blob = uploaded as Blob | null;
  assert(blob !== null);
  const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' });
  const dictionnaire = XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire']) as Record<string, unknown>[];
  const parCle = new Map(dictionnaire.map((r) => [r.column_id, r]));
  assertEquals(parCle.get('encounter__age')?.common_group, 'contexte');
  assertEquals(parCle.get('encounter__age')?.common_group_label, 'Contexte de la consultation');
  // La variable commune n'a ni feuille ni bloc : la rubrique ne lui en donne pas.
  assertEquals(parCle.get('encounter__age')?.section ?? '', '');
  // Et la variable de bloc ne recoit aucune rubrique.
  assertEquals(parCle.get('encounter__tb_statut')?.common_group ?? '', '');
});

// =============================================================================
// E6 — le FICHIER produit apres une evolution du formulaire
// =============================================================================
//
// Ces tests inspectent les octets reellement ecrits, pas le composant de telechargement :
// une regression E6 se voit dans une cellule du classeur, pas dans un objet intermediaire.

/** V1 --- derive ---> V2. `TV` reste V1, pour ne pas reecrire les fixtures existantes. */
const TV_E6 = '523e4567-e89b-42d3-a456-426614174000';

const E6_VERSIONS = [
  {
    id: TV,
    version_number: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    applied_at: null,
    derived_from_template_version_id: null,
  },
  {
    id: TV_E6,
    version_number: 2,
    created_at: '2026-06-01T00:00:00.000Z',
    applied_at: '2026-06-01T12:00:00.000Z',
    derived_from_template_version_id: TV,
  },
];

/** `poids` traverse les deux revisions, `fievre` est ajoutee en V2, `retiree` disparait en V2. */
const E6_FIELDS = [
  ...[TV, TV_E6].map((version, index) => ({
    id: `f_poids_${index}`,
    template_version_id: version,
    field_key: 'poids',
    label: 'Poids',
    scope: 'encounter',
    section: 'vitals',
    type: 'number',
    unit: 'kg',
    allowed_values: null,
    display_order: 1,
  })),
  {
    id: 'f_fievre',
    template_version_id: TV_E6,
    field_key: 'fievre',
    label: 'Fievre',
    scope: 'encounter',
    section: 'vitals',
    type: 'boolean',
    unit: null,
    allowed_values: null,
    display_order: 2,
  },
  {
    id: 'f_retiree',
    template_version_id: TV,
    field_key: 'retiree',
    label: 'Ancienne mesure',
    scope: 'encounter',
    section: 'vitals',
    type: 'text',
    unit: null,
    allowed_values: null,
    display_order: 3,
  },
];

const E6_SECTIONS = [TV, TV_E6].map((version, index) => ({
  id: `s_vitals_${index}`,
  template_version_id: version,
  section_key: 'vitals',
  label: 'Constantes',
  display_order: 0,
}));

/** La fiche ancienne est restee sous V1 et a recu `fievre` par complement E3. */
const E6_ENCOUNTERS = [
  {
    id: 'e1',
    patient_id: 'p1',
    template_version_id: TV,
    encounter_date: '2020-01-01',
    encounter_type: 'visit',
    age_value: 3,
    age_unit: 'y',
    data: { poids: 12, fievre: true, retiree: 'ancienne valeur' },
  },
  {
    id: 'e2',
    patient_id: 'p1',
    template_version_id: TV_E6,
    encounter_date: '2026-06-02',
    encounter_type: 'visit',
    age_value: 9,
    age_unit: 'y',
    data: { poids: 14 },
  },
];

const E6_PROVENANCE = [
  {
    id: 'pr1',
    record_kind: 'encounter',
    record_id: 'e1',
    field_key: 'fievre',
    origin: 'completion',
    captured_by: 'u2',
    captured_at: '2026-06-02T10:00:00.000Z',
    definition_revision: TV_E6,
    operation_id: 'op-1',
  },
  // Cloisonnement : une origine de PATIENT ne doit pas fuir dans un export de rencontres, et
  // une fiche etrangere a la cohorte n'est meme pas lue.
  {
    id: 'pr2',
    record_kind: 'patient',
    record_id: 'p1',
    field_key: 'poids',
    origin: 'correction',
    captured_by: 'u2',
    captured_at: '2026-06-02T11:00:00.000Z',
    definition_revision: TV_E6,
    operation_id: 'op-2',
  },
  {
    id: 'pr3',
    record_kind: 'encounter',
    record_id: 'e-autre-base',
    field_key: 'fievre',
    origin: 'completion',
    captured_by: 'u2',
    captured_at: '2026-06-02T12:00:00.000Z',
    definition_revision: TV_E6,
    operation_id: 'op-3',
  },
];

interface Capture {
  bytes: Uint8Array | null;
  done: Promise<void> | null;
}

/** Capture deterministe des octets ecrits : on ATTEND la lecture du blob avant d assertion. */
const captureUpload = (capture: Capture) => (method: string, args: unknown[]) => {
  if (method !== 'upload') return;
  const blob = args[1] as Blob;
  capture.done = blob.arrayBuffer().then((buf) => {
    capture.bytes = new Uint8Array(buf);
  });
};

function e6Deps(capture: Capture, over: Partial<Opts> = {}): GenerateExportDeps {
  const base = deps({
    versionRows: E6_VERSIONS,
    fieldRows: E6_FIELDS,
    sectionRows: E6_SECTIONS,
    encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }],
    encounterRows: E6_ENCOUNTERS,
    provenanceRows: E6_PROVENANCE,
    profileRows: [{ id: 'u2', full_name: 'Dr Diallo' }],
    base: { name: 'Base E6', current_template_version_id: TV_E6 },
    onStorage: captureUpload(capture),
    ...over,
  });
  return base;
}

Deno.test('E6 : le classeur distingue les absences et conserve la valeur complementee', async () => {
  const capture: Capture = { bytes: null, done: null };
  const { status } = await readResponse(
    await handleGenerateExport(makeRequest({ body: { cohortId: COHORT, format: 'xlsx' } }), e6Deps(capture)),
  );
  assertEquals(status, 200);
  await capture.done;
  assert(capture.bytes !== null);
  const wb = XLSX.read(capture.bytes!, { type: 'array' });
  const main = XLSX.utils.sheet_to_json(wb.Sheets['Données']) as Record<string, unknown>[];
  const ancienne = main.find((row) => row.encounter_id === 'e1')!;
  const recente = main.find((row) => row.encounter_id === 'e2')!;

  // La valeur ecrite par complement sur une fiche restee en V1 est DANS le fichier.
  assertEquals(String(ancienne['encounter__fievre']), '1');
  assertEquals(ancienne['state__encounter__fievre'], 'present');
  // La fiche recente porte la variable, personne ne l'a renseignee.
  assertEquals(recente['state__encounter__fievre'], 'empty');
  // La variable retiree du formulaire courant reste lisible pour la fiche qui la portait.
  assertEquals(ancienne['encounter__retiree'], 'ancienne valeur');
  assertEquals(recente['state__encounter__retiree'], 'not_defined');
  // Une variable presente dans les deux revisions n'a pas de colonne d'etat : son absence
  // n'est pas ambigue, et une colonne par variable doublerait la largeur du fichier.
  assertEquals('state__encounter__poids' in ancienne, false);
});

Deno.test('E6 : une revision intermediaire non portee par une fiche ne coupe pas la lignee', async () => {
  // V1 --> V_MID --> V3 (active). Aucune fiche n'est en V_MID : sans lecture des revisions
  // intermediaires, la marche s'arretait en V_MID et la fiche V1 sortait de la lignee.
  const TV_MID = '623e4567-e89b-42d3-a456-426614174000';
  const versions = [
    E6_VERSIONS[0],
    {
      id: TV_MID,
      version_number: 2,
      created_at: '2026-03-01T00:00:00.000Z',
      applied_at: '2026-03-01T12:00:00.000Z',
      derived_from_template_version_id: TV,
    },
    { ...E6_VERSIONS[1], version_number: 3, derived_from_template_version_id: TV_MID },
  ];
  const capture: Capture = { bytes: null, done: null };
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: { cohortId: COHORT, format: 'xlsx' } }),
      e6Deps(capture, { versionRows: versions }),
    ),
  );
  assertEquals(status, 200);
  await capture.done;
  const wb = XLSX.read(capture.bytes!, { type: 'array' });
  const dict = XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire']) as Record<string, unknown>[];
  const ligne = (columnId: string) => dict.find((row) => row.column_id === columnId)!;
  // `poids` existe depuis V1 : le dictionnaire ne doit pas la dater de l'active.
  assertEquals(ligne('encounter__poids').introduced_in_revision, '1');
  assertEquals(ligne('encounter__retiree').introduced_in_revision, '1');
  const main = XLSX.utils.sheet_to_json(wb.Sheets['Données']) as Record<string, unknown>[];
  const ancienne = main.find((row) => row.encounter_id === 'e1')!;
  assertEquals(String(ancienne['encounter__fievre']), '1');
  assertEquals(ancienne['state__encounter__fievre'], 'present');
});

Deno.test('E6 : dictionnaire, metadonnees et provenance expliquent le fichier', async () => {
  const capture: Capture = { bytes: null, done: null };
  const { status } = await readResponse(
    await handleGenerateExport(makeRequest({ body: { cohortId: COHORT, format: 'xlsx' } }), e6Deps(capture)),
  );
  assertEquals(status, 200);
  await capture.done;
  const wb = XLSX.read(capture.bytes!, { type: 'array' });

  const dict = XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire']) as Record<string, unknown>[];
  const ligne = (columnId: string) => dict.find((row) => row.column_id === columnId)!;
  assertEquals(ligne('encounter__fievre').in_current_form, 'true');
  assertEquals(ligne('encounter__fievre').introduced_in_revision, '2');
  assertEquals(ligne('encounter__fievre').introduced_at, '2026-06-01T12:00:00.000Z');
  assertEquals(ligne('encounter__fievre').state_column, 'state__encounter__fievre');
  // Retiree du formulaire courant, mais toujours documentee : elle ne revient pas en saisie
  // et ne disparait pas de l'historique.
  assertEquals(ligne('encounter__retiree').in_current_form, 'false');
  assertEquals(ligne('encounter__retiree').introduced_in_revision, '1');
  assertEquals(ligne('encounter__poids').in_current_form, 'true');

  const meta = XLSX.utils.sheet_to_json(wb.Sheets['Métadonnées']) as Record<string, unknown>[];
  const byAttribute = new Map(meta.map((row) => [row.attribute, row.value]));
  assertEquals(byAttribute.get('active_definition_revision'), 2);
  assertEquals(byAttribute.get('definition_revisions'), '1; 2');

  const provenance = XLSX.utils.sheet_to_json(wb.Sheets['Provenance']) as Record<string, unknown>[];
  assertEquals(provenance.length, 1);
  assertEquals(provenance[0].variable, 'encounter__fievre');
  assertEquals(provenance[0].origin, 'completion');
  assertEquals(provenance[0].captured_by, 'Dr Diallo');
  assertEquals(provenance[0].captured_at, '2026-06-02T10:00:00.000Z');
  assertEquals(provenance[0].definition_revision, 2);
  assertEquals(provenance[0].patient_code, 'P001');
  // Cloisonnement : ni l'origine de portee patient, ni celle d'une fiche etrangere a la
  // cohorte ne figurent dans un export de rencontres.
  assertEquals(provenance.some((row) => row.operation_id === 'op-2'), false);
  assertEquals(provenance.some((row) => row.operation_id === 'op-3'), false);
  // Et aucune colonne d'identite nulle part.
  for (const name of wb.SheetNames) {
    const header = (XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1 })[0] ?? []) as string[];
    assertEquals(header.some((cell) => /nom|prenom|birth|naissance|phone|telephone/i.test(String(cell))), false);
  }
});

Deno.test('E6 : un champ masque par la projection ne laisse ni colonne d etat ni provenance', async () => {
  const capture: Capture = { bytes: null, done: null };
  const fieldsAvecBloc = [
    ...E6_FIELDS.map((field) => (field.field_key === 'fievre' ? { ...field, section: 'labo' } : field)),
  ];
  const sections = [
    ...E6_SECTIONS,
    { id: 's_labo', template_version_id: TV_E6, section_key: 'labo', label: 'Laboratoire', display_order: 1 },
  ];
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: {
          cohortId: COHORT,
          format: 'xlsx',
          options: { sectionProjection: { mode: 'selected', blockKeys: ['vitals'] } },
        },
      }),
      e6Deps(capture, { fieldRows: fieldsAvecBloc, sectionRows: sections }),
    ),
  );
  assertEquals(status, 200);
  await capture.done;
  const wb = XLSX.read(capture.bytes!, { type: 'array' });
  const main = XLSX.utils.sheet_to_json(wb.Sheets['Données']) as Record<string, unknown>[];
  assertEquals('encounter__fievre' in main[0], false);
  assertEquals('state__encounter__fievre' in main[0], false);
  // La feuille Provenance ne decrit que ce que le fichier restitue : expliquer l'origine d'une
  // colonne absente revelerait une structure que la projection a justement retiree.
  assertEquals(wb.SheetNames.includes('Provenance'), false);
});

Deno.test('E6 : une base dont le formulaire n a pas evolue garde son fichier d avant le lot', async () => {
  const capture: Capture = { bytes: null, done: null };
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: { cohortId: COHORT, format: 'xlsx' } }),
      deps({
        onStorage: captureUpload(capture),
      }),
    ),
  );
  assertEquals(status, 200);
  await capture.done;
  const wb = XLSX.read(capture.bytes!, { type: 'array' });
  const header = (XLSX.utils.sheet_to_json(wb.Sheets['Données'], { header: 1 })[0] ?? []) as string[];
  assertEquals(header.some((cell) => String(cell).startsWith('state__')), false);
  const dict = (XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire'], { header: 1 })[0] ?? []) as string[];
  assertEquals(dict.includes('in_current_form'), false);
  assertEquals(wb.SheetNames.includes('Provenance'), false);
});

// ---------------------------------------------------------------------------------------
// L70 — les groupes repetables traversent le HANDLER, pas seulement le contrat.
//
// Les fonctions de construction sont testees a part (`repeatableGroups_test.ts`). Ces
// tests-ci gardent le chemin de production de bout en bout : la lecture PostgREST doit
// DEMANDER `group_section_key` sur la rencontre et `is_repeatable` sur la section, puis le
// fichier doit en porter la consequence. La doublure PostgREST sert la ligne entiere quelle
// que soit la liste de colonnes : le `select` est donc verifie explicitement, sinon le
// retirer laisserait toute la suite au vert et produirait en production un fichier ou les
// occurrences seraient indiscernables — ou pire, agregees au hasard.
// ---------------------------------------------------------------------------------------

/** Bloc repetable « lesions » ajoute aux sections a deux niveaux deja utilisees par L53. */
const GROUP_SECTIONS = [
  ...BLOCK_SECTIONS,
  {
    id: 'sb4',
    template_version_id: TV,
    section_key: 'lesions',
    label: 'Lésions',
    parent_section_id: null,
    is_repeatable: true,
    display_order: 3,
  },
];
const GROUP_FIELDS = [...BLOCK_FIELDS, blockField('bf5', 'niveau', 'lesions', 5)];
/** Occurrences telles que la base les stocke : non datees, de type `autre`, sans age. */
const OCCURRENCE_ROWS = [
  {
    ...BLOCK_ENCOUNTER,
    id: 'e2',
    encounter_date: null,
    encounter_type: 'autre',
    group_section_key: 'lesions',
    age_value: null,
    age_unit: null,
    data: { niveau: 11 },
  },
  {
    ...BLOCK_ENCOUNTER,
    id: 'e3',
    encounter_date: null,
    encounter_type: 'autre',
    group_section_key: 'lesions',
    age_value: null,
    age_unit: null,
    data: { niveau: 12 },
  },
];

Deno.test('L70 : le handler restitue le discriminant de groupe et laisse vides date et age', async () => {
  let uploaded: Blob | null = null;
  const d = blocDeps({
    fields: GROUP_FIELDS,
    sections: GROUP_SECTIONS,
    encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }, { encounter_id: 'e3' }],
    encounterRows: [BLOCK_ENCOUNTER, ...OCCURRENCE_ROWS],
    onStorage: (method, args) => {
      if (method === 'upload') uploaded = args[1] as Blob;
    },
  });
  const { status } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body('csv') }), d),
  );
  assertEquals(status, 200);
  const result = uploaded as Blob | null;
  assert(result !== null);
  const csv = await result.text();
  const lignes = csv.trim().split('\n');
  const entete = lignes[0].split(',');
  const valeurs = (id: string) => {
    const ligne = lignes.slice(1).find((l) => l.split(',')[1] === id)?.split(',') ?? [];
    return Object.fromEntries(entete.map((colonne, index) => [colonne, ligne[index]]));
  };

  assertEquals(entete.includes('group_section_key'), true);
  assertEquals(valeurs('e2').group_section_key, 'lesions');
  assertEquals(valeurs('e1').group_section_key, '');
  // §14.3 point 24 : rien d'invente la ou la base ne dit rien.
  assertEquals(valeurs('e2').encounter_date, '');
  assertEquals(valeurs('e2').age_value, '');
  assertEquals(valeurs('e2').age_unit, '');
  assertEquals(valeurs('e1').encounter_date, '2020-01-01');
  assertEquals(csv.includes('1970-01-01'), false);
});

Deno.test('L70 : en une ligne par patient, le handler compte les occurrences au lieu de les agreger', async () => {
  const capture: Capture = { bytes: null, done: null };
  const d = blocDeps({
    fields: GROUP_FIELDS,
    sections: GROUP_SECTIONS,
    encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }, { encounter_id: 'e3' }],
    encounterRows: [BLOCK_ENCOUNTER, ...OCCURRENCE_ROWS],
    onStorage: captureUpload(capture),
  });
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: { ...body('xlsx'), options: { mode: 'patient' } } }),
      d,
    ),
  );
  assertEquals(status, 200);
  await capture.done;
  const wb = XLSX.read(capture.bytes!, { type: 'array' });
  const donnees = XLSX.utils.sheet_to_json(wb.Sheets['Données']) as Record<string, unknown>[];
  assertEquals(donnees.length, 1);
  // Deux occurrences comptees, et aucune de leurs variables promue au rang de valeur du patient.
  assertEquals(donnees[0]['nb__lesions'], 2);
  assertEquals('encounter__niveau' in donnees[0], false);
  assertEquals(donnees[0]['encounter__poids'], 9);

  // Le dictionnaire l'ENONCE : sans cette ligne, `nb__lesions` passerait pour une variable.
  const dictionnaire = XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire']) as Record<string, unknown>[];
  const comptage = dictionnaire.find((r) => r.column_id === 'nb__lesions');
  assert(comptage !== undefined);
  assertEquals(comptage.type, 'computed_group_count');
  assertStringIncludes(String(comptage.description), "ne s'agrègent");
});

Deno.test("L70 : une ligne par occurrence n'annonce aucune colonne de comptage", async () => {
  const capture: Capture = { bytes: null, done: null };
  const d = blocDeps({
    fields: GROUP_FIELDS,
    sections: GROUP_SECTIONS,
    encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }],
    encounterRows: [BLOCK_ENCOUNTER, OCCURRENCE_ROWS[0]],
    onStorage: captureUpload(capture),
  });
  const { status } = await readResponse(
    await handleGenerateExport(makeRequest({ body: body('xlsx') }), d),
  );
  assertEquals(status, 200);
  await capture.done;
  const wb = XLSX.read(capture.bytes!, { type: 'array' });
  const entete = (XLSX.utils.sheet_to_json(wb.Sheets['Données'], { header: 1 })[0] ?? []) as string[];
  // Les variables du bloc SONT la : c'est la forme longue, il n'y a rien a compter.
  assertEquals(entete.includes('encounter__niveau'), true);
  assertEquals(entete.some((c) => String(c).startsWith('nb__lesions')), false);
  const dictionnaire = XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire']) as Record<string, unknown>[];
  assertEquals(dictionnaire.some((r) => r.column_id === 'nb__lesions'), false);
});

Deno.test('L70 : la lecture serveur demande explicitement le groupe et le caractere repetable', async () => {
  // Garde de `select` : la doublure PostgREST sert la ligne entiere quelle que soit la liste
  // de colonnes demandee. C'est donc ici — et nulle part ailleurs — qu'un retrait se verrait.
  // Les tables du gabarit sont servies sur place, car `blocDeps` les intercepte avant ce
  // niveau : le `select` de `template_section` n'y parviendrait jamais.
  const selects = new Map<string, string[]>();
  const d = deps({
    encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }],
    encounterRows: [BLOCK_ENCOUNTER, OCCURRENCE_ROWS[0]],
    fromResponder: (call: FromCall) => {
      const select = call.ops.find((op) => op.m === 'select');
      if (select && typeof select.a[0] === 'string') {
        selects.set(call.table, String(select.a[0]).split(',').map((column) => column.trim()));
      }
      if (call.table === 'template_field') {
        return queriedRows(call, GROUP_FIELDS as Array<Record<string, unknown>>, 'id');
      }
      if (call.table === 'template_section') {
        return queriedRows(call, GROUP_SECTIONS as Array<Record<string, unknown>>, 'id');
      }
      return undefined;
    },
  });
  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body('csv') }), d));
  assertEquals(status, 200);
  assertEquals(selects.get('encounter')?.includes('group_section_key'), true);
  assertEquals(selects.get('template_section')?.includes('is_repeatable'), true);
});

// ---------------------------------------------------------------------------------------
// L72d — groupe repetable en SOUS-SECTION (cadrage L72 §9.3, tests 20 a 25).
// ---------------------------------------------------------------------------------------

/** Toutes les feuilles du classeur, cellule par cellule : c'est ce que lit un analyste. */
async function classeur(
  d: GenerateExportDeps,
  capture: Capture,
  options: Record<string, unknown>,
): Promise<Record<string, unknown[][]>> {
  const { status } = await readResponse(
    await handleGenerateExport(makeRequest({ body: { ...body('xlsx'), options } }), d),
  );
  assertEquals(status, 200);
  await capture.done;
  const wb = XLSX.read(capture.bytes!, { type: 'array' });
  return Object.fromEntries(
    wb.SheetNames.map((
      name: string,
    ) => [name, XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1 }) as unknown[][]]),
  );
}

/**
 * Test 25, non-regression STRICTE. `l72dBaseline.json` a ete produit par ce meme code de
 * capture AVANT toute modification de L72d, sur `origin/develop` (aab4ec4) : ce n'est pas une
 * attente redigee, c'est le fichier que sortait l'export. Deux bases sans groupe en
 * sous-section — une base plate, et la base a deux niveaux de L53 portant le groupe RACINE de
 * L70 — sous les deux formes et les deux profils, toutes feuilles comprises, dictionnaire et
 * metadonnees inclus.
 */
Deno.test('L72d test 25 : une base sans groupe en sous-section produit le meme classeur, cellule pour cellule', async () => {
  const sortie: Record<string, Record<string, unknown[][]>> = {};
  for (const scenario of ['plate', 'groupe_racine']) {
    for (const mode of ['encounter', 'patient']) {
      for (const profile of ['analysis', 'complete']) {
        const capture: Capture = { bytes: null, done: null };
        const d = scenario === 'plate' ? deps({ onStorage: captureUpload(capture) }) : blocDeps({
          fields: GROUP_FIELDS,
          sections: GROUP_SECTIONS,
          encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }, { encounter_id: 'e3' }],
          encounterRows: [BLOCK_ENCOUNTER, ...OCCURRENCE_ROWS],
          onStorage: captureUpload(capture),
        });
        sortie[`${scenario}/${mode}/${profile}`] = await classeur(d, capture, { mode, profile });
      }
    }
  }
  assertEquals(Object.keys(sortie), Object.keys(L72D_BASELINE));
  for (const [cas, feuilles] of Object.entries(sortie)) {
    assertEquals(feuilles, (L72D_BASELINE as Record<string, unknown>)[cas], `classeur modifie : ${cas}`);
  }
});

/**
 * Le montage du besoin (§1) : un bloc racine `a` porte `a1`, le GROUPE `g1` et `a2`, dans cet
 * ordre. `malnutrition` est un second bloc, la pour que la projection ait quelque chose a ecarter.
 */
const CHILD_GROUP_SECTIONS = [
  { id: 'sa', template_version_id: TV, section_key: 'a', label: 'Bloc A', parent_section_id: null, display_order: 0 },
  { id: 'sa1', template_version_id: TV, section_key: 'a1', label: 'A1', parent_section_id: 'sa', display_order: 1 },
  {
    id: 'sg1',
    template_version_id: TV,
    section_key: 'g1',
    label: 'Lésions vertébrales',
    parent_section_id: 'sa',
    is_repeatable: true,
    display_order: 2,
  },
  { id: 'sa2', template_version_id: TV, section_key: 'a2', label: 'A2', parent_section_id: 'sa', display_order: 3 },
  {
    id: 'sm',
    template_version_id: TV,
    section_key: 'malnutrition',
    label: 'Malnutrition',
    parent_section_id: null,
    display_order: 4,
  },
];
const CHILD_GROUP_FIELDS = [
  blockField('cf1', 'age', null, 1),
  blockField('cf2', 'a_statut', 'a', 2),
  blockField('cf3', 'a1_mesure', 'a1', 3),
  blockField('cf4', 'niveau', 'g1', 4),
  blockField('cf5', 'grade', 'g1', 5),
  blockField('cf6', 'a2_mesure', 'a2', 6),
  blockField('cf7', 'poids', 'malnutrition', 7),
];
/**
 * P001 : une consultation et deux lesions. P002 : une consultation, aucune lesion — c'est lui
 * qui prouve le zero. Les valeurs des lesions (101, 102, 201, 202, age 99) n'existent nulle
 * part ailleurs : si l'une d'elles apparait sur une ligne patient, c'est une occurrence agregee.
 */
const CHILD_GROUP_ENCOUNTERS = [
  { ...ENCOUNTER, id: 'e1', data: { age: 7, a_statut: 1, a1_mesure: 2, a2_mesure: 3, poids: 9 } },
  {
    ...ENCOUNTER,
    id: 'e2',
    encounter_date: null,
    encounter_type: 'autre',
    group_section_key: 'g1',
    age_value: null,
    age_unit: null,
    data: { niveau: 101, grade: 201, age: 99 },
  },
  {
    ...ENCOUNTER,
    id: 'e3',
    encounter_date: null,
    encounter_type: 'autre',
    group_section_key: 'g1',
    age_value: null,
    age_unit: null,
    data: { niveau: 102, grade: 202, age: 99 },
  },
  { ...ENCOUNTER, id: 'e4', patient_id: 'p2', data: { age: 5, a_statut: 0, a1_mesure: 4, a2_mesure: 6, poids: 8 } },
];

const childGroupDeps = (capture: Capture) =>
  blocDeps({
    fields: CHILD_GROUP_FIELDS,
    sections: CHILD_GROUP_SECTIONS,
    memberRows: [{ patient_id: 'p1' }, { patient_id: 'p2' }],
    patientRows: [
      { id: 'p1', patient_code: 'P001', template_version_id: TV, data: {} },
      { id: 'p2', patient_code: 'P002', template_version_id: TV, data: {} },
    ],
    encounterMemberRows: CHILD_GROUP_ENCOUNTERS.map((e) => ({ encounter_id: e.id })),
    encounterRows: CHILD_GROUP_ENCOUNTERS,
    onStorage: captureUpload(capture),
  });

/** Feuille de donnees en objets, quel que soit le profil (`Données` en Analyse, `Export` en Complet). */
const donneesDe = (feuilles: Record<string, unknown[][]>) => {
  const [entete, ...rangees] = feuilles['Données'] ?? feuilles['Export'];
  return {
    entete: entete as string[],
    lignes: rangees.map((r) => Object.fromEntries((entete as string[]).map((c, i) => [c, r[i]]))),
  };
};
const dictionnaireDe = (feuilles: Record<string, unknown[][]>) => {
  const [entete, ...rangees] = feuilles['Dictionnaire'];
  return rangees.map((r) => Object.fromEntries((entete as string[]).map((c, i) => [c, r[i] ?? ''])));
};

Deno.test('L72d test 20 : une occurrence de groupe enfant porte la cle de la SOUS-SECTION', async () => {
  const capture: Capture = { bytes: null, done: null };
  const { entete, lignes } = donneesDe(await classeur(childGroupDeps(capture), capture, { profile: 'complete' }));
  const ligne = (id: string) => lignes.find((l) => l.encounter_id === id) ?? {};
  assertEquals(ligne('e2').group_section_key, 'g1');
  assertEquals(ligne('e3').group_section_key, 'g1');
  // Jamais la racine : `a` n'est pas un groupe, et une rencontre ordinaire n'en a aucun.
  assertEquals(lignes.some((l) => l.group_section_key === 'a'), false);
  assertEquals(ligne('e1').group_section_key ?? '', '');
  // La forme longue garde les variables du groupe, sur la ligne de leur occurrence.
  assertEquals(entete.includes('encounter__niveau'), true);
  assertEquals(ligne('e2')['encounter__niveau'], 101);
  assertEquals(entete.some((c) => c.startsWith('nb__')), false);
});

/** Ligne par patient du montage, pour chaque profil et chaque regle d'agregation. */
async function lignesParPatient() {
  const sorties = [];
  for (const profile of ['analysis', 'complete']) {
    for (const rule of ['first', 'last']) {
      const capture: Capture = { bytes: null, done: null };
      const { entete, lignes } = donneesDe(
        await classeur(childGroupDeps(capture), capture, { mode: 'patient', profile, rule }),
      );
      sorties.push({
        cas: `${profile}/${rule}`,
        entete,
        lignes,
        p1: lignes.find((l) => l.patient_code === 'P001') ?? {},
        p2: lignes.find((l) => l.patient_code === 'P002') ?? {},
      });
    }
  }
  return sorties;
}

Deno.test('L72d test 21 : une ligne par patient compte `nb__g1`, exact et a zero, jamais `nb__a`', async () => {
  for (const { cas, entete, p1, p2 } of await lignesParPatient()) {
    assertEquals(p1['nb__g1'], 2, cas);
    assertEquals(p2['nb__g1'], 0, cas);
    assertEquals(entete.includes('nb__a'), false, cas);
    assertEquals(entete.filter((c) => c.startsWith('nb__')), ['nb__g1'], cas);
  }
});

Deno.test("L72d test 22 (BLOQUANT) : la ligne patient ne reprend AUCUNE variable ni valeur d'occurrence", async () => {
  for (const { cas, entete, lignes, p1 } of await lignesParPatient()) {
    // Aucune variable du groupe sur la ligne patient : une colonne `niveau`, meme vide, se lirait
    // « non renseigne » pour un patient qui porte deux lesions...
    assertEquals(entete.some((c) => c.includes('niveau') || c.includes('grade')), false, cas);
    // ... et aucune valeur d'occurrence nulle part, pas meme l'age d'une lesion.
    const valeurs = lignes.flatMap((l) => Object.values(l));
    for (const valeurOccurrence of [101, 102, 201, 202, 99]) {
      assertEquals(valeurs.includes(valeurOccurrence), false, `${cas} : ${valeurOccurrence}`);
    }
    // Le reste du bloc `a` N'EST PAS contamine par son groupe : il s'agrege comme avant, depuis
    // la consultation, la seule rencontre ordinaire du patient.
    assertEquals(p1['encounter__a_statut'], 1, cas);
    assertEquals(p1['encounter__a1_mesure'], 2, cas);
    assertEquals(p1['encounter__a2_mesure'], 3, cas);
    assertEquals(p1['encounter__age'], 7, cas);
    assertEquals(p1.age_value, 3, cas);
  }
});

Deno.test('L72d test 23 : projeter `a` rend `a`, ses sous-sections et le comptage de son groupe', async () => {
  for (const profile of ['analysis', 'complete']) {
    const capture: Capture = { bytes: null, done: null };
    const feuilles = await classeur(childGroupDeps(capture), capture, {
      mode: 'patient',
      profile,
      sectionProjection: { mode: 'selected', blockKeys: ['a'] },
    });
    const { entete, lignes } = donneesDe(feuilles);
    for (const colonne of ['encounter__age', 'encounter__a_statut', 'encounter__a1_mesure', 'encounter__a2_mesure']) {
      assertEquals(entete.includes(colonne), true, `${profile} : ${colonne}`);
    }
    assertEquals(entete.includes('nb__g1'), true, profile);
    assertEquals(lignes.find((l) => l.patient_code === 'P001')?.['nb__g1'], 2, profile);
    // L'autre bloc est ecarte, et le groupe ne se fond toujours pas dans la ligne patient.
    assertEquals(entete.includes('encounter__poids'), false, profile);
    assertEquals(entete.includes('encounter__niveau'), false, profile);
    // Aucune fuite d'identite, ni dans les donnees ni dans le dictionnaire.
    assertNoIdentity(entete);
    assertNoIdentity(feuilles['Dictionnaire'][0] as string[]);
  }
  // Et sans groupe dans la projection, pas de comptage : `malnutrition` seul ne rend pas `nb__g1`.
  const capture: Capture = { bytes: null, done: null };
  const { entete } = donneesDe(
    await classeur(childGroupDeps(capture), capture, {
      mode: 'patient',
      sectionProjection: { mode: 'selected', blockKeys: ['malnutrition'] },
    }),
  );
  assertEquals(entete.some((c) => c.startsWith('nb__')), false);
});

Deno.test("L72d test 23 : le groupe enfant n'est pas un bloc de projection", async () => {
  const capture: Capture = { bytes: null, done: null };
  const { status, body: b } = await readResponse(
    await handleGenerateExport(
      makeRequest({
        body: { ...body('xlsx'), options: { sectionProjection: { mode: 'selected', blockKeys: ['g1'] } } },
      }),
      childGroupDeps(capture),
    ),
  );
  assertEquals(status, 400);
  assertEquals(b.code, 'EXPORT_PROJECTION_NOT_A_BLOCK');
});

Deno.test('L72d test 24 : la ligne de comptage nomme le GROUPE, et la racine comme bloc (D12)', async () => {
  for (const profile of ['analysis', 'complete']) {
    const capture: Capture = { bytes: null, done: null };
    const feuilles = await classeur(childGroupDeps(capture), capture, { mode: 'patient', profile });
    const dictionnaire = dictionnaireDe(feuilles);
    const comptage = dictionnaire.find((r) => r.column_id === 'nb__g1');
    assert(comptage !== undefined, profile);
    assertEquals(comptage.type, 'computed_group_count', profile);
    assertEquals(comptage.label, "Lésions vertébrales — nombre d'occurrences", profile);
    assertEquals(comptage.section, 'g1', profile);
    assertEquals(comptage.section_label, 'Lésions vertébrales', profile);
    // Un groupe enfant fait exister une sous-section : les colonnes de bloc sont actives.
    assertEquals(comptage.block, 'a', profile);
    assertEquals(comptage.block_label, 'Bloc A', profile);
    // D12 : aucune colonne nouvelle au dictionnaire, et aucune ligne `nb__a`.
    assertEquals((feuilles['Dictionnaire'][0] as string[]).some((c) => c.startsWith('group')), false, profile);
    assertEquals(dictionnaire.some((r) => r.column_id === 'nb__a'), false, profile);
    // Les variables du groupe gardent leurs deux niveaux : la feuille est le groupe, le bloc `a`.
    const niveau = dictionnaire.find((r) => r.column_id === 'encounter__niveau');
    assertEquals(niveau?.section, 'g1', profile);
    assertEquals(niveau?.block, 'a', profile);
    // Chaque colonne du fichier a sa ligne au dictionnaire, le comptage compris.
    const decrites = new Set(dictionnaire.map((r) => r.column_id));
    for (const colonne of donneesDe(feuilles).entete) {
      if (['patient_code', 'age_value', 'age_unit'].includes(colonne)) continue;
      assertEquals(decrites.has(colonne), true, `${profile} : colonne non documentee ${colonne}`);
    }
  }
});

Deno.test('generate-export: la provenance du codage assiste sort en colonnes et au dictionnaire', async () => {
  let uploadedBytes: Uint8Array | null = null;
  const diagField = {
    id: 'f_diag_principal',
    template_version_id: TV,
    field_key: 'diagnostic',
    label: 'Diagnostic',
    scope: 'encounter',
    section: 'vitals',
    type: 'terminology',
    is_multiple: false,
    unit: null,
    allowed_values: null,
    display_order: 4,
  };
  const listField = {
    ...diagField,
    id: 'f_diag_liste',
    field_key: 'diagnostics',
    label: 'Diagnostics',
    is_multiple: true,
    display_order: 5,
  };
  const coding = { method: 'ai_assisted', status: 'automatic', release: '2026-01', language: 'fr', score: 0.95 };
  const enc = {
    ...ENCOUNTER,
    data: {
      ...ENCOUNTER.data,
      diagnostic: { code: '8B02', label: 'Hémorragie sousdurale non traumatique', raw: 'HSD spontané', coding },
      diagnostics: [
        { code: '1A00', label: 'Cholera' },
        { raw: 'Syndrome fictif', coding: { method: 'ai_assisted', status: 'unmatched' } },
      ],
    },
  };
  const adminResponder: Responder = (call) => {
    if (call.kind === 'rpc' && call.rpc === 'export_source_revision') return okResult(SOURCE_REVISION);
    if (call.kind === 'rpc' && call.rpc === 'export_incomplete_records') return okResult([]);
    if (call.kind === 'storage' && call.method === 'upload') {
      return (call.args[1] as Blob).arrayBuffer().then((buf) => {
        uploadedBytes = new Uint8Array(buf);
        return okResult({ path: 'p' });
      });
    }
    if (call.kind === 'storage') return okResult([{}]);
    if (call.kind === 'from') {
      switch (call.table) {
        case 'cohort':
          return okResult({ id: COHORT, base_id: BASE, name: 'Cohorte Test', cohort_type: 'snapshot' });
        case 'base':
          return okResult({ name: 'Base Test', current_template_version_id: TV });
        case 'cohort_member':
          return okResult([{ patient_id: 'p1' }]);
        case 'patient':
          return okResult([{ id: 'p1', patient_code: 'P0001', template_version_id: TV, data: {} }]);
        case 'cohort_encounter_member':
          return okResult([{ encounter_id: 'e1' }]);
        case 'encounter':
          return okResult([enc]);
        case 'template_field':
          return okResult([...FIELDS, diagField, listField]);
        case 'template_section':
          return okResult(SECTIONS);
        case 'template_common_group':
          return okResult([]);
        case 'template_version':
          return okResult(VERSIONS);
        case 'record_field_provenance':
          return okResult([]);
        case 'profiles':
          return okResult([]);
        case 'export_log':
          return okResult({ id: 'exp1', format: 'xlsx' });
      }
    }
    return okResult(null);
  };
  const custom: GenerateExportDeps = {
    buildClients: () => ({
      asUser: fakeSupabaseClient({
        role: 'user',
        user: { data: { user: { id: 'u1' } } },
        responder: (c) => c.kind === 'rpc' ? okResult(true) : okResult(null),
      }),
      admin: fakeSupabaseClient({ role: 'admin', responder: adminResponder }),
    }),
    newId: () => 'fixed-uuid',
    now: () => 1_700_000_000_000,
    nowIso: () => '2026-07-12T00:00:00.000Z',
  };

  const { status } = await readResponse(await handleGenerateExport(makeRequest({ body: body('xlsx') }), custom));
  assertEquals(status, 200);
  const wb = XLSX.read(uploadedBytes!, { type: 'array' });
  const donnees = XLSX.utils.sheet_to_json(wb.Sheets['Données']) as Record<string, unknown>[];
  assertEquals(donnees[0]['terminology_text__encounter__diagnostic'], 'HSD spontané');
  assertEquals(donnees[0]['terminology_status__encounter__diagnostic'], 'automatic');
  assertEquals(donnees[0]['terminology_score__encounter__diagnostic'], 0.95);
  // Une liste ne porte pas sa provenance dans la feuille principale, mais dans la sienne.
  assertEquals(
    Object.keys(donnees[0]).some((k) => k.endsWith('__encounter__diagnostics') && k.startsWith('terminology_status')),
    false,
  );
  const liste = XLSX.utils.sheet_to_json(wb.Sheets['diagnostics']) as Record<string, unknown>[];
  assertEquals(liste.map((r) => r.status ?? ''), ['', 'unmatched']);
  const dictionnaire = XLSX.utils.sheet_to_json(wb.Sheets['Dictionnaire']) as Record<string, unknown>[];
  const documentees = dictionnaire.map((r) => r.column_id).filter((c) => String(c).startsWith('terminology_'));
  assertEquals(documentees, [
    'terminology_code__encounter__diagnostic',
    'terminology_text__encounter__diagnostic',
    'terminology_status__encounter__diagnostic',
    'terminology_method__encounter__diagnostic',
    'terminology_score__encounter__diagnostic',
    'terminology_normalized__encounter__diagnostic',
    'terminology_release__encounter__diagnostic',
    'terminology_uri__encounter__diagnostic',
    'terminology_code__encounter__diagnostics',
  ]);
});

Deno.test('L46 : deux variables d une meme version, cles a la casse pres, s exportent dans deux colonnes', async () => {
  let uploaded: Blob | null = null;
  // Fictif : un gabarit importe porte `poids` et `Poids` cote a cote dans la meme version.
  const fields = [...BLOCK_FIELDS, blockField('bf5', 'Poids', 'malnutrition', 5)];
  const { status } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: body('csv') }),
      blocDeps({
        fields,
        encounterRows: [{ ...BLOCK_ENCOUNTER, data: { ...BLOCK_ENCOUNTER.data, Poids: 11 } }],
        onStorage: (method, args) => {
          if (method === 'upload') uploaded = args[1] as Blob;
        },
      }),
    ),
  );
  assertEquals(status, 200);
  const result = uploaded as Blob | null;
  assert(result !== null);
  const [header, row] = (await result.text()).trim().split('\n');
  const columns = header.split(',');
  const cells = row.split(',');
  assertEquals(cells[columns.indexOf('encounter__poids')], '9');
  assertEquals(cells[columns.indexOf('encounter__Poids_2')], '11');
});

Deno.test('L46 : refus 409 lisible — une cle renommee a la casse pres d une version a l autre', async () => {
  const fields = [
    ...BLOCK_FIELDS.filter((f) => f.field_key !== 'poids'),
    blockField('bf4', 'poids', 'malnutrition', 4),
    blockField('bf5', 'Poids', 'malnutrition', 4, TV2),
  ];
  const sections = [
    ...BLOCK_SECTIONS,
    ...BLOCK_SECTIONS.map((s) => ({ ...s, id: `${s.id}-v2`, template_version_id: TV2 })),
  ];
  const { status, body: b } = await readResponse(
    await handleGenerateExport(
      makeRequest({ body: body('csv') }),
      blocDeps({
        sections,
        fields,
        encounterMemberRows: [{ encounter_id: 'e1' }, { encounter_id: 'e2' }],
        encounterRows: [BLOCK_ENCOUNTER, { ...BLOCK_ENCOUNTER, id: 'e2', template_version_id: TV2 }],
      }),
    ),
  );
  assertEquals(status, 409);
  assertEquals(b.code, 'EXPORT_ANALYTIC_ID_COLLISION');
  assertEquals([...(b.fields as string[])].sort(), ['Poids', 'poids']);
});

// Garde anti-identite : un formulaire libre peut porter le nom du patient sous une cle francaise.
Deno.test('identite : nom, adresse et telephone saisis au formulaire ne sortent dans aucun fichier', async () => {
  const champ = (id: string, field_key: string, label: string) => ({
    ...FIELDS[0],
    id,
    field_key,
    label,
    description: null,
    scope: 'patient',
    type: 'text',
    unit: null,
  });
  const data = {
    'Nom_prénom': 'VALEUR_NOM',
    Adresse: 'VALEUR_ADRESSE',
    v1: 'VALEUR_TEL',
    profession: 'VALEUR_PROFESSION',
  };
  const exclues = ['Adresse', 'Nom_prénom', 'v1'];
  for (const profile of ['analysis', 'complete']) {
    for (const format of ['xlsx', 'csv'] as const) {
      const cas = `${profile}/${format}`;
      const capture: Capture = { bytes: null, done: null };
      let logged: Record<string, unknown> | undefined;
      const d = blocDeps({
        fields: [
          ...FIELDS,
          champ('i1', 'Nom_prénom', 'Nom et prénom'),
          champ('i2', 'Adresse', 'Adresse'),
          // La cle ne dit rien : c'est le libelle qui trahit l'identite.
          champ('i3', 'v1', 'Numéro de téléphone'),
          champ('i4', 'profession', 'Profession'),
        ],
        patientRows: [{ id: 'p1', patient_code: 'P0001', template_version_id: TV, data }],
        onStorage: captureUpload(capture),
        fromResponder: (call) => {
          if (call.table !== 'export_log') return undefined;
          logged = call.ops.find((operation) => operation.m === 'insert')?.a[0] as Record<string, unknown>;
          return undefined;
        },
      });
      const { status } = await readResponse(
        await handleGenerateExport(
          makeRequest({ body: { ...body(format), options: { mode: 'patient', profile } } }),
          d,
        ),
      );
      assertEquals(status, 200, cas);
      await capture.done;
      const wb = format === 'xlsx' ? XLSX.read(capture.bytes!, { type: 'array' }) : null;
      const texte = wb
        ? wb.SheetNames.map((name: string) => XLSX.utils.sheet_to_csv(wb.Sheets[name])).join('\n')
        : new TextDecoder().decode(capture.bytes!);
      for (const valeur of ['VALEUR_NOM', 'VALEUR_ADRESSE', 'VALEUR_TEL']) {
        assertEquals(texte.includes(valeur), false, `${cas} : ${valeur}`);
      }
      assertEquals(texte.includes('patient__Nom'), false, cas);
      assertEquals(texte.includes('VALEUR_PROFESSION'), true, cas);
      // L'exclusion n'est pas silencieuse : le journal la porte toujours, le classeur Analyse aussi.
      const journal = logged?.export_options as Record<string, unknown>;
      assertEquals([...(journal.excluded_identity_fields as string[])].sort(), exclues, cas);
      if (profile === 'analysis' && wb) {
        const metadonnees = XLSX.utils.sheet_to_json(wb.Sheets['Métadonnées']) as Record<string, unknown>[];
        assertEquals(
          String(metadonnees.find((r) => r.attribute === 'excluded_identity_fields')?.value).split('; ').sort(),
          exclues,
        );
      }
    }
  }
});
