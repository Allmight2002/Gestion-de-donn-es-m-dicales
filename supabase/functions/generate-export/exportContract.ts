// Contrat pur partage entre le navigateur (tests de domaine) et l'Edge Function.
// Les noms de colonnes sont volontairement des identifiants stables, jamais des labels.
export type AggregationRule = 'first' | 'last';

/**
 * Profil d'export (L45). `analysis` : lisible directement pour l'analyse, qui se construit
 * aux lots L46~L49 (code stable en colonne, feuilles `Modalités` puis `Métadonnées`).
 * `complete` : conserve pendant la transition les colonnes techniques de reimportation et
 * de tracabilite. Le generateur garde `complete` en defaut pour ne pas changer les sorties
 * existantes ; c'est le handler qui injecte le profil resolu (analyse par defaut cote appel).
 */
export type ExportProfile = 'analysis' | 'complete';

export interface ExportPatient {
  code: string;
  data: Record<string, unknown>;
  templateVersionId?: string;
}
export interface ExportEncounter {
  id: string;
  patientCode: string;
  /**
   * L66 a rendu la colonne nullable SOUS GARDE : seule une occurrence de groupe peut ne pas
   * etre datee (une lesion n'a pas de date, une intervention si). `null` sort en case VIDE,
   * jamais en date inventee — et l'age, qui s'en deduit, reste vide avec elle.
   */
  encounterDate: string | null;
  encounterType: string;
  /**
   * L70 : CODE du bloc repetable dont cette ligne est une occurrence. `null` = rencontre
   * ordinaire. C'est le discriminant JUSTE de l'analyse : `encounter_type` dirait `autre`
   * pour toutes les occurrences, quel que soit le bloc qui les porte.
   */
  groupSectionKey?: string | null;
  data: Record<string, unknown>;
  templateVersionId?: string;
  ageValue?: unknown;
  ageUnit?: string | null;
}
export interface ExportField {
  fieldKey: string;
  /**
   * Nom de COLONNE quand il differe de `fieldKey`. Pose uniquement par
   * `disambiguateAnalyticIds` : deux variables vivantes d'une meme version dont les cles ne
   * different que par la casse ou les separateurs (`Date_sortie` et `date_sortie`) recoivent
   * des colonnes distinctes. Absent = la colonne porte la cle, exactement comme avant.
   * Les valeurs, elles, se lisent toujours par `fieldKey`.
   */
  columnKey?: string | null;
  label: string;
  description?: string | null;
  scope: 'patient' | 'encounter';
  /**
   * CODE de la FEUILLE (L31, L53) : la sous-section quand il y en a une, sinon le bloc.
   * Stable, c'est lui qui survit a une correction de libelle. `null` = TRONC COMMUN : L54 a
   * rendu `template_field.section` nullable pour en faire un choix d'edition de premier rang.
   */
  section: string | null;
  /** Libelle de la feuille, lisible. Absent = version anterieure au lot, ou section detachee. */
  sectionLabel?: string | null;
  /**
   * CODE du BLOC racine (L53). Egal a `section` quand la section est plate ; egal a la section
   * PARENTE quand `section` est une sous-section. `null` au tronc commun et pour un rattachement
   * ancien non resolu — dans les deux cas la variable est TOUJOURS exportee, quelle que soit la
   * projection, et ne se liste jamais dans `blockKeys`.
   */
  blockKey?: string | null;
  /** Libelle du bloc racine. `null` quand `blockKey` est nul. */
  blockLabel?: string | null;
  /**
   * L70 : la variable appartient a un GROUPE REPETABLE (`template_section.is_repeatable`, L66).
   * Ses valeurs ne vivent que sur des occurrences ; en une ligne par patient elles ne
   * s'agregent donc pas, et le groupe rend a leur place une colonne de comptage. Absent/`false`
   * = variable ordinaire, exportee exactement comme avant le lot.
   *
   * L72d : c'est le drapeau du GROUPE, plus celui du bloc racine. Un groupe peut etre une
   * sous-section : `blockKey` designe alors la racine `A`, qui n'est pas repetable, et c'est
   * `groupKey` qui designe le groupe.
   */
  blockIsRepeatable?: boolean | null;
  /**
   * L72d : CODE de la section repetable de la variable — la racine elle-meme pour un groupe
   * racine (L70), la sous-section pour un groupe enfant. Distinct de `blockKey`, qui reste le
   * bloc de PROJECTION (L53). Absent sur une variable repetable = groupe racine, dont le code
   * est `blockKey` : c'est le contrat de L70, qui ne connaissait que ce cas.
   */
  groupKey?: string | null;
  /** L72d : libelle du groupe. Absent = celui du bloc, pour la meme raison. */
  groupLabel?: string | null;
  /**
   * UX-16 : CODE de la rubrique commune, une metadonnee de PRESENTATION. Elle n'est jamais un
   * bloc clinique : une variable qui en porte une garde `section` et `blockKey` nuls, reste
   * exportee dans toutes les projections et ne se liste jamais dans `blockKeys`. `null` sur une
   * version qui n'en declare aucune, et sur toute variable de bloc.
   */
  commonGroup?: string | null;
  /** Libelle de la rubrique commune. `null` quand `commonGroup` est nul. */
  commonGroupLabel?: string | null;
  type: string;
  /**
   * E6 : types de rencontre auxquels la variable s'applique. `null` ou liste vide = toutes.
   * C'est la seule non-applicabilite STRUCTURELLE que l'export sait calculer : les regles de
   * visibilite, elles, sont evaluees en base et ne voyagent pas jusqu'ici.
   */
  encounterTypes?: string[] | null;
  /** Variable multivaluee (L22) : accepte une liste ordonnee de couples terminologiques. */
  isMultiple?: boolean | null;
  unit: string | null;
  /** Miroir des codes d'options (L30) : ce que contient reellement la colonne de donnees. */
  allowedValues: unknown[] | null;
  /** Options de liste (L30) : `{value_key, label, is_active}`. Absent = instantane ancien. */
  allowedOptions?: unknown[] | null;
  /** Raisons de valeur manquante proposees pour CETTE variable (L33). Absent = instantane ancien. */
  missingReasons?: readonly string[] | null;
  /**
   * Variable CALCULEE (L35) : `date_sortie - date_entree`. Rien n'est stocke sous cette cle ;
   * la colonne est recalculee a l'export. Absent/null = variable saisie, comme avant le lot.
   */
  formula?: string | null;
  /** Unite de restitution de la formule, rattachee a chaque version comme la formule elle-meme. */
  formulaUnitByVersion?: Record<string, string | null>;
  /**
   * La formule appartient a la VERSION de gabarit (decision L35-A) : une fiche saisie sous
   * l'ancienne version garde le resultat de l'ancienne formule. `mergeExportFields` unit une
   * colonne a travers ses versions ; cette table dit laquelle s'applique a quelle fiche, au
   * lieu d'appliquer a tout le monde une formule choisie au hasard du tri.
   */
  formulaByVersion?: Record<string, string>;
  templateVersionIds?: string[];
  displayOrder?: number;
}
export interface ExportTable {
  columns: string[];
  rows: Record<string, unknown>[];
}

/**
 * Raisons de valeur manquante, dans l'ordre canonique de la base. Les trois premieres sont
 * HISTORIQUES : ni leur code ni leur sens ne changent, et une fiche deja saisie reste lisible
 * telle quelle. `refus` et `non_documente` sont ajoutees par L33 ; `non_documente` se distingue
 * d'`inconnu`, qui laisse croire que l'information a ete cherchee.
 *
 * Cette liste est la SEULE : `src/domain/validation.ts` l'importe au lieu de la recopier
 * (via `src/domain/export.ts`). Deux listes qui divergeraient produiraient un export
 * incoherent avec la saisie -- une valeur saisissable mais illisible a l'export.
 */
export const MISSING_CODES = ['non_fait', 'inconnu', 'non_applicable', 'refus', 'non_documente'] as const;
export type MissingCode = (typeof MISSING_CODES)[number];
const MISSING_KEY = '__missing__';

function isMissing(value: unknown): value is { __missing__: MissingCode } {
  return typeof value === 'object' && value !== null && MISSING_KEY in value &&
    MISSING_CODES.includes((value as Record<string, unknown>)[MISSING_KEY] as MissingCode);
}

function missingCodeOf(value: unknown): MissingCode | null {
  return isMissing(value) ? value[MISSING_KEY] : null;
}

/** Sans doublon et dans l'ordre canonique de `MISSING_CODES`, comme en base. */
export function sortMissingReasons(reasons: readonly string[]): string[] {
  const present = new Set(reasons);
  return MISSING_CODES.filter((c) => present.has(c));
}

export const FORBIDDEN_EXPORT_KEYS = [
  'full_name',
  'name',
  'patient_name',
  'first_name',
  'last_name',
  'date_of_birth',
  'dob',
  'birth_date',
  'phone',
  'address',
  'contact',
  'email',
];
/**
 * Un formulaire est libre : l'identite y arrive sous des cles et libelles en francais ou en
 * anglais (`Nom_prénom`, « Numéro de téléphone »), que la liste exacte ci-dessus ne voit pas.
 * Une variable est identifiante quand son nom ne dit RIEN D'AUTRE que l'identite : un mot du
 * noyau, et uniquement des mots d'accompagnement autour. « Nom du médicament » ou « Adressé
 * par » portent un autre mot et restent donc exportes.
 */
const IDENTITY_CORE = new Set(
  ('nom noms prenom prenoms patronyme surname name names fullname firstname lastname telephone telephones tel phone ' +
    'whatsapp gsm adresse adresses address domicile email mail courriel contact contacts dob ddn birthdate').split(' '),
);
const IDENTITY_FILLER = new Set(
  ('e de du des d la le les l et ou and or of the a au n no num numero number patient patiente patients malade ' +
    'complet complete full first last middle family famille jeune fille usuel naissance birth date exacte exact ' +
    'portable mobile fixe personnel personnelle postale electronique actuel actuelle habituelle residence ' +
    'quartier ville home mere pere mother father parent parents conjoint tuteur accompagnant personne urgence prevenir')
    .split(' '),
);
const BIRTH_DATE_NAMES = new Set(['date naissance', 'naissance', 'birth date', 'date birth']);
/** Une liste fermee ne contient que des modalites du formulaire, jamais une identite saisie. */
const CLOSED_TYPES = new Set(['select', 'multiselect', 'boolean']);

function identityWords(name: string): string[] {
  return name
    .normalize('NFC')
    // « Adressé par » est un parcours de soins, pas une adresse : a ecarter avant les accents.
    .replace(/adressée?s?(?![\p{L}])/giu, 'orientation')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '' && !/^\d+$/.test(word));
}

function isIdentityName(name: string): boolean {
  const words = identityWords(name);
  if (words.some((word) => IDENTITY_CORE.has(word))) {
    return words.every((word) => IDENTITY_CORE.has(word) || IDENTITY_FILLER.has(word));
  }
  const linking = new Set(['de', 'du', 'of', 'the', 'la', 'le', 'patient', 'patiente', 'malade', 'exacte']);
  return BIRTH_DATE_NAMES.has(words.filter((word) => !linking.has(word)).join(' '));
}

/** Vrai si la cle OU le libelle d'une variable a saisie libre designe une identite. */
export function isIdentityField(field: Pick<ExportField, 'fieldKey' | 'label' | 'type'>): boolean {
  if (CLOSED_TYPES.has(field.type)) return false;
  return isIdentityName(field.fieldKey) || isIdentityName(field.label);
}

/**
 * Dernier filet avant l'ecriture. Les colonnes de variable sont prefixees par leur portee :
 * `identityFields` est donc indispensable pour les reconnaitre.
 */
export function assertNoIdentity(
  columns: string[],
  identityFields: readonly Pick<ExportField, 'scope' | 'fieldKey' | 'columnKey'>[] = [],
): void {
  const forbidden = new Set(identityFields.map((f) => columnId(f)));
  const bad = columns.find((c) => FORBIDDEN_EXPORT_KEYS.includes(c.toLowerCase()) || forbidden.has(c));
  if (bad) throw new Error(`Colonne identifiante interdite a l'export: ${bad}`);
}

export const columnId = (field: Pick<ExportField, 'scope' | 'fieldKey' | 'columnKey'>) =>
  `${field.scope}__${field.columnKey ?? field.fieldKey}`;

/**
 * Identifiant analytique d'une variable (L46) : court, ASCII, unique et stable, distinct du
 * libelle humain et des UUID techniques. C'est un REPLI DETERMINISTE sur `scope` + `field_key`
 * (l'identifiant technique stable deja utilise comme cle de colonne) : rien n'est ajoute au
 * gabarit, donc aucune migration, et l'interpretation des anciens gabarits est conservee telle
 * quelle. Un libelle peut changer sans changer l'identifiant.
 */
export const analyticId = (field: Pick<ExportField, 'scope' | 'fieldKey' | 'columnKey'>): string => columnId(field);

const normalizedAnalyticKey = (scope: string, key: string): string =>
  `${scope}__${key.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;

/**
 * Refus L46 rendu lisible : le gestionnaire le traduit en 409 avec la liste des cles, au lieu
 * d'un echec generique. `fields` nomme les cles de champ en conflit, jamais une valeur.
 */
export class AnalyticIdCollisionError extends Error {
  readonly fields: string[];
  constructor(key: string, fields: string[]) {
    super(`Collision d'identifiants analytiques: ${key}`);
    this.name = 'AnalyticIdCollisionError';
    this.fields = fields;
  }
}

/**
 * L46, cas legitime : un meme formulaire peut porter DEUX variables vivantes dont les cles ne
 * different que par la casse ou les separateurs (un import de gabarit les a laissees passer).
 * Ce ne sont pas un renommage : elles coexistent dans au moins une version, chacune avec ses
 * valeurs. On garde la premiere colonne telle quelle et on donne aux suivantes un nom de
 * colonne suffixe (`date_sortie_2`), unique apres normalisation. Les valeurs restent lues par
 * leur cle exacte, rien n'est donc melange.
 *
 * Deux cles qui ne se rencontrent dans AUCUNE version restent un renommage de casse d'une
 * version a l'autre : `assertNoAnalyticIdCollisions` continue de le refuser, car deviner
 * laquelle des deux colonnes l'analyste attend serait pire qu'un refus explicite.
 */
export function disambiguateAnalyticIds(fields: readonly ExportField[]): ExportField[] {
  const groups = new Map<string, ExportField[]>();
  for (const field of fields) {
    const key = normalizedAnalyticKey(field.scope, field.columnKey ?? field.fieldKey);
    groups.set(key, [...(groups.get(key) ?? []), field]);
  }
  const taken = new Set(groups.keys());
  const aliasOf = new Map<ExportField, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const coexist = group.some((a, i) =>
      group.some((b, j) =>
        j > i && (a.templateVersionIds ?? []).some((id) => (b.templateVersionIds ?? []).includes(id))
      )
    );
    if (!coexist) continue;
    for (const field of group.slice(1)) {
      const base = field.columnKey ?? field.fieldKey;
      let n = 2;
      while (taken.has(normalizedAnalyticKey(field.scope, `${base}_${n}`))) n += 1;
      const alias = `${base}_${n}`;
      taken.add(normalizedAnalyticKey(field.scope, alias));
      aliasOf.set(field, alias);
    }
  }
  if (aliasOf.size === 0) return [...fields];
  return fields.map((field) => aliasOf.has(field) ? { ...field, columnKey: aliasOf.get(field) } : field);
}

