// Lecture assistee d'une feuille papier dans le poste de curation (spec « dossier papier vers
// fiche », parcours A). Le curateur choisit la photo d'une feuille imprimee AVEC ses reperes ;
// le navigateur la redresse et decoupe les zones, la fonction serveur les lit, et chaque
// proposition s'affiche a cote de sa decoupe. Rien n'entre dans le brouillon sans « Confirmer » ;
// le brouillon s'enregistre ensuite comme d'habitude, et la finalisation reste inchangee.
//
// Le meme panneau sert la SAISIE DIRECTE d'une fiche (prop `entry`), sans curateur : la photo est
// prise ou choisie sur l'appareil et n'en sort pas ; seules les decoupes des champs de l'ecran
// partent a la lecture, et la personne qui saisit confirme elle-meme chaque valeur. Hors ligne, le
// panneau le dit et la saisie a la main reste entiere.
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n, useErrorMessage } from '../../i18n/useI18n';
import type { MessageKey } from '../../i18n/messages';
import { usePaperReadingRepository } from '../../data/RepositoryProvider';
import type { PaperProposal, ProposalOutcome, ReviewStatus } from '../../data/paperReading';
import type { DraftEncounter } from '../../data/curation';
import type { TemplateCommonLayout, TemplateField, TemplateSection, ValidationRule } from '../../data/types';
import { loadPaperLabels } from '../../domain/paperLabels';
import { candidateLayouts, normalizePageCode, type MarkedLayout, type PaperLabels, type PaperLocale } from '../../domain/paperReading';
import { displayOptionValue } from '../../domain/fieldOptions';
import { missingCodeOf } from '../../domain/validation';
import { MAX_ZONES_PER_REQUEST, chunk, sameDraftValue } from './paperReadingValues';
import type { PaperPhotoFailure, PreparedPage, PreparedZone } from '../../lib/paperPhoto';
import type { ReadPageResult } from '../../data/paperReading';

export interface PaperReadingDocument {
  id: string;
  label: string | null;
  storagePath: string;
  mimeType: string | null;
  readable: boolean;
}

/** Saisie directe d'une fiche : ce qui remplace le cas et ses documents. */
export interface PaperEntryTarget {
  baseId: string;
  /** Version du formulaire affichee : le serveur refuse si ce n'est plus la version courante. */
  templateVersionId: string;
  scope: 'patient' | 'encounter';
  online: boolean;
  /** Champs que l'ecran laisse saisir maintenant : seules leurs decoupes partent a la lecture. */
  fillableKeys: ReadonlySet<string>;
  /** Chaque lecture enregistree, pour la rattacher ensuite a la fiche creee. */
  onReading?(readingId: string): void;
  /** Photos choisies avant l'ouverture de l'ecran, lues des l'affichage. */
  initialPhotos?: readonly Blob[];
  /** Nombre de ces photos que cette fiche a utilisees (une, ou toutes ses pages). */
  onPhotosUsed?(count: number): void;
  /** Ligne posee devant le bouton (position dans les photos, passer, arreter). */
  header?: ReactNode;
}

interface CurationSource {
  entry?: undefined;
  taskId: string;
  documents: readonly PaperReadingDocument[];
  /** URL signee du document (auditee cote serveur). */
  loadDocument(document: PaperReadingDocument): Promise<string | null>;
  onDocumentRead?(document: PaperReadingDocument): void;
}

interface EntrySource {
  entry: PaperEntryTarget;
  taskId?: undefined;
  documents?: undefined;
  loadDocument?: undefined;
  onDocumentRead?: undefined;
}

export type PaperReadingPanelProps = (CurationSource | EntrySource) & {
  /** Tous les champs du formulaire : ils redonnent la mise en page imprimee. */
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
};

