import { describe, expect, test } from 'vitest';
import { authErrorKey } from './authErrors';

describe('authErrorKey', () => {
  test('reconnait les codes Supabase Auth courants', () => {
    expect(authErrorKey({ code: 'invalid_credentials' })).toBe('auth.error.invalid_credentials');
    expect(authErrorKey({ code: 'same_password' })).toBe('auth.error.same_password');
    expect(authErrorKey({ code: 'over_email_send_rate_limit' })).toBe('auth.error.rate_limited');
  });

  test('reconnait un serveur injoignable, une limite de debit et un ancien serveur sans code', () => {
    expect(authErrorKey({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' })).toBe('auth.error.network');
    expect(authErrorKey({ status: 429, message: 'Too many requests' })).toBe('auth.error.rate_limited');
    expect(authErrorKey(new Error('Invalid login credentials'))).toBe('auth.error.invalid_credentials');
  });

  test('laisse les autres erreurs au traitement general', () => {
    expect(authErrorKey(new Error('WRITE_FORBIDDEN'))).toBeNull();
    expect(authErrorKey({ code: 'unexpected_failure' })).toBeNull();
    expect(authErrorKey(null)).toBeNull();
  });
});
