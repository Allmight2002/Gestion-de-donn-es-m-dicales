import { errorMessage } from '../../lib/errorMessage';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n, useErrorMessage } from '../../i18n/useI18n';
import { usePatientRepository } from '../../data/RepositoryProvider';
import type { TemplateField } from '../../data/types';
import { isMissing } from '../../domain/validation';
import { readableValue } from '../../lib/readableValue';
import {
  discardOutboxEntry, flushOutbox, offlineCache, resolveKeepBoth, resolveKeepMine, resolveKeepServer,
  retryOutboxEntry, useOnline, useOutbox, outboxEntryRequiresOnline,
  type FlushDeps, type FlushReport, type OfflineMeta, type OutboxEntry,
} from '../../data/offline';
import {
  discardIntake, flushIntake, INTAKE_ERROR_CODES, retryIntake, useIntakeQueue,
  type IntakeEntry, type IntakeFlushDeps, type IntakeFlushReport,
} from '../../data/offlineIntake';
import { mergeKeepBoth } from '../../domain/conflictMerge';
import { recentClientErrors } from '../../lib/reportError';
import { HelpDetails } from '../../components/HelpTip';
import { formatDate, formatDateTime } from '../../lib/formatDate';
import type { Language, MessageKey } from '../../i18n/messages';

/** Code d'erreur conservé -> message lisible ; un ancien texte libre devient un message générique. */
function intakeErrorKey(code: string): MessageKey {
  const known = (INTAKE_ERROR_CODES as readonly string[]).includes(code) ? code : 'OFFLINE_SYNC_FAILED';
  return `intake.error.${known}` as MessageKey;
}

function conflictValue(
  value: unknown, field: TemplateField | undefined, unreadable: string, lang: Language, t: (key: MessageKey) => string,
): string {
  if (value === null || value === undefined || value === '') return '—';
  // Une valeur manquante codee ou un booleen se lisent comme sur la fiche, jamais comme un objet
  // brut ou « true ». Un diagnostic sans sa variable garde son code, seul a departager deux listes.
  if (field || isMissing(value) || typeof value === 'boolean') {
    return readableValue(value, field, lang, t);
  }
  if (Array.isArray(value)) return value.map((item) => typeof item === 'string' ? item : JSON.stringify(item)).join(', ');
  if (typeof value === 'object') {
    try { return JSON.stringify(value); } catch { return unreadable; }
  }
  return String(value);
}

function conflictRows(
  entry: OutboxEntry,
  fields: readonly TemplateField[] | undefined,
  proposed: Record<string, unknown> | null,
) {
  const keys = [...new Set([
    ...Object.keys(entry.data),
    ...Object.keys(entry.serverData ?? {}),
  ])];
  const byKey = new Map(fields?.map((field) => [field.fieldKey, field]) ?? []);
  return keys
    .map((key) => {
      const local = entry.data[key];
      const server = entry.serverData?.[key];
      const changed = JSON.stringify(local) !== JSON.stringify(server);
      return {
        key,
        label: byKey.get(key)?.label ?? key,
        field: byKey.get(key),
        local,
        server,
        changed,
        proposed: proposed && Object.prototype.hasOwnProperty.call(proposed, key) ? proposed[key] : undefined,
      };
    })
    .filter((row) => row.changed);
}