interface Row {
  proposalId: string | null;
  readingId: string | null;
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

const NO_DOCUMENTS: readonly PaperReadingDocument[] = [];

export function PaperReadingPanel(props: PaperReadingPanelProps) {
  const { taskId, fields, sections, rules, commonLayout, encounters, valueOf, onApply, entry } = props;
  const documents = props.documents ?? NO_DOCUMENTS;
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
  const [elsewhere, setElsewhere] = useState(0);
  const [pagesNote, setPagesNote] = useState<string | null>(null);
  const rowsRef = useRef<Row[]>([]);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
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
    if (!taskId) return;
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
          proposalId: p.id, readingId: p.readingId, fieldKey: p.fieldKey, outcome: p.outcome, value: p.value, reason: p.reason,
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

  const review = useCallback(async (updates: { id: string; readingId: string | null; status: ReviewStatus }[]) => {
    try {
      if (taskId) {
        await repository.reviewProposals(taskId, updates.map(({ id, status }) => ({ id, status })));
        return;
      }
      // Saisie : une decision par lecture (une page longue peut en compter plusieurs).
      const byReading = new Map<string, { id: string; status: ReviewStatus }[]>();
      for (const { id, readingId, status } of updates) {
        if (!readingId) continue;
        byReading.set(readingId, [...(byReading.get(readingId) ?? []), { id, status }]);
      }
      for (const [readingId, list] of byReading) await repository.reviewEntryProposals(readingId, list);
    } catch (error) {
      setProblem(msg(error));
    }
  }, [repository, taskId, msg]);

  // Une valeur confirmee puis modifiee a la main devient « corrigee » (et inversement).
  useEffect(() => {
    const changes: { id: string; readingId: string | null; status: ReviewStatus }[] = [];
    const next = rows.map((row) => {
      if (!row.applied || !row.proposalId || (row.status !== 'accepted' && row.status !== 'corrected')) return row;
      const field = fieldByKey.get(row.fieldKey);
      if (!field) return row;
      const status: ReviewStatus = sameDraftValue(valueOf(field, row.applied.encounterIndex), row.applied.value) ? 'accepted' : 'corrected';
      if (status === row.status) return row;
      changes.push({ id: row.proposalId, readingId: row.readingId, status });
      return { ...row, status };
    });
    if (changes.length > 0) {
      setRows(next);
      void review(changes);
    }
  }, [rows, valueOf, fieldByKey, review]);

  // Mises en page imprimables du formulaire, calculees une fois pour ces champs.
  const layoutCache = useRef<{ fields: readonly TemplateField[]; layouts: Promise<MarkedLayout[]> } | null>(null);
  function layouts(): Promise<MarkedLayout[]> {
    if (layoutCache.current?.fields !== fields) {
      const promise = (async () => {
        const labels = await (props.loadLabels ?? loadPaperLabels)(fields);
        return candidateLayouts({ fields, sections, rules, commonLayout: commonLayout ?? null }, labels);
      })();
      // Un echec ne reste pas en cache : la tentative suivante recalcule.
      promise.catch(() => { if (layoutCache.current?.layouts === promise) layoutCache.current = null; });
      layoutCache.current = { fields, layouts: promise };
    }
    return layoutCache.current.layouts;
  }

  const failureText = (reason: PaperPhotoFailure) =>
    t((entry && reason === 'unknown_layout' ? 'paperread.entry_failure_unknown_layout' : `paperread.failure_${reason}`) as MessageKey);

  function showError(error: unknown) {
    const code = (error as { code?: string | null } | null)?.code;
    setProblem(code === 'READER_UNAVAILABLE' ? t('paperread.reader_unavailable')
      : code === 'VERSION_CHANGED' ? t('paperread.version_changed') : msg(error));
  }

  /**
   * Lit une page deja redressee. Saisie : seuls les champs de cet ecran partent a la lecture ;
   * les autres restent sur l'appareil. Rend faux si rien n'est a lire sur cette page.
   */
  async function readPreparedPage(page: PreparedPage): Promise<boolean> {
    const sent: PreparedZone[] = entry ? page.zones.filter((z) => entry.fillableKeys.has(z.fieldKey)) : page.zones;
    if (entry) {
      const unsent = page.zones.filter((z) => !entry.fillableKeys.has(z.fieldKey));
      for (const z of unsent) URL.revokeObjectURL(z.previewUrl);
      setElsewhere((count) => count + unsent.length);
      if (sent.length === 0) return false;
    }
    setPhase('reading');
    const collected: Row[] = [];
    for (const zones of chunk(sent, MAX_ZONES_PER_REQUEST)) {
      const common = {
        page: page.page, layout: page.layout, homography: page.homography, reprojectionMm: page.reprojectionMm,
        zones: zones.map((z) => ({ fieldKey: z.fieldKey, image: z.image })),
      };
      const result: ReadPageResult = entry
        ? await repository.readEntryPage({ ...common, baseId: entry.baseId, templateVersionId: entry.templateVersionId, scope: entry.scope })
        : await repository.readPage({ ...common, taskId: taskId!, documentId: selected!.id });
      entry?.onReading?.(result.readingId);
      const proposals = entry ? await repository.listEntryProposals(result.readingId) : await repository.listProposals(result.readingId);
      const ids = new Map(proposals.map((p) => [p.fieldKey, p.id]));
      for (const r of result.results) {
        collected.push({
          proposalId: ids.get(r.fieldKey) ?? null, readingId: result.readingId, fieldKey: r.fieldKey, outcome: r.outcome,
          value: r.value, reason: r.reason, status: 'pending',
          previewUrl: zones.find((z) => z.fieldKey === r.fieldKey)?.previewUrl ?? null, applied: null,
        });
      }
    }
    if (entry) {
      // Plusieurs pages d'une meme fiche : une nouvelle lecture d'un champ remplace l'ancienne,
      // les autres restent (et leurs decoupes aussi).
      previews.current = [...previews.current, ...sent.map((z) => z.previewUrl)];
      const keys = new Set(collected.map((r) => r.fieldKey));
      const rank = (key: string) => fieldRank.current.get(key) ?? Number.MAX_SAFE_INTEGER;
      setRows((list) => [...list.filter((r) => !keys.has(r.fieldKey)), ...collected].sort((a, b) => rank(a.fieldKey) - rank(b.fieldKey)));
    } else {
      replacePreviews(page.zones.map((z) => z.previewUrl));
      setRows(collected);
    }
    // Saisie : nombre de pages lues pour cette fiche ; curation : numero de la page lue.
    setPageInfo((info) => entry ? { page: (info?.page ?? 0) + 1, total: page.totalPages } : { page: page.page, total: page.totalPages });
    return true;
  }

  /** Curation : la photo deposee dans le cas. */
  async function readPhoto() {
    if (!selected) return;
    setProblem(null);
    setPhase('preparing');
    try {
      const url = await props.loadDocument!(selected);
      if (!url) throw new Error(t('paperread.photo_unavailable'));
      props.onDocumentRead?.(selected);
      const photo = await (await fetch(url)).blob();
      const prepared = await (props.preparePhoto ?? defaultPrepare)(photo, await layouts());
      if (!prepared.ok) {
        replacePreviews([]);
        setProblem(failureText(prepared.reason));
        setPhase('idle');
        return;
      }
      await readPreparedPage(prepared.page);
      setPhase('done');
    } catch (error) {
      showError(error);
      setPhase('idle');
    }
  }

  /**
   * Saisie : photos de l'appareil. Avec `grouped`, les photos choisies ensemble sont les pages
   * d'UNE fiche quand le formulaire a plusieurs pages (doublon refuse, manque signale) ; pour
   * un formulaire d'une page, seule la premiere photo est lue : une photo, une fiche.
   * Rend le nombre de photos utilisees par cette fiche.
   */
  async function readEntry(photos: readonly Blob[], grouped: boolean): Promise<number> {
    if (!entry || photos.length === 0 || !entry.online) return 0;
    setProblem(null);
    setPagesNote(null);
    setElsewhere(0);
    setPhase('preparing');
    let readSomething = false;
    const settle = () => setPhase(readSomething || rowsRef.current.length > 0 ? 'done' : 'idle');
    try {
      const prepare = props.preparePhoto ?? defaultPrepare;
      const candidates = await layouts();
      const first = await prepare(photos[0], candidates);
      if (!first.ok) {
        setProblem(failureText(first.reason));
        settle();
        return 1;
      }
      if (first.page.code) URL.revokeObjectURL(first.page.code.previewUrl);
      if (!grouped || first.page.totalPages === 1 || photos.length === 1) {
        readSomething = await readPreparedPage(first.page);
        if (!readSomething) setProblem(t('paperread.entry_nothing_here'));
        settle();
        return 1;
      }
      // Formulaire de plusieurs pages : toutes les photos choisies forment cette fiche.
      const pages: PreparedPage[] = [first.page];
      for (let i = 1; i < photos.length; i += 1) {
        const prepared = await prepare(photos[i], candidates);
        if (!prepared.ok) {
          setProblem(tf('paperread.batch_photo_failed', { n: i + 1, reason: failureText(prepared.reason) }));
          settle();
          return photos.length;
        }
        pages.push(prepared.page);
      }
      const sameForm = pages.every((p) => p.totalPages === first.page.totalPages
        && p.layout.scope === first.page.layout.scope && p.layout.density === first.page.layout.density
        && p.layout.orientation === first.page.layout.orientation && p.layout.locale === first.page.layout.locale);
      if (!sameForm) {
        setProblem(t('paperread.batch_mixed_forms'));
        settle();
        return photos.length;
      }
      const numbers = pages.map((p) => p.page);
      const duplicated = [...new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i))].sort((a, b) => a - b);
      if (duplicated.length > 0) {
        // Deux photos de la meme page : peut-etre deux patients. Rien n'est lu.
        setProblem(tf('paperread.batch_duplicate_pages', { pages: duplicated.join(', ') }));
        settle();
        return photos.length;
      }
      const notes: string[] = [];
      const missing = Array.from({ length: first.page.totalPages }, (_, i) => i + 1).filter((n) => !numbers.includes(n));
      if (missing.length > 0) notes.push(tf('paperread.batch_missing_pages', { pages: missing.join(', ') }));
      // Code patient ecrit sur chaque page : deux codes differents, et rien n'est lu.
      const withCode = pages.filter((p) => p.code);
      for (const p of pages) if (p.code) URL.revokeObjectURL(p.code.previewUrl);
      if (withCode.length >= 2) {
        const results = await repository.readEntryCodes({
          baseId: entry.baseId, templateVersionId: entry.templateVersionId, scope: entry.scope,
          page: first.page.page, layout: first.page.layout, homography: first.page.homography, reprojectionMm: first.page.reprojectionMm,
          zones: withCode.map((p) => ({ fieldKey: `__code_${p.page}`, image: p.code!.image })),
        });
        const codeOf = new Map(withCode.map((p) => {
          const r = results.find((x) => x.fieldKey === `__code_${p.page}`);
          return [p.page, r?.outcome === 'proposed' ? normalizePageCode(r.value) : null] as const;
        }));
        const read = [...codeOf].filter(([, code]) => code !== null).sort((a, b) => a[0] - b[0]);
        if (new Set(read.map(([, code]) => code)).size > 1) {
          setProblem(tf('paperread.batch_codes_differ', { codes: read.map(([n, code]) => `${n} : ${code}`).join(', ') }));
          settle();
          return photos.length;
        }
        const unread = [...codeOf].filter(([, code]) => code === null).map(([n]) => n).sort((a, b) => a - b);
        if (unread.length > 0) notes.push(tf('paperread.batch_code_unread', { pages: unread.join(', ') }));
      }
      if (notes.length > 0) setPagesNote(notes.join(' '));
      let read = 0;
      for (const page of [...pages].sort((a, b) => a.page - b.page)) {
        if (await readPreparedPage(page)) { read += 1; readSomething = true; }
      }
      if (read === 0) setProblem(t('paperread.entry_nothing_here'));
      settle();
      return photos.length;
    } catch (error) {
      showError(error);
      settle();
      return photos.length;
    }
  }

  // Photos choisies avant l'ouverture de l'ecran (bouton « + » de la base) : lues une fois.
  const initialRead = useRef(false);
  useEffect(() => {
    const photos = entry?.initialPhotos;
    if (initialRead.current || !photos || photos.length === 0) return;
    initialRead.current = true;
    void readEntry(photos, true).then((used) => entry?.onPhotosUsed?.(used));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule lecture, a l'ouverture
  }, []);

  function onPhotoPicked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Meme photo choisie deux fois : le champ doit pouvoir la redonner.
    event.target.value = '';
    if (file) void readEntry([file], false);
  }

  function targetFor(field: TemplateField): number | null {
    if (entry) return entry.fillableKeys.has(field.fieldKey) ? 0 : null;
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
    if (row.proposalId) void review([{ id: row.proposalId, readingId: row.readingId, status }]);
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

  // En saisie, la rencontre est celle de l'ecran : aucun choix a faire.
  const hasEncounterRows = !entry && rows.some((r) => fieldByKey.get(r.fieldKey)?.scope === 'encounter');
  const pendingCount = rows.filter((r) => r.outcome === 'proposed' && r.status === 'pending').length;
  const busy = phase === 'preparing' || phase === 'reading';

  // Saisie : un seul petit bouton tant que rien n'est lu ; hors ligne, rien (saisie a la main).
  if (entry && !entry.online) return null;

  return (
    <section
      aria-labelledby={entry ? undefined : 'paper-reading-title'}
      aria-label={entry ? t('paperread.entry_title') : undefined}
      className={entry
        ? 'space-y-2'
        : 'space-y-3 rounded-2xl border border-sky-200 bg-sky-50/40 p-4 shadow-sm dark:border-sky-800 dark:bg-sky-950/30'}
    >
      {!entry && (
        <div>
          <h2 id="paper-reading-title" className="text-sm font-semibold text-sky-900 dark:text-sky-100">{t('paperread.title')}</h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">{t('paperread.hint')}</p>
        </div>
      )}
      {entry ? (
        <div className="flex flex-wrap items-center gap-2">
          {entry.header}
          <label className={`btn-secondary cursor-pointer text-sm ${busy ? 'pointer-events-none opacity-60' : ''}`}>
            {phase === 'preparing' ? t('paperread.preparing') : phase === 'reading' ? t('paperread.reading')
              : t(rows.length > 0 || (entry.initialPhotos?.length ?? 0) > 0 ? 'paperread.add_page' : 'paperread.select_photo')}
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={onPhotoPicked} data-testid="paper-photo-file" />
          </label>
        </div>
      ) : images.length === 0 ? (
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
      {pagesNote && <p role="status" className="text-sm text-amber-800 dark:text-amber-200">{pagesNote}</p>}

      {phase === 'done' && (
        <div className="space-y-2">
          <p role="status" className="text-xs text-slate-600 dark:text-slate-300">
            {entry && pageInfo
              ? tf('paperread.summary_entry', { read: pageInfo.page, total: pageInfo.total, pending: pendingCount })
              : pageInfo && pageInfo.total > 0
                ? tf('paperread.summary', { page: pageInfo.page, total: pageInfo.total, pending: pendingCount })
                : tf('paperread.summary_previous', { pending: pendingCount })}
            {entry && elsewhere > 0 && ` ${tf('paperread.entry_elsewhere', { count: elsewhere })}`}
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
