// Lecture assistee d'une feuille papier dans le poste de curation (spec « dossier papier vers
// fiche », parcours A). Le curateur choisit la photo d'une feuille imprimee AVEC ses reperes ;
// le navigateur la redresse et decoupe les zones, la fonction serveur les lit, et chaque
// proposition s'affiche a cote de sa decoupe. Rien n'entre dans le brouillon sans « Confirmer » ;
// le brouillon s'enregistre ensuite comme d'habitude, et la finalisation reste inchangee.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n, useErrorMessage } from '../../i18n/useI18n';
import type { MessageKey } from '../../i18n/messages';
import { usePaperReadingRepository } from '../../data/RepositoryProvider';
import type { PaperProposal, ProposalOutcome, ReviewStatus } from '../../data/paperReading';
import type { DraftEncounter } from '../../data/curation';
import type { TemplateCommonLayout, TemplateField, TemplateSection, ValidationRule } from '../../data/types';
import { loadPaperLabels } from '../../domain/paperLabels';
import { candidateLayouts, type MarkedLayout, type PaperLabels, type PaperLocale } from '../../domain/paperReading';
import { displayOptionValue } from '../../domain/fieldOptions';
import { missingCodeOf } from '../../domain/validation';
import { MAX_ZONES_PER_REQUEST, chunk, sameDraftValue } from './paperReadingValues';
import type { PaperPhotoFailure, PreparedPage } from '../../lib/paperPhoto';

export interface PaperReadingDocument {
  id: string;
  label: string | null;
  storagePath: string;
  mimeType: string | null;
  readable: boolean;
}

export interface PaperReadingPanelProps {
  taskId: string;
  documents: readonly PaperReadingDocument[];
  /** URL signee du document (auditee cote serveur). */
  loadDocument(document: PaperReadingDocument): Promise<string | null>;
  onDocumentRead?(document: PaperReadingDocument): void;
  fields: readonly TemplateField[];
  sections: readonly TemplateSection[];
  rules: readonly ValidationRule[];
  commonLayout?: TemplateCommonLayout;
  encounters: readonly DraftEncounter[];
  /** Faux pour un cas de portee « rencontre » : les donnees permanentes n'y sont pas saisies. */
  patientAllowed: boolean;
  /** Valeur actuelle du brouillon pour ce champ (rencontre choisie pour un champ de rencontre). */
  valueOf(field: TemplateField, encounterIndex: number): unknown;
  /** Ecrit la valeur confirmee dans le brouillon local (pas encore enregistre). */
  onApply(field: TemplateField, value: unknown, encounterIndex: number): void;
  /** Injectable pour les tests : preparation de la photo dans le navigateur. */
  preparePhoto?(photo: Blob, layouts: readonly MarkedLayout[]): Promise<{ ok: true; page: PreparedPage } | { ok: false; reason: PaperPhotoFailure }>;
  /** Injectable pour les tests : libelles imprimes par langue. */
  loadLabels?(fields: readonly TemplateField[]): Promise<Record<PaperLocale, PaperLabels>>;
}

interface Row {
  proposalId: string | null;
  fieldKey: string;
  outcome: ProposalOutcome;
  value: unknown;
  reason: string | null;
  status: ReviewStatus;
  previewUrl: string | null;
  /** Ou la valeur confirmee a ete posee, pour reperer une correction ensuite. */
  applied: { encounterIndex: number; value: unknown } | null;
}

type Phase = 'idle' | 'preparing' | 'reading' | 'done';

const KNOWN_REASONS = new Set([
  'annee_ambigue', 'case_inattendue', 'case_inconnue', 'contradiction', 'date_impossible', 'desaccord',
  'ecrit_hors_case', 'format', 'heure_impossible', 'hors_bornes', 'illisible', 'lecture_manquante', 'plusieurs_cases',
]);

async function defaultPrepare(photo: Blob, layouts: readonly MarkedLayout[]) {
  const { preparePaperPhoto } = await import('../../lib/paperPhoto');
  return preparePaperPhoto(photo, layouts);
}