/**
 * Refuse explicitement les collisions d'identifiants analytiques (L46). `mergeExportFields`
 * unifie deja par colonne : au sein du jeu fusionne, deux variables ne partagent jamais le meme
 * identifiant. La garde piege le cas pathologique ou deux cles de champ DIFFERENTES se
 * normalisent vers le meme identifiant lisible (casse d'un renommage, separateurs), ce qui
 * rendrait deux variables indiscernables dans le fichier. Fail-closed : on refuse plutot que
 * de deviner.
 */
export function assertNoAnalyticIdCollisions(fields: readonly ExportField[]): void {
  const seen = new Map<string, string>();
  for (const field of fields) {
    const column = field.columnKey ?? field.fieldKey;
    const key = normalizedAnalyticKey(field.scope, column);
    const existing = seen.get(key);
    if (existing !== undefined && existing !== column) {
      throw new AnalyticIdCollisionError(key, [existing, column]);
    }
    seen.set(key, column);
  }
}

/**
 * Colonne du CODE d'un champ de terminologie. Le libelle part dans la colonne principale
 * pour la lecture, le code dans celle-ci pour l'analyse : c'est lui qui reste stable quand
 * un libelle est corrige, et donc lui qui permet de regrouper sans scinder une maladie.
 */
export const codeColumnId = (field: Pick<ExportField, 'scope' | 'fieldKey'>) => `terminology_code__${columnId(field)}`;

/** Colonne du NOMBRE d'elements d'une variable multivaluee (L22/L36). */
export const nbColumnId = (field: Pick<ExportField, 'scope' | 'fieldKey'>) => `nb__${columnId(field)}`;

/**
 * Provenance du codage terminologique assiste, exportee en colonnes : texte ecrit par le
 * medecin, statut, methode, score, terme normalise, publication et URI du concept. Une
 * colonne par element, prefixe `terminology_<element>__` comme la colonne de code.
 */
export const CODING_PARTS = ['text', 'status', 'method', 'score', 'normalized', 'release', 'uri'] as const;
export type CodingPart = (typeof CODING_PARTS)[number];

export const codingColumnId = (field: Pick<ExportField, 'scope' | 'fieldKey'>, part: CodingPart) =>
  `terminology_${part}__${columnId(field)}`;

export const codingColumnIds = (field: Pick<ExportField, 'scope' | 'fieldKey'>) =>
  CODING_PARTS.map((part) => codingColumnId(field, part));

const CODING_LABELS: Record<CodingPart, string> = {
  text: 'texte saisi',
  status: 'statut du codage',
  method: 'méthode de codage',
  score: 'score de confiance',
  normalized: 'terme normalisé',
  release: 'publication terminologique',
  uri: 'URI du concept',
};

/**
 * L70 : colonne du NOMBRE d'occurrences d'un bloc repetable, en une ligne par patient. Meme
 * prefixe que le comptage d'une variable multivaluee, et pour la meme raison : c'est un
 * denombrement, pas une valeur saisie. Le suffixe est le CODE du bloc, jamais son libelle,
 * qui peut etre corrige d'une revision a l'autre. Aucune collision possible avec
 * `nbColumnId`, dont le suffixe porte toujours le prefixe de portee `patient__`/`encounter__`.
 *
 * L72d : le suffixe est le code du GROUPE — `nb__g1` pour un groupe enfant de `a`, jamais
 * `nb__a` — c'est-a-dire la valeur meme que porte `group_section_key` sur ses occurrences.
 */
export const groupCountColumnId = (groupKey: string) => `nb__${groupKey}`;

/**
 * L72d : groupe repetable d'une variable, ou `null`. Le code est `groupKey` ; a defaut, celui
 * du bloc (groupe racine, contrat de L70). Le drapeau reste la seule entree : une variable
 * non repetable n'a jamais de groupe, quel que soit le reste.
 */
export function repeatableGroupOf(field: ExportField): { key: string; label: string } | null {
  if (!field.blockIsRepeatable) return null;
  if (field.groupKey != null) return { key: field.groupKey, label: field.groupLabel ?? field.groupKey };
  if (field.blockKey == null) return null;
  return { key: field.blockKey, label: field.blockLabel ?? field.blockKey };
}

/**
 * Groupes repetables rendus par un jeu de variables, tries par code. Derive des VARIABLES et
 * non des donnees : un groupe declare mais sans aucune occurrence garde sa colonne, a zero. Le
 * jeu passe ici est deja PROJETE, donc la projection par bloc (L53) se combine sans rien
 * ajouter — selectionner « lesions » ne laisse que `nb__lesions`, et selectionner le bloc `a`
 * rend le comptage de son groupe enfant `g1`.
 */
export function repeatableBlocksOf(fields: readonly ExportField[]): { key: string; label: string }[] {
  const groups = new Map<string, string>();
  for (const field of fields) {
    const group = repeatableGroupOf(field);
    if (group && !groups.has(group.key)) groups.set(group.key, group.label);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, label]) => ({ key, label }));
}

/**
 * Colonne du CODE d'une liste controlee (L30) — meme convention que la terminologie, et
 * pour la meme raison : le libelle part dans la colonne principale pour la lecture, le
 * code dans celle-ci pour l'analyse. C'est le code qui reste stable quand un libelle est
 * corrige, donc lui qui permet de regrouper sans scinder une modalite en deux.
 */
export const optionCodeColumnId = (field: Pick<ExportField, 'scope' | 'fieldKey'>) => `option_code__${columnId(field)}`;

const isOptionList = (field: Pick<ExportField, 'type'>) => field.type === 'select' || field.type === 'multiselect';

/** Une liste multivaluee a des indicatrices, meme si `is_multiple` reste reserve a terminology. */
export const isMultivalueField = (field: Pick<ExportField, 'type' | 'isMultiple'>) =>
  field.type === 'multiselect' || (field.type === 'terminology' && Boolean(field.isMultiple));

interface RawOption {
  value_key?: unknown;
  label?: unknown;
  is_active?: unknown;
}

/** Options d'une variable, avec repli sur les seuls codes pour un instantane ancien. */
function optionsOf(field: ExportField): { key: string; label: string; isActive: boolean }[] {
  if (Array.isArray(field.allowedOptions)) {
    return field.allowedOptions.flatMap((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
      const o = raw as RawOption;
      if (typeof o.value_key !== 'string' || o.value_key === '') return [];
      return [{
        key: o.value_key,
        label: typeof o.label === 'string' && o.label !== '' ? o.label : o.value_key,
        isActive: o.is_active !== false,
      }];
    });
  }
  return (field.allowedValues ?? [])
    .filter((v): v is string => typeof v === 'string' && v !== '')
    .map((v) => ({ key: v, label: v, isActive: true }));
}

/** Libelle d'un code stocke. Un code inconnu est rendu TEL QUEL, jamais efface. */
const labelOfOption = (field: ExportField, stored: unknown): string => {
  if (typeof stored !== 'string') return '';
  return optionsOf(field).find((o) => o.key === stored)?.label ?? stored;
};

/**
 * Les deux cellules d'une liste controlee : le libelle pour la lecture, le code pour
 * l'analyse. Un code de valeur manquante part dans la colonne principale, comme partout
 * ailleurs, et laisse la colonne de code vide.
 */
function optionCells(field: ExportField, v: unknown): { label: string; code: string } {
  const missing = missingCodeOf(v);
  if (missing) return { label: missing, code: '' };
  if (typeof v === 'object' && v !== null && !Array.isArray(v) && MISSING_KEY in v) {
    throw new Error('Code de valeur manquante invalide');
  }
  if (v === null || v === undefined || v === '') return { label: '', code: '' };
  if (Array.isArray(v)) {
    const keys = v.filter((x): x is string => typeof x === 'string');
    return { label: keys.map((k) => labelOfOption(field, k)).join('; '), code: keys.join('; ') };
  }
  if (typeof v !== 'string') return { label: formatValue(v, field.type) as string, code: '' };
  return { label: labelOfOption(field, v), code: v };
}

const isTerminologyValue = (v: unknown): v is { code: string; label: string } =>
  typeof v === 'object' && v !== null && !Array.isArray(v) &&
  typeof (v as { code?: unknown }).code === 'string' &&
  typeof (v as { label?: unknown }).label === 'string';

/**
 * Diagnostic en texte libre que le codage assiste n'a pas pu rattacher au referentiel :
 * ni code ni libelle, seulement le texte d'origine. Il est exporte comme texte, jamais comme
 * code, et n'alimente donc aucun indicateur.
 */
const isUnmatchedTerminology = (v: unknown): v is { raw: string } =>
  typeof v === 'object' && v !== null && !Array.isArray(v) &&
  !('code' in v) && !('label' in v) &&
  typeof (v as { raw?: unknown }).raw === 'string' &&
  (v as { coding?: { status?: unknown } }).coding?.status === 'unmatched';

const isTerminologyEntryList = (v: unknown): v is Array<{ code: string; label: string } | { raw: string }> =>
  Array.isArray(v) && v.length > 0 && v.every((item) => isTerminologyValue(item) || isUnmatchedTerminology(item));

const terminologyText = (v: { code: string; label: string } | { raw: string }): string =>
  isTerminologyValue(v) ? v.label : (v as { raw: string }).raw;

/** Une valeur terminologique porte-t-elle une provenance (texte d'origine ou codage) ? */
const hasCoding = (v: unknown): boolean =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && ('raw' in v || 'coding' in v);

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Cellules de provenance d'une entree. Une entree sans provenance (choix direct dans la
 * recherche, valeur anterieure au codage assiste) rend des cases VIDES : rien n'est invente.
 */
export function codingCells(v: unknown): Record<CodingPart, string | number> {
  const entry = (hasCoding(v) ? v : {}) as { raw?: unknown; coding?: Record<string, unknown> };
  const coding = entry.coding && typeof entry.coding === 'object' ? entry.coding : {};
  return {
    text: text(entry.raw),
    status: text(coding.status),
    method: text(coding.method),
    score: typeof coding.score === 'number' ? coding.score : '',
    normalized: text(coding.normalized),
    release: text(coding.release),
    uri: text(coding.uri),
  };
}

/**
 * Champs de terminologie UNITAIRES dont au moins une fiche exportee porte une provenance. Les
 * colonnes n'existent que pour eux : une base sans codage assiste garde exactement la
 * structure d'export d'avant ce lot. Une liste (L21) porte sa provenance dans sa feuille
 * dediee, entree par entree, pas dans la feuille principale.
 */
export function fieldsWithCoding(
  fields: ExportField[],
  dataRows: Array<{ data?: Record<string, unknown> | null }>,
): Set<string> {
  const out = new Set<string>();
  for (const f of fields) {
    if (f.type !== 'terminology' || f.isMultiple) continue;
    if (dataRows.some((r) => hasCoding(r.data?.[f.fieldKey]))) out.add(columnId(f));
  }
  return out;
}

/** Ecrit les colonnes de provenance d'un champ unitaire, vides hors du perimetre du champ. */
function assignCoding(
  row: Record<string, unknown>,
  data: Record<string, unknown> | null | undefined,
  versionId: string | undefined,
  field: ExportField,
  context?: RevisionContext,
): void {
  const applicable = Boolean(data) && belongsToField(versionId, field, context);
  const cells = codingCells(applicable ? data![field.fieldKey] : null);
  for (const part of CODING_PARTS) row[codingColumnId(field, part)] = cells[part];
}

export const formatValue = (v: unknown, type?: string): unknown => {
  if (v === null || v === undefined) return '';
  const missingCode = missingCodeOf(v);
  if (missingCode) return missingCode;
  if (typeof v === 'object' && v !== null && MISSING_KEY in v) {
    throw new Error('Code de valeur manquante invalide');
  }
  // Un diagnostic est un couple code + libelle (ou une liste de couples pour L22) :
  // sans ce cas, `String(v)` rendait « [object Object] » dans toute la colonne.
  if (isTerminologyValue(v)) return v.label;
  if (isUnmatchedTerminology(v)) return v.raw;
  if (isTerminologyEntryList(v)) return v.map(terminologyText).join('; ');
  if (Array.isArray(v)) return v.join('; ');
  if (typeof v === 'boolean') return v ? '1' : '0';
  // D14 : conserver les nombres natifs JS pour que SheetJS produise des cellules type=n
  if (typeof v === 'number') return v;
  if ((type === 'integer' || type === 'number') && typeof v === 'string' && v !== '' && NUMERIC_LITERAL.test(v)) {
    const n = Number(v);
    if (!Number.isNaN(n)) return n;
  }
  return String(v);
};

// =============================================================================
// Variables calculees (L35) — la calculatrice, jamais une formule clinique
// =============================================================================
//
// L'utilisateur ecrit lui-meme le calcul dans son gabarit : `date_sortie - date_entree`.
// Le produit ne livre AUCUNE formule toute faite : ni IMC, ni Glasgow, ni clairance. Il
// livre l'operateur, et le refus de ce qui n'a pas de sens.
//
// LE RESULTAT N'EST JAMAIS STOCKE. Il n'entre ni dans `patient.data` ni dans
// `encounter.data`, et aucune RPC ne le calcule. Il est recalcule a l'affichage et a
// l'export, par CE module — le meme fichier que lisent le navigateur (via
// `src/domain/export.ts`) et l'Edge Function de production. Une seule implementation de la
// semantique, donc aucune derive possible entre ce qu'un ecran montre et ce qu'un fichier
// exporte contient ; et le hors-ligne suit sans travail supplementaire.
//
// PL/pgSQL sait qu'une variable est calculee (`formula is not null`) et s'en sert pour
// l'ECARTER de la completude. Il n'evalue jamais la formule. C'est cette distinction qui
// tient tout le lot.

/** Les quatre operations, et rien d'autre : pas de condition, pas d'appel de fonction. */
export const FORMULA_OPERATORS = ['+', '-', '*', '/'] as const;
export type FormulaOperator = (typeof FORMULA_OPERATORS)[number];

/** Unites de restitution d'une soustraction entre deux dates/date-heures. */
export const FORMULA_TIME_UNITS = ['seconds', 'minutes', 'hours', 'days', 'weeks', 'years'] as const;
export type FormulaTimeUnit = (typeof FORMULA_TIME_UNITS)[number];
export const DEFAULT_FORMULA_TIME_UNIT: FormulaTimeUnit = 'days';

const FORMULA_TIME_UNIT_FACTORS: Record<FormulaTimeUnit, number> = {
  seconds: 86_400,
  minutes: 1_440,
  hours: 24,
  days: 1,
  weeks: 1 / 7,
  // Convention explicite : une annee de rendu vaut 365,25 jours.
  years: 1 / 365.25,
};

