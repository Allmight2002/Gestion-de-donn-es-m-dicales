import { assert, assertEquals } from '@std/assert';
import { activeOptions, handleReadPaperForm, readField, type ReadPaperDeps } from './handler.ts';
import type { PaperReader, ReaderZone } from './reader.ts';
import { ReaderError } from './reader.ts';
import type { ZoneRead } from './decide.ts';
import {
  captureLogs,
  type ClientCall,
  errorResult,
  fakeSupabaseClient,
  makeRequest,
  okResult,
  readResponse,
  type Responder,
} from '../_shared/testing.ts';

const TASK = '123e4567-e89b-42d3-a456-426614174000';
const DOC = '223e4567-e89b-42d3-a456-426614174000';
const VERSION = '323e4567-e89b-42d3-a456-426614174000';
const READING = '423e4567-e89b-42d3-a456-426614174000';
const BASE = '523e4567-e89b-42d3-a456-426614174000';
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD';

const body = (overrides: Record<string, unknown> = {}) => ({
  taskId: TASK,
  documentId: DOC,
  page: 1,
  layout: { scope: 'both', density: 'compact', orientation: 'portrait', locale: 'fr' },
  homography: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  reprojectionMm: 0.4,
  zones: [{ fieldKey: 'poids', image: JPEG }, { fieldKey: 'fumeur', image: JPEG }],
  ...overrides,
});

/** Saisie directe : la base, la version affichee et l'ecran, sans cas ni document. */
const entryBody = (overrides: Record<string, unknown> = {}) => {
  const { taskId: _task, documentId: _doc, ...rest } = body();
  return { ...rest, baseId: BASE, templateVersionId: VERSION, scope: 'patient', ...overrides };
};

const FIELDS = [
  {
    field_key: 'poids',
    scope: 'patient',
    label: 'Poids',
    type: 'number',
    unit: 'kg',
    min_value: '0',
    max_value: '300',
    allowed_options: null,
    allowed_values: null,
    missing_reasons: ['inconnu', 'non_fait'],
    allow_missing_codes: true,
    formula: null,
  },
  {
    field_key: 'fumeur',
    scope: 'patient',
    label: 'Fumeur',
    type: 'boolean',
    unit: null,
    min_value: null,
    max_value: null,
    allowed_options: null,
    allowed_values: null,
    missing_reasons: [],
    allow_missing_codes: false,
    formula: null,
  },
];

interface Opts {
  context?: Record<string, unknown> | null;
  entryContext?: Record<string, unknown> | null;
  fields?: unknown[];
  record?: Record<string, unknown>;
  reader?: PaperReader | null;
  requireInspection?: boolean;
  user?: string | null;
}

function setup(opts: Opts = {}) {
  const calls: ClientCall[] = [];
  const userResponder: Responder = (call) => {
    calls.push(call);
    if (call.kind === 'rpc' && call.rpc === 'paper_entry_context') {
      return opts.entryContext === null
        ? errorResult({ message: 'boom' })
        : okResult([opts.entryContext ?? { outcome: 'ok' }]);
    }
    if (call.kind === 'rpc' && call.rpc === 'paper_reading_context') {
      return opts.context === null ? errorResult({ message: 'boom' }) : okResult([
        opts.context ??
          { outcome: 'ok', template_version_id: VERSION, inspection_status: 'accepted', mime_type: 'image/jpeg' },
      ]);
    }
    return okResult(null);
  };
  const adminResponder: Responder = (call) => {
    calls.push(call);
    if (call.kind === 'from' && call.table === 'template_field') return okResult(opts.fields ?? FIELDS);
    if (call.kind === 'rpc' && (call.rpc === 'record_paper_reading' || call.rpc === 'record_paper_entry_reading')) {
      return okResult([opts.record ?? { outcome: 'ok', reading_id: READING }]);
    }
    return okResult(null);
  };
  const deps: ReadPaperDeps = {
    asUser: () =>
      fakeSupabaseClient({
        role: 'user',
        user: { data: { user: opts.user === null ? null : { id: opts.user ?? 'curateur-1' } } },
        responder: userResponder,
      }),
    admin: () => fakeSupabaseClient({ role: 'admin', responder: adminResponder }),
    reader: opts.reader === undefined ? fakeReader() : opts.reader,
    requireInspection: () => opts.requireInspection ?? false,
    seed: () => 7,
  };
  return { deps, calls };
}

