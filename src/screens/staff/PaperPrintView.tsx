import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import type { MessageKey } from '../../i18n/messages';
import type { TemplateField, TemplateSection, TemplateVersion, ValidationRule } from '../../data/types';
import { sectionLabel } from '../../domain/templateSections';
import { FORMULA_TIME_UNITS, formulaUsesTemporalOperands, normalizeFormulaTimeUnit } from '../../domain/fieldFormula';
import {
  MAX_PAPER_OCCURRENCES,
  PAPER_TYPOGRAPHY as TYPO,
  buildPaperDocument,
  paperDensityMetrics,
  type DensityMetrics,
  type PaperCell,
  type PaperConditionClause,
  type PaperDensity,
  type PaperDocument,
  type PaperGeometry,
  type PaperHeading,
  type PaperOrientation,
  type PaperScope,
} from '../../domain/paperLayout';

// PAP-2 — previsualisation A4 et impression navigateur du formulaire VIERGE.
//
// Le rendu ne decide d'AUCUNE structure : pages, ordre, positions et hauteurs viennent du
// modele PAP-1 (`buildPaperDocument`). Chaque element est place en millimetres a l'endroit
// calcule ; c'est ce qui garantit que les pages affichees ici sont exactement celles du PDF.
// Si le CSS decidait des sauts, le nombre de pages dependrait du navigateur.
//
// RIEN NE S'ECRIT ET RIEN NE PART. Ce composant n'appelle aucun depot, aucune RPC, aucune
// terminologie ; il ne lit ni patient ni rencontre. Les reglages (contenu, densite,
// orientation, type de rencontre, occurrences des blocs repetables) restent en memoire et ne
// modifient pas la version. Le PDF est produit sur l'appareil par la fenetre d'impression du
// navigateur.

const MM = (value: number) => `${value}mm`;