const INTEGER_FORMULA_TIME_UNITS = new Set<FormulaTimeUnit>(['seconds', 'minutes', 'hours', 'days']);

export const isFormulaTimeUnit = (value: unknown): value is FormulaTimeUnit =>
  typeof value === 'string' && (FORMULA_TIME_UNITS as readonly string[]).includes(value);

/** Les formules historiques sans unite restent des durees en jours. */
export const normalizeFormulaTimeUnit = (value: unknown): FormulaTimeUnit =>
  isFormulaTimeUnit(value) ? value : DEFAULT_FORMULA_TIME_UNIT;

export type FormulaOperand =
  | { kind: 'field'; fieldKey: string }
  | { kind: 'literal'; value: number };

/**
 * UNE seule operation, deux operandes. Pas d'imbrication, donc aucune regle de priorite
 * invisible : `a + b / 2` ne peut pas exister, et personne n'a a deviner ce qu'il vaut.
 */
export interface ParsedFormula {
  left: FormulaOperand;
  operator: FormulaOperator;
  right: FormulaOperand;
}

/** Type de sortie DEDUIT de la formule, jamais choisi par l'utilisateur. */
export type FormulaOutputType = 'number' | 'integer';

/**
 * Types de variables admissibles comme operande. Une date-heure se calcule dans la meme
 * unite que `date - date` (des jours), mais peut produire une fraction : la sortie devient
 * alors `number` au lieu de `integer`.
 */
export const FORMULA_OPERAND_TYPES = ['number', 'integer', 'date', 'datetime'] as const;

/** Nom interne admissible comme operande : c'est lui qui rend la formule relisible. */
const FORMULA_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FORMULA_NUMBER = /^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/;

export const isFormulaIdentifier = (key: string): boolean => FORMULA_IDENTIFIER.test(key);

/** Ce qu'une variable doit exposer pour qu'on sache la lire — rien de plus. */
export interface FormulaFieldRef {
  fieldKey: string;
  type: string;
  /** Non nulle = variable CALCULEE : jamais un operande (voir `checkFormula`). */
  formula?: string | null;
}

function parseOperand(token: string): FormulaOperand | null {
  if (FORMULA_NUMBER.test(token)) {
    const value = Number(token);
    return Number.isFinite(value) ? { kind: 'literal', value } : null;
  }
  return FORMULA_IDENTIFIER.test(token) ? { kind: 'field', fieldKey: token } : null;
}

/**
 * Lecture STRICTE : trois jetons separes par des espaces. Le constructeur ecrit toujours
 * cette forme ; tout le reste est refuse a l'enregistrement plutot que devine. Une formule
 * qu'on ne sait pas lire ne doit pas produire un resultat approximatif.
 */
export function parseFormula(text: string | null | undefined): ParsedFormula | null {
  if (typeof text !== 'string') return null;
  const tokens = text.trim().split(/\s+/);
  if (tokens.length !== 3) return null;
  const [rawLeft, rawOperator, rawRight] = tokens;
  if (!(FORMULA_OPERATORS as readonly string[]).includes(rawOperator)) return null;
  const left = parseOperand(rawLeft);
  const right = parseOperand(rawRight);
  if (!left || !right) return null;
  return { left, operator: rawOperator as FormulaOperator, right };
}

const operandText = (operand: FormulaOperand): string =>
  operand.kind === 'field' ? operand.fieldKey : String(operand.value);

/** Forme canonique stockee en base : un espace de chaque cote de l'operateur. */
export const formatFormula = (parsed: ParsedFormula): string =>
  `${operandText(parsed.left)} ${parsed.operator} ${operandText(parsed.right)}`;

/**
 * Motifs de refus. Ce sont des CODES : l'interface les traduit, la base rend ses propres
 * messages. Deux libelles a tenir, une seule regle.
 */
export type FormulaProblem =
  | 'syntax'
  | 'self_reference'
  | 'unknown_operand'
  | 'calculated_operand'
  | 'operand_type'
  | 'operator_type'
  | 'constant_only';

export interface FormulaCheck {
  ok: boolean;
  problem?: FormulaProblem;
  /** Nom interne de la variable en cause, quand le refus en designe une. */
  detail?: string;
  parsed?: ParsedFormula;
  outputType?: FormulaOutputType;
}

const isTemporalRef = (ref: FormulaFieldRef) => ref.type === 'date' || ref.type === 'datetime';

/**
 * Valide une formule AU MOMENT OU LA VARIABLE EST ENREGISTREE : operandes existants, non
 * calcules, de types compatibles. Une formule invalide est refusee la, pas decouverte a la
 * saisie sous la forme d'un resultat vide que personne ne sait expliquer.
 *
 * `peers` ne contient que les variables de la MEME portee : une variable de rencontre ne
 * lit pas une donnee permanente, faute de quoi le formulaire devrait charger un second bloc
 * de donnees pour afficher un resultat.
 */
export function checkFormula(
  text: string | null | undefined,
  selfFieldKey: string,
  peers: readonly FormulaFieldRef[],
  resultUnit?: string | null,
): FormulaCheck {
  const parsed = parseFormula(text);
  if (!parsed) return { ok: false, problem: 'syntax' };

  const refs: (FormulaFieldRef | null)[] = [];
  for (const operand of [parsed.left, parsed.right]) {
    if (operand.kind === 'literal') {
      refs.push(null);
      continue;
    }
    if (operand.fieldKey === selfFieldKey) {
      return { ok: false, problem: 'self_reference', detail: operand.fieldKey };
    }
    const ref = peers.find((p) => p.fieldKey === operand.fieldKey);
    if (!ref) return { ok: false, problem: 'unknown_operand', detail: operand.fieldKey };
    // Une variable calculee ne peut pas en referencer une autre. Cette interdiction
    // SUPPRIME la detection de cycles au lieu de la coder : il n'y a jamais de chaine.
    if (ref.formula) return { ok: false, problem: 'calculated_operand', detail: operand.fieldKey };
    if (!(FORMULA_OPERAND_TYPES as readonly string[]).includes(ref.type)) {
      return { ok: false, problem: 'operand_type', detail: operand.fieldKey };
    }
    refs.push(ref);
  }

  // Deux constantes ne font pas une variable : `2 + 3` vaut 5 pour tout le monde et
  // n'appartient pas au dossier.
  if (refs.every((r) => r === null)) return { ok: false, problem: 'constant_only' };

  const temporals = refs.filter((r): r is FormulaFieldRef => r !== null && isTemporalRef(r));
  if (temporals.length === 2) {
    // La SEULE operation admise entre deux dates/date-heures est la soustraction. Une paire
    // de dates reste entiere ; la presence d'une date-heure autorise une fraction de jour.
    if (parsed.operator !== '-') return { ok: false, problem: 'operator_type' };
    return {
      ok: true,
      parsed,
      outputType: temporals.every((ref) => ref.type === 'date') &&
          INTEGER_FORMULA_TIME_UNITS.has(normalizeFormulaTimeUnit(resultUnit))
        ? 'integer'
        : 'number',
    };
  }
  // Une date/date-heure melangee a un nombre n'a pas de sens ici : « date + 3 » demanderait
  // de decider si 3 est un jour, un mois ou une heure. On refuse plutot que de choisir.
  if (temporals.length === 1) return { ok: false, problem: 'operator_type' };
  return { ok: true, parsed, outputType: 'number' };
}

/** Index des operandes, construit UNE fois par export plutot qu'a chaque ligne. */
export const formulaFieldIndex = (
  fields: readonly FormulaFieldRef[],
): Map<string, FormulaFieldRef> => new Map(fields.map((f) => [f.fieldKey, f]));

const MS_PER_DAY = 86_400_000;
const DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/;
const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:(Z)|([+-])(\d{2}):(\d{2}))?$/;

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function validDateParts(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

function utcMilliseconds(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): number | null {
  if (
    !validDateParts(year, month, day) || hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59
  ) {
    return null;
  }
  // `Date.UTC(0..99, ...)` remplace ces annees par 1900..1999. Les setters UTC gardent
  // donc ici la meme annee que la valeur entree, y compris pour les dates anciennes.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  return date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day &&
      date.getUTCHours() === hour &&
      date.getUTCMinutes() === minute &&
      date.getUTCSeconds() === second
    ? date.getTime()
    : null;
}

/** Date stockee -> jours depuis l'epoque. Une date invalide vaut ABSENTE, jamais zero. */
function dateToDays(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const match = DATE_PREFIX.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = utcMilliseconds(year, month, day);
  return ms === null ? null : ms / MS_PER_DAY;
}

/** Date-heure stockee -> jours depuis l'epoque, avec une fraction si necessaire. */
function datetimeToDays(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const match = DATETIME_RE.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  if (match[8] !== undefined) {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) return null;
  }
  const wallMs = utcMilliseconds(year, month, day, hour, minute, second);
  if (wallMs === null) return null;
  const offsetMinutes = match[7] === 'Z'
    ? 0
    : match[8]
    ? (match[8] === '+' ? 1 : -1) * (Number(match[9]) * 60 + Number(match[10]))
    : 0;
  return (wallMs - offsetMinutes * 60_000) / MS_PER_DAY;
}

// L48 : dates et date-heures natives dans le classeur.
//
// Convention FIXEE pour les datetime : les valeurs stockees sont ISO ; elles sont rendues dans le
// classeur en heure UTC (fraction de jour = heure/minute/seconde UTC de l'instant), secondes
// comprises, ce qui est reproductible quel que soit le fuseau du lecteur. Le CSV, lui, conserve
// la representation ISO telle quelle. Dans les deux formats, une date/datetime invalide reste
// lisible et n'est JAMAIS masquee par un zero.
/** Jours entre 1970-01-01 et l'origine d'Excel (systeme 1900). */
export const EXCEL_EPOCH_OFFSET_DAYS = 25_569;

/** Date ISO wall-clock -> nombre de serie Excel (cellule de date native, triable, soustraisable). */
export function excelDateSerial(iso: string): number | null {
  const days = dateToDays(iso);
  return days === null ? null : days + EXCEL_EPOCH_OFFSET_DAYS;
}

