import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Printer, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import type { MessageKey } from '../../i18n/messages';
import type { TemplateField, TemplateSection, TemplateVersion, ValidationRule } from '../../data/types';
import { sectionLabel } from '../../domain/templateSections';
import { paperLabels } from '../../domain/paperLabels';
import {
  MAX_PAPER_OCCURRENCES,
  PAPER_TYPOGRAPHY as TYPO,
  buildPaperDocument,
  paperDensityMetrics,
  type DensityMetrics,
  type PaperCell,
  type PaperDensity,
  type PaperDocument,
  type PaperGeometry,
  type PaperHeading,
  type PaperOrientation,
  type PaperScope,
} from '../../domain/paperLayout';
import {
  PAGE_CODE_BOX_MM, PAGE_CODE_LABEL_MM, buildMarkedDocument, canPrintMarkers, pageCodeRect, pageMarkers,
  type MarkedLayoutSettings, type PaperLocale,
} from '../../domain/paperReading';
import type { RectMm } from '../../domain/paperScan';
import { ARUCO_4X4_250, type MarkerSpec } from '../../domain/paperScan';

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
/** Pixels CSS dans un millimetre (96 px par pouce). */
const PX_PER_MM = 96 / 25.4;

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

export { conditionText } from '../../domain/paperLabels';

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
  // Reperes de lecture automatique : la photo de la feuille remplie pourra etre lue par le poste
  // de curation. Ils figent les reglages qu'une photo ne permettrait pas de retrouver.
  const [withMarkers, setWithMarkers] = useState(false);
  // Les reglages restent replies : sur telephone, ils prenaient la place de la feuille.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const backRef = useRef<HTMLButtonElement>(null);
  const sheetsRef = useRef<HTMLDivElement>(null);
  /** Largeur libre pour une feuille, en px ; 0 tant qu'elle n'est pas mesuree. */
  const [room, setRoom] = useState(0);

  const labels = useMemo(() => paperLabels(t, fields), [t, fields]);
  const markedSettings = useMemo<MarkedLayoutSettings>(() => ({
    scope,
    density,
    orientation: orientation === 'landscape' ? 'landscape' : 'portrait',
    locale: (lang === 'en' ? 'en' : 'fr') as PaperLocale,
  }), [scope, density, orientation, lang]);
  const markedDocument = useMemo(() => (withMarkers
    ? buildMarkedDocument({ fields, sections: sections ?? null, rules, commonLayout: version.commonLayout ?? null }, markedSettings, labels)
    : null), [withMarkers, fields, sections, rules, version.commonLayout, markedSettings, labels]);
  const plainDocument = useMemo<PaperDocument>(() => buildPaperDocument({
    fields,
    sections: sections ?? null,
    rules,
    commonLayout: version.commonLayout ?? null,
    scope,
    encounterType: encounterType === '' ? null : encounterType,
    profile: { density, orientation },
    occurrences,
    labels,
  }), [fields, sections, rules, version.commonLayout, scope, encounterType, density, orientation, occurrences, labels]);
  const markersPrintable = markedDocument !== null && canPrintMarkers(markedDocument);
  const document = markersPrintable && markedDocument ? markedDocument : plainDocument;
  // Formulaire de plusieurs pages avec reperes : case « code patient » en haut de chaque page.
  const codeRect = markersPrintable ? pageCodeRect(document) : null;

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
      if (event.key !== 'Escape') return;
      // Echap referme d'abord les reglages, puis le formulaire papier.
      if (settingsOpen) setSettingsOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, settingsOpen]);

  // Une feuille A4 est plus large qu'un telephone : a l'ecran, elle est reduite pour tenir
  // entiere dans la largeur. L'impression ignore cette reduction (index.css).
  useLayoutEffect(() => {
    const node = sheetsRef.current;
    if (!node) return undefined;
    const measure = () => {
      const style = window.getComputedStyle(node);
      setRoom(node.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const { geometry, pages } = document;
  const summary = (pages.length === 1 ? t('paper.summary_one') : t('paper.summary')).replace('{pages}', String(pages.length));
  const sheetWidthPx = geometry.widthMm * PX_PER_MM;
  const scale = room > 0 && room < sheetWidthPx ? room / sheetWidthPx : 1;
  const sheetVars: (CSSProperties & { '--paper-transform'?: string }) | undefined = scale < 1
    ? { '--paper-transform': `scale(${scale})` }
    : undefined;
  const oversized = document.warnings.some((warning) => warning.code === 'oversized');
  const title = templateName?.trim() || t('paper.title');
  const metrics = paperDensityMetrics(document.profile.density);

  const select = (id: string, label: string, value: string, onChange: (next: string) => void, options: [string, string][]) => (
    <label htmlFor={id} className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className="input min-h-11 px-2 py-1 text-sm">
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
        <div className="mx-auto flex max-w-5xl flex-col gap-1">
          <div className="flex items-center gap-2">
            <button ref={backRef} type="button" onClick={onClose} aria-label={t('paper.back')} className="icon-button shrink-0">
              <ArrowLeft size={18} aria-hidden />
            </button>
            <div className="min-w-0 flex-1">
              <h2 id="paper-print-title" className="truncate text-base font-semibold tracking-tight">{t('paper.title')}</h2>
              <p role="status" data-paper-summary className="text-xs text-slate-600 dark:text-slate-300">{summary}</p>
            </div>
            <button type="button" onClick={() => window.print()} className="btn-primary min-h-11 shrink-0 px-3">
              <Printer size={16} aria-hidden /> {t('paper.print')}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
              <input type="checkbox" checked={withMarkers} onChange={(event) => setWithMarkers(event.target.checked)} data-paper-markers-toggle />
              {t('paper.markers')}
            </label>
            <button
              type="button"
              onClick={() => setSettingsOpen((open) => !open)}
              aria-expanded={settingsOpen}
              aria-controls="paper-settings"
              className="btn-ghost min-h-11 shrink-0 px-2"
            >
              <SlidersHorizontal size={16} aria-hidden /> {t('paper.settings')}
            </button>
          </div>
          {settingsOpen && (
            <div id="paper-settings" className="paper-settings grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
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
              {!markersPrintable && scope !== 'patient' && select('paper-encounter-type', t('paper.encounter_type'), encounterType, setEncounterType, [
                ['', t('paper.encounter_type_all')],
                ...encounterTypes.map((type): [string, string] => [type, t(`encountertype.${type}` as MessageKey)]),
              ])}
              {!markersPrintable && document.repeatableGroups.map((group) => select(
                `paper-occurrences-${group.sectionKey}`,
                t('paper.occurrences').replace('{block}', group.label ?? group.sectionKey),
                String(group.occurrences),
                (next) => setOccurrences((current) => ({ ...current, [group.sectionKey]: Number(next) })),
                Array.from({ length: MAX_PAPER_OCCURRENCES }, (_, index): [string, string] => [String(index + 1), String(index + 1)]),
              ))}
              <p className="col-span-2 w-full text-xs text-slate-500 dark:text-slate-400">{t('paper.settings_hint')}</p>
            </div>
          )}
          {withMarkers && !markersPrintable && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              {t('paper.markers_too_many_pages')}
            </p>
          )}
          {oversized && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              {t('paper.oversized')}
            </p>
          )}
          {document.fieldKeys.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-300">{t('paper.empty')}</p>}
        </div>
      </div>

      <div ref={sheetsRef} className="paper-sheets" style={sheetVars}>
        {pages.map((page) => (
          // Le cadre reserve a l'ecran la place de la feuille reduite ; il disparait a l'impression.
          <div key={page.number} className="paper-frame" style={{ width: MM(geometry.widthMm * scale), height: MM(geometry.heightMm * scale) }}>
            <div
              className="paper-sheet"
              data-paper-page={page.number}
              style={{ width: MM(geometry.widthMm), height: MM(geometry.heightMm) }}
            >
              {markersPrintable && pageMarkers(markedSettings, document, page).map((marker) => <ArucoMarker key={marker.id} marker={marker} />)}
              <PageFrame geometry={geometry} title={title} pageNumber={page.number} pageCount={pages.length} versionNumber={version.versionNumber} lang={lang} codeRect={codeRect} />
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
          </div>
        ))}
      </div>
    </div>,
    window.document.body,
  );
}

function PageFrame({ geometry, title, pageNumber, pageCount, versionNumber, lang, codeRect }: {
  geometry: PaperGeometry;
  title: string;
  pageNumber: number;
  pageCount: number;
  versionNumber: number;
  lang: string;
  codeRect: RectMm | null;
}) {
  const { t } = useI18n();
  const band: CSSProperties = { left: MM(geometry.marginMm), width: MM(geometry.contentWidthMm) };
  return (
    <>
      {codeRect && (
        <>
          {/* Le libelle reste hors de la case : seule la case est lue, et jamais un nom. */}
          <span
            className="paper-code-label"
            style={{ left: MM(codeRect.x - PAGE_CODE_LABEL_MM), top: MM(codeRect.y), width: MM(PAGE_CODE_LABEL_MM - 1), height: MM(codeRect.h) }}
          >
            {t('paper.page_code')}
          </span>
          <div className="paper-code-box" data-paper-code style={{ left: MM(codeRect.x), top: MM(codeRect.y), width: MM(codeRect.w), height: MM(codeRect.h) }} />
        </>
      )}
      <div
        className="paper-header"
        style={{
          ...band, top: MM(geometry.marginMm), height: MM(geometry.headerMm),
          ...(codeRect ? { paddingRight: MM(PAGE_CODE_BOX_MM + PAGE_CODE_LABEL_MM + 1) } : {}),
        }}
      >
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

/** Repere ArUco 4x4 dessine module par module, au millimetre exact du modele. */
function ArucoMarker({ marker }: { marker: MarkerSpec }) {
  const bits = ARUCO_4X4_250[marker.id];
  return (
    <svg
      className="paper-marker"
      data-paper-marker={marker.id}
      aria-hidden
      viewBox="0 0 6 6"
      shapeRendering="crispEdges"
      style={{ position: 'absolute', left: MM(marker.xMm), top: MM(marker.yMm), width: MM(marker.sizeMm), height: MM(marker.sizeMm) }}
    >
      <rect x={0} y={0} width={6} height={6} fill="#fff" />
      {Array.from(bits).map((bit, index) => (bit === '1'
        ? <rect key={index} x={index % 6} y={Math.floor(index / 6)} width={1} height={1} fill="#000" />
        : null))}
    </svg>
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