// Centre de synchronisation (§13, Phases 2/3) : modifications hors-ligne en attente +
// resolution des conflits. La synchro rejoue chaque correction via la RPC validee
// (verrou optimiste) ; un conflit = la rencontre a change cote serveur entre-temps.
export function SyncCenter() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const online = useOnline();
  const patients = usePatientRepository();
  const entries = useOutbox();
  const intakeEntries = useIntakeQueue();
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<FlushReport | null>(null);
  const [intakeReport, setIntakeReport] = useState<IntakeFlushReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  // E3 : etat du systeme (instantanes hors-ligne disponibles + dernieres anomalies techniques).
  const [snapshots, setSnapshots] = useState<OfflineMeta[]>([]);
  const [errors] = useState(() => recentClientErrors());
  useEffect(() => { offlineCache.list().then(setSnapshots).catch(() => setSnapshots([])); }, []);
  const buildCommit = __GIT_COMMIT__ || t('status.build_unknown');
  const buildBranch = __GIT_BRANCH__ || t('status.build_unknown');
  const buildTime = __BUILD_TIME__ || t('status.build_unknown');

  const deps = useMemo<FlushDeps>(() => ({
    updateEncounter: (id, data, status, reason, exp, operationId) => patients.updateEncounter(id, data, status, reason, exp, operationId),
    getEncounter: (id) => patients.getEncounter(id),
  }), [patients]);
  // Creations preparees hors-ligne : rejeu IDEMPOTENT via les RPC dediees ; l'ordre
  // patient -> rencontres est garanti par flushIntake et par le serveur.
  const intakeDeps = useMemo<IntakeFlushDeps>(() => ({
    replayPatientCreate: (input) => patients.replayPatientCreate(input.baseId, input),
    replayEncounterCreate: (input) => patients.replayEncounterCreate(input),
  }), [patients]);
  const msg = useErrorMessage();

  const sync = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setReport(await flushOutbox(deps));
      setIntakeReport(await flushIntake(intakeDeps));
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  }, [deps, intakeDeps, msg]);

  // Reprise AUTOMATIQUE au retour du reseau (feuille de route O4), seulement s'il
  // reste du travail en attente ; la synchronisation manuelle reste toujours possible.
  const hasUnsynced = entries.some((e) => e.state === 'pending' || e.state === 'syncing')
    || intakeEntries.some((e) => e.state === 'pending' || e.state === 'syncing');
  // L41 : l'effet ne reagit qu'au RETOUR du reseau. L'apparition d'une entree en attente ne
  // declenche pas de synchronisation a elle seule ; l'etat de la file et `sync` sont lus a
  // jour au moment ou le reseau revient.
  const latestAutoSync = useRef({ hasUnsynced, sync });
  useLayoutEffect(() => { latestAutoSync.current = { hasUnsynced, sync }; });
  useEffect(() => {
    if (!online || !latestAutoSync.current.hasUnsynced) return;
    void latestAutoSync.current.sync();
  }, [online]);

  const pending = entries.filter((e) => e.state === 'pending');
  const syncing = entries.filter((e) => e.state === 'syncing');
  const conflicts = entries.filter((e) => e.state === 'conflict');
  const rejected = entries.filter((e) => e.state === 'rejected');
  const expired = entries.filter((e) => e.state === 'expired');
  const unresolvedCount = pending.length + syncing.length + conflicts.length + rejected.length;
  // Creations hors-ligne en attente (patients + rencontres locales).
  const intakePending = intakeEntries.filter((e) => e.state === 'pending' || e.state === 'syncing');
  const intakeBlocked = intakeEntries.filter((e) => e.state === 'blocked' || e.state === 'rejected' || e.state === 'conflict' || e.state === 'expired');

  return (
    <section className="max-w-3xl space-y-5 sm:space-y-6">
      {/* Audit UI mobile, lot 0 — la page porte le nom de son entree de menu, « Synchronisation »
          (et non « État du système »), avec son action a cote du titre. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">{t('sync.title')}</h1>
        <button onClick={() => void sync()} disabled={busy || !online || (pending.length + intakePending.length) === 0} className="btn-primary">
          {busy ? t('offline.saving') : `${t('sync.now')}${(pending.length + intakePending.length) ? ` (${pending.length + intakePending.length})` : ''}`}
        </button>
      </div>

      {/* E3 : etat du systeme en un coup d'oeil. */}
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-3">
          <div className="card p-3">
            <p className="text-xs text-slate-500">{t('status.connection')}</p>
            <p className={`text-sm font-medium ${online ? 'text-teal-700' : 'text-amber-700'}`}>
              {online ? t('status.online') : t('status.offline')}
            </p>
          </div>
          <div className="card p-3">
            <p className="text-xs text-slate-500">{t('status.pending_writes')}</p>
            <p className="text-sm font-medium text-slate-700">{unresolvedCount + intakePending.length}</p>
          </div>
          <div className="card p-3">
            <p className="text-xs text-slate-500">{t('status.offline_bases')}</p>
            <p className="text-sm font-medium text-slate-700">{snapshots.length}</p>
          </div>
        </div>

        {snapshots.length > 0 && (
          <ul className="space-y-1 text-xs text-slate-500">
            {snapshots.map((s) => (
              <li key={s.baseId} className="flex items-center justify-between border-b border-slate-100 pb-1">
                <span className="font-medium text-slate-600">{s.baseName}</span>
                <span>{s.patientCount} {t('status.patients')} · {formatDateTime(s.cachedAt, lang)}</span>
              </li>
            ))}
          </ul>
        )}

        {/* Version, commit, branche et build servent au support, pas au travail quotidien :
            replies par defaut (lot 0), jamais retires. */}
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer">{t('status.technical_details')}</summary>
          <div className="mt-2">
            <p className="text-slate-500">{t('status.version')}</p>
            <p className="text-sm font-medium text-slate-700">{__APP_VERSION__} · {import.meta.env.MODE}</p>
            <dl className="mt-2 space-y-1 text-[11px] leading-tight text-slate-500">
              <div className="flex min-w-0 gap-1">
                <dt className="shrink-0">{t('status.commit')}</dt>
                <dd className="min-w-0 truncate font-mono text-slate-600" title={buildCommit}>{buildCommit}</dd>
              </div>
              <div className="flex min-w-0 gap-1">
                <dt className="shrink-0">{t('status.branch')}</dt>
                <dd className="min-w-0 truncate font-mono text-slate-600" title={buildBranch}>{buildBranch}</dd>
              </div>
              <div className="flex min-w-0 gap-1">
                <dt className="shrink-0">{t('status.build_time')}</dt>
                <dd className="min-w-0 truncate font-mono text-slate-600" title={buildTime}>{buildTime}</dd>
              </div>
            </dl>
          </div>
        </details>

        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer">{t('status.errors')} ({errors.length})</summary>
          {errors.length === 0 ? (
            <p className="mt-1 text-slate-400">{t('status.no_errors')}</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {errors.slice().reverse().map((e, i) => (
                <li key={i} className="border-b border-slate-100 pb-1">
                  <span className="font-mono">{e.name}: {e.message}</span>
                  <span className="ml-2 text-slate-400">{formatDateTime(e.at, lang)}</span>
                </li>
              ))}
            </ul>
          )}
        </details>
      </div>

      {!online && <p className="text-sm text-amber-700 dark:text-amber-300">{t('sync.offline_hint')}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {report && (
        <p className="text-sm text-slate-600">
          {t('sync.synced')} : {report.synced} · {t('sync.conflicts')} : {report.conflicts} · {t('sync.failed')} : {report.failed}
        </p>
      )}
      {intakeReport && (
        <p className="text-sm text-slate-600">
          {t('sync.intake_synced_patients')} : {intakeReport.syncedPatients}
          {' · '}{t('sync.intake_synced_encounters')} : {intakeReport.syncedEncounters}
          {' · '}{t('sync.failed')} : {intakeReport.failed + intakeReport.blocked}
        </p>
      )}

      {entries.length === 0 && intakeEntries.length === 0 && (
        <div className="card border-dashed p-10 text-center text-slate-500">{t('sync.empty')}</div>
      )}

      {intakeEntries.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">
            {t('sync.intake_section')} ({intakePending.length + intakeBlocked.length})
          </h2>
          {[...intakePending, ...intakeBlocked].map((entry) => (
            <IntakeCard
              key={entry.id}
              entry={entry}
              onRetry={async () => { await retryIntake(entry.id); await sync(); }}
              onDiscard={() => discardIntake(entry.id)}
            />
          ))}
        </div>
      )}

      {conflicts.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-red-700">{t('sync.conflicts')} ({conflicts.length})</h2>
          {conflicts.map((e) => (
            <ConflictCard key={e.id} entry={e} deps={deps} onError={setError} />
          ))}
        </div>
      )}

      {([
        ['pending', t('sync.pending'), pending],
        ['syncing', t('sync.syncing'), syncing],
        ['rejected', t('sync.rejected'), rejected],
        ['expired', t('sync.expired'), expired],
      ] as const).map(([state, label, stateEntries]) => stateEntries.length > 0 && (
        <div key={state} className="space-y-3">
          <h2 className={`text-sm font-semibold ${state === 'rejected' ? 'text-red-700' : 'text-slate-700'}`}>{label} ({stateEntries.length})</h2>
          {stateEntries.map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              onView={() => navigate(`/bases/${entry.baseId}/patients/${entry.patientId}`)}
              onRetry={async () => { await retryOutboxEntry(entry.id); await sync(); }}
              onError={setError}
            />
          ))}
        </div>
      ))}
    </section>
  );
}

