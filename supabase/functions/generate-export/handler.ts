// Handler testable de generate-export (audit lot 9 §C3) : lecture serveur de la cohorte figee,
// construction de l'export (CSV/XLSX), upload service_role puis journalisation transactionnelle avec
// rollback du fichier si l'insert echoue. Les effets externes (clients Supabase, horloge, id) sont
// injectes ; la generation CSV/XLSX reste l'implementation reelle (exportContract/xlsxLimits).
import type { SupabaseClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';
import {
  AnalyticIdCollisionError,
  assertNoAnalyticIdCollisions,
  assertNoIdentity,
  buildDictionary,
  buildEncounterExport,
  buildMetadata,
  buildModalities,
  buildMultivalueTable,
  buildPatientExport,
  buildProvenance,
  codingColumnId,
  columnId,
  disambiguateAnalyticIds,
  type ExcelTemporalKind,
  type ExportField,
  type ExportTable,
  extractMultivalueCodes,
  findAmbiguousBlockFields,
  findProjectionProblem,
  hasCommonGroupFields,
  hasSubsectionFields,
  isIdentityField,
  isMultivalueField,
  makeRevisionContext,
  MAX_INDICATOR_CODES,
  mergeExportFields,
  neutralizeExportTable,
  projectFields,
  type ProvenanceEntry,
  referencedTemplateVersions,
  repeatableBlocksOf,
  stateColumnsFor,
  toCsv,
  withExcelDateSerials,
} from './exportContract.ts';
import { parseExportRequest, readJsonObject, validationResponse } from '../_shared/contracts.ts';
import {
  assertXlsxExportWithinLimits,
  assertXlsxGenerationTime,
  assertXlsxOutputSize,
  XLSX_EXPORT_LIMITS,
} from './xlsxLimits.ts';

export interface GenerateExportDeps {
  buildClients: (authHeader: string) => { asUser: SupabaseClient; admin: SupabaseClient };
  newId: () => string;
  now: () => number;
  nowIso: () => string;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-meddata-diagnosis-contract',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });

const EXPORTS_BUCKET = 'scientific-exports';
const PAGE_SIZE = 500;
const FILTER_CHUNK_SIZE = 200;
export const EXPORT_LIMITS = {
  patients: 10_000,
  encounters: 50_000,
  dictionaryFields: 25_000,
  dictionarySections: 5_000,
  /** E6 : origines de valeur. Une base tres corrigee doit echouer franchement, pas tronquer. */
  provenanceEntries: 100_000,
  /** E6 : une lignee de revisions plus longue que cela signale une boucle, pas un historique. */
  definitionRevisions: 200,
  cells: 1_000_000,
  csvColumns: 1_000,
  // XLSX accepte les formulaires larges ; le budget de cellules borne leur volume.
  xlsxColumns: XLSX_EXPORT_LIMITS.columnsPerSheet,
} as const;

type CollectionFailureKind = 'read' | 'inconsistent' | 'limit' | 'changed';

class ExportCollectionError extends Error {
  constructor(
    readonly kind: CollectionFailureKind,
    readonly resource: string,
    readonly limit?: number,
    readonly observed?: number,
  ) {
    super(kind);
    this.name = 'ExportCollectionError';
  }
}

interface PageResult<T> {
  data: T[] | null;
  error: unknown;
  count: number | null;
}

interface PaginatedRead<T> {
  resource: string;
  limit: number;
  observedBefore?: number;
  keyOf: (row: T) => string;
  fetchPage: (from: number, to: number) => Promise<PageResult<T>>;
}

/**
 * Lit une collection PostgREST avec un compte exact, un ordre impose par l'appelant et des plages
 * inclusives. Le compte est reverifie a chaque page pour refuser les variations de cardinalite,
 * pages tronquees et plafonds PostgREST. Le jeton global de sources couvre aussi les UPDATE
 * et les remplacements de lignes a cardinalite constante, entre toutes les collections.
 */
async function readAllPages<T>(options: PaginatedRead<T>): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let expectedCount: number | null = null;
  let offset = 0;

  while (expectedCount === null || rows.length < expectedCount) {
    const page = await options.fetchPage(offset, offset + PAGE_SIZE - 1);
    if (page.error) throw new ExportCollectionError('read', options.resource);
    if (!Number.isSafeInteger(page.count) || (page.count ?? -1) < 0 || !Array.isArray(page.data)) {
      throw new ExportCollectionError('inconsistent', options.resource);
    }

    const count = page.count as number;
    if (expectedCount === null) {
      expectedCount = count;
      const observed = (options.observedBefore ?? 0) + count;
      if (observed > options.limit) {
        throw new ExportCollectionError('limit', options.resource, options.limit, observed);
      }
    } else if (count !== expectedCount) {
      throw new ExportCollectionError('inconsistent', options.resource);
    }

    if (page.data.length === 0) {
      if (rows.length !== expectedCount) throw new ExportCollectionError('inconsistent', options.resource);
      break;
    }

    for (const row of page.data) {
      const key = options.keyOf(row);
      if (!key || seen.has(key)) throw new ExportCollectionError('inconsistent', options.resource);
      seen.add(key);
      rows.push(row);
      if (rows.length > expectedCount) throw new ExportCollectionError('inconsistent', options.resource);
    }
    offset += page.data.length;
  }

  if (expectedCount === null || rows.length !== expectedCount) {
    throw new ExportCollectionError('inconsistent', options.resource);
  }
  return rows;
}

interface ChunkedRead<T> {
  values: string[];
  resource: string;
  limit: number;
  keyOf: (row: T) => string;
  fetchPage: (chunk: string[], from: number, to: number) => Promise<PageResult<T>>;
}

async function readInChunks<T>(options: ChunkedRead<T>): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<string>();
  for (let start = 0; start < options.values.length; start += FILTER_CHUNK_SIZE) {
    const chunk = options.values.slice(start, start + FILTER_CHUNK_SIZE);
    const part = await readAllPages({
      resource: options.resource,
      limit: options.limit,
      observedBefore: rows.length,
      keyOf: options.keyOf,
      fetchPage: (from, to) => options.fetchPage(chunk, from, to),
    });
    for (const row of part) {
      const key = options.keyOf(row);
      if (seen.has(key)) throw new ExportCollectionError('inconsistent', options.resource);
      seen.add(key);
      rows.push(row);
    }
  }
  return rows;
}

function collectionFailureResponse(error: ExportCollectionError): Response {
  if (error.kind === 'changed') {
    return json(409, {
      code: 'EXPORT_SOURCE_CHANGED',
      error: 'Export refuse : les donnees ont change pendant la generation. Relancez l export.',
      resource: error.resource,
    });
  }
  if (error.kind === 'limit') {
    const labels: Record<string, string> = {
      patients: 'patients',
      encounters: 'rencontres',
      encounter_parents: 'patients associés aux rencontres',
      columns: 'colonnes',
      cells: 'cellules',
      dictionary_fields: 'variables du dictionnaire',
      dictionary_sections: 'sections du dictionnaire',
      dictionary_common_groups: 'rubriques du dictionnaire',
      provenance: 'origines de valeur',
      provenance_actors: 'auteurs de valeurs',
      definition_revisions: 'révisions du formulaire',
    };
    const resource = labels[error.resource] ?? 'éléments';
    const number = (value: number | undefined) => value?.toLocaleString('fr-FR') ?? '?';
    const advice = error.resource === 'columns' || error.resource === 'cells'
      ? 'Sélectionnez moins de blocs ou réduisez la population à exporter.'
      : 'Réduisez la population ou le périmètre de l’export.';
    return json(413, {
      code: 'EXPORT_LIMIT_EXCEEDED',
      error: `Export refusé : ${number(error.observed)} ${resource} pour une limite de ${
        number(error.limit)
      }. ${advice}`,
      resource: error.resource,
      limit: error.limit,
      observed: error.observed,
    });
  }
  if (error.kind === 'inconsistent') {
    return json(409, {
      code: 'EXPORT_INCOMPLETE',
      error: 'Export refuse : donnees incompletes ou incoherentes',
      resource: error.resource,
    });
  }
  return json(500, {
    code: 'EXPORT_READ_FAILED',
    error: 'Lecture des donnees d export impossible',
    resource: error.resource,
  });
}