/** Datetime ISO -> nombre de serie Excel (fraction de jour = heure UTC, secondes comprises). */
export function excelDatetimeSerial(iso: string): number | null {
  const days = datetimeToDays(iso);
  return days === null ? null : days + EXCEL_EPOCH_OFFSET_DAYS;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

/**
 * Heure seule `HH:MM[:SS]` -> fraction de jour Excel (08:30 -> 0,3541667). Sans date ni fuseau :
 * l'heure saisie est rendue telle quelle. Une heure invalide vaut ABSENTE, jamais zero.
 */
export function excelTimeSerial(value: string): number | null {
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + (match[3] ? Number(match[3]) : 0);
  return seconds / 86_400;
}

/** Colonnes ecrites en cellules Excel natives : date, date-heure ou heure seule. */
export type ExcelTemporalKind = 'date' | 'datetime' | 'time';

/**
 * Transforme les valeurs des colonnes date/datetime/heure en nombres de serie Excel pour l'ecriture
 * d'un classeur natif (L48). Ce que l'ecran CSV conserve en ISO, le classeur le chiffre. Une
 * valeur vide reste vide ; une valeur invalide reste TEXTE tel quel (jamais effacee, jamais 0).
 * Les autres colonnes (nombres, compteurs, indicatrices, textes) passent sans changement.
 */
export function withExcelDateSerials(
  table: ExportTable,
  temporalColumns: ReadonlyMap<string, ExcelTemporalKind>,
): ExportTable {
  return {
    columns: table.columns,
    rows: table.rows.map((row) => {
      const copy = { ...row };
      for (const [column, kind] of temporalColumns) {
        const value = row[column];
        if (typeof value !== 'string' || value === '') continue;
        const serial = kind === 'datetime'
          ? excelDatetimeSerial(value)
          : kind === 'time'
          ? excelTimeSerial(value)
          : excelDateSerial(value);
        if (serial !== null) copy[column] = serial;
      }
      return copy;
    }),
  };
}

function numericValue(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim() !== '' && NUMERIC_LITERAL.test(raw.trim())) {
    const n = Number(raw.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Valeur d'un operande, ou `null` pour ABSENTE. Un operande absent, ou porteur de l'un des
 * cinq codes de valeur manquante, rend le resultat absent — jamais zero. Un zero fabrique
 * se lirait comme une mesure, et fausserait toute moyenne calculee ensuite.
 */
function operandValue(
  operand: FormulaOperand,
  data: Record<string, unknown> | null | undefined,
  byKey: ReadonlyMap<string, FormulaFieldRef>,
): number | null {
  if (operand.kind === 'literal') return operand.value;
  const ref = byKey.get(operand.fieldKey);
  if (!ref) return null;
  const raw = data ? data[operand.fieldKey] : undefined;
  if (raw === null || raw === undefined || raw === '') return null;
  // Les cinq codes de L33 : `non_fait`, `inconnu`, `non_applicable`, `refus`, `non_documente`.
  if (typeof raw === 'object' && MISSING_KEY in (raw as Record<string, unknown>)) return null;
  if (ref.type === 'date') return dateToDays(raw);
  if (ref.type === 'datetime') return datetimeToDays(raw);
  return numericValue(raw);
}

// Le calcul binaire fabrique des chiffres qui n'ont pas ete mesures : 0,1 + 0,2 y vaut
// 0,30000000000000004. On arrondit pour EFFACER cet artefact, pas pour inventer une
// precision — au-dela de cette taille, l'arrondi lui-meme deviendrait faux.
const FORMULA_DECIMALS = 6;
const FORMULA_SAFE_SCALE = 1e15;
function stripBinaryNoise(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) >= FORMULA_SAFE_SCALE) return value;
  const factor = 10 ** FORMULA_DECIMALS;
  return Math.round(value * factor) / factor;
}

/**
 * Evalue une formule sur une fiche. `null` = resultat ABSENT, la seule reponse possible
 * quand un operande manque, porte un code de valeur manquante, ou qu'on divise par zero :
 * ni erreur, ni infini, ni zero.
 */
export function evaluateFormula(
  parsed: ParsedFormula,
  data: Record<string, unknown> | null | undefined,
  byKey: ReadonlyMap<string, FormulaFieldRef>,
  resultUnit?: string | null,
): number | null {
  const temporalOperands = [parsed.left, parsed.right].filter((
    operand,
  ): operand is { kind: 'field'; fieldKey: string } =>
    operand.kind === 'field' &&
    (byKey.get(operand.fieldKey)?.type === 'date' || byKey.get(operand.fieldKey)?.type === 'datetime')
  );
  if (temporalOperands.length === 2 && parsed.operator !== '-') return null;
  const left = operandValue(parsed.left, data, byKey);
  if (left === null) return null;
  const right = operandValue(parsed.right, data, byKey);
  if (right === null) return null;
  let result: number;
  switch (parsed.operator) {
    case '+':
      result = left + right;
      break;
    case '-':
      result = left - right;
      break;
    case '*':
      result = left * right;
      break;
    case '/':
      // Division par zero : resultat ABSENT. Ni erreur qui bloquerait tout l'export, ni
      // infini qui se lirait comme une valeur.
      if (right === 0) return null;
      result = left / right;
      break;
  }
  if (!Number.isFinite(result)) return null;
  if (temporalOperands.length === 2) result *= FORMULA_TIME_UNIT_FACTORS[normalizeFormulaTimeUnit(resultUnit)];
  if (!Number.isFinite(result)) return null;
  return stripBinaryNoise(result);
}

/**
 * Variable calculee : dans sa propre version, ou dans l'une des versions unies par
 * `mergeExportFields`. Une colonne devenue calculee en v2 reste une colonne calculee du
 * point de vue du dictionnaire, meme si les fiches v1 y portent encore une valeur saisie.
 */
export const isCalculatedField = (
  field: Pick<ExportField, 'formula' | 'formulaByVersion'>,
): boolean => Boolean(field.formula) || Object.keys(field.formulaByVersion ?? {}).length > 0;

/** Formule applicable A CETTE FICHE : celle de SA version, sinon celle de la variable. */
export const formulaForVersion = (
  field: Pick<ExportField, 'formula' | 'formulaByVersion'>,
  versionId: string | undefined,
): string | null => {
  const byVersion = field.formulaByVersion;
  if (versionId && byVersion && Object.keys(byVersion).length > 0) {
    return byVersion[versionId] ?? null;
  }
  return field.formula ?? null;
};

/** Unite applicable a CETTE fiche ; les formules versionnees peuvent changer d unite. */
export const formulaUnitForVersion = (
  field: Pick<ExportField, 'unit' | 'formulaUnitByVersion'>,
  versionId: string | undefined,
): string | null => {
  const byVersion = field.formulaUnitByVersion;
  if (versionId && byVersion && Object.prototype.hasOwnProperty.call(byVersion, versionId)) {
    return byVersion[versionId] ?? null;
  }
  return field.unit ?? null;
};

/** Meme chose depuis le texte stocke : le chemin qu'empruntent l'ecran et l'export. */
export function evaluateFormulaText(
  text: string | null | undefined,
  data: Record<string, unknown> | null | undefined,
  byKey: ReadonlyMap<string, FormulaFieldRef>,
  resultUnit?: string | null,
): number | null {
  const parsed = parseFormula(text);
  return parsed ? evaluateFormula(parsed, data, byKey, resultUnit) : null;
}

const codeOf = (v: unknown): string => {
  if (isTerminologyValue(v)) return v.code;
  if (isTerminologyEntryList(v)) return v.filter(isTerminologyValue).map((item) => item.code).join('; ');
  return '';
};

const nbOf = (field: ExportField, v: unknown): number | '' => {
  if (v === null || v === undefined || v === '') return '';
  if (missingCodeOf(v)) return field.type === 'multiselect' ? 0 : '';
  if (field.type === 'multiselect') {
    return Array.isArray(v) ? v.filter((item): item is string => typeof item === 'string').length : '';
  }
  if (isTerminologyEntryList(v)) return v.length;
  if (isTerminologyValue(v) || isUnmatchedTerminology(v)) return 1;
  return '';
};

/**
 * Colonnes d'un jeu de champs : un champ de terminologie en occupe deux (ou trois si multivalué),
 * une liste contrôlée deux, et un multiselect ajoute son nombre avant les indicatrices.
 *
 * En profil `analysis` (L46), un `select` simple ne rend QU'UNE colonne : elle porte le code
 * stable, le libellé ne se répète pas sur chaque ligne et vit une seule fois dans `Modalités`.
 */
export const columnsForFields = (fields: ExportField[], profile: ExportProfile = 'complete'): string[] =>
  fields.flatMap((f) => {
    // L35 : une variable calculee rend UNE colonne, comme le nombre qu'elle produit. Elle
    // n'a ni code, ni liste de modalites, ni indicatrices — il n'y a rien a coder.
    if (isCalculatedField(f)) return [columnId(f)];
    if (f.type === 'terminology') {
      if (f.isMultiple) {
        return [columnId(f), codeColumnId(f), nbColumnId(f)];
      }
      return [columnId(f), codeColumnId(f)];
    }
    if (f.type === 'multiselect') {
      // L47 : en Analyse, un multiselect ne rend QUE ses indicatrices binaires : ni libelle ni
      // codes concatenes, ni compteur — ces formes sont celles du profil `complete`.
      return profile === 'analysis' ? [] : [columnId(f), optionCodeColumnId(f), nbColumnId(f)];
    }
    // L46 : en Analyse, le select simple porte UNIQUEMENT son code stable dans la colonne
    // principale, et le libelle vit en une fois dans `Modalites`.
    if (isOptionList(f)) return profile === 'analysis' ? [columnId(f)] : [columnId(f), optionCodeColumnId(f)];
    return [columnId(f)];
  });

/** Union de deux listes d'options sur le code, la premiere rencontree fixant le libelle. */
function mergeOptionLists(a: unknown[] | null | undefined, b: unknown[] | null | undefined): unknown[] | null {
  if (!Array.isArray(a)) return Array.isArray(b) ? b : (a ?? null);
  if (!Array.isArray(b)) return a;
  const seen = new Set(
    a.map((o) => (o && typeof o === 'object' ? (o as RawOption).value_key : undefined))
      .filter((k): k is string => typeof k === 'string'),
  );
  const extra = b.filter((o) => {
    const key = o && typeof o === 'object' ? (o as RawOption).value_key : undefined;
    return typeof key === 'string' && !seen.has(key);
  });
  return extra.length ? [...a, ...extra] : a;
}

/**
 * Formule d'une variable, rattachee a chacune des versions ou elle s'applique. Une variable
 * sans formule n'en produit aucune : une colonne saisie reste saisie.
 */
function formulaEntries(field: ExportField): Record<string, string> {
  const entries: Record<string, string> = { ...field.formulaByVersion };
  if (field.formula) {
    for (const versionId of field.templateVersionIds ?? []) entries[versionId] = field.formula;
  }
  return entries;
}

/** Meme rattachement par version pour l unite de restitution. */
function formulaUnitEntries(field: ExportField): Record<string, string | null> {
  const entries: Record<string, string | null> = { ...field.formulaUnitByVersion };
  if (field.formula) {
    for (const versionId of field.templateVersionIds ?? []) entries[versionId] = field.unit;
  }
  return entries;
}

/**
 * Union des portees par type de rencontre : `null` (aucune restriction) ABSORBE toute liste,
 * parce qu une seule revision sans restriction suffit a rendre la variable applicable partout.
 */
function mergeEncounterTypes(
  a: string[] | null | undefined,
  b: string[] | null | undefined,
): string[] | null {
  if (!Array.isArray(a) || a.length === 0) return null;
  if (!Array.isArray(b) || b.length === 0) return null;
  return [...new Set([...a, ...b])].sort();
}

/**
 * L70 : une seule version qui declare le groupe repetable suffit — des occurrences ont pu etre
 * saisies sous elle, et la colonne de comptage doit les compter meme si une revision ulterieure
 * a ferme le groupe. Encore faut-il que l'autre version parle du MEME groupe.
 *
 * L72d : ce « meme groupe » se juge sur le GROUPE, plus sur le bloc. Pour un groupe racine, le
 * groupe EST le bloc : la comparaison de L70 est conservee a l'identique. Pour un groupe enfant
 * de `a`, comparer le bloc ferait d'une variable ordinaire de `a` une variable du groupe, et la
 * retirerait de la ligne patient ; on compare donc la section.
 */
function mergeRepeatableGroup(previous: ExportField, field: ExportField): void {
  const before = repeatableGroupOf(previous);
  const incoming = repeatableGroupOf(field);
  if (before && incoming) {
    if (before.key === incoming.key && previous.groupLabel == null && field.groupLabel != null) {
      previous.groupLabel = field.groupLabel;
    }
    return;
  }
  // Deja repetable, ou aucune des deux : rien a propager.
  if (before || !incoming) return;
  if (field.blockKey === incoming.key) {
    // Groupe racine : exactement L70, libelle du bloc compris.
    if (previous.blockKey === incoming.key) previous.blockIsRepeatable = true;
    return;
  }
  if (previous.section !== incoming.key) return;
  previous.blockIsRepeatable = true;
  previous.groupKey = incoming.key;
  previous.groupLabel = incoming.label;
}

/** Unionne scope+field_key : une cle reste une variable malgre un renommage. */
export function mergeExportFields(input: ExportField[]): ExportField[] {
  // D13 : préserver l'ordre du formulaire (scope -> display_order -> fieldKey)
  const sorted = [...input].sort((a, b) =>
    a.scope.localeCompare(b.scope) ||
    (a.displayOrder ?? 0) - (b.displayOrder ?? 0) ||
    a.fieldKey.localeCompare(b.fieldKey) ||
    a.label.localeCompare(b.label)
  );
  const merged = new Map<string, ExportField>();
  for (const field of sorted) {
    const key = columnId(field);
    const versions = field.templateVersionIds ?? [];
    const previous = merged.get(key);
    if (previous) {
      previous.templateVersionIds = [...new Set([...(previous.templateVersionIds ?? []), ...versions])].sort();
      previous.isMultiple = Boolean(previous.isMultiple || field.isMultiple);
      // E6 : la portee par type de rencontre s UNIT. Une version qui n en declare aucune ouvre
      // la variable a tous les types : la colonne fusionnee ne peut plus la dire restreinte,
      // sinon une valeur bien saisie serait annoncee `not_applicable`.
      previous.encounterTypes = mergeEncounterTypes(previous.encounterTypes, field.encounterTypes);
      // Une colonne peut traverser plusieurs versions dont les raisons different. Le
      // dictionnaire doit couvrir TOUT ce que la colonne peut contenir, sinon il decrit
      // une version et laisse un code inexplique en face d'une fiche plus ancienne.
      previous.missingReasons = sortMissingReasons([
        ...(previous.missingReasons ?? []),
        ...(field.missingReasons ?? []),
      ]);
      // Meme raison pour les options : une colonne peut traverser plusieurs versions dont
      // les listes different. Le dictionnaire doit couvrir TOUT ce que la colonne peut
      // contenir, sinon un code lu dans une fiche ancienne ne s'explique nulle part.
      previous.allowedOptions = mergeOptionLists(previous.allowedOptions, field.allowedOptions);
      // L31 : une colonne peut traverser des versions dont l'une seulement porte le libelle
      // de section (version anterieure au lot, ou section detachee). On garde le premier
      // libelle connu plutot que de laisser la colonne sans nom lisible.
      previous.sectionLabel = previous.sectionLabel ?? field.sectionLabel;
      // UX-16 : meme raison pour la rubrique commune, et meme precaution que pour le bloc --
      // n'emprunter le libelle que lorsque les deux versions designent LA MEME rubrique.
      if (previous.commonGroup != null && previous.commonGroup === field.commonGroup) {
        previous.commonGroupLabel = previous.commonGroupLabel ?? field.commonGroupLabel;
      }
      // L53 : meme raison pour le libelle du BLOC, mais seulement quand les deux versions
      // designent le MEME bloc. Emprunter le libelle d'un autre bloc renommerait la colonne ;
      // ce cas-la est de toute facon refuse par `findAmbiguousBlockFields` quand il compte.
      if (previous.blockKey != null && previous.blockKey === field.blockKey) {
        previous.blockLabel = previous.blockLabel ?? field.blockLabel;
      }
      mergeRepeatableGroup(previous, field);
      // L35 : la formule NE SE FUSIONNE PAS. Chaque version garde la sienne, sinon une
      // fiche v1 se verrait appliquer la formule corrigee en v2 — exactement ce que la
      // decision « la formule appartient a la version » interdit.
      previous.formulaByVersion = { ...previous.formulaByVersion, ...formulaEntries(field) };
      previous.formulaUnitByVersion = { ...previous.formulaUnitByVersion, ...formulaUnitEntries(field) };
    } else {
      merged.set(key, {
        ...field,
        isMultiple: Boolean(field.isMultiple),
        blockIsRepeatable: Boolean(field.blockIsRepeatable),
        encounterTypes: Array.isArray(field.encounterTypes) && field.encounterTypes.length > 0
          ? [...new Set(field.encounterTypes)].sort()
          : null,
        templateVersionIds: [...new Set(versions)].sort(),
        missingReasons: field.missingReasons ? sortMissingReasons(field.missingReasons) : field.missingReasons,
        formulaByVersion: formulaEntries(field),
        formulaUnitByVersion: formulaUnitEntries(field),
      });
    }
  }
  // D13 : tri final respectant l'ordre d'affichage
  return [...merged.values()].sort((a, b) =>
    a.scope.localeCompare(b.scope) ||
    (a.displayOrder ?? 0) - (b.displayOrder ?? 0) ||
    a.fieldKey.localeCompare(b.fieldKey)
  );
}

/**
 * Projection d'export par BLOCS (L53). `all` est le defaut et reproduit exactement le
 * comportement anterieur ; l'absence de projection lui equivaut. Les cles designent des BLOCS
 * racines, jamais des sous-sections.
 */
export type SectionProjectionMode = 'all' | 'selected';
export interface SectionProjection {
  mode: SectionProjectionMode;
  blockKeys?: string[];
}

/**
 * Le POINT UNIQUE de restitution (L53) : filtre sur `blockKey`, jamais sur la feuille, donc
 * selectionner « tuberculose » ramene bien les variables de sa sous-section « tb_biologie ».
 *
 * Une variable sans bloc — tronc commun, variable partagee, rattachement ancien non resolu —
 * traverse TOUTES les projections. La POPULATION n'est jamais touchee ici : c'est la cohorte
 * qui definit les lignes, la projection ne choisit que des colonnes.
 */
export function projectFields(
  fields: ExportField[],
  projection?: SectionProjection | null,
): ExportField[] {
  if (!projection || projection.mode !== 'selected') return fields;
  const selected = new Set(projection.blockKeys ?? []);
  return fields.filter((f) => f.blockKey === null || f.blockKey === undefined || selected.has(f.blockKey));
}

/** Vrai des qu'une variable est rattachee a une SOUS-section, donc que le bloc dit autre chose que la feuille. */
export const hasSubsectionFields = (fields: readonly ExportField[]): boolean =>
  fields.some((f) => f.blockKey != null && f.section != null && f.blockKey !== f.section);

/** Roles observes sur TOUTES les versions presentes : une meme cle peut etre racine ici, feuille la. */
export interface BlockRoleIndex {
  roots: ReadonlySet<string>;
  leaves: ReadonlySet<string>;
}

export type ProjectionProblem =
  | { kind: 'unknown_block'; keys: string[] }
  | { kind: 'not_a_block'; keys: string[] };

/**
 * Controles de `mode: "selected"` (L53 §6.5), AVANT generation. Une cle inconnue de toutes les
 * versions est un refus ; une cle qui designe une sous-section dans au moins une version aussi —
 * ce qui couvre du meme geste le role racine/feuille divergent d'une version a l'autre.
 */
export function findProjectionProblem(
  blockKeys: readonly string[],
  index: BlockRoleIndex,
): ProjectionProblem | null {
  const unique = [...new Set(blockKeys)].sort();
  const unknown = unique.filter((k) => !index.roots.has(k) && !index.leaves.has(k));
  if (unknown.length > 0) return { kind: 'unknown_block', keys: unknown };
  const notRoot = unique.filter((k) => index.leaves.has(k));
  if (notRoot.length > 0) return { kind: 'not_a_block', keys: notRoot };
  return null;
}

/**
 * Variables analytiques `(scope, field_key)` rattachees a des BLOCS differents selon les
 * versions — passage tronc commun <-> bloc COMPRIS. A appliquer sur la liste NON FUSIONNEE :
 * `mergeExportFields` retient la section de la premiere version rencontree, donc classerait la
 * variable au hasard de l'ordre de lecture. Le refus rend visible ce resultat autrement faux.
 *
 * Le controle porte sur le BLOC, jamais sur la feuille : deplacer une variable d'une
 * sous-section a une autre A L'INTERIEUR DU MEME BLOC ne produit aucune ambiguite.
 */
export function findAmbiguousBlockFields(fields: readonly ExportField[]): string[] {
  const blocksByColumn = new Map<string, Set<string>>();
  for (const field of fields) {
    const key = columnId(field);
    const seen = blocksByColumn.get(key) ?? new Set<string>();
    // Chaine vide = aucun bloc (tronc commun ou rattachement non resolu) : les deux disent la
    // meme chose du point de vue de la projection, ils ne divergent donc pas entre eux.
    seen.add(field.blockKey ?? '');
    blocksByColumn.set(key, seen);
  }
  return [...blocksByColumn.entries()]
    .filter(([, blocks]) => blocks.size > 1)
    .map(([key]) => key)
    .sort();
}

export function referencedTemplateVersions(patients: ExportPatient[], encounters: ExportEncounter[]): string[] {
  return [
    ...new Set([
      ...patients.map((p) => p.templateVersionId),
      ...encounters.map((e) => e.templateVersionId),
    ].filter((id): id is string => Boolean(id))),
  ].sort();
}

// =============================================================================
// Etats de definition et de valeur (E6) — expliquer une case vide
// =============================================================================
//
// Apres une evolution du formulaire, une case vide ne dit plus rien par elle-meme. Le contrat
// E0 (§7.2 de la specification) distingue TROIS absences differentes, et l export ne doit en
// reduire aucune a une cellule vide sans metadonnee :
//
//   not_defined     la variable n'existait pas dans la revision de definition de LA FICHE ;
//                   elle n a jamais ete une attente pour elle ;
//   not_applicable  la variable existe, mais sa portee ne la rend pas applicable a cette fiche ;
//   empty           la variable existe, s applique, et personne ne l a renseignee.
//
// `explicit_missing` (un code de valeur manquante clinique) et `present` completent l echelle.
// `not_applicable` STRUCTUREL ne se confond pas avec le code clinique `non_applicable`, qui
// reste, lui, dans la cellule de valeur.
export const FIELD_VALUE_STATES = [
  'present',
  'explicit_missing',
  'empty',
  'not_applicable',
  'not_defined',
] as const;
export type FieldValueState = (typeof FIELD_VALUE_STATES)[number];

/** Colonne d'etat qui accompagne une colonne de valeur. Prefixe reserve, jamais un libelle. */
export const stateColumnId = (field: Pick<ExportField, 'scope' | 'fieldKey'>) => `state__${columnId(field)}`;

/**
 * Chaine des revisions de definition d'une base, de l'ACTIVE vers la plus ancienne, reliees par
 * `derived_from_template_version_id` (E2). Une fiche restee sous une revision ancienne peut
 * avoir recu, par complement E3, une valeur dont la definition vit dans une revision DERIVEE de
 * la sienne : sans cette chaine, l'export effacerait cette valeur.
 */
export interface RevisionContext {
  readonly lineage: readonly string[];
  /** Colonnes (`columnId`) qui portent une colonne d etat dans CE fichier. */
  readonly stateColumns: ReadonlySet<string>;
  /** Revisions derivees d une revision de fiche, celle-ci comprise. */
  reachOf(versionId: string): ReadonlySet<string>;
}

export function makeRevisionContext(
  lineage: readonly string[],
  stateColumns: ReadonlySet<string> = new Set(),
): RevisionContext {
  const reach = new Map<string, ReadonlySet<string>>();
  lineage.forEach((versionId, index) => {
    // `lineage[0]` est l'active : les descendants d'une revision sont donc les elements
    // qui la PRECEDENT dans la chaine, elle comprise.
    reach.set(versionId, new Set(lineage.slice(0, index + 1)));
  });
  return {
    lineage,
    stateColumns,
    reachOf: (versionId) => reach.get(versionId) ?? new Set([versionId]),
  };
}

/**
 * La variable est-elle definie DANS la revision de la fiche ? C'est cela, et rien d'autre, qui
 * separe `not_defined` d un vide ordinaire. Une variable sans rattachement de version connu
 * (instantane anterieur aux lots de versionnage) est consideree comme definie, comme avant.
 */
export const isDefinedInRevision = (
  field: Pick<ExportField, 'templateVersionIds'>,
  versionId: string | undefined,
): boolean => !versionId || !field.templateVersionIds?.length || field.templateVersionIds.includes(versionId);

/**
 * La variable est-elle ATTEIGNABLE depuis la revision de la fiche ? Elle l est si elle y est
 * definie, ou si elle est definie dans une revision derivee de celle-ci — le cas d un ajout
 * applique par E2 puis renseigne par un complement E3 sur une fiche ancienne. Sans contexte de
 * revisions, le comportement anterieur au lot est conserve tel quel.
 */
export function reachesRevision(
  field: Pick<ExportField, 'templateVersionIds'>,
  versionId: string | undefined,
  context?: RevisionContext,
): boolean {
  if (isDefinedInRevision(field, versionId)) return true;
  if (!context || !versionId) return false;
  const reach = context.reachOf(versionId);
  return (field.templateVersionIds ?? []).some((id) => reach.has(id));
}

/** Non-applicabilite STRUCTURELLE par type de rencontre ; la seule que l'export sait calculer. */
export const isOutOfEncounterScope = (
  field: Pick<ExportField, 'scope' | 'encounterTypes'>,
  encounterType: string | null | undefined,
): boolean =>
  field.scope === 'encounter' && Boolean(encounterType) &&
  Array.isArray(field.encounterTypes) && field.encounterTypes.length > 0 &&
  !field.encounterTypes.includes(encounterType as string);

const hasStoredValue = (raw: unknown): boolean =>
  !(raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0));

