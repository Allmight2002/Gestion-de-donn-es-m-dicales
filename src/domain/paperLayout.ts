// PAP-1 — modele de document et algorithme de placement du formulaire papier vierge.
//
// CE QUE FAIT CE MODULE. Il recoit une version de formulaire (variables, sections, rubriques
// communes, regles) et un profil de presentation, et produit un document A4 en memoire : des
// pages, des titres, des rangees, et dans chaque rangee des cellules placees sur une grille de
// 12 unites. La prevusualisation (PAP-2) rend ce modele ; elle ne recalcule ni l'ordre ni la
// pagination. Spec : docs/spec-formulaire-papier.md, sections 6 a 8.
//
// CE QU'IL NE FAIT PAS. Il ne lit ni patient, ni rencontre, ni brouillon, ni valeur de
// terminologie ; il n'appelle ni Supabase ni le moteur de terminologie ; il ne modifie aucune
// cle, regle, portee ou definition de variable. Il est PUR et DETERMINISTE : memes entrees,
// memes pages et memes positions, au dixieme de millimetre.
//
// LES HAUTEURS SONT DES ESTIMATIONS. Le texte est mesure par une largeur moyenne de caractere,
// pas par le navigateur. Les constantes sont choisies du cote prudent (caractere large) et
// respectent les planchers de lisibilite de PAP-0 : ligne d'ecriture >= 8 mm, case >= 4 mm,
// corps >= 9 pt, consigne >= 8 pt, reponse >= 4 unites sur 12. PAP-2 confronte ce modele au PDF
// Chromium ; c'est ce PDF, pas ce module, qui prouve le nombre de pages imprime.

import type {
  FieldType,
  TemplateCommonLayout,
  TemplateField,
  TemplateSection,
} from '../data/types';
import { fieldOptions } from './fieldOptions';
import { proposalKeysOf, findProposalField } from './proposalField';
import { groupFieldsBySection, repeatableFieldKeys, FALLBACK_SECTION_KEY } from './templateSections';
import { visibilityRulesOf, visibilityTargetFieldKeys } from './templateRules';
import { allowedMissingReasons, applyOp } from './validation';

// ---------------------------------------------------------------------------
// Contrat d'entree
// ---------------------------------------------------------------------------

export type PaperScope = 'patient' | 'encounter' | 'both';
export type PaperDensity = 'compact' | 'comfortable';
export type PaperOrientation = 'auto' | 'portrait' | 'landscape';
export type PaperDescriptions = 'all' | 'non_empty' | 'none';
export type PaperMargin = 8 | 10 | 12 | 15;
export type PaperWidth = 'auto' | 'full' | 'half' | 'third';

/** Reglages generaux (spec §9 `profile`). Absent = valeur par defaut de la spec. */
export interface PaperProfile {
  density: PaperDensity;
  orientation: PaperOrientation;
  marginMm: PaperMargin;
  showDescriptions: PaperDescriptions;
  showRequiredMarkers: boolean;
  /** La portee rencontre commence sur une page neuve : la fiche patient se remplit une fois, la rencontre a chaque visite. */
  encounterOnNewPage: boolean;
}

/** Surcharges temporaires (spec §9 `sections` / `fields`), par cle STABLE, jamais par indice. */
export interface PaperOverrides {
  sections?: Record<string, { breakBefore?: boolean }>;
  fields?: Record<string, { width?: PaperWidth; answerLines?: number | null; breakBefore?: boolean }>;
}

export interface PaperLayoutInput {
  fields: readonly TemplateField[];
  sections?: readonly TemplateSection[] | null;
  rules?: readonly { rule: unknown }[] | null;
  commonLayout?: TemplateCommonLayout | null;
  scope: PaperScope;
  /** Type de rencontre imprime. Null = tous les types : chaque variable reservee porte sa condition. */
  encounterType?: string | null;
  /**
   * Scenario papier (spec §6.2) : valeurs FIXEES localement pour resoudre certaines conditions.
   * Absent = mode generique, ou aucune variable n'est retiree. Jamais enregistre.
   */
  scenario?: Readonly<Record<string, unknown>> | null;
  profile?: Partial<PaperProfile>;
  overrides?: PaperOverrides | null;
  /**
   * PAP-5 : nombre d'occurrences vierges imprimees par bloc repetable, par cle de section.
   * Absent = 1. Borne a 1..MAX_PAPER_OCCURRENCES. Reglage temporaire, jamais enregistre (PAP-3
   * ecarte) ; il ne cree aucune cle et ne dit rien du nombre d'occurrences d'un patient.
   */
  occurrences?: Readonly<Record<string, number>> | null;
  /** Libelles traduits par l'appelant ; les valeurs par defaut ne servent qu'a estimer les largeurs. */
  labels?: {
    yes?: string;
    no?: string;
    missingReason?: (code: string) => string;
    /**
     * Unite AFFICHEE d'une variable (ex. unite de formule temporelle `days` -> « jours »). Ne
     * change pas l'unite stockee ; absent = unite telle qu'enregistree.
     */
    unit?: (field: TemplateField) => string | null;
    /** Mention ajoutee au libelle d'une liste a choix multiples. Vide = aucune mention. */
    multipleHint?: string;
    /** Debut de la ligne des raisons de valeur manquante (« Si non renseigné : »). */
    reasonsPrefix?: string;
    /** Phrase de condition d'une question ou d'un bloc, a partir des clauses de ses regles. */
    condition?: (clauses: readonly PaperConditionClause[], target: 'field' | 'block') => string;
    /** Mention d'une question reservee a certains types de rencontre. */
    ifEncounterType?: string;
  };
}

/**
 * Une regle d'affichage encore indeterminee sur le papier vierge, en clair : la question
 * pilote, l'operateur et les valeurs avec leur LIBELLE (jamais le code technique).
 */
export interface PaperConditionClause {
  fieldKey: string;
  label: string;
  operator: string;
  values: string[];
}

// ---------------------------------------------------------------------------
// Contrat de sortie
// ---------------------------------------------------------------------------

/** Presentation manuscrite retenue pour une variable (spec §7.2). */
export type PaperPresentation =
  | 'short_entry' // nombre, date, heure : zone courte calibree, unite attachee
  | 'yes_no' // booleen : deux cases Oui / Non, jamais une case seule
  | 'choices' // liste : chaque option active imprimee avec sa case
  | 'terminology' // ligne « Code : ____  Libelle : ____ »
  | 'writing_lines' // texte : lignes d'ecriture
  | 'calculated'; // formule : resultat identifie comme calcule, sans zone de saisie

/** Pourquoi un element reste imprime avec une mention de condition (spec §6.2). */
export type PaperCondition = 'rule' | 'block_rule' | 'encounter_type';