/** Lecteur factice : rend la meme lecture pour A et B, sauf si `b` differe. */
function fakeReader(
  a: Record<string, ZoneRead> = {
    poids: { ecrit: '72,5', coches: [], lisible: true },
    fumeur: { ecrit: '', coches: [], lisible: true },
  },
  b: Record<string, ZoneRead> = a,
): PaperReader & { seen: { variant: string; zones: ReaderZone[] }[] } {
  const seen: { variant: string; zones: ReaderZone[] }[] = [];
  return {
    provider: 'anthropic',
    model: 'modele-test',
    seen,
    read(zones, variant) {
      seen.push({ variant, zones });
      return Promise.resolve({
        reads: variant === 'A' ? a : b,
        inputTokens: 100,
        outputTokens: 20,
        model: 'modele-test',
      });
    },
  };
}

const call = (deps: ReadPaperDeps, payload: unknown = body()) =>
  handleReadPaperForm(makeRequest({ body: payload }), deps);

Deno.test('read-paper-form: methode et authentification', async () => {
  const { deps } = setup();
  assertEquals((await handleReadPaperForm(makeRequest({ method: 'GET' }), deps)).status, 405);
  assertEquals((await handleReadPaperForm(makeRequest({ auth: null, body: body() }), deps)).status, 401);
  assertEquals((await call(setup({ user: null }).deps)).status, 401);
});

Deno.test('read-paper-form: requete invalide -> 400 sans appel au fournisseur', async () => {
  const reader = fakeReader();
  const { deps } = setup({ reader });
  for (
    const payload of [
      body({ taskId: 'x' }),
      body({ page: 0 }),
      body({ page: 26 }),
      body({ layout: { scope: 'both', density: 'compact', orientation: 'portrait', locale: 'de' } }),
      body({ homography: [1, 0, 0] }),
      body({ reprojectionMm: 2 }),
      body({ zones: [] }),
      body({ zones: [{ fieldKey: 'poids', image: JPEG }, { fieldKey: 'poids', image: JPEG }] }),
      body({ zones: [{ fieldKey: 'poids', image: 'pas du base64 !' }] }),
      body({ zones: [{ fieldKey: 'poids', image: 'iVBORw0KGgo=' }] }),
    ]
  ) {
    assertEquals((await call(deps, payload)).status, 400);
  }
  assertEquals(reader.seen.length, 0);
});

Deno.test('read-paper-form: le contexte de la base decide de l acces', async () => {
  for (
    const [outcome, status] of [['forbidden', 403], ['not_in_progress', 409], ['document_unavailable', 404]] as const
  ) {
    const reader = fakeReader();
    const { deps } = setup({ reader, context: { outcome } });
    assertEquals((await call(deps)).status, status);
    assertEquals(reader.seen.length, 0);
  }
});

Deno.test('read-paper-form: inspection et type du document', async () => {
  const pending = setup({
    context: { outcome: 'ok', template_version_id: VERSION, inspection_status: 'pending', mime_type: 'image/jpeg' },
  });
  assertEquals((await call(pending.deps)).status, 409);
  const strict = setup({
    requireInspection: true,
    context: {
      outcome: 'ok',
      template_version_id: VERSION,
      inspection_status: 'accepted_client',
      mime_type: 'image/jpeg',
    },
  });
  assertEquals((await call(strict.deps)).status, 409);
  const pdf = setup({
    context: {
      outcome: 'ok',
      template_version_id: VERSION,
      inspection_status: 'accepted',
      mime_type: 'application/pdf',
    },
  });
  const { status, body: out } = await readResponse(await call(pdf.deps));
  assertEquals(status, 409);
  assertEquals(out.code, 'NOT_AN_IMAGE');
});

