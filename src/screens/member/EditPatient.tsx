import { errorMessage, isRefreshRequiredError, structuredErrorCode } from '../../lib/errorMessage';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useI18n, useErrorMessage, useStableTranslator } from '../../i18n/useI18n';
import { useAuth } from '../../auth/useAuth';
import { useBaseRepository, usePatientRepository, useTemplateRepository } from '../../data/RepositoryProvider';
import type { Encounter, RecordFormContext } from '../../data/patients';
import { buildCompatiblePatch } from '../../data/patients';
import { definitionVersionId, fieldsForLocalValidation, isMissingRecordFormContextError, mergeRecordFormFields } from '../../data/recordFormContext';
import { recordCompletionSummary, stillEmptyKeys } from '../../domain/recordCompletion';
import type { DiagnosisContext, TemplateCommonLayout, TemplateField, TemplateSection, ValidationRule } from '../../data/types';
import { validateValues, evaluateRules, hiddenFieldKeys, withoutHiddenValues } from '../../domain/validation';
import { saveOnCtrlEnter } from '../../lib/formKeyboard';
import { useToast } from '../../components/Toast';
import { EncounterFields, HiddenValuesConfirmation, HiddenValuesNotice } from './EncounterFields';
import { RepeatableGroup, type RecordSaveOutcome } from './RepeatableGroup';
import { occurrenceContextOf } from '../../domain/occurrenceContext';
import { maskedRepeatableSectionKeys, repeatableGroupFields, repeatableSectionsOf, sectionKeyOf } from '../../domain/templateSections';
import { pendingGroupWithdrawals } from '../../domain/groupWithdrawal';
import { SkeletonList } from '../../components/Skeleton';
import { FormActionBar } from '../../components/FormActionBar';
import { useTopBar } from '../../components/TopBar';
import { useVisibilityWithdrawal } from './useVisibilityWithdrawal';
import { DiagnosisCoverageNotice, useDiagnosisCoverage } from './DiagnosisCoverageNotice';
import { RecordCompletionNotice } from './RecordCompletion';
import { JustificationField } from './JustificationField';
import { useOnline } from '../../data/offline';
import { useDirtyForm } from '../../lib/useUnsavedChanges';
import { useWorkDraft } from './useWorkDraft';
import { WorkDraftPanel } from './WorkDraftPanel';
import { EntryFormNotice, EntryFormPicker, useEntryFormSelection } from './EntryFormPicker';
import { resolveEntryForm, visibilityOnlyRules } from '../../domain/entryForms';

const STATUSES = ['draft', 'complete', 'curated'] as const;

