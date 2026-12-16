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
import { groupFieldsBySection, FALLBACK_SECTION_KEY } from './templateSections';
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
  };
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
  /** Le controle court tient sur la ligne du libelle (PAP-2 : le rendu suit le modele, il ne re-mesure pas). */
  inline: boolean;
  /** Colonnes de la grille des raisons de valeur manquante. */
  reasonColumns: number;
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

/** Largeur minimale de la zone d'ecriture d'un controle court, hors unite. */
const SHORT_CONTROL_MM: Partial<Record<FieldType, number>> = {
  number: 24, integer: 20, date: 32, datetime: 46, time: 20,
};
const CALCULATED_CONTROL_MM = 24;

const round = (value: number) => Math.round(value * 10) / 10;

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
}

function resolveConditions(input: PaperLayoutInput): ConditionState {
  const fields = input.fields;
  const sections = input.sections ?? null;
  const scenario = input.scenario ?? null;
  const visibility = visibilityRulesOf((input.rules ?? []).map((entry) => entry.rule));
  const state: ConditionState = {
    removed: new Set(), fieldRule: new Set(), sectionRule: new Set(), inSectionRule: new Set(),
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
    } else {
      state.sectionRule.add(rule.then.section);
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

/** Colonnes et rangees d'une grille de cases pour des libelles donnes, a une largeur donnee. */
function checkGrid(labels: readonly string[], widthMm: number): { columns: number; rows: number } {
  if (labels.length === 0) return { columns: 0, rows: 0 };
  const widest = Math.max(...labels.map((label) => BOX_MM + BOX_GAP_MM + label.length * LABEL_CHAR_MM + OPTION_TRAIL_MM));
  const columns = Math.max(1, Math.min(labels.length, Math.floor(widthMm / widest)));
  return { columns, rows: Math.ceil(labels.length / columns) };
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

/** Hauteur d'une cellule de `span` unites, et rangees de cases correspondantes. */
function measure(cell: PaperCell, span: number, ctx: CellContext): { heightMm: number; optionColumns: number; inline: boolean; reasonColumns: number; fits: boolean } {
  const { metrics, profile, geometry } = ctx;
  const widthMm = span * geometry.unitMm - GUTTER_MM;
  const marker = cell.required && profile.showRequiredMarkers ? 2 : 0;
  const labelChars = cell.label.length + marker + (cell.part !== null && cell.part > 1 ? 8 : 0);
  const labelLines = textLines(labelChars, widthMm, LABEL_CHAR_MM);
  const labelMm = labelLines * LABEL_LINE_MM;
  const descriptionMm = cell.description ? textLines(cell.description.length, widthMm, NOTE_CHAR_MM) * NOTE_LINE_MM : 0;
  const conditionMm = cell.conditions.some((c) => c !== 'block_rule') ? NOTE_LINE_MM : 0;
  const unitMm = cell.unit ? (cell.unit.length + 1) * LABEL_CHAR_MM : 0;
  const reasons = checkGrid(cell.missingReasons.map(ctx.labels.missingReason), widthMm);
  const reasonsMm = reasons.rows * metrics.checkRowMm;

  let controlMm = 0;
  let optionColumns = 0;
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
    case 'yes_no': {
      const grid = checkGrid([ctx.labels.yes, ctx.labels.no], widthMm);
      inlineWidthMm = 2 * (BOX_MM + BOX_GAP_MM + OPTION_TRAIL_MM) + (ctx.labels.yes.length + ctx.labels.no.length) * LABEL_CHAR_MM;
      controlMm = grid.rows * metrics.checkRowMm;
      optionColumns = grid.columns;
      break;
    }
    case 'choices': {
      const grid = checkGrid(cell.options.map((option) => option.label), widthMm);
      controlMm = grid.rows * metrics.checkRowMm;
      optionColumns = grid.columns;
      fits = fits && grid.rows <= 2;
      break;
    }
    case 'terminology':
    case 'writing_lines':
      controlMm = cell.answerLines * metrics.writingLineMm;
      break;
  }

  // Un controle court tient sur la meme ligne que son libelle quand la place le permet.
  const inline = inlineWidthMm !== null && labelLines === 1
    && labelChars * LABEL_CHAR_MM + GUTTER_MM + inlineWidthMm <= widthMm;
  const bodyMm = inline ? Math.max(LABEL_LINE_MM, controlMm) : labelMm + controlMm;
  return {
    heightMm: round(bodyMm + descriptionMm + conditionMm + reasonsMm + 2 * CELL_PADDING_MM),
    optionColumns,
    inline,
    reasonColumns: reasons.columns,
    fits,
  };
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

  const cell: PaperCell = {
    fieldKey: field.fieldKey,
    label: field.label,
    type: field.type,
    presentation,
    span: GRID_UNITS,
    startUnit: 0,
    heightMm: 0,
    required: field.required,
    unit: typeof field.unit === 'string' && field.unit.trim() !== '' ? field.unit : null,
    description,
    options: presentation === 'choices'
      ? fieldOptions(field).filter((option) => option.isActive).map(({ valueKey, label }) => ({ valueKey, label }))
      : [],
    optionColumns: 0,
    inline: false,
    reasonColumns: 0,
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
  cell.heightMm = measured.heightMm;
  cell.optionColumns = measured.optionColumns;
  cell.inline = measured.inline;
  cell.reasonColumns = measured.reasonColumns;

  const choiceRows = presentation === 'choices' && measured.optionColumns > 0
    ? Math.ceil(cell.options.length / measured.optionColumns)
    : 0;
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
function packRows(drafts: DraftCell[], sectionKey: string, metrics: DensityMetrics): FlowRow[] {
  const rows: FlowRow[] = [];
  let current: DraftCell[] = [];
  const flush = () => {
    if (current.length === 0) return;
    let start = 0;
    const cells = current.map(({ cell }) => {
      const placed = { ...cell, startUnit: start };
      start += cell.span;
      return placed;
    });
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
  const inScope = input.fields
    .filter((field) => field.scope === scope)
    .filter((field) => scope !== 'encounter' || ctx.encounterType === null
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
        occurrenceCount: count,
        // Un bloc repetable porte une ligne de cases (« Aucune occurrence ») : hauteur d'une
        // rangee de cases, pas d'une consigne.
        heightMm: round((isSub ? metrics.subsectionHeadingMm : metrics.blockHeadingMm)
          + (conditional ? NOTE_LINE_MM : 0) + (repeatable ? metrics.checkRowMm : 0)),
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
    const rows = packRows(drafts, group.key, metrics);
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
    piece.heightMm = heightMm;
    piece.inline = measured.inline;
    piece.reasonColumns = measured.reasonColumns;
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
