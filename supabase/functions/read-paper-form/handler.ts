// Lecture assistee d'une page de formulaire papier (spec « dossier papier vers fiche », parcours A).
//
// Le navigateur du curateur a deja reconnu la feuille (reperes imprimes), redresse la photo et
// decoupe chaque zone de reponse. Ici :
//   1. authentification, puis contexte sous l'identite de l'appelant (curateur affecte, cas en
//      cours, document de cette soumission, image inspectee) ;
//   2. definition des champs lus, depuis la version du formulaire du cas (jamais depuis la
//      requete) : seuls les types lisibles sont acceptes ;
//   3. deux lectures independantes des memes decoupes (A guidee, B aveugle), puis decision
//      deterministe (`decide.ts`) : dans le doute, aucune proposition ;
//   4. enregistrement des propositions par le service, avec la provenance de la lecture.
//
// Garanties : le modele ne finalise rien et n'ecrit jamais dans le brouillon ; seules les
// decoupes partent au fournisseur ; aucune image, aucun texte lu, aucun identifiant et aucune
// erreur brute dans les journaux ou la reponse d'erreur.
import type { SupabaseClient } from '@supabase/supabase-js';
import { readJsonObject, RequestValidationError, UUID_RE, validationResponse } from '../_shared/contracts.ts';
import { sortMissingReasons } from '../generate-export/exportContract.ts';
import { decide, type ReadField, type ReadFieldType, type ZoneRead } from './decide.ts';
import { paperLabels, type PaperLocale } from './labels.ts';
import { MAX_ZONES_PER_CALL, type PaperReader, ReaderError, type ReaderZone } from './reader.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-meddata-diagnosis-contract',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

/** Corps maximal : 80 decoupes JPEG en base64 (environ 60 Ko chacune au plus). */
export const MAX_BODY_BYTES = 6 * 1024 * 1024;
/** Une decoupe en base64 : 400 Ko au plus (une zone de 180 x 60 mm a 8 px/mm tient en moins). */
export const MAX_IMAGE_CHARS = 400_000;
export const MAX_PAGES = 25;
export const MAX_REPROJECTION_MM = 1.5;
/** Texte lu conserve pour la provenance (A), borne comme en base. */
const READ_TEXT_MAX = 500;

const FIELD_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const READABLE_TYPES: readonly ReadFieldType[] = [
  'number',
  'integer',
  'text',
  'date',
  'datetime',
  'time',
  'boolean',
  'select',
  'multiselect',
];

export interface PaperLayoutSettings {
  scope: 'patient' | 'encounter' | 'both';
  density: 'compact' | 'comfortable';
  orientation: 'portrait' | 'landscape';
  locale: PaperLocale;
}

export interface ReadPaperRequest {
  taskId: string;
  documentId: string;
  page: number;
  layout: PaperLayoutSettings;
  homography: number[];
  reprojectionMm: number;
  zones: { fieldKey: string; image: string }[];
}

export interface ReadPaperResult {
  fieldKey: string;
  outcome: 'proposed' | 'blank' | 'none';
  value: unknown;
  reason: string | null;
}

export interface ReadPaperResponse {
  readingId: string;
  results: ReadPaperResult[];
}

