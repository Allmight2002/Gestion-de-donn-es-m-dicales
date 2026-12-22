import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import {
  ChevronLeft, Database, Ellipsis, FileText, KeyRound, Inbox, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, RefreshCw, Search, ShieldAlert, Trash2, UserPlus, Users, X,
} from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { canCreateBase } from '../auth/logic';
import { useI18n } from '../i18n/useI18n';
import type { MessageKey } from '../i18n/messages';
import { flushOutbox, isOfflineEnabled, outbox, useOnline, useOutbox, type FlushDeps, type OutboxEntry } from '../data/offline';
import { intakeQueue, useIntakeQueue, type IntakeEntry } from '../data/offlineIntake';
import { useBaseRepository, usePatientRepository } from '../data/RepositoryProvider';
import { recentBases } from '../lib/recentBases';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeToggle } from './ThemeToggle';
import { TerrainModeSwitch } from './TerrainModeSwitch';
import { Logo } from './Logo';
import { CommandPalette, OPEN_PALETTE_EVENT } from './CommandPalette';
import { TopBarRegistryProvider, useTopBarRegistry } from './TopBar';
import { Menu as ActionMenu, MenuItem } from './Menu';
import { errorMessage } from '../lib/errorMessage';
import { requestPageLeave } from '../lib/useUnsavedChanges';

function initialsOf(name: string): string {
  const parts = name.trim().split(/[\s.@]+/).filter(Boolean);
  return (parts[0]?.[0] ?? '?').concat(parts[1]?.[0] ?? '').toUpperCase();
}

const DESKTOP_SIDEBAR_STORAGE_KEY = 'meddata:desktop-sidebar';

function initialDesktopSidebarOpen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.sessionStorage.getItem(DESKTOP_SIDEBAR_STORAGE_KEY) !== 'closed';
  } catch {
    // Le shell reste utilisable si le navigateur bloque le stockage de session.
    return true;
  }
}

function isVariableEditorRoute(pathname: string): boolean {
  // L'éditeur staff est rendu dans `/templates` sans changer l'URL. Les bases gardent
  // également leur entrée `/bases/:id/template`. Dans ces deux parcours l'en-tête mobile
  // reste dans le flux afin de ne pas consommer la hauteur utile pendant la saisie.
  return /^\/templates(?:\/|$)/.test(pathname) || /^\/bases\/[^/]+\/template(?:\/|$)/.test(pathname);
}

interface NavItem {
  to: string;
  labelKey: MessageKey;
  Icon: typeof LayoutDashboard;
  end?: boolean;
  badge?: number;
  badgeDanger?: boolean;
}

// UI-1 — coquille avec BARRE LATERALE persistante : destinations globales toujours visibles
// (fini les boutons d'orientation eparpilles dans les pages), bases recentes, recherche Ctrl+K
// decouvrable, profil/theme/langue ancres en bas. Mobile : barre haute + tiroir.
/** Ce que la deconnexion detruirait : modifications non envoyees et creations hors ligne. */
function unsyncedOf(pending: readonly OutboxEntry[], intakes: readonly IntakeEntry[]): (OutboxEntry | IntakeEntry)[] {
  return [
    ...pending.filter((e) => ['pending', 'syncing', 'conflict', 'rejected'].includes(e.state)),
    ...intakes.filter((e) => e.state !== 'succeeded' && e.state !== 'expired'),
  ];
}