/**
 * Etat de LA CELLULE reellement ecrite. `emitted` est ce que la colonne de valeur porte : une
 * variable calculee n a rien de stocke, seul son resultat dit si la case parle.
 */
export function cellState(
  field: ExportField,
  data: Record<string, unknown> | null | undefined,
  versionId: string | undefined,
  encounterType: string | null | undefined,
  emitted?: unknown,
  /**
   * La colonne de valeur a-t-elle pu restituer la variable pour cette fiche ? `false` : une
   * valeur stockee mais etrangere a la fiche n'est PAS `present` — l'etat ne doit jamais
   * annoncer une valeur que la cellule voisine ne porte pas. Absent = comportement anterieur.
   */
  restituted?: boolean,
): FieldValueState | '' {
  // Aucune fiche derriere la ligne (patient sans rencontre) : il n y a pas d etat a decrire,
  // et inventer `not_applicable` laisserait croire a une decision de portee.
  if (!data) return '';
  const raw = data[field.fieldKey];
  if (restituted === false && !isCalculatedField(field)) return 'not_defined';
  if (hasStoredValue(raw)) return missingCodeOf(raw) ? 'explicit_missing' : 'present';
  if (isCalculatedField(field) && emitted !== '' && emitted !== undefined && emitted !== null) return 'present';
  if (!isDefinedInRevision(field, versionId)) return 'not_defined';
  if (isOutOfEncounterScope(field, encounterType)) return 'not_applicable';
  return 'empty';
}

/**
 * Colonnes d'etat A PRODUIRE. Deux garde-fous, parce qu'une colonne d'etat par variable
 * doublerait la largeur du fichier et se heurterait au plafond de colonnes :
 *
 *   1. aucune colonne d etat tant que la cohorte ne melange pas plusieurs revisions de
 *      definition — une base dont le formulaire n a jamais evolue garde exactement le fichier
 *      qu elle produisait avant ce lot ;
 *   2. dans une cohorte melangee, seules les variables dont l absence est AMBIGUE : celles qui
 *      ne sont pas definies dans toutes les revisions en presence, et celles dont la portee par
 *      type de rencontre peut produire un `not_applicable`.
 */
export function stateColumnsFor(
  fields: readonly ExportField[],
  recordRevisions: readonly (string | undefined)[],
): Set<string> {
  const revisions = [...new Set(recordRevisions.filter((id): id is string => Boolean(id)))];
  const columns = new Set<string>();
  if (revisions.length < 2) return columns;
  for (const field of fields) {
    const defined = revisions.map((revision) => isDefinedInRevision(field, revision));
    const uneven = defined.some((value) => value !== defined[0]);
    const scoped = field.scope === 'encounter' && Array.isArray(field.encounterTypes) &&
      field.encounterTypes.length > 0;
    if (uneven || scoped) columns.add(columnId(field));
  }
  return columns;
}

const EMPTY_FORMULA_INDEX: ReadonlyMap<string, FormulaFieldRef> = new Map();

/**
 * E6 : une fiche restee sous une revision ancienne PEUT porter la valeur d une variable ajoutee
 * ensuite — c est tout l objet du complement E3. Sans contexte de revisions on garde la regle
 * anterieure (appartenance exacte), avec contexte on suit la lignee derivee.
 */
const belongsToField = (
  versionId: string | undefined,
  field: ExportField,
  context?: RevisionContext,
  data?: Record<string, unknown> | null,
) => reachesRevision(field, versionId, context) || storedForActiveRevision(field, context, data);

/**
 * Filet de lignee : le complement E3 ecrit toujours contre le formulaire ACTIF. Une valeur
 * STOCKEE pour une variable de la revision active appartient donc a la fiche, meme quand la
 * chaine `derived_from_template_version_id` ne relie pas la revision de la fiche a l'active
 * (revision publiee hors evolution, lien absent). Sans ce filet, la colonne d'etat disait
 * `present` et la colonne de valeur restait vide : une donnee en base, un fichier muet.
 * Une variable RETIREE de l'active reste, elle, soumise a la seule regle de lignee.
 */
function storedForActiveRevision(
  field: ExportField,
  context: RevisionContext | undefined,
  data: Record<string, unknown> | null | undefined,
): boolean {
  const active = context?.lineage[0];
  if (!active || !data || !hasStoredValue(data[field.fieldKey])) return false;
  return (field.templateVersionIds ?? []).includes(active);
}
const valueFor = (
  data: Record<string, unknown>,
  versionId: string | undefined,
  field: ExportField,
  context?: RevisionContext,
) => (belongsToField(versionId, field, context, data) ? formatValue(data[field.fieldKey], field.type) : '');

/** Renseigne la colonne du champ et ses colonnes analytiques derivees. */
function assignField(
  row: Record<string, unknown>,
  data: Record<string, unknown> | null,
  versionId: string | undefined,
  field: ExportField,
  /** Operandes possibles, de la MEME portee que `field` (L35). Vide ailleurs. */
  peers: ReadonlyMap<string, FormulaFieldRef> = EMPTY_FORMULA_INDEX,
  /** Profil d'export (L46) : le select simple rend son code stable en Analyse. */
  profile: ExportProfile = 'complete',
  /** E6 : lignee des revisions et colonnes d etat demandees. Absent = comportement anterieur. */
  context?: RevisionContext,
  /** E6 : type de la rencontre decrite par la ligne, pour la portee `not_applicable`. */
  encounterType?: string | null,
): void {
  const applicable = Boolean(data) && belongsToField(versionId, field, context, data);
  /** Ecrit l etat de la case, une fois la colonne de valeur remplie. */
  const writeState = (emitted?: unknown) => {
    if (!context?.stateColumns.has(columnId(field))) return;
    row[stateColumnId(field)] = cellState(field, data, versionId, encounterType, emitted, applicable);
  };
  // L35 : rien n'est stocke sous cette cle, la colonne est RECALCULEE ici. La formule
  // retenue est celle de la version de LA FICHE, pas celle de la version courante.
  const formula = applicable ? formulaForVersion(field, versionId) : null;
  if (formula) {
    const value = evaluateFormulaText(formula, data, peers, formulaUnitForVersion(field, versionId));
    // Resultat absent -> cellule vide, jamais zero : un zero se lirait comme une mesure.
    row[columnId(field)] = value === null ? '' : value;
    writeState(value);
    return;
  }
  if (field.type === 'multiselect') {
    // L47 : en Analyse, la feuille principale ne porte pas les formes techniques du multiselect
    // (libelle/codes concatenes, compteur) ; seules les indicatrices, ecrites par l'appelant.
    if (profile === 'analysis') {
      writeState();
      return;
    }
    const cells = applicable ? optionCells(field, data![field.fieldKey]) : { label: '', code: '' };
    row[columnId(field)] = cells.label;
    row[optionCodeColumnId(field)] = cells.code;
    row[nbColumnId(field)] = applicable ? nbOf(field, data![field.fieldKey]) : '';
    writeState();
    return;
  }
  if (isOptionList(field)) {
    const cells = applicable ? optionCells(field, data![field.fieldKey]) : { label: '', code: '' };
    // L46 : en Analyse, la colonne principale porte le CODE stable. Le libellé ne se répète
    // pas sur chaque ligne ; il vit une seule fois dans la feuille `Modalités`. Une raison de
    // valeur manquante reste elle explicite (codage du dictionnaire), jamais effacée.
    if (profile === 'analysis') {
      const missing = applicable ? missingCodeOf(data![field.fieldKey]) : null;
      row[columnId(field)] = missing ?? cells.code;
      writeState();
      return;
    }
    // L30 : le libelle dans la colonne principale, le code dans la sienne. C'est le code
    // qui reste stable quand un libelle est corrige, donc lui qui permet de compter.
    row[columnId(field)] = cells.label;
    row[optionCodeColumnId(field)] = cells.code;
    writeState();
    return;
  }
  row[columnId(field)] = data ? valueFor(data, versionId, field, context) : '';
  writeState();
  if (field.type !== 'terminology') return;
  row[codeColumnId(field)] = applicable ? codeOf(data![field.fieldKey]) : '';
  if (field.isMultiple) {
    row[nbColumnId(field)] = applicable ? nbOf(field, data![field.fieldKey]) : '';
  }
}

const formatAgeValue = (raw: unknown): unknown => {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string' && NUMERIC_LITERAL.test(raw)) {
    const n = Number(raw);
    if (!Number.isNaN(n)) return n;
  }
  return formatValue(raw);
};