export interface PaperCell {
  fieldKey: string;
  label: string;
  type: FieldType;
  presentation: PaperPresentation;
  /** Largeur en unites de la grille (4, 6 ou 12). */
  span: number;
  /** Premiere unite occupee (0 a 11). */
  startUnit: number;
  heightMm: number;
  required: boolean;
  unit: string | null;
  description: string | null;
  /** Options ACTIVES, dans leur ordre, avec leur libelle. */
  options: { valueKey: string; label: string }[];
  /** Colonnes de la grille de cases des options. */
  optionColumns: number;
  /**
   * Disposition des cases : `flow` = toutes sur une ligne, a la suite ; `rows` = grille lue
   * ligne par ligne ; `columns` = grille lue colonne par colonne (longues listes).
   */
  optionFlow: 'flow' | 'rows' | 'columns';
  /** Lignes de texte de chaque rangee de la grille (un libelle long se replie, jamais tronque). */
  optionRowLines: number[];
  /** Liste a choix multiples (cases carrees) ; sinon une seule reponse (cases rondes). */
  multiple: boolean;
  /** Le controle court tient sur la ligne du libelle (PAP-2 : le rendu suit le modele, il ne re-mesure pas). */
  inline: boolean;
  /** Colonnes de la grille des raisons de valeur manquante (historique : la ligne est desormais continue). */
  reasonColumns: number;
  /** Lignes occupees par la ligne « Si non renseigné : » des raisons de valeur manquante. */
  reasonLines: number;
  /** Mention de condition en clair (question pilote et reponses), ou null. */
  conditionNote: string | null;
  /** Lignes de la mention de condition. */
  conditionLines: number;
  /**
   * Espace ajoute avant le controle pour l'aligner sur celui des autres questions de la
   * rangee (libelles, consignes ou mentions de hauteurs differentes). 0 le plus souvent.
   */
  alignMm: number;
  /** Raisons de valeur manquante proposees pour cette variable, en codes. */
  missingReasons: string[];
  /** Lignes d'ecriture manuscrite (texte et terminologie). */
  answerLines: number;
  conditions: PaperCondition[];
  /** Champ « valeur proposee » imprime juste apres sa source. */
  companionOf: string | null;
  /** Morceau d'une grande zone de texte : 1 pour le premier, 2 pour la suite, etc. Null si entiere. */
  part: number | null;
  /** PAP-5 : rang de l'occurrence (1, 2, ...) quand la variable appartient a un bloc repetable. */
  occurrence: number | null;
}

/** `occurrence` : titre d'une occurrence vierge d'un bloc repetable (PAP-5). */
export type PaperHeadingLevel = 'scope' | 'block' | 'subsection' | 'common' | 'fallback' | 'occurrence';

export interface PaperHeading {
  kind: 'heading';
  level: PaperHeadingLevel;
  /** Cle de section, de rubrique commune ou de portee. */
  key: string;
  /** Libelle stocke ; null pour le tronc commun, la zone de secours et les portees (traduits par l'appelant). */
  label: string | null;
  repeatable: boolean;
  conditional: boolean;
  /** Mention de condition du bloc en clair, ou null (titre non conditionnel). */
  conditionNote: string | null;
  /** Lignes de cette mention. */
  conditionLines: number;
  /** PAP-5 : rang de l'occurrence pour un titre `occurrence`, sinon null. */
  occurrence: number | null;
  /** PAP-5 : occurrences imprimees, sur le titre d'un bloc repetable et sur ses titres d'occurrence. */
  occurrenceCount: number | null;
  /** PAP-5 : titre d'occurrence repete en haut d'une page parce que l'occurrence y continue. */
  continued: boolean;
  topMm: number;
  heightMm: number;
}

export interface PaperRow {
  kind: 'row';
  sectionKey: string;
  /** PAP-5 : rang de l'occurrence quand la rangee appartient a un bloc repetable. */
  occurrence: number | null;
  cells: PaperCell[];
  topMm: number;
  heightMm: number;
}

export type PaperItem = PaperHeading | PaperRow;

export interface PaperPage {
  number: number;
  items: PaperItem[];
  /** Hauteur occupee dans la zone utile. */
  usedMm: number;
}

export interface PaperGeometry {
  orientation: 'portrait' | 'landscape';
  widthMm: number;
  heightMm: number;
  marginMm: number;
  headerMm: number;
  footerMm: number;
  contentWidthMm: number;
  contentHeightMm: number;
  unitMm: number;
}

export type PaperWarning =
  | { code: 'oversized'; fieldKey: string }
  | { code: 'width_adjusted'; fieldKey: string; requested: PaperWidth; span: number }
  | { code: 'answer_lines_clamped'; fieldKey: string; requested: number; used: number }
  | { code: 'occurrences_clamped'; sectionKey: string; requested: number; used: number };

/** PAP-5 : un bloc repetable imprime, et le nombre d'occurrences vierges retenu. */
export interface PaperRepeatableGroup {
  sectionKey: string;
  label: string | null;
  occurrences: number;
}

export interface PaperDocument {
  profile: PaperProfile;
  geometry: PaperGeometry;
  pages: PaperPage[];
  /** Cles de variables dans l'ordre d'impression, chacune une seule fois. */
  fieldKeys: string[];
  /** PAP-5 : blocs repetables presents dans le contenu imprime, dans l'ordre d'impression. */
  repeatableGroups: PaperRepeatableGroup[];
  warnings: PaperWarning[];
}

// ---------------------------------------------------------------------------
// Constantes typographiques (mm). Voir l'en-tete : estimations prudentes.
// ---------------------------------------------------------------------------

export const DEFAULT_PAPER_PROFILE: PaperProfile = {
  density: 'compact',
  orientation: 'auto',
  marginMm: 10,
  showDescriptions: 'non_empty',
  showRequiredMarkers: true,
  encounterOnNewPage: true,
};

const A4 = { short: 210, long: 297 };
const HEADER_MM = 9;
const FOOTER_MM = 5;
const GUTTER_MM = 2;
const GRID_UNITS = 12;

/** Question a 9,5 pt : hauteur de ligne et largeur moyenne d'un caractere. */
const LABEL_LINE_MM = 4.6;
const LABEL_CHAR_MM = 1.75;
/** Consigne et mentions a 8 pt. */
const NOTE_LINE_MM = 3.9;
const NOTE_CHAR_MM = 1.45;
/** Case a cocher de 4 mm, espace de coche et marge apres le libelle. */
const BOX_MM = 4;
const BOX_GAP_MM = 1.5;
const OPTION_TRAIL_MM = 3;
const CELL_PADDING_MM = 1;
/** Au-dela, une consigne est « longue » : elle ne partage pas sa ligne (spec §7.3, §7.4). */
const LONG_DESCRIPTION_CHARS = 90;
const MAX_ANSWER_LINES = 12;
/** PAP-5 : borne du nombre d'occurrences vierges par bloc repetable. */
export const MAX_PAPER_OCCURRENCES = 10;
/** Une grande zone de texte se fractionne entre deux lignes d'ecriture (spec §8.1). */
const SPLITTABLE_MIN_LINES = 4;
const SPLIT_MIN_LINES_PER_PART = 2;

export interface DensityMetrics {
  writingLineMm: number;
  checkRowMm: number;
  rowGapMm: number;
  blockGapMm: number;
  subsectionGapMm: number;
  blockHeadingMm: number;
  subsectionHeadingMm: number;
  scopeHeadingMm: number;
  defaultTextLines: number;
  /** Plus petite largeur, en unites, d'un controle court. */
  shortMinSpan: number;
}

const METRICS: Record<PaperDensity, DensityMetrics> = {
  compact: {
    writingLineMm: 8, checkRowMm: 5, rowGapMm: 1.5, blockGapMm: 3, subsectionGapMm: 2,
    blockHeadingMm: 7, subsectionHeadingMm: 5.5, scopeHeadingMm: 8, defaultTextLines: 1, shortMinSpan: 4,
  },
  comfortable: {
    writingLineMm: 10, checkRowMm: 6.5, rowGapMm: 3, blockGapMm: 5, subsectionGapMm: 3.5,
    blockHeadingMm: 8.5, subsectionHeadingMm: 6.5, scopeHeadingMm: 9, defaultTextLines: 2, shortMinSpan: 6,
  },
};