Deno.test('read-paper-form: champ inconnu ou non lisible -> 400', async () => {
  const unknown = setup({ fields: [FIELDS[0]] });
  assertEquals((await call(unknown.deps)).status, 400);
  const formula = setup({ fields: [FIELDS[0], { ...FIELDS[1], formula: 'a+b' }] });
  assertEquals((await call(formula.deps)).status, 400);
  const terminology = setup({ fields: [FIELDS[0], { ...FIELDS[1], type: 'terminology' }] });
  assertEquals((await call(terminology.deps)).status, 400);
});

Deno.test('read-paper-form: sans fournisseur configure -> 503 READER_UNAVAILABLE', async () => {
  const { deps, calls } = setup({ reader: null });
  const { status, body: out } = await readResponse(await call(deps));
  assertEquals(status, 503);
  assertEquals(out.code, 'READER_UNAVAILABLE');
  assert(!calls.some((c) => c.kind === 'rpc' && c.rpc === 'record_paper_reading'));
});

Deno.test('read-paper-form: deux lectures, decision et enregistrement par le service', async () => {
  const reader = fakeReader();
  const { deps, calls } = setup({ reader });
  const { status, body: out } = await readResponse(await call(deps));
  assertEquals(status, 200);
  assertEquals(out.readingId, READING);
  assertEquals(out.results, [
    { fieldKey: 'poids', outcome: 'proposed', value: 72.5, reason: null },
    { fieldKey: 'fumeur', outcome: 'blank', value: null, reason: null },
  ]);
  assertEquals(reader.seen.map((s) => s.variant).sort(), ['A', 'B']);
  // Le champ envoye au lecteur vient du formulaire, pas de la requete.
  assertEquals(reader.seen[0].zones[0].field.label, 'Poids');
  assertEquals(reader.seen[0].zones[0].field.missingReasons.map((r) => r.code), ['non_fait', 'inconnu']);
  const record = calls.find((c) => c.kind === 'rpc' && c.rpc === 'record_paper_reading');
  assert(record && record.kind === 'rpc' && record.role === 'admin');
  const params = record.params as Record<string, unknown>;
  assertEquals(params.p_actor_id, 'curateur-1');
  assertEquals(params.p_input_tokens, 200);
  assertEquals(params.p_provider, 'anthropic');
  assertEquals(params.p_proposals, [
    { field_key: 'poids', outcome: 'proposed', value: 72.5, reason: null, read_text: '72,5' },
    { field_key: 'fumeur', outcome: 'blank', value: null, reason: null, read_text: null },
  ]);
});

Deno.test('read-paper-form: desaccord entre A et B -> aucune proposition, avec le motif', async () => {
  const reader = fakeReader(
    { poids: { ecrit: '72', coches: [], lisible: true }, fumeur: { ecrit: '', coches: ['Oui'], lisible: true } },
    { poids: { ecrit: '12', coches: [], lisible: true }, fumeur: { ecrit: '', coches: ['Oui'], lisible: true } },
  );
  const { deps } = setup({ reader });
  const { body: out } = await readResponse(await call(deps));
  assertEquals(out.results, [
    { fieldKey: 'poids', outcome: 'none', value: null, reason: 'desaccord' },
    { fieldKey: 'fumeur', outcome: 'proposed', value: true, reason: null },
  ]);
});

Deno.test('read-paper-form: echec du fournisseur -> 502, rien d ecrit, rien de lu dans les journaux', async () => {
  const reader: PaperReader = {
    provider: 'anthropic',
    model: 'm',
    read: () => Promise.reject(new ReaderError('json_invalide')),
  };
  const { deps, calls } = setup({ reader });
  const { response, logs } = await captureLogs(() => call(deps));
  assertEquals(response.status, 502);
  assert(!calls.some((c) => c.kind === 'rpc' && c.rpc === 'record_paper_reading'));
  assert(!logs.includes(JPEG));
  assert(logs.includes('json_invalide'));
});