/** Nom de fichier propose par le navigateur : nom du formulaire, version, langue (spec §3). */
export function paperFileName(templateName: string | null | undefined, versionNumber: number, lang: string): string {
  const slug = (templateName ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'formulaire'}-v${versionNumber}-${lang}`;
}

const CONDITION_SIGNS: Record<string, string> = {
  not_equals: '≠', greater_than: '>', greater_or_equal: '≥', less_than: '<', less_or_equal: '≤',
};

/**
 * Condition d'une question ou d'un bloc, en clair : « Si « Déficit moteur » : Monoplégie ou
 * Monoparésie ». Le papier vierge ne peut pas evaluer la regle ; il dit donc a qui remplit
 * QUELLE reponse ouvre la question, au lieu d'un « selon une reponse precedente ».
 */
export function conditionText(
  t: (key: MessageKey) => string,
  clauses: readonly PaperConditionClause[],
  target: 'field' | 'block',
): string {
  const parts = clauses.map((clause) => {
    const field = t('paper.cond_quote').replace('{field}', clause.label);
    const values = clause.values.join(t('paper.cond_or'));
    if (values === '') return t('paper.cond_answered').replace('{field}', field);
    const sign = CONDITION_SIGNS[clause.operator];
    return (sign ? t('paper.cond_clause_sign').replace('{sign}', sign) : t('paper.cond_clause'))
      .replace('{field}', field)
      .replace('{values}', values);
  });
  return t(target === 'block' ? 'paper.cond_block' : 'paper.cond_field').replace('{conditions}', parts.join(t('paper.cond_and')));
}

export interface PaperPrintViewProps {
  version: TemplateVersion;
  templateName?: string | null;
  fields: readonly TemplateField[];
  rules: readonly ValidationRule[];
  sections?: readonly TemplateSection[] | null;
  /** Types de rencontre proposes pour le scenario papier (le meme jeu que la saisie). */
  encounterTypes: readonly string[];
  onClose(): void;
}

export function PaperPrintView({ version, templateName, fields, rules, sections, encounterTypes, onClose }: PaperPrintViewProps) {
  const { t, lang } = useI18n();
  const [scope, setScope] = useState<PaperScope>('both');
  const [density, setDensity] = useState<PaperDensity>('compact');
  const [orientation, setOrientation] = useState<PaperOrientation>('auto');
  const [encounterType, setEncounterType] = useState('');
  // PAP-5 : occurrences vierges par bloc repetable, choisies a l'impression (1 par defaut).
  const [occurrences, setOccurrences] = useState<Record<string, number>>({});
  const backRef = useRef<HTMLButtonElement>(null);

  const document = useMemo<PaperDocument>(() => buildPaperDocument({
    fields,
    sections: sections ?? null,
    rules,
    commonLayout: version.commonLayout ?? null,
    scope,
    encounterType: encounterType === '' ? null : encounterType,
    profile: { density, orientation },
    occurrences,
    labels: {
      yes: t('common.yes'),
      no: t('common.no'),
      missingReason: (code) => t(`missing.${code}` as MessageKey),
      // Meme unite affichee qu'a l'ecran : une formule temporelle imprime « jours », pas `days`.
      unit: (field) => {
        const temporal = Boolean(field.formula && formulaUsesTemporalOperands(field.formula, fields));
        const unit = temporal ? normalizeFormulaTimeUnit(field.unit) : field.unit;
        return temporal && unit && (FORMULA_TIME_UNITS as readonly string[]).includes(unit)
          ? t(`form.unit_${unit}` as MessageKey)
          : unit;
      },
      multipleHint: t('paper.multiple_hint'),
      reasonsPrefix: t('paper.reasons_prefix'),
      condition: (clauses, target) => conditionText(t, clauses, target),
      ifEncounterType: t('paper.if_type'),
    },
  }), [fields, sections, rules, version.commonLayout, scope, encounterType, density, orientation, occurrences, t]);

  // Pendant l'ouverture : la page imprimee est la seule visible a l'impression, et le titre
  // du document devient le nom de fichier propose (aucune donnee patient, spec §3).
  useEffect(() => {
    const body = window.document.body;
    const previousTitle = window.document.title;
    const previousFocus = window.document.activeElement as HTMLElement | null;
    body.classList.add('paper-printing');
    window.document.title = paperFileName(templateName, version.versionNumber, lang);
    backRef.current?.focus();
    return () => {
      body.classList.remove('paper-printing');
      window.document.title = previousTitle;
      previousFocus?.focus?.();
    };
  }, [templateName, version.versionNumber, lang]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { geometry, pages } = document;
  const orientationLabel = t(geometry.orientation === 'landscape' ? 'paper.orientation_landscape' : 'paper.orientation_portrait').toLowerCase();
  const summary = (pages.length === 1 ? t('paper.summary_one') : t('paper.summary'))
    .replace('{pages}', String(pages.length))
    .replace('{orientation}', orientationLabel);
  const oversized = document.warnings.some((warning) => warning.code === 'oversized');
  const title = templateName?.trim() || t('paper.title');
  const metrics = paperDensityMetrics(document.profile.density);

  const select = (id: string, label: string, value: string, onChange: (next: string) => void, options: [string, string][]) => (
    <label htmlFor={id} className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className="input min-h-11 py-1 text-sm">
        {options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}
      </select>
    </label>
  );

  return createPortal(
    <div
      className="paper-print-root"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paper-print-title"
      data-paper-pages={pages.length}
      data-paper-orientation={geometry.orientation}
      data-paper-density={document.profile.density}
    >
      <style>{`@page { size: A4 ${geometry.orientation}; margin: 0; }`}</style>
      <div className="paper-controls">
        <div className="mx-auto flex max-w-5xl flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button ref={backRef} type="button" onClick={onClose} className="btn-ghost min-h-11 px-2">
              ← {t('paper.back')}
            </button>
            <h2 id="paper-print-title" className="text-lg font-semibold tracking-tight">{t('paper.title')}</h2>
            <span className="badge">{t('paper.version').replace('{version}', String(version.versionNumber))}</span>
            <span role="status" data-paper-summary className="ml-auto text-sm font-medium text-slate-700 dark:text-slate-200">{summary}</span>
            <button type="button" onClick={() => window.print()} className="btn-primary min-h-11">
              <Printer size={16} aria-hidden /> {t('paper.print')}
            </button>
          </div>
          <div className="flex flex-wrap gap-3">
            {select('paper-scope', t('paper.scope'), scope, (next) => setScope(next as PaperScope), [
              ['both', t('paper.scope_both')],
              ['patient', t('preview.tab_patient')],
              ['encounter', t('preview.tab_encounter')],
            ])}
            {select('paper-density', t('paper.density'), density, (next) => setDensity(next as PaperDensity), [
              ['compact', t('paper.density_compact')],
              ['comfortable', t('paper.density_comfortable')],
            ])}
            {select('paper-orientation', t('paper.orientation'), orientation, (next) => setOrientation(next as PaperOrientation), [
              ['auto', t('paper.orientation_auto')],
              ['portrait', t('paper.orientation_portrait')],
              ['landscape', t('paper.orientation_landscape')],
            ])}
            {scope !== 'patient' && select('paper-encounter-type', t('paper.encounter_type'), encounterType, setEncounterType, [
              ['', t('paper.encounter_type_all')],
              ...encounterTypes.map((type): [string, string] => [type, t(`encountertype.${type}` as MessageKey)]),
            ])}
            {document.repeatableGroups.map((group) => select(
              `paper-occurrences-${group.sectionKey}`,
              t('paper.occurrences').replace('{block}', group.label ?? group.sectionKey),
              String(group.occurrences),
              (next) => setOccurrences((current) => ({ ...current, [group.sectionKey]: Number(next) })),
              Array.from({ length: MAX_PAPER_OCCURRENCES }, (_, index): [string, string] => [String(index + 1), String(index + 1)]),
            ))}
          </div>
          <p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100">
            {t('paper.blank_notice')} {t('paper.settings_hint')}
          </p>
          {oversized && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              {t('paper.oversized')}
            </p>
          )}
          {document.fieldKeys.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-300">{t('paper.empty')}</p>}
        </div>
      </div>

      <div className="paper-sheets">
        {pages.map((page) => (
          <div
            key={page.number}
            className="paper-sheet"
            data-paper-page={page.number}
            style={{ width: MM(geometry.widthMm), height: MM(geometry.heightMm) }}
          >
            <PageFrame geometry={geometry} title={title} pageNumber={page.number} pageCount={pages.length} versionNumber={version.versionNumber} lang={lang} />
            <div
              className="paper-content"
              style={{
                left: MM(geometry.marginMm),
                top: MM(geometry.marginMm + geometry.headerMm),
                width: MM(geometry.contentWidthMm),
                height: MM(geometry.contentHeightMm),
              }}
            >
              {page.items.map((item) => item.kind === 'heading'
                ? <Heading key={`h-${item.level}-${item.key}-${item.occurrence ?? 0}-${item.topMm}`} heading={item} metrics={metrics} />
                : item.cells.map((cell) => (
                  <Cell key={`c-${cell.fieldKey}-${cell.occurrence ?? 0}-${cell.part ?? 0}`} cell={cell} topMm={item.topMm} geometry={geometry} metrics={metrics} />
                )))}
            </div>
          </div>
        ))}
      </div>
    </div>,
    window.document.body,
  );
}

function PageFrame({ geometry, title, pageNumber, pageCount, versionNumber, lang }: {
  geometry: PaperGeometry;
  title: string;
  pageNumber: number;
  pageCount: number;
  versionNumber: number;
  lang: string;
}) {
  const { t } = useI18n();
  const band: CSSProperties = { left: MM(geometry.marginMm), width: MM(geometry.contentWidthMm) };
  return (
    <>
      <div className="paper-header" style={{ ...band, top: MM(geometry.marginMm), height: MM(geometry.headerMm) }}>
        <span className="paper-header-title">{title}</span>
        <span>
          {t('paper.version').replace('{version}', String(versionNumber))} · {lang.toUpperCase()} · <strong>{t('paper.blank')}</strong>
        </span>
      </div>
      <div className="paper-footer" style={{ ...band, top: MM(geometry.heightMm - geometry.marginMm - geometry.footerMm), height: MM(geometry.footerMm) }}>
        <span>{t('paper.footer')}</span>
        {/* Legende des marques (spec §10) : ronde = une seule reponse, carree = plusieurs. */}
        <span className="paper-legend" data-paper-legend>
          <span className="paper-legend-item"><Box round small />{t('paper.legend_single')}</span>
          <span className="paper-legend-item"><Box small />{t('paper.legend_multiple')}</span>
          <span className="paper-legend-item">* {t('paper.legend_required')}</span>
        </span>
        <span data-paper-page-label>{t('paper.page').replace('{page}', String(pageNumber)).replace('{total}', String(pageCount))}</span>
      </div>
    </>
  );
}

function Heading({ heading, metrics }: { heading: PaperHeading; metrics: Readonly<DensityMetrics> }) {
  const { t } = useI18n();
  const blockLabel = heading.level === 'scope'
    ? t(heading.key === 'patient' ? 'preview.tab_patient' : 'preview.tab_encounter')
    : heading.label ?? sectionLabel(t, { sectionKey: heading.level === 'common' ? '__common__' : 'other', label: null });
  const isOccurrence = heading.level === 'occurrence';
  const label = isOccurrence
    ? `${t('paper.occurrence_heading')
      .replace('{block}', blockLabel)
      .replace('{n}', String(heading.occurrence))
      .replace('{count}', String(heading.occurrenceCount))}${heading.continued ? ` ${t('paper.continued')}` : ''}`
    : blockLabel;
  // Le titre d'un bloc repetable porte la case « Aucune occurrence » : sans elle, une feuille
  // vierge rendue telle quelle ne distingue pas « aucune » de « oublie ».
  const repeatableLine = !isOccurrence && heading.repeatable && heading.occurrenceCount !== null;
  const conditionalNote = !isOccurrence && heading.conditional;
  const titleMm = heading.heightMm - (conditionalNote ? TYPO.noteLineMm * Math.max(1, heading.conditionLines) : 0) - (repeatableLine ? metrics.checkRowMm : 0);
  return (
    <div
      className={`paper-heading paper-heading-${heading.level}`}
      data-heading-key={heading.key}
      data-occurrence={heading.occurrence ?? undefined}
      data-continued={heading.continued ? 'true' : undefined}
      style={{ top: MM(heading.topMm), height: MM(heading.heightMm) }}
    >
      <div className="paper-heading-title" style={{ height: MM(titleMm), lineHeight: MM(titleMm) }}>{label}</div>
      {conditionalNote && (
        <div className="paper-note paper-condition" style={{ height: MM(TYPO.noteLineMm * Math.max(1, heading.conditionLines)), lineHeight: MM(TYPO.noteLineMm) }}>
          {heading.conditionNote ?? t('paper.block_conditional')}
        </div>
      )}
      {repeatableLine && (
        <div className="paper-repeatable" data-paper-repeatable style={{ height: MM(metrics.checkRowMm) }}>
          <span className="paper-check"><Box />{t('paper.repeatable_none')}</span>
          <span className="paper-note">{t('paper.block_repeatable').replace('{count}', String(heading.occurrenceCount))}</span>
        </div>
      )}
    </div>
  );
}

/** Case a cocher : ronde pour une seule reponse, carree pour plusieurs (legende en pied de page). */
function Box({ round = false, small = false }: { round?: boolean; small?: boolean }) {
  const size = small ? TYPO.boxMm * 0.75 : TYPO.boxMm;
  return (
    <span
      className={`paper-box${round ? ' paper-box-round' : ''}`}
      style={{ width: MM(size), height: MM(size), marginRight: MM(small ? 1 : TYPO.boxGapMm) }}
      aria-hidden
    />
  );
}

/** Cases d'une liste, dans la disposition calculee par le modele (suite, rangees ou colonnes). */
function OptionMarks({ labels, cell, rowMm, round }: { labels: string[]; cell: Pick<PaperCell, 'optionFlow' | 'optionColumns' | 'optionRowLines'>; rowMm: number; round: boolean }) {
  if (labels.length === 0) return null;
  if (cell.optionFlow === 'flow') {
    return (
      <div className="paper-check-flow" style={{ columnGap: MM(TYPO.flowGapMm), height: MM(rowMm) }}>
        {labels.map((label, index) => <span key={`${index}-${label}`} className="paper-check"><Box round={round} />{label}</span>)}
      </div>
    );
  }
  const rows = Math.max(1, cell.optionRowLines.length);
  const columns = Math.max(1, cell.optionColumns);
  return (
    <div
      className="paper-check-grid"
      style={{
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        gridTemplateRows: cell.optionRowLines.map((lines) => MM(rowMm + Math.max(0, lines - 1) * TYPO.labelLineMm)).join(' '),
        gridAutoFlow: cell.optionFlow === 'columns' ? 'column' : 'row',
        columnGap: MM(TYPO.columnGapMm),
      }}
      data-rows={rows}
    >
      {labels.map((label, index) => (
        <span key={`${index}-${label}`} className="paper-check paper-check-wrap" style={{ minHeight: MM(rowMm) }}>
          <Box round={round} /><span className="paper-check-label">{label}</span>
        </span>
      ))}
    </div>
  );
}

/** Ligne « Si non renseigne : □ Non fait □ Inconnu », distincte des reponses. */
function ReasonLine({ prefix, labels, rowMm, lines }: { prefix: string; labels: string[]; rowMm: number; lines: number }) {
  if (labels.length === 0) return null;
  return (
    <div className="paper-reasons" data-paper-reasons style={{ columnGap: MM(TYPO.flowGapMm), height: MM(rowMm * Math.max(1, lines)), lineHeight: MM(rowMm) }}>
      <span className="paper-reasons-prefix">{prefix}</span>
      {labels.map((label, index) => <span key={`${index}-${label}`} className="paper-check"><Box />{label}</span>)}
    </div>
  );
}

/** Cases a chiffres d'une date ou d'une heure : un chiffre par case, l'ordre imprime dedans. */
function Comb({ groups, separator }: { groups: string[][]; separator: string }) {
  return (
    <span className="paper-comb">
      {groups.map((group, groupIndex) => (
        <span key={groupIndex} className="paper-comb-group">
          {groupIndex > 0 && <span className="paper-comb-sep" style={{ width: MM(TYPO.combSepMm) }}>{separator}</span>}
          {group.map((letter, index) => (
            <span key={index} className="paper-comb-cell" style={{ width: MM(TYPO.combCellMm) }}>{letter}</span>
          ))}
        </span>
      ))}
    </span>
  );
}

function Cell({ cell, topMm, geometry, metrics }: { cell: PaperCell; topMm: number; geometry: PaperGeometry; metrics: Readonly<DensityMetrics> }) {
  const { t } = useI18n();
  const widthMm = cell.span * geometry.unitMm - TYPO.gutterMm;
  const label = (
    <span className="paper-label">
      {cell.label}
      {cell.required && <span aria-hidden> *</span>}
      {cell.part !== null && cell.part > 1 && ` ${t('paper.continued')}`}
      {cell.multiple && <span className="paper-label-hint"> {t('paper.multiple_hint')}</span>}
    </span>
  );
  const unit = cell.unit ? <span className="paper-unit">{cell.unit}</span> : null;
  const day = t('paper.comb_day');
  const month = t('paper.comb_month');
  const year = t('paper.comb_year');
  const dateComb = <Comb groups={[[day, day], [month, month], [year, year, year, year]]} separator="/" />;
  const timeComb = <Comb groups={[[t('paper.comb_hour'), t('paper.comb_hour')], [t('paper.comb_minute'), t('paper.comb_minute')]]} separator=":" />;

  let control: ReactNode = null;
  switch (cell.presentation) {
    case 'short_entry': {
      // Date et heure : cases a chiffres ; nombre : ligne qui occupe la place restante.
      const entry = cell.type === 'date' ? dateComb
        : cell.type === 'time' ? timeComb
          : cell.type === 'datetime' ? <span className="paper-comb-pair" style={{ gap: MM(TYPO.combGapMm) }}>{dateComb}{timeComb}</span>
            : <span className="paper-short-line" style={{ minWidth: MM(TYPO.shortControlMm[cell.type] ?? TYPO.shortControlMm.number ?? 24) }} />;
      const isLine = cell.type !== 'date' && cell.type !== 'time' && cell.type !== 'datetime';
      control = (
        <span className={`paper-short${isLine ? ' paper-short-fill' : ''}`} style={{ height: MM(metrics.writingLineMm) }}>
          {entry}
          {unit}
        </span>
      );
      break;
    }
    case 'calculated':
      control = (
        <span className="paper-short" style={{ height: MM(metrics.checkRowMm) }}>
          <span className="paper-calculated" style={{ width: MM(TYPO.calculatedControlMm), height: MM(metrics.checkRowMm) }}>{t('paper.calculated')}</span>
          {unit}
        </span>
      );
      break;
    case 'yes_no':
      control = <OptionMarks labels={[t('common.yes'), t('common.no')]} cell={cell} rowMm={metrics.checkRowMm} round />;
      break;
    case 'choices':
      control = <OptionMarks labels={cell.options.map((option) => option.label)} cell={cell} rowMm={metrics.checkRowMm} round={!cell.multiple} />;
      break;
    case 'terminology':
      control = Array.from({ length: cell.answerLines }, (_, index) => (
        <div key={index} className="paper-terminology" style={{ height: MM(metrics.writingLineMm) }}>
          <span>{t('paper.code')} :</span><span className="paper-blank" style={{ flex: '0 0 30%' }} />
          <span>{t('paper.term_label')} :</span><span className="paper-blank" style={{ flex: '1 1 auto' }} />
        </div>
      ));
      break;
    case 'writing_lines':
      control = Array.from({ length: cell.answerLines }, (_, index) => (
        <div key={index} className="paper-writing-line" style={{ height: MM(metrics.writingLineMm) }} />
      ));
      break;
  }

  // Une question sans regle ni type reserve n'a pas de mention ; sinon la mention vient du
  // modele, en clair. Repli generique pour un modele construit sans mention (client ancien).
  const condition = cell.conditions.filter((entry) => entry !== 'block_rule');
  const conditionNote = condition.length === 0 ? null
    : cell.conditionNote ?? (condition.length > 1 ? t('paper.if_answer_and_type')
      : condition[0] === 'rule' ? t('paper.if_answer') : t('paper.if_type'));
  const reasons = cell.missingReasons.map((code) => t(`missing.${code}` as MessageKey));
  const inlineFill = cell.presentation === 'short_entry' && cell.type !== 'date' && cell.type !== 'time' && cell.type !== 'datetime';

  return (
    <div
      className="paper-cell"
      data-field-key={cell.fieldKey}
      data-presentation={cell.presentation}
      data-part={cell.part ?? undefined}
      data-occurrence={cell.occurrence ?? undefined}
      data-inline={cell.inline ? 'true' : undefined}
      style={{
        top: MM(topMm),
        left: MM(cell.startUnit * geometry.unitMm),
        width: MM(widthMm),
        height: MM(cell.heightMm),
        paddingTop: MM(TYPO.cellPaddingMm),
        paddingBottom: MM(TYPO.cellPaddingMm),
      }}
    >
      {cell.inline ? (
        // Libelle et reponse sur la meme ligne de base ; des pointilles relient le libelle a des
        // cases placees a droite, une ligne de nombre occupe la place restante.
        <div className="paper-inline" style={{ height: MM(Math.max(TYPO.labelLineMm, cell.presentation === 'short_entry' ? metrics.writingLineMm : metrics.checkRowMm)) }}>
          {label}
          {!inlineFill && <span className="paper-leader" aria-hidden />}
          {control}
        </div>
      ) : label}
      {cell.description && <div className="paper-description">{cell.description}</div>}
      {conditionNote && (
        <div className="paper-note paper-condition" style={{ height: MM(TYPO.noteLineMm * Math.max(1, cell.conditionLines)), lineHeight: MM(TYPO.noteLineMm) }}>{conditionNote}</div>
      )}
      {!cell.inline && control !== null && (
        <div className="paper-control" style={cell.alignMm > 0 ? { marginTop: MM(cell.alignMm) } : undefined}>{control}</div>
      )}
      <ReasonLine prefix={t('paper.reasons_prefix')} labels={reasons} rowMm={metrics.checkRowMm} lines={cell.reasonLines} />
    </div>
  );
}