export function PaperReadingPanel(props: PaperReadingPanelProps) {
  const { taskId, documents, fields, sections, rules, commonLayout, encounters, valueOf, onApply } = props;
  const { t } = useI18n();
  const tf = (key: MessageKey, values: Record<string, string | number>) =>
    Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), t(key));
  const msg = useErrorMessage();
  const repository = usePaperReadingRepository();
  const images = useMemo(() => documents.filter((d) => d.readable && (d.mimeType ?? '').startsWith('image/')), [documents]);
  const [documentId, setDocumentId] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const [pageInfo, setPageInfo] = useState<{ page: number; total: number } | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [encounterIndex, setEncounterIndex] = useState(0);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const fieldByKey = useMemo(() => new Map(fields.map((f) => [f.fieldKey, f])), [fields]);
  const selected = images.find((d) => d.id === documentId) ?? images[0] ?? null;
  // Ordre du formulaire, lu par la reprise ci-dessous sans la relancer a chaque rendu : la base
  // rend les propositions sans ordre, et une proposition decidee repasse en fin de liste.
  const fieldRank = useRef(new Map<string, number>());
  useEffect(() => {
    fieldRank.current = new Map(fields.map((f, index) => [f.fieldKey, index]));
  }, [fields]);

  // Dernier ensemble de propositions deja lu pour ce cas : les decisions survivent au rechargement.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const readings = await repository.listReadings(taskId);
        const [latest] = readings;
        if (!latest) return;
        // Une page de plus de MAX_ZONES_PER_REQUEST zones est lue en plusieurs envois, chacun
        // enregistre comme une lecture : reprendre toutes les lectures de cette page. La plus
        // recente l'emporte pour un champ lu plusieurs fois (la page a pu etre relue).
        const samePage = readings.filter((r) => r.documentId === latest.documentId && r.page === latest.page);
        const lists = await Promise.all(samePage.map((r) => repository.listProposals(r.id)));
        if (cancelled) return;
        const byField = new Map<string, PaperProposal>();
        for (const list of lists) {
          for (const p of list) if (!byField.has(p.fieldKey)) byField.set(p.fieldKey, p);
        }
        const proposals = [...byField.values()];
        const rank = (key: string) => fieldRank.current.get(key) ?? Number.MAX_SAFE_INTEGER;
        const ordered = [...proposals].sort((a, b) => rank(a.fieldKey) - rank(b.fieldKey));
        setRows(ordered.map((p) => ({
          proposalId: p.id, fieldKey: p.fieldKey, outcome: p.outcome, value: p.value, reason: p.reason,
          status: p.reviewStatus, previewUrl: null, applied: null,
        })));
        setPageInfo({ page: latest.page, total: 0 });
        setPhase('done');
      } catch {
        // Pas de lecture anterieure visible : l'ecran reste a l'etat initial.
      }
    })();
    return () => { cancelled = true; };
  }, [repository, taskId]);

  // Les decoupes affichees sont des URL locales : les liberer a la lecture suivante et en quittant.
  const previews = useRef<string[]>([]);
  const replacePreviews = useCallback((urls: string[]) => {
    for (const url of previews.current) URL.revokeObjectURL(url);
    previews.current = urls;
  }, []);
  useEffect(() => () => replacePreviews([]), [replacePreviews]);

  const review = useCallback(async (updates: { id: string; status: ReviewStatus }[]) => {
    try {
      await repository.reviewProposals(taskId, updates);
    } catch (error) {
      setProblem(msg(error));
    }
  }, [repository, taskId, msg]);

  // Une valeur confirmee puis modifiee a la main devient « corrigee » (et inversement).
  useEffect(() => {
    const changes: { id: string; status: ReviewStatus }[] = [];
    const next = rows.map((row) => {
      if (!row.applied || !row.proposalId || (row.status !== 'accepted' && row.status !== 'corrected')) return row;
      const field = fieldByKey.get(row.fieldKey);
      if (!field) return row;
      const status: ReviewStatus = sameDraftValue(valueOf(field, row.applied.encounterIndex), row.applied.value) ? 'accepted' : 'corrected';
      if (status === row.status) return row;
      changes.push({ id: row.proposalId, status });
      return { ...row, status };
    });
    if (changes.length > 0) {
      setRows(next);
      void review(changes);
    }
  }, [rows, valueOf, fieldByKey, review]);

  async function readPhoto() {
    if (!selected) return;
    setProblem(null);
    setPhase('preparing');
    try {
      const url = await props.loadDocument(selected);
      if (!url) throw new Error(t('paperread.photo_unavailable'));
      props.onDocumentRead?.(selected);
      const photo = await (await fetch(url)).blob();
      const labels = await (props.loadLabels ?? loadPaperLabels)(fields);
      const layouts = candidateLayouts({ fields, sections, rules, commonLayout: commonLayout ?? null }, labels);
      const prepared = await (props.preparePhoto ?? defaultPrepare)(photo, layouts);
      if (!prepared.ok) {
        replacePreviews([]);
        setProblem(t(`paperread.failure_${prepared.reason}` as MessageKey));
        setPhase('idle');
        return;
      }
      const page = prepared.page;
      setPhase('reading');
      const collected: Row[] = [];
      for (const zones of chunk(page.zones, MAX_ZONES_PER_REQUEST)) {
        const result = await repository.readPage({
          taskId, documentId: selected.id, page: page.page, layout: page.layout,
          homography: page.homography, reprojectionMm: page.reprojectionMm,
          zones: zones.map((z) => ({ fieldKey: z.fieldKey, image: z.image })),
        });
        const ids = new Map((await repository.listProposals(result.readingId)).map((p) => [p.fieldKey, p.id]));
        for (const r of result.results) {
          collected.push({
            proposalId: ids.get(r.fieldKey) ?? null, fieldKey: r.fieldKey, outcome: r.outcome, value: r.value,
            reason: r.reason, status: 'pending',
            previewUrl: zones.find((z) => z.fieldKey === r.fieldKey)?.previewUrl ?? null, applied: null,
          });
        }
      }
      replacePreviews(page.zones.map((z) => z.previewUrl));
      setRows(collected);
      setPageInfo({ page: page.page, total: page.totalPages });
      setPhase('done');
    } catch (error) {
      const code = (error as { code?: string | null } | null)?.code;
      setProblem(code === 'READER_UNAVAILABLE' ? t('paperread.reader_unavailable') : msg(error));
      setPhase('idle');
    }
  }

  function targetFor(field: TemplateField): number | null {
    if (field.scope !== 'encounter') return props.patientAllowed ? 0 : null;
    return encounters.length > 0 ? Math.min(encounterIndex, encounters.length - 1) : null;
  }

  function decide(row: Row, status: 'accepted' | 'dismissed') {
    const field = fieldByKey.get(row.fieldKey);
    let applied: Row['applied'] = null;
    if (status === 'accepted') {
      const target = field ? targetFor(field) : null;
      if (!field || target === null) return;
      onApply(field, row.value, target);
      applied = { encounterIndex: target, value: row.value };
    }
    setRows((list) => list.map((r) => (r.fieldKey === row.fieldKey ? { ...r, status, applied } : r)));
    if (row.proposalId) void review([{ id: row.proposalId, status }]);
  }

  function focusNext(after: string) {
    const pending = rows.filter((r) => r.outcome === 'proposed' && r.status === 'pending' && r.fieldKey !== after);
    const index = rows.findIndex((r) => r.fieldKey === after);
    const next = pending.find((r) => rows.indexOf(r) > index) ?? pending[0];
    if (next) rowRefs.current.get(next.fieldKey)?.focus();
  }

  function onRowKey(event: KeyboardEvent<HTMLLIElement>, row: Row) {
    if (event.target !== event.currentTarget || row.outcome !== 'proposed' || row.status !== 'pending') return;
    if (event.key === 'Enter') {
      event.preventDefault();
      decide(row, 'accepted');
      focusNext(row.fieldKey);
    }
  }

  function display(field: TemplateField | undefined, value: unknown): string {
    const missing = missingCodeOf(value);
    if (missing) return t(`missing.${missing}` as MessageKey);
    if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no');
    if (field && (field.type === 'select' || field.type === 'multiselect')) return displayOptionValue(field, value);
    return Array.isArray(value) ? value.join(', ') : String(value ?? '');
  }

  const hasEncounterRows = rows.some((r) => fieldByKey.get(r.fieldKey)?.scope === 'encounter');
  const pendingCount = rows.filter((r) => r.outcome === 'proposed' && r.status === 'pending').length;
  const busy = phase === 'preparing' || phase === 'reading';

  return (
    <section aria-labelledby="paper-reading-title" className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/40 p-4 shadow-sm dark:border-sky-800 dark:bg-sky-950/30">
      <div>
        <h2 id="paper-reading-title" className="text-sm font-semibold text-sky-900 dark:text-sky-100">{t('paperread.title')}</h2>
        <p className="text-xs text-slate-600 dark:text-slate-300">{t('paperread.hint')}</p>
      </div>
      {images.length === 0 ? (
        <p className="text-xs text-slate-500">{t('paperread.no_photo')}</p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-600 dark:text-slate-300">
            {t('paperread.photo')}
            <select
              className="input mt-1 block min-w-48"
              value={selected?.id ?? ''}
              onChange={(e) => setDocumentId(e.target.value)}
              disabled={busy}
            >
              {images.map((d) => <option key={d.id} value={d.id}>{d.label ?? d.storagePath}</option>)}
            </select>
          </label>
          <button type="button" className="btn-primary" disabled={busy || !selected} onClick={() => void readPhoto()}>
            {phase === 'preparing' ? t('paperread.preparing') : phase === 'reading' ? t('paperread.reading') : t('paperread.read')}
          </button>
        </div>
      )}
      {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}

      {phase === 'done' && (
        <div className="space-y-2">
          <p role="status" className="text-xs text-slate-600 dark:text-slate-300">
            {pageInfo && pageInfo.total > 0
              ? tf('paperread.summary', { page: pageInfo.page, total: pageInfo.total, pending: pendingCount })
              : tf('paperread.summary_previous', { pending: pendingCount })}
          </p>
          {hasEncounterRows && (
            encounters.length === 0 ? (
              <p className="text-xs text-amber-800">{t('paperread.no_encounter')}</p>
            ) : (
              <label className="block text-xs text-slate-600 dark:text-slate-300">
                {t('paperread.encounter_target')}
                <select className="input mt-1 block" value={Math.min(encounterIndex, encounters.length - 1)} onChange={(e) => setEncounterIndex(Number(e.target.value))}>
                  {encounters.map((enc, i) => (
                    <option key={i} value={i}>{tf('paperread.encounter_option', { n: i + 1, date: enc.encounter_date || '—' })}</option>
                  ))}
                </select>
              </label>
            )
          )}
          <ul className="divide-y divide-sky-100 rounded-xl border border-sky-100 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {rows.map((row) => {
              const field = fieldByKey.get(row.fieldKey);
              const actionable = row.outcome === 'proposed' && row.status === 'pending';
              const blocked = actionable && (!field || targetFor(field) === null);
              return (
                <li
                  key={row.fieldKey}
                  ref={(el) => { if (el) rowRefs.current.set(row.fieldKey, el); else rowRefs.current.delete(row.fieldKey); }}
                  tabIndex={actionable ? 0 : -1}
                  onKeyDown={(e) => onRowKey(e, row)}
                  data-paper-proposal={row.fieldKey}
                  className="grid gap-2 p-3 focus:outline-2 focus:outline-sky-500 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-center"
                >
                  <div className="min-w-0">
                    {row.previewUrl
                      ? <img src={row.previewUrl} alt={tf('paperread.crop_alt', { field: field?.label ?? row.fieldKey })} className="max-h-24 w-full rounded border border-slate-200 bg-white object-contain" />
                      : <span className="text-xs text-slate-400">{t('paperread.no_crop')}</span>}
                  </div>
                  <div className="min-w-0 text-sm">
                    <div className="font-medium text-slate-800 dark:text-slate-100">{field?.label ?? row.fieldKey}</div>
                    {row.outcome === 'proposed' && <div className="text-slate-700 dark:text-slate-200">{tf('paperread.proposed', { value: display(field, row.value) })}</div>}
                    {row.outcome === 'blank' && <div className="text-slate-500">{t('paperread.blank')}</div>}
                    {row.outcome === 'none' && (
                      <div className="text-amber-800 dark:text-amber-200">
                        {t('paperread.none')} {t((KNOWN_REASONS.has(row.reason ?? '') ? `paperread.reason_${row.reason}` : 'paperread.reason_other') as MessageKey)}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {actionable ? (
                      <>
                        <button type="button" className="btn-primary text-xs" disabled={blocked} onClick={() => { decide(row, 'accepted'); focusNext(row.fieldKey); }}>
                          {t('paperread.confirm')}
                        </button>
                        <button type="button" className="btn-ghost text-xs" onClick={() => decide(row, 'dismissed')}>{t('paperread.dismiss')}</button>
                      </>
                    ) : row.outcome === 'proposed' ? (
                      <span className="badge">{t(`paperread.status_${row.status}` as MessageKey)}</span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {pendingCount > 0 && <p className="text-xs text-slate-500">{t('paperread.keyboard_hint')}</p>}
        </div>
      )}
    </section>
  );
}