Deno.test('read-paper-form: refus a l enregistrement (cas libere entre-temps)', async () => {
  const { deps } = setup({ record: { outcome: 'not_in_progress', reading_id: null } });
  assertEquals((await call(deps)).status, 409);
  const broken = setup({ record: { outcome: 'ok', reading_id: null } });
  assertEquals((await call(broken.deps)).status, 503);
});

Deno.test('read-paper-form: aucune valeur lue ni image dans les journaux en cas de succes', async () => {
  const { deps } = setup();
  const { response, logs } = await captureLogs(() => call(deps));
  assertEquals(response.status, 200);
  assert(!logs.includes('72,5'));
  assert(!logs.includes(JPEG));
});

Deno.test('read-paper-form: options actives et definition des champs', () => {
  assertEquals(
    activeOptions({
      allowed_options: [
        { value_key: 'a', label: 'Alpha', is_active: true },
        { value_key: 'b', label: 'Beta', is_active: false },
        { value_key: 'c', label: '' },
      ],
      allowed_values: null,
    }),
    [{ value: 'a', label: 'Alpha' }, { value: 'c', label: 'c' }],
  );
  assertEquals(activeOptions({ allowed_options: null, allowed_values: ['x', ''] }), [{ value: 'x', label: 'x' }]);
  const en = readField(FIELDS[1], 'en');
  assertEquals([en?.yesLabel, en?.noLabel], ['Yes', 'No']);
  assertEquals(readField({ ...FIELDS[0], type: 'terminology' }, 'fr'), null);
  assertEquals(
    readField({ ...FIELDS[0], missing_reasons: null, allow_missing_codes: true }, 'fr')?.missingReasons
      .map((r) => r.code),
    ['non_fait', 'inconnu', 'non_applicable'],
  );
});

Deno.test('read-paper-form saisie: cible invalide ou ambigue -> 400 sans appel', async () => {
  const reader = fakeReader();
  const { deps, calls } = setup({ reader });
  for (
    const payload of [
      entryBody({ baseId: 'x' }),
      entryBody({ templateVersionId: undefined }),
      entryBody({ scope: 'both' }),
      { ...entryBody(), taskId: TASK },
    ]
  ) {
    assertEquals((await call(deps, payload)).status, 400);
  }
  assertEquals(reader.seen.length, 0);
  assertEquals(calls.filter((c) => c.kind === 'rpc').length, 0);
});

Deno.test('read-paper-form saisie: le droit de saisir et la version courante decident', async () => {
  for (
    const [outcome, status, code] of [['forbidden', 403, 'FORBIDDEN'], [
      'version_changed',
      409,
      'VERSION_CHANGED',
    ]] as const
  ) {
    const reader = fakeReader();
    const { deps, calls } = setup({ reader, entryContext: { outcome } });
    const { status: got, body: out } = await readResponse(await call(deps, entryBody()));
    assertEquals([got, out.code], [status, code]);
    assertEquals(reader.seen.length, 0);
    assert(!calls.some((c) => c.kind === 'rpc' && c.rpc === 'paper_reading_context'));
  }
  const broken = setup({ entryContext: null });
  assertEquals((await call(broken.deps, entryBody())).status, 503);
});

Deno.test('read-paper-form saisie: un champ d une autre portee n est pas lu', async () => {
  const reader = fakeReader();
  const { deps } = setup({ reader, fields: [FIELDS[0], { ...FIELDS[1], scope: 'encounter' }] });
  const { status, body: out } = await readResponse(await call(deps, entryBody()));
  assertEquals([status, out.code], [400, 'UNKNOWN_FIELD']);
  assertEquals(reader.seen.length, 0);
});

