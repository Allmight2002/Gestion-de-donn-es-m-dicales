import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Send } from 'lucide-react';
import { formatDate } from '../../lib/formatDate';
import { useI18n, useErrorMessage, useStableTranslator } from '../../i18n/useI18n';
import { useAuth } from '../../auth/useAuth';
import { isMissionAccount } from '../../auth/logic';
import { useBaseRepository, useCurationRepository, usePaperReadingRepository, usePatientRepository, useTemplateRepository } from '../../data/RepositoryProvider';
import { hiddenFieldKeys, validateValues, withoutHiddenValues } from '../../domain/validation';
import { isMultipleTerminology, type DiagnosisContext, type TemplateCommonLayout, type TemplateField, type TemplateSection, type ValidationRule } from '../../data/types';
import type { IdentityMatch } from '../../data/patients';
import { newOfflineId, useOnline } from '../../data/offline';
import {
  enqueuePatientCreate, intakeContextCache, isOfflineIntakeEnabled, offlinePatientCode,
  type OfflineIntakeContext,
} from '../../data/offlineIntake';
import { saveOnCtrlEnter } from '../../lib/formKeyboard';
import { useToast } from '../../components/Toast';
import { FieldInput } from './FieldInput';
import { CalculatedValue, FieldLabel, HiddenValuesConfirmation, HiddenValuesNotice, SectionedFields } from './EncounterFields';
import { isCalculatedField } from '../../domain/fieldFormula';
import { ChoiceWithProposal } from './ChoiceWithProposal';
import { findProposalField, isProposalSource, proposalKeysOf } from '../../domain/proposalField';
import { forgetPrefilled, initialValuesFromDefaults, isClearedValue } from '../../domain/fieldDefaults';
import { Checkbox } from '../../components/Checkbox';
import { SkeletonList } from '../../components/Skeleton';
import { FormActionBar } from '../../components/FormActionBar';
import { useTopBar, useTopBarActions } from '../../components/TopBar';
import { DatePickerInput } from '../../components/DatePickerInput';
import { useVisibilityWithdrawal } from './useVisibilityWithdrawal';
import { DiagnosisCoverageNotice, useDiagnosisCoverage } from './DiagnosisCoverageNotice';
import { useDirtyForm } from '../../lib/useUnsavedChanges';
import { repeatableFieldKeys, repeatableGroupFields, sectionKeyOf } from '../../domain/templateSections';
import {
  hasUnsavedOccurrences, replayPendingOccurrences, unsavedOccurrences, type PendingOccurrence,
} from '../../domain/pendingOccurrences';
import { PendingRepeatableGroup } from './PendingRepeatableGroup';
import { occurrenceContextOf, occurrenceNeedsReview } from '../../domain/occurrenceContext';
import { useWorkDraft } from './useWorkDraft';
import { WorkDraftPanel } from './WorkDraftPanel';
import { PatientDraftDialog } from './PatientDraftDialog';
import { localWorkDraftRepository } from '../../data/localWorkDrafts';
import { EntryFormNotice, EntryFormPicker, useEntryFormSelection } from './EntryFormPicker';
import { resolveEntryForm, visibilityOnlyRules, withoutUnshownProposals } from '../../domain/entryForms';
import { PaperReadingPanel } from './PaperReadingPanel';
import { reportClientError } from '../../lib/reportError';
import { paperPhotoQueue } from '../../data/paperPhotoQueue';

// Ecran patient (cahier v3.0). Deux modes :
//  - 'manual'  : le medecin saisit lui-meme identite + donnees permanentes -> fiche patient.
//  - 'submit'  : le medecin saisit SEULEMENT l'identite (nom + date de naissance requis),
//                cree le patient, puis CONFIE le cas au staff (pool) -> page de depot des
//                documents deidentifies. Les donnees analytiques seront saisies par le staff.
export function NewPatient({ mode = 'manual' }: { mode?: 'manual' | 'submit' }) {
  const { id: baseId } = useParams();
  const [params] = useSearchParams();
  // A confirmed route change between bases starts a fresh form instance, including local
  // repeatable editors and patient identity fields. The guard stays mounted until navigation
  // is confirmed, then the key change resets every draft from the previous base.
  // Photos de feuilles (`?photo=n`) : chaque fiche repart d'un formulaire neuf.
  return <NewPatientForm key={`${baseId ?? ''}:${mode}:${params.get('photo') ?? ''}`} mode={mode} />;
}