const round = (value: number) => Math.round(value * 10) / 10;

/**
 * Dates et heures en cases a chiffres (« jj / mm / aaaa », « hh : mm ») : un chiffre par case,
 * l'ordre jour-mois est imprime dans les cases. Largeur d'une case et d'un separateur.
 */
const COMB_CELL_MM = 4.2;
const COMB_SEP_MM = 2.4;
const COMB_GAP_MM = 3;
const combWidth = (cells: number, separators: number) => round(cells * COMB_CELL_MM + separators * COMB_SEP_MM);
const DATE_COMB_MM = combWidth(8, 2);
const TIME_COMB_MM = combWidth(4, 1);

/** Largeur minimale de la zone d'ecriture d'un controle court, hors unite. */
const SHORT_CONTROL_MM: Partial<Record<FieldType, number>> = {
  number: 24, integer: 20, date: DATE_COMB_MM, datetime: round(DATE_COMB_MM + COMB_GAP_MM + TIME_COMB_MM), time: TIME_COMB_MM,
};
const CALCULATED_CONTROL_MM = 36;
/** Espace entre deux cases d'une ligne continue (options courtes, raisons de valeur manquante). */
const FLOW_GAP_MM = 4;
/** Espace entre deux colonnes de cases (doit egaler `column-gap` du rendu). */
const COLUMN_GAP_MM = 2;
/** Un libelle d'option ne se replie pas sur plus de lignes que cela. */
const MAX_OPTION_LINES = 3;


/**
 * Mesures typographiques et cotes de densite exposees au rendu (PAP-2). Le rendu imprime
 * EXACTEMENT les hauteurs du modele : il lit ces valeurs au lieu d'en inventer d'autres,
 * sinon le nombre de pages affiche et celui du PDF divergeraient.
 */
export const PAPER_TYPOGRAPHY = {
  labelPt: 9.5,
  labelLineMm: LABEL_LINE_MM,
  notePt: 8,
  noteLineMm: NOTE_LINE_MM,
  boxMm: BOX_MM,
  boxGapMm: BOX_GAP_MM,
  cellPaddingMm: CELL_PADDING_MM,
  gutterMm: GUTTER_MM,
  shortControlMm: SHORT_CONTROL_MM,
  calculatedControlMm: CALCULATED_CONTROL_MM,
  combCellMm: COMB_CELL_MM,
  combSepMm: COMB_SEP_MM,
  combGapMm: COMB_GAP_MM,
  flowGapMm: FLOW_GAP_MM,
  columnGapMm: COLUMN_GAP_MM,
} as const;

export function paperDensityMetrics(density: PaperDensity): Readonly<DensityMetrics> {
  return METRICS[density];
}

// ---------------------------------------------------------------------------
// Geometrie
// ---------------------------------------------------------------------------

export function paperGeometry(profile: PaperProfile): PaperGeometry {
  // « Automatique » imprime en portrait : un formulaire se remplit a la main, et aucune
  // presentation de la v1 n'exige plus que la largeur utile du portrait.
  const orientation = profile.orientation === 'landscape' ? 'landscape' : 'portrait';
  const widthMm = orientation === 'portrait' ? A4.short : A4.long;
  const heightMm = orientation === 'portrait' ? A4.long : A4.short;
  const contentWidthMm = widthMm - 2 * profile.marginMm;
  return {
    orientation,
    widthMm,
    heightMm,
    marginMm: profile.marginMm,
    headerMm: HEADER_MM,
    footerMm: FOOTER_MM,
    contentWidthMm,
    contentHeightMm: heightMm - 2 * profile.marginMm - HEADER_MM - FOOTER_MM,
    unitMm: contentWidthMm / GRID_UNITS,
  };
}

const textLines = (chars: number, widthMm: number, charMm: number) =>
  chars <= 0 ? 0 : Math.max(1, Math.ceil((chars * charMm) / Math.max(widthMm, charMm)));

// ---------------------------------------------------------------------------
// Conditions (spec §6.2)
// ---------------------------------------------------------------------------

interface ConditionState {
  /** Variables retirees par une condition ENTIEREMENT resolue par le scenario. */
  removed: Set<string>;
  /** Variables cibles d'une regle d'affichage non resolue (mention sur la question). */
  fieldRule: Set<string>;
  /** Sections racines cibles d'une regle d'affichage non resolue (mention sur le titre). */
  sectionRule: Set<string>;
  /** Variables appartenant a ces sections. */
  inSectionRule: Set<string>;
  /** Clauses en clair des regles non resolues, par variable cible. */
  fieldClauses: Map<string, PaperConditionClause[]>;
  /** Clauses en clair des regles non resolues, par section cible. */
  sectionClauses: Map<string, PaperConditionClause[]>;
}

/** Libelle imprimable d'une valeur de regle : libelle d'option, Oui/Non, sinon la valeur. */
function clauseOf(
  rule: { if: { field: string; operator: string; value: unknown } },
  fieldByKey: ReadonlyMap<string, TemplateField>,
  yes: string,
  no: string,
): PaperConditionClause {
  const driver = fieldByKey.get(rule.if.field);
  const raw = Array.isArray(rule.if.value) ? rule.if.value : [rule.if.value];
  const options = driver ? fieldOptions(driver) : [];
  const values = raw
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map((value) => {
      if (driver?.type === 'boolean') {
        if (value === true || value === 'true') return yes;
        if (value === false || value === 'false') return no;
      }
      return options.find((option) => option.valueKey === String(value))?.label ?? String(value);
    });
  return { fieldKey: rule.if.field, label: driver?.label ?? rule.if.field, operator: rule.if.operator, values };
}

const OPERATOR_SIGNS: Record<string, string> = {
  not_equals: '≠', greater_than: '>', greater_or_equal: '≥', less_than: '<', less_or_equal: '≤',
};

/**
 * Phrase de condition par defaut (francais). L'ecran passe sa propre phrase traduite ; celle-ci
 * sert aux appels sans traduction et aux estimations de largeur.
 */
export function defaultPaperConditionText(clauses: readonly PaperConditionClause[], target: 'field' | 'block'): string {
  const parts = clauses.map((clause) => {
    const sign = OPERATOR_SIGNS[clause.operator];
    const values = clause.values.join(' ou ');
    if (values === '') return `« ${clause.label} » renseigné`;
    return sign ? `« ${clause.label} » ${sign} ${values}` : `« ${clause.label} » : ${values}`;
  });
  return `${target === 'block' ? 'Bloc à remplir si' : 'Si'} ${parts.join(' et ')}`;
}