Deno.test('read-paper-form saisie: lecture enregistree pour la base et l ecran, sans inspection', async () => {
  const reader = fakeReader();
  const { deps, calls } = setup({
    reader,
    requireInspection: true,
    // Le contexte de curation n'est jamais consulte en saisie.
    context: { outcome: 'forbidden' },
  });
  const { status, body: out } = await readResponse(await call(deps, entryBody()));
  assertEquals(status, 200);
  assertEquals(out.readingId, READING);
  assertEquals((out.results as unknown[]).length, 2);
  const fieldQuery = calls.find((c) => c.kind === 'from' && c.table === 'template_field');
  assert(fieldQuery && fieldQuery.kind === 'from' && fieldQuery.role === 'admin');
  assert(!calls.some((c) => c.kind === 'rpc' && c.rpc === 'record_paper_reading'));
  const record = calls.find((c) => c.kind === 'rpc' && c.rpc === 'record_paper_entry_reading');
  assert(record && record.kind === 'rpc' && record.role === 'admin');
  const params = record.params as Record<string, unknown>;
  assertEquals(
    [params.p_actor_id, params.p_base_id, params.p_template_version_id, params.p_scope],
    ['curateur-1', BASE, VERSION, 'patient'],
  );
  assertEquals(params.p_task_id, undefined);
  assertEquals((params.p_proposals as unknown[]).length, 2);
});

Deno.test('read-paper-form saisie: droit retire entre-temps -> 403', async () => {
  const { deps } = setup({ record: { outcome: 'forbidden', reading_id: null } });
  const { status, body: out } = await readResponse(await call(deps, entryBody()));
  assertEquals([status, out.code], [403, 'FORBIDDEN']);
  assertEquals(out.error, 'Saisie non autorisee dans cette base');
});

Deno.test('read-paper-form codes de page : lus deux fois, jamais enregistres ni journalises', async () => {
  const reader = fakeReader(
    { __code_1: { ecrit: 'A12', coches: [], lisible: true }, __code_2: { ecrit: 'A12', coches: [], lisible: true } },
    { __code_1: { ecrit: 'A12', coches: [], lisible: true }, __code_2: { ecrit: 'A17', coches: [], lisible: true } },
  );
  const { deps, calls } = setup({ reader });
  const payload = entryBody({ zones: [{ fieldKey: '__code_1', image: JPEG }, { fieldKey: '__code_2', image: JPEG }] });
  const { response, logs } = await captureLogs(() => call(deps, payload));
  const { status, body: out } = await readResponse(response);
  assertEquals(status, 200);
  assertEquals(out.readingId, null);
  assertEquals(out.results, [
    { fieldKey: '__code_1', outcome: 'proposed', value: 'A12', reason: null },
    { fieldKey: '__code_2', outcome: 'none', value: null, reason: 'desaccord' },
  ]);
  // Le droit de saisir est verifie ; ni definition de champ ni enregistrement.
  assert(calls.some((c) => c.kind === 'rpc' && c.rpc === 'paper_entry_context'));
  assert(!calls.some((c) => c.kind === 'from' && c.table === 'template_field'));
  assert(!calls.some((c) => c.kind === 'rpc' && c.rpc === 'record_paper_entry_reading'));
  assertEquals(reader.seen[0].zones[0].field.type, 'text');
  assert(!logs.includes('A12'));
});

Deno.test('read-paper-form codes de page : refuses en curation, melanges a des champs, ou sans droit', async () => {
  const reader = fakeReader();
  const { deps } = setup({ reader });
  const code = { fieldKey: '__code_1', image: JPEG };
  assertEquals((await call(deps, entryBody({ zones: [code, { fieldKey: 'poids', image: JPEG }] }))).status, 400);
  assertEquals((await call(deps, body({ zones: [code] }))).status, 400);
  assertEquals((await call(deps, entryBody({ zones: [{ fieldKey: '__code_99', image: JPEG }] }))).status, 400);
  assertEquals(reader.seen.length, 0);
  const forbidden = setup({ reader, entryContext: { outcome: 'forbidden' } });
  assertEquals((await call(forbidden.deps, entryBody({ zones: [code] }))).status, 403);
  assertEquals(reader.seen.length, 0);
});