function NewPatientForm({ mode }: { mode: 'manual' | 'submit' }) {
  const { id: baseId } = useParams();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const tr = useStableTranslator();
  const online = useOnline();
  const [useLocalSupport] = useState(() => !online && isOfflineIntakeEnabled() && mode === 'manual');
  const bases = useBaseRepository();
  const templates = useTemplateRepository();
  const patients = usePatientRepository();
  const curation = useCurationRepository();
  const paperReading = usePaperReadingRepository();
  // Lectures de feuille papier faites sur cet ecran : rattachees a la fiche une fois creee.
  const paperReadingIds = useRef<string[]>([]);
  // Photos choisies depuis le « + » de la base : une fiche par photo, ou toutes les pages d'une
  // fiche quand le formulaire en a plusieurs. Rien de cela ne quitte l'appareil.
  const [params] = useSearchParams();
  const [queued] = useState(() => (mode === 'manual' && baseId && params.get('photo') ? paperPhotoQueue.current(baseId) : null));
  const [queuedPhotos] = useState(() => (queued && baseId ? paperPhotoQueue.remaining(baseId) : []));
  const [photosUsed, setPhotosUsed] = useState(1);
  const submitAttempt = useRef<{ fingerprint: string; idempotencyKey: string } | null>(null);
  const intakeAttempt = useRef<{ fingerprint: string; operationKey: string } | null>(null);
  const loadedFor = useRef<string | null>(null);
  const defaultsApplied = useRef(false); // L28 : les propositions ne s'appliquent qu'au premier chargement
  const { toast } = useToast();
  const { profile } = useAuth();
  // Confier au pool de curation releve de la curation, fermee aux comptes de mission
  // (docs/spec-comptes-mission.md §4) : la base refuse aussi cette voie.
  const maySubmitToCuration = !isMissionAccount(profile);
  // Formulaire de saisie court (en ligne, saisie directe), offert a tout compte qui cree des fiches.
  // Sans `?form=`, l'ecran s'ouvre sur le formulaire par defaut choisi par le proprietaire.
  const entry = useEntryFormSelection(baseId, mode === 'manual' && !useLocalSupport, { applyDefault: true });

  const [fields, setFields] = useState<TemplateField[]>([]);
  // Tous les champs de la version : ils redonnent la mise en page de la feuille imprimee.
  const [layoutFields, setLayoutFields] = useState<TemplateField[]>([]);
  const [rules, setRules] = useState<ValidationRule[]>([]);
  const [sections, setSections] = useState<TemplateSection[]>([]);
  const [commonLayout, setCommonLayout] = useState<TemplateCommonLayout | undefined>(undefined);
  // L55/L56 : contrat diagnostique de LA VERSION du dossier (absent = collecte historique).
  const [versionId, setVersionId] = useState<string | null>(null);
  const [diagnosisContext, setDiagnosisContext] = useState<DiagnosisContext[] | undefined>(undefined);
  const [isCrossSectional, setIsCrossSectional] = useState(false);
  const [canViewIdentity, setCanViewIdentity] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [code, setCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [externalId, setExternalId] = useState('');
  const [dob, setDob] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [permanent, setPermanent] = useState<Record<string, unknown>>({});
  // Cles preremplies par le jeu de variables et pas encore touchees (L28) : sert uniquement
  // a l'affichage. Rien n'en est enregistre.
  const [prefilled, setPrefilled] = useState<Set<string>>(new Set());
  const [matches, setMatches] = useState<IdentityMatch[]>([]);
  const [ackDuplicate, setAckDuplicate] = useState(false); // B5 : confirmation « patient different »
  const [confirmationOpen, setConfirmationOpen] = useState(false);

  // L69 — une rencontre exige un patient existant. Les occurrences saisies ici restent donc
  // EN MEMOIRE, marquees « non enregistree », et sont rejouees DANS L'ORDRE apres
  // `create_patient`. Voir `domain/pendingOccurrences` pour les trois proprietes tenues.
  const [groupFields, setGroupFields] = useState<TemplateField[]>([]);
  const [pending, setPending] = useState<PendingOccurrence[]>([]);
  const [pendingEditorSections, setPendingEditorSections] = useState<Set<string>>(() => new Set());
  // Fiche deja creee : elle EXISTE cote serveur. Une reprise rejoue les occurrences restantes
  // et ne repasse JAMAIS par `create_patient` — sans quoi une seconde fiche apparaitrait.
  const [createdPatient, setCreatedPatient] = useState<{ id: string; code: string | null } | null>(null);
  const msg = useErrorMessage();
  const labelOf = (key: string) => fields.find((f) => f.fieldKey === key)?.label ?? key;
  const { track: trackVisibilityWithdrawal } = useVisibilityWithdrawal(rules, fields, sections);
  // Une ligne tamponnee non ecrite est une saisie en cours : quitter l'ecran doit la signaler,
  // exactement comme un champ modifie. Le compte entre donc dans l'empreinte du formulaire.
  const unsaved = unsavedOccurrences(pending);
  const navigation = useDirtyForm(
    {
      code, fullName, externalId, dob, phone, address, permanent,
      unsavedOccurrences: unsaved.length,
      pendingOccurrenceEditor: pendingEditorSections.size > 0,
    },
    !loading && versionId !== null,
    `${baseId}:${mode}`,
  );
  // Formulaire court : seules les variables proposees changent. Une proposition du jeu de
  // variables (valeur par defaut) qui n'est pas affichee n'est jamais envoyee : une donnee non
  // renseignee reste vide, elle ne devient pas « non » ou « normal » a l'insu de la personne.
  const shortForm = useMemo(() => {
    if (!entry.selected) return null;
    const resolved = resolveEntryForm(entry.selected, fields, rules, sections);
    return {
      ...resolved,
      fields: resolved.fields.map((field) => resolved.dependencyKeys.has(field.fieldKey)
        ? { ...field, description: [t('entryform.dependency'), field.description].filter(Boolean).join(' — ') }
        : field),
    };
  }, [entry.selected, fields, rules, sections, t]);
  const shortRules = useMemo(() => visibilityOnlyRules(rules), [rules]);
  const shownKeys = shortForm?.editableKeys ?? null;
  const entryValues = useMemo(() => withoutUnshownProposals(permanent, prefilled, shownKeys), [permanent, prefilled, shownKeys]);

  const work = useWorkDraft({
    repository: useLocalSupport ? localWorkDraftRepository : undefined,
    support: useLocalSupport ? 'local' : 'server',
    context: mode === 'manual' && baseId && versionId ? {
      baseId, kind: 'patient_create', targetId: null, templateVersionId: versionId, entityRevision: null,
    } : null,
    ownerId: profile?.id ?? '', payload: { values: entryValues, code }, dirty: navigation.dirty, online,
    onRestore: (payload) => { setPermanent(payload.values); setCode(payload.code ?? ''); setPrefilled(new Set()); },
  });

  // Detection de doublon (confort) : des que nom + date de naissance sont saisis, on cherche
  // un patient existant a la meme identite. Non bloquant ; on propose d'ouvrir sa fiche ou
  // d'ajouter une rencontre plutot que de recreer un dossier.
  useEffect(() => {
    const name = fullName.trim();
    setAckDuplicate(false); // toute nouvelle identite doit etre re-confirmee
    if (!canViewIdentity || !baseId || !name || !dob) { setMatches([]); return; }
    let active = true;
    const handle = setTimeout(() => {
      patients.findIdentityMatches(baseId, name, dob).then((result) => { if (active) setMatches(result); }).catch(() => { if (active) setMatches([]); });
    }, 400);
    return () => { active = false; clearTimeout(handle); };
  }, [baseId, canViewIdentity, fullName, dob, patients]);

  // Applique un contexte de saisie prepare EN LIGNE : meme gabarit, memes regles,
  // memes droits que le formulaire connecte — sans aucune ligne patient.
  const applyIntakeContext = (ctx: OfflineIntakeContext): void => {
    const patientFields = ctx.fields
      .filter((f) => f.scope === 'patient')
      .sort((a, b) => a.displayOrder - b.displayOrder);
    setRules(ctx.rules);
    setSections(ctx.sections ?? []);
    setCommonLayout(ctx.commonLayout);
    // Le contexte prepare EN LIGNE transporte deja le contrat et sa version : le hors-ligne
    // n'ouvre rien de plus, l'information s'affiche simplement a l'identique.
    setVersionId(ctx.templateVersionId);
    setDiagnosisContext(ctx.diagnosisContext);
    setIsCrossSectional(ctx.observationModel === 'cross_sectional');
    setCanViewIdentity(ctx.permissions.canViewIdentity);
    setFields(patientFields);
    if (!defaultsApplied.current) {
      defaultsApplied.current = true;
      const proposed = initialValuesFromDefaults(patientFields);
      setPermanent(proposed.values);
      setPrefilled(proposed.prefilled);
    }
  };

  const load = useCallback(async () => {
    if (!baseId) return;
    setLoading(true);
    try {
      // SAISIE HORS-LIGNE (intake-only) : la creation vient du contexte prepare en ligne ;
      // la lecture de la base reste indisponible et rien d'autre n'est charge du reseau.
      if (!online && isOfflineIntakeEnabled()) {
        const ctx = await intakeContextCache.get(baseId);
        if (!ctx) {
          setError(tr('intake.context_required'));
          return;
        }
        applyIntakeContext(ctx);
        loadedFor.current = baseId;
        setError(null);
        return;
      }
      const base = await bases.getBase(baseId);
      if (!base?.base.currentTemplateVersionId) {
        setError(tr('common.error'));
        return;
      }
      // L32 : les regles d'affichage voyagent avec les champs ; sans elles l'ecran de creation
      // montrerait des variables que le formulaire de suivi masque.
      const version = await templates.getVersion(base.base.currentTemplateVersionId);
      const fields = version.fields;
      setLayoutFields(fields);
      setRules(version.rules);
      setSections(version.sections ?? []);
      setCommonLayout(version.version.commonLayout);
      setVersionId(version.version.id);
      setDiagnosisContext(version.version.diagnosisContext);
      setIsCrossSectional((base.base.observationModel ?? 'longitudinal') === 'cross_sectional');
      setCanViewIdentity(base.role === 'owner' || base.permissions.canViewIdentity);
      const patientFields = fields.filter((f) => f.scope === 'patient').sort((a, b) => a.displayOrder - b.displayOrder);
      setFields(patientFields);
      // L69 — variables des blocs REPETABLES. Elles decrivent une occurrence, pas la fiche :
      // elles ne rejoignent jamais `fields`, et leur saisie passe par le tableau du bloc.
      setGroupFields(repeatableGroupFields(fields, version.sections));
      // Preremplissage : CREATION seulement, cote client uniquement, et UNE SEULE FOIS -- un
      // rechargement ne doit pas faire reapparaitre une proposition que la personne a effacee.
      // Le serveur, lui, n'ecrit jamais ces valeurs de lui-meme.
      if (!defaultsApplied.current) {
        defaultsApplied.current = true;
        const proposed = initialValuesFromDefaults(patientFields);
        setPermanent(proposed.values);
        setPrefilled(proposed.prefilled);
      }
      setError(null);
      loadedFor.current = baseId;
    } catch (e) {
      setError(msg(e));
    } finally {
      setLoading(false);
    }
  }, [baseId, bases, templates, online, msg, tr]);

  useEffect(() => {
    if (loadedFor.current !== baseId) void load();
  }, [load, baseId]);

  // L32 — une variable masquee ne se saisit pas et sa valeur ne part pas au serveur.
  const { hidden, removed, data: permanentData } = useMemo(() => {
    const hiddenKeys = hiddenFieldKeys(rules, permanent, fields, sections);
    const stripped = withoutHiddenValues(permanent, hiddenKeys);
    return { hidden: hiddenKeys, removed: stripped.removed, data: stripped.values };
  }, [rules, permanent, fields, sections]);

  const coverage = useDiagnosisCoverage(versionId, diagnosisContext, 'patient', permanentData, fields, rules, sections);

  const entryData = useMemo(() => withoutUnshownProposals(permanentData, prefilled, shownKeys), [permanentData, prefilled, shownKeys]);
  // L74 — les occurrences tamponnees s'evaluent contre les valeurs LOCALES de la fiche, celles
  // que `create_patient` enregistrera juste avant leur rejeu : l'ecran et le serveur rendent le
  // meme verdict. Une ligne que la fiche a rendue incoherente depuis sa saisie est a revoir.
  const occurrenceContext = useMemo(() => occurrenceContextOf(entryData, fields), [entryData, fields]);
  const stalePendingIds = useMemo(() => new Set(unsavedOccurrences(pending).filter((row) => {
    const section = sections.find((candidate) => candidate.sectionKey === row.sectionKey);
    if (!section) return false;
    return occurrenceNeedsReview(row, {
      rules,
      fields: groupFields.filter((field) => field.section !== null && sectionKeyOf(field) === row.sectionKey),
      sections: [{ ...section, isRepeatable: false }],
      context: occurrenceContext,
    });
  }).map((row) => row.localId)), [pending, sections, rules, groupFields, occurrenceContext]);

  // Voir `EncounterForm` : deux mises a jour peuvent partir du meme gestionnaire, la seconde
  // ne doit pas repartir de l'instantane du rendu.
  const permanentRef = useRef(permanent);
  useEffect(() => { permanentRef.current = permanent; }, [permanent]);

  function updatePermanent(key: string, value: unknown, remove = false) {
    const current = permanentRef.current;
    const next = { ...current };
    if (remove) delete next[key];
    else next[key] = value;
    permanentRef.current = next;
    trackVisibilityWithdrawal(current, next);
    setPermanent(next);
  }

  // Mode hors-ligne intake-only actif pour CET ecran (formulaire + soumission locaux).
  const offlineIntakeActive = useLocalSupport && isOfflineIntakeEnabled() && mode === 'manual';

  /**
   * Rejeu ORDONNE du tampon, apres `create_patient`. Un `create_encounter` par ligne, dans
   * l'ordre de saisie, en s'arretant a la premiere qui echoue : ecrire la suivante la placerait
   * avant elle. Les lignes deja ecrites portent leur identifiant serveur et sont sautees — c'est
   * ce qui rend la reprise sans doublon, quel qu'en soit le nombre.
   *
   * Retourne `true` quand il ne reste plus AUCUNE ligne non enregistree : seul ce cas autorise
   * l'ecran a se declarer propre et a naviguer.
   */
  async function replayOccurrences(patientId: string, rows: PendingOccurrence[], limit?: number): Promise<boolean> {
    const outcome = await replayPendingOccurrences(
      rows,
      (row) => patients.createEncounter(patientId, {
        encounterType: 'autre',
        // Une lesion n'a pas de date ; le bloc peut porter la sienne parmi ses variables (§4.3).
        encounterDate: null,
        validationStatus: row.validationStatus,
        ageUnit: 'years',
        data: row.data,
        groupSectionKey: row.sectionKey,
      }, `l69-occurrence:${row.localId}`),
      { limit, describeError: msg },
    );
    setPending(outcome.rows);
    return !hasUnsavedOccurrences(outcome.rows);
  }

  /** Reprise depuis le bandeau : la fiche existe deja, seules les lignes restantes partent. */
  async function resumeOccurrences(limit?: number) {
    if (!createdPatient || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (await replayOccurrences(createdPatient.id, pending, limit)) {
        toast(t('toast.patient_saved'));
        navigation.markClean();
        leaveAfterSave(createdPatient.id);
      }
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  }

  /** Abandon explicite d'une ligne refusee ; une reponse perdue doit etre resolue avant abandon. */
  function discardPending(localId: string) {
    if (pending.some((row) => row.localId === localId && row.deliveryState === 'unknown')) return;
    setPending((rows) => rows.filter((row) => row.localId !== localId));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || work.loading || work.candidates.length || work.discarding) return;
    if (pendingEditorSections.size > 0) return;
    if (stalePendingIds.size > 0) { setError(t('occurrence_context.pending_stale')); return; }
    if (work.locked) { await persistPatient(); return; }
    // En hors-ligne intake-only, un code vide est ACCEPTED : il est genere depuis la cle
    // d'operation (stable, improbable a collision) a la mise en file. En ligne, le code
    // est attribue par la base dans la transaction de creation.
    if (!baseId) return;
    // Mode "confier au staff" : nom complet + date de naissance OBLIGATOIRES.
    if (mode === 'submit' && (!fullName.trim() || !dob)) {
      setError(t('patient.identity_required'));
      return;
    }
    if (mode === 'manual' && shortForm) {
      // Formulaire court : seuls SES indispensables bloquent ; la fiche reste un brouillon.
      const requiredMissing = validateValues(shortForm.fields, entryData, true, hidden).map((fe) => `${labelOf(fe.fieldKey)} : ${fe.message}`);
      if (requiredMissing.length > 0) {
        setError(requiredMissing.join(' · '));
        return;
      }
    } else if (mode === 'manual') {
      const requiredMissing = [
        // Une fiche nait en brouillon : saisie partielle permise a tout compte, y compris de
        // mission ; la completude n'est exigee qu'a la soumission (le serveur le verifie).
        ...validateValues(fields, permanentData, false, hidden).map((fe) => `${labelOf(fe.fieldKey)} : ${fe.message}`),
      ];
      if (requiredMissing.length > 0) {
        setError(requiredMissing.join(' · '));
        return;
      }
    }
    if (mode === 'manual' && removed.length > 0 && !confirmationOpen) {
      setConfirmationOpen(true);
      return;
    }
    await persistPatient();
  }

  async function persistPatient() {
    if (pendingEditorSections.size > 0) return;
    if (!baseId) return;
    // La fiche existe deja : cette soumission ne peut plus etre qu'une reprise des occurrences
    // restantes. Repasser par la creation produirait une seconde fiche pour le meme patient.
    if (createdPatient) { await resumeOccurrences(); return; }
    const patientCurationInput = mode === 'submit' ? {
      fullName: fullName.trim(), dateOfBirth: dob, phone: phone || null,
      address: address || null, externalIdentifier: externalId.trim() || null,
    } : null;
    const submitFingerprint = patientCurationInput ? JSON.stringify(patientCurationInput) : null;
    const isSameOperationRetry = submitFingerprint !== null
      && submitAttempt.current?.fingerprint === submitFingerprint;
    setConfirmationOpen(false);
    setBusy(true);
    try {
      // B5 : verification FRAICHE au moment de l'enregistrement. La detection debouncee (400 ms)
      // peut ne pas avoir abouti si la saisie est rapide (copier-coller + Entree) -> sans cette
      // re-verification, la garde se contourne involontairement par la vitesse. Best-effort :
      // si la recherche echoue (reseau), on n'empeche pas la creation.
      if (canViewIdentity && !work.locked && !isSameOperationRetry && !ackDuplicate && fullName.trim() && dob) {
        let live = matches;
        try { live = await patients.findIdentityMatches(baseId, fullName.trim(), dob); setMatches(live); } catch { /* best-effort */ }
        if (live.length > 0) {
          const message = t('patient.duplicate_confirm_required');
          setError(message);
          toast(message, 'warning');
          return; // (finally libere busy)
        }
      }
      if (patientCurationInput && submitFingerprint) {
        // Une tentative ayant atteint la RPC conserve sa cle. Si sa reponse se perd, le retry
        // strictement identique doit atteindre la RPC idempotente sans etre bloque par le patient
        // que la premiere tentative a peut-etre deja cree. Toute modification produit une nouvelle
        // empreinte, une nouvelle cle et repasse par la detection normale des doublons.
        if (!isSameOperationRetry) {
          submitAttempt.current = { fingerprint: submitFingerprint, idempotencyKey: crypto.randomUUID() };
        }
        const created = await curation.createPatientCuration(baseId, {
          ...patientCurationInput,
          idempotencyKey: submitAttempt.current!.idempotencyKey,
        });
        toast(`${t('toast.patient_saved')} (${t('patient.code')}: ${created.patientCode})`);
        navigation.markClean();
        navigate(`/curation/${created.taskId}`);
        return;
      }
      // SAISIE HORS-LIGNE : enregistrement LOCAL (aucun appel reseau requis), dans la file
      // cloisonnee. La cle d'operation est posee ici et reste stable si l'utilisateur re-soumet.
      if (offlineIntakeActive) {
        if (work.enabled) {
          const created = await work.commit({ fullName: canViewIdentity ? fullName.trim() || null : null,
            dateOfBirth: canViewIdentity ? dob || null : null, phone: canViewIdentity ? phone || null : null,
            address: canViewIdentity ? address || null : null, externalIdentifier: canViewIdentity ? externalId.trim() || null : null });
          navigation.markClean(); toast(`${t('intake.saved_pending')} (${created.code})`, 'success'); navigate(`/bases/${baseId}`); return;
        }
        const fingerprint = JSON.stringify({ code, fullName, dob, phone, address, externalId, permanentData });
        if (intakeAttempt.current?.fingerprint !== fingerprint) intakeAttempt.current = { fingerprint, operationKey: newOfflineId() };
        const operationKey = intakeAttempt.current.operationKey;
        const entry = await enqueuePatientCreate({
          baseId,
          operationKey,
          payload: {
            code: code.trim() || await offlinePatientCode(operationKey),
            fullName: canViewIdentity ? (fullName.trim() || null) : null,
            dateOfBirth: canViewIdentity ? (dob || null) : null,
            phone: canViewIdentity ? (phone || null) : null,
            address: canViewIdentity ? (address || null) : null,
            externalIdentifier: canViewIdentity ? (externalId.trim() || null) : null,
            permanentData,
          },
        });
        toast(`${t('intake.saved_pending')} (${entry.payload.code})`, 'success');
        navigation.markClean();
        navigate(`/bases/${baseId}`); // la file locale est visible sur l'accueil de la base
        return;
      }
      const identity = {
        fullName: canViewIdentity ? (fullName.trim() || null) : null,
        dateOfBirth: canViewIdentity ? (dob || null) : null,
        phone: canViewIdentity ? (phone || null) : null,
        address: canViewIdentity ? (address || null) : null,
        externalIdentifier: canViewIdentity ? (externalId.trim() || null) : null,
      };
      const created = work.enabled ? await work.commit(identity) : await patients.createPatient(baseId, { ...identity, permanentData: entryData });
      // La fiche EXISTE des cet instant. Elle est retenue avant tout rejeu : si une occurrence
      // echoue, la reprise doit partir de cette fiche-la et n'en creer aucune autre.
      setCreatedPatient({ id: created.id, code: created.code ?? null });
      linkPaperReadings(created.id);
      // L69 — rejeu ORDONNE des occurrences tamponnees. Tant qu'une ligne manque, l'ecran ne se
      // declare ni propre ni termine : il reste ouvert sur l'etat reel.
      if (!await replayOccurrences(created.id, pending)) return;
      toast(`${t('toast.patient_saved')} (${t('patient.code')}: ${created.code ?? '—'})`); // UI-2
      navigation.markClean();
      leaveAfterSave(created.id);
    } catch (e) {
      // QA : le doublon de CODE patient (contrainte unique) doit parler a l'utilisateur,
      // pas afficher un message SQL brut (« duplicate key value violates ... »).
      const err = e as { code?: string; message?: string };
      if (err?.code === '23505' || /duplicate key|uq_identity_base_code/i.test(err?.message ?? '')) {
        const message = t('patient.code_taken');
        setError(message);
        toast(message, 'warning');
      } else {
        setError(msg(e));
      }
    } finally {
      setBusy(false);
    }
  }

  /** Fiche enregistree : photo suivante s'il en reste, sinon la fiche (ou la base apres des photos). */
  function leaveAfterSave(patientId: string) {
    if (queued && baseId) {
      nextPhoto();
      return;
    }
    navigate(`/bases/${baseId}/patients/${patientId}`);
  }

  /** Photos : passe celles de cette fiche, puis ouvre la suivante ou revient a la base. */
  function nextPhoto() {
    if (!baseId) return;
    const next = paperPhotoQueue.advance(baseId, photosUsed);
    if (next) {
      navigate(`/bases/${baseId}/patients/new/manual?photo=${next.position}`, { replace: true });
      return;
    }
    toast(t('paperread.queue_done'));
    navigate(`/bases/${baseId}`);
  }

  /** Provenance : la fiche creee garde la trace des lectures de feuille faites sur cet ecran. */
  function linkPaperReadings(recordId: string) {
    const ids = paperReadingIds.current;
    if (ids.length === 0) return;
    paperReadingIds.current = [];
    // Sans effet sur la fiche : un echec n'empeche ni l'enregistrement ni la suite.
    void paperReading.linkEntryReadings(ids, recordId).catch((e) => reportClientError(e, undefined, 'data-save'));
  }

  function resetEntry() {
    const proposed = initialValuesFromDefaults(fields);
    setPermanent(proposed.values); permanentRef.current = proposed.values; setPrefilled(proposed.prefilled);
    setCode(''); setFullName(''); setExternalId(''); setDob(''); setPhone(''); setAddress('');
    setMatches([]); setAckDuplicate(false); setError(null); setConfirmationOpen(false);
    submitAttempt.current = null; intakeAttempt.current = null;
    navigation.resetBaseline();
  }

  // Audit UI mobile, lot 1 (T1-B, T6) : sous `lg`, la barre haute porte ✕ et le titre du
  // formulaire ; le « Retour » et le titre de la page n'y sont plus repetes.
  useTopBar({ title: mode === 'submit' ? t('patient.submit_title') : t('patient.new'), onClose: () => navigate(`/bases/${baseId}`), scrolls: true });
  // Lot 2 (5.6-B) : confier au staff reste une sortie de secours ; sous lg, elle passe dans « ⋯ ».
  useTopBarActions(mode === 'manual' && maySubmitToCuration
    ? [{ label: t('create.submit'), onSelect: () => navigate(`/bases/${baseId}/patients/new/submit`) }] : null);

  // Le formulaire par defaut est connu avant le premier affichage : pas de bascule sous les doigts.
  if (loading || entry.loading) return <SkeletonList rows={7} label={t('common.loading')} />;

  // Une proposition est toujours rendue avec sa source. Cela vaut aussi pour les donnees
  // permanentes : le texte libre reste dans le champ compagnon, jamais dans le diagnostic.
  const companionKeys = proposalKeysOf(fields);
  // §5, branche « hors groupe » : une variable de bloc repetable decrit une OCCURRENCE et ne se
  // saisit jamais ligne a ligne sur la fiche. Le filtre de scope l'ecarte deja ; celui-ci tient
  // aussi pour un gabarit dont une variable de bloc serait restee en portee patient.
  const groupKeys = repeatableFieldKeys(fields, sections);
  const visibleFields = fields.filter(
    (field) => !companionKeys.has(field.fieldKey) && !hidden.has(field.fieldKey) && !groupKeys.has(field.fieldKey),
  );

  // L69 — le bloc repetable est rendu A SA PLACE dans le formulaire (§8.1), avec le tableau de
  // L68. Ses lignes restent tamponnees : rien ne part au serveur avant que la fiche existe.
  const renderRepeatableGroup = (section: TemplateSection, masked = false) => (
    <PendingRepeatableGroup
      key={`${baseId ?? ''}:${mode}:${section.sectionKey}`}
      masked={masked}
      section={section}
      fields={groupFields.filter((field) => field.section !== null && sectionKeyOf(field) === section.sectionKey)}
      rules={rules}
      rows={pending.filter((row) => row.sectionKey === section.sectionKey)}
      context={occurrenceContext}
      staleRowIds={stalePendingIds}
      online={online && !offlineIntakeActive}
      busy={busy}
      onAdd={(data, validationStatus) => setPending((rows) => [...rows, {
        localId: crypto.randomUUID(), sectionKey: section.sectionKey, data, validationStatus,
        savedId: null, deliveryState: 'not_attempted', error: null,
      }])}
      // Corriger une ligne efface son dernier echec : le message decrivait les valeurs d'avant.
      onEdit={(localId, data, validationStatus) => setPending((rows) => rows.map((row) => row.localId === localId
        ? { ...row, data, validationStatus, deliveryState: 'not_attempted', error: null }
        : row))}
      onRemove={discardPending}
      onDraftDirtyChange={(dirty) => setPendingEditorSections((current) => {
        if (current.has(section.sectionKey) === dirty) return current;
        const next = new Set(current);
        if (dirty) next.add(section.sectionKey); else next.delete(section.sectionKey);
        return next;
      })}
    />
  );
  // L72 D10 — des lignes tamponnees dans un groupe dont le bloc vient d'etre masque restent
  // annoncees : cachees, elles partiraient quand meme avec la fiche sans que rien ne le dise.
  const renderMaskedGroup = (section: TemplateSection) =>
    pending.some((row) => row.sectionKey === section.sectionKey) || pendingEditorSections.has(section.sectionKey)
      ? renderRepeatableGroup(section, true)
      : null;

  const identification = <div className="space-y-4">
        {offlineIntakeActive ? (
          <label className="block text-sm">
            <span className="font-medium text-slate-700">{t('patient.code')}</span>
            {/* Hors-ligne : aucun RPC n'est disponible, le code reste local jusqu'au rejeu. */}
            <input className="input mt-1" value={code} onChange={(e) => setCode(e.target.value)} />
            <span className="text-xs text-slate-400">{t('patient.code_hint')}</span>
          </label>
        ) : (
          // Lot 2 (5.6-A) : rien a saisir ici ; une ligne suffit a dire d'ou viendra le code.
          <p className="text-xs text-slate-500">{t('patient.code_server_hint')}</p>
        )}

        {/* Le cloisonnement se voit : les champs nominatifs gardent leur cadre et leur
            avertissement, meme depuis que l'identite ouvre le formulaire comme premier bloc. */}
        {canViewIdentity && <fieldset className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
          <legend className="px-1 text-sm font-semibold text-amber-800">{t('patient.identity_section')}</legend>
          <p className="text-xs text-slate-500">{t('patient.identity_note')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-slate-700">{t('patient.full_name')}{mode === 'submit' && <span className="text-red-500"> *</span>}</span>
              <input className="input mt-1" value={fullName} onChange={(e) => setFullName(e.target.value)} required={mode === 'submit'} />
            </label>
            <label className="block text-sm">
              <span className="text-slate-700">{t('patient.external_id')}</span>
              <input className="input mt-1" value={externalId} onChange={(e) => setExternalId(e.target.value)} />
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="block text-sm">
              <span className="text-slate-700">{t('patient.dob')}{mode === 'submit' && <span className="text-red-500"> *</span>}</span>
              <div className="mt-1">
                <DatePickerInput value={dob} ariaLabel={t('patient.dob')} onChange={(value) => setDob(value ?? '')} />
              </div>
            </div>
            <label className="block text-sm">
              <span className="text-slate-700">{t('patient.phone')}</span>
              <input className="input mt-1" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
          </div>
          <label className="block text-sm">
            <span className="text-slate-700">{t('patient.address')}</span>
            <input className="input mt-1" value={address} onChange={(e) => setAddress(e.target.value)} />
          </label>
        </fieldset>}

        {/* Doublon potentiel (meme nom + date de naissance) : on previent sans bloquer. */}
        {matches.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-medium">⚠️ {t('patient.duplicate_warning')}</p>
            <ul className="mt-2 space-y-1">
              {matches.map((m) => (
                <li key={m.patientId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-xs">{m.code}</span>
                  <span>{m.fullName ?? '—'}{m.dateOfBirth ? ` · ${formatDate(m.dateOfBirth, lang)}` : ''}</span>
                  <button type="button" onClick={() => navigate(`/bases/${baseId}/patients/${m.patientId}`)} className="font-medium text-teal-700 hover:text-teal-800 hover:underline">{t('patient.duplicate_open')}</button>
                  {!isCrossSectional && <button type="button" onClick={() => navigate(`/bases/${baseId}/patients/${m.patientId}/encounters/new`)} className="font-medium text-teal-700 hover:text-teal-800 hover:underline">{t('patient.duplicate_add_encounter')}</button>}
                </li>
              ))}
            </ul>
            <div className="mt-3 border-t border-amber-200 pt-2">
              <Checkbox
                checked={ackDuplicate}
                onChange={(e) => setAckDuplicate(e.target.checked)}
                label={<span className="font-medium">{t('patient.duplicate_ack')}</span>}
                containerClassName="w-full"
              />
            </div>
          </div>
        )}

  </div>;

  return (
    <section className="max-w-5xl space-y-5 sm:space-y-6">
      {navigation.guard}
      <div>
        <button onClick={() => navigate(`/bases/${baseId}`)} className="text-sm font-medium text-slate-500 hover:text-teal-700 max-lg:hidden">
          ← {t('admin.back')}
        </button>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <h1 className="page-title max-lg:sr-only">{mode === 'submit' ? t('patient.submit_title') : t('patient.new')}</h1>
          {/* La saisie s'ouvre directement : confier au staff n'est plus une page intercalaire,
              mais une sortie de secours a un clic depuis le formulaire. */}
          {mode === 'manual' && maySubmitToCuration && (
            <button
              type="button"
              onClick={() => navigate(`/bases/${baseId}/patients/new/submit`)}
              className="btn-secondary max-lg:hidden"
            >
              <Send size={16} aria-hidden /> {t('create.submit')}
            </button>
          )}
        </div>
      </div>

      {mode === 'submit' && <p className="rounded-xl border border-teal-100 bg-teal-50 p-3 text-sm text-teal-800">{t('patient.submit_hint')}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {/* L69 — la fiche est ecrite, des occurrences ne le sont pas. L'ecran dit PRECISEMENT
          lesquelles, avec leur message, et porte la reprise : ce bandeau reste HORS du
          formulaire gele, sans quoi ses actions seraient inertes. */}
      {createdPatient && unsaved.length > 0 && (
        <div role="alert" aria-label={t('form.pending_banner')} className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">
            {t(pending.some((row) => row.deliveryState === 'unknown')
              ? 'form.pending_uncertain_partial' : 'form.pending_partial')
              .replace('{code}', createdPatient.code ?? code.trim())
              .replace('{written}', String(pending.length - unsaved.length))
              .replace('{total}', String(pending.length))}
          </p>
          <ul className="space-y-2">
            {unsaved.map((row) => (
              <li key={row.localId} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-medium">
                  {t('form.pending_row')
                    .replace('{group}', sections.find((s) => s.sectionKey === row.sectionKey)?.label?.trim() || row.sectionKey)
                    .replace('{n}', String(pending.filter((entry) => entry.sectionKey === row.sectionKey).indexOf(row) + 1))}
                </span>
                <span className="min-w-0 break-words">
                  {row.deliveryState === 'unknown'
                    ? t('form.pending_unknown_message')
                    : row.error ?? t('form.pending_not_attempted')}
                </span>
                {row.deliveryState !== 'unknown' && (
                  <button type="button" className="font-medium text-teal-700 hover:underline" disabled={busy}
                    onClick={() => discardPending(row.localId)}>
                    {t('form.pending_discard')}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            {/* Reprise LIGNE PAR LIGNE : une seule occurrence part, celle qui vient. Le rejeu
                complet reste a cote pour reprendre tout ce qui reste, toujours dans l'ordre. */}
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void resumeOccurrences(1)}>
              {t('form.pending_retry_next')}
            </button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => void resumeOccurrences()}>
              {t('form.pending_retry_all')}
            </button>
            <button type="button" className="font-medium text-teal-700 hover:underline"
              onClick={() => navigate(`/bases/${baseId}/patients/${createdPatient.id}`)}>
              {t('form.pending_open_record')}
            </button>
          </div>
          <p className="text-xs">{t('form.pending_leave_warning')}</p>
        </div>
      )}

      {mode === 'manual' && (
        <div className="space-y-1">
          <EntryFormPicker forms={entry.forms} selected={entry.selected} onSelect={entry.select} disabled={busy || createdPatient !== null} />
          <EntryFormNotice mode="create" selected={entry.selected} problem={entry.problem} unavailableCount={shortForm?.unavailableKeys.length} />
        </div>
      )}

      <PatientDraftDialog draft={work} onCancel={() => navigate(`/bases/${baseId}`)} onNew={resetEntry} />
      <WorkDraftPanel draft={work} online={online} showCandidates={false} />

      {/* Feuille papier remplie : la photo propose des valeurs, la personne confirme chacune.
          Rien ici n'enregistre la fiche ; hors ligne, la saisie a la main reste entiere. */}
      {queued && mode === 'manual' && !offlineIntakeActive && baseId && versionId && createdPatient === null
        && !work.locked && work.candidates.length === 0 && (
        <PaperReadingPanel
          entry={{
            baseId, templateVersionId: versionId, scope: 'patient', online,
            initialPhotos: queuedPhotos,
            onPhotosUsed: setPhotosUsed,
            header: (
              <>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {photosUsed > 1
                    ? t('paperread.queue_pages').replace('{count}', String(photosUsed))
                    : t('paperread.queue_position').replace('{n}', String(queued.position)).replace('{total}', String(queued.total))}
                </span>
                <button type="button" className="btn-ghost text-sm" onClick={nextPhoto}>{t('paperread.queue_skip')}</button>
                <button type="button" className="btn-ghost text-sm" onClick={() => { paperPhotoQueue.clear(baseId); navigate(`/bases/${baseId}`); }}>
                  {t('paperread.queue_stop')}
                </button>
              </>
            ),
            fillableKeys: new Set((shortForm ? shortForm.fields.filter((f) => !companionKeys.has(f.fieldKey) && !hidden.has(f.fieldKey)) : visibleFields)
              .filter((f) => !isCalculatedField(f)).map((f) => f.fieldKey)),
            onReading: (id) => { if (!paperReadingIds.current.includes(id)) paperReadingIds.current.push(id); },
          }}
          fields={layoutFields}
          sections={sections}
          rules={rules}
          commonLayout={commonLayout}
          encounters={[]}
          patientAllowed
          valueOf={(field) => permanent[field.fieldKey]}
          onApply={(field, value) => {
            setPrefilled((current) => forgetPrefilled(current, field.fieldKey));
            updatePermanent(field.fieldKey, value);
          }}
        />
      )}

      <form onSubmit={submit} onKeyDown={saveOnCtrlEnter} className="space-y-6">
        {/* La fiche enregistree ne se ressaisit plus ici : le formulaire gele pour que l'etat
            affiche reste l'etat reel. Ce qui manque encore se reprend depuis le bandeau, et une
            correction de la fiche elle-meme passe par son ecran. */}
        <fieldset disabled={busy || createdPatient !== null || work.loading || work.locked || work.candidates.length > 0 || work.discarding} className="min-w-0 space-y-6">
        {mode === 'submit' && <fieldset className="rounded-xl border border-slate-200 p-4"><legend className="px-1 text-sm font-semibold">{t('patient.identification')}</legend>{identification}</fieldset>}
        {/* L'identite ouvre le formulaire comme premier bloc : elle reste hors du gabarit,
            donc hors des regles et de la progression, mais se saisit dans le meme parcours
            que les blocs cliniques — y compris quand le gabarit n'a aucune variable. */}
        {mode === 'manual' && fields.length === 0 && (
          <p className="text-sm text-slate-500">{t('patient.no_permanent_fields')}</p>
        )}
        {mode === 'manual' && (
            <SectionedFields
              leadingBlock={{ label: t('patient.identification'), content: identification }}
              fields={shortForm ? shortForm.fields.filter((field) => !companionKeys.has(field.fieldKey) && !hidden.has(field.fieldKey)) : visibleFields}
              sections={sections}
              commonLayout={commonLayout}
              values={permanent}
              allFields={shortForm ? shortForm.fields : fields}
              hiddenKeys={hidden}
              rules={shortForm ? shortRules : rules}
              requireComplete={!!shortForm}
              repeatableGroup={shortForm ? undefined : renderRepeatableGroup}
              maskedRepeatableGroup={shortForm ? undefined : renderMaskedGroup}
              renderField={(field) => {
                const proposal = isProposalSource(field) ? findProposalField(fields, field) : undefined;
                return (
                <div className="flex flex-col text-sm">
                  {/* Meme libelle que le formulaire de rencontre : consigne de saisie et
                      mention « proposé » y sont rendues au meme endroit. */}
                  <FieldLabel field={field} fields={fields} prefilled={prefilled.has(field.fieldKey)} />
                  <div className="mt-1">
                    {/* L35 : meme regle qu'au formulaire de rencontre — une variable
                        calculee s'affiche, elle ne se saisit pas. */}
                    {isCalculatedField(field) ? (
                      <CalculatedValue field={field} values={permanentData} fields={fields} />
                    ) : proposal ? (
                      <ChoiceWithProposal
                        field={field}
                        proposal={proposal}
                        value={permanent[field.fieldKey]}
                        proposalValue={permanent[proposal.fieldKey]}
                         onChange={(key, value) => {
                           setPrefilled((current) => forgetPrefilled(current, key));
                           updatePermanent(key, value);
                         }}
                         onRemove={(key) => {
                           setPrefilled((current) => forgetPrefilled(current, key));
                           updatePermanent(key, undefined, true);
                         }}
                      />
                    ) : (
                      <FieldInput
                        field={field}
                        value={permanent[field.fieldKey]}
                        onChange={(value) => {
                          // Une proposition effacee ne laisse rien : elle n'a jamais ete une valeur.
                           const wasProposed = prefilled.has(field.fieldKey);
                          // L21 : retirer la derniere valeur d'une liste retire la CLE. Le
                          // tableau vide est refuse par la base, deliberement.
                           const emptiedList = isMultipleTerminology(field) && isClearedValue(value);
                           setPrefilled((current) => forgetPrefilled(current, field.fieldKey));
                           updatePermanent(field.fieldKey, value, emptiedList || (wasProposed && isClearedValue(value)));
                         }}
                      />
                    )}
                  </div>
                </div>
                );
              }}
            />
        )}

        {/* L56 : information NON BLOQUANTE sur les diagnostics sans bloc. Elle ne conditionne
            ni la validation, ni le statut, et n'est jamais enregistree. */}
        {mode === 'manual' && <DiagnosisCoverageNotice coverage={coverage} />}

        {mode === 'manual' && <HiddenValuesNotice removedKeys={removed} fields={fields} />}

        {mode === 'manual' && confirmationOpen && (
          <HiddenValuesConfirmation
            removedKeys={removed}
            fields={fields}
            onConfirm={() => void persistPatient()}
            onCancel={() => setConfirmationOpen(false)}
          />
        )}

        </fieldset>
        <FormActionBar
          notice={pendingEditorSections.size > 0 ? t('form.pending_editor_open') : undefined}
          onCancel={() => navigate(`/bases/${baseId}`)}
        >
          <button type="submit" disabled={busy || pendingEditorSections.size > 0 || work.loading || work.candidates.length > 0 || work.discarding} className="btn-primary max-sm:flex-1">
            {/* La fiche existe : le bouton ne promet plus de l'enregistrer, il reprend ce qui
                manque. Un « enregistrer » ici laisserait croire qu'elle ne l'est pas encore. */}
            {createdPatient ? t('form.pending_retry_all')
              : mode === 'submit' ? t('patient.submit_continue') : t('patient.save')}
          </button>
        </FormActionBar>
      </form>
    </section>
  );
}