// Correction / completion des DONNEES PERMANENTES d'un patient. Le motif est facultatif ;
// chaque champ modifie est journalise cote serveur (update_patient). En brouillon, on peut
// enregistrer des donnees INCOMPLETES (completion ulterieure) ; la completude n'est exigee
// qu'en visant 'curated'.
export function EditPatient() {
  const { id: baseId, patientId } = useParams();
  // `?field=` (lien « Coder » de « Diagnostics a coder ») : le formulaire s'ouvre sur ce champ.
  const [searchParams] = useSearchParams();
  const focusFieldKey = searchParams.get('field');
  const navigate = useNavigate();
  const { t } = useI18n();
  const tr = useStableTranslator();
  const bases = useBaseRepository();
  const templates = useTemplateRepository();
  const patients = usePatientRepository();
  const { toast } = useToast();
  const { profile } = useAuth();
  const online = useOnline();
  const loadedFor = useRef<string | null>(null);
  const [initialStatus, setInitialStatus] = useState('draft');

  const [fields, setFields] = useState<TemplateField[]>([]);
  const [rules, setRules] = useState<ValidationRule[]>([]);
  // Les regles actives calculent la visibilite/couverture ; les regles historiques restent
  // la seule validation bloquante d'une fiche deja existante.
  const [validationRules, setValidationRules] = useState<ValidationRule[]>([]);
  const [sections, setSections] = useState<TemplateSection[]>([]);
  const [commonLayout, setCommonLayout] = useState<TemplateCommonLayout | undefined>(undefined);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [initialValues, setInitialValues] = useState<Record<string, unknown>>({});
  const [status, setStatus] = useState<string>('draft');
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [recordContext, setRecordContext] = useState<RecordFormContext | null>(null);
  // L55/L56 : contrat diagnostique de LA VERSION du dossier (absent = collecte historique).
  const [diagnosisVersionId, setDiagnosisVersionId] = useState<string | null>(null);
  const [diagnosisContext, setDiagnosisContext] = useState<DiagnosisContext[] | undefined>(undefined);
  const [activeDiagnosisVersionId, setActiveDiagnosisVersionId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocking, setBlocking] = useState<string[]>([]);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [reloadRequired, setReloadRequired] = useState(false);
  const compatibleAttempt = useRef<{ requestKey: string; operationId: string } | null>(null);
  // L74f — enregistrement de la fiche demandé par une occurrence qui en dépend : la promesse
  // reste en attente pendant la confirmation éventuelle, puis dit si la fiche est enregistrée.
  const chainedSave = useRef<((outcome: RecordSaveOutcome) => void) | null>(null);
  // L68 — blocs repetables de la fiche. Une occurrence est une rencontre a part entiere : elle
  // s'ecrit seule, avec son propre verrou, et ne participe jamais a l'enregistrement de la fiche.
  const [canWrite, setCanWrite] = useState(false);
  const [groupFields, setGroupFields] = useState<TemplateField[]>([]);
  const [groupRules, setGroupRules] = useState<ValidationRule[]>([]);
  // L74 — variables permanentes de la version des occurrences : elles seules forment le contexte.
  const [groupContextFields, setGroupContextFields] = useState<TemplateField[]>([]);
  const [occurrences, setOccurrences] = useState<readonly Encounter[] | null>(null);
  const [occurrencesError, setOccurrencesError] = useState<string | null>(null);
  const [groupDirty, setGroupDirty] = useState<Record<string, boolean>>({});

  const labelOf = (key: string) => fields.find((f) => f.fieldKey === key)?.label ?? key;
  const msg = useErrorMessage();
  const back = () => navigate(`/bases/${baseId}/patients/${patientId}`);
  const { track: trackVisibilityWithdrawal } = useVisibilityWithdrawal(rules, fields, sections);
  // Une occurrence ouverte et non enregistree compte comme une saisie en cours : quitter
  // l'ecran doit la signaler, comme n'importe quel champ modifie de la fiche.
  const groupHasDraft = Object.values(groupDirty).some(Boolean);
  const navigation = useDirtyForm({ values, status, reason }, !loading && diagnosisVersionId !== null, `${baseId}:${patientId}`, groupHasDraft);
  // Le tableau d'occurrences se charge A PART : le reste du formulaire ne l'attend pas, et une
  // occurrence ecrite le rafraichit seule (§8.4).
  const reloadOccurrences = useCallback(async () => {
    if (!patientId) return;
    try {
      setOccurrences(await patients.listEncounters(patientId));
      setOccurrencesError(null);
    } catch (e) {
      setOccurrences(null);
      setOccurrencesError(errorMessage(e, tr('common.error')));
    }
  }, [patientId, patients, tr]);
  const work = useWorkDraft({
    // Une fois le contexte E3 obtenu, la soumission passe par le patch compatible : le brouillon
    // clinique historique ne sait pas porter les ajouts actifs et ne doit pas les perdre.
    context: !recordContext && baseId && patientId && diagnosisVersionId && baseVersion !== null ? {
      baseId, targetId: patientId, kind: 'patient_update', templateVersionId: diagnosisVersionId, entityRevision: String(baseVersion),
    } : null,
    ownerId: profile?.id ?? '', payload: { values, status, reason }, dirty: navigation.dirty, online,
    onRestore: (payload) => { setValues(payload.values); setStatus(initialStatus === 'curated' ? 'curated' : payload.status ?? 'draft'); setReason(payload.reason ?? ''); },
  });

  // `quiet` : relecture après un enregistrement enchaîné (L74f). Le formulaire reste monté, donc
  // le brouillon d'occurrence ouvert aussi ; seuls l'état chargé et les occurrences sont relus.
  const load = useCallback(async (quiet = false) => {
    if (!baseId || !patientId) return;
    if (!quiet) setLoading(true);
    setReloadRequired(false);
    try {
      const contextPromise = patients.getPatientFormContext
        ? patients.getPatientFormContext(baseId, patientId).catch((e: unknown) => {
          // Déploiement progressif : l'absence précise de la RPC conserve le parcours ancien ;
          // un refus, une erreur réseau ou un contexte invalide restent visibles.
          if (isMissingRecordFormContextError(e)) return null;
          throw e;
        })
        : Promise.resolve(null);
      const [p, base, context] = await Promise.all([
        patients.getPatient(baseId, patientId),
        bases.getBase(baseId),
        contextPromise,
      ]);
      setCanWrite(base?.role === 'owner' || !!base?.permissions.canEditStructuredData);
      const loadedValues = p?.data ?? {};
      setValues(loadedValues);
      // Keep the synchronous update path aligned with the loaded snapshot. The first
      // keystroke can arrive before the effect below refreshes `valuesRef`; dropping that
      // synchronization would rebuild the patch from `{}` and clear historical fields.
      valuesRef.current = loadedValues;
      setInitialValues(loadedValues);
      setRecordContext(context);
      if (p) { setStatus(p.validationStatus); setInitialStatus(p.validationStatus); setBaseVersion(p.version ?? null); }
      // §7.4 (audit v12, etendu) : un patient HISTORIQUE s'edite avec SA version de gabarit — memes
      // libelles/champs/regles que le serveur. La version courante de la base n'est qu'un repli.
      const historicalVersionId = context?.record_definition_revision ?? p?.templateVersionId ?? base?.base.currentTemplateVersionId ?? null;
      const activeVersionId = context
        ? (definitionVersionId(context.active_definition) ?? base?.base.currentTemplateVersionId ?? historicalVersionId)
        : historicalVersionId;
      if (historicalVersionId) {
        const historicalPromise = templates.getVersion(historicalVersionId);
        const activePromise = activeVersionId && activeVersionId !== historicalVersionId
          ? templates.getVersion(activeVersionId)
          : historicalPromise;
        const [historical, active] = await Promise.all([historicalPromise, activePromise]);
        if (context) {
          setFields(mergeRecordFormFields(context, historical.fields, active.fields, 'patient'));
          setRules(active.rules);
          setValidationRules(historical.rules);
          setSections(active.sections ?? []);
          setCommonLayout(active.version.commonLayout);
        } else {
          const historicalFields = historical.fields.filter((f) => f.scope === 'patient').sort((a, b) => a.displayOrder - b.displayOrder);
          setFields(historicalFields);
          setRules(historical.rules);
          setValidationRules(historical.rules);
          setSections(historical.sections ?? []);
          setCommonLayout(historical.version.commonLayout);
        }
        setDiagnosisVersionId(historical.version.id);
        setDiagnosisContext(context ? active.version.diagnosisContext : historical.version.diagnosisContext);
        setActiveDiagnosisVersionId(active.version.id);
        // Une occurrence est ecrite dans la version COURANTE de la base : c'est celle que
        // create_encounter retient. Le formulaire d'occurrence suit donc la version active, pas
        // la version historique de la fiche.
        const hasGroups = repeatableSectionsOf(active.sections).length > 0;
        setGroupFields(repeatableGroupFields(active.fields, active.sections));
        setGroupRules(active.rules);
        setGroupContextFields(active.fields.filter((field) => field.scope === 'patient'));
        if (!hasGroups) { setOccurrences([]); setOccurrencesError(null); } else void reloadOccurrences();
      } else {
        setFields([]); setRules([]); setValidationRules([]); setSections([]); setCommonLayout(undefined);
        setDiagnosisVersionId(null); setDiagnosisContext(undefined); setActiveDiagnosisVersionId(null);
        setGroupFields([]); setGroupRules([]); setGroupContextFields([]); setOccurrences([]); setOccurrencesError(null);
      }
      setError(null);
      loadedFor.current = `${baseId}:${patientId}`;
    } catch (e) {
      setError(msg(e));
      // Fiche déjà enregistrée mais état local périmé : le prochain envoi partirait en conflit.
      if (quiet) setReloadRequired(true);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [baseId, patientId, bases, templates, patients, reloadOccurrences, msg]);

  useEffect(() => { if (loadedFor.current !== `${baseId}:${patientId}`) void load(); }, [load, baseId, patientId]);

  // L32 — champs masques par une regle d'affichage : ni rendus, ni valides, ni enregistres.
  const { hidden, removed, data: submittedData } = useMemo(() => {
    const hiddenKeys = hiddenFieldKeys(rules, values, fields, sections);
    const stripped = withoutHiddenValues(values, hiddenKeys);
    return { hidden: hiddenKeys, removed: stripped.removed, data: stripped.values };
  }, [rules, values, fields, sections]);
  // L74 — les groupes lisent les valeurs COURANTES de la fiche, enregistrees ou non : cocher un
  // pilote fait apparaitre la colonne et le champ de l'occurrence sans rechargement. Une valeur
  // masquee sur la fiche ne pilote rien.
  const occurrenceContext = useMemo(
    () => occurrenceContextOf(values, groupContextFields, hidden),
    [values, groupContextFields, hidden],
  );
  // Contexte de la fiche ENREGISTREE : c'est celui que le serveur lit pour juger une occurrence.
  const savedOccurrenceContext = useMemo(
    () => occurrenceContextOf(initialValues, groupContextFields, hiddenFieldKeys(rules, initialValues, fields, sections)),
    [initialValues, groupContextFields, rules, fields, sections],
  );

  // L72e — un bloc masqué par cet enregistrement emporte les occurrences de son groupe ; L74b —
  // une variable d'occurrence masquée par la fiche perd sa valeur. La confirmation annonce les
  // deux, et l'enregistrement les déclare au serveur, qui refuse tout écart (conflit, rien
  // n'est écrit).
  const groupWithdrawal = useMemo(
    () => pendingGroupWithdrawals(sections, rules, fields, initialValues, values, occurrences, groupFields),
    [sections, rules, fields, initialValues, values, occurrences, groupFields],
  );

  // E5 : un ajout requis est annonce et compte, mais ne devient pas une obligation retroactive.
  // Le formulaire est donc RENDU avec la meme liste que la validation locale : sans cela,
  // l'ecran afficherait une erreur bloquante pour une variable que l'enregistrement accepte.
  const validationFields = useMemo(() => fieldsForLocalValidation(fields, recordContext), [fields, recordContext]);
  // Formulaire de saisie court : il ne change QUE les variables proposees. Valeurs, visibilite,
  // patch et verrou restent ceux de la fiche entiere, donc tout champ absent est preserve.
  const entry = useEntryFormSelection(baseId, true);
  const shortForm = useMemo(() => {
    if (!entry.selected) return null;
    const resolved = resolveEntryForm(entry.selected, validationFields, rules, sections);
    return {
      ...resolved,
      fields: resolved.fields.map((field) => resolved.dependencyKeys.has(field.fieldKey)
        ? { ...field, description: [t('entryform.dependency'), field.description].filter(Boolean).join(' — ') }
        : field),
    };
  }, [entry.selected, validationFields, rules, sections, t]);
  const shortRules = useMemo(() => visibilityOnlyRules(validationRules), [validationRules]);
  const completion = useMemo(() => recordCompletionSummary(recordContext), [recordContext]);
  const coverage = useDiagnosisCoverage(activeDiagnosisVersionId, diagnosisContext, 'patient', submittedData, fields, rules, sections);
  // Le serveur a decide ce qui est un ajout applicable et ce que le formulaire courant attend ;
  // l'ecran ne fait que retirer du compte ce qui vient d'etre saisi.
  const toFillKeys = useMemo(() => {
    const keys = completion ? stillEmptyKeys(completion.additionKeys, values, hidden) : new Set<string>();
    return shortForm ? new Set([...keys].filter((key) => shortForm.editableKeys.has(key))) : keys;
  }, [completion, values, hidden, shortForm]);
  // §4.5 : le serveur accepte l'absence de motif pour le proprietaire reel de la base. L'ecran
  // se contente de ne plus l'exiger ; un autre compte garde l'obligation actuelle.
  const pendingRequiredKeys = useMemo(() => {
    const keys = completion ? stillEmptyKeys(completion.addedObligationKeys, values, hidden) : new Set<string>();
    return shortForm ? new Set([...keys].filter((key) => shortForm.editableKeys.has(key))) : keys;
  }, [completion, values, hidden, shortForm]);

  // Voir `EncounterForm` : deux mises a jour peuvent partir du meme gestionnaire, la seconde
  // ne doit pas repartir de l'instantane du rendu.
  const valuesRef = useRef(values);
  useEffect(() => { valuesRef.current = values; }, [values]);

  function updatePatientValue(key: string, value: unknown, remove = false) {
    const current = valuesRef.current;
    const next = { ...current };
    if (remove) delete next[key];
    else next[key] = value;
    valuesRef.current = next;
    trackVisibilityWithdrawal(current, next);
    setValues(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    await submitPatient();
  }

  function settleChainedSave(outcome: RecordSaveOutcome) {
    const resolve = chainedSave.current;
    chainedSave.current = null;
    resolve?.(outcome);
  }

  // L74f — une occurrence dont la visibilité dépend de modifications non enregistrées de la
  // fiche demande d'abord l'enregistrement de la fiche, par le chemin ordinaire : mêmes
  // contrôles, même confirmation (avant toute écriture), même déclaration L72e/L74b.
  function saveRecordFirst(): Promise<RecordSaveOutcome> {
    if (busy || chainedSave.current || !online) return Promise.resolve('failed');
    return new Promise((resolve) => {
      chainedSave.current = resolve;
      void submitPatient();
    });
  }

  async function submitPatient() {
    if (!baseId || !patientId || busy) { settleChainedSave('failed'); return; }
    if (work.candidates.length > 0 || work.discarding) { settleChainedSave('failed'); return; }
    if (work.locked) { await persistPatient(); return; }
    const block = shortForm ? [
      // Formulaire court : seuls SES indispensables bloquent. Les requis du formulaire complet
      // ne s'imposent pas a un brouillon ; hors brouillon, le serveur verifie la fiche entiere.
      ...validateValues(shortForm.fields, submittedData, true, hidden)
        .map((fe) => `${labelOf(fe.fieldKey)} : ${fe.message}`),
      ...(status !== 'draft' ? evaluateRules(
        validationRules.map((r) => ({ rule: r.rule, message: r.message, severity: r.severity })),
        submittedData,
        hidden,
      ).blocking : []),
    ] : [
      // En brouillon, aucun compte (mission compris) n'est tenu a la completude, mais les
      // valeurs renseignees sont validees ; des la sortie du brouillon ('complete'), tout
      // est exige, pour tous les comptes.
      ...validateValues(validationFields, submittedData, status !== 'draft', hidden)
        .map((fe) => `${labelOf(fe.fieldKey)} : ${fe.message}`),
      ...(status !== 'draft' ? evaluateRules(
        validationRules.map((r) => ({ rule: r.rule, message: r.message, severity: r.severity })),
        submittedData,
        hidden,
      ).blocking : []),
    ];
    setBlocking(block);
    if (block.length > 0) { settleChainedSave('failed'); return; }

    if ((removed.length > 0 || groupWithdrawal.withdrawals.length > 0 || groupWithdrawal.erasures.length > 0)
      && !confirmationOpen) {
      setConfirmationOpen(true);
      return;
    }
    await persistPatient();
  }

  async function persistPatient() {
    if (!patientId) { settleChainedSave('failed'); return; }
    setConfirmationOpen(false);

    setBusy(true);
    let saved = false;
    try {
      if (baseId && recordContext && patients.updatePatientCompatible) {
        const patch = buildCompatiblePatch(
          initialValues,
          values,
          hidden,
          fields.map((field) => field.fieldKey),
        );
        const withdrawnOccurrences = groupWithdrawal.declaration ?? undefined;
        const requestKey = JSON.stringify([recordContext.context_fingerprint, patch, status, reason.trim(), withdrawnOccurrences ?? null]);
        if (compatibleAttempt.current?.requestKey !== requestKey) {
          compatibleAttempt.current = { requestKey, operationId: crypto.randomUUID() };
        }
        await patients.updatePatientCompatible({
          baseId,
          patientId: patientId!,
          patch,
          validationStatus: status,
          reason: reason.trim(),
          expectedRecordRevision: recordContext.record_revision,
          recordDefinitionRevision: recordContext.record_definition_revision,
          operationId: compatibleAttempt.current.operationId,
          contextFingerprint: recordContext.context_fingerprint,
          ...(withdrawnOccurrences ? { withdrawnOccurrences } : {}),
        });
      } else if (work.enabled) await work.commit();
      else if (groupWithdrawal.declaration) {
        await patients.updatePatientData(patientId, submittedData, status, reason.trim(), baseVersion, groupWithdrawal.declaration);
      } else await patients.updatePatientData(patientId, submittedData, status, reason.trim(), baseVersion);
      saved = true;
      toast(t('toast.patient_saved')); // UI-2
      if (chainedSave.current) {
        // L74f — l'occurrence part ensuite : on reste sur l'écran, avec la fiche relue (révision,
        // contexte E3, empreinte) pour que les enregistrements suivants ne partent pas en conflit.
        compatibleAttempt.current = null;
        setReason('');
        await load(true);
        navigation.resetBaseline();
      } else {
        navigation.markClean();
        back();
      }
    } catch (e) {
      const detail = e as { message?: string };
      const code = structuredErrorCode(e);
      if (code === 'GROUP_WITHDRAWAL_CONFLICT' || code === 'GROUP_WITHDRAWAL_REQUIRED') {
        // Les occurrences ont changé depuis la lecture, ou l'écran n'a pas pu toutes les
        // déclarer : rien n'est écrit, les saisies restent dans `values`.
        setReloadRequired(true);
        setError(t('form.group_withdrawal_conflict'));
      } else if (/CONFLIT_VERSION/i.test(detail?.message ?? '')) {
        setReloadRequired(true);
        // Conserver le libellé historique attendu par les corrections et les tests ; les
        // valeurs locales restent dans `values` et ne sont jamais remplacées par l'erreur.
        setError('Ce patient a ete modifie par une autre personne. Vos changements ne sont pas enregistres : rechargez les donnees avant de recommencer.');
      } else if (isRefreshRequiredError(e)) {
        setReloadRequired(true);
        setError(t('form.refresh_required'));
      } else {
        setError(msg(e));
      }
    } finally {
      setBusy(false);
      settleChainedSave(saved ? 'saved' : 'failed');
    }
  }

  // Audit UI mobile, lot 1 (T1-B, T6) : sous `lg`, la barre haute porte ✕ et le titre du
  // formulaire ; le « Retour » et le titre de la page n'y sont plus repetes.
  useTopBar({ title: t('patient.edit_permanent'), onClose: back, scrolls: true });

  if (loading) return <SkeletonList rows={6} label={t('common.loading')} />;

  const repeatableSections = repeatableSectionsOf(sections);
  const maskedGroups = fields.length === 0 ? maskedRepeatableSectionKeys(sections, rules, values, hidden) : new Set<string>();
  const renderRepeatableGroup = (section: TemplateSection, masked = false) => (
    <RepeatableGroup
      masked={masked}
      section={section}
      fields={groupFields.filter((field) => field.section !== null && sectionKeyOf(field) === section.sectionKey)}
      rules={groupRules}
      context={occurrenceContext}
      savedContext={savedOccurrenceContext}
      patientId={patientId ?? null}
      occurrences={occurrences}
      occurrencesError={occurrencesError}
      onChanged={reloadOccurrences}
      onSaveRecordFirst={saveRecordFirst}
      onDirtyChange={(dirty) => setGroupDirty((current) => current[section.sectionKey] === dirty
        ? current
        : { ...current, [section.sectionKey]: dirty })}
      canWrite={canWrite}
      online={online}
    />
  );
  // L72 D10 — un groupe dont le bloc est masque n'est pas cache en silence : il reste une etape
  // tant qu'il porte une occurrence enregistree, une saisie en cours, ou qu'on ne peut prouver
  // qu'il n'en porte aucune (lecture echouee). Pendant le chargement, rien n'est affirme.
  const renderMaskedGroup = (section: TemplateSection) => {
    const count = (occurrences ?? []).filter((row) => row.groupSectionKey === section.sectionKey).length;
    return (occurrences !== null && count > 0) || occurrencesError || groupDirty[section.sectionKey]
      ? renderRepeatableGroup(section, true)
      : null;
  };

  return (
    <section className="max-w-5xl space-y-5 sm:space-y-6">
      {navigation.guard}
      <div>
        <button onClick={back} className="text-sm font-medium text-slate-500 hover:text-teal-700 max-lg:hidden">← {t('admin.back')}</button>
        <h1 className="page-title mt-2 max-lg:sr-only">{t('patient.edit_permanent')}</h1>
      </div>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {/* Meme place qu'a la creation : sous l'en-tete, avant le brouillon et le formulaire. */}
      <div className="space-y-1">
        <EntryFormPicker forms={entry.forms} selected={entry.selected} onSelect={entry.select} disabled={busy || work.locked} />
        <EntryFormNotice mode="edit" selected={entry.selected} problem={entry.problem} unavailableCount={shortForm?.unavailableKeys.length} />
      </div>
      <WorkDraftPanel draft={work} online={online} />

      <form onSubmit={submit} onKeyDown={saveOnCtrlEnter} className="space-y-5">
        {/* Une saisie precedente attend d'etre reprise ou supprimee (bandeau ci-dessus) : tant
            qu'elle n'est pas tranchee, aucune session de brouillon n'existe et l'enregistrement
            echouerait apres coup avec « brouillons serveur indisponibles ». */}
        <fieldset disabled={busy || work.locked || work.candidates.length > 0 || work.discarding} className="min-w-0 space-y-5">
        {/* Un formulaire court garde le statut du dossier : le passer « complet » exigerait la
            fiche entiere, que ce formulaire ne montre pas. */}
        {!shortForm && <label className="flex flex-col text-sm">
          <span className="text-slate-700">{t('encounter.status')}</span>
          <select className="input mt-1 w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => (
              <option key={s} value={s} disabled={initialStatus === 'curated' && s !== 'curated'}>{t(`encstatus.${s}`)}</option>
            ))}
          </select>
        </label>}

        {/* E5 : les variables ajoutees depuis l'enregistrement de cette fiche, comptees a partir
            du contexte serveur. Rien n'est prerempli et le statut clinique reste celui choisi. */}
        <RecordCompletionNotice
          labels={[...toFillKeys].map(labelOf)}
          requiredLabels={[...pendingRequiredKeys].map(labelOf)}
        />

        {shortForm ? (
          <EncounterFields
            fields={shortForm.fields}
            values={values}
            hiddenKeys={hidden}
            sections={sections}
            commonLayout={commonLayout}
            rules={shortRules}
            requireComplete
            toFillKeys={toFillKeys}
            onChange={(k, v) => updatePatientValue(k, v)}
            onRemove={(key) => updatePatientValue(key, undefined, true)}
            focusFieldKey={focusFieldKey}
          />
        ) : fields.length === 0 ? (
          <>
            <p className="text-sm text-slate-500">{t('patient.no_permanent_fields')}</p>
            {/* Sans variable de fiche, `SectionedFields` n'est pas rendu : le meme verdict de
                masquage s'applique ici, par le meme calcul. */}
            {repeatableSections.map((section) => {
              const content = maskedGroups.has(section.sectionKey) ? renderMaskedGroup(section) : renderRepeatableGroup(section);
              return content && (
                <fieldset key={section.sectionKey} className="min-w-0 rounded-xl border border-slate-200 px-4 pb-4 dark:border-slate-700">
                  <legend className="px-1 text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {section.label?.trim() || section.sectionKey}
                  </legend>
                  {content}
                </fieldset>
              );
            })}
          </>
        ) : (
          <EncounterFields
            fields={validationFields}
            values={values}
            hiddenKeys={hidden}
            sections={sections}
            commonLayout={commonLayout}
            rules={validationRules}
            requireComplete={status !== 'draft'}
            toFillKeys={toFillKeys}
            onChange={(k, v) => updatePatientValue(k, v)}
            onRemove={(key) => updatePatientValue(key, undefined, true)}
            focusFieldKey={focusFieldKey}
            repeatableGroup={renderRepeatableGroup}
            visibilityRules={rules}
            maskedRepeatableGroup={renderMaskedGroup}
          />
        )}

        {/* L56 : information NON BLOQUANTE sur les diagnostics sans bloc. Elle ne conditionne
            ni la validation, ni le statut, et n'est jamais enregistree. */}
        <DiagnosisCoverageNotice coverage={coverage} />

        <HiddenValuesNotice removedKeys={removed} fields={fields} />

        {confirmationOpen && (
          <HiddenValuesConfirmation
            removedKeys={removed}
            withdrawals={groupWithdrawal.withdrawals}
            erasures={groupWithdrawal.erasures}
            fields={fields}
            onConfirm={() => void persistPatient()}
            onCancel={() => { setConfirmationOpen(false); settleChainedSave('cancelled'); }}
          />
        )}

        <JustificationField value={reason} onChange={setReason} />

        {blocking.length > 0 && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <ul className="list-disc pl-5">
              {blocking.map((b, i) => (<li key={i}>{b}</li>))}
            </ul>
          </div>
        )}

        </fieldset>
        <FormActionBar
          onCancel={back}
          extra={reloadRequired && <button type="button" onClick={() => navigation.protect(async () => { navigation.resetBaseline(); await load(); })} className="btn-secondary">{t('form.reload_data')}</button>}
        >
          <button type="submit" disabled={busy || work.candidates.length > 0 || work.discarding} className="btn-primary max-sm:flex-1">{t('patient.save_changes')}</button>
        </FormActionBar>
      </form>
    </section>
  );
}