function resolveConditions(input: PaperLayoutInput): ConditionState {
  const fields = input.fields;
  const sections = input.sections ?? null;
  const scenario = input.scenario ?? null;
  const visibility = visibilityRulesOf((input.rules ?? []).map((entry) => entry.rule));
  const state: ConditionState = {
    removed: new Set(), fieldRule: new Set(), sectionRule: new Set(), inSectionRule: new Set(),
    fieldClauses: new Map(), sectionClauses: new Map(),
  };
  const fieldByKey = new Map(fields.map((field) => [field.fieldKey, field]));
  const yes = input.labels?.yes ?? 'Oui';
  const no = input.labels?.no ?? 'Non';
  const addClause = (map: Map<string, PaperConditionClause[]>, key: string, rule: (typeof visibility)[number]) => {
    const list = map.get(key) ?? [];
    list.push(clauseOf(rule, fieldByKey, yes, no));
    map.set(key, list);
  };
  const known = (key: string) => scenario !== null && Object.prototype.hasOwnProperty.call(scenario, key)
    && scenario[key] !== undefined && scenario[key] !== null && scenario[key] !== '';

  // Point fixe borne par le nombre de regles, comme `hiddenFieldKeys` : une variable pilote
  // retiree par le scenario retire a son tour ce qu'elle commande.
  for (let pass = 0; pass <= visibility.length; pass += 1) {
    let changed = false;
    for (const rule of visibility) {
      const driver = rule.if.field;
      const resolvedHidden = state.removed.has(driver)
        || (known(driver) && !applyOp(rule.if.operator, scenario?.[driver], rule.if.value));
      if (!resolvedHidden) continue;
      for (const target of visibilityTargetFieldKeys(rule, fields, sections)) {
        if (!state.removed.has(target)) {
          state.removed.add(target);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  for (const rule of visibility) {
    const driver = rule.if.field;
    if (state.removed.has(driver) || known(driver)) continue; // resolue : retiree ou affichee sans mention
    if ('field' in rule.then) {
      state.fieldRule.add(rule.then.field);
      addClause(state.fieldClauses, rule.then.field, rule);
    } else {
      state.sectionRule.add(rule.then.section);
      addClause(state.sectionClauses, rule.then.section, rule);
      for (const key of visibilityTargetFieldKeys(rule, fields, sections)) state.inSectionRule.add(key);
    }
  }
  return state;
}

// ---------------------------------------------------------------------------
// Cellules : presentation, largeur, hauteur (spec §7)
// ---------------------------------------------------------------------------

interface DraftCell {
  cell: PaperCell;
  /** Largeur la plus petite acceptee, en unites. */
  minSpan: number;
  /** Peut partager sa ligne avec un autre champ compatible (spec §7.4). */
  shareable: boolean;
  breakBefore: boolean;
}

function presentationOf(field: TemplateField): PaperPresentation {
  if (typeof field.formula === 'string' && field.formula.trim() !== '') return 'calculated';
  const type: FieldType = field.type;
  switch (type) {
    case 'number':
    case 'integer':
    case 'date':
    case 'datetime':
    case 'time':
      return 'short_entry';
    case 'boolean':
      return 'yes_no';
    case 'select':
    case 'multiselect':
      return 'choices';
    case 'terminology':
      return 'terminology';
    case 'text':
      return 'writing_lines';
    default: {
      // Un type inconnu d'un client ancien reste imprime avec une zone d'ecriture : jamais vide.
      const exhaustive: never = type;
      void exhaustive;
      return 'writing_lines';
    }
  }
}

interface OptionLayout {
  flow: PaperCell['optionFlow'];
  columns: number;
  rowLines: number[];
  heightMm: number;
  maxLines: number;
}

const optionItemMm = (label: string, charMm = LABEL_CHAR_MM) => BOX_MM + BOX_GAP_MM + label.length * charMm;

/** Hauteur d'une rangee de cases dont le plus long libelle tient sur `lines` lignes. */
const optionRowMm = (lines: number, rowMm: number) => rowMm + Math.max(0, lines - 1) * LABEL_LINE_MM;

/**
 * Disposition des cases d'une liste. Des options courtes qui tiennent sur une ligne se suivent
 * (« ○ Oui  ○ Non ») au lieu d'etre etalees sur toute la largeur. Sinon, grille aux colonnes
 * equilibrees, lue ligne par ligne sur deux rangees au plus et colonne par colonne au-dela.
 * Une liste dont un libelle depasse la demi-largeur passe sur deux colonnes, libelles replies,
 * quand c'est plus court qu'une colonne unique.
 */
function optionLayout(labels: readonly string[], widthMm: number, rowMm: number): OptionLayout {
  const count = labels.length;
  if (count === 0) return { flow: 'flow', columns: 0, rowLines: [], heightMm: 0, maxLines: 0 };
  const widths = labels.map((label) => optionItemMm(label));
  const flowWidth = widths.reduce((sum, width) => sum + width, 0) + FLOW_GAP_MM * (count - 1);
  if (flowWidth <= widthMm) return { flow: 'flow', columns: count, rowLines: [1], heightMm: rowMm, maxLines: 1 };

  const columnWidth = (columns: number) => (widthMm - (columns - 1) * COLUMN_GAP_MM) / columns;
  const widest = Math.max(...widths) + OPTION_TRAIL_MM;
  let noWrap = 1;
  for (let columns = count; columns >= 1; columns -= 1) {
    if (columnWidth(columns) >= widest) {
      noWrap = columns;
      break;
    }
  }
  const grid = (wanted: number): OptionLayout => {
    const rows = Math.ceil(count / Math.max(1, wanted));
    const columns = Math.ceil(count / rows);
    const flow: PaperCell['optionFlow'] = rows >= 3 ? 'columns' : 'rows';
    const textWidth = columnWidth(columns) - BOX_MM - BOX_GAP_MM;
    const lines = labels.map((label) => textLines(label.length, textWidth, LABEL_CHAR_MM));
    const rowLines = Array.from({ length: rows }, (_, row) => Math.max(1, ...lines.filter((_, index) => (
      flow === 'columns' ? index % rows === row : Math.floor(index / columns) === row
    ))));
    return {
      flow,
      columns,
      rowLines,
      heightMm: round(rowLines.reduce((sum, lineCount) => sum + optionRowMm(lineCount, rowMm), 0)),
      maxLines: Math.max(...lines),
    };
  };
  const best = grid(noWrap);
  if (noWrap === 1 && count >= 2) {
    const two = grid(2);
    if (two.maxLines <= MAX_OPTION_LINES && two.heightMm < best.heightMm) return two;
  }
  return best;
}

/** Lignes d'une suite de cases a petit texte (raisons de valeur manquante), prefixe compris. */
function flowLines(prefix: string, labels: readonly string[], widthMm: number): number {
  if (labels.length === 0) return 0;
  const items = [prefix.length * NOTE_CHAR_MM, ...labels.map((label) => optionItemMm(label, NOTE_CHAR_MM))];
  let lines = 1;
  let used = 0;
  for (const width of items) {
    const next = used === 0 ? width : used + FLOW_GAP_MM + width;
    if (next > widthMm && used > 0) {
      lines += 1;
      used = width;
    } else {
      used = next;
    }
  }
  return lines;
}

interface CellContext {
  metrics: DensityMetrics;
  profile: PaperProfile;
  geometry: PaperGeometry;
  conditions: ConditionState;
  encounterType: string | null;
  labels: Required<NonNullable<PaperLayoutInput['labels']>>;
  overrides: PaperOverrides;
  warnings: PaperWarning[];
}

interface Measured {
  heightMm: number;
  /** Libelle, consigne et mention, au-dessus d'un controle place sous le libelle. */
  headMm: number;
  optionColumns: number;
  optionFlow: PaperCell['optionFlow'];
  optionRowLines: number[];
  inline: boolean;
  reasonColumns: number;
  reasonLines: number;
  conditionLines: number;
  fits: boolean;
}

/** Caracteres equivalents (au corps du libelle) de la mention « plusieurs reponses ». */
const hintChars = (cell: PaperCell, ctx: CellContext) => (
  cell.multiple && ctx.labels.multipleHint ? Math.ceil((ctx.labels.multipleHint.length + 1) * NOTE_CHAR_MM / LABEL_CHAR_MM) : 0
);

/**
 * Hauteur d'une cellule de `span` unites, et disposition de ses cases. `stacked` force le
 * controle sous le libelle : une rangee ou une question ne tient pas sur une ligne aligne
 * toutes ses questions de la meme facon.
 */
function measure(cell: PaperCell, span: number, ctx: CellContext, stacked = false): Measured {
  const { metrics, profile, geometry } = ctx;
  const widthMm = span * geometry.unitMm - GUTTER_MM;
  const marker = cell.required && profile.showRequiredMarkers ? 2 : 0;
  const labelChars = cell.label.length + marker + (cell.part !== null && cell.part > 1 ? 8 : 0) + hintChars(cell, ctx);
  const labelLines = textLines(labelChars, widthMm, LABEL_CHAR_MM);
  const labelMm = labelLines * LABEL_LINE_MM;
  const descriptionMm = cell.description ? textLines(cell.description.length, widthMm, NOTE_CHAR_MM) * NOTE_LINE_MM : 0;
  const conditionLines = cell.conditionNote ? textLines(cell.conditionNote.length, widthMm, NOTE_CHAR_MM) : 0;
  const conditionMm = conditionLines * NOTE_LINE_MM;
  const unitMm = cell.unit ? (cell.unit.length + 1) * LABEL_CHAR_MM : 0;
  const reasonLabels = cell.missingReasons.map(ctx.labels.missingReason);
  const reasonLines = flowLines(ctx.labels.reasonsPrefix, reasonLabels, widthMm);
  const reasonsMm = reasonLines * metrics.checkRowMm;

  let controlMm = 0;
  let optionColumns = 0;
  let optionFlow: PaperCell['optionFlow'] = 'flow';
  let optionRowLines: number[] = [];
  let inlineWidthMm: number | null = null;
  let fits = labelLines <= 2;
  switch (cell.presentation) {
    case 'short_entry':
      inlineWidthMm = (SHORT_CONTROL_MM[cell.type] ?? SHORT_CONTROL_MM.number ?? 24) + unitMm;
      controlMm = metrics.writingLineMm;
      fits = fits && inlineWidthMm <= widthMm;
      break;
    case 'calculated':
      inlineWidthMm = CALCULATED_CONTROL_MM + unitMm;
      controlMm = metrics.checkRowMm;
      fits = fits && inlineWidthMm <= widthMm;
      break;
    case 'yes_no':
    case 'choices': {
      const labels = cell.presentation === 'yes_no' ? [ctx.labels.yes, ctx.labels.no] : cell.options.map((option) => option.label);
      const layout = optionLayout(labels, widthMm, metrics.checkRowMm);
      controlMm = layout.heightMm;
      optionColumns = layout.columns;
      optionFlow = layout.flow;
      optionRowLines = layout.rowLines;
      if (cell.presentation === 'yes_no') {
        inlineWidthMm = labels.reduce((sum, label) => sum + optionItemMm(label), 0) + FLOW_GAP_MM * (labels.length - 1);
      } else {
        // Une liste ne se met en demi ou tiers de ligne que si ses libelles y tiennent sans se
        // replier ; sinon elle prend une ligne plus large.
        fits = fits && layout.rowLines.length <= 2 && layout.maxLines <= 1;
      }
      break;
    }
    case 'terminology':
    case 'writing_lines':
      controlMm = cell.answerLines * metrics.writingLineMm;
      break;
  }

  // Un controle court tient sur la meme ligne que son libelle quand la place le permet.
  const inline = !stacked && inlineWidthMm !== null && labelLines === 1
    && labelChars * LABEL_CHAR_MM + GUTTER_MM + inlineWidthMm <= widthMm;
  if (inline && cell.presentation === 'yes_no') {
    optionFlow = 'flow';
    optionColumns = 2;
    optionRowLines = [1];
    controlMm = metrics.checkRowMm;
  }
  const bodyMm = inline ? Math.max(LABEL_LINE_MM, controlMm) : labelMm + controlMm;
  return {
    heightMm: round(bodyMm + descriptionMm + conditionMm + reasonsMm + 2 * CELL_PADDING_MM + (inline ? 0 : cell.alignMm)),
    headMm: round(labelMm + descriptionMm + conditionMm),
    optionColumns,
    optionFlow,
    optionRowLines,
    inline,
    reasonColumns: reasonLabels.length,
    reasonLines,
    conditionLines,
    fits,
  };
}

/** Recopie une mesure dans la cellule. */
function applyMeasure(cell: PaperCell, measured: Measured): PaperCell {
  cell.heightMm = measured.heightMm;
  cell.optionColumns = measured.optionColumns;
  cell.optionFlow = measured.optionFlow;
  cell.optionRowLines = measured.optionRowLines;
  cell.inline = measured.inline;
  cell.reasonColumns = measured.reasonColumns;
  cell.reasonLines = measured.reasonLines;
  cell.conditionLines = measured.conditionLines;
  return cell;
}

function draftCell(field: TemplateField, companionOf: string | null, ctx: CellContext): DraftCell {
  const { metrics, profile, conditions, overrides, warnings } = ctx;
  const override = overrides.fields?.[field.fieldKey] ?? {};
  const presentation = presentationOf(field);
  const description = typeof field.description === 'string' && field.description.trim() !== ''
    && profile.showDescriptions !== 'none'
    ? field.description.trim()
    : null;

  const cellConditions: PaperCondition[] = [];
  if (conditions.fieldRule.has(field.fieldKey)) cellConditions.push('rule');
  if (conditions.inSectionRule.has(field.fieldKey)) cellConditions.push('block_rule');
  if (field.scope === 'encounter' && ctx.encounterType === null
    && Array.isArray(field.encounterTypes) && field.encounterTypes.length > 0) cellConditions.push('encounter_type');

  let answerLines = 0;
  if (presentation === 'writing_lines') {
    const requested = override.answerLines;
    if (typeof requested === 'number' && Number.isFinite(requested)) {
      answerLines = Math.min(MAX_ANSWER_LINES, Math.max(0, Math.round(requested)));
      if (answerLines !== requested) warnings.push({ code: 'answer_lines_clamped', fieldKey: field.fieldKey, requested, used: answerLines });
    } else {
      answerLines = metrics.defaultTextLines;
    }
  } else if (presentation === 'terminology') {
    answerLines = (field.isMultiple ? 2 : 1) + (profile.density === 'comfortable' ? 1 : 0);
  }

  // Mention de condition EN CLAIR : la question pilote et les reponses qui ouvrent celle-ci.
  const notes: string[] = [];
  const clauses = conditions.fieldClauses.get(field.fieldKey) ?? [];
  if (clauses.length > 0) notes.push(ctx.labels.condition(clauses, 'field'));
  if (cellConditions.includes('encounter_type')) notes.push(ctx.labels.ifEncounterType);
  const displayedUnit = ctx.labels.unit(field);

  const cell: PaperCell = {
    fieldKey: field.fieldKey,
    label: field.label,
    type: field.type,
    presentation,
    span: GRID_UNITS,
    startUnit: 0,
    heightMm: 0,
    required: field.required,
    unit: typeof displayedUnit === 'string' && displayedUnit.trim() !== '' ? displayedUnit : null,
    description,
    options: presentation === 'choices'
      ? fieldOptions(field).filter((option) => option.isActive).map(({ valueKey, label }) => ({ valueKey, label }))
      : [],
    optionColumns: 0,
    optionFlow: 'flow',
    optionRowLines: [],
    multiple: presentation === 'choices' && field.type === 'multiselect',
    inline: false,
    reasonColumns: 0,
    reasonLines: 0,
    conditionNote: notes.length > 0 ? notes.join(' ; ') : null,
    conditionLines: 0,
    alignMm: 0,
    missingReasons: allowedMissingReasons(field),
    answerLines,
    conditions: cellConditions,
    companionOf,
    part: null,
    occurrence: null,
  };

  // Largeur minimale par type (spec §7.2), puis plus petite largeur ou le contenu tient.
  const longDescription = (description?.length ?? 0) > LONG_DESCRIPTION_CHARS;
  let minSpan: number;
  switch (presentation) {
    case 'short_entry':
    case 'calculated':
    case 'yes_no':
      minSpan = metrics.shortMinSpan;
      break;
    case 'choices':
      minSpan = 6;
      break;
    case 'writing_lines':
      minSpan = answerLines <= 1 && profile.density === 'compact' ? 6 : GRID_UNITS;
      break;
    case 'terminology':
      minSpan = GRID_UNITS;
      break;
  }
  if (cell.missingReasons.length > 0) minSpan = Math.max(minSpan, 6);
  if (longDescription || companionOf !== null) minSpan = GRID_UNITS;

  const naturalSpan = [4, 6, GRID_UNITS].find((span) => span >= minSpan && measure(cell, span, ctx).fits) ?? GRID_UNITS;
  let span = naturalSpan;
  const requested = override.width ?? 'auto';
  if (requested === 'full') span = GRID_UNITS;
  else if (requested === 'half') span = 6;
  else if (requested === 'third') {
    // Spec §7.1 : un tiers est ramene a une demi-largeur quand le contenu n'y tient pas.
    span = minSpan <= 4 && measure(cell, 4, ctx).fits ? 4 : 6;
    if (span !== 4) warnings.push({ code: 'width_adjusted', fieldKey: field.fieldKey, requested, span });
  }

  const measured = measure(cell, span, ctx);
  cell.span = span;
  applyMeasure(cell, measured);

  const choiceRows = presentation === 'choices' ? measured.optionRowLines.length : 0;
  return {
    cell,
    minSpan,
    shareable: span < GRID_UNITS && !longDescription && choiceRows <= 2 && requested !== 'full',
    breakBefore: override.breakBefore === true,
  };
}

// ---------------------------------------------------------------------------
// Flux : titres et rangees, avant pagination
// ---------------------------------------------------------------------------

interface FlowHeading {
  kind: 'heading';
  heading: Omit<PaperHeading, 'topMm'>;
  gapMm: number;
  breakBefore: boolean;
}
interface FlowRow {
  kind: 'row';
  sectionKey: string;
  occurrence: number | null;
  /** PAP-5 : titre repete en haut de page quand cette rangee d'occurrence y commence sans son titre. */
  continuation: Omit<PaperHeading, 'topMm'> | null;
  cells: PaperCell[];
  heightMm: number;
  gapMm: number;
  breakBefore: boolean;
}
type FlowItem = FlowHeading | FlowRow;

/** Remplit les rangees dans l'ordre, sans jamais reordonner (spec §7.1). */
function packRows(drafts: DraftCell[], sectionKey: string, ctx: CellContext): FlowRow[] {
  const { metrics } = ctx;
  const rows: FlowRow[] = [];
  let current: DraftCell[] = [];
  const flush = () => {
    if (current.length === 0) return;
    let start = 0;
    // Une rangee aligne toutes ses questions de la meme facon : si l'une a son controle sous le
    // libelle, toutes l'ont, et les lignes d'ecriture et les cases tombent a la meme hauteur.
    const mixed = current.length > 1 && current.some(({ cell }) => cell.inline) && current.some(({ cell }) => !cell.inline);
    const cells = current.map(({ cell }) => {
      const placed = { ...cell, startUnit: start };
      if (mixed && placed.inline) applyMeasure(placed, measure(placed, placed.span, ctx, true));
      start += cell.span;
      return placed;
    });
    // Controles sous le libelle : ils commencent a la meme hauteur dans toute la rangee, meme
    // quand une question porte une consigne ou une condition plus longue que sa voisine.
    if (cells.length > 1 && cells.every((cell) => !cell.inline)) {
      const heads = cells.map((cell) => measure(cell, cell.span, ctx, true).headMm);
      const top = Math.max(...heads);
      cells.forEach((cell, index) => {
        const alignMm = round(top - heads[index]);
        if (alignMm <= 0) return;
        cell.alignMm = alignMm;
        applyMeasure(cell, measure(cell, cell.span, ctx, true));
      });
    }
    rows.push({
      kind: 'row',
      sectionKey,
      occurrence: null,
      continuation: null,
      cells,
      heightMm: round(Math.max(...cells.map((cell) => cell.heightMm))),
      gapMm: metrics.rowGapMm,
      breakBefore: current[0].breakBefore,
    });
    current = [];
  };
  for (const draft of drafts) {
    const used = current.reduce((sum, entry) => sum + entry.cell.span, 0);
    const compatible = draft.shareable && current.every((entry) => entry.shareable);
    if (current.length > 0 && (!compatible || draft.breakBefore || used + draft.cell.span > GRID_UNITS)) flush();
    current.push(draft);
    if (!draft.shareable) flush();
  }
  flush();
  return rows;
}

function headingLevel(
  group: { key: string; isFallback: boolean; isLegacy: boolean; parentSectionKey?: string | null },
  declared: ReadonlySet<string>,
): PaperHeadingLevel {
  if (group.key === '__common__' || group.key.startsWith('__common_group__:')) return 'common';
  if (group.isFallback || group.key === FALLBACK_SECTION_KEY) return 'fallback';
  // Section absente du dictionnaire de la version : zone de secours visible (spec §6.1). Les
  // trois codes historiques restent des blocs, comme a l'ecran.
  if (declared.size > 0 && !declared.has(group.key) && !group.isLegacy) return 'fallback';
  return group.parentSectionKey ? 'subsection' : 'block';
}

function scopeFlow(
  scope: 'patient' | 'encounter',
  input: PaperLayoutInput,
  ctx: CellContext,
  withScopeHeading: boolean,
  fieldKeys: string[],
  repeatableGroups: PaperRepeatableGroup[],
): FlowItem[] {
  const { metrics, conditions, overrides } = ctx;
  const sections = input.sections ?? null;
  const sectionByKey = new Map((sections ?? []).map((section) => [section.sectionKey, section]));
  const declared = new Set(sectionByKey.keys());

  // Meme filtre que la saisie : portee, type de rencontre (encounterTypes vide = tous), puis
  // retrait des seules conditions entierement resolues par le scenario.
  // Comme a la saisie, un bloc repetable appartient a la fiche patient : ses variables (de
  // portee rencontre) decrivent une occurrence et ne sont jamais saisies sur une rencontre
  // ordinaire. Quand la fiche et la rencontre sont imprimees ensemble, le bloc prend donc sa
  // place declaree parmi les blocs de la fiche, au lieu d'etre rejete sous « Rencontre ».
  const groupKeys = input.scope === 'both' ? repeatableFieldKeys(input.fields, sections) : new Set<string>();
  const printedHere = (field: TemplateField) => (groupKeys.has(field.fieldKey) && field.scope === 'encounter'
    ? scope === 'patient'
    : field.scope === scope);
  const inScope = input.fields
    .filter(printedHere)
    .filter((field) => field.scope !== 'encounter' || ctx.encounterType === null
      || !field.encounterTypes || field.encounterTypes.length === 0 || field.encounterTypes.includes(ctx.encounterType))
    .filter((field) => !conditions.removed.has(field.fieldKey))
    .sort((a, b) => a.displayOrder - b.displayOrder || a.fieldKey.localeCompare(b.fieldKey));
  if (inScope.length === 0) return [];

  // Un champ « valeur proposee » est imprime AVEC sa source, jamais isolement (spec PAP-0 §5.3).
  const companions = proposalKeysOf(inScope);
  const groups = groupFieldsBySection(inScope.filter((field) => !companions.has(field.fieldKey)), sections, input.commonLayout ?? null);

  const flow: FlowItem[] = [];
  if (withScopeHeading) flow.push({
    kind: 'heading',
    heading: { ...HEADING_DEFAULTS, level: 'scope', key: scope, label: null, heightMm: metrics.scopeHeadingMm },
    gapMm: metrics.blockGapMm,
    breakBefore: false,
  });

  for (const group of groups) {
    const level = headingLevel(group, declared);
    const section = sectionByKey.get(group.key);
    const repeatable = section?.isRepeatable === true && (level === 'block' || level === 'subsection');
    const conditional = conditions.sectionRule.has(group.key);
    const sectionClauses = conditions.sectionClauses.get(group.key) ?? [];
    const conditionNote = conditional
      ? (sectionClauses.length > 0 ? ctx.labels.condition(sectionClauses, 'block') : null)
      : null;
    const conditionLines = conditional
      ? (conditionNote ? textLines(conditionNote.length, ctx.geometry.contentWidthMm, NOTE_CHAR_MM) : 1)
      : 0;
    const isSub = level === 'subsection' || level === 'common';
    const label = level === 'common' && group.key === '__common__' ? null : level === 'fallback' && group.key === FALLBACK_SECTION_KEY ? null : group.label;
    const count = repeatable ? occurrenceCount(input, group.key, ctx.warnings) : null;
    if (count !== null) repeatableGroups.push({ sectionKey: group.key, label, occurrences: count });
    flow.push({
      kind: 'heading',
      heading: {
        ...HEADING_DEFAULTS,
        level,
        key: group.key,
        label,
        repeatable,
        conditional,
        conditionNote,
        conditionLines,
        occurrenceCount: count,
        // Un bloc repetable porte une ligne de cases (« Aucune occurrence ») : hauteur d'une
        // rangee de cases, pas d'une consigne.
        heightMm: round((isSub ? metrics.subsectionHeadingMm : metrics.blockHeadingMm)
          + conditionLines * NOTE_LINE_MM + (repeatable ? metrics.checkRowMm : 0)),
      },
      gapMm: isSub ? metrics.subsectionGapMm : metrics.blockGapMm,
      breakBefore: overrides.sections?.[group.key]?.breakBefore === true,
    });

    const drafts: DraftCell[] = [];
    for (const field of group.fields) {
      drafts.push(draftCell(field, null, ctx));
      fieldKeys.push(field.fieldKey);
      const companion = findProposalField(inScope, field);
      if (companion) {
        drafts.push(draftCell(companion, field.fieldKey, ctx));
        fieldKeys.push(companion.fieldKey);
      }
    }
    const rows = packRows(drafts, group.key, ctx);
    if (count === null) {
      flow.push(...rows);
      continue;
    }
    // PAP-5 : chaque occurrence vierge recopie les MEMES cellules (memes cles, meme ordre, memes
    // hauteurs) sous un titre numerote. Rien n'est renomme : la ressaisie rattache une reponse a
    // sa variable par la cle, et a son occurrence par le numero imprime.
    for (let index = 1; index <= count; index += 1) {
      const occurrenceHeading: Omit<PaperHeading, 'topMm'> = {
        ...HEADING_DEFAULTS,
        level: 'occurrence',
        key: group.key,
        label,
        repeatable: true,
        occurrence: index,
        occurrenceCount: count,
        heightMm: metrics.subsectionHeadingMm,
      };
      flow.push({
        kind: 'heading',
        heading: occurrenceHeading,
        gapMm: index === 1 ? metrics.subsectionGapMm : metrics.blockGapMm,
        breakBefore: false,
      });
      for (const row of rows) flow.push({
        ...row,
        occurrence: index,
        continuation: { ...occurrenceHeading, continued: true },
        cells: row.cells.map((cell) => ({ ...cell, occurrence: index })),
      });
    }
  }
  return flow;
}

const HEADING_DEFAULTS = {
  kind: 'heading',
  repeatable: false,
  conditional: false,
  conditionNote: null,
  conditionLines: 0,
  occurrence: null,
  occurrenceCount: null,
  continued: false,
} as const;

/** Nombre d'occurrences demande pour un bloc repetable, borne et signale s'il a ete corrige. */
function occurrenceCount(input: PaperLayoutInput, sectionKey: string, warnings: PaperWarning[]): number {
  const requested = input.occurrences?.[sectionKey];
  if (requested === undefined) return 1;
  const used = Number.isFinite(requested)
    ? Math.min(MAX_PAPER_OCCURRENCES, Math.max(1, Math.trunc(requested)))
    : 1;
  if (used !== requested) warnings.push({ code: 'occurrences_clamped', sectionKey, requested, used });
  return used;
}

// ---------------------------------------------------------------------------
// Pagination (spec §8)
// ---------------------------------------------------------------------------

/** Peut-on fractionner cette rangee entre deux lignes d'ecriture ? */
const splittableCell = (row: FlowRow): PaperCell | null =>
  row.cells.length === 1 && row.cells[0].presentation === 'writing_lines' && row.cells[0].answerLines >= SPLITTABLE_MIN_LINES
    ? row.cells[0]
    : null;

function paginate(flow: FlowItem[], geometry: PaperGeometry, metrics: DensityMetrics, ctx: CellContext, scopeStarts: ReadonlySet<number>): PaperPage[] {
  const pages: PaperPage[] = [{ number: 1, items: [], usedMm: 0 }];
  const page = () => pages[pages.length - 1];
  const newPage = () => {
    if (page().items.length === 0) return; // jamais de page vide
    pages.push({ number: pages.length + 1, items: [], usedMm: 0 });
  };
  const gap = (gapMm: number) => (page().items.length === 0 ? 0 : gapMm);
  const place = (item: FlowItem, heightMm: number, cells?: PaperCell[]) => {
    const current = page();
    // PAP-5 : une occurrence qui continue sur une nouvelle page y reprend son titre, pour qu'une
    // reponse ne puisse pas etre rattachee a la mauvaise occurrence.
    if (item.kind === 'row' && item.continuation && current.items.length === 0) {
      current.items.push({ ...item.continuation, topMm: 0 });
      current.usedMm = item.continuation.heightMm;
    }
    const topMm = round(current.usedMm + gap(item.gapMm));
    if (item.kind === 'heading') current.items.push({ ...item.heading, topMm });
    else current.items.push({ kind: 'row', sectionKey: item.sectionKey, occurrence: item.occurrence, cells: cells ?? item.cells, topMm, heightMm });
    current.usedMm = round(topMm + heightMm);
  };
  const capacity = geometry.contentHeightMm;

  let index = 0;
  while (index < flow.length) {
    // Un titre reste avec son premier contenu : la chaine de titres et la premiere rangee
    // forment un groupe indivisible (spec §8.1).
    const start = index;
    while (index < flow.length && flow[index].kind === 'heading') index += 1;
    const group = flow.slice(start, index + (index < flow.length ? 1 : 0));
    index = start + group.length;
    const row = group[group.length - 1]?.kind === 'row' ? group[group.length - 1] as FlowRow : null;

    if (scopeStarts.has(start) || group.some((item) => item.breakBefore)) newPage();

    const groupHeight = (atTop: boolean) => group.reduce(
      (sum, item, position) => sum + (position === 0 && atTop ? 0 : item.gapMm) + itemHeight(item),
      atTop ? continuationMm(group[0]) : 0,
    );
    const remaining = () => capacity - page().usedMm;
    const atTop = page().items.length === 0;

    if (groupHeight(atTop) <= remaining() + 1e-6) {
      for (const item of group) place(item, itemHeight(item));
      continue;
    }

    const text = row ? splittableCell(row) : null;
    if (row && text) {
      // Grande zone de texte : titres + libelle + au moins deux lignes ici, la suite ensuite.
      const headingsMm = groupHeight(atTop) - row.heightMm;
      const fixedMm = text.heightMm - text.answerLines * metrics.writingLineMm;
      const fitLines = Math.floor((remaining() - headingsMm - fixedMm) / metrics.writingLineMm);
      if (fitLines >= SPLIT_MIN_LINES_PER_PART && text.answerLines - fitLines >= SPLIT_MIN_LINES_PER_PART) {
        for (const item of group.slice(0, -1)) place(item, itemHeight(item));
        splitText(row, text, fitLines, ctx, place, newPage, remaining, metrics);
        continue;
      }
    }

    newPage();
    if (groupHeight(true) > capacity + 1e-6) {
      if (row && text) {
        const headingsMm = groupHeight(true) - row.heightMm;
        const fixedMm = text.heightMm - text.answerLines * metrics.writingLineMm;
        const fitLines = Math.max(1, Math.floor((capacity - headingsMm - fixedMm) / metrics.writingLineMm));
        for (const item of group.slice(0, -1)) place(item, itemHeight(item));
        splitText(row, text, fitLines, ctx, place, newPage, remaining, metrics);
        continue;
      }
      // Element plus haut qu'une page : signale, imprime seul, jamais tronque.
      for (const cell of row?.cells ?? []) ctx.warnings.push({ code: 'oversized', fieldKey: cell.fieldKey });
    }
    for (const item of group) place(item, itemHeight(item));
  }
  return pages;
}

function itemHeight(item: FlowItem): number {
  return item.kind === 'heading' ? item.heading.heightMm : item.heightMm;
}

/** Place prise par le titre repete d'une occurrence quand sa rangee ouvre une page. */
function continuationMm(item: FlowItem | undefined): number {
  return item?.kind === 'row' && item.continuation ? item.continuation.heightMm + item.gapMm : 0;
}

function splitText(
  row: FlowRow,
  text: PaperCell,
  firstLines: number,
  ctx: CellContext,
  place: (item: FlowItem, heightMm: number, cells?: PaperCell[]) => void,
  newPage: () => void,
  remaining: () => number,
  metrics: DensityMetrics,
) {
  let left = text.answerLines;
  let lines = Math.min(firstLines, left);
  let part = 1;
  while (left > 0) {
    const piece: PaperCell = { ...text, answerLines: lines, part, description: part === 1 ? text.description : null };
    const measured = measure(piece, piece.span, ctx);
    const heightMm = measured.heightMm;
    applyMeasure(piece, measured);
    place({ ...row, cells: [piece], heightMm }, heightMm, [piece]);
    left -= lines;
    part += 1;
    if (left > 0) {
      newPage();
      const fixedMm = measure({ ...text, answerLines: 0, part, description: null }, text.span, ctx).heightMm;
      lines = Math.min(left, Math.max(1, Math.floor((remaining() - continuationMm(row) - fixedMm) / metrics.writingLineMm)));
    }
  }
}

// ---------------------------------------------------------------------------
// Point d'entree
// ---------------------------------------------------------------------------

/**
 * Construit le document papier vierge. Pur : aucune I/O, aucune horloge, aucun hasard.
 * Les memes entrees donnent exactement le meme document.
 */
export function buildPaperDocument(input: PaperLayoutInput): PaperDocument {
  const profile: PaperProfile = { ...DEFAULT_PAPER_PROFILE, ...(input.profile ?? {}) };
  const geometry = paperGeometry(profile);
  const metrics = METRICS[profile.density];
  const warnings: PaperWarning[] = [];
  const ctx: CellContext = {
    metrics,
    profile,
    geometry,
    conditions: resolveConditions(input),
    encounterType: typeof input.encounterType === 'string' && input.encounterType !== '' ? input.encounterType : null,
    labels: {
      yes: input.labels?.yes ?? 'Oui',
      no: input.labels?.no ?? 'Non',
      missingReason: input.labels?.missingReason ?? ((code: string) => code.replace(/_/g, ' ')),
      unit: input.labels?.unit ?? ((field: TemplateField) => field.unit),
      multipleHint: input.labels?.multipleHint ?? '(plusieurs réponses)',
      reasonsPrefix: input.labels?.reasonsPrefix ?? 'Si non renseigné :',
      condition: input.labels?.condition ?? defaultPaperConditionText,
      ifEncounterType: input.labels?.ifEncounterType ?? 'Selon le type de rencontre',
    },
    overrides: input.overrides ?? {},
    warnings,
  };

  const scopes: ('patient' | 'encounter')[] = input.scope === 'both' ? ['patient', 'encounter'] : [input.scope];
  const fieldKeys: string[] = [];
  const repeatableGroups: PaperRepeatableGroup[] = [];
  const flow: FlowItem[] = [];
  const scopeStarts = new Set<number>();
  for (const scope of scopes) {
    const part = scopeFlow(scope, input, ctx, scopes.length > 1, fieldKeys, repeatableGroups);
    if (part.length === 0) continue;
    if (scope === 'encounter' && profile.encounterOnNewPage && flow.length > 0) scopeStarts.add(flow.length);
    flow.push(...part);
  }

  return { profile, geometry, pages: paginate(flow, geometry, metrics, ctx, scopeStarts), fieldKeys, repeatableGroups, warnings };
}

/**
 * Cles imprimees dans l'ordre des pages, chaque morceau de texte fractionne compte une fois, et
 * une variable de bloc repetable compte une fois (sa premiere occurrence).
 */
export function printedFieldKeys(document: PaperDocument): string[] {
  const keys: string[] = [];
  for (const page of document.pages) for (const item of page.items) {
    if (item.kind !== 'row') continue;
    for (const cell of item.cells) {
      if ((cell.part === null || cell.part === 1) && (cell.occurrence === null || cell.occurrence === 1)) keys.push(cell.fieldKey);
    }
  }
  return keys;
}
