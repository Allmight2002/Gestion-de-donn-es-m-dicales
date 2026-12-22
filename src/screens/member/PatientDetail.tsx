import { errorMessage } from '../../lib/errorMessage';
import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ChevronRight, FileText, Image as ImageIcon, Lock, Plus } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useAuth } from '../../auth/useAuth';
import { useI18n, useStableTranslator } from '../../i18n/useI18n';
import { useAttachmentRepository, useAuditRepository, useBaseRepository, usePatientRepository, useTemplateRepository } from '../../data/RepositoryProvider';
import type { Encounter, PatientIdentityInfo, PatientListItem } from '../../data/patients';
import type { AttachmentItem } from '../../data/attachments';
import type { BaseListing } from '../../data/bases';
import type { MessageKey } from '../../i18n/messages';
import { InspectionStatusBadge, RetryInspectionButton } from '../../components/InspectionStatusBadge';
import { isInspectionReadable, isInspectionRetryable } from '../../data/inspection';
import {
  encounterScopeFieldKeys, fieldsForOfflineVersion, offlineCache, offlineEncounterFieldScopesKnown,
  sectionsForOfflineVersion, useOnline, withinEncounterGroupScope,
} from '../../data/offline';
import {
  intakeContextCache, intakeQueue, isLocalPatientId, isOfflineIntakeEnabled,
  type PatientCreateEntry,
} from '../../data/offlineIntake';
import { withSections } from '../../data/templates';
import { displayFieldValue, terminologyMarks, type DiagnosisContext, type TemplateCommonLayout, type TemplateField, type TemplateSection, type ValidationRule } from '../../data/types';
import { hiddenFieldKeys, isMissing, missingCodeOf } from '../../domain/validation';
import { addedFieldsForRecord, filledAddedFieldKeys } from '../../domain/recordCompletion';
import { contextHiddenFieldKeys, occurrenceContextOf } from '../../domain/occurrenceContext';
import { evaluateFormulaText, formulaFieldIndex } from '../../domain/export';
import { FORMULA_TIME_UNITS, formulaUsesTemporalOperands, normalizeFormulaTimeUnit } from '../../domain/fieldFormula';
import { formatDate } from '../../lib/formatDate';
import { readableValue } from '../../lib/readableValue';
import { formatCalculatedNumber } from '../../lib/formatValue';
import { SkeletonList } from '../../components/Skeleton';
import { StatusBadge } from '../../components/StatusBadge';
import { DeleteWithReason } from './DeleteWithReason';
import { useSignedFile } from '../../lib/useSignedFile';
import { PageHeader } from '../../components/PageHeader';
import { SectionCard } from '../../components/SectionCard';
import { DiagnosisCoverageNotice, diagnosisCoverageOrNull } from './DiagnosisCoverageNotice';
import { RecordCompletionNotice } from './RecordCompletion';
import { EmptyState } from '../../components/EmptyState';
import { canCorrectPatientIdentity } from '../../domain/patientIdentity';
import {
  groupFieldsBySection, maskedRepeatableSectionKeys, repeatableGroupFields, sectionLabel, withRepeatableSteps,
} from '../../domain/templateSections';
import { isEmptyOccurrenceValue, RepeatableGroupTable } from './RepeatableGroup';
import { useEntryFormSelection } from './EntryFormPicker';
import { Menu, MenuItem } from '../../components/Menu';
import { repeatableLabels } from '../../domain/repeatableLabels';
import { useTopBar, useTopBarActions } from '../../components/TopBar';

// Colonne affichee (sous-ensemble commun en ligne / hors-ligne).
// L30 : `type` et les options voyagent avec la colonne pour que la fiche affiche le
// LIBELLE de l'option et non son code -- en ligne comme depuis un instantane.
type Column = {
  id: string; fieldKey: string; label: string; scope: string; section: string | null; displayOrder: number;
  sectionLabel?: string | null; sectionOrder?: number | null; parentSectionKey?: string | null; parentSectionLabel?: string | null;
  type?: string; unit?: string | null; allowedValues?: unknown; allowedOptions?: unknown;
  formula?: string | null;
};

type ColumnSource = {
  id: string; fieldKey: string; label: string; scope: string; section?: string | null; displayOrder: number;
  sectionLabel?: string | null; sectionOrder?: number | null; parentSectionKey?: string | null; parentSectionLabel?: string | null;
  type?: string; unit?: string | null; allowedValues?: unknown; allowedOptions?: unknown;
  formula?: string | null;
};

const toColumn = (field: ColumnSource): Column => ({
  id: field.id,
  fieldKey: field.fieldKey,
  label: field.label,
  scope: field.scope,
  // Une section explicitement nulle = tronc commun ; une métadonnée absente d'un ancien
  // instantané reste sur le filet historique « autre ».
  section: field.section === undefined ? '' : field.section ?? null,
  parentSectionKey: field.parentSectionKey, parentSectionLabel: field.parentSectionLabel,
  sectionLabel: field.sectionLabel ?? null,
  sectionOrder: field.sectionOrder ?? null,
  displayOrder: field.displayOrder,
  type: field.type,
  unit: field.unit ?? null,
  allowedValues: field.allowedValues,
  allowedOptions: field.allowedOptions,
  formula: field.formula ?? null,
});

type DisplayVersion = {
  fields: Column[];
  ruleFields: TemplateField[];
  rules: ValidationRule[];
  sections: TemplateSection[];
  /** UX-16 : ordre de presentation propre a cette version historique. */
  commonLayout?: TemplateCommonLayout;
  /** L55/L56 : contrat diagnostique de CETTE version. Absent = collecte historique. */
  diagnosisContext?: DiagnosisContext[];
};

function displayVersionOf(
  fields: readonly TemplateField[],
  rules: readonly ValidationRule[],
  sections: readonly TemplateSection[],
  diagnosisContext?: DiagnosisContext[],
  commonLayout?: TemplateCommonLayout,
): DisplayVersion {
  const sorted = [...fields].sort((a, b) => a.displayOrder - b.displayOrder);
  return {
    fields: withSections(sorted, sections).map(toColumn),
    // L52 : le même dictionnaire complet sert à déplier une cible de bloc en variables.
    ruleFields: sorted,
    rules: [...rules],
    sections: [...sections],
    diagnosisContext,
    commonLayout,
  };
}

const formulaFieldsOf = (fields: readonly Column[]) => fields.map((field) => ({
  fieldKey: field.fieldKey,
  type: field.type ?? '',
  formula: field.formula ?? null,
}));

const unitOf = (field: Column, fields: readonly Column[], t: (key: MessageKey) => string): string | null => {
  const temporalFormula = Boolean(field.formula && formulaUsesTemporalOperands(field.formula, formulaFieldsOf(fields)));
  const unit = temporalFormula ? normalizeFormulaTimeUnit(field.unit) : field.unit;
  return temporalFormula && unit && (FORMULA_TIME_UNITS as readonly string[]).includes(unit)
    ? t(`form.unit_${unit}` as MessageKey)
    : unit ?? null;
};

