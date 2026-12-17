#!/usr/bin/env node
// NUM-0 — carte des zones d'un formulaire papier FICTIF, pour le banc d'essai de lecture.
//
// Le script calcule les pages avec le VRAI modele PAP-1 (`buildPaperDocument`) sur un cas
// fictif de `src/test/fixtures/paperForms.ts`, puis ecrit en millimetres, pour chaque page :
//   - quatre reperes ArUco dans les coins (page p -> identifiants 4(p-1) a 4(p-1)+3) ;
//   - chaque zone de champ (position, type, bornes, options, raisons de valeur manquante) ;
//   - les titres, pour que `scripts/num0/render.py` dessine une feuille lisible.
// Les positions suivent celles du rendu PAP-2 (`PaperPrintView`), qui place chaque element a
// l'endroit calcule par le modele.
//
// Aucune donnee reelle, aucun serveur, aucune ecriture hors du fichier de sortie.
//
// Usage :
//   node scripts/num0-zones.mjs [--cas court] [--densite compact] [--out test-results/num0/zones-court.json]

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { runnerImport } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Marge de 12 mm : les reperes (6 mm) tiennent a 4 mm du bord, hors de la zone non imprimable
// de la plupart des imprimantes, et gardent 2 mm de blanc avant l'en-tete.
const MARGIN_MM = 12;
const MARKER_MM = 6;
const MARKER_OFFSET_MM = 4;

const { values } = parseArgs({
  options: {
    cas: { type: 'string', default: 'court' },
    densite: { type: 'string', default: 'compact' },
    out: { type: 'string' },
  },
});
if (!['compact', 'comfortable'].includes(values.densite)) throw new Error(`Densite inconnue : ${values.densite}`);

const load = async (path) => (await runnerImport(path, { root: ROOT, configFile: false, logLevel: 'error' })).module;
const { buildPaperDocument } = await load('/src/domain/paperLayout.ts');
const { paperFormCase, PAPER_FORM_CASES } = await load('/src/test/fixtures/paperForms.ts');
const { messages } = await load('/src/i18n/messages.fr.ts');

if (!PAPER_FORM_CASES.some((entry) => entry.key === values.cas)) throw new Error(`Cas inconnu : ${values.cas}`);
const entry = paperFormCase(values.cas);
const fr = messages.fr ?? messages;
const t = (key) => fr[key] ?? key;

const document = buildPaperDocument({
  fields: entry.fields,
  sections: entry.sections ?? null,
  rules: entry.rules,
  commonLayout: entry.version.commonLayout ?? null,
  scope: 'both',
  encounterType: null,
  profile: { density: values.densite, orientation: 'portrait', marginMm: MARGIN_MM },
  labels: { yes: t('common.yes'), no: t('common.no'), missingReason: (code) => t(`missing.${code}`) },
});

const fieldByKey = new Map(entry.fields.map((field) => [field.fieldKey, field]));
const g = document.geometry;
const top = g.marginMm + g.headerMm;
const round = (value) => Math.round(value * 100) / 100;

function markers(pageNumber) {
  const base = 4 * (pageNumber - 1);
  const far = (size) => size - MARKER_OFFSET_MM - MARKER_MM;
  return [
    { id: base, corner: 'haut-gauche', xMm: MARKER_OFFSET_MM, yMm: MARKER_OFFSET_MM },
    { id: base + 1, corner: 'haut-droite', xMm: far(g.widthMm), yMm: MARKER_OFFSET_MM },
    { id: base + 2, corner: 'bas-droite', xMm: far(g.widthMm), yMm: far(g.heightMm) },
    { id: base + 3, corner: 'bas-gauche', xMm: MARKER_OFFSET_MM, yMm: far(g.heightMm) },
  ].map((marker) => ({ ...marker, sizeMm: MARKER_MM }));
}

function cellZone(cell, rowTopMm) {
  const field = fieldByKey.get(cell.fieldKey);
  const choices = cell.presentation === 'yes_no'
    ? [{ value: true, label: t('common.yes'), kind: 'option' }, { value: false, label: t('common.no'), kind: 'option' }]
    : cell.options.map((option) => ({ value: option.valueKey, label: option.label, kind: 'option' }));
  for (const code of cell.missingReasons) choices.push({ value: code, label: t(`missing.${code}`), kind: 'missing_reason' });
  return {
    fieldKey: cell.fieldKey,
    label: cell.label,
    type: cell.type,
    presentation: cell.presentation,
    unit: cell.unit,
    required: cell.required,
    minValue: field?.minValue ?? null,
    maxValue: field?.maxValue ?? null,
    choices,
    optionColumns: cell.optionColumns,
    reasonColumns: cell.reasonColumns,
    answerLines: cell.answerLines,
    inline: cell.inline,
    description: cell.description,
    part: cell.part,
    occurrence: cell.occurrence,
    xMm: round(g.marginMm + cell.startUnit * g.unitMm),
    yMm: round(top + rowTopMm),
    wMm: round(cell.span * g.unitMm - 2),
    hMm: round(cell.heightMm),
  };
}

const pages = document.pages.map((page) => ({
  page: page.number,
  widthMm: g.widthMm,
  heightMm: g.heightMm,
  markers: markers(page.number),
  headings: page.items.filter((item) => item.kind === 'heading').map((heading) => ({
    level: heading.level,
    label: heading.label ?? (heading.level === 'scope' ? heading.key : ''),
    xMm: g.marginMm,
    yMm: round(top + heading.topMm),
    hMm: round(heading.heightMm),
  })),
  cells: page.items.filter((item) => item.kind === 'row').flatMap((row) => row.cells.map((cell) => cellZone(cell, row.topMm))),
}));

const zoneMap = {
  format: 'num0-zones/1',
  note: 'Formulaire FICTIF pour le banc d\'essai NUM-0. Aucune donnee reelle.',
  case: values.cas,
  title: entry.label,
  versionNumber: entry.version.versionNumber,
  density: values.densite,
  marginMm: g.marginMm,
  headerMm: g.headerMm,
  footerMm: g.footerMm,
  markerDictionary: 'DICT_4X4_250',
  pages,
};

const out = resolve(ROOT, values.out ?? `test-results/num0/zones-${values.cas}.json`);
await mkdir(dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(zoneMap, null, 2)}\n`);
const cellCount = pages.reduce((sum, page) => sum + page.cells.length, 0);
console.log(`${out} : ${pages.length} page(s), ${cellCount} zone(s).`);
process.exit(0);