export const MAX_INDICATOR_CODES = 100;

export function normalizeIndicatorSuffix(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, '_') || 'code';
}

export interface IndicatorMeta {
  columnId: string;
  field: ExportField;
  code: string;
  label: string;
}

interface MultivalueEntry {
  code: string;
  label: string;
}

/** Enumere une liste de terminologie ou les codes bruts d'un multiselect. */
const multivalueEntriesOf = (field: ExportField, value: unknown): MultivalueEntry[] => {
  if (field.type === 'multiselect') {
    if (!Array.isArray(value)) return [];
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((code) => ({ code, label: labelOfOption(field, code) }));
  }
  // Seules les entrees CODEES deviennent des indicateurs ; un texte non code n'a pas de code.
  if (isTerminologyEntryList(value)) return value.filter(isTerminologyValue);
  if (isTerminologyValue(value)) return [value];
  return [];
};

export function extractMultivalueCodes(
  fields: ExportField[],
  dataRows: Array<{ data?: Record<string, unknown> | null; templateVersionId?: string }>,
): { indicatorsByField: Map<string, IndicatorMeta[]>; omittedFieldKeys: Set<string> } {
  const indicatorsByField = new Map<string, IndicatorMeta[]>();
  const omittedFieldKeys = new Set<string>();

  for (const f of fields.filter((field) => isMultivalueField(field))) {
    const rawCodes: string[] = [];
    const labelByCode = new Map<string, string>();

    for (const row of dataRows) {
      if (!row.data) continue;
      const val = row.data[f.fieldKey];
      for (const item of multivalueEntriesOf(f, val)) {
        rawCodes.push(item.code);
        if (!labelByCode.has(item.code)) labelByCode.set(item.code, item.label);
      }
    }

    const uniqueCodes = [...new Set(rawCodes)].sort();
    if (uniqueCodes.length > MAX_INDICATOR_CODES) {
      omittedFieldKeys.add(f.fieldKey);
      indicatorsByField.set(f.fieldKey, []);
    } else if (uniqueCodes.length > 0) {
      const indicators: IndicatorMeta[] = [];
      const seenSuffixes = new Map<string, number>();

      for (const code of uniqueCodes) {
        const baseNorm = normalizeIndicatorSuffix(code);
        const count = seenSuffixes.get(baseNorm) ?? 0;
        const norm = count > 0 ? `${baseNorm}_${count + 1}` : baseNorm;
        seenSuffixes.set(baseNorm, count + 1);

        indicators.push({
          columnId: `has__${columnId(f)}__${norm}`,
          field: f,
          code,
          label: labelByCode.get(code) ?? code,
        });
      }
      indicatorsByField.set(f.fieldKey, indicators);
    } else {
      indicatorsByField.set(f.fieldKey, []);
    }
  }

  return { indicatorsByField, omittedFieldKeys };
}

const hasCodeInValue = (field: ExportField, value: unknown, targetCode: string): boolean =>
  multivalueEntriesOf(field, value).some((item) => item.code === targetCode);

/**
 * Ecrit les indicatrices d'un champ multivalue (L22/L36, regles L47) :
 * - `1` si le code est selectionne ;
 * - `0` pour tout champ APPLICABLE sans cette modalite (liste vide ou non selectionnee) ;
 * - cellule vide seulement quand le champ n'est pas applicable (absent de la version de la fiche) ;
 * - une raison explicite de valeur manquante suit le codage du dictionnaire et ne devient
 *   jamais une selection (toutes les indicatrices a `0`).
 * En `complete`, une valeur absente sur un champ applicable reste `''` pour preserver
 * strictement le comportement anterieur au lot.
 */
function assignIndicators(
  row: Record<string, unknown>,
  field: ExportField,
  indicators: IndicatorMeta[],
  data: Record<string, unknown> | null | undefined,
  versionId: string | undefined,
  profile: ExportProfile,
  context?: RevisionContext,
): void {
  const applicable = Boolean(data) && belongsToField(versionId, field, context);
  for (const ind of indicators) {
    if (!applicable || !data) {
      row[ind.columnId] = '';
    } else if (data[field.fieldKey] === undefined) {
      row[ind.columnId] = profile === 'analysis' ? 0 : '';
    } else if (missingCodeOf(data[field.fieldKey])) {
      row[ind.columnId] = 0;
    } else {
      row[ind.columnId] = hasCodeInValue(field, data[field.fieldKey], ind.code) ? 1 : 0;
    }
  }
}

/**
 * L70 : `group_section_key` REJOINT la meta de rencontre, a la fin pour ne deplacer aucune
 * colonne existante. C'est elle qui rend les lignes separables en analyse — une ligne par
 * lesion, une ligne par intervention — la ou `encounter_type` dirait `autre` pour toutes les
 * occurrences. Elle est presente toujours, comme `encounter_type` : une base sans bloc
 * repetable la rend simplement vide partout, et le fichier garde la meme forme d'un export
 * a l'autre.
 */
const ENCOUNTER_META = [
  'patient_code',
  'encounter_id',
  'encounter_date',
  'encounter_type',
  'age_value',
  'age_unit',
  'group_section_key',
];

/**
 * Tri stable malgre une date nulle (L66 §4.3) : une occurrence non datee se range avant les
 * rencontres datees, et l'identifiant tranche ensuite. `localeCompare` sur `null` leverait.
 */
const dateKeyOf = (encounter: Pick<ExportEncounter, 'encounterDate'>) => encounter.encounterDate ?? '';
export function buildEncounterExport(
  encounters: ExportEncounter[],
  fields: ExportField[],
  profile: ExportProfile = 'complete',
  /**
   * L53 : dictionnaire NON PROJETE des operandes possibles. Une formule projetee doit rester
   * calculable avec des operandes hors projection, sans que leurs colonnes soient restituees.
   * Absent = les colonnes servent aussi d'operandes, comportement anterieur au lot.
   */
  operandFields?: ExportField[],
  /** E6 : lignee des revisions et colonnes d etat. Absent = fichier identique a avant le lot. */
  context?: RevisionContext,
  /**
   * Fiches patient des rencontres exportees. Un fichier long (suivi repete) sans ses donnees
   * permanentes -- sexe, antecedents, date de naissance -- n'est pas analysable : chaque ligne
   * REPETE donc les variables de son patient. Absent = aucune fiche connue, cases vides.
   */
  patients: ExportPatient[] = [],
): ExportTable {
  const all = mergeExportFields(fields);
  const encFields = all.filter((f) => f.scope === 'encounter');
  const patientFields = all.filter((f) => f.scope === 'patient');
  const { indicatorsByField } = extractMultivalueCodes(encFields, encounters);
  const { indicatorsByField: patIndicators } = extractMultivalueCodes(patientFields, patients);
  const coding = new Set([...fieldsWithCoding(encFields, encounters), ...fieldsWithCoding(patientFields, patients)]);
  // L35 : les operandes d'une variable calculee sont de la MEME portee — un index par portee,
  // construit une seule fois.
  const operands = operandFields ? mergeExportFields(operandFields) : all;
  const encPeers = formulaFieldIndex(operands.filter((f) => f.scope === 'encounter'));
  const patPeers = formulaFieldIndex(operands.filter((f) => f.scope === 'patient'));
  const patientByCode = new Map(patients.map((p) => [p.code, p]));

  const columns = [
    ...ENCOUNTER_META,
    // Variables permanentes juste apres la meta, comme en une ligne par patient : le fichier
    // se lit patient puis rencontre.
    ...patientFields.flatMap((f) => {
      const base = columnsForFields([f], profile);
      const inds = (patIndicators.get(f.fieldKey) ?? []).map((i) => i.columnId);
      const state = context?.stateColumns.has(columnId(f)) ? [stateColumnId(f)] : [];
      const prov = coding.has(columnId(f)) ? codingColumnIds(f) : [];
      return [...base, ...state, ...prov, ...inds];
    }),
    ...encFields.flatMap((f) => {
      const base = columnsForFields([f], profile);
      const inds = (indicatorsByField.get(f.fieldKey) ?? []).map((i) => i.columnId);
      // E6 : la colonne d etat suit IMMEDIATEMENT la colonne de valeur, pour que l absence
      // s explique sans chercher a l autre bout du fichier.
      const state = context?.stateColumns.has(columnId(f)) ? [stateColumnId(f)] : [];
      const prov = coding.has(columnId(f)) ? codingColumnIds(f) : [];
      return [...base, ...state, ...prov, ...inds];
    }),
  ];

  // Un patient sans aucune rencontre garde SA ligne : variables permanentes renseignees,
  // colonnes de rencontre vides. Sinon il disparaitrait du fichier sans que rien le dise.
  const withEncounter = new Set(encounters.map((e) => e.patientCode));
  const patientOnly: ExportEncounter[] = patients
    .filter((p) => !withEncounter.has(p.code))
    .map((p) => ({ id: '', patientCode: p.code, encounterDate: null, encounterType: '', data: {} }));

  const rows = [...encounters, ...patientOnly].sort((a, b) =>
    a.patientCode.localeCompare(b.patientCode) || dateKeyOf(a).localeCompare(dateKeyOf(b)) ||
    a.id.localeCompare(b.id)
  ).map((e) => {
    const patientOnlyRow = e.id === '';
    // L70 : sans date, il n'y a pas d'age a l'occurrence — et surtout rien a inventer. Les
    // trois cases sortent VIDES ensemble ; un repli sur `age_at_encounter` ecrirait ici un
    // age qu'aucune date ne soutient.
    const dated = Boolean(e.encounterDate);
    const row: Record<string, unknown> = {
      patient_code: e.patientCode,
      encounter_id: e.id,
      encounter_date: e.encounterDate ?? '',
      encounter_type: e.encounterType,
      age_value: dated ? formatAgeValue(e.ageValue ?? e.data.age_at_encounter) : '',
      age_unit: dated ? (e.ageUnit ?? '') : '',
      group_section_key: e.groupSectionKey ?? '',
    };
    const p = patientByCode.get(e.patientCode);
    for (const f of patientFields) {
      assignField(row, p?.data ?? null, p?.templateVersionId, f, patPeers, profile, context, null);
      if (coding.has(columnId(f))) assignCoding(row, p?.data, p?.templateVersionId, f, context);
      assignIndicators(
        row,
        f,
        patIndicators.get(f.fieldKey) ?? [],
        p?.data,
        p?.templateVersionId,
        profile,
        context,
      );
    }
    // Ligne patient seule : cases de rencontre vides, comme en une ligne par patient sans
    // rencontre -- jamais une valeur deduite d'une fiche qui n'existe pas.
    const encData = patientOnlyRow ? null : e.data;
    const encVersion = patientOnlyRow ? undefined : e.templateVersionId;
    for (const f of encFields) {
      assignField(row, encData, encVersion, f, encPeers, profile, context, patientOnlyRow ? null : e.encounterType);
      if (coding.has(columnId(f))) assignCoding(row, encData, encVersion, f, context);
      assignIndicators(
        row,
        f,
        indicatorsByField.get(f.fieldKey) ?? [],
        encData,
        encVersion,
        profile,
        context,
      );
    }
    return row;
  });
  return { columns, rows };
}

const pickEncounter = (encounters: ExportEncounter[], rule: AggregationRule) => {
  const sorted = [...encounters].sort((a, b) => dateKeyOf(a).localeCompare(dateKeyOf(b)) || a.id.localeCompare(b.id));
  return sorted.length ? (rule === 'first' ? sorted[0] : sorted[sorted.length - 1]) : null;
};
export function buildPatientExport(
  patients: ExportPatient[],
  encounters: ExportEncounter[],
  fields: ExportField[],
  rule: AggregationRule,
  profile: ExportProfile = 'complete',
  /** L53 : dictionnaire NON PROJETE des operandes possibles (voir `buildEncounterExport`). */
  operandFields?: ExportField[],
  /** E6 : lignee des revisions et colonnes d etat. Absent = fichier identique a avant le lot. */
  context?: RevisionContext,
): ExportTable {
  const all = mergeExportFields(fields);
  const patientFields = all.filter((f) => f.scope === 'patient');
  // L70 : `first`/`last` n'a AUCUN sens sur un groupe repetable — la regle choisirait une
  // lesion au hasard et la presenterait comme LA lesion du patient. Les variables d'un bloc
  // repetable quittent donc la ligne patient, et le bloc rend a leur place le seul resultat
  // qu'une agregation puisse honnetement produire : le nombre de ses occurrences.
  // L72d : le drapeau est celui du GROUPE de la variable, a quelque profondeur qu'il soit —
  // jamais celui de son bloc racine, qui n'est pas repetable quand le groupe en est une
  // sous-section. Le drapeau seul suffit a exclure : une variable repetable sans code de
  // groupe perd sa colonne plutot que d'etre agregee.
  const encounterFields = all.filter((f) => f.scope === 'encounter' && !f.blockIsRepeatable);
  const repeatableBlocks = repeatableBlocksOf(all);
  const operands = operandFields ? mergeExportFields(operandFields) : all;

  /** Ce qui alimente REELLEMENT une ligne patient : les rencontres, jamais les occurrences. */
  const isOccurrence = (e: ExportEncounter) => e.groupSectionKey != null && e.groupSectionKey !== '';
  const agregables = encounters.filter((e) => !isOccurrence(e));

  const { indicatorsByField: patIndicators } = extractMultivalueCodes(patientFields, patients);
  // Les modalites sont relevees sur les SEULES fiches rendues. Une modalite vue uniquement sur
  // une occurrence donnerait sinon une indicatrice a `0` pour tout le monde — le fichier
  // affirmerait « jamais selectionnee » d'une modalite qui l'a bel et bien ete. Sans bloc
  // repetable, cette liste est celle d'avant le lot, a l'identique.
  const { indicatorsByField: encIndicators } = extractMultivalueCodes(encounterFields, agregables);
  // Memes fiches que les indicatrices : celles qui alimentent reellement la ligne patient.
  const coding = new Set([
    ...fieldsWithCoding(patientFields, patients),
    ...fieldsWithCoding(encounterFields, agregables),
  ]);
  const codingOf = (f: ExportField) => (coding.has(columnId(f)) ? codingColumnIds(f) : []);
  // L35 : un index d'operandes PAR PORTEE. Une variable calculee permanente ne lit que des
  // donnees permanentes, une variable de rencontre que des donnees de rencontre.
  const patPeers = formulaFieldIndex(operands.filter((f) => f.scope === 'patient'));
  const encPeers = formulaFieldIndex(operands.filter((f) => f.scope === 'encounter'));

  const stateOf = (f: ExportField) => (context?.stateColumns.has(columnId(f)) ? [stateColumnId(f)] : []);
  const patientCols = patientFields.flatMap((f) => {
    const base = columnsForFields([f], profile);
    const inds = (patIndicators.get(f.fieldKey) ?? []).map((i) => i.columnId);
    return [...base, ...stateOf(f), ...codingOf(f), ...inds];
  });
  const encounterCols = encounterFields.flatMap((f) => {
    const base = columnsForFields([f], profile);
    const inds = (encIndicators.get(f.fieldKey) ?? []).map((i) => i.columnId);
    return [...base, ...stateOf(f), ...codingOf(f), ...inds];
  });

  // FAIL-CLOSED. Un code de bloc est libre dans `^[a-z][a-z0-9_]{0,62}$` : un bloc nomme
  // `encounter__poids` produirait `nb__encounter__poids`, le nom que porte deja le compteur
  // d'une variable multivaluee `poids`. Deux colonnes homonymes, c'est un nombre ecrase par
  // un autre, sans trace — on refuse plutot que de rendre un fichier faux.
  const occupees = new Set(['patient_code', 'age_value', 'age_unit', ...patientCols, ...encounterCols]);
  for (const block of repeatableBlocks) {
    const identifiant = groupCountColumnId(block.key);
    if (occupees.has(identifiant)) {
      throw new Error(`Collision de colonne de comptage de groupe: ${identifiant}`);
    }
  }

  const columns = [
    'patient_code',
    ...patientCols,
    'age_value',
    'age_unit',
    ...encounterCols,
    // A LA FIN, pour ne deplacer aucune colonne existante.
    ...repeatableBlocks.map((b) => groupCountColumnId(b.key)),
  ];

  const byPatient = new Map<string, ExportEncounter[]>();
  for (const e of agregables) byPatient.set(e.patientCode, [...(byPatient.get(e.patientCode) ?? []), e]);
  // L70 : les occurrences sont comptees sur la liste COMPLETE — c'est le seul usage qu'en fait
  // ce mode, et le seul qui ne choisisse rien au hasard.
  const countsByPatient = new Map<string, Map<string, number>>();
  for (const e of encounters) {
    const block = e.groupSectionKey;
    if (!isOccurrence(e) || block == null) continue;
    const counts = countsByPatient.get(e.patientCode) ?? new Map<string, number>();
    counts.set(block, (counts.get(block) ?? 0) + 1);
    countsByPatient.set(e.patientCode, counts);
  }
  const rows = [...patients].sort((a, b) => a.code.localeCompare(b.code)).map((p) => {
    const row: Record<string, unknown> = { patient_code: p.code };
    for (const f of patientFields) {
      assignField(row, p.data, p.templateVersionId, f, patPeers, profile, context, null);
      if (coding.has(columnId(f))) assignCoding(row, p.data, p.templateVersionId, f, context);
      assignIndicators(
        row,
        f,
        patIndicators.get(f.fieldKey) ?? [],
        p.data,
        p.templateVersionId,
        profile,
        context,
      );
    }
    const e = pickEncounter(byPatient.get(p.code) ?? [], rule);
    row.age_value = e ? formatAgeValue(e.ageValue ?? e.data.age_at_encounter) : '';
    row.age_unit = e?.ageUnit ?? '';
    for (const f of encounterFields) {
      assignField(row, e ? e.data : null, e?.templateVersionId, f, encPeers, profile, context, e?.encounterType);
      if (coding.has(columnId(f))) assignCoding(row, e?.data, e?.templateVersionId, f, context);
      assignIndicators(
        row,
        f,
        encIndicators.get(f.fieldKey) ?? [],
        e?.data,
        e?.templateVersionId,
        profile,
        context,
      );
    }
    // L70 : Y COMPRIS A ZERO. Une case vide se lirait « on ne sait pas » ; `0` dit « aucune
    // occurrence », ce qui est une observation, et c'est bien ce que la base affirme.
    const counts = countsByPatient.get(p.code);
    for (const block of repeatableBlocks) row[groupCountColumnId(block.key)] = counts?.get(block.key) ?? 0;
    return row;
  });
  return { columns, rows };
}