export interface ReadPaperDeps {
  /** Client sous l'identite de l'appelant (cle anon + jeton du navigateur). */
  asUser: (authHeader: string) => SupabaseClient;
  /** Client du service : lit la definition des champs et enregistre les propositions. */
  admin: () => SupabaseClient;
  /** Absent tant qu'aucun fournisseur n'est configure (aucune cle) : 503 explicite. */
  reader: PaperReader | null;
  requireInspection: () => boolean;
  /** Graine de l'ordre melange de la lecture B (injectable pour les tests). */
  seed?: () => number;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

export function parseRequest(body: Record<string, unknown>): ReadPaperRequest {
  const invalid = (message: string) => new RequestValidationError(400, message);
  if (typeof body.taskId !== 'string' || !UUID_RE.test(body.taskId)) throw invalid('taskId invalide');
  if (typeof body.documentId !== 'string' || !UUID_RE.test(body.documentId)) throw invalid('documentId invalide');
  if (!Number.isInteger(body.page) || (body.page as number) < 1 || (body.page as number) > MAX_PAGES) {
    throw invalid('page invalide');
  }
  const layout = body.layout as Record<string, unknown> | null;
  if (
    !layout || typeof layout !== 'object' || Array.isArray(layout) ||
    !oneOf(layout.scope, ['patient', 'encounter', 'both'] as const) ||
    !oneOf(layout.density, ['compact', 'comfortable'] as const) ||
    !oneOf(layout.orientation, ['portrait', 'landscape'] as const) ||
    !oneOf(layout.locale, ['fr', 'en'] as const)
  ) throw invalid('mise en page invalide');
  if (
    !Array.isArray(body.homography) || body.homography.length !== 9 ||
    !body.homography.every((n) => typeof n === 'number' && Number.isFinite(n))
  ) throw invalid('homographie invalide');
  const reprojection = body.reprojectionMm;
  if (typeof reprojection !== 'number' || !(reprojection >= 0) || reprojection > MAX_REPROJECTION_MM) {
    throw invalid('photo trop imprecise');
  }
  if (!Array.isArray(body.zones) || body.zones.length === 0 || body.zones.length > MAX_ZONES_PER_CALL) {
    throw invalid(`zones : 1 a ${MAX_ZONES_PER_CALL}`);
  }
  const seen = new Set<string>();
  const zones = body.zones.map((raw) => {
    const zone = raw as Record<string, unknown> | null;
    if (
      !zone || typeof zone !== 'object' || typeof zone.fieldKey !== 'string' || !FIELD_KEY_RE.test(zone.fieldKey) ||
      typeof zone.image !== 'string' || zone.image.length === 0 || zone.image.length > MAX_IMAGE_CHARS ||
      !BASE64_RE.test(zone.image)
    ) throw invalid('zone invalide');
    if (seen.has(zone.fieldKey)) throw invalid('zone en double');
    seen.add(zone.fieldKey);
    return { fieldKey: zone.fieldKey, image: zone.image };
  });
  return {
    taskId: body.taskId,
    documentId: body.documentId,
    page: body.page as number,
    layout: {
      scope: layout.scope,
      density: layout.density,
      orientation: layout.orientation,
      locale: layout.locale,
    },
    homography: body.homography as number[],
    reprojectionMm: reprojection,
    zones,
  };
}

/** Une image JPEG commence par FF D8 FF : on ne transmet rien d'autre au fournisseur. */
export function isJpegBase64(image: string): boolean {
  return image.startsWith('/9j/');
}

interface TemplateFieldRow {
  field_key: string;
  label: string;
  type: string;
  unit: string | null;
  min_value: number | string | null;
  max_value: number | string | null;
  allowed_options: unknown;
  allowed_values: unknown;
  missing_reasons: string[] | null;
  allow_missing_codes: boolean;
  formula: string | null;
}

const toNumber = (value: number | string | null): number | null => {
  if (value === null) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

/** Options actives dans l'ordre imprime : meme regle que `fieldOptions` cote application. */
export function activeOptions(row: Pick<TemplateFieldRow, 'allowed_options' | 'allowed_values'>) {
  if (Array.isArray(row.allowed_options)) {
    return row.allowed_options.flatMap((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
      const o = raw as Record<string, unknown>;
      const key = typeof o.value_key === 'string' ? o.value_key : o.valueKey;
      if (typeof key !== 'string' || key === '') return [];
      if ((o.is_active ?? o.isActive) === false) return [];
      return [{ value: key, label: typeof o.label === 'string' && o.label !== '' ? o.label : key }];
    });
  }
  if (Array.isArray(row.allowed_values)) {
    return row.allowed_values
      .filter((v): v is string => typeof v === 'string' && v !== '')
      .map((v) => ({ value: v, label: v }));
  }
  return [];
}

/** Definition lue d'un champ, ou null si le champ ne se lit pas automatiquement. */
export function readField(row: TemplateFieldRow, locale: PaperLocale): ReadField | null {
  if (!oneOf(row.type, READABLE_TYPES) || row.formula) return null;
  const labels = paperLabels(locale);
  const reasons = row.missing_reasons
    ? sortMissingReasons(row.missing_reasons)
    : (row.allow_missing_codes ? ['non_fait', 'inconnu', 'non_applicable'] : []);
  return {
    fieldKey: row.field_key,
    label: row.label,
    type: row.type,
    unit: typeof row.unit === 'string' && row.unit.trim() !== '' ? row.unit : null,
    minValue: toNumber(row.min_value),
    maxValue: toNumber(row.max_value),
    options: row.type === 'select' || row.type === 'multiselect' ? activeOptions(row) : [],
    missingReasons: reasons.map((code) => ({ code, label: labels.missingReason(code) })),
    yesLabel: labels.yes,
    noLabel: labels.no,
  };
}

function inspectionGate(status: string | null, requireInspection: boolean): Response | null {
  const readable = status === 'accepted' || (!requireInspection && status === 'accepted_client');
  if (readable) return null;
  return json(409, { error: "Document non valide par l'inspection serveur", code: 'DOCUMENT_NOT_INSPECTED' });
}

function contextFailure(outcome: string): Response {
  switch (outcome) {
    case 'forbidden':
      return json(403, { error: 'Cas non reserve par vous', code: 'FORBIDDEN' });
    case 'not_in_progress':
      return json(409, { error: "Le cas n'est plus en cours", code: 'NOT_IN_PROGRESS' });
    case 'no_template':
      return json(409, { error: 'Aucun formulaire pour ce cas', code: 'NO_TEMPLATE' });
    case 'document_unavailable':
      return json(404, { error: 'Document introuvable pour ce cas', code: 'DOCUMENT_UNAVAILABLE' });
    default:
      return json(503, { error: 'Lecture indisponible', code: 'UNAVAILABLE' });
  }
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export async function handleReadPaperForm(req: Request, deps: ReadPaperDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST requis' });
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json(401, { error: 'Authentification requise' });

  let request: ReadPaperRequest;
  try {
    request = parseRequest(await readJsonObject(req, MAX_BODY_BYTES));
  } catch (error) {
    return validationResponse(error);
  }
  if (!request.zones.every((zone) => isJpegBase64(zone.image))) {
    return json(400, { error: 'Decoupe JPEG attendue', code: 'INVALID_IMAGE' });
  }

  const client = deps.asUser(authHeader);
  const { data: who } = await client.auth.getUser();
  const actorId = who?.user?.id;
  if (!actorId) return json(401, { error: 'Session invalide' });

  // 1. Contexte sous l'identite de l'appelant : c'est la base qui decide de l'acces.
  const { data: contextRows, error: contextError } = await client.rpc('paper_reading_context', {
    p_task_id: request.taskId,
    p_document_id: request.documentId,
  });
  const context = (contextRows as Array<Record<string, string | null>> | null)?.[0];
  if (contextError || !context) {
    console.error('read-paper-form: contexte indisponible');
    return json(503, { error: 'Lecture indisponible pour le moment', code: 'UNAVAILABLE' });
  }
  if (context.outcome !== 'ok') return contextFailure(String(context.outcome));
  const gate = inspectionGate(context.inspection_status, deps.requireInspection());
  if (gate) return gate;
  if (!String(context.mime_type ?? '').startsWith('image/')) {
    return json(409, { error: 'Le document choisi n est pas une photo', code: 'NOT_AN_IMAGE' });
  }

  // 2. Definition des champs depuis la version du formulaire du cas.
  const admin = deps.admin();
  const keys = request.zones.map((zone) => zone.fieldKey);
  const { data: fieldRows, error: fieldError } = await admin
    .from('template_field')
    .select(
      'field_key, label, type, unit, min_value, max_value, allowed_options, allowed_values, missing_reasons, allow_missing_codes, formula',
    )
    .eq('template_version_id', context.template_version_id)
    .in('field_key', keys);
  if (fieldError || !fieldRows) {
    console.error('read-paper-form: definition des champs indisponible');
    return json(503, { error: 'Lecture indisponible pour le moment', code: 'UNAVAILABLE' });
  }
  const fields = new Map<string, ReadField>();
  for (const row of fieldRows as TemplateFieldRow[]) {
    const field = readField(row, request.layout.locale);
    if (field) fields.set(row.field_key, field);
  }
  if (keys.some((key) => !fields.has(key))) {
    return json(400, { error: 'Zone hors du formulaire ou non lisible', code: 'UNKNOWN_FIELD' });
  }

  // 3. Lectures A et B, puis decision.
  if (!deps.reader) {
    return json(503, { error: 'Lecture automatique non configuree', code: 'READER_UNAVAILABLE' });
  }
  const zones: ReaderZone[] = request.zones.map((zone) => ({
    fieldKey: zone.fieldKey,
    field: fields.get(zone.fieldKey)!,
    image: zone.image,
  }));
  let readsA: Record<string, ZoneRead>;
  let readsB: Record<string, ZoneRead>;
  let inputTokens: number;
  let outputTokens: number;
  let model = deps.reader.model;
  try {
    const seed = (deps.seed ?? randomSeed)();
    const [a, b] = await Promise.all([deps.reader.read(zones, 'A', seed), deps.reader.read(zones, 'B', seed)]);
    readsA = a.reads;
    readsB = b.reads;
    inputTokens = a.inputTokens + b.inputTokens;
    outputTokens = a.outputTokens + b.outputTokens;
    model = a.model || model;
  } catch (error) {
    // Code technique court seulement : ni image, ni texte du fournisseur.
    const code = error instanceof ReaderError ? error.code : 'erreur';
    console.error(`read-paper-form: lecture impossible (${code})`);
    return json(502, { error: 'La lecture automatique a echoue, reessayez', code: 'READING_FAILED' });
  }

  const results: ReadPaperResult[] = [];
  const proposals = zones.map((zone) => {
    const a = readsA[zone.fieldKey] ?? null;
    const decision = decide(zone.field, a, readsB[zone.fieldKey] ?? null);
    const outcome = decision.status === 'propose' ? 'proposed' : decision.status === 'vide' ? 'blank' : 'none';
    const value = decision.status === 'propose' ? decision.value : null;
    const reason = decision.status === 'rien' ? decision.reason : null;
    results.push({ fieldKey: zone.fieldKey, outcome, value, reason });
    const readText = a ? [a.ecrit, ...a.coches].filter((part) => part.trim() !== '').join(' | ') : '';
    return {
      field_key: zone.fieldKey,
      outcome,
      value,
      reason,
      read_text: readText === '' ? null : readText.slice(0, READ_TEXT_MAX),
    };
  });

  // 4. Enregistrement par le service, avec la provenance.
  const { data: recorded, error: recordError } = await admin.rpc('record_paper_reading', {
    p_actor_id: actorId,
    p_task_id: request.taskId,
    p_document_id: request.documentId,
    p_page: request.page,
    p_layout: request.layout,
    p_homography: request.homography,
    p_reprojection_mm: Math.round(request.reprojectionMm * 1000) / 1000,
    p_provider: deps.reader.provider,
    p_model: model,
    p_input_tokens: inputTokens,
    p_output_tokens: outputTokens,
    p_proposals: proposals,
  });
  const row = (recorded as Array<{ outcome: string; reading_id: string | null }> | null)?.[0];
  if (recordError || !row) {
    console.error('read-paper-form: enregistrement impossible');
    return json(503, { error: 'Lecture indisponible pour le moment', code: 'UNAVAILABLE' });
  }
  if (row.outcome !== 'ok' || !row.reading_id) {
    if (row.outcome === 'invalid') return json(400, { error: 'Lecture refusee', code: 'INVALID' });
    return contextFailure(row.outcome);
  }
  const body: ReadPaperResponse = { readingId: row.reading_id, results };
  return json(200, body);
}