// §11 : media d'une piece jointe. L'URL signee (et l'audit) ne sont generes qu'au CLIC :
// une image s'affiche apres « Afficher l'image » ; un document s'ouvre dans un onglet.
function AttachmentMedia({ isImage, label, load, onReveal, readable }: {
  isImage: boolean; label: string; load: () => Promise<string | null>; onReveal: () => void; readable: boolean;
}) {
  const { t } = useI18n();
  const { url, busy, error, errorMessage: refusal, reveal } = useSignedFile(load, onReveal);
  const Icon = isImage ? ImageIcon : FileText;
  if (!readable) {
    return (
      <div
        aria-disabled="true"
        className="flex h-32 w-40 flex-col items-center justify-center gap-1 rounded border border-slate-200 bg-slate-50 text-slate-400"
      >
        <Icon className="h-7 w-7" aria-hidden="true" />
        <span className="text-xs">{t('inspection.blocked')}</span>
      </div>
    );
  }
  if (isImage && url) {
    return <img src={url} alt={label} className="h-32 w-40 rounded border border-slate-200 object-cover" />;
  }
  return (
    <>
      <button
        type="button"
        onClick={() => { if (isImage) void reveal(); else void reveal().then((u) => { if (u) window.open(u, '_blank', 'noopener,noreferrer'); }); }}
        disabled={busy}
        className="flex h-32 w-40 flex-col items-center justify-center gap-1 rounded border border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
      >
        <span className="text-2xl">{isImage ? '🖼️' : '📄'}</span>
        <span className="text-xs text-teal-700 hover:underline">
          {busy ? t('common.loading') : error ? t('common.error') : isImage ? t('image.show') : t('image.open')}
        </span>
      </button>
      {/* Chantier D : le motif choisi par le serveur, sinon un refus reste indiscernable d'une panne. */}
      {refusal && <p role="alert" className="mt-1 break-words text-xs text-red-600">{refusal}</p>}
    </>
  );
}

// Audit UI mobile, lot 8 (5.5-D2) : etat de la zone identite, rattache au patient qu'il
// concerne. Changer de fiche le remet donc a zero, et une reponse tardive est ignoree.
type IdentityView = {
  patientId: string;
  open: boolean;
  status: 'idle' | 'loading' | 'loaded' | 'error';
  identity: PatientIdentityInfo | null;
  error: string | null;
};

