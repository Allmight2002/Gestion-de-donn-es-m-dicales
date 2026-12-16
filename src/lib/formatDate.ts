// UI-2 — dates LISIBLES partout (fini l'ISO brut « 2026-06-28T10:32:11Z » a l'ecran).
// Locale alignee sur la langue de l'app ; valeur illisible -> renvoyee telle quelle (jamais bloquant).
import type { Language } from '../i18n/messages';

const LOCALE: Record<Language, string> = { fr: 'fr-FR', en: 'en-GB' };

/**
 * « 2026-08-17 » est une date du calendrier, sans heure. `new Date('2026-08-17')` la lit a minuit
 * UTC : a l'ouest d'UTC, elle s'affichait la veille (16 août). On la lit donc a minuit LOCAL.
 */
function toDate(value: string | number | Date): Date {
  if (typeof value === 'string') {
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (day) {
      const [year, month, date] = [Number(day[1]), Number(day[2]) - 1, Number(day[3])];
      const local = new Date(year, month, date);
      // « 2026-02-30 » n'existe pas : valeur rendue telle quelle plutot qu'un 2 mars.
      return local.getFullYear() === year && local.getMonth() === month && local.getDate() === date ? local : new Date(NaN);
    }
  }
  return new Date(value);
}

/** « 28 juin 2026 » — pour une DATE (rencontre, naissance...). */
export function formatDate(value: string | number | Date, lang: Language): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'short', year: 'numeric' });
}

/** « 28 juin 2026, 10:32 » — pour un HORODATAGE (export, journal, cache...). */
export function formatDateTime(value: string | number | Date, lang: Language): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(LOCALE[lang], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** « 10:32 » — l'heure seule, quand le jour est déjà donné (journal groupé par jour). */
export function formatTime(value: string | number | Date, lang: Language): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleTimeString(LOCALE[lang], { hour: '2-digit', minute: '2-digit' });
}

/** « 17 août » cette année, « 17 août 2025 » sinon — l'intitulé d'un jour. */
export function formatDay(value: string | number | Date, lang: Language, now: Date = new Date()): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(LOCALE[lang], d.getFullYear() === now.getFullYear()
    ? { day: 'numeric', month: 'long' }
    : { day: 'numeric', month: 'long', year: 'numeric' });
}
