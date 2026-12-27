// Application Android : saisie d'un nouveau patient, avec ou sans reseau. Regles PURES, les
// memes que sur le site : une fiche nait en brouillon (saisie partielle permise), les variables
// masquees ne partent pas, et le serveur reste seul juge a l'envoi.
import type { TemplateField, TemplateSection } from '../data/types';
import { isCalculatedField } from './fieldFormula';
import { classifyIntakeSyncError, intakeErrorCode, type IntakeErrorCode } from './intakeErrors';
import { proposalKeysOf } from './proposalField';
import { repeatableFieldKeys } from './templateSections';
import { hiddenFieldKeys, validateValues, withoutHiddenValues, type FieldError } from './validation';

/** Meme duree que sur le site : au-dela, une saisie en attente ne part plus toute seule. */
export const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const PHONE_TYPES: readonly string[] = [
  'text', 'number', 'integer', 'date', 'datetime', 'time', 'boolean', 'select', 'multiselect',
];

export type EntryInput = string | boolean | string[];

/**
 * Un nouveau patient hors ligne est permis au medecin proprietaire, ou invite avec un droit de
 * saisie SANS echeance (comme sur le site, un acces a echeance ne prepare aucune copie locale).
 */
export function canEnterPatients(
  globalRole: string | null | undefined,
  access: { isOwner: boolean; canCreate: boolean; canEdit: boolean; expiresAt: string | null },
): boolean {
  if (globalRole !== 'medecin') return false;
  return access.isOwner || ((access.canCreate || access.canEdit) && access.expiresAt === null);
}

/** Variables permanentes saisissables sur le telephone, et celles a completer sur le site. */
export function patientEntryFields(
  fields: readonly TemplateField[],
  sections: readonly TemplateSection[],
): { editable: TemplateField[]; onSite: TemplateField[] } {
  const companions = proposalKeysOf(fields);
  const grouped = repeatableFieldKeys(fields, sections);
  const sectionOrder = new Map(sections.map((section) => [section.sectionKey, section.displayOrder]));
  const rank = (field: TemplateField) => sectionOrder.get(field.section ?? '') ?? 0;
  const patient = fields
    .filter((field) => field.scope === 'patient' && !isCalculatedField(field) && !companions.has(field.fieldKey))
    .sort((a, b) => rank(a) - rank(b) || a.displayOrder - b.displayOrder);
  const onPhone = (field: TemplateField) => !grouped.has(field.fieldKey) && PHONE_TYPES.includes(field.type);
  return { editable: patient.filter(onPhone), onSite: patient.filter((field) => !onPhone(field)) };
}

/** « 05/03/1990 » ou « 1990-03-05 » -> « 1990-03-05 » ; null si ce n'est pas une date reelle. */
export function isoDate(input: string): string | null {
  const text = input.trim();
  const french = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const parts = french ? [french[3], french[2], french[1]] : iso ? [iso[1], iso[2], iso[3]] : null;
  if (!parts) return null;
  const [year, month, day] = parts.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** Saisie brute de l'ecran -> donnees permanentes, variables masquees et erreurs. */
export function patientData(
  fields: readonly TemplateField[],
  sections: readonly TemplateSection[],
  rules: readonly { rule: unknown }[],
  inputs: Record<string, EntryInput>,
): { data: Record<string, unknown>; hidden: ReadonlySet<string>; errors: FieldError[] } {
  const { editable } = patientEntryFields(fields, sections);
  const values: Record<string, unknown> = {};
  for (const field of editable) {
    const raw = inputs[field.fieldKey];
    if (raw === undefined || (Array.isArray(raw) && raw.length === 0)) continue;
    if (typeof raw !== 'string') { values[field.fieldKey] = raw; continue; }
    const text = raw.trim();
    if (!text) continue;
    if (field.type === 'number' || field.type === 'integer') {
      const number = Number(text.replace(',', '.'));
      values[field.fieldKey] = Number.isFinite(number) ? number : text;
    } else if (field.type === 'date') {
      values[field.fieldKey] = isoDate(text) ?? text;
    } else {
      values[field.fieldKey] = text;
    }
  }
  const hidden = hiddenFieldKeys(rules, values, fields, sections);
  const data = withoutHiddenValues(values, hidden).values;
  return { data, hidden, errors: validateValues(editable, data, false, hidden) };
}

export interface NewPatientPayload {
  code: string;
  fullName: string | null;
  dateOfBirth: string | null;
  phone: string | null;
  address: string | null;
  externalIdentifier: string | null;
  permanentData: Record<string, unknown>;
}

export interface PendingPatient {
  /** Cle d'idempotence : un renvoi apres une reponse perdue ne cree pas de doublon. */
  operationId: string;
  baseId: string;
  createdAt: number;
  payload: NewPatientPayload;
  /** Ce qui a ete tape, pour corriger une saisie refusee. */
  inputs: Record<string, EntryInput>;
  error?: IntakeErrorCode;
  /** Refus du serveur : ne repart pas tout seul. */
  rejected?: boolean;
}

export interface PatientQueue {
  list(): Promise<PendingPatient[]>;
  save(entry: PendingPatient): Promise<void>;
  remove(operationId: string): Promise<void>;
}

export const isPendingExpired = (entry: PendingPatient, now: number): boolean =>
  now - entry.createdAt >= PENDING_MAX_AGE_MS;

/**
 * Envoie les saisies en attente, les plus anciennes d'abord. Une saisie n'est retiree du
 * telephone qu'une fois acceptee par le serveur ; rien n'est efface en silence. `force` designe
 * une saisie de plus de 24 h que la personne demande d'envoyer.
 */
export async function sendPendingPatients(
  queue: PatientQueue,
  send: (entry: PendingPatient) => Promise<void>,
  options: { now?: () => number; force?: string } = {},
): Promise<number> {
  const now = options.now ?? Date.now;
  let sent = 0;
  for (const entry of (await queue.list()).sort((a, b) => a.createdAt - b.createdAt)) {
    const forced = options.force === entry.operationId;
    if (!forced && (entry.rejected || isPendingExpired(entry, now()))) continue;
    try {
      await send(entry);
    } catch (error) {
      await queue.save({ ...entry, error: intakeErrorCode(error), rejected: classifyIntakeSyncError(error) !== 'transient' });
      continue;
    }
    await queue.remove(entry.operationId);
    sent += 1;
  }
  return sent;
}
