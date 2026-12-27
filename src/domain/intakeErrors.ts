// Rejeu d'une saisie hors ligne : ramener une erreur du serveur a un code stable et a une suite
// (reessayer, conflit, rejet). Module PUR, partage par le site et l'application Android.

/** Codes stables conservés dans `lastError` : jamais le texte brut du serveur (O6). */
export const INTAKE_ERROR_CODES = [
  'OFFLINE_IDENTITY_DUPLICATE', 'OFFLINE_OPERATION_MISMATCH', 'OFFLINE_OPERATION_INVALID',
  'OFFLINE_OPERATION_INCOMPLETE', 'OFFLINE_PARENT_NOT_SYNCED', 'OFFLINE_PARENT_LOST',
  'OFFLINE_FORBIDDEN', 'OFFLINE_CONFLICT', 'OFFLINE_GROUP_BLOCK_HIDDEN', 'OFFLINE_NOT_FOUND', 'OFFLINE_NETWORK', 'OFFLINE_SYNC_FAILED',
] as const;
export type IntakeErrorCode = typeof INTAKE_ERROR_CODES[number];

const intakeErrorText = (error: unknown): string => {
  if (typeof error === 'string') return error;
  if (!error || typeof error !== 'object') return String(error);
  const e = error as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
  return [e.message, e.code, e.details, e.hint]
    .filter((value): value is string => typeof value === 'string')
    .join(' ');
};

/**
 * Ramène une erreur de rejeu à un code stable. Une erreur Supabase est un objet simple (pas une
 * `Error`) : la convertir avec `String()` affichait « [object Object] » dans le Centre de
 * synchronisation. Le texte brut du serveur n'est jamais conservé ni montré.
 */
export const intakeErrorCode = (error: unknown): IntakeErrorCode => {
  const e = error as { code?: string; status?: number; statusCode?: number } | null;
  const text = intakeErrorText(error);
  const status = e?.status ?? e?.statusCode;
  const named = /OFFLINE_(IDENTITY_DUPLICATE|OPERATION_MISMATCH|OPERATION_INVALID|OPERATION_INCOMPLETE|PARENT_NOT_SYNCED|PARENT_LOST)/.exec(text);
  if (named) return `OFFLINE_${named[1]}` as IntakeErrorCode;
  if (e?.code === '23505' || /duplicate key|uq_identity_base_code/i.test(text)) return 'OFFLINE_IDENTITY_DUPLICATE';
  if (/GROUP_BLOCK_HIDDEN/i.test(text)) return 'OFFLINE_GROUP_BLOCK_HIDDEN';
  if (/CONFLIT_VERSION/i.test(text)) return 'OFFLINE_CONFLICT';
  if (status === 401 || status === 403 || e?.code === '42501'
    || /permission denied|not authorized|unauthorized|forbidden|Acces refuse/i.test(text)) return 'OFFLINE_FORBIDDEN';
  if (/RESOURCE_NOT_FOUND/i.test(text)) return 'OFFLINE_NOT_FOUND';
  if (error instanceof TypeError || /failed to fetch|network|load failed|fetch failed/i.test(text)) return 'OFFLINE_NETWORK';
  return 'OFFLINE_SYNC_FAILED';
};

export type SyncErrorKind = 'conflict' | 'rejected' | 'transient';
export const classifyIntakeSyncError = (error: unknown): SyncErrorKind => {
  const e = error as { message?: string; code?: string; status?: number; statusCode?: number } | null;
  const message = intakeErrorText(error);
  const status = e?.status ?? e?.statusCode;
  // L72e (D7) : un bloc parent devenu masqué refuse l'occurrence ; la saisie reste en file.
  if (/CONFLIT_VERSION|GROUP_BLOCK_HIDDEN/i.test(message)) return 'conflict';
  if (
    status === 401 || status === 403 || e?.code === '23505' || e?.code === '42501'
    || /permission denied|not authorized|unauthorized|forbidden/i.test(message)
    // Rejets explicites du serveur : doublon d'identite, collision/rejeu incoherent,
    // cle ou charge invalide, ressource disparue.
    || /OFFLINE_IDENTITY_DUPLICATE|OFFLINE_OPERATION_(?:MISMATCH|INVALID)|duplicate key|uq_identity_base_code|RESOURCE_NOT_FOUND|Acces refuse/i.test(message)
  ) return 'rejected';
  // Parent pas encore confirme cote serveur : la dependance sera rejouee apres lui
  // (l'ordre de cette file garantit le patient avant ses rencontres).
  if (/OFFLINE_PARENT_NOT_SYNCED|OFFLINE_OPERATION_INCOMPLETE/i.test(message)) return 'transient';
  return 'transient';
};