/** Les compteurs bigint voyagent en texte : aucune perte de precision JSON/JavaScript. */
async function readSourceRevision(admin: SupabaseClient, cohortId: string): Promise<string> {
  const { data, error } = await admin.rpc('export_source_revision', { p_cohort_id: cohortId });
  if (error) throw new ExportCollectionError('read', 'source_revision');
  if (typeof data !== 'string' || !/^v1:[0-9a-f-]{36}:\d+:\d+:\d+:\d+$/.test(data)) {
    throw new ExportCollectionError('inconsistent', 'source_revision');
  }
  return data;
}

export function assertExportShapeWithinLimits(
  rowCount: number,
  columnCount: number,
  format: 'csv' | 'xlsx',
  extraCells = 0,
): void {
  const columnLimit = format === 'xlsx' ? EXPORT_LIMITS.xlsxColumns : EXPORT_LIMITS.csvColumns;
  if (columnCount > columnLimit) {
    throw new ExportCollectionError('limit', 'columns', columnLimit, columnCount);
  }
  const cells = (rowCount + 1) * columnCount + extraCells;
  if (cells > EXPORT_LIMITS.cells) {
    throw new ExportCollectionError('limit', 'cells', EXPORT_LIMITS.cells, cells);
  }
}

const sha256Hex = async (bytes: Uint8Array): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const FILENAME_SEGMENT_MAX = 48;

/**
 * Produit un segment portable (Windows/macOS/Linux) sans laisser un nom de base ou de cohorte
 * injecter des separateurs de chemin. Les accents sont translitteres pour garder des URLs
 * Storage previsibles, puis chaque segment est borne afin de limiter la longueur totale.
 */
export function exportFilenameSegment(value: unknown, fallback: string): string {
  const safe = typeof value === 'string'
    ? value
      .toLowerCase()
      .replace(/œ/g, 'oe')
      .replace(/æ/g, 'ae')
      .replace(/ß/g, 'ss')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, FILENAME_SEGMENT_MAX)
      .replace(/-+$/g, '')
    : '';
  return safe || fallback;
}

/**
 * Mappe les colonnes date/datetime/heure de la feuille principale pour l'ecriture de cellules
 * Excel natives (L48). Les deux modes rendent les champs patient et rencontre ; en mode
 * RENCONTRE, `encounter_date` est en plus une colonne de date meta.
 */
function temporalColumnsOf(
  fields: ReturnType<typeof mergeExportFields>,
  mode: 'encounter' | 'patient',
): Map<string, ExcelTemporalKind> {
  const map = new Map<string, ExcelTemporalKind>();
  for (const f of fields) {
    if (f.type === 'date') map.set(columnId(f), 'date');
    else if (f.type === 'datetime') map.set(columnId(f), 'datetime');
    else if (f.type === 'time') map.set(columnId(f), 'time');
  }
  if (mode === 'encounter') map.set('encounter_date', 'date');
  return map;
}

type WorkSheetCells = Record<string, unknown> & { '!ref'?: string };

/**
 * Pose le format d'affichage (cellule Excel native, type nombre) sur les colonnes de date :
 * `yyyy-mm-dd` pour les dates, `yyyy-mm-dd hh:mm:ss` pour les datetime (secondes fixes, UTC),
 * `hh:mm:ss` pour les heures seules (heure saisie, sans fuseau).
 * Sans ce format, un nombre de serie s'afficherait comme un entier illisible.
 */
function applyExcelDateFormats(
  sheet: WorkSheetCells,
  columns: readonly string[],
  temporalColumns: ReadonlyMap<string, ExcelTemporalKind>,
): void {
  const ref = sheet['!ref'];
  if (!ref) return;
  const range = XLSX.utils.decode_range(ref);
  for (const [column, kind] of temporalColumns) {
    const columnIndex = columns.indexOf(column);
    if (columnIndex < 0 || columnIndex > range.e.c) continue;
    const format = kind === 'datetime' ? 'yyyy-mm-dd hh:mm:ss' : kind === 'time' ? 'hh:mm:ss' : 'yyyy-mm-dd';
    for (let row = range.s.r + 1; row <= range.e.r; row++) {
      const cell = sheet[XLSX.utils.encode_cell({ r: row, c: columnIndex })] as
        | { t?: string; z?: string }
        | undefined;
      if (cell && cell.t === 'n') cell.z = format;
    }
  }
}

export function buildExportFilename(
  baseName: unknown,
  cohortName: unknown,
  mode: 'encounter' | 'patient',
  profile: 'analysis' | 'complete',
  generatedAt: string,
  format: 'csv' | 'xlsx',
): string {
  const timestamp = generatedAt.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  const readableTimestamp = timestamp
    ? `${timestamp[1]}_${timestamp[2]}-${timestamp[3]}-${timestamp[4]}Z`
    : 'date-inconnue';
  const readableMode = mode === 'patient' ? 'patients' : 'rencontres';
  // L45 : le profil est visible dans le nom du fichier, comme il l'est dans le journal.
  const readableProfile = profile === 'analysis' ? 'analyse' : 'complet';
  return [
    'meddata',
    exportFilenameSegment(baseName, 'base'),
    exportFilenameSegment(cohortName, 'cohorte'),
    readableMode,
    readableProfile,
    readableTimestamp,
  ].join('_') + `.${format}`;
}