export function AppShell({ children }: { children: ReactNode }) {
  const { profile, user, signOut, error: authError } = useAuth();
  const { t } = useI18n();
  const { pathname } = useLocation();
  const online = useOnline();
  const bases = useBaseRepository();
  const patients = usePatientRepository();
  const outboxEntries = useOutbox();
  // O6 : un patient cree hors-ligne et pas encore envoye est aussi une donnee locale que la
  // deconnexion detruit. Il doit donc declencher le meme avertissement que les modifications.
  const intakeEntries = useIntakeQueue();
  const unsyncedEntries = unsyncedOf(outboxEntries, intakeEntries);
  const pendingCount = outboxEntries.filter((e) => e.state === 'pending').length;
  const conflictCount = outboxEntries.filter((e) => e.state === 'conflict').length;
  const rejectedCount = outboxEntries.filter((e) => e.state === 'rejected').length;
  const syncing = useRef(false);
  // Le tiroir appartient a la page ou il a ete ouvert : un retour arriere du navigateur (ou
  // toute navigation qui ne passe pas par un lien du tiroir) le ferme, au lieu de le laisser
  // posé sur la page suivante avec le defilement verrouille.
  const [drawerOpenAt, setDrawerOpenAt] = useState<string | null>(null);
  const drawerOpen = drawerOpenAt === pathname;
  const setDrawerOpen = (open: boolean) => setDrawerOpenAt(open ? pathname : null);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(initialDesktopSidebarOpen);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const reopenSidebarRef = useRef<HTMLButtonElement>(null);
  const { active: context, actions: topBarActions, registry: topBarRegistry } = useTopBarRegistry();

  const editorRoute = isVariableEditorRoute(pathname);
  const hideSidebarLabel = t('nav.hide_sidebar');
  const showSidebarLabel = t('nav.show_sidebar');

  const setSidebarOpen = (open: boolean) => {
    setDesktopSidebarOpen(open);
    try {
      window.sessionStorage.setItem(DESKTOP_SIDEBAR_STORAGE_KEY, open ? 'open' : 'closed');
    } catch {
      // La préférence est facultative; l'état local du shell reste actif.
    }
  };

  // Corbeille des bases : le compte est affiche en badge dans la barre laterale, comme la
  // synchronisation. Recharge au montage et au retour de focus de la fenetre (une RPC legere
  // `list_deleted_bases`), jamais en hors-ligne ni hors du role medecin. Un echec reseau
  // laisse le badge a zero plutot que de faire echouer la coquille entiere.
  const mayCreate = canCreateBase(profile);
  const [trashCount, setTrashCount] = useState(0);
  useEffect(() => {
    if (!online || !mayCreate) {
      setTrashCount(0);
      return;
    }
    let cancelled = false;
    const refresh = () => {
      void bases.listDeletedBases()
        .then((deleted) => { if (!cancelled) setTrashCount(deleted.length); })
        .catch(() => { if (!cancelled) setTrashCount(0); });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refresh);
    };
  }, [online, mayCreate, bases]);

  // D2 — le tiroir mobile est une MODALE (aria-modal) mais rien ne bloquait le defilement de la
  // page derriere : en scrollant, la barre d'adresse du navigateur mobile se replie, la hauteur
  // du viewport change et un espace vide apparait sous le panneau. On verrouille le body tant
  // que le tiroir est ouvert, en restaurant la valeur precedente (y compris au demontage).
  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpenAt(null);
    };
    // Le tiroir est masque a partir de `lg` : une tablette tournee en paysage le cachait sans
    // le fermer, et la page restait impossible a faire defiler.
    const wide = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 1024px)') : null;
    const closeWhenWide = () => { if (wide?.matches) setDrawerOpenAt(null); };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', closeOnEscape);
    wide?.addEventListener?.('change', closeWhenWide);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', closeOnEscape);
      wide?.removeEventListener?.('change', closeWhenWide);
    };
  }, [drawerOpen]);

  // Synchronisation automatique : des qu'on est en ligne avec des modifs en attente, on rejoue
  // la file via la RPC validee (verrou optimiste). S'execute au retour du reseau ou a l'ouverture.
  useEffect(() => {
    if (!isOfflineEnabled() || !online || pendingCount === 0 || syncing.current) return;
    const deps: FlushDeps = {
      updateEncounter: (id, data, status, reason, exp, operationId) => patients.updateEncounter(id, data, status, reason, exp, operationId),
      getEncounter: (id) => patients.getEncounter(id),
    };
    syncing.current = true;
    void flushOutbox(deps)
      .then((report) => setSyncError(report.errors.length ? report.errors.join('; ') : null))
      .catch((error) => setSyncError(errorMessage(error, t('common.error'))))
      .finally(() => { syncing.current = false; });
  }, [online, pendingCount, patients, t]);

  const role = profile?.globalRole;
  const roleLabel = profile ? t(`role.${profile.globalRole}` as MessageKey) : '';
  const displayName = profile?.fullName || user?.email || '';
  const syncBadge = unsyncedEntries.length;

  const requestSignOut = async () => {
    if (!await requestPageLeave()) return;
    // Relire les files au moment du clic : la liste affichee se met a jour apres une lecture
    // asynchrone, et une saisie faite juste avant aurait ete detruite sans avertissement.
    const unsynced = await Promise.all([outbox.list(), intakeQueue.visible()])
      .then(([pending, intakes]) => unsyncedOf(pending, intakes).length)
      .catch(() => unsyncedEntries.length);
    if (unsynced === 0) void signOut();
    else setConfirmSignOut(true);
  };
  const exportUnsynced = () => {
    const blob = new Blob([JSON.stringify(unsyncedEntries, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    // Jour LOCAL : en UTC, une copie faite apres minuit heure locale portait la date de la veille.
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    link.download = `meddata-modifications-non-synchronisees-${day}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const nav: NavItem[] =
    role === 'curateur'
      ? [
          { to: '/curation', labelKey: 'curation.pool_title', Icon: Inbox },
          { to: '/sync', labelKey: 'sync.title', Icon: RefreshCw, badge: syncBadge, badgeDanger: conflictCount + rejectedCount > 0 },
        ]
      : role === 'system_admin'
        ? [
            { to: '/admin', labelKey: 'staff.admin.title', Icon: FileText, end: true },
            { to: '/admin/roles', labelKey: 'roleadmin.title', Icon: KeyRound },
            { to: '/admin/system-status', labelKey: 'system_status.title', Icon: ShieldAlert },
          ]
        : role === 'saisisseur'
          ? [
              { to: '/', labelKey: 'member.dashboard.title', Icon: LayoutDashboard, end: true },
              { to: '/sync', labelKey: 'sync.title', Icon: RefreshCw, badge: syncBadge, badgeDanger: conflictCount + rejectedCount > 0 },
            ]
        : [
            { to: '/', labelKey: 'member.dashboard.title', Icon: LayoutDashboard, end: true },
            ...(role === 'medecin'
              ? [{ to: '/missions', labelKey: 'mission.global_title' as MessageKey, Icon: UserPlus }]
              : []),
            { to: '/groups', labelKey: 'group.title', Icon: Users },
            { to: '/templates', labelKey: 'mytemplates.title', Icon: FileText },
            { to: '/trash', labelKey: 'nav.trash', Icon: Trash2, badge: trashCount },
            { to: '/sync', labelKey: 'sync.title', Icon: RefreshCw, badge: syncBadge, badgeDanger: conflictCount + rejectedCount > 0 },
          ];

  const recents = role === 'medecin' ? recentBases() : [];

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition ${
      isActive ? 'bg-teal-700 text-white dark:bg-teal-700' : 'text-slate-600 hover:bg-slate-100'
    }`;

  const sidebarContent = (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-start gap-2 pb-4">
          <Link to="/" className="min-w-0 flex flex-1 items-center gap-2.5 px-2" onClick={() => setDrawerOpen(false)}>
            <Logo className="h-8 w-8 shrink-0" />
            <span className="truncate text-sm font-semibold tracking-tight text-slate-900">{t('app.title')}</span>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label={hideSidebarLabel}
            title={hideSidebarLabel}
            aria-controls="desktop-sidebar"
            className="icon-button hidden h-11 w-11 shrink-0 lg:grid"
          >
            <PanelLeftClose size={16} aria-hidden />
          </button>
        </div>

        <button
          type="button"
          onClick={() => { setDrawerOpen(false); window.dispatchEvent(new Event(OPEN_PALETTE_EVENT)); }}
          className="mb-3 flex w-full items-center justify-between rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-500 hover:bg-slate-50"
        >
          <span className="flex items-center gap-1.5"><Search size={13} aria-hidden /> {t('search.button')}</span>
          <kbd className="keyboard-hint rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-700">Ctrl K</kbd>
        </button>

        <nav className="flex flex-col gap-0.5" aria-label={t('nav.main_label')}>
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={navLinkClass} onClick={() => setDrawerOpen(false)}>
              <item.Icon size={16} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{t(item.labelKey)}</span>
              {item.badge != null && item.badge > 0 && (
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${item.badgeDanger ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>
                  {item.badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        {recents.length > 0 && (
          <div className="mt-4">
            <p className="px-2.5 pb-1 text-[11px] font-medium text-slate-500">{t('nav.recent_bases')}</p>
            <div className="flex flex-col gap-0.5">
              {recents.map((b) => (
                <NavLink key={b.id} to={`/bases/${b.id}`} className={navLinkClass} onClick={() => setDrawerOpen(false)}>
                  <Database size={15} aria-hidden />
                  <span className="min-w-0 flex-1 truncate" title={b.name}>{b.name}</span>
                </NavLink>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="shrink-0">
        {/* Lot 8 : le mode Terrain ne sert qu'a qui parcourt les onglets d'une base (medecin). */}
        {mayCreate && <div className="pb-1"><TerrainModeSwitch /></div>}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <ThemeToggle />
          <LanguageSwitcher />
        </div>
        <div className="surface-muted mt-2 flex items-center gap-2 p-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-teal-100 text-xs font-semibold text-teal-800 dark:bg-teal-900/60 dark:text-teal-200">
            {initialsOf(displayName)}
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{displayName}</div>
            <div className="mt-0.5 truncate text-xs font-medium text-slate-600 dark:text-slate-300">{roleLabel}</div>
          </div>
          <button onClick={requestSignOut} title={t('shell.signout')} aria-label={t('shell.signout')} className="icon-button h-11 w-11 shrink-0">
            <LogOut size={16} aria-hidden />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <TopBarRegistryProvider registry={topBarRegistry}>
    <div className="min-h-screen text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:not-sr-only focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-teal-800 focus:shadow-lg"
      >
        {t('nav.skip_to_content')}
      </a>
      {/* Barre laterale fixe (>= lg). */}
      <aside
        id="desktop-sidebar"
        className={`fixed inset-y-0 left-0 z-30 hidden min-h-0 w-60 flex-col border-r border-slate-200/70 bg-white/80 p-3 backdrop-blur-md ${desktopSidebarOpen ? 'lg:flex' : 'lg:hidden'}`}
      >
        {sidebarContent}
      </aside>
      {!desktopSidebarOpen && (
        <button
          ref={reopenSidebarRef}
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label={showSidebarLabel}
          title={showSidebarLabel}
          aria-controls="desktop-sidebar"
          /* Au-dessus des entetes collantes des pages, sinon la seule commande capable de
             ramener la navigation disparait des le premier defilement. */
          className="icon-button fixed left-3 top-3 z-40 hidden h-11 w-11 bg-white/90 backdrop-blur lg:grid"
        >
          <PanelLeftOpen size={16} aria-hidden />
        </button>
      )}

      {/* Barre haute mobile (< lg) + tiroir. Un ecran peut y inscrire son contexte (T1-B) :
          retour ou fermeture, puis ce qu'on consulte, a la place du logo. */}
      <header className={`${editorRoute || context?.scrolls ? 'relative' : 'sticky top-0'} z-20 border-b border-slate-200/70 bg-white/80 backdrop-blur-md lg:hidden`}>
        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          {context ? (
            <div className="-ml-2 flex min-w-0 items-center gap-1">
              {context.onClose ? (
                <button
                  type="button"
                  onClick={context.onClose}
                  aria-label={context.closeLabel ?? t('common.cancel')}
                  title={context.closeLabel ?? t('common.cancel')}
                  className="icon-button -my-1.5 shrink-0"
                >
                  <X size={18} aria-hidden />
                </button>
              ) : context.backTo ? (
                <Link
                  to={context.backTo}
                  aria-label={context.backLabel ?? t('admin.back')}
                  title={context.backLabel ?? t('admin.back')}
                  className="icon-button -my-1.5 shrink-0"
                >
                  <ChevronLeft size={20} aria-hidden />
                </Link>
              ) : null}
              <span className="truncate text-sm font-semibold tracking-tight text-slate-900">{context.title}</span>
            </div>
          ) : (
            <Link to="/" className="flex items-center gap-2">
              <Logo className="h-8 w-8" />
              <span className="text-sm font-semibold tracking-tight text-slate-900">{t('app.title')}</span>
            </Link>
          )}
          <div className="flex shrink-0 items-center gap-2">
            {syncBadge > 0 && (
              <Link to="/sync" className={`rounded-full px-2 py-0.5 text-xs font-semibold ${conflictCount + rejectedCount > 0 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>
                {syncBadge}
              </Link>
            )}
            {/* Lot 2 : les actions secondaires de l'ecran, rangees hors de la page sur telephone. */}
            {topBarActions.length > 0 && (
              <ActionMenu
                triggerLabel={t('nav.more_actions')}
                triggerClassName="icon-button -my-1.5"
                triggerContent={<Ellipsis size={18} aria-hidden />}
                panelClassName="card absolute right-0 z-10 mt-2 w-64 max-w-[calc(100vw-2rem)] space-y-1 p-2 shadow-lg"
              >
                {topBarActions.map((action) => (
                  <MenuItem key={action.label} onSelect={action.onSelect} disabled={action.disabled}>{action.label}</MenuItem>
                ))}
              </ActionMenu>
            )}
            <button onClick={() => setDrawerOpen(true)} aria-label={t('nav.open_menu')} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100">
              <Menu size={18} aria-hidden />
            </button>
          </div>
        </div>
      </header>
      {drawerOpen && (
        <div className="fixed inset-0 z-40 h-[100dvh] lg:hidden" role="dialog" aria-modal="true" aria-label={t('nav.open_menu')}>
          <div className="absolute inset-0 bg-black/30" onClick={() => setDrawerOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex min-h-0 w-64 flex-col bg-white p-3 shadow-xl">
            <button onClick={() => setDrawerOpen(false)} aria-label={t('nav.close_menu')} className="self-end rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
              <X size={16} aria-hidden />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Barre masquee : la gouttiere gauche reste reservee au bouton de reouverture, qui
          sinon se poserait sur le premier bouton de la page. */}
      <div className={desktopSidebarOpen ? 'lg:pl-60' : 'lg:pl-20'}>
        {authError && (
          <div role="alert" className="border-b border-red-200 bg-red-50 px-6 py-2 text-sm text-red-700">{authError}</div>
        )}
        {syncError && (
          <div role="alert" className="border-b border-red-200 bg-red-50 px-6 py-2 text-sm text-red-700">{syncError}</div>
        )}
        {!online && (
          <div role="status" className="border-b border-amber-200 bg-amber-50 text-amber-900">
            <div className="mx-auto flex max-w-6xl items-center gap-2 px-6 py-2 text-sm">
              <span aria-hidden className="grid h-5 w-5 place-items-center rounded-full bg-amber-200 dark:bg-amber-700/60 text-xs">⚠</span>
              <span>{isOfflineEnabled() ? t('offline.banner') : t('offline.banner_disabled')}</span>
            </div>
          </div>
        )}
        <main id="main-content" tabIndex={-1} className="mx-auto min-w-0 max-w-6xl px-4 py-5 outline-none sm:px-6 sm:py-8">{children}</main>
      </div>
      <CommandPalette />
      {confirmSignOut && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t('logout.unsynced_title')}>
          <div className="absolute inset-0 bg-black/40" onClick={() => setConfirmSignOut(false)} />
          <div className="card relative w-full max-w-md space-y-3 p-5">
            <h2 className="text-base font-semibold text-slate-900">{t('logout.unsynced_title')}</h2>
            <p className="text-sm text-slate-600">{t('logout.unsynced_body').replace('{n}', String(unsyncedEntries.length))}</p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button type="button" onClick={() => setConfirmSignOut(false)} className="btn-secondary">{t('common.cancel')}</button>
              <button type="button" onClick={exportUnsynced} className="btn-secondary">{t('sync.export')}</button>
              <button type="button" onClick={() => { setConfirmSignOut(false); void signOut(); }} className="rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700">
                {t('logout.destroy_and_signout')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </TopBarRegistryProvider>
  );
}
