import type { ReactNode } from 'react';
import { Navigate, useLocation, type Location } from 'react-router';
import { useAuth } from '../auth/useAuth';
import { useI18n } from '../i18n/useI18n';
import { isAllowedInArea, landingPathFor, type AppArea } from '../auth/logic';
import type { GlobalRole } from '../auth/types';
import { AppShell } from '../components/AppShell';
import { Skeleton, SkeletonList } from '../components/Skeleton';
import { Unconfigured } from '../screens/Unconfigured';

function FullScreenLoading() {
  const { t } = useI18n();
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <Skeleton className="h-14 w-full" />
        <div className="card p-5 sm:p-6">
          <Skeleton className="mb-5 h-8 w-2/5" />
          <SkeletonList rows={5} label={t('common.loading')} />
        </div>
      </div>
    </div>
  );
}

/**
 * Pages qu'on rouvre apres la connexion quand on y arrivait deconnecte. Le lien
 * d'invitation est a usage unique : sans ce retour, son jeton se perdait a la connexion et
 * l'invitation n'etait jamais acceptee. La liste reste courte a dessein : apres une
 * deconnexion sur un appareil partage, la personne suivante ne doit pas atterrir sur la
 * page (patient, base) de la precedente.
 */
const RESUMABLE_AFTER_LOGIN = new Set(['/accept-invitation']);

type ReturnTarget = Pick<Location, 'pathname' | 'search'>;

function returnTargetFrom(state: unknown): string | null {
  const from = (state as { from?: Partial<ReturnTarget> } | null)?.from;
  if (!from || typeof from.pathname !== 'string' || !RESUMABLE_AFTER_LOGIN.has(from.pathname)) return null;
  const search = typeof from.search === 'string' && from.search.startsWith('?') ? from.search : '';
  return `${from.pathname}${search}`;
}

/** Route reservee aux personnes connectees ET autorisees dans la zone. */
export function ProtectedRoute({
  area,
  globalRoles,
  children,
}: {
  area: AppArea;
  globalRoles?: readonly GlobalRole[];
  children: ReactNode;
}) {
  const { status, profile } = useAuth();
  const { t } = useI18n();
  const location = useLocation();

  if (status === 'loading') return <FullScreenLoading />;
  if (status === 'unconfigured') return <Unconfigured />;
  if (status === 'signed_out') {
    const from: ReturnTarget = { pathname: location.pathname, search: location.search };
    return <Navigate to="/login" replace state={{ from }} />;
  }

  // signed_in mais profil illisible : on n'effectue PAS de redirection (evite les
  // boucles) ; on affiche un etat neutre.
  if (!profile) {
    return (
      <AppShell>
        <p className="text-slate-500">{t('auth.profile_unavailable')}</p>
      </AppShell>
    );
  }

  if (!isAllowedInArea(profile, area) || (globalRoles && !globalRoles.includes(profile.globalRole))) {
    return <Navigate to={landingPathFor(profile)} replace />;
  }

  return <AppShell>{children}</AppShell>;
}

/**
 * Garde de role pour une route IMBRIQUEE, deja rendue dans une zone protegee : elle
 * n'ajoute pas de second AppShell, elle se contente de rediriger. Utilisee pour fermer
 * les onglets d'une base a un compte de mission.
 */
export function RequireGlobalRole({
  globalRoles,
  children,
}: {
  globalRoles: readonly GlobalRole[];
  children: ReactNode;
}) {
  const { status, profile } = useAuth();
  if (status === 'loading') return <FullScreenLoading />;
  if (!profile) return <Navigate to="/" replace />;
  if (!globalRoles.includes(profile.globalRole)) return <Navigate to={landingPathFor(profile)} replace />;
  return <>{children}</>;
}

/** Route publique (connexion) : renvoie vers l'accueil si deja connecte. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const { status, profile } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullScreenLoading />;
  if (status === 'unconfigured') return <Unconfigured />;
  if (status === 'signed_in') {
    // La page rouverte refait ses propres controles de role (ProtectedRoute).
    const target = returnTargetFrom(location.state) ?? (profile ? landingPathFor(profile) : '/');
    return <Navigate to={target} replace />;
  }
  return <>{children}</>;
}
