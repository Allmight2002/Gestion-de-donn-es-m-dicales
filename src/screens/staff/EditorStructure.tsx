import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, ChevronRight, Ellipsis, ListTree, MoveVertical, Trash2 } from 'lucide-react';
import type { TemplateCommonLayout, TemplateField, TemplateSection } from '../../data/types';
import { groupFieldsBySection, sectionLabel } from '../../domain/templateSections';
import { fieldTypeLabel } from '../../domain/templateLabels';
import { useI18n } from '../../i18n/useI18n';
import { countKey } from '../../i18n/plural';
import { BottomSheet } from '../../components/BottomSheet';
import { Menu, MenuItem } from '../../components/Menu';
import { overflowFadeClass, useOverflowEdges } from '../../lib/useOverflowEdges';

/** Lignes construites d'un coup. Au-dela, l'ecran propose d'en afficher davantage. */
const PAGE_SIZE = 60;

export interface EditorGroup {
  key: string;
  label: string;
  parentKey: string | null;
  common: boolean;
  /** L67 : bloc repetable. Le sommaire doit l'annoncer — un groupe ne se saisit pas comme
   *  un bloc ordinaire, il se remplit ligne par ligne. */
  repeatable: boolean;
  fields: TemplateField[];
}

/** Editing also exposes empty sections. Common groups use the renderer's actual assignments. */
export function editorGroups(
  fields: TemplateField[], sections: TemplateSection[], layout: TemplateCommonLayout | undefined,
  t: Parameters<typeof sectionLabel>[0],
): EditorGroup[] {
  const rendered = groupFieldsBySection(fields, sections, layout);
  const repeatableKeys = new Set(sections.filter((section) => section.isRepeatable).map((section) => section.sectionKey));
  const groups = new Map<string, EditorGroup>();
  for (const group of rendered) groups.set(group.key, {
    key: group.key, label: sectionLabel(t, { sectionKey: group.key, label: group.label }),
    parentKey: group.parentSectionKey ?? null,
    common: group.key === '__common__' || group.key.startsWith('__common_group__:'),
    repeatable: repeatableKeys.has(group.key), fields: group.fields,
  });
  for (const section of sections) if (!groups.has(section.sectionKey)) groups.set(section.sectionKey, {
    key: section.sectionKey, label: sectionLabel(t, section), parentKey: section.parentSectionKey ?? null,
    common: false, repeatable: section.isRepeatable === true, fields: [],
  });
  for (const group of layout?.groups ?? []) {
    const key = `__common_group__:${group.key}`;
    if (!groups.has(key)) groups.set(key, { key, label: group.label, parentKey: null, common: true, repeatable: false, fields: [] });
  }
  if (!layout?.groups.length && !groups.has('__common__')) groups.set('__common__', {
    key: '__common__', label: t('section.common'), parentKey: null, common: true, repeatable: false, fields: [],
  });
  const roots = sections.filter((section) => !section.parentSectionKey)
    .sort((a, b) => a.displayOrder - b.displayOrder || a.sectionKey.localeCompare(b.sectionKey));
  const result: EditorGroup[] = [];
  const append = (key: string) => { const group = groups.get(key); if (group) { result.push(group); groups.delete(key); } };
  const appendDescendants = (parentKey: string, visited = new Set<string>()) => {
    if (visited.has(parentKey)) return;
    visited.add(parentKey);
    sections.filter((section) => section.parentSectionKey === parentKey)
      .sort((a, b) => a.displayOrder - b.displayOrder || a.sectionKey.localeCompare(b.sectionKey))
      .forEach((section) => { append(section.sectionKey); appendDescendants(section.sectionKey, visited); });
  };
  append('__common__');
  for (let anchor = 0; anchor <= roots.length; anchor++) {
    for (const common of layout?.groups ?? []) if (Math.min(common.anchor, roots.length) === anchor) append(`__common_group__:${common.key}`);
    const root = roots[anchor];
    if (!root) continue;
    append(root.sectionKey);
    appendDescendants(root.sectionKey);
  }
  return [...result, ...groups.values()];
}

/**
 * Voisine d'une variable pour « Monter » / « Descendre » : la variable precedente ou suivante
 * DANS SON GROUPE affiche (section, sous-section ou rubrique commune). `null` en tete ou en
 * fin de groupe, ou si la variable n'est dans aucun groupe.
 */