export async function handleGenerateExport(req: Request, deps: GenerateExportDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST requis' });

  const auth = req.headers.get('Authorization');
  if (!auth) return json(401, { error: 'Authentification requise' });

  let asUser: SupabaseClient;
  let admin: SupabaseClient;
  try {
    ({ asUser, admin } = deps.buildClients(auth));
  } catch {
    return json(500, { error: 'Configuration serveur indisponible' });
  }

  const { data: who } = await asUser.auth.getUser();
  if (!who?.user) return json(401, { error: 'Session invalide' });

  let parsed;
  try {
    parsed = parseExportRequest(await readJsonObject(req));
  } catch (error) {
    return validationResponse(error);
  }
  const { cohortId, format, options } = parsed;

  const { data: initialCohort, error: cohortErr } = await admin
    .from('cohort')
    .select('id, base_id, name, cohort_type')
    .eq('id', cohortId)
    .maybeSingle();
  if (cohortErr || !initialCohort) return json(404, { error: 'Cohorte introuvable' });
  if (initialCohort.cohort_type !== 'snapshot') return json(409, { error: 'Seule une cohorte figee est exportable' });

  const { data: canExport, error: canExportErr } = await asUser.rpc('can_export_data', {
    p_base: initialCohort.base_id,
  });
  if (canExportErr || canExport !== true) return json(403, { error: 'Acces export refuse' });

  try {
    const sourceRevision = await readSourceRevision(admin, cohortId);
    // La premiere lecture sert uniquement a l'autorisation. Toutes les donnees restituees,
    // y compris les noms et la revision active, sont relues DANS la fenetre controlee.
    const { data: cohort, error: guardedCohortErr } = await admin
      .from('cohort')
      .select('id, base_id, name, cohort_type')
      .eq('id', cohortId)
      .maybeSingle();
    if (
      guardedCohortErr || !cohort || cohort.base_id !== initialCohort.base_id ||
      cohort.cohort_type !== 'snapshot' || sourceRevision.split(':')[1] !== cohort.base_id
    ) throw new ExportCollectionError('changed', 'source_revision');

    const { data: base, error: baseErr } = await admin
      .from('base')
      .select('name, current_template_version_id')
      .eq('id', cohort.base_id)
      .maybeSingle();
    if (baseErr || !base) return collectionFailureResponse(new ExportCollectionError('read', 'base'));

    interface CohortMemberRow {
      patient_id: string;
    }
    interface PatientRow {
      id: string;
      patient_code: string;
      template_version_id?: string;
      data?: Record<string, unknown>;
    }
    interface EncounterMemberRow {
      encounter_id: string;
    }
    interface EncounterRow {
      id: string;
      patient_id: string;
      template_version_id?: string;
      /** L66 : nullable SOUS GARDE — seule une occurrence de groupe peut ne pas etre datee. */
      encounter_date: string | null;
      encounter_type: string;
      /** L66/L70 : code du bloc repetable dont la ligne est une occurrence. `null` = rencontre. */
      group_section_key?: string | null;
      age_value?: unknown;
      age_unit?: string | null;
      data?: Record<string, unknown>;
    }
    interface TemplateFieldRow {
      id: string;
      template_version_id: string;
      field_key: string;
      label: string;
      description: string | null;
      scope: 'patient' | 'encounter';
      /** L54 : nullable. `null` = variable du TRONC COMMUN, toujours exportee. */
      section: string | null;
      /** UX-16 : rubrique commune de PRESENTATION ; jamais renseignee avec `section`. */
      common_group_id?: string | null;
      type: string;
      is_multiple?: boolean | null;
      unit: string | null;
      allowed_values: unknown[] | null;
      allowed_options: unknown[] | null;
      missing_reasons: string[] | null;
      /** Variable calculee (L35). Null = variable saisie. */
      formula?: string | null;
      /** E6 : portee par type de rencontre ; vide/null = tous les types. */
      encounter_types?: string[] | null;
      display_order: number;
    }
    /** E6 : une revision de definition et son rattachement a celle dont elle derive. */
    interface TemplateVersionRow {
      id: string;
      version_number: number;
      created_at: string;
      applied_at: string | null;
      derived_from_template_version_id: string | null;
    }
    /** E6 : une origine de valeur enregistree par le complement E3. */
    interface ProvenanceRow {
      id: string;
      record_kind: 'patient' | 'encounter';
      record_id: string;
      field_key: string;
      origin: string;
      captured_by: string | null;
      captured_at: string;
      definition_revision: string;
      operation_id: string | null;
    }
    interface TemplateSectionRow {
      id: string;
      template_version_id: string;
      section_key: string;
      label: string;
      /** L54 : nul = BLOC racine ; non nul = sous-section, dont le parent est le bloc. */
      parent_section_id: string | null;
      /** L66 : bloc REPETABLE. Toujours une racine (contrainte de la migration). */
      is_repeatable?: boolean | null;
    }

    /** UX-16 : rubrique commune, lue PAR VERSION comme les sections -- meme code, deux libelles. */
    interface TemplateCommonGroupRow {
      id: string;
      template_version_id: string;
      group_key: string;
      label: string;
    }

    const cm = await readAllPages<CohortMemberRow>({
      resource: 'patients',
      limit: EXPORT_LIMITS.patients,
      keyOf: (row) => row.patient_id,
      fetchPage: async (from, to) => {
        const result = await admin.from('cohort_member')
          .select('patient_id', { count: 'exact' })
          .eq('cohort_id', cohortId)
          .order('patient_id', { ascending: true })
          .range(from, to);
        return { data: result.data as CohortMemberRow[] | null, error: result.error, count: result.count };
      },
    });
    const patientIds = cm.map((row) => row.patient_id);

    const patientRows = await readInChunks<PatientRow>({
      values: patientIds,
      resource: 'patients',
      limit: EXPORT_LIMITS.patients,
      keyOf: (row) => row.id,
      fetchPage: async (chunk, from, to) => {
        const result = await admin.from('patient')
          .select('id, patient_code, template_version_id, data', { count: 'exact' })
          .in('id', chunk)
          .eq('base_id', cohort.base_id)
          .is('deleted_at', null)
          .order('id', { ascending: true })
          .range(from, to);
        return { data: result.data as PatientRow[] | null, error: result.error, count: result.count };
      },
    });
    const expectedPatientIds = new Set(patientIds);
    const foundPatientIds = new Set(patientRows.map((patient) => patient.id));
    if (
      foundPatientIds.size !== expectedPatientIds.size ||
      [...expectedPatientIds].some((id) => !foundPatientIds.has(id))
    ) {
      console.error('generate-export cohort patient scope mismatch');
      throw new ExportCollectionError('inconsistent', 'patients');
    }
    // La porte de l'export n'est plus le STATUT de validation (`curated`) mais la
    // COMPLETUDE des champs obligatoires : une fiche `draft` ou `complete` s'exporte des
    // lors qu'elle porte ses champs requis. La definition de « champ requis manquant »
    // reste celle de la base (`missing_required_fields`) : une seule regle pour la saisie
    // et pour l'export. Fail-closed : si la base ne peut pas repondre, l'export echoue --
    // il n'exporte jamais des fiches dont la completude n'a pas ete verifiee.
    interface IncompleteRow {
      record_kind: string;
      record_id: string;
    }
    const { data: incompleteData, error: incompleteErr } = await admin
      .rpc('export_incomplete_records', { p_cohort_id: cohortId });
    if (incompleteErr) throw new ExportCollectionError('read', 'completeness');
    if (!Array.isArray(incompleteData)) throw new ExportCollectionError('inconsistent', 'completeness');
    const incompletePatientIds = new Set<string>();
    const incompleteEncounterIds = new Set<string>();
    for (const row of incompleteData as IncompleteRow[]) {
      if (typeof row?.record_id !== 'string' || !row.record_id) {
        throw new ExportCollectionError('inconsistent', 'completeness');
      }
      if (row.record_kind === 'patient') incompletePatientIds.add(row.record_id);
      else if (row.record_kind === 'encounter') incompleteEncounterIds.add(row.record_id);
      else throw new ExportCollectionError('inconsistent', 'completeness');
    }

    // Le code d'un patient ecarte reste connu, pour rattacher les rencontres lues plus bas.
    const idToCode = new Map(patientRows.map((patient) => [patient.id, patient.patient_code]));
    const keptPatientRows = patientRows.filter((patient) => !incompletePatientIds.has(patient.id));
    const excludedPatientCount = patientRows.length - keptPatientRows.length;
    const patients = keptPatientRows.map((patient) => ({
      code: patient.patient_code,
      templateVersionId: patient.template_version_id,
      data: patient.data ?? {},
    }));

    const encMap = new Map<string, EncounterRow>();
    if (options.scope === 'matching' || options.scope === 'both') {
      const encounterMembers = await readAllPages<EncounterMemberRow>({
        resource: 'encounters',
        limit: EXPORT_LIMITS.encounters,
        keyOf: (row) => row.encounter_id,
        fetchPage: async (from, to) => {
          const result = await admin.from('cohort_encounter_member')
            .select('encounter_id', { count: 'exact' })
            .eq('cohort_id', cohortId)
            .order('encounter_id', { ascending: true })
            .range(from, to);
          return { data: result.data as EncounterMemberRow[] | null, error: result.error, count: result.count };
        },
      });
      const encounterIds = encounterMembers.map((row) => row.encounter_id);
      const matchingRows = await readInChunks<EncounterRow>({
        values: encounterIds,
        resource: 'encounters',
        limit: EXPORT_LIMITS.encounters,
        keyOf: (row) => row.id,
        fetchPage: async (chunk, from, to) => {
          const result = await admin.from('encounter')
            .select(
              'id, patient_id, template_version_id, encounter_date, encounter_type, group_section_key, age_value, age_unit, data, patient!inner(base_id)',
              { count: 'exact' },
            )
            .in('id', chunk)
            .eq('patient.base_id', cohort.base_id)
            .is('deleted_at', null)
            .order('id', { ascending: true })
            .range(from, to);
          return { data: result.data as EncounterRow[] | null, error: result.error, count: result.count };
        },
      });
      const expectedEncounterIds = new Set(encounterIds);
      const foundEncounterIds = new Set(matchingRows.map((encounter) => encounter.id));
      if (
        foundEncounterIds.size !== expectedEncounterIds.size ||
        [...expectedEncounterIds].some((id) => !foundEncounterIds.has(id))
      ) {
        console.error('generate-export cohort encounter scope mismatch');
        throw new ExportCollectionError('inconsistent', 'encounters');
      }
      for (const encounter of matchingRows) encMap.set(encounter.id, encounter);
    }

    if ((options.scope === 'all' || options.scope === 'both') && patientIds.length) {
      const allRows = await readInChunks<EncounterRow>({
        values: patientIds,
        resource: 'encounters',
        limit: EXPORT_LIMITS.encounters,
        keyOf: (row) => row.id,
        fetchPage: async (chunk, from, to) => {
          const result = await admin.from('encounter')
            .select(
              'id, patient_id, template_version_id, encounter_date, encounter_type, group_section_key, age_value, age_unit, data, patient!inner(base_id)',
              { count: 'exact' },
            )
            .in('patient_id', chunk)
            .eq('patient.base_id', cohort.base_id)
            .is('deleted_at', null)
            .order('id', { ascending: true })
            .range(from, to);
          return { data: result.data as EncounterRow[] | null, error: result.error, count: result.count };
        },
      });
      for (const encounter of allRows) {
        encMap.set(encounter.id, encounter);
        if (encMap.size > EXPORT_LIMITS.encounters) {
          throw new ExportCollectionError(
            'limit',
            'encounters',
            EXPORT_LIMITS.encounters,
            encMap.size,
          );
        }
      }
    }

    // Les rencontres incompletes sont ecartees APRES le controle de presence stricte : un
    // export peut etre partiel PAR DECISION (exclusions comptees), jamais PAR ACCIDENT
    // (lecture en echec, mutation concurrente) -- ce dernier cas reste un refus.
    let excludedEncounterCount = 0;
    for (const id of [...encMap.keys()]) {
      if (incompleteEncounterIds.has(id)) {
        encMap.delete(id);
        excludedEncounterCount += 1;
      }
    }

    // Une cohorte de rencontres peut contenir une rencontre dont le patient
    // n'appartient pas a cohort_member. Son code est charge par lots, dans la meme base, et toute
    // absence est traitee fail-closed.
    const missingParentIds = [
      ...new Set([...encMap.values()].map((encounter) => encounter.patient_id).filter((id) => !idToCode.has(id))),
    ];
    const parentRows = await readInChunks<Pick<PatientRow, 'id' | 'patient_code'>>({
      values: missingParentIds,
      resource: 'encounter_parents',
      limit: EXPORT_LIMITS.encounters,
      keyOf: (row) => row.id,
      fetchPage: async (chunk, from, to) => {
        const result = await admin.from('patient')
          .select('id, patient_code', { count: 'exact' })
          .in('id', chunk)
          .eq('base_id', cohort.base_id)
          .is('deleted_at', null)
          .order('id', { ascending: true })
          .range(from, to);
        return {
          data: result.data as Array<Pick<PatientRow, 'id' | 'patient_code'>> | null,
          error: result.error,
          count: result.count,
        };
      },
    });
    for (const parent of parentRows) idToCode.set(parent.id, parent.patient_code);
    if (missingParentIds.some((id) => !idToCode.has(id))) {
      console.error('generate-export encounter parent scope mismatch');
      throw new ExportCollectionError('inconsistent', 'encounter_parents');
    }

    const encounters = [...encMap.values()]
      // Les deux modes rendent les donnees permanentes du patient sur chaque ligne : les
      // rencontres d'un patient ecarte n'auraient que des cases patient vides, prises a tort
      // pour des valeurs manquantes, et produiraient des `patient_code` orphelins dans les
      // feuilles annexes. Elles suivent donc leur patient, dans les deux modes.
      .filter((encounter) => !incompletePatientIds.has(encounter.patient_id))
      .map((encounter) => ({
        id: encounter.id,
        patientCode: idToCode.get(encounter.patient_id) ?? '',
        encounterDate: encounter.encounter_date,
        encounterType: encounter.encounter_type,
        // L70 : le discriminant de groupe traverse le handler INTACT. C'est lui, et non
        // `encounter_type`, qui separe une lesion d'une intervention dans le fichier.
        groupSectionKey: encounter.group_section_key ?? null,
        templateVersionId: encounter.template_version_id,
        ageValue: encounter.age_value,
        ageUnit: encounter.age_unit,
        data: encounter.data ?? {},
      }));

    const templateVersions = referencedTemplateVersions(patients, encounters);
    if (!templateVersions.length) return json(409, { error: 'Aucune version de gabarit referencee' });
    // E6 : la revision ACTIVE entre dans le dictionnaire meme si aucune fiche ne la porte
    // encore. Sans elle, une variable ajoutee et pas encore renseignee serait tout simplement
    // absente du fichier — l'export dirait alors qu'elle n'existe pas, et non qu'elle est vide.
    const activeRevision = base.current_template_version_id ?? null;
    const definitionVersions = [...new Set([...templateVersions, ...(activeRevision ? [activeRevision] : [])])]
      .sort();
    const rawFields = await readInChunks<TemplateFieldRow>({
      values: definitionVersions,
      resource: 'dictionary_fields',
      limit: EXPORT_LIMITS.dictionaryFields,
      keyOf: (row) => row.id,
      fetchPage: async (chunk, from, to) => {
        const result = await admin.from('template_field')
          .select(
            'id, template_version_id, field_key, label, description, scope, section, common_group_id, type, is_multiple, unit, allowed_values, allowed_options, missing_reasons, formula, encounter_types, display_order',
            { count: 'exact' },
          )
          .in('template_version_id', chunk)
          .order('template_version_id', { ascending: true })
          .order('scope', { ascending: true })
          .order('field_key', { ascending: true })
          .order('display_order', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to);
        return { data: result.data as TemplateFieldRow[] | null, error: result.error, count: result.count };
      },
    });
    // L31 : le dictionnaire doit nommer une section personnalisee, pas seulement la coder.
    // Les sections sont lues PAR VERSION, comme les champs : deux versions peuvent donner
    // deux libelles au meme code, et c'est celui de la version de la fiche qui fait foi.
    const rawSections = await readInChunks<TemplateSectionRow>({
      values: definitionVersions,
      resource: 'dictionary_sections',
      limit: EXPORT_LIMITS.dictionarySections,
      keyOf: (row) => row.id,
      fetchPage: async (chunk, from, to) => {
        const result = await admin.from('template_section')
          .select('id, template_version_id, section_key, label, parent_section_id, is_repeatable', {
            count: 'exact',
          })
          .in('template_version_id', chunk)
          .order('template_version_id', { ascending: true })
          .order('display_order', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to);
        return { data: result.data as TemplateSectionRow[] | null, error: result.error, count: result.count };
      },
    });
    // L53 : la section est lue AVEC son parent, pour porter les DEUX niveaux dans le contrat.
    // `section_key` est unique par version et le parent vit dans la meme version : une entree
    // par `version + code` suffit, et l'id du parent se retraduit en code par `keyById`.
    const sectionByVersionKey = new Map(
      rawSections.map((s) => [`${s.template_version_id} ${s.section_key}`, s]),
    );
    const keyById = new Map(rawSections.map((s) => [s.id, s.section_key]));
    // UX-16 : les rubriques communes suivent le meme chemin que les sections -- lues par
    // version, jamais deduites d'un libelle. La limite des sections est reutilisee telle
    // quelle : une version porte quelques rubriques la ou elle porte deja des dizaines de
    // sections, donc le plafond existant est deja large pour elles.
    const rawCommonGroups = await readInChunks<TemplateCommonGroupRow>({
      values: definitionVersions,
      resource: 'dictionary_common_groups',
      limit: EXPORT_LIMITS.dictionarySections,
      keyOf: (row) => row.id,
      fetchPage: async (chunk, from, to) => {
        const result = await admin.from('template_common_group')
          .select('id, template_version_id, group_key, label', { count: 'exact' })
          .in('template_version_id', chunk)
          .order('template_version_id', { ascending: true })
          .order('display_order', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to);
        return { data: result.data as TemplateCommonGroupRow[] | null, error: result.error, count: result.count };
      },
    });
    const commonGroupById = new Map(rawCommonGroups.map((g) => [g.id, g]));
    // Roles observes, toutes versions confondues. Une cle racine ici et feuille la est
    // ambigue : elle apparait dans les DEUX ensembles, et `findProjectionProblem` la refuse.
    const blockRoles = {
      roots: new Set(rawSections.filter((s) => !s.parent_section_id).map((s) => s.section_key)),
      leaves: new Set(rawSections.filter((s) => s.parent_section_id).map((s) => s.section_key)),
    };

    /**
     * Feuille et bloc racine d'une variable, DANS SA VERSION. Une section introuvable est un
     * rattachement ancien non resolu : la variable garde son code de section, n'a pas de bloc,
     * et reste donc exportee dans toutes les projections — le filet de L31 est preserve.
     */
    const levelsOf = (f: TemplateFieldRow) => {
      const own = f.section === null ? undefined : sectionByVersionKey.get(`${f.template_version_id} ${f.section}`);
      if (!own) {
        return {
          sectionLabel: null,
          blockKey: null,
          blockLabel: null,
          blockIsRepeatable: false,
          groupKey: null,
          groupLabel: null,
        };
      }
      const parentKey = own.parent_section_id ? keyById.get(own.parent_section_id) ?? null : null;
      const parent = parentKey ? sectionByVersionKey.get(`${f.template_version_id} ${parentKey}`) : undefined;
      // L72d : le GROUPE est la section repetable de la variable — elle-meme, racine (L70) ou
      // sous-section (L72a). Un groupe n'a pas de sous-section (§12) : le parent n'est donc
      // normalement jamais repetable, mais on le LIT plutot que de le supposer, comme L70.
      const group = own.is_repeatable ? own : parent?.is_repeatable ? parent : null;
      return {
        sectionLabel: own.label,
        // L53 : le bloc de PROJECTION reste la racine, meme quand la variable vit dans un groupe
        // enfant — selectionner `a` doit rendre aussi le comptage de son groupe.
        blockKey: parentKey ?? own.section_key,
        blockLabel: parentKey ? parent?.label ?? null : own.label,
        blockIsRepeatable: group !== null,
        groupKey: group?.section_key ?? null,
        groupLabel: group?.label ?? null,
      };
    };

    const versionedFields: ExportField[] = rawFields.map((f) => {
      const levels = levelsOf(f);
      return {
        fieldKey: f.field_key,
        label: f.label,
        description: f.description,
        scope: f.scope,
        section: f.section,
        sectionLabel: levels.sectionLabel,
        // L53 : bloc RACINE. Egal a `section` sur une base plate, donc la compatibilite
        // descendante est acquise par construction ; nul au tronc commun.
        blockKey: levels.blockKey,
        blockLabel: levels.blockLabel,
        // L70 : dit a l'export qu'une ligne par patient ne peut pas agreger ce groupe.
        blockIsRepeatable: levels.blockIsRepeatable,
        // L72d : le groupe, distinct du bloc de projection. C'est lui qui nomme `nb__<groupe>`.
        groupKey: levels.groupKey,
        groupLabel: levels.groupLabel,
        // UX-16 : rubrique de PRESENTATION, a cote du bloc et jamais a sa place. Une variable
        // de bloc n'en a pas ; une rubrique introuvable laisse la variable commune telle
        // quelle, exportee comme avant.
        commonGroup: commonGroupById.get(f.common_group_id ?? '')?.group_key ?? null,
        commonGroupLabel: commonGroupById.get(f.common_group_id ?? '')?.label ?? null,
        type: f.type,
        isMultiple: Boolean(f.is_multiple),
        // E6 : la seule non-applicabilite STRUCTURELLE que le fichier sait calculer.
        encounterTypes: f.encounter_types ?? null,
        unit: f.unit,
        allowedValues: f.allowed_values,
        allowedOptions: f.allowed_options,
        missingReasons: f.missing_reasons,
        // L35 : la formule voyage avec SA version, et c'est `mergeExportFields` qui la
        // rattache a la bonne fiche. Rien n'est lu dans `data` sous cette cle.
        formula: f.formula ?? null,
        displayOrder: f.display_order,
        templateVersionIds: [f.template_version_id],
      };
    });

    // E6 : la LIGNEE des revisions, de l'active vers la plus ancienne, par
    // `derived_from_template_version_id` (E2). Elle sert a deux choses : retrouver la valeur
    // qu'un complement a ecrite sur une fiche restee sous une revision ancienne, et dire depuis
    // quelle revision une variable existe. La marche est bornee : une chaine plus longue que la
    // limite est une boucle, pas un historique.
    const readRevisions = (values: string[]) =>
      readInChunks<TemplateVersionRow>({
        values,
        resource: 'definition_revisions',
        limit: EXPORT_LIMITS.definitionRevisions,
        keyOf: (row) => row.id,
        fetchPage: async (chunk, from, to) => {
          const result = await admin.from('template_version')
            .select('id, version_number, created_at, applied_at, derived_from_template_version_id', {
              count: 'exact',
            })
            .in('id', chunk)
            .order('id', { ascending: true })
            .range(from, to);
          return { data: result.data as TemplateVersionRow[] | null, error: result.error, count: result.count };
        },
      });
    const revisionRows = await readRevisions(definitionVersions);
    const revisionById = new Map(revisionRows.map((row) => [row.id, row]));
    const revisionLineage: string[] = [];
    {
      // Les revisions INTERMEDIAIRES (ni portees par une fiche, ni active) ne sont pas dans
      // `definitionVersions` : sans les lire ici, la marche s'arretait a la premiere d'entre
      // elles, et une fiche de V1 sous une active V5 paraissait etrangere a la lignee. Seule la
      // revision est lue, pas son dictionnaire : le fichier garde exactement ses colonnes.
      const walked = new Set<string>();
      let cursor = activeRevision;
      while (cursor && !walked.has(cursor) && revisionLineage.length < EXPORT_LIMITS.definitionRevisions) {
        if (!revisionById.has(cursor)) {
          for (const row of await readRevisions([cursor])) revisionById.set(row.id, row);
        }
        walked.add(cursor);
        revisionLineage.push(cursor);
        cursor = revisionById.get(cursor)?.derived_from_template_version_id ?? null;
      }
    }
    const recordRevisions = [...new Set([...templateVersions, ...(activeRevision ? [activeRevision] : [])])];
    // Une cohorte qui ne melange qu'une seule revision garde EXACTEMENT le fichier d'avant le
    // lot : ni colonne d'etat, ni colonnes de revision au dictionnaire.
    const mixedRevisions = recordRevisions.length > 1;

    // L53 : `allFields` est le dictionnaire COMPLET — il sert aux validations et aux operandes
    // de formule. `fields`, plus bas, est le jeu RESTITUE : colonnes, dictionnaire, Modalites,
    // feuilles multivaluees, limites et garde anti-identite.
    // L46 : deux variables vivantes d'une meme version dont les cles ne different que par la
    // casse recoivent des colonnes distinctes (`disambiguateAnalyticIds`).
    const allFields = disambiguateAnalyticIds(mergeExportFields(versionedFields));

    // L46 : deux cles de champ distinctes ne doivent jamais se normaliser vers le meme
    // identifiant analytique, sinon le fichier porterait deux variables indiscernables. Ce qui
    // reste ici est un renommage de casse d'une version a l'autre : refus explicite et lisible.
    try {
      assertNoAnalyticIdCollisions(allFields);
    } catch (collision) {
      if (!(collision instanceof AnalyticIdCollisionError)) throw collision;
      return json(409, {
        code: 'EXPORT_ANALYTIC_ID_COLLISION',
        error: `Export refuse : les codes de variable ${
          collision.fields.map((key) => `« ${key} »`).join(' et ')
        } ne different que par la casse d'une version a l'autre. Donnez-leur le meme code ou deux codes clairement distincts.`,
        fields: collision.fields,
      });
    }

    // L53 : la projection est refusee AVANT toute generation. Une cle inconnue de toutes les
    // versions, ou qui designe une sous-section dans l'une d'elles, ne peut pas produire un
    // fichier honnete : mieux vaut un refus explicite qu'un fichier silencieusement vide.
    const projection = options.sectionProjection;
    if (projection.mode === 'selected') {
      const problem = findProjectionProblem(projection.blockKeys ?? [], blockRoles);
      if (problem?.kind === 'unknown_block') {
        return json(400, {
          code: 'EXPORT_PROJECTION_UNKNOWN_BLOCK',
          error: 'Projection refusee : bloc inconnu des versions de la cohorte',
          blocks: problem.keys,
        });
      }
      if (problem?.kind === 'not_a_block') {
        return json(400, {
          code: 'EXPORT_PROJECTION_NOT_A_BLOCK',
          error: 'Projection refusee : cette cle designe une sous-section, pas un bloc',
          blocks: problem.keys,
        });
      }
    }

    // L53 : le bloc ne devient une information du fichier que si une projection est demandee ou
    // qu'une sous-section existe. C'est exactement la ou l'ambiguite compte — et donc la seule
    // ou on la refuse : une base historique plate SANS projection garde son contrat d'export,
    // meme si une variable a change de section au fil des versions.
    const blockColumns = projection.mode === 'selected' || hasSubsectionFields(allFields);
    if (blockColumns) {
      // Sur la liste NON FUSIONNEE : c'est la seule ou les versions parlent encore chacune
      // pour elle. `mergeExportFields` retiendrait la premiere section rencontree.
      // E6 : le controle porte sur les versions qui PORTENT des fiches. La revision active,
      // lue depuis ce lot pour documenter les ajouts non encore renseignes, ne doit pas faire
      // echouer un export qui passait avant : elle n embarque aucune ligne a rendre ambigue.
      const recordVersionSet = new Set(templateVersions);
      const ambiguous = findAmbiguousBlockFields(
        versionedFields.filter((f) => (f.templateVersionIds ?? []).some((id) => recordVersionSet.has(id))),
      );
      if (ambiguous.length > 0) {
        return json(409, {
          code: 'EXPORT_BLOCK_AMBIGUOUS',
          error: 'Export refuse : une variable est rattachee a des blocs differents selon les versions',
          fields: ambiguous,
        });
      }
    }

    // Le point UNIQUE de restitution, juste apres la fusion.
    // Les variables identifiantes n'en font jamais partie. Elles sont reperees sur la liste NON
    // FUSIONNEE : renommer une variable dans une version recente ne la rend pas exportable.
    const identityKeys = new Set(versionedFields.filter(isIdentityField).map((f) => `${f.scope}:${f.fieldKey}`));
    const isExcluded = (f: ExportField) => identityKeys.has(`${f.scope}:${f.fieldKey}`);
    const projectedFields = projectFields(allFields, projection);
    const identityFields = allFields.filter(isExcluded);
    const excludedIdentityFields = projectedFields.filter(isExcluded).map((f) => f.fieldKey);
    const fields = projectedFields.filter((f) => !isExcluded(f));

    const stateColumns = mixedRevisions ? stateColumnsFor(fields, recordRevisions) : new Set<string>();
    const revisionContext = makeRevisionContext(revisionLineage, stateColumns);

    const multivalueFields = fields.filter((f) => isMultivalueField(f));
    // En mode RENCONTRE, chaque portee lit ses propres fiches, comme `buildEncounterExport`.
    const multivalueParts = options.mode === 'patient' ? [extractMultivalueCodes(fields, patients)] : [
      extractMultivalueCodes(fields.filter((f) => f.scope === 'patient'), patients),
      extractMultivalueCodes(fields.filter((f) => f.scope !== 'patient'), encounters),
    ];
    const indicatorsByField = new Map(multivalueParts.flatMap((part) => [...part.indicatorsByField]));
    const omittedFieldKeys = new Set(multivalueParts.flatMap((part) => [...part.omittedFieldKeys]));

    // L47 : le profil Analyse exprime chaque modalite par une indicatrice. Au-dela du seuil de
    // cardinalite, des colonnes seraient DROPPEES silencieusement : l'export echoue donc
    // explicitement, jamais de fichier tronque sans le signaler. Le profil `complete` conserve
    // les codes concatenes, exhaustivement, il n'a pas ce seuil a faire respecter ici.
    if (options.profile === 'analysis') {
      const renderedMultiselectKeys = new Set(
        fields
          .filter((f) => f.type === 'multiselect')
          .map((f) => f.fieldKey),
      );
      const refused = [...omittedFieldKeys].filter((key) => renderedMultiselectKeys.has(key));
      if (refused.length > 0) {
        return json(413, {
          code: 'EXPORT_INDICATOR_CARDINALITY',
          error: `Export Analyse refuse : une variable multiselect depasse ${MAX_INDICATOR_CODES} modalites`,
          limit: MAX_INDICATOR_CODES,
          fields: refused,
        });
      }
    }

    // L53 : les colonnes viennent du jeu PROJETE, les operandes de formule du jeu complet. Une
    // formule projetee reste donc juste meme quand ses operandes vivent hors de la projection,
    // sans que leurs colonnes soient restituees.
    const main = options.mode === 'patient'
      ? buildPatientExport(patients, encounters, fields, options.rule, options.profile, allFields, revisionContext)
      : buildEncounterExport(encounters, fields, options.profile, allFields, revisionContext, patients);
    // L49 : le dictionnaire suit le profil — reduit a l'interpretation en Analyse, detaille en Complet.
    const dict = buildDictionary(fields, {
      indicatorsByField,
      // Codage assiste : le dictionnaire documente exactement les colonnes de provenance que la
      // feuille principale porte, ni plus ni moins.
      codingFields: new Set(
        fields.filter((f) => main.columns.includes(codingColumnId(f, 'status'))).map((f) => columnId(f)),
      ),
      omittedFieldKeys,
      profile: options.profile,
      blockColumns,
      // UX-16 : deux colonnes de plus SEULEMENT si une version exportee declare des rubriques.
      // Sans rubrique, le classeur garde exactement la structure d'avant le lot.
      commonGroupColumns: hasCommonGroupFields(allFields),
      // L70 : SEULE la ligne par patient porte des colonnes de comptage ; en une ligne par
      // occurrence, les variables du bloc sont la, et il n'y a rien a compter. Le jeu PROJETE
      // est le meme que celui des colonnes : la projection par bloc se combine sans rien de plus.
      repeatableCountBlocks: options.mode === 'patient' ? repeatableBlocksOf(mergeExportFields(fields)) : [],
      // E6 : depuis quelle revision la variable existe, si le formulaire courant la porte
      // encore, et quelle colonne dit l'etat de ses cases.
      revisions: mixedRevisions && activeRevision
        ? {
          activeRevision,
          lineage: revisionLineage,
          labels: Object.fromEntries(
            revisionRows.map((
              row,
            ) => [row.id, { versionNumber: row.version_number, at: row.applied_at ?? row.created_at }]),
          ),
          stateColumns,
        }
        : undefined,
    });
    // L46 : la feuille Modalites accompagne l'Export Analyse (XLSX). Le CSV ne tient qu'une
    // feuille : la colonne principale porte deja le code stable et le libelle reste une fois
    // dans Modalites au format classeur.
    const modalities = options.profile === 'analysis' ? buildModalities(fields) : null;

    const multivalueTables: { name: string; table: ExportTable }[] = [];
    for (const f of multivalueFields) {
      // L47 : le profil Analyse exprime un multiselect par ses indicatrices dans `Export` ; il
      // ne porte pas de feuille relationnelle pour ces champs (les terminologies restent intactes).
      if (options.profile === 'analysis' && f.type === 'multiselect') continue;
      const table = buildMultivalueTable(f, patients, encounters);
      const safeTable = neutralizeExportTable(table);
      const sheetName = exportFilenameSegment(f.label, f.fieldKey).slice(0, 31) || f.fieldKey.slice(0, 31);
      multivalueTables.push({ name: sheetName, table: safeTable });
    }

    // E6 : les origines de valeur des fiches exportees. La table n'a de ligne que pour une
    // valeur AJOUTEE ou CORRIGEE apres coup : une saisie initiale n'en produit pas, et la
    // feuille reste donc proportionnelle aux complements, pas au produit fiches x variables.
    // Aucun identifiant de compte ne sort : `captured_by` est resolu en nom d'acteur, comme
    // le fait deja le journal d'activite.
    const provenanceRecordIds = options.mode === 'patient'
      ? patientRows.map((row) => row.id)
      : encounters.map((encounter) => encounter.id);
    const provenanceKind = options.mode === 'patient' ? 'patient' : 'encounter';
    const rawProvenance = provenanceRecordIds.length === 0 ? [] : await readInChunks<ProvenanceRow>({
      values: provenanceRecordIds,
      resource: 'provenance',
      limit: EXPORT_LIMITS.provenanceEntries,
      keyOf: (row) => row.id,
      fetchPage: async (chunk, from, to) => {
        const result = await admin.from('record_field_provenance')
          .select(
            'id, record_kind, record_id, field_key, origin, captured_by, captured_at, definition_revision, operation_id',
            { count: 'exact' },
          )
          .eq('record_kind', provenanceKind)
          .in('record_id', chunk)
          .order('captured_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to);
        return { data: result.data as ProvenanceRow[] | null, error: result.error, count: result.count };
      },
    });
    const actorIds = [
      ...new Set(rawProvenance.map((row) => row.captured_by).filter((id): id is string => Boolean(id))),
    ];
    const actorRows = actorIds.length === 0 ? [] : await readInChunks<{ id: string; full_name: string | null }>({
      values: actorIds,
      resource: 'provenance_actors',
      limit: EXPORT_LIMITS.provenanceEntries,
      keyOf: (row) => row.id,
      fetchPage: async (chunk, from, to) => {
        const result = await admin.from('profiles')
          .select('id, full_name', { count: 'exact' })
          .in('id', chunk)
          .order('id', { ascending: true })
          .range(from, to);
        return {
          data: result.data as { id: string; full_name: string | null }[] | null,
          error: result.error,
          count: result.count,
        };
      },
    });
    const actorNameById = new Map(actorRows.map((row) => [row.id, row.full_name ?? '']));
    const patientCodeById = new Map(patientRows.map((row) => [row.id, row.patient_code]));
    const encounterPatientCodeById = new Map(
      encounters.map((encounter) => [encounter.id, encounter.patientCode]),
    );
    const fieldByKey = new Map(fields.map((field) => [field.fieldKey, field]));
    const provenanceEntries: ProvenanceEntry[] = rawProvenance
      // Une origine dont la variable n'est pas restituee (projection, profil) n'a rien a
      // expliquer dans CE fichier : elle resterait une fuite de structure sans colonne en face.
      .filter((row) => fieldByKey.has(row.field_key))
      .map((row) => ({
        patientCode: provenanceKind === 'patient'
          ? patientCodeById.get(row.record_id) ?? ''
          : encounterPatientCodeById.get(row.record_id) ?? '',
        encounterId: provenanceKind === 'encounter' ? row.record_id : '',
        scope: fieldByKey.get(row.field_key)!.scope,
        fieldKey: row.field_key,
        columnKey: fieldByKey.get(row.field_key)!.columnKey ?? null,
        origin: row.origin,
        capturedBy: row.captured_by ? actorNameById.get(row.captured_by) ?? '' : '',
        capturedAt: row.captured_at,
        definitionRevision: revisionById.get(row.definition_revision)?.version_number ?? '',
        operationId: row.operation_id ?? '',
      }));
    const provenance = provenanceEntries.length > 0 ? buildProvenance(provenanceEntries) : null;
    const provenanceCells = format === 'xlsx' && provenance
      ? (provenance.rows.length + 1) * provenance.columns.length
      : 0;

    const dictionaryCells = format === 'xlsx' ? (dict.rows.length + 1) * dict.columns.length : 0;
    const modalitiesCells = format === 'xlsx' && modalities
      ? (modalities.rows.length + 1) * modalities.columns.length
      : 0;
    // L49 : la feuille `Métadonnées` (profil Analyse, classeur) rend le fichier autonome :
    // profil, date, base, cohorte, mode, regle de selection, versions, nombre de lignes,
    // exclusions. Elle quitte le dictionnaire, qui n'en a plus besoin pour etre lisible.
    const generatedAt = deps.nowIso();
    const metadata = options.profile === 'analysis'
      ? buildMetadata({
        profile: options.profile,
        generatedAt,
        baseName: base.name,
        cohortName: cohort.name,
        mode: options.mode,
        selectionRule: options.rule,
        templateVersions,
        rowCount: main.rows.length,
        excludedPatientCount,
        excludedEncounterCount,
        sectionProjection: projection,
        excludedIdentityFields,
        definitionRevisions: mixedRevisions
          ? {
            activeVersionNumber: activeRevision ? revisionById.get(activeRevision)?.version_number ?? 0 : 0,
            versionNumbers: [
              ...new Set(
                recordRevisions.map((id) => revisionById.get(id)?.version_number).filter((
                  n,
                ): n is number => typeof n === 'number'),
              ),
            ].sort((a, b) => a - b),
          }
          : null,
      })
      : null;
    const metadataCells = format === 'xlsx' && metadata ? (metadata.rows.length + 1) * metadata.columns.length : 0;
    const multivalueCells = format === 'xlsx'
      ? multivalueTables.reduce((acc, m) => acc + (m.table.rows.length + 1) * m.table.columns.length, 0)
      : 0;
    assertExportShapeWithinLimits(
      main.rows.length,
      main.columns.length,
      format,
      dictionaryCells + modalitiesCells + multivalueCells + metadataCells + provenanceCells,
    );
    assertNoIdentity(main.columns, identityFields);
    for (const m of multivalueTables) assertNoIdentity(m.table.columns, identityFields);

    let bytes: Uint8Array;
    let contentType: string;
    if (format === 'xlsx') {
      const generationStartedAt = performance.now();
      // L48 : les colonnes date/datetime deviennent des cellules Excel NATIVES (nombre de serie
      // plus format d'affichage). Le CSV, plus haut, garde l'ISO. Les dates invalides restent
      // texte, jamais masquees par un zero.
      const temporalColumns = temporalColumnsOf(fields, options.mode);
      const safeMain = neutralizeExportTable(withExcelDateSerials(main, temporalColumns));
      const safeDict = neutralizeExportTable(dict);
      const safeModalities = modalities ? neutralizeExportTable(modalities) : null;
      const safeMetadata = metadata ? neutralizeExportTable(metadata) : null;
      const safeProvenance = provenance ? neutralizeExportTable(provenance) : null;
      assertXlsxExportWithinLimits([
        safeMain,
        safeDict,
        ...(safeModalities ? [safeModalities] : []),
        ...(safeMetadata ? [safeMetadata] : []),
        ...(safeProvenance ? [safeProvenance] : []),
        ...multivalueTables.map((m) => m.table),
      ]);
      const wb = XLSX.utils.book_new();
      const mainSheet = XLSX.utils.json_to_sheet(safeMain.rows, { header: safeMain.columns });
      applyExcelDateFormats(mainSheet, safeMain.columns, temporalColumns);
      // L49 : en Analyse, la feuille principale se nomme `Données` (elle est l'objet du
      // classeur) ; en Complet, le nom historique `Export` est conserve.
      const mainSheetName = options.profile === 'analysis' ? 'Données' : 'Export';
      XLSX.utils.book_append_sheet(wb, mainSheet, mainSheetName);
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(safeDict.rows, { header: safeDict.columns }),
        'Dictionnaire',
      );
      if (safeModalities) {
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(safeModalities.rows, { header: safeModalities.columns }),
          'Modalités',
        );
      }
      if (safeMetadata) {
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(safeMetadata.rows, { header: safeMetadata.columns }),
          'Métadonnées',
        );
      }
      if (safeProvenance) {
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(safeProvenance.rows, { header: safeProvenance.columns }),
          'Provenance',
        );
      }
      for (const m of multivalueTables) {
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(m.table.rows, { header: m.table.columns }),
          m.name,
        );
      }
      // cellStyles : les formats de date natifs (cellule `z`) sont ecrits dans le classeur ;
      // sinon SheetJS les jetterait et le nombre de serie s'afficherait sans format lisible.
      bytes = new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true }));
      assertXlsxGenerationTime(generationStartedAt);
      assertXlsxOutputSize(bytes);
      contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    } else {
      bytes = new TextEncoder().encode(toCsv(main, options.csvDialect ?? 'standard'));
      contentType = 'text/csv;charset=utf-8';
    }

    const fileHash = await sha256Hex(bytes);
    // Un compte exact ne detecte ni UPDATE ni remplacement a cardinalite constante.
    // Les compteurs avancent dans la transaction des sources : egalite = aucune
    // mutation validee entre les lectures. Apres ce point, seuls les octets figes sont utilises.
    if (await readSourceRevision(admin, cohortId) !== sourceRevision) {
      throw new ExportCollectionError('changed', 'source_revision');
    }
    const filename = buildExportFilename(base.name, cohort.name, options.mode, options.profile, generatedAt, format);
    // Le chemin Storage reste pseudonymise : le nom metier n'est conserve que dans le journal
    // autorise et transmis comme Content-Disposition au moment de la lecture signee.
    const path = `${cohort.base_id}/${cohortId}/${deps.now()}-${deps.newId()}.${format}`;
    const { error: uploadErr } = await admin.storage.from(EXPORTS_BUCKET).upload(
      path,
      new Blob([Uint8Array.from(bytes).buffer], { type: contentType }),
      {
        contentType,
        upsert: false,
      },
    );
    if (uploadErr) return json(500, { error: 'Ecriture de l export impossible' });

    const { data: inserted, error: insertErr } = await admin
      .from('export_log')
      .insert({
        cohort_id: cohortId,
        base_id: cohort.base_id,
        cohort_name: cohort.name,
        exported_by: who.user.id,
        template_versions: templateVersions,
        format,
        export_options: {
          ...options,
          generated_by: 'edge:generate-export',
          source_revision: sourceRevision,
          dictionary_included: format === 'xlsx',
          download_filename: filename,
          // Trace des exclusions : un export partiel doit rester explicable apres coup,
          // meme si l'ecran n'en dit rien.
          excluded_records: {
            reason: 'required_fields_missing',
            patients: excludedPatientCount,
            encounters: excludedEncounterCount,
          },
          ...(excludedIdentityFields.length > 0 ? { excluded_identity_fields: excludedIdentityFields } : {}),
        },
        patient_count: patients.length,
        encounter_count: encounters.length,
        stored_file_path: path,
        file_hash: fileHash,
        generation_mode: 'server',
        generated_by_function: 'generate-export',
        server_generated_at: generatedAt,
      })
      .select(
        'id, format, exported_at, patient_count, encounter_count, file_hash, stored_file_path, generation_mode, export_options',
      )
      .single();
    if (insertErr) {
      await admin.storage.from(EXPORTS_BUCKET).remove([path]);
      return json(500, { error: 'Journalisation de l export impossible' });
    }

    return json(200, inserted);
  } catch (e) {
    if (e instanceof ExportCollectionError) return collectionFailureResponse(e);
    console.error('generate-export failed', e instanceof Error ? e.name : 'unknown');
    return json(500, { error: 'Generation de l export impossible' });
  }
}