/** Construit la feuille dédiée pour un champ multivalué (L22/L36 §7.3). */
export function buildMultivalueTable(
  field: ExportField,
  patients: ExportPatient[],
  encounters: ExportEncounter[],
): ExportTable {
  const rows: Record<string, unknown>[] = [];
  // Codage assiste : la provenance accompagne CHAQUE entree de la liste. Les colonnes
  // n'apparaissent que si une entree en porte ; sinon la feuille garde sa forme d'avant.
  let withCoding = false;

  const appendRows = (patientCode: string, encounterId: string, raw: unknown) => {
    // Le rang reste celui de la saisie : un texte non code occupe sa place, code vide.
    const terminologyEntries = field.type === 'terminology' && isTerminologyEntryList(raw) ? raw : null;
    const entries = terminologyEntries
      ? terminologyEntries.map((item) => isTerminologyValue(item) ? item : { code: '', label: terminologyText(item) })
      : multivalueEntriesOf(field, raw);
    for (const [index, item] of entries.entries()) {
      const source = terminologyEntries?.[index];
      if (hasCoding(source)) withCoding = true;
      rows.push({
        patient_code: patientCode,
        encounter_id: encounterId,
        rang: index + 1,
        code: item.code,
        label: item.label,
        ...(field.type === 'terminology' ? codingCells(source) : {}),
      });
    }
  };

  if (field.scope === 'patient') {
    const sortedPatients = [...patients].sort((a, b) => a.code.localeCompare(b.code));
    for (const p of sortedPatients) {
      const raw = p.data ? p.data[field.fieldKey] : null;
      appendRows(p.code, '', raw);
    }
  } else {
    const sortedEncounters = [...encounters].sort((a, b) =>
      a.patientCode.localeCompare(b.patientCode) || dateKeyOf(a).localeCompare(dateKeyOf(b)) ||
      a.id.localeCompare(b.id)
    );
    for (const e of sortedEncounters) {
      const raw = e.data ? e.data[field.fieldKey] : null;
      appendRows(e.patientCode, e.id, raw);
    }
  }

  const columns = ['patient_code', 'encounter_id', 'rang', 'code', 'label', ...(withCoding ? CODING_PARTS : [])];
  if (!withCoding) {
    for (const row of rows) for (const part of CODING_PARTS) delete row[part];
  }
  return { columns, rows };
}

/**
 * Feuille `Modalités` (L46) : documente une fois chaque option d'une liste controlee
 * (`select`/`multiselect`), pour qu'une ligne de `Données` reste lisible sans recodage. Une
 * ligne par option, un seul libellé — meme quand le libellé a été corrigé d'une version à
 * l'autre, c'est le code qui identifie la modalité. Variable rangee par `analyticId`, ordre de
 * la liste fusionnée, état actif du dernier gabarit qui la porte. La terminologie n'a pas de
 * liste contrôlée : ses codes libres restent documentés par le dictionnaire et la feuille
 * longue, pas ici.
 */
export function buildModalities(fields: ExportField[]): ExportTable {
  const columns = ['variable', 'code', 'label', 'order', 'is_active'];
  const rows: Record<string, unknown>[] = [];
  for (const field of mergeExportFields(fields)) {
    if (!isOptionList(field)) continue;
    optionsOf(field).forEach((option, index) => {
      rows.push({
        variable: analyticId(field),
        code: option.key,
        label: option.label,
        order: index + 1,
        is_active: option.isActive ? 'true' : 'false',
      });
    });
  }
  return { columns, rows };
}

/**
 * Feuille `Provenance` (E6). Une valeur seule ne dit pas d'ou elle vient : apres plusieurs
 * evolutions, un lecteur doit pouvoir separer ce qui a ete saisi a la creation de la fiche de
 * ce qui a ete AJOUTE ensuite, par qui, quand, et sous quelle revision de definition.
 *
 * La feuille ne liste QUE les valeurs qui portent une origine enregistree : elle ne pese donc
 * pas le produit du nombre de fiches par le nombre de variables, mais le nombre reel de
 * complements et de corrections. Une valeur d'origine sans ligne ici est une saisie initiale.
 *
 * Elle ne porte aucune donnee d'identite : le code patient pseudonymise et l'identifiant
 * analytique de rencontre sont ceux des autres feuilles, et `captured_by` est le nom d acteur
 * deja minimise par l'appelant — jamais un identifiant technique de compte.
 */
export interface ProvenanceEntry {
  patientCode: string;
  /** Vide pour une valeur de portee patient. */
  encounterId: string;
  scope: 'patient' | 'encounter';
  fieldKey: string;
  /** Nom de colonne de la variable quand il differe de la cle (voir `ExportField.columnKey`). */
  columnKey?: string | null;
  /** `initial`, `completion`, `correction`, `import` ou `offline_replay` (contrat E0 §7.2). */
  origin: string;
  capturedBy: string;
  capturedAt: string;
  /** Numero lisible de la revision de definition, pas son uuid. */
  definitionRevision: number | '';
  operationId: string;
}

const PROVENANCE_COLUMNS = [
  'patient_code',
  'encounter_id',
  'variable',
  'origin',
  'captured_by',
  'captured_at',
  'definition_revision',
  'operation_id',
];

export function buildProvenance(entries: readonly ProvenanceEntry[]): ExportTable {
  const rows = [...entries]
    .sort((a, b) =>
      a.patientCode.localeCompare(b.patientCode) ||
      a.encounterId.localeCompare(b.encounterId) ||
      analyticId(a).localeCompare(analyticId(b)) ||
      a.capturedAt.localeCompare(b.capturedAt)
    )
    .map((entry) => ({
      patient_code: entry.patientCode,
      encounter_id: entry.encounterId,
      variable: analyticId(entry),
      origin: entry.origin,
      captured_by: entry.capturedBy,
      captured_at: entry.capturedAt,
      definition_revision: entry.definitionRevision,
      operation_id: entry.operationId,
    }));
  return { columns: [...PROVENANCE_COLUMNS], rows };
}

export interface DictionaryOptions {
  indicatorsByField?: Map<string, IndicatorMeta[]>;
  /**
   * Identifiants analytiques (`columnId`) des champs dont la feuille principale porte les
   * colonnes de provenance du codage assiste. Absent ou vide = dictionnaire d'avant le lot.
   */
  codingFields?: Set<string>;
  omittedFieldKeys?: Set<string>;
  // L49 : le profil Analyse porte un dictionnaire reduit aux proprietes d'interpretation ; le
  // profil `complete` conserve le dictionnaire detaille historique (versions, portee, multiplicite).
  profile?: 'analysis' | 'complete';
  /**
   * L53 : ajoute `block` et `block_label` apres la feuille. Vrai quand une projection est
   * demandee OU qu'au moins une sous-section est presente. Sur une base historique plate SANS
   * projection, ces colonnes restent absentes : la structure de sortie est alors strictement
   * identique a celle d'avant le lot.
   */
  blockColumns?: boolean;
  /**
   * UX-16 : ajoute `common_group` et `common_group_label`. Vrai seulement quand une version
   * exportee declare des rubriques communes ; sinon les colonnes restent absentes et la
   * structure de sortie est strictement identique a celle d'avant le lot.
   */
  commonGroupColumns?: boolean;
  /**
   * E6 : contexte des revisions de definition. Present UNIQUEMENT quand la cohorte melange
   * plusieurs revisions ; sinon le dictionnaire garde exactement les colonnes d avant le lot.
   */
  revisions?: DictionaryRevisions;
  /**
   * L70 : blocs repetables dont la ligne par patient porte une colonne de comptage. A passer
   * UNIQUEMENT en mode patient — en une ligne par occurrence ces colonnes n'existent pas, et
   * le dictionnaire ne doit pas annoncer une colonne absente du fichier. `repeatableBlocksOf`
   * en est la source, sur le meme jeu PROJETE que les colonnes.
   */
  repeatableCountBlocks?: readonly { key: string; label: string }[];
}

/**
 * Ce qu il faut au dictionnaire pour expliquer une variable APRES plusieurs evolutions :
 * depuis quelle revision elle existe, si le formulaire courant la porte encore, et quelle
 * colonne du fichier dit l etat de chaque case.
 */
export interface DictionaryRevisions {
  /** Revision ACTIVE de la base au moment de l export. */
  activeRevision: string;
  /** Lignee des revisions, de l ACTIVE vers la plus ancienne. */
  lineage: readonly string[];
  /** Numero et date d une revision : un uuid ne se lit pas. */
  labels: Readonly<Record<string, { versionNumber: number; at: string }>>;
  /** Colonnes de valeur qui portent une colonne d etat. */
  stateColumns: ReadonlySet<string>;
}

/** Colonnes E6, ajoutees A LA FIN pour ne deplacer aucune colonne existante. */
const REVISION_DICTIONARY_COLUMNS = [
  'in_current_form',
  'introduced_in_revision',
  'introduced_at',
  'encounter_types',
  'state_column',
];

/**
 * Revision la PLUS ANCIENNE de la lignee qui definit la variable : c est celle-la qui repond a
 * « depuis quand cette variable existe-t-elle ». La lignee va de l active vers l ancien, on la
 * parcourt donc a l envers.
 */
function introducedRevision(field: ExportField, revisions: DictionaryRevisions): string | null {
  const defined = new Set(field.templateVersionIds ?? []);
  if (defined.size === 0) return null;
  for (let index = revisions.lineage.length - 1; index >= 0; index -= 1) {
    const candidate = revisions.lineage[index];
    if (defined.has(candidate)) return candidate;
  }
  return [...defined].sort()[0] ?? null;
}

/**
 * Formule(s) d'une colonne, pour le dictionnaire. Une colonne peut traverser des versions
 * dont les formules different : le dictionnaire les cite TOUTES, comme il cite deja toutes
 * les raisons de valeur manquante — sans quoi il decrirait une version et laisserait un
 * resultat inexplique en face d'une fiche plus ancienne.
 */
function formulaLabel(field: ExportField): string {
  const all = Object.values(field.formulaByVersion ?? {});
  if (field.formula) all.push(field.formula);
  return [...new Set(all)].sort().join('; ');
}

// L49 : dans `analysis`, le dictionnaire ne garde que ce qui sert a LIRE le fichier : la
// variable (colonne exacte), son libelle, sa description, sa section et son type, son unite,
// sa formule, ses valeurs autorisees (le cas echeant avec mention `(inactif)`) et les raisons
// de valeur manquante. La portee (`scope`) se lit dans le prefixe de la variable ; les
// versions de gabarit migrent vers la feuille `Métadonnées`.
const ANALYSIS_DICTIONARY_COLUMNS = [
  'column_id',
  'label',
  'description',
  'section',
  'section_label',
  'type',
  'unit',
  'formula',
  'allowed_values',
  'missing_reasons',
];

const DETAILED_DICTIONARY_COLUMNS = [
  'column_id',
  'field_key',
  'label',
  'description',
  'scope',
  'section',
  'section_label',
  'type',
  // L35 : une colonne calculee doit dire COMMENT elle a ete obtenue. Sans cette colonne,
  // le fichier exporte porte un nombre que rien n'explique, et qui n'est nulle part dans
  // les donnees brutes puisqu'il n'est jamais stocke.
  'formula',
  'is_multiple',
  'unit',
  'allowed_values',
  'missing_reasons',
  'template_versions',
];