export function stepNeighbor(groups: readonly EditorGroup[], fieldId: string, delta: -1 | 1): string | null {
  for (const group of groups) {
    const index = group.fields.findIndex((field) => field.id === fieldId);
    if (index >= 0) return group.fields[index + delta]?.id ?? null;
  }
  return null;
}

export function EditorStructure({ groups, activeKey, onSelect, displayedFields, allFields, editable, busy,
  canReorder, onOpen, onMove, onStep, onDelete, onDrop, onRules, ruleCount, context, narrow = false,
  inUseDeletable = false,
}: {
  groups: EditorGroup[]; activeKey: string; onSelect: (key: string) => void;
  displayedFields: TemplateField[]; allFields: TemplateField[]; editable: boolean; busy: boolean;
  canReorder: boolean; onOpen: (field: TemplateField) => void; onMove: (field: TemplateField) => void;
  onStep: (id: string, direction: -1 | 1) => void; onDelete: (field: TemplateField) => void;
  onDrop: (fromId: string, toId: string) => void;
  onRules: (field?: TemplateField) => void; ruleCount: (field: TemplateField) => number;
  context: ReactNode;
  /** Audit UI mobile, lot 6 (5.13-A) : sous 768 px, sommaire en panneau bas, actions de ligne
   *  dans « ⋯ » et fleches reservees au mode « Réorganiser ». */
  narrow?: boolean;
  /** Une variable deja renseignee peut etre supprimee : ses valeurs sont retirees et
   *  journalisees cote serveur, la confirmation annonce le nombre de dossiers concernes. */
  inUseDeletable?: boolean;
}) {
  const { t, lang } = useI18n();
  // A largeur etroite, le sommaire passe AU-DESSUS de la liste : le laisser deroule imposerait
  // de franchir 24 entrees avant d'atteindre la premiere variable. Il s'ouvre donc a la demande
  // sur petit ecran, et reste deroule des qu'il tient dans sa colonne.
  const [outlineOpen, setOutlineOpen] = useState(
    () => typeof window === 'undefined' || !window.matchMedia
      || window.matchMedia('(min-width: 1024px)').matches,
  );
  const [outlineSheet, setOutlineSheet] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [childScroller, childEdges] = useOverflowEdges<HTMLDivElement>();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  // Une variable deja renseignee ne se supprime pas ici (« Modifier le formulaire ») : un
  // bouton simplement desactive ne disait rien, l'appui semblait ignore. L'appui affiche
  // desormais la raison sous la ligne.
  const [lockedNoticeId, setLockedNoticeId] = useState<string | null>(null);
  const deleteLocked = (field: TemplateField) => Boolean(field.inUse && !inUseDeletable);
  const requestDelete = (field: TemplateField) => {
    if (deleteLocked(field)) setLockedNoticeId(field.id);
    else onDelete(field);
  };
  const active = groups.find((group) => group.key === activeKey);
  // Index construits UNE fois par rendu de liste. Recherchés ligne par ligne, `groupOf`,
  // `pathOf` et le rang coûtaient chacun un parcours complet : sur 216 lignes, la sous-vue
  // « Toutes les variables » payait des dizaines de milliers de comparaisons par rendu, et le
  // moindre changement de filtre en payait deux fois plus.
  const pathByKey = useMemo(() => {
    const byKey = new Map(groups.map((group) => [group.key, group]));
    const pathFor = (key: string, visited = new Set<string>()): string => {
      const group = byKey.get(key);
      if (!group) return '';
      if (!group.parentKey || visited.has(group.parentKey)) return group.label;
      visited.add(group.key);
      const parent = pathFor(group.parentKey, visited);
      return parent ? `${parent} / ${group.label}` : group.label;
    };
    return new Map(groups.map((group) => [group.key, pathFor(group.key)]));
  }, [groups]);
  const childrenByParent = useMemo(() => {
    const index = new Map<string, EditorGroup[]>();
    for (const group of groups) if (group.parentKey) {
      const children = index.get(group.parentKey) ?? [];
      children.push(group);
      index.set(group.parentKey, children);
    }
    return index;
  }, [groups]);
  const fieldCountByKey = useMemo(() => {
    const counts = new Map<string, number>();
    const count = (key: string, visited = new Set<string>()): number => {
      if (visited.has(key)) return 0;
      visited.add(key);
      const group = groups.find((candidate) => candidate.key === key);
      if (!group) return 0;
      const total = group.fields.length + (childrenByParent.get(key) ?? [])
        .reduce((sum, child) => sum + count(child.key, new Set(visited)), 0);
      counts.set(key, total);
      return total;
    };
    for (const group of groups) count(group.key);
    return counts;
  }, [childrenByParent, groups]);
  const groupByFieldId = useMemo(() => {
    const index = new Map<string, EditorGroup>();
    for (const group of groups) for (const field of group.fields) index.set(field.id, group);
    return index;
  }, [groups]);
  const pathOf = (group: EditorGroup) => pathByKey.get(group.key) ?? group.label;
  const groupOf = (field: TemplateField) => groupByFieldId.get(field.id);
  const children = childrenByParent.get(activeKey) ?? [];
  // Les rubriques communes se selectionnent comme un bloc mais n'en sont pas : l'index les
  // tient a part pour qu'une metadonnee de presentation ne se lise jamais comme un bloc.
  const commonGroups = groups.filter((group) => !group.parentKey && group.common);
  const clinicalRoots = groups.filter((group) => !group.parentKey && !group.common);
  // Rendu BORNE. La mesure jsdom sur 216 variables (UX-14(d)) montre qu'une liste entiere
  // coute plusieurs secondes par rendu, et qu'un changement de filtre la paie deux fois. La
  // recherche et les filtres, eux, portent toujours sur TOUT le modele : seule la quantite de
  // lignes construites est bornee, et l'ecran dit combien il en rend et sur combien.
  const listKey = `${activeKey}|${displayedFields.length}`;
  const [window_, setWindow] = useState({ key: listKey, count: PAGE_SIZE });
  const shown = window_.key === listKey ? window_.count : PAGE_SIZE;
  const visibleFields = displayedFields.length > shown ? displayedFields.slice(0, shown) : displayedFields;
  const renderClinicalNode = (group: EditorGroup, select: (key: string) => void, depth = 0, visited = new Set<string>()): ReactNode => {
    if (visited.has(group.key)) return null;
    const nextVisited = new Set(visited).add(group.key);
    const descendants = childrenByParent.get(group.key) ?? [];
    const expanded = !collapsed.has(group.key);
    const count = fieldCountByKey.get(group.key) ?? group.fields.length;
    return <div key={group.key}>
      <div className="flex min-w-0 items-center" style={{ paddingLeft: depth ? `${depth * 1.25}rem` : undefined }}>
        {descendants.length > 0 && <button type="button" className="icon-button shrink-0" aria-label={`${t('editor.toggle_block')} · ${group.label}`}
          aria-expanded={expanded} onClick={() => setCollapsed((current) => { const next = new Set(current); if (next.has(group.key)) next.delete(group.key); else next.add(group.key); return next; })}>
          {expanded ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
        </button>}
        <button type="button" aria-current={activeKey === group.key ? 'page' : undefined}
          aria-label={`${group.label} · ${t(countKey('admin.variable_count', count, lang)).replace('{n}', String(count))}${group.repeatable ? ` · ${t('section.repeatable_badge')}` : ''}`}
          className={`flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded px-2 text-left text-sm ${activeKey === group.key ? 'bg-teal-100 font-semibold text-teal-900' : 'hover:bg-slate-100'}`}
          onClick={() => select(group.key)}>
          {/* Le marqueur est DANS le nom accessible ci-dessus : un groupe repetable ne se
              distingue pas que par la couleur. */}
          <span className="break-words">{group.label}{group.repeatable && <span aria-hidden className="ml-1 rounded bg-violet-100 px-1 text-[10px] font-semibold uppercase tracking-wide text-violet-800 dark:bg-violet-900/50 dark:text-violet-100">{t('section.repeatable_badge')}</span>}</span><span className="shrink-0 text-xs text-slate-500">{count}</span>
        </button>
      </div>
      {expanded && descendants.map((child) => renderClinicalNode(child, select, depth + 1, nextVisited))}
    </div>;
  };
  const outlineNav = (select: (key: string) => void) => (
    <nav aria-label={t('editor.outline')} className="space-y-1">
      <button type="button" className={`min-h-11 w-full rounded px-2 text-left text-sm ${activeKey === '' ? 'bg-teal-100 font-semibold text-teal-900' : 'hover:bg-slate-100'}`}
        aria-current={activeKey === '' ? 'page' : undefined} onClick={() => select('')}>
        {t('editor.all_variables')} <span className="text-xs">({allFields.length})</span>
      </button>
      {clinicalRoots.length > 0 && commonGroups.length > 0 && (
        <p className="mt-3 border-t border-slate-200 px-2 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {t('admin.sections')}
        </p>
      )}
      {clinicalRoots.map((root) => renderClinicalNode(root, select))}
      {commonGroups.length > 0 && (
        <div className="mt-3 border-t border-slate-200 pt-2">
          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
            {t('commonlayout.title')}
          </p>
          {commonGroups.map((root) => (
            <button key={root.key} type="button" aria-current={activeKey === root.key ? 'page' : undefined}
              aria-label={`${t('commonlayout.title')} · ${root.label} · ${t(countKey('admin.variable_count', root.fields.length, lang)).replace('{n}', String(root.fields.length))}`}
              className={`flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded px-2 text-left text-sm ${activeKey === root.key ? 'bg-sky-100 font-semibold text-sky-900 dark:bg-sky-900/40 dark:text-sky-100' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
              onClick={() => select(root.key)}>
              <span className="min-w-0 break-words">{root.label}</span><span className="shrink-0 text-xs text-slate-500">{root.fields.length}</span>
            </button>
          ))}
        </div>
      )}
    </nav>
  );
  // Sous 768 px, une ligne tient sur la largeur : libelle et type, nombre de regles, « ⋯ ».
  // Les fleches n'apparaissent qu'en mode « Réorganiser », ou la ligne ne porte qu'elles.
  const reorderMode = narrow && editable && reordering;
  const rowGrid = !narrow ? 'grid-cols-[minmax(0,1fr)_4rem_2.5rem_auto] sm:grid-cols-[minmax(0,1fr)_6rem_5rem_auto]'
    : reorderMode ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_2.75rem_2.75rem]';
  // Les fleches suivent l'ordre de la section affichee : la premiere variable d'une section ne
  // monte pas, la derniere ne descend pas, quelle que soit sa place dans la liste complete.
  const stepButtons = (field: TemplateField) => <>
    <button type="button" className="icon-button" disabled={busy || !canReorder || !stepNeighbor(groups, field.id, -1)} aria-label={`${t('admin.move_up')} · ${field.label}`} onClick={() => onStep(field.id, -1)}><ArrowUp size={16} aria-hidden /></button>
    <button type="button" className="icon-button" disabled={busy || !canReorder || !stepNeighbor(groups, field.id, 1)} aria-label={`${t('admin.move_down')} · ${field.label}`} onClick={() => onStep(field.id, 1)}><ArrowDown size={16} aria-hidden /></button>
    <button type="button" className="icon-button" disabled={busy || !canReorder} onClick={() => onMove(field)} aria-label={`${t('admin.move_variable')} · ${field.label}`}><MoveVertical size={16} aria-hidden /></button>
  </>;
  return <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
    {narrow ? outlineSheet && (
      <BottomSheet title={t('admin.section_index')} onClose={() => setOutlineSheet(false)}>
        {outlineNav((key) => { setOutlineSheet(false); onSelect(key); })}
      </BottomSheet>
    ) : (
    <details open={outlineOpen} onToggle={(event) => setOutlineOpen((event.currentTarget as HTMLDetailsElement).open)}
      className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-2 dark:bg-slate-900">
      <summary className="min-h-11 cursor-pointer px-2 py-3 text-sm font-semibold">{t('admin.section_index')}</summary>
      {outlineNav(onSelect)}
    </details>
    )}
    <div className="min-w-0">
      <div className="mb-4 border-b border-slate-200 pb-4">
        {/* Sur telephone, le chemin n'est rappele que s'il dit plus que le titre. */}
        {active && (!narrow || pathOf(active) !== active.label) && <p className="mb-1 text-xs text-slate-500">{pathOf(active)}</p>}
        <div className="flex items-start justify-between gap-2">
          <h3 id="editor-structure-heading" tabIndex={-1} className="min-w-0 text-lg font-semibold">{active?.label ?? t(activeKey ? 'editor.selection_unavailable' : 'editor.all_variables')}</h3>
          {/* Sous 768 px, l'index des sections s'ouvre en panneau bas depuis le titre du bloc :
              il ne repousse plus la premiere variable. */}
          {narrow && (
            <button type="button" className="btn-secondary -my-1 shrink-0 px-3" aria-haspopup="dialog" onClick={() => setOutlineSheet(true)}>
              <ListTree size={16} aria-hidden /> {t('admin.section_index')}
            </button>
          )}
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <p className="text-sm text-slate-500">{t(countKey('admin.variable_count', displayedFields.length, lang)).replace('{n}', String(displayedFields.length))}</p>
          {/* 5.13-A : les fleches ne s'affichent qu'en mode « Réorganiser ». */}
          {narrow && editable && displayedFields.length > 0 && (
            <button type="button" className="btn-ghost -my-1 shrink-0 px-3" aria-pressed={reordering} onClick={() => setReordering((current) => !current)}>
              {reordering ? <><Check size={16} aria-hidden /> {t('editor.reorder_done')}</> : <><ArrowUpDown size={16} aria-hidden /> {t('editor.reorder')}</>}
            </button>
          )}
        </div>
        {active?.repeatable && (
          <p className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-lg bg-violet-50 px-2 py-1 text-xs font-medium text-violet-900 dark:bg-violet-900/40 dark:text-violet-100">
            <span className="rounded bg-violet-200 px-1 uppercase tracking-wide dark:bg-violet-800">{t('section.repeatable_badge')}</span>
            {t('section.repeatable_outline_hint')}
          </p>
        )}
        {/* Une rubrique commune n'a pas de condition : elle le dit au lieu de laisser la
            ligne vide. */}
        {active && <div className="mt-3 flex flex-wrap items-start justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="min-w-0 space-y-1">
            {active.common ? <p className="text-sm text-slate-500">{t('editor.common_hint')}</p> : context}
          </div>
          <button type="button" className="shrink-0 text-sm font-medium text-teal-700 underline underline-offset-2" onClick={() => onRules()}>
            {active.common ? t('admin.rules_open_space') : t('editor.section_rules')}
          </button>
        </div>}
        {/* Sur telephone, les sous-sections tiennent sur une rangee qui defile. */}
        {children.length > 0 && <div ref={childScroller} className={narrow ? `-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 ${overflowFadeClass(childEdges)}` : 'mt-4 flex flex-wrap gap-2'} aria-label={t('editor.subsections')}>
          {/* L72b — un groupe enfant se distingue ici aussi de ses sous-sections voisines,
              et le marqueur fait partie de son nom accessible. */}
          {children.map((child) => <button key={child.key} type="button" className={`btn-secondary${narrow ? ' shrink-0 whitespace-nowrap' : ''}`} onClick={() => onSelect(child.key)}
            aria-label={child.repeatable ? `${child.label} · ${t('section.repeatable_badge')} · ${t(countKey('admin.variable_count', fieldCountByKey.get(child.key) ?? child.fields.length, lang)).replace('{n}', String(fieldCountByKey.get(child.key) ?? child.fields.length))}` : undefined}>
            {child.label}{child.repeatable && <span aria-hidden className="ml-1 rounded bg-violet-100 px-1 text-[10px] font-semibold uppercase tracking-wide text-violet-800 dark:bg-violet-900/50 dark:text-violet-100">{t('section.repeatable_badge')}</span>} <span className="text-xs">({fieldCountByKey.get(child.key) ?? child.fields.length})</span>
          </button>)}
        </div>}
      </div>
      <div role="table" aria-label={t('admin.variables')} className="divide-y divide-slate-200 dark:divide-slate-700 border-y border-slate-200">
        <div role="row" className={`grid ${rowGrid} items-center gap-2 py-2 text-xs text-slate-500${narrow ? ' sr-only' : ''}`}>
          <span role="columnheader">{t('admin.label')}</span>
          {!narrow && <span role="columnheader">{t('admin.type')}</span>}
          {!reorderMode && <span role="columnheader">{t('admin.rules')}</span>}
          <span role="columnheader" className={editable ? undefined : 'sr-only'}>{t('common.actions')}</span>
        </div>
        <div role="rowgroup" className="divide-y divide-slate-100 dark:divide-slate-800">
          {visibleFields.map((field) => {
            const group = groupOf(field);
            return <div key={field.id} id={`template-field-${field.id}`} role="row"
              draggable={editable && canReorder && !busy} onDragStart={() => setDragId(field.id)}
              onDragOver={editable && canReorder && !busy ? (event) => event.preventDefault() : undefined}
              onDrop={() => { if (dragId && editable && canReorder && !busy) onDrop(dragId, field.id); setDragId(null); }}
              className="py-2">
              <div className={`grid ${rowGrid} items-center gap-2`}>
                <div role="cell" className="min-w-0">
                  <button type="button" className="min-h-11 w-full break-words text-left text-sm font-medium text-slate-900 hover:text-teal-700 dark:text-slate-100"
                    aria-label={`${t(editable ? 'admin.edit_variable' : 'editor.view_variable')} · ${field.label}`} onClick={() => onOpen(field)}>{field.label}</button>
                  {!activeKey && group && <p className="text-xs text-slate-500">{pathOf(group)}</p>}
                  {narrow && <p className="text-xs text-slate-500">{fieldTypeLabel(t, field.type)}</p>}
                </div>
                {!narrow && <span role="cell" className="break-words text-xs text-slate-500">{fieldTypeLabel(t, field.type)}</span>}
                {!reorderMode && <div role="cell"><button type="button" className="min-h-11 px-2 text-sm text-teal-700" aria-label={`${t('admin.rules')} · ${field.label}`} onClick={() => onRules(field)}>{ruleCount(field)}</button></div>}
                {/* Les actions restent DANS l'arbre d'accessibilite : repliees derriere un
                    <details> par ligne, monter/descendre/deplacer/supprimer deviennent
                    invisibles au clavier et aux technologies d'assistance. Sur telephone, le menu
                    « ⋯ » les rend a la demande, comme les autres listes (D9). */}
                <div role="cell" className={narrow ? 'flex items-center justify-end gap-0.5' : 'flex max-w-[5.5rem] flex-wrap items-center gap-0.5 sm:max-w-none sm:flex-nowrap sm:gap-1'}>
                  {editable && (!narrow ? <>
                    {stepButtons(field)}
                    <button type="button" className={`icon-button text-red-600${deleteLocked(field) ? ' opacity-50' : ''}`} disabled={busy} aria-disabled={deleteLocked(field) || undefined} aria-label={`${t('admin.delete')} · ${field.label}`} title={deleteLocked(field) ? t('admin.field_delete_locked') : t('admin.delete')} onClick={() => requestDelete(field)}><Trash2 size={16} aria-hidden /></button>
                  </> : reorderMode ? stepButtons(field) : (
                    <Menu
                      triggerLabel={`${t('common.actions')} · ${field.label}`}
                      triggerClassName="icon-button h-11 w-11"
                      triggerContent={<Ellipsis size={18} aria-hidden />}
                      panelClassName="card absolute right-0 z-10 mt-2 w-56 space-y-1 p-2 shadow-lg"
                    >
                      <MenuItem onSelect={() => onMove(field)} disabled={busy || !canReorder}>
                        <MoveVertical size={16} aria-hidden /> {t('admin.move_variable')}
                      </MenuItem>
                      <MenuItem onSelect={() => requestDelete(field)} disabled={busy}
                        className="btn-ghost w-full justify-start text-red-600">
                        <Trash2 size={16} aria-hidden /> {t('admin.delete')}
                      </MenuItem>
                      {field.inUse && !inUseDeletable && <p className="px-3 pb-1 text-xs text-slate-500">{t('admin.field_delete_locked')}</p>}
                    </Menu>
                  ))}
                </div>
              </div>
              {lockedNoticeId === field.id && deleteLocked(field) && (
                <p role="status" className="mt-1 text-xs text-amber-800 dark:text-amber-300">{t('admin.field_delete_locked')}</p>
              )}
            </div>;
          })}
        </div>
      </div>
      {displayedFields.length > visibleFields.length && (
        <div className="flex flex-wrap items-center gap-3 py-3">
          <button type="button" className="btn-secondary"
            onClick={() => setWindow({ key: listKey, count: shown + PAGE_SIZE })}>
            {t('editor.show_more')}
          </button>
          <p className="text-xs text-slate-500" aria-live="polite">
            {t('editor.shown_limited')
              .replace('{shown}', String(visibleFields.length))
              .replace('{total}', String(displayedFields.length))}
          </p>
        </div>
      )}
      {displayedFields.length === 0 && <p className="py-6 text-sm text-slate-500">{t('admin.no_matching_variables')}</p>}
    </div>
  </div>;
}
