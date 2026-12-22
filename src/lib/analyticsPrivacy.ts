// Mesure d'audience Vercel (pages vues, Speed Insights) sans identifiant applicatif.
//
// Par défaut, Vercel reçoit l'adresse complète de chaque page : identifiant de la base, du
// patient, de la rencontre, de la cohorte, et parfois un jeton (invitation, réinitialisation
// du mot de passe) dans la requête ou le fragment. Ce module ne garde que la forme de la page :
// chaque segment qui n'est pas un mot connu des routes est remplacé par `:id`, et la requête
// comme le fragment sont retirés. Une liste fermée de mots, plutôt qu'une détection
// d'identifiants, garantit qu'un code patient ou un terme de recherche glissé un jour dans une
// adresse ne sortirait pas non plus.

/** Mots fixes des routes (`src/routes/AppRoutes.tsx`). Un test vérifie que la liste les couvre tous. */
export const ANALYTICS_ROUTE_WORDS: ReadonlySet<string> = new Set([
  'accept-invitation', 'access', 'activity', 'admin', 'bases', 'codings', 'cohorts', 'curation',
  'diagnostics', 'edit', 'encounters', 'export', 'formulaires', 'from-file', 'groups', 'identity',
  'images', 'import', 'library', 'login', 'manual', 'missions', 'new', 'parametres', 'patients',
  'propositions', 'queue', 'reset-password', 'roles', 'stats', 'submit', 'sync', 'system-status',
  'template', 'templates', 'trash',
]);

/** Chemin réduit à sa forme : `/bases/:id/patients/:id`. Jamais de requête ni de fragment. */
export function anonymizePath(pathname: string): string {
  const segments = pathname.split('/').filter((segment) => segment.length > 0);
  const kept = segments.map((segment) => {
    let word: string;
    try { word = decodeURIComponent(segment).toLowerCase(); } catch { return ':id'; }
    return ANALYTICS_ROUTE_WORDS.has(word) ? word : ':id';
  });
  return `/${kept.join('/')}`;
}

/** Adresse envoyée à Vercel : même origine, chemin réduit, sans requête ni fragment. */
export function anonymizeAnalyticsUrl(url: string): string {
  try {
    const parsed = new URL(url, 'https://meddata.invalid');
    const origin = parsed.origin === 'https://meddata.invalid' ? '' : parsed.origin;
    return `${origin}${anonymizePath(parsed.pathname)}`;
  } catch {
    return '/:id';
  }
}

export function anonymizeAnalyticsEvent<T extends { url: string; route?: string | null }>(event: T): T {
  const url = anonymizeAnalyticsUrl(event.url);
  const anonymized = { ...event, url };
  if ('route' in event && event.route != null) anonymized.route = anonymizePath(new URL(url, 'https://meddata.invalid').pathname);
  return anonymized;
}