/** L53 : les deux niveaux se lisent cote a cote — le bloc racine juste apres la feuille. */
const withBlockColumns = (columns: readonly string[]): string[] => {
  const at = columns.indexOf('section_label');
  return [...columns.slice(0, at + 1), 'block', 'block_label', ...columns.slice(at + 1)];
};

/**
 * UX-16 : la rubrique commune se lit APRES le bloc, dans ses propres colonnes. Les ecrire dans
 * `section` la ferait passer pour un bloc clinique aupres de tout consommateur du fichier --
 * exactement la confusion que la specification interdit.
 */
const withCommonGroupColumns = (columns: readonly string[]): string[] => {
  const at = columns.indexOf('block_label');
  const after = at === -1 ? columns.indexOf('section_label') : at;
  return [...columns.slice(0, after + 1), 'common_group', 'common_group_label', ...columns.slice(after + 1)];
};

/** Vrai des qu'une variable commune porte une rubrique : inutile d'ajouter deux colonnes vides. */
export const hasCommonGroupFields = (fields: readonly ExportField[]): boolean =>
  fields.some((f) => f.commonGroup != null);

export function buildDictionary(fields: ExportField[], options?: DictionaryOptions): ExportTable {
  const isAnalysis = options?.profile === 'analysis';
  const base = isAnalysis ? ANALYSIS_DICTIONARY_COLUMNS : DETAILED_DICTIONARY_COLUMNS;
  const blockColumns = options?.blockColumns === true;
  const commonGroupColumns = options?.commonGroupColumns === true;
  const withBlocks = blockColumns ? withBlockColumns(base) : [...base];
  const withCommon = commonGroupColumns ? withCommonGroupColumns(withBlocks) : withBlocks;
  const revisions = options?.revisions;
  const columns = revisions ? [...withCommon, ...REVISION_DICTIONARY_COLUMNS] : withCommon;
  const merged = mergeExportFields(fields);
  // L72d (D12) : le bloc de RATTACHEMENT d'un groupe, lu sur ses variables. Pour un groupe
  // racine c'est lui-meme, comme avant ; pour un groupe enfant, sa racine. Aucune colonne
  // nouvelle : `section` nomme le groupe, `block` la racine.
  const rootOfGroup = new Map<string, { key: string; label: string }>();
  for (const f of merged) {
    const group = repeatableGroupOf(f);
    if (group && f.blockKey != null && !rootOfGroup.has(group.key)) {
      rootOfGroup.set(group.key, { key: f.blockKey, label: f.blockLabel ?? f.blockKey });
    }
  }
  /**
   * L70 : le dictionnaire ENONCE la regle, il ne laisse pas le lecteur la deviner. Sans cette
   * ligne, `nb__lesions` passerait pour une variable saisie, et surtout rien ne dirait que les
   * variables du bloc sont absentes de ce fichier PARCE QU'elles ne s'agregent pas — un
   * lecteur conclurait qu'elles n'ont pas ete renseignees.
   */
  const countRows = (options?.repeatableCountBlocks ?? []).map((block) => ({
    column_id: groupCountColumnId(block.key),
    label: `${block.label} — nombre d'occurrences`,
    description: `Nombre d'occurrences du bloc répétable « ${block.label} » pour ce patient. ` +
      `0 signifie aucune occurrence, jamais une information manquante. Les variables de ce bloc ` +
      `appartiennent à chaque occurrence et ne figurent pas dans ce fichier : elles ne s'agrègent ` +
      `pas sur une ligne par patient. Une ligne par occurrence les restitue toutes, ` +
      `distinguées par la colonne group_section_key.`,
    section: block.key,
    section_label: block.label,
    type: 'computed_group_count',
    unit: '',
    formula: '',
    allowed_values: '',
    missing_reasons: '',
    ...(blockColumns
      ? {
        block: rootOfGroup.get(block.key)?.key ?? block.key,
        block_label: rootOfGroup.get(block.key)?.label ?? block.label,
      }
      : {}),
    ...(commonGroupColumns ? { common_group: '', common_group_label: '' } : {}),
    ...(revisions
      ? { in_current_form: '', introduced_in_revision: '', introduced_at: '', encounter_types: '', state_column: '' }
      : {}),
    ...(isAnalysis ? {} : {
      // Un denombrement n'est pas une variable du gabarit : il n'a ni cle de champ ni version.
      // La portee dit ou la colonne SE LIT — la ligne patient — pas ou vivent les occurrences.
      field_key: '',
      scope: 'patient',
      is_multiple: 'false',
      template_versions: '',
    }),
  }));
  const fieldRows: Record<string, unknown>[] = merged.flatMap((f) => {
    const optionsList = isOptionList(f) ? optionsOf(f) : [];
    const common = {
      description: f.description ?? '',
      // L54 : une variable du TRONC COMMUN n'a pas de section ; la case reste vide, jamais
      // le mot `null`, qui se lirait comme un code de section.
      section: f.section ?? '',
      section_label: f.sectionLabel ?? '',
      ...(blockColumns ? { block: f.blockKey ?? '', block_label: f.blockLabel ?? '' } : {}),
      // UX-16 : la case reste vide pour une variable de bloc. Une rubrique commune ne
      // remplit jamais `section` ni `block` : elle dit ou la variable est MONTREE, pas a
      // quel regroupement clinique elle appartient.
      ...(commonGroupColumns
        ? { common_group: f.commonGroup ?? '', common_group_label: f.commonGroupLabel ?? '' }
        : {}),
      unit: f.unit ?? '',
      allowed_values: isOptionList(f)
        ? optionsList.map((o) => (o.isActive ? o.label : `${o.label} (inactif)`)).join('; ')
        : Array.isArray(f.allowedValues)
        ? f.allowedValues.join('; ')
        : '',
      missing_reasons: (f.missingReasons ?? []).join('; '),
      // E6 : les colonnes de revision decrivent LA VARIABLE ; elles se repetent donc sur ses
      // colonnes derivees (code, nombre, indicatrices), qui parlent de la meme variable.
      ...(revisions
        ? (() => {
          const introduced = introducedRevision(f, revisions);
          const label = introduced ? revisions.labels[introduced] : undefined;
          return {
            // Une variable RETIREE du formulaire courant reste ici, lisible, et cette case
            // dit qu elle ne revient pas en saisie.
            in_current_form: (f.templateVersionIds ?? []).includes(revisions.activeRevision) ? 'true' : 'false',
            introduced_in_revision: label ? String(label.versionNumber) : '',
            introduced_at: label?.at ?? '',
            encounter_types: (f.encounterTypes ?? []).join('; '),
            state_column: '',
          };
        })()
        : {}),
      ...(isAnalysis ? {} : {
        field_key: f.fieldKey,
        scope: f.scope,
        is_multiple: f.isMultiple ? 'true' : 'false',
        template_versions: (f.templateVersionIds ?? []).join('; '),
      }),
      // Les colonnes derivees (code, nombre, indicatrices) ne sont pas calculees par une
      // formule d'utilisateur : la case reste vide chez elles.
      formula: '',
    };
    const valueRow = {
      column_id: columnId(f),
      label: f.label,
      type: f.type,
      ...common,
      formula: formulaLabel(f),
      // Seule la colonne de VALEUR porte un etat : les colonnes derivees se lisent avec elle.
      ...(revisions ? { state_column: revisions.stateColumns.has(columnId(f)) ? stateColumnId(f) : '' } : {}),
    };
    const derivedRows: Record<string, unknown>[] = [];
    if (isMultivalueField(f)) {
      // L47/L49 : en Analyse, le multiselect n'a NI colonne `option_code` NI colonne `nb` :
      // seule l'indicatrice existe, et c'est elle seule que le dictionnaire documente ici.
      const hasCountColumn = !(isAnalysis && f.type === 'multiselect');
      if (hasCountColumn) {
        derivedRows.push({
          ...common,
          column_id: nbColumnId(f),
          label: `${f.label} — nombre`,
          type: 'computed_count',
          formula: '',
        });
      }

      const indicators = options?.indicatorsByField?.get(f.fieldKey) ?? [];
      for (const ind of indicators) {
        derivedRows.push({
          ...common,
          column_id: ind.columnId,
          label: `${f.label} — ${ind.label}`,
          type: 'computed_indicator',
          allowed_values: ind.code,
        });
      }
      if (options?.omittedFieldKeys?.has(f.fieldKey)) {
        derivedRows.push({
          ...common,
          column_id: `has__${columnId(f)}`,
          label: `${f.label} — indicateurs (>100 codes, voir feuille dédiée)`,
          type: 'computed_indicator_omitted',
        });
      }
    }
    if (isOptionList(f)) {
      return [
        valueRow,
        // L49 : en `analysis`, la colonne principale du select/multiselect porte deja le
        // code stable et le libelle vit dans `Modalités` — pas de colonne `option_code__`.
        ...(isAnalysis ? [] : [{
          ...common,
          column_id: optionCodeColumnId(f),
          label: `${f.label} — code`,
          type: `${f.type}_code`,
          allowed_values: optionsList.map((o) => o.key).join('; '),
        }]),
        ...derivedRows,
      ];
    }
    if (f.type !== 'terminology') return [valueRow];
    return [
      valueRow,
      {
        ...common,
        column_id: codeColumnId(f),
        label: `${f.label} — code`,
        type: 'terminology_code',
        allowed_values: '',
      },
      ...(options?.codingFields?.has(columnId(f))
        ? CODING_PARTS.map((part) => ({
          ...common,
          column_id: codingColumnId(f, part),
          label: `${f.label} — ${CODING_LABELS[part]}`,
          type: `terminology_${part}`,
          allowed_values: part === 'status'
            ? 'automatic; suggested; confirmed; manually_modified; unmatched'
            : part === 'method'
            ? 'ai_assisted; lexical'
            : '',
        }))
        : []),
      ...derivedRows,
    ];
  });
  // Les lignes de comptage ferment le dictionnaire : elles ne decrivent pas une variable du
  // gabarit et ne doivent pas s'intercaler dans l'ordre du formulaire.
  return { columns, rows: [...fieldRows, ...countRows] };
}

export interface MetadataInput {
  profile: 'analysis' | 'complete';
  generatedAt: string;
  baseName: string;
  cohortName: string;
  mode: 'encounter' | 'patient';
  selectionRule: string;
  templateVersions: string[];
  rowCount: number;
  excludedPatientCount: number;
  excludedEncounterCount: number;
  /**
   * L53 : projection resolue. Seule une projection `selected` ajoute sa ligne — un export sans
   * projection garde donc exactement la feuille `Métadonnées` d'avant le lot.
   */
  sectionProjection?: SectionProjection | null;
  /** Cles des variables identifiantes ecartees : une colonne absente doit s'expliquer. */
  excludedIdentityFields?: readonly string[];
  /**
   * E6 : revisions de DEFINITION presentes dans le fichier, de l active vers l ancienne, avec
   * leur numero lisible. Absent quand la cohorte n en melange qu une : la feuille reste alors
   * identique a celle d avant le lot.
   */
  definitionRevisions?: { activeVersionNumber: number; versionNumbers: number[] } | null;
}

/**
 * L49 : feuille `Métadonnées` (profil Analyse). Les informations globales quittent le
 * dictionnaire pour rendre le classeur autonome : qui l'a produit, quand, sur quelle base et
 * quelle cohorte, quelles versions de gabarit, combien de lignes, quelles exclusions pile.
 * Le fichier interroge ne s'explique pas seulement par ses colonnes, mais par ce qu'il a laisse
 * de cote — les exclusions restent comptees et motivables.
 */
export function buildMetadata(input: MetadataInput): ExportTable {
  const rows: Record<string, unknown>[] = [];
  const add = (attribute: string, value: unknown) => rows.push({ attribute, value });
  add('export_profile', input.profile);
  add('generated_at', input.generatedAt);
  add('base_name', input.baseName);
  add('cohort_name', input.cohortName);
  add('export_mode', input.mode);
  add('selection_rule', input.selectionRule);
  add('template_versions', input.templateVersions.join('; '));
  add('row_count', input.rowCount);
  add('excluded_patients_incomplete', input.excludedPatientCount);
  add('excluded_encounters_incomplete', input.excludedEncounterCount);
  // L53 : un fichier projete doit dire de quels blocs il vient. La POPULATION, elle, n'a pas
  // bouge : `row_count` ci-dessus reste celui de la cohorte entiere.
  if (input.sectionProjection?.mode === 'selected') {
    add('section_projection_blocks', (input.sectionProjection.blockKeys ?? []).join('; '));
  }
  if (input.excludedIdentityFields?.length) {
    add('excluded_identity_fields', input.excludedIdentityFields.join('; '));
  }
  // E6 : un fichier qui melange plusieurs revisions doit dire LESQUELLES, sinon la colonne
  // d etat renvoie a un contexte que le lecteur n a pas.
  if (input.definitionRevisions) {
    add('active_definition_revision', input.definitionRevisions.activeVersionNumber);
    add('definition_revisions', input.definitionRevisions.versionNumbers.join('; '));
  }
  return { columns: ['attribute', 'value'], rows };
}

const NUMERIC_LITERAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Apostrophe Excel : neutralise une formule, mais preserve les litteraux numeriques signes. */
export function neutralizeSpreadsheetFormula(value: string): string {
  return /^[=+\-@]/.test(value) && !NUMERIC_LITERAL.test(value) ? `'${value}` : value;
}

/** Applique le meme contrat anti-formule aux cellules XLSX qu'aux cellules CSV. */
export function neutralizeExportTable(table: ExportTable): ExportTable {
  return {
    columns: [...table.columns],
    rows: table.rows.map((row) =>
      Object.fromEntries(table.columns.map((column) => {
        const value = row[column];
        return [column, typeof value === 'string' ? neutralizeSpreadsheetFormula(value) : value];
      }))
    ),
  };
}
/**
 * `standard` : virgule, point decimal, sans BOM (logiciels d'analyse). `excel_fr` : ce qu'Excel
 * en francais lit sans assistant d'import : BOM UTF-8 (accents), point-virgule entre les
 * colonnes et virgule decimale pour les nombres.
 */
export type CsvDialect = 'standard' | 'excel_fr';

function csvCell(value: unknown, dialect: CsvDialect): string {
  // Un nombre n'est jamais une formule ; seule sa virgule decimale change pour Excel en francais.
  if (dialect === 'excel_fr' && typeof value === 'number' && Number.isFinite(value)) {
    return String(value).replace('.', ',');
  }
  const s = neutralizeSpreadsheetFormula(value === null || value === undefined ? '' : String(value));
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(table: ExportTable, dialect: CsvDialect = 'standard'): string {
  assertNoIdentity(table.columns);
  const separator = dialect === 'excel_fr' ? ';' : ',';
  const text = [
    table.columns.map((c) => csvCell(c, dialect)).join(separator),
    ...table.rows.map((r) => table.columns.map((c) => csvCell(r[c], dialect)).join(separator)),
  ].join('\n');
  return dialect === 'excel_fr' ? `\uFEFF${text}` : text;
}