async function copyEntry(entry: OutboxEntry): Promise<void> {
  if (!navigator.clipboard) throw new Error('Presse-papiers indisponible');
  await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
}

function EntryDetails({ entry }: { entry: OutboxEntry }) {
  const { t, lang } = useI18n();
  const stateLabel = entry.state === 'pending' ? t('sync.pending')
    : entry.state === 'syncing' ? t('sync.syncing')
      : entry.state === 'conflict' ? t('sync.conflicts')
        : entry.state === 'rejected' ? t('sync.rejected')
          : entry.state === 'expired' ? t('sync.expired') : t('sync.synced');
  return (
    <>
      <dl className="mb-2 grid gap-1 text-xs text-slate-500 sm:grid-cols-2">
        <div><dt className="inline font-semibold">{t('sync.state')} : </dt><dd className="inline">{stateLabel}</dd></div>
        <div><dt className="inline font-semibold">{t('sync.created_at')} : </dt><dd className="inline">{formatDateTime(entry.createdAt, lang)}</dd></div>
        <div><dt className="inline font-semibold">{t('sync.resource')} : </dt><dd className="inline font-mono">{entry.encounterId}</dd></div>
        <div><dt className="inline font-semibold">{t('sync.attempts')} : </dt><dd className="inline">{entry.attemptCount ?? 0}</dd></div>
        <div><dt className="inline font-semibold">{t('offline.expires_at')} : </dt><dd className="inline">{formatDateTime(entry.expiresAt, lang)}</dd></div>
      </dl>
      {outboxEntryRequiresOnline(entry) ? (
        <p role="alert" className="mb-2 text-xs text-red-700">{t('sync.grouped_requires_online')}</p>
      ) : entry.lastError && (
        <p role="alert" className="mb-2 text-xs text-red-700"><span className="font-semibold">{t('sync.last_error')} :</span> {entry.lastError}</p>
      )}
    </>
  );
}