// Fiche patient (cahier §8.6) : Identite (si autorise) / donnees permanentes /
// rencontres par section. La zone identite n'est proposee qu'avec le droit de la voir, et
// elle n'est lue qu'au toucher (lot 8, 5.5-D2) ; le serveur reste seul juge de l'acces.
export function PatientDetail() {
  const { id: baseId, patientId } = useParams();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const tr = useStableTranslator();
  const online = useOnline();
  const { profile } = useAuth();
  const bases = useBaseRepository();
  const templates = useTemplateRepository();
  const patients = usePatientRepository();
  const attachmentsRepo = useAttachmentRepository();
  const audit = useAuditRepository();

  const [patient, setPatient] = useState<PatientListItem | null>(null);
  const [encounters, setEncounters] = useState<Encounter[]>([]);
  const [offlineEncounterScopeKnown, setOfflineEncounterScopeKnown] = useState<Record<string, boolean>>({});
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  // Dossier patient ENCORE LOCAL (cree hors-ligne) : vue dediee, sans aucun appel reseau.
  const [localPending, setLocalPending] = useState<PatientCreateEntry | null>(null);
  // Identifiant SERVEUR demande hors-ligne en mode intake-only : blocage explicite.
  const [blockedServerIdOffline, setBlockedServerIdOffline] = useState(false);
  const [patientFields, setPatientFields] = useState<Column[]>([]);
  const [encounterFields, setEncounterFields] = useState<Column[]>([]);
  const [versions, setVersions] = useState<Record<string, DisplayVersion>>({});
  const [currentVersionId, setCurrentVersionId] = useState<string | null>(null);
  const [offlineView, setOfflineView] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  // Acces de la personne a la base : decide si la zone identite et les images sont proposees.
  const [listing, setListing] = useState<BaseListing | null>(null);
  // D1 : l'identite est repliee en une ligne. D2 (lot 8) : elle n'est plus lue a l'ouverture de
  // la fiche, mais au premier depliage, par la RPC qui verifie le droit et journalise la
  // consultation avant de repondre. Le journal ne compte ainsi que les consultations reelles.
  const [identityView, setIdentityView] = useState<IdentityView | null>(null);
  // §4.5 : dispense accordée par le serveur au propriétaire réel ; l'écran ne fait que cesser
  // d'exiger le texte. Les suppressions gardent leur confirmation, leur droit et leur audit.
  const [isCrossSectional, setIsCrossSectional] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fmt = useCallback(
    (v: unknown, field?: Column, data?: Record<string, unknown>, fields: readonly Column[] = []): string => {
      if (field?.formula) {
        const result = evaluateFormulaText(field.formula, data, formulaFieldIndex(formulaFieldsOf(fields)), field.unit);
        // Affichage seulement : l'export garde la precision du calcul (« 0.286111 » -> « 0,29 »).
        return result === null ? '—' : formatCalculatedNumber(result, lang);
      }
      if (isMissing(v)) return t(`missing.${missingCodeOf(v)!}`);
      if (typeof v === 'boolean') return v ? '✓' : '✗';
      // La variable est passee pour que le LIBELLE de l'option s'affiche, et non son code.
      return displayFieldValue(v, '—', field, lang, terminologyMarks(t));
    },
    [t, lang],
  );

  const load = useCallback(async () => {
    if (!baseId || !patientId) return;
    setLoading(true);
    setVersions({});
    setCurrentVersionId(null);
    try {
      if (!online) {
        // MODE INTAKE-ONLY (feuille de route O3) : la fiche d'un patient EXISTANT n'est jamais
        // reconstruite hors-ligne (invariant §3.11). Seul le dossier LOCAL en attente est
        // consultable, depuis la file cloisonnee et sans aucun appel reseau.
        if (isOfflineIntakeEnabled()) {
          setAttachments([]);
          setEncounters([]);
          setOfflineEncounterScopeKnown({});
          setOfflineView(false);
          if (patientId && isLocalPatientId(patientId)) {
            const local = await intakeQueue.localPatient(patientId);
            if (!local) {
              setLocalPending(null);
              setPatient(null);
              setError(tr('intake.parent_missing'));
              return;
            }
            setBlockedServerIdOffline(false);
            setLocalPending(local);
            setPatient(null);
            setError(null);
            return;
          }
          // Identifiant SERVEUR hors-ligne : bloque explicitement (hors perimetre §7).
          setBlockedServerIdOffline(true);
          setLocalPending(null);
          setPatient(null);
          setError(null);
          return;
        }
        // HORS-LIGNE : lecture seule depuis l'instantane (analytique, sans identite ni images).
        const snap = await offlineCache.get(baseId);
        const op = snap?.patients.find((pp) => pp.id === patientId) ?? null;
        setOfflineView(true);
        setCanEdit(false);
        // Hors ligne, aucune identite n'est gardee en memoire, meme deja lue en ligne.
        setListing(null);
        setIdentityView(null);
        setIsCrossSectional(false);
        setAttachments([]);
        if (!op) {
          setPatient(null);
          setEncounters([]);
          setOfflineEncounterScopeKnown({});
          setError(tr('offline.not_cached'));
          return;
        }
        setCurrentVersionId(snap?.templateVersionId ?? null);
        setPatient({ id: op.id, code: op.code, templateVersionId: op.templateVersionId, data: op.data, validationStatus: op.validationStatus, identity: null });
        const scopeKnown: Record<string, boolean> = {};
        const safeEncounters = op.encounters.map((encounter) => {
          const sections = snap ? sectionsForOfflineVersion(snap, encounter.templateVersionId) : null;
          const fields = snap ? fieldsForOfflineVersion(snap, encounter.templateVersionId) : null;
          const safe = encounter.groupSectionKey !== undefined && sections !== null && fields !== null
            && offlineEncounterFieldScopesKnown(fields, sections);
          scopeKnown[encounter.id] = safe;
          return {
            ...encounter,
            // Une copie antérieure au marqueur de groupe reste lisible comme entête, mais ses
            // valeurs cliniques ne sont pas exposées : rien ne dit à quel groupe elles appartiennent.
            data: safe && sections && fields
              ? withinEncounterGroupScope(encounter.data, fields, sections, encounter.groupSectionKey ?? null)
              : {},
          };
        });
        setOfflineEncounterScopeKnown(scopeKnown);
        setEncounters(safeEncounters);
        // §5.7 : dictionnaire de la VERSION du patient (repli sur la version courante) ; pour les
        // rencontres, union des dictionnaires de LEURS versions -> une ancienne variable garde son libelle.
        const versionIds = [...new Set([
          op.templateVersionId,
          ...op.encounters.map((encounter) => encounter.templateVersionId).filter((id): id is string => !!id),
          snap?.templateVersionId,
        ].filter((id): id is string => !!id))];
        const viewEntries = versionIds.map((versionId) => {
          const fields = (snap?.fieldsByVersion?.[versionId] ?? snap?.fields ?? []) as unknown as TemplateField[];
          const rules = (snap?.rulesByVersion?.[versionId] ?? []) as unknown as ValidationRule[];
          const sections = snap?.sectionsByVersion?.[versionId] ?? snap?.sections ?? [];
          return [versionId, displayVersionOf(fields, rules, sections, snap?.diagnosisContextByVersion?.[versionId])] as const;
        });
        const views = Object.fromEntries(viewEntries) as Record<string, DisplayVersion>;
        setVersions(views);
        const patientView = views[op.templateVersionId] ?? views[snap?.templateVersionId ?? ''];
        setPatientFields((patientView?.fields ?? []).filter((f) => f.scope === 'patient'));
        const encFields = new Map<string, Column>();
        for (const versionId of versionIds) {
          for (const f of views[versionId]?.fields ?? []) {
            if (f.scope === 'encounter' && !encFields.has(f.fieldKey)) encFields.set(f.fieldKey, f);
          }
        }
        setEncounterFields([...encFields.values()].sort((a, b) => a.displayOrder - b.displayOrder));
        setError(null);
        return;
      }

      setOfflineView(false);
      setOfflineEncounterScopeKnown({});
      setBlockedServerIdOffline(false);
      const [p, encs, base, atts] = await Promise.all([
        patients.getPatient(baseId, patientId),
        patients.listEncounters(patientId),
        bases.getBase(baseId),
        attachmentsRepo.listAttachments(patientId),
      ]);
      setPatient(p);
      setEncounters(encs);
      setAttachments(atts);
      setCanEdit(base?.role === 'owner' || !!base?.permissions.canEditStructuredData);
      setListing(base);
      setIsCrossSectional((base?.base.observationModel ?? 'longitudinal') === 'cross_sectional');
      if (base?.base.currentTemplateVersionId) {
        setCurrentVersionId(base.base.currentTemplateVersionId);
        const versionIds = [...new Set([
          p?.templateVersionId ?? base.base.currentTemplateVersionId,
          ...encs.map((encounter) => encounter.templateVersionId).filter((id): id is string => !!id),
          base.base.currentTemplateVersionId,
        ])];
        const entries = await Promise.all(versionIds.map(async (versionId) => {
          const version = await templates.getVersion(versionId);
          return [versionId, displayVersionOf(
            version.fields, version.rules, version.sections ?? [], version.version.diagnosisContext, version.version.commonLayout,
          )] as const;
        }));
        const views = Object.fromEntries(entries) as Record<string, DisplayVersion>;
        setVersions(views);
        const patientView = views[p?.templateVersionId ?? base.base.currentTemplateVersionId];
        setPatientFields((patientView?.fields ?? []).filter((f) => f.scope === 'patient'));
        const encFields = new Map<string, Column>();
        for (const versionId of versionIds) {
          for (const f of views[versionId]?.fields ?? []) {
            if (f.scope === 'encounter' && !encFields.has(f.fieldKey)) encFields.set(f.fieldKey, f);
          }
        }
        setEncounterFields([...encFields.values()].sort((a, b) => a.displayOrder - b.displayOrder));
      }
      setError(null);
    } catch (e) {
      setError(errorMessage(e, tr('common.error')));
    } finally {
      setLoading(false);
    }
  }, [baseId, patientId, online, bases, templates, patients, attachmentsRepo, tr]);

  useEffect(() => {
    void load();
  }, [load]);

  async function retryAttachmentInspection(id: string) {
    setBusy(true);
    try {
      await attachmentsRepo.retryInspection(id);
      await load();
      setError(null);
    } catch (e) {
      setError(errorMessage(e, t('common.error')));
    } finally {
      setBusy(false);
    }
  }

  async function finalize() {
    setBusy(true);
    try { await patients.finalizePatient(patientId!); await load(); setError(null); }
    catch (e) { setError(errorMessage(e, t('common.error'))); }
    finally { setBusy(false); }
  }

  // Audit UI mobile, lot 2 (5.5-B) : sur telephone, la barre haute porte le code du patient et
  // le retour a la liste ; « Finaliser », action secondaire, passe dans « ⋯ ».
  useTopBar({
    title: patient?.code ?? t('patient.detail'),
    backTo: `/bases/${baseId}`,
    backLabel: t('nav.back_to').replace('{label}', t('base.tab_patients')),
  });
  const mayFinalize = !offlineView && canEdit && !!patient && patient.validationStatus !== 'curated';
  // Un compte qui cree des fiches sans pouvoir les corriger (compte de mission) complete son
  // propre brouillon : le serveur l'autorise jusqu'a la soumission, et pas au-dela.
  const canCompleteOwnDraft = !offlineView && !!patient && !!profile && patient.validationStatus === 'draft'
    && patient.createdBy === profile.id && listing?.canCreateStructuredData === true;
  const canEditRecord = canEdit || canCompleteOwnDraft;
  // Formulaires courts : un autre chemin de saisie vers la MEME fiche, affichee ici comme d'habitude.
  const entryForms = useEntryFormSelection(baseId, !offlineView && canEditRecord).forms;
  // Sous lg, « Compléter avec » rejoint « Finaliser » dans « ⋯ » : l'en-tete de la carte ne garde
  // que le statut et « Modifier ». Le serveur reste juge du droit d'ecrire.
  const topBarActions = [
    ...(mayFinalize ? [{ label: t('patient.finalize'), onSelect: () => void finalize(), disabled: busy }] : []),
    ...(canEditRecord ? entryForms.map((form) => ({
      label: t('entryform.complete_with_form').replace('{form}', form.name),
      onSelect: () => navigate(`/bases/${baseId}/patients/${patientId}/edit?form=${encodeURIComponent(form.id)}`),
    })) : []),
  ];
  useTopBarActions(topBarActions.length > 0 ? topBarActions : null);
  // Decision 3 : les valeurs vides sont masquees par defaut, un bouton les montre toutes.
  const [showEmpty, setShowEmpty] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<ReadonlySet<string>>(new Set());
  const identityState: IdentityView = identityView && identityView.patientId === patientId
    ? identityView
    : { patientId: patientId ?? '', open: false, status: 'idle', identity: null, error: null };
  // Meme regle que le serveur (can_view_identity, RLS des images) : proprietaire, ou acces qui
  // accorde la vue de l'identite. Proposer n'autorise rien : la RPC et la RLS decident.
  const mayViewIdentity = !offlineView && !!listing
    && (listing.role === 'owner' || listing.permissions.canViewIdentity);
  async function toggleIdentity() {
    if (!patientId) return;
    const open = !identityState.open;
    const read = open && (identityState.status === 'idle' || identityState.status === 'error');
    setIdentityView({ ...identityState, open, ...(read ? { status: 'loading' as const, error: null } : {}) });
    if (!read) return;
    try {
      const identity = await patients.getPatientIdentity(patientId);
      setIdentityView((view) => (view?.patientId === patientId ? { ...view, status: 'loaded', identity } : view));
    } catch (e) {
      const message = errorMessage(e, t('common.error'));
      setIdentityView((view) => (view?.patientId === patientId ? { ...view, status: 'error', error: message } : view));
    }
  }
  const [openEncounters, setOpenEncounters] = useState<ReadonlySet<string>>(new Set());
  const toggleIn = (set: ReadonlySet<string>, key: string) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  };

  if (loading) return <SkeletonList rows={7} label={t('common.loading')} />;
  // Dossier LOCAL en attente : vue dediee, jamais melangee a une fiche serveur.
  if (localPending && baseId) return <LocalPendingDetail baseId={baseId} entry={localPending} />;
  if (blockedServerIdOffline && !online) {
    return (
      <section className="max-w-2xl space-y-5">
        <button onClick={() => navigate(`/bases/${baseId}`)} className="text-sm font-medium text-slate-500 hover:text-teal-700">
          ← {t('admin.back')}
        </button>
        <PageHeader
          title={t('patient.detail')}
          badge={<span className="badge bg-amber-100 text-amber-800">{t('offline.badge')}</span>}
        />
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {t('intake.server_patient_unsupported')}
        </p>
      </section>
    );
  }
  if (!patient) return <p className="text-slate-500">{t('notfound.title')}</p>;

  // La fiche de lecture doit suivre la même décision que les formulaires : une règle de bloc
  // ne se contente pas d'empêcher une nouvelle saisie, elle retire aussi le groupe vide de la
  // restitution. Les versions historiques gardent leur propre dictionnaire et leurs propres
  // règles ; le gabarit courant reste le repli des instantanés anciens.
  const fallbackVersion = versions[currentVersionId ?? '']
    ?? versions[patient.templateVersionId]
    ?? Object.values(versions)[0];
  const versionFor = (versionId?: string | null): DisplayVersion | undefined =>
    (versionId ? versions[versionId] : undefined) ?? fallbackVersion;
  const patientVersion = versionFor(patient.templateVersionId);
  // E5 : les variables ajoutees au formulaire de la base APRES l'enregistrement de cette fiche.
  // C'est une restitution de presentation, calculee avec le meme moteur de regles que le reste
  // de l'ecran ; elle n'autorise rien et ne cree aucune valeur. Le serveur reste seul juge de ce
  // qu'il accepte au moment de l'ecriture. Hors ligne, aucun ajout n'est annonce : la politique
  // hors connexion n'est pas elargie par ce lot.
  const activeVersion = currentVersionId ? versions[currentVersionId] : undefined;
  const additionsFor = (
    scope: 'patient' | 'encounter',
    recordVersion: DisplayVersion | undefined,
    data: Record<string, unknown>,
    encounterType?: string,
  ): TemplateField[] => {
    if (offlineView || !activeVersion || !recordVersion || activeVersion === recordVersion) return [];
    return addedFieldsForRecord({
      activeFields: activeVersion.ruleFields.filter((field) => field.scope === scope),
      activeRules: activeVersion.rules,
      activeSections: activeVersion.sections,
      recordFieldKeys: new Set(recordVersion.ruleFields.filter((field) => field.scope === scope).map((field) => field.fieldKey)),
      data,
      encounterType,
    });
  };
  const patientAdditions = additionsFor('patient', patientVersion, patient.data);
  // Variables ajoutees APRES la fiche mais deja renseignees (complement enregistre depuis
  // l'ecran de modification) : elles sont restituees en lecture, avec le dictionnaire actif.
  // Sans cela, la valeur existe mais sa zone reste vide sur la fiche.
  const filledAdditionsFor = (
    scope: 'patient' | 'encounter',
    recordVersion: DisplayVersion | undefined,
    data: Record<string, unknown>,
  ): Column[] => {
    if (!activeVersion || !recordVersion || activeVersion === recordVersion) return [];
    const keys = filledAddedFieldKeys({
      activeFields: activeVersion.ruleFields.filter((field) => field.scope === scope),
      activeRules: activeVersion.rules,
      activeSections: activeVersion.sections,
      recordFieldKeys: new Set(recordVersion.ruleFields.filter((field) => field.scope === scope).map((field) => field.fieldKey)),
      data,
    });
    return activeVersion.fields.filter((field) => field.scope === scope && keys.has(field.fieldKey));
  };
  /** Sections de la fiche, completees de celles du formulaire actif qui portent un ajout. */
  const sectionsWithActive = (recordSections: readonly TemplateSection[] | undefined): TemplateSection[] | undefined => {
    if (!activeVersion || !recordSections) return recordSections ? [...recordSections] : undefined;
    const known = new Set(recordSections.map((section) => section.sectionKey));
    return [...recordSections, ...activeVersion.sections.filter((section) => !known.has(section.sectionKey))];
  };
  const patientHidden = patientVersion
    ? hiddenFieldKeys(
      patientVersion.rules,
      patient.data,
      patientVersion.ruleFields.filter((field) => field.scope === 'patient'),
      patientVersion.sections,
    )
    : new Set<string>();
  const patientFilledAdditions = filledAdditionsFor('patient', patientVersion, patient.data);
  const visiblePatientFields = [
    ...patientFields.filter((field) => !patientHidden.has(field.fieldKey)),
    ...patientFilledAdditions,
  ];
  const patientDisplaySections = patientFilledAdditions.length > 0
    ? sectionsWithActive(patientVersion?.sections)
    : patientVersion?.sections;
  // L68 — une occurrence de groupe n'est pas une rencontre : elle est rendue dans son bloc, et
  // la liste des rencontres ne doit jamais la faire passer pour une consultation (§4.2).
  const realEncounters = encounters.filter((encounter) => !encounter.groupSectionKey);
  // Les occurrences suivent la version COURANTE de la base : c'est celle que create_encounter
  // retient, donc celle dont le dictionnaire nomme leurs colonnes.
  const groupVersion = versions[currentVersionId ?? ''] ?? patientVersion;
  const groupFields = repeatableGroupFields(groupVersion?.fields ?? [], groupVersion?.sections);
  const occurrencesOf = (sectionKey: string) => encounters.filter((encounter) => encounter.groupSectionKey === sectionKey);
  // L74 — une colonne masquee par la fiche patient l'est pour toutes les occurrences : elle sort
  // du tableau, sauf si une ligne y porte encore une valeur (rien n'est cache en silence).
  const contextHiddenOf = (sectionKey: string): ReadonlySet<string> => {
    const section = groupVersion?.sections.find((candidate) => candidate.sectionKey === sectionKey);
    if (!groupVersion || !section) return new Set<string>();
    return contextHiddenFieldKeys(
      groupVersion.rules,
      groupVersion.ruleFields.filter((field) => field.scope === 'encounter' && field.section === sectionKey),
      [{ ...section, isRepeatable: false }],
      occurrenceContextOf(patient.data, groupVersion.ruleFields, groupHidden),
    );
  };
  const groupColumnsOf = (sectionKey: string) => {
    const contextHidden = contextHiddenOf(sectionKey);
    const rows = occurrencesOf(sectionKey);
    return groupFields
      .filter((field) => field.section === sectionKey)
      .filter((field) => !contextHidden.has(field.fieldKey)
        || rows.some((row) => !isEmptyOccurrenceValue(row.data[field.fieldKey])))
      .sort((a, b) => a.displayOrder - b.displayOrder);
  };
  // L72 R4 — un groupe enfant se masque avec son bloc, selon les regles de la version qui
  // porte le groupe. D10 : masque mais porteur d'occurrences, il reste annonce, jamais cache.
  const groupHidden = !groupVersion || groupVersion === patientVersion
    ? patientHidden
    : hiddenFieldKeys(
      groupVersion.rules,
      patient.data,
      groupVersion.ruleFields.filter((field) => field.scope === 'patient'),
      groupVersion.sections,
    );
  const maskedGroups = maskedRepeatableSectionKeys(groupVersion?.sections, groupVersion?.rules ?? [], patient.data, groupHidden);
  const patientSteps = withRepeatableSteps(
    groupFieldsBySection(visiblePatientFields, patientDisplaySections, patientVersion?.commonLayout),
    groupVersion?.sections,
    maskedGroups,
    patientVersion?.commonLayout,
  ).filter((step) => step.kind !== 'repeatable' || !step.masked || occurrencesOf(step.section.sectionKey).length > 0);

  // Decision 3 (T8) : une valeur vide n'occupe plus une ligne. Le compte reste annonce, et le
  // bouton les remet toutes. Un code de donnee manquante n'est pas vide : il est affiche.
  const emptyPermanentCount = patientSteps.reduce((count, step) => count + (step.kind === 'repeatable'
    ? occurrencesOf(step.section.sectionKey).reduce((empty, row) => empty + groupColumnsOf(step.section.sectionKey)
      .filter((column) => isEmptyOccurrenceValue(row.data[column.fieldKey])).length, 0)
    : step.group.fields.filter((f) => fmt(patient.data[f.fieldKey], f, patient.data, visiblePatientFields) === '—').length), 0);
  // Une section (ou sous-section) sans aucune valeur enregistree, ni descendante qui en porte,
  // est masquee avec ses valeurs vides ; « Afficher les champs vides » la remet.
  const declaredParentOf = new Map((patientDisplaySections ?? []).map((section) => [section.sectionKey, section.parentSectionKey ?? null]));
  const stepParentOf = (step: (typeof patientSteps)[number]): string | null => step.kind === 'repeatable'
    ? step.section.parentSectionKey ?? null
    : step.group.parentSectionKey ?? declaredParentOf.get(step.group.key) ?? null;
  const parentByKey = new Map(patientSteps.map((step) => [
    step.kind === 'repeatable' ? step.section.sectionKey : step.group.key, stepParentOf(step),
  ]));
  const sectionsWithValues = new Set<string>();
  for (const step of patientSteps) {
    const hasContent = step.kind === 'repeatable'
      || step.group.fields.some((f) => fmt(patient.data[f.fieldKey], f, patient.data, visiblePatientFields) !== '—');
    if (!hasContent) continue;
    let key: string | null = step.kind === 'repeatable' ? step.section.sectionKey : step.group.key;
    while (key && !sectionsWithValues.has(key)) {
      sectionsWithValues.add(key);
      key = parentByKey.get(key) ?? declaredParentOf.get(key) ?? null;
    }
  }
  // 5.5 : la rencontre la plus recente en premier (la liste arrive par date croissante).
  const encountersNewestFirst = [...realEncounters].reverse();
  // Un seul bouton plein par ecran (budget de l'audit, garde-fou e2e/mobile-360.spec.ts) :
  // en base longitudinale, l'action du quotidien est « Ajouter une rencontre » et « Modifier »
  // passe en secondaire ; en base transversale, « Modifier » reste l'action principale.
  const addsEncounters = !offlineView && !isCrossSectional;
  const shownIdentity = identityState.status === 'loaded' ? identityState.identity : null;
  // La correction se propose sur l'identite effectivement lue, avec la meme regle qu'avant.
  const canCorrectIdentity = canCorrectPatientIdentity(listing, { ...patient, identity: shownIdentity });

  return (
    <section className="max-w-4xl space-y-5 max-lg:pb-20 sm:space-y-6">
      <button onClick={() => navigate(`/bases/${baseId}`)} className="text-sm font-medium text-slate-500 hover:text-teal-700 max-lg:hidden">
        ← {t('admin.back')}
      </button>

      {/* Lot 2 (5.5-A) : le code du patient est le titre ; « Fiche patient » le situe. */}
      <PageHeader
        title={<span className="font-mono">{patient.code}</span>}
        titleInTopBar={!offlineView}
        eyebrow={t('patient.detail')}
        badge={offlineView ? <span className="badge bg-amber-100 text-amber-800">{t('offline.read_only')}</span> : undefined}
        actions={addsEncounters ? (
          <button
            onClick={() => navigate(`/bases/${baseId}/patients/${patientId}/encounters/new`)}
            className="btn-primary"
          >
            <Plus size={16} aria-hidden /> {t('encounter.add')}
          </button>
        ) : undefined}
      />

      {mayViewIdentity && (
        <fieldset className="rounded-2xl border border-amber-200 bg-amber-50/50 px-4 text-sm shadow-sm">
          <legend className="sr-only">{t('patient.identity_section')}</legend>
          <button type="button" aria-expanded={identityState.open} aria-controls="patient-identity"
            onClick={() => void toggleIdentity()}
            className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-amber-800 dark:text-amber-200">
            <Lock size={15} aria-hidden />
            <span className="flex-1">{t('patient.identity_section')}</span>
            <ChevronRight size={16} aria-hidden className={`shrink-0 transition motion-reduce:transition-none ${identityState.open ? 'rotate-90' : ''}`} />
          </button>
          <div id="patient-identity" hidden={!identityState.open} aria-busy={identityState.status === 'loading'} className="space-y-1 pb-4">
            {identityState.status === 'loading' && <p className="text-slate-500">{t('common.loading')}</p>}
            {identityState.status === 'error' && (
              <p role="alert" className="break-words text-red-600">{identityState.error}</p>
            )}
            {identityState.status === 'loaded' && !identityState.identity && (
              <p className="text-slate-500">{t('patient.identity_none')}</p>
            )}
            {shownIdentity && (
              <>
                <div><span className="text-slate-500">{t('patient.full_name')} :</span> {shownIdentity.fullName ?? '—'}</div>
                <div><span className="text-slate-500">{t('patient.dob')} :</span> {shownIdentity.dateOfBirth ? formatDate(shownIdentity.dateOfBirth, lang) : '—'}</div>
                <div><span className="text-slate-500">{t('patient.phone')} :</span> {shownIdentity.phone ?? '—'}</div>
                <div><span className="text-slate-500">{t('patient.address')} :</span> {shownIdentity.address ?? '—'}</div>
                <div><span className="text-slate-500">{t('patient.external_id')} :</span> {shownIdentity.externalIdentifier ?? '—'}</div>
              </>
            )}
            {canCorrectIdentity && (
              <button
                type="button"
                onClick={() => navigate(`/bases/${baseId}/patients/${patientId}/identity/edit`)}
                className="mt-3 text-xs font-medium text-teal-700 hover:underline"
              >
                {t('patient.edit_identity')}
              </button>
            )}
          </div>
        </fieldset>
      )}

      {/* L52 corrige : la condition de visibilite porte sur la LISTE des variables, jamais
          sur la carte. Le statut du dossier, la correction des donnees permanentes et la
          finalisation doivent rester atteignables meme quand aucune variable permanente
          n'est visible -- gabarit sans variable de patient, ou toutes masquees par une regle. */}
      <SectionCard
        title={t('patient.permanent_section')}
        actions={(
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={patient.validationStatus} />
            {/* Sous lg, « Finaliser » est dans « ⋯ » de la barre haute (T9). */}
            {canEdit && patient.validationStatus !== 'curated' && (
              <button disabled={busy} onClick={() => void finalize()} className="btn-ghost max-lg:hidden">
                {t('patient.finalize')}
              </button>
            )}
            {canEditRecord && entryForms.length > 0 && (
              <div className="max-lg:hidden">
                <Menu
                  triggerLabel={t('entryform.complete_with')}
                  triggerClassName="btn-ghost"
                  triggerContent={t('entryform.complete_with')}
                  panelClassName="card absolute right-0 z-10 mt-2 w-64 max-w-[calc(100vw-2rem)] p-2 shadow-lg"
                >
                  {entryForms.map((form) => (
                    <MenuItem key={form.id} onSelect={() => navigate(`/bases/${baseId}/patients/${patientId}/edit?form=${encodeURIComponent(form.id)}`)}>
                      {form.name}
                    </MenuItem>
                  ))}
                </Menu>
              </div>
            )}
            {canEditRecord && (
              <button
                onClick={() => navigate(`/bases/${baseId}/patients/${patientId}/edit`)}
                aria-label={t('patient.edit_permanent')}
                className={addsEncounters ? 'btn-secondary' : 'btn-primary'}
              >
                {t('encounter.edit')}
              </button>
            )}
          </span>
        )}
      >
        <div className="space-y-4">
        {emptyPermanentCount > 0 && (
          <button type="button" aria-pressed={showEmpty} onClick={() => setShowEmpty((shown) => !shown)}
            className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-300">
            {showEmpty ? t('patient.hide_empty') : t('patient.show_empty').replace('{n}', String(emptyPermanentCount))}
          </button>
        )}
        {/* L56 : meme information NON BLOQUANTE qu'a la saisie, calculee dans LA VERSION
            du dossier. Elle ne dit rien de sa completude et n'invite a rien changer. */}
        <DiagnosisCoverageNotice
          coverage={diagnosisCoverageOrNull(
            patient.templateVersionId, patientVersion?.diagnosisContext, 'patient', patient.data,
            patientVersion?.ruleFields ?? [], patientVersion?.rules ?? [], patientVersion?.sections,
          )}
        />
        <RecordCompletionNotice
          labels={patientAdditions.map((field) => field.label)}
          requiredLabels={patientAdditions.filter((field) => field.required).map((field) => field.label)}
          action={canEditRecord ? (
            <button
              type="button"
              onClick={() => navigate(`/bases/${baseId}/patients/${patientId}/edit`)}
              className="mt-2 text-xs font-medium underline"
            >
              {t('completion.open')}
            </button>
          ) : undefined}
        />
        {patientSteps.map((step) => step.kind === 'repeatable' ? (
          <fieldset key={step.section.sectionKey} className="min-w-0 rounded-xl border border-slate-100 p-3">
            <legend className="px-1 text-sm font-semibold text-slate-700">
              {step.section.label?.trim() || step.section.sectionKey}
            </legend>
            {/* Lecture seule : le tableau est rendu, aucune action d'ecriture ne l'est (§8.4). */}
            {step.masked ? (
              <p className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {t('form.repeatable_masked_readonly').replace('{n}', String(occurrencesOf(step.section.sectionKey).length))}
              </p>
            ) : (
              <p className="mb-2 text-sm font-medium text-slate-600">
                {t('form.repeatable_count').replace('{n}', String(occurrencesOf(step.section.sectionKey).length))}
              </p>
            )}
            {/* L71 : une occurrence est lisible hors-ligne. Seule une copie antérieure au
                marqueur de groupe reste masquée, parce que rien n'y prouve la portée des valeurs. */}
            {offlineView && occurrencesOf(step.section.sectionKey)
              .some((occurrence) => offlineEncounterScopeKnown[occurrence.id] !== true) && (
              <p role="status" className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {t('offline.group_data_refresh_required')}
              </p>
            )}
            <RepeatableGroupTable
              groupLabel={step.section.label?.trim() || step.section.sectionKey}
              rankLabel={repeatableLabels(t, step.section).rank}
              columns={groupColumnsOf(step.section.sectionKey)}
              rows={occurrencesOf(step.section.sectionKey)}
              hideEmpty={!showEmpty}
            />
          </fieldset>
        ) : (() => {
          // Lot 2 (5.5-B) : une section sans cadre, repliable, qui annonce combien de valeurs
          // elle porte ; chaque variable sur une ligne, libelle a gauche et valeur a droite.
          const rows = step.group.fields.map((f) => ({ f, text: fmt(patient.data[f.fieldKey], f, patient.data, visiblePatientFields) }));
          const filled = rows.filter((row) => row.text !== '—').length;
          const collapsed = collapsedSections.has(step.group.key);
          const bodyId = `patient-section-${step.group.key}`;
          return (
            <section key={step.group.key} aria-labelledby={`${bodyId}-title`}
              hidden={!showEmpty && !sectionsWithValues.has(step.group.key)}>
              <h3 className="m-0">
                <button type="button" aria-expanded={!collapsed} aria-controls={bodyId}
                  onClick={() => setCollapsedSections((current) => toggleIn(current, step.group.key))}
                  className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
                  <span id={`${bodyId}-title`} className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {sectionLabel(t, { sectionKey: step.group.key, label: step.group.label })}
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
                    <span aria-hidden="true">{filled}/{rows.length}</span>
                    <span className="sr-only">{t('patient.section_filled').replace('{filled}', String(filled)).replace('{total}', String(rows.length))}</span>
                    <ChevronRight size={14} aria-hidden className={`transition motion-reduce:transition-none ${collapsed ? '' : 'rotate-90'}`} />
                  </span>
                </button>
              </h3>
              <dl id={bodyId} hidden={collapsed} className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {rows.map(({ f, text }) => {
                  const renderedUnit = unitOf(f, visiblePatientFields, t);
                  return (
                    <div key={f.id} hidden={text === '—' && !showEmpty} className="flex items-baseline justify-between gap-4 py-2">
                      <dt className="min-w-0 text-slate-500 dark:text-slate-400">
                        {f.label}{renderedUnit && <span className="text-slate-400"> ({renderedUnit})</span>}
                      </dt>
                      <dd className="text-right text-slate-900 dark:text-slate-100">{text}</dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          );
        })())}
        </div>
      </SectionCard>

      {/* Audit UI mobile, lot 0 — une base transversale n'a pas de rencontre : le bloc vide
          « Aucune rencontre » ne disait rien. Une rencontre existante reste toujours affichee. */}
      {!(isCrossSectional && realEncounters.length === 0) && (
      <div>
        <h2 className="mb-3 text-sm font-semibold text-slate-700">{t('patient.encounters')}</h2>
        {realEncounters.length === 0 ? (
          <EmptyState icon={CalendarDays} title={t('patient.no_encounters')} compact />
        ) : (
          <ul className="space-y-3">
            {encountersNewestFirst.map((e) => {
              const encounterVersion = versionFor(e.templateVersionId);
              const encounterScopeKnown = !offlineView || offlineEncounterScopeKnown[e.id] === true;
              // §5 : hors-ligne, la portée de la ligne décide — les champs de son groupe pour une
              // occurrence, ceux d'aucun groupe pour une rencontre ordinaire.
              const scopeFields = offlineView && encounterVersion
                ? encounterScopeFieldKeys(encounterVersion.fields, encounterVersion.sections, e.groupSectionKey ?? null)
                : new Set<string>();
              const encounterRuleFields = encounterVersion?.ruleFields.filter((field) => field.scope === 'encounter'
                && (!offlineView || scopeFields.has(field.fieldKey))) ?? [];
              const encounterHidden = encounterVersion
                ? hiddenFieldKeys(encounterVersion.rules, e.data, encounterRuleFields, encounterVersion.sections)
                : new Set<string>();
              const encounterFilledAdditions = encounterScopeKnown && !e.groupSectionKey
                ? filledAdditionsFor('encounter', encounterVersion, e.data)
                  .filter((field) => !offlineView || scopeFields.has(field.fieldKey))
                : [];
              const fieldsForEncounter = encounterScopeKnown ? [
                ...(encounterVersion?.fields ?? encounterFields)
                  .filter((field) => field.scope === 'encounter' && (field.formula || field.fieldKey in e.data))
                  .filter((field) => !encounterHidden.has(field.fieldKey))
                  .filter((field) => !offlineView || scopeFields.has(field.fieldKey)),
                ...encounterFilledAdditions,
              ] : [];
              const sectionsForEncounter = encounterFilledAdditions.length > 0
                ? sectionsWithActive(encounterVersion?.sections)
                : encounterVersion?.sections;
              const formulaFields = encounterVersion?.fields ?? encounterFields;
              const encounterAdditions = encounterScopeKnown
                ? additionsFor('encounter', encounterVersion, e.data, e.encounterType)
                  .filter((field) => !offlineView || scopeFields.has(field.fieldKey))
                : [];
              const encounterOpen = openEncounters.has(e.id);
              return (
              <li key={e.id} className="card p-4 text-sm">
                {/* Lot 2 (5.5) : repliee, la rencontre tient en une ligne ; on la deplie une a une. */}
                <div className="flex items-center justify-between gap-2">
                  <button type="button" aria-expanded={encounterOpen} aria-controls={`encounter-${e.id}`}
                    onClick={() => setOpenEncounters((current) => toggleIn(current, e.id))}
                    className="flex min-h-11 min-w-0 flex-1 items-start gap-2 py-1 text-left font-medium">
                    <ChevronRight size={16} aria-hidden className={`mt-0.5 shrink-0 text-slate-400 transition motion-reduce:transition-none ${encounterOpen ? 'rotate-90' : ''}`} />
                    {/* Le chevron reste a gauche du texte ; seuls titre et pastilles passent a la ligne. */}
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span>{t(`encountertype.${e.encounterType}` as MessageKey)}{e.encounterDate ? ` · ${formatDate(e.encounterDate, lang)}` : ''}</span>
                      <StatusBadge status={e.validationStatus} />
                      {(e as { pending?: boolean }).pending && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{t('offline.pending_badge')}</span>
                      )}
                      {e.ageValue != null && (
                        <span className="text-xs font-normal text-slate-500">
                          {t('encounter.age')} : {e.ageValue} {e.ageUnit ? t(`ageunit.${e.ageUnit}` as MessageKey) : ''}
                        </span>
                      )}
                    </span>
                  </button>
                  {!offlineView && (
                    <span className="flex items-center gap-3">
                      <button
                        onClick={() => navigate(`/bases/${baseId}/patients/${patientId}/encounters/${e.id}/edit`)}
                        className="text-xs text-teal-700 hover:underline"
                      >
                        {t('encounter.edit')}
                      </button>
                      <DeleteWithReason
                        
                        onConfirm={(reason) => patients.softDeleteEncounter(e.id, reason)}
                        onSuccess={load}
                        verifyDeletedAfterError={async () => !(await patients.listEncounters(patientId!)).some((current) => current.id === e.id)}
                      />
                    </span>
                  )}
                </div>
                <div id={`encounter-${e.id}`} hidden={!encounterOpen} className="mt-2 space-y-3">
                  {offlineView && !encounterScopeKnown ? (
                    <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      {t('offline.group_data_refresh_required')}
                    </p>
                  ) : (
                  <>
                  {/* L56 : couverture de LA VERSION de cette rencontre, information seulement. */}
                  <DiagnosisCoverageNotice
                    coverage={diagnosisCoverageOrNull(
                      e.templateVersionId, encounterVersion?.diagnosisContext, 'encounter', e.data,
                      encounterRuleFields, encounterVersion?.rules ?? [], sectionsForEncounter,
                    )}
                  />
                  <RecordCompletionNotice
                    labels={encounterAdditions.map((field) => field.label)}
                    requiredLabels={encounterAdditions.filter((field) => field.required).map((field) => field.label)}
                    action={!offlineView ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/bases/${baseId}/patients/${patientId}/encounters/${e.id}/edit`)}
                        className="mt-2 text-xs font-medium underline"
                      >
                        {t('completion.open')}
                      </button>
                    ) : undefined}
                  />
                  {groupFieldsBySection(fieldsForEncounter, sectionsForEncounter, encounterVersion?.commonLayout).map((group) => (
                    <fieldset key={group.key} className="rounded-lg border border-slate-100 p-3">
                      <legend className="px-1 text-xs font-semibold text-slate-600">
                        {sectionLabel(t, { sectionKey: group.key, label: group.label })}
                      </legend>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
                        {group.fields.map((f) => {
                          const renderedUnit = unitOf(f, formulaFields, t);
                          return (
                            <div key={f.id} className="contents">
                              <dt className="text-slate-500">
                                {f.label}{renderedUnit && <span className="text-slate-400"> ({renderedUnit})</span>}
                              </dt>
                              <dd>{fmt(e.data[f.fieldKey], f, e.data, formulaFields)}</dd>
                            </div>
                          );
                        })}
                      </dl>
                    </fieldset>
                  ))}
                  </>
                  )}
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </div>
      )}

      {/* Lot 8 (5.5-D2) : les images suivent le DROIT de voir l'identite (RLS ca_select), et
          non plus la presence d'une identite deja lue, qui n'est plus chargee a l'ouverture. */}
      {mayViewIdentity && (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">{t('image.section')}</h2>
            {canEdit && (
              <button
                onClick={() => navigate(`/bases/${baseId}/patients/${patientId}/images/new`)}
                className="text-sm text-teal-700 hover:underline"
              >
                + {t('image.add')}
              </button>
            )}
          </div>
          {attachments.length === 0 ? (
            <p className="text-sm text-slate-500">{t('image.none')}</p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {attachments.map((a) => {
                const readable = isInspectionReadable(a.inspectionStatus);
                return (
                  <figure key={a.id} className="w-40">
                    {/* §11 : l'URL signee (et l'audit) ne sont generes qu'au CLIC, pas au rendu. */}
                    <AttachmentMedia
                      isImage={(a.mimeType ?? '').startsWith('image/')}
                      label={a.label ?? ''}
                      load={() => attachmentsRepo.attachmentUrl(a.id, a.filePath)}
                      onReveal={() => void audit.logAttachmentRead(a.id)}
                      readable={readable}
                    />
                    <figcaption className="truncate text-xs text-slate-500">{a.label ?? a.kind}</figcaption>
                    <div className="mt-1 flex items-center gap-1">
                      <InspectionStatusBadge status={a.inspectionStatus} />
                      {canEdit && isInspectionRetryable(a.inspectionStatus) && (
                        <RetryInspectionButton disabled={busy} onClick={() => void retryAttachmentInspection(a.id)} />
                      )}
                    </div>
                    {canEdit && (
                      <DeleteWithReason
                        
                        onConfirm={(reason) => attachmentsRepo.softDeleteAttachment(a.id, reason)}
                        onSuccess={load}
                        verifyDeletedAfterError={async () => !(await attachmentsRepo.listAttachments(patientId!)).some((current) => current.id === a.id)}
                      />
                    )}
                  </figure>
                );
              })}
            </div>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {/* T9 : une action destructive ne se place jamais au premier niveau, sous le titre. */}
      {!offlineView && canEdit && (
        <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
          <DeleteWithReason
            label={t('del.patient')}
            onConfirm={async (reason) => {
              if (!patientId) return;
              await patients.softDeletePatient(patientId, reason);
            }}
            onSuccess={() => navigate(`/bases/${baseId}`)}
            verifyDeletedAfterError={async () => !!baseId && !!patientId && (await patients.getPatient(baseId, patientId)) === null}
          />
        </div>
      )}

      {/* Lot 2 : sous lg, l'action du quotidien reste sous le pouce. */}
      {addsEncounters && (
        <button type="button" onClick={() => navigate(`/bases/${baseId}/patients/${patientId}/encounters/new`)}
          className="btn-primary fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-20 rounded-full px-5 shadow-lg lg:hidden">
          <Plus size={18} aria-hidden /> {t('encounter.add')}
        </button>
      )}
    </section>
  );
}

// Fiche LIMITEE d'un dossier encore local (cree hors-ligne, en attente de synchronisation).
// Les donnees viennent exclusivement de l'operation cloisonnee de la file : aucun appel
// Supabase, aucune fusion avec la liste serveur. Le serveur revalidera tout a la synchro.
function LocalPendingDetail({ baseId, entry }: { baseId: string; entry: PatientCreateEntry }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const online = useOnline();
  const [labels, setLabels] = useState<Record<string, { label: string; field?: Column }>>({});

  useEffect(() => {
    let alive = true;
    void intakeContextCache.get(baseId).then((ctx) => {
      if (!alive || !ctx) return;
      const map: typeof labels = {};
      for (const f of ctx.fields) map[f.fieldKey] = { label: f.label, field: toColumn(f) };
      setLabels(map);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [baseId]);

  const permanentEntries = Object.entries(entry.payload.permanentData);
  return (
    <section className="max-w-2xl space-y-5 sm:space-y-6">
      <button onClick={() => navigate(`/bases/${baseId}`)} className="text-sm font-medium text-slate-500 hover:text-teal-700">
        ← {t('admin.back')}
      </button>

      <PageHeader
        title={t('sync.intake_patient')}
        eyebrow={<span className="font-mono">{entry.payload.code}</span>}
        badge={(
          <span className={`badge ${entry.state === 'rejected' || entry.state === 'blocked' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
            {entry.state === 'pending' ? t('sync.pending')
              : entry.state === 'syncing' ? t('sync.syncing')
                : entry.state === 'rejected' ? t('sync.rejected')
                  : entry.state === 'conflict' ? t('sync.conflicts') : t('intake.pending_title')}
          </span>
        )}
        actions={!online ? undefined : (
          <button onClick={() => navigate(`/bases/${baseId}/patients/${entry.localPatientId}/encounters/new`)} className="btn-primary">
            <Plus size={16} aria-hidden /> {t('encounter.add')}
          </button>
        )}
      />

      {(entry.payload.fullName || entry.payload.dateOfBirth) && (
        <fieldset className="space-y-1 rounded-2xl border border-amber-200 bg-amber-50/50 p-4 text-sm shadow-sm">
          <legend className="px-1 text-sm font-semibold text-amber-800">{t('patient.identity_section')}</legend>
          <div><span className="text-slate-500">{t('patient.full_name')} :</span> {entry.payload.fullName ?? '—'}</div>
          <div><span className="text-slate-500">{t('patient.dob')} :</span> {entry.payload.dateOfBirth ? formatDate(entry.payload.dateOfBirth, lang) : '—'}</div>
          {entry.payload.phone && <div><span className="text-slate-500">{t('patient.phone')} :</span> {entry.payload.phone}</div>}
          {entry.payload.address && <div><span className="text-slate-500">{t('patient.address')} :</span> {entry.payload.address}</div>}
          {entry.payload.externalIdentifier && <div><span className="text-slate-500">{t('patient.external_id')} :</span> {entry.payload.externalIdentifier}</div>}
        </fieldset>
      )}

      {permanentEntries.length > 0 && (
        <SectionCard title={t('patient.permanent_section')}>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {permanentEntries.map(([key, value]) => (
              <div key={key} className="min-w-0">
                <dt className="truncate text-xs font-medium uppercase tracking-wide text-slate-400" title={labels[key]?.label ?? key}>{labels[key]?.label ?? key}</dt>
                {/* Hors ligne aussi, une valeur manquante codee et un booleen se lisent ; une valeur
                    longue coupee reste lisible au survol. */}
                <dd className="truncate" title={readableValue(value, labels[key]?.field, lang, t)}>{readableValue(value, labels[key]?.field, lang, t)}</dd>
              </div>
            ))}
          </dl>
        </SectionCard>
      )}
      <p className="text-xs text-slate-400">{t('intake.saved_pending')}</p>
    </section>
  );
}
