import type { MessageKey } from '../i18n/messages';

// Erreurs du service d'authentification (Supabase Auth) : leur message est en anglais
// (« Invalid login credentials »). On les traduit par leur code, stable d'une version a l'autre.
const BY_CODE: Partial<Record<string, MessageKey>> = {
  invalid_credentials: 'auth.error.invalid_credentials',
  email_not_confirmed: 'auth.error.email_not_confirmed',
  user_banned: 'auth.error.user_banned',
  same_password: 'auth.error.same_password',
  weak_password: 'auth.error.weak_password',
  over_request_rate_limit: 'auth.error.rate_limited',
  over_email_send_rate_limit: 'auth.error.rate_limited',
  email_address_invalid: 'auth.error.email_invalid',
};

/** Cle de message pour une erreur d'authentification connue, sinon null. */
export function authErrorKey(e: unknown): MessageKey | null {
  if (!e || typeof e !== 'object') return null;
  const { code, name, status, message } = e as { code?: unknown; name?: unknown; status?: unknown; message?: unknown };
  if (typeof code === 'string' && BY_CODE[code]) return BY_CODE[code]!;
  if (name === 'AuthRetryableFetchError') return 'auth.error.network';
  if (status === 429) return 'auth.error.rate_limited';
  // Serveurs plus anciens, sans code : seul le message distingue un mauvais mot de passe.
  if (typeof message === 'string' && /invalid login credentials/i.test(message)) return 'auth.error.invalid_credentials';
  return null;
}