function EntryCard({
  entry, onView, onRetry, onError,
}: {
  entry: OutboxEntry;
  onView: () => void;
  onRetry: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const scopeUnknown = outboxEntryRequiresOnline(entry);
  const run = async (action: () => Promise<void>, successMessage = '') => {
    setBusy(true);
    try { await action(); onError(successMessage); }
    catch (e) { onError(errorMessage(e, t('common.error'))); }
    finally { setBusy(false); }
  };
  return (
    <div className={`card p-4 text-sm ${entry.state === 'rejected' ? 'border-red-200' : ''}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-medium text-slate-700">{t('sync.encounter_edit')}</span>
        <button type="button" onClick={onView} className="text-xs text-teal-700 hover:underline">{t('sync.view_patient')}</button>
      </div>
      <EntryDetails entry={entry} />
      {/* Les valeurs en attente se lisent comme sur la fiche ; le JSON brut reste dans « Copier ». */}
      {!scopeUnknown && Object.keys(entry.data).length > 0 && (
        <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 rounded bg-slate-50 p-2 text-xs dark:bg-slate-800/60" aria-label={t('sync.pending_values')}>
          {Object.entries(entry.data).map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="break-words font-mono text-slate-500">{key}</dt>
              <dd className="break-words text-slate-700">{conflictValue(value, undefined, t('sync.unreadable_value'), lang, t)}</dd>
            </div>
          ))}
        </dl>
      )}
      {entry.reason && <p className="mt-1 text-xs italic text-slate-400">« {entry.reason} »</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {(entry.state === 'pending' || entry.state === 'rejected') && !scopeUnknown && (
          <button disabled={busy} type="button" onClick={() => void run(onRetry)} className="btn-secondary">{t('sync.retry')}</button>
        )}
        {!scopeUnknown && <button disabled={busy} type="button" onClick={() => void run(() => copyEntry(entry))} className="btn-secondary">{t('sync.copy')}</button>}
        {entry.state !== 'syncing' && (
          <button disabled={busy} type="button" onClick={() => void run(() => discardOutboxEntry(entry.id))} className="btn-secondary text-red-700">{t('sync.delete')}</button>
        )}
      </div>
    </div>
  );
}

function ConflictCard({ entry, deps, onError }: { entry: OutboxEntry; deps: FlushDeps; onError: (m: string) => void }) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); onError(''); }
    catch (e) { onError(errorMessage(e, t('common.error'))); }
    finally { setBusy(false); }
  };
  // L25 : la troisieme issue n'est PROPOSEE que si elle change quelque chose. La decision vient de
  // la fonction de domaine, pas de l'ecran : le bouton montre exactement ce que l'action ecrira.
  const merge = useMemo(() => mergeKeepBoth(entry.data, entry.serverData), [entry.data, entry.serverData]);
  const mergeable = merge.mergedKeys.length > 0;
  const scopeUnknown = outboxEntryRequiresOnline(entry);
  const rows = conflictRows(entry, undefined, mergeable ? merge.data : null);
  const unreadable = t('sync.unreadable_value');

  return (
    <div className="card border-red-200 p-4 text-sm">
      <EntryDetails entry={entry} />
      {!scopeUnknown && <p className="mb-2 text-xs text-red-700">{t('sync.conflict_explain')}</p>}
      {/* La version du gabarit n'accompagne pas le conflit : on l'annonce au lieu de laisser
          croire que les libelles affiches viennent de la bonne version. */}
      {!scopeUnknown && <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{t('sync.conflict_version_notice')} <HelpDetails>{t('sync.conflict_version_notice_details')}</HelpDetails></p>}
      {!scopeUnknown && (
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="min-w-full text-left text-xs" aria-label={t('sync.conflict_table')}>
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">{t('sync.col_field')}</th>
              <th scope="col" className="px-3 py-2 font-semibold">{t('sync.col_local')}</th>
              <th scope="col" className="px-3 py-2 font-semibold">{t('sync.col_server')}</th>
              <th scope="col" className="px-3 py-2 font-semibold">{t('sync.col_proposed')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-3 text-slate-500">{t('sync.no_diff')}</td></tr>
            ) : rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className="max-w-48 break-words px-3 py-2 font-medium text-slate-700" title={row.key}>{row.label}</th>
                <td className="max-w-64 break-words px-3 py-2 text-teal-800">{conflictValue(row.local, row.field, unreadable, lang, t)}</td>
                <td className="max-w-64 break-words px-3 py-2 text-slate-700">{conflictValue(row.server, row.field, unreadable, lang, t)}</td>
                <td className="max-w-64 break-words px-3 py-2 text-amber-900">
                  {row.proposed === undefined ? '—' : conflictValue(row.proposed, row.field, unreadable, lang, t)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      {!scopeUnknown && mergeable && (
        <p className="mt-3 text-xs text-slate-500">
          {t('sync.merged')} · {t('sync.keep_both_recovered')} : {merge.recovered}. {t('sync.keep_both_explain')}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {!scopeUnknown && <button type="button" disabled={busy} onClick={() => void run(() => resolveKeepMine(entry.id, deps))} className="btn-secondary" title={t('sync.keep_mine_hint')}>
          {t('sync.keep_mine')}
        </button>}
        {!scopeUnknown && mergeable && (
          <button type="button" disabled={busy} onClick={() => void run(() => resolveKeepBoth(entry.id, deps))} className="btn-secondary" title={t('sync.keep_both_hint')}>
            {t('sync.keep_both')}
          </button>
        )}
        {!scopeUnknown && <button type="button" disabled={busy} onClick={() => void run(() => resolveKeepServer(entry.id))} className="btn-secondary" title={t('sync.keep_server_hint')}>
          {t('sync.keep_server')}
        </button>}
        {!scopeUnknown && <button type="button" disabled={busy} onClick={() => void run(() => copyEntry(entry))} className="btn-secondary">{t('sync.copy')}</button>}
        <button type="button" disabled={busy} onClick={() => void run(() => discardOutboxEntry(entry.id))} className="btn-secondary text-red-700" title={t('sync.delete_hint')}>{t('sync.delete')}</button>
      </div>
    </div>
  );
}

// Carte d'une CREATION preparee hors-ligne (patient ou rencontre dependante).
// L'identite affichee vient de la file cloisonnee locale ; le serveur reste seul juge
// a la synchronisation (doublons, droits, collisions -> rejet visible, jamais silencieux).
function IntakeCard({ entry, onRetry, onDiscard }: {
  entry: IntakeEntry;
  onRetry: () => Promise<void>;
  onDiscard: (entryId: string) => Promise<number>;
}) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); } finally { setBusy(false); }
  };
  const title = entry.kind === 'patient_create' ? t('sync.intake_patient') : t('sync.intake_encounter');
  const label = entry.state === 'conflict' ? t('sync.conflicts')
    : entry.state === 'rejected' ? t('sync.rejected')
      : entry.state === 'expired' ? t('sync.expired')
        : entry.state === 'blocked' ? t('sync.intake_blocked')
          : entry.state === 'succeeded' ? t('sync.synced') : t('sync.pending');
  return (
    <div className={`card p-4 text-sm ${entry.state === 'rejected' || entry.state === 'blocked' || entry.state === 'conflict' ? 'border-red-200' : ''}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-medium text-slate-700">{title}</span>
        <span className="badge bg-slate-100 text-slate-600">{label}</span>
      </div>
      {entry.kind === 'patient_create' ? (
        <p className="font-mono text-xs text-slate-500">
          {entry.payload.code}{entry.payload.fullName ? ` · ${entry.payload.fullName}` : ''}
          {entry.payload.dateOfBirth ? ` · ${formatDate(entry.payload.dateOfBirth, lang)}` : ''}
        </p>
      ) : (
        <p className="text-xs text-slate-500">{t(`encountertype.${entry.payload.encounterType}` as MessageKey)} · {entry.payload.encounterDate ? formatDate(entry.payload.encounterDate, lang) : '—'}</p>
      )}
      <dl className="mt-2 grid gap-1 text-xs text-slate-500 sm:grid-cols-2">
        <div><dt className="inline font-semibold">{t('sync.attempts')} : </dt><dd className="inline">{entry.attemptCount ?? 0}</dd></div>
        <div><dt className="inline font-semibold">{t('offline.expires_at')} : </dt><dd className="inline">{formatDateTime(entry.expiresAt, lang)}</dd></div>
      </dl>
      {entry.lastError && <p role="alert" className="mt-1 text-xs text-red-700"><span className="font-semibold">{t('sync.last_error')} :</span> {t(intakeErrorKey(entry.lastError))}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {(entry.state === 'pending' || entry.state === 'rejected') && (
          <button disabled={busy} type="button" onClick={() => void run(onRetry)} className="btn-secondary">{t('sync.retry')}</button>
        )}
        {!confirming && entry.state !== 'syncing' && (
          <button disabled={busy} type="button" onClick={() => setConfirming(true)} className="btn-secondary text-red-700">{t('sync.delete')}</button>
        )}
        {confirming && (
          <>
            <button disabled={busy} type="button" onClick={() => void run(() => onDiscard(entry.id).then(() => undefined))} className="btn-secondary text-red-700">
              {t(entry.kind === 'patient_create' ? 'sync.intake_delete_patient_confirm' : 'sync.intake_delete_confirm')}
            </button>
            <button disabled={busy} type="button" onClick={() => setConfirming(false)} className="btn-secondary">{t('common.cancel')}</button>
          </>
        )}
      </div>
    </div>
  );
}
