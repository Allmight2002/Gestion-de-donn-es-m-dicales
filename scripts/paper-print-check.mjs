#!/usr/bin/env node
// PAP-2 — preuve NAVIGATEUR et preuve PDF du formulaire papier.
//
// Le script ouvre `paper-print-harness.html` (le vrai `FormPreview`, sur les cas fictifs de
// `src/test/fixtures/paperForms.ts` et sur le cas `repetable` de PAP-5) dans Chromium et joue
// le parcours reel :
//
//   1. clic sur « Imprimer le formulaire » ;
//   2. pour chaque reglage (compact, confortable, portrait, paysage), lecture des pages
//      ANNONCEES par l'ecran et de leur contenu dans l'ordre ;
//   3. impression en PDF par Chromium (media `print`, taille de page CSS `@page`), puis
//      comparaison : meme nombre de pages, meme format A4 dans la bonne orientation, et sur
//      chaque page du PDF le meme numero de page et les memes premieres et dernieres questions
//      que la page affichee (lecture du texte par `pdftotext` quand il est installe) ;
//   4. controle que le bouton « Imprimer » appelle bien l'impression du navigateur ;
//   5. releve des requetes reseau et des stockages locaux pendant tout le parcours : aucune
//      requete hors du serveur de developpement, aucun stockage modifie ;
//   6. PAP-5, cas `repetable` seulement : chaque reglage est rejoue avec plusieurs nombres
//      d'occurrences par bloc repetable, et chaque page du PDF doit porter les memes titres
//      d'occurrence (y compris ceux repetes en haut d'une page) et la meme case « Aucune
//      occurrence » que la page affichee.
//
// Ce que le script ne prouve pas : le rendu d'un pilote d'imprimante reel, ni celui d'un autre
// navigateur que Chromium. Les PDF de controle sont FICTIFS et restent sous `test-results/`
// (non versionne).
//
// Usage :
//   node scripts/paper-print-check.mjs [--cas court,moyen,volumineux] [--out-dir test-results/pap-2]
//   node scripts/paper-print-check.mjs --cas repetable --out-dir test-results/pap-5

/* global document, window, indexedDB */

import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CASES = ['court', 'moyen', 'volumineux', 'repetable'];
const DEFAULT_CASES = ['court', 'moyen', 'volumineux'];
/** PAP-5 : nombres d'occurrences rejoues sur le cas `repetable` (une, quelques-unes, le maximum). */
const OCCURRENCE_RUNS = [
  { lesions: 1, traitements: 1 },
  { lesions: 3, traitements: 2 },
  { lesions: 10, traitements: 10 },
];
const SETTINGS = [
  { density: 'compact', orientation: 'auto' },
  { density: 'comfortable', orientation: 'auto' },
  { density: 'compact', orientation: 'portrait' },
  { density: 'compact', orientation: 'landscape' },
  { density: 'comfortable', orientation: 'landscape' },
];
const A4_PT = { short: 595.28, long: 841.89 };

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const BASE_URL = process.env.PAPER_PRINT_URL ?? 'http://127.0.0.1:5173';
const OUT_DIR = resolve(ROOT, argValue('--out-dir', 'test-results/pap-2'));
const SELECTED = argValue('--cas', DEFAULT_CASES.join(',')).split(',').map((value) => value.trim()).filter(Boolean);
for (const key of SELECTED) if (!CASES.includes(key)) throw new Error(`Cas inconnu : ${key}`);

async function serverAlive(url) {
  try {
    return (await fetch(url, { method: 'GET' })).ok;
  } catch {
    return false;
  }
}

async function startDevServer() {
  const child = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '5173'], {
    cwd: ROOT, stdio: 'ignore', shell: process.platform === 'win32',
  });
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await serverAlive(BASE_URL)) return child;
    await new Promise((done) => setTimeout(done, 1000));
  }
  child.kill();
  throw new Error(`Le serveur de developpement n'a pas repondu sur ${BASE_URL}.`);
}

/** Nombre de pages et format de chaque page, lus dans le PDF produit par Chromium. */
function pdfPages(buffer) {
  const text = buffer.toString('latin1');
  const counts = [...text.matchAll(/\/Type\s*\/Pages[\s\S]{0,400}?\/Count\s+(\d+)/g)].map((m) => Number(m[1]));
  const objects = [...text.matchAll(/\/Type\s*\/Page(?![s])/g)].length;
  const declared = counts.length > 0 ? Math.max(...counts) : null;
  if (declared !== null && objects > 0 && declared !== objects) {
    throw new Error(`Nombre de pages ambigu dans le PDF : /Count=${declared}, objets=${objects}.`);
  }
  const boxes = [...text.matchAll(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/g)]
    .map((m) => ({ width: Number(m[3]) - Number(m[1]), height: Number(m[4]) - Number(m[2]) }));
  return { count: declared ?? objects, boxes };
}

let pdftotextAvailable = true;
/** Texte d'une page du PDF, espaces normalises ; null quand `pdftotext` est absent. */
function pdfPageText(path, pageNumber) {
  if (!pdftotextAvailable) return null;
  try {
    const out = execFileSync('pdftotext', ['-f', String(pageNumber), '-l', String(pageNumber), path, '-'], { encoding: 'utf8' });
    return out.replace(/\s+/g, ' ').trim();
  } catch {
    pdftotextAvailable = false;
    return null;
  }
}

const normalize = (value) => value.replace(/\s+/g, ' ').trim();

/** Pages annoncees et contenu, lus dans le DOM de l'ecran papier. */
async function announced(page) {
  return page.evaluate(() => {
    const normalizeText = (value) => value.replace(/\s+/g, ' ').trim();
    const root = document.querySelector('.paper-print-root');
    const sheets = [...document.querySelectorAll('[data-paper-page]')];
    const overflows = [];
    for (const node of document.querySelectorAll('.paper-cell, .paper-heading')) {
      const box = node.getBoundingClientRect();
      // Un descendant qui deborde de sa cellule chevaucherait la question voisine.
      for (const child of node.querySelectorAll('*')) {
        const inner = child.getBoundingClientRect();
        if (inner.width === 0 && inner.height === 0) continue;
        if (inner.bottom > box.bottom + 1 || inner.right > box.right + 1) {
          overflows.push(node.getAttribute('data-field-key') ?? `titre:${node.getAttribute('data-heading-key')}`);
          break;
        }
      }
    }
    // Les textes sur une seule ligne (titres, mentions, cases) sont coupes s'ils sont trop longs :
    // une coupure ferait perdre une partie du libelle sur le papier.
    const truncated = [];
    for (const node of document.querySelectorAll('.paper-heading-title, .paper-note, .paper-check, .paper-header-title, .paper-inline > .paper-label')) {
      if (node.scrollWidth > node.clientWidth + 1) truncated.push(normalizeText(node.textContent ?? ''));
    }
    return {
      pages: Number(root?.getAttribute('data-paper-pages')),
      truncated: [...new Set(truncated)],
      orientation: root?.getAttribute('data-paper-orientation'),
      summary: document.querySelector('[data-paper-summary]')?.textContent ?? '',
      overflows: [...new Set(overflows)],
      sheets: sheets.map((sheet) => {
        const cells = [...sheet.querySelectorAll('[data-field-key]')];
        const label = (cell) => cell.querySelector('.paper-label')?.textContent?.replace(/\s*\*$/, '') ?? '';
        return {
          number: Number(sheet.getAttribute('data-paper-page')),
          pageLabel: sheet.querySelector('[data-paper-page-label]')?.textContent ?? '',
          widthPx: sheet.getBoundingClientRect().width,
          heightPx: sheet.getBoundingClientRect().height,
          fieldKeys: cells.map((cell) => cell.getAttribute('data-field-key')),
          // PAP-5 : titres d'occurrence et case « Aucune occurrence » attendus sur cette page.
          occurrenceTitles: [...sheet.querySelectorAll('.paper-heading-occurrence .paper-heading-title')]
            .map((node) => normalizeText(node.textContent ?? '')),
          noneBoxes: [...sheet.querySelectorAll('[data-paper-repeatable] .paper-check')]
            .map((node) => normalizeText(node.textContent ?? '')),
          first: cells.length > 0 ? label(cells[0]) : null,
          last: cells.length > 0 ? label(cells[cells.length - 1]) : null,
        };
      }),
    };
  });
}

async function storageSnapshot(page) {
  return page.evaluate(async () => {
    const dump = (store) => JSON.stringify(Object.keys(store).sort().map((key) => [key, store.getItem(key)]));
    const databases = typeof indexedDB.databases === 'function'
      ? (await indexedDB.databases()).map((db) => `${db.name}@${db.version}`).sort()
      : [];
    return { local: dump(localStorage), session: dump(sessionStorage), databases };
  });
}

async function run() {
  const started = await serverAlive(BASE_URL) ? null : await startDevServer();
  await mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  const results = [];
  let failures = 0;
  const fail = (message) => {
    failures += 1;
    process.stdout.write(`  ECHEC : ${message}\n`);
  };
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    for (const caseKey of SELECTED) {
      await page.goto(`${BASE_URL}/paper-print-harness.html?cas=${caseKey}`, { waitUntil: 'networkidle' });
      await page.waitForSelector(`[data-paper-case="${caseKey}"]`, { timeout: 60_000 });
      const before = await storageSnapshot(page);

      // Tout ce qui part pendant le parcours, a partir d'ici : ouverture, reglages, impression.
      const requests = [];
      const onRequest = (request) => requests.push({ url: request.url(), method: request.method() });
      page.on('request', onRequest);

      await page.getByRole('button', { name: 'Imprimer le formulaire' }).click();
      await page.waitForSelector('.paper-print-root [data-paper-page]');
      await page.screenshot({ path: join(OUT_DIR, `pap2-${caseKey}-ecran.png`) });

      // Le bouton « Imprimer » appelle l'impression du navigateur (la boite elle-meme ne peut
      // pas etre pilotee : Chromium produit le PDF par le meme moteur d'impression).
      await page.evaluate(() => {
        window.__printCalls = 0;
        window.print = () => { window.__printCalls += 1; };
      });
      await page.getByRole('button', { name: 'Imprimer', exact: true }).click();
      const printCalls = await page.evaluate(() => window.__printCalls);
      if (printCalls !== 1) fail(`${caseKey} : le bouton Imprimer n'appelle pas window.print (${printCalls}).`);

      // Les reglages sont replies par defaut.
      await page.getByRole('button', { name: 'Réglages' }).click();

      const runs = caseKey === 'repetable' ? OCCURRENCE_RUNS : [null];
      for (const occurrences of runs) for (const setting of SETTINGS) {
        for (const [sectionKey, count] of Object.entries(occurrences ?? {})) {
          await page.selectOption(`#paper-occurrences-${sectionKey}`, String(count));
        }
        await page.selectOption('#paper-density', setting.density);
        await page.selectOption('#paper-orientation', setting.orientation);
        await page.waitForSelector(`.paper-print-root[data-paper-density="${setting.density}"]`);
        const screen = await announced(page);
        const suffix = occurrences ? `-o${Object.values(occurrences).join('-')}` : '';
        const name = `${caseKey === 'repetable' ? 'pap5' : 'pap2'}-${caseKey}-${setting.density}-${setting.orientation}${suffix}`;
        const pdfPath = join(OUT_DIR, `${name}.pdf`);
        const buffer = await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });
        const pdf = pdfPages(buffer);
        const landscape = screen.orientation === 'landscape';
        const expected = landscape ? { width: A4_PT.long, height: A4_PT.short } : { width: A4_PT.short, height: A4_PT.long };

        const label = `${caseKey} ${setting.density}/${setting.orientation}${suffix}`;
        if (pdf.count !== screen.pages) fail(`${label} : ${screen.pages} pages annoncees, ${pdf.count} dans le PDF.`);
        if (screen.sheets.length !== screen.pages) fail(`${label} : ${screen.sheets.length} feuilles affichees pour ${screen.pages} annoncees.`);
        const badBox = pdf.boxes.find((box) => Math.abs(box.width - expected.width) > 2 || Math.abs(box.height - expected.height) > 2);
        if (badBox) fail(`${label} : page PDF de ${badBox.width}x${badBox.height} pt, A4 ${landscape ? 'paysage' : 'portrait'} attendu.`);
        if (screen.overflows.length > 0) fail(`${label} : contenu qui deborde de sa case : ${screen.overflows.join(', ')}.`);
        if (screen.truncated.length > 0) fail(`${label} : texte coupe : ${screen.truncated.join(' | ')}.`);
        const keys = screen.sheets.flatMap((sheet) => sheet.fieldKeys);
        // Une grande zone de texte fractionnee apparait sur deux pages : on compte les cles distinctes.
        const order = keys.filter((key, index) => keys.indexOf(key) === index);

        const textChecks = [];
        for (const sheet of screen.sheets) {
          const text = pdfPageText(pdfPath, sheet.number);
          if (text === null) break;
          const ok = text.includes(normalize(sheet.pageLabel))
            && (sheet.first === null || text.includes(normalize(sheet.first)))
            && (sheet.last === null || text.includes(normalize(sheet.last)))
            && sheet.occurrenceTitles.every((title) => text.includes(title))
            && sheet.noneBoxes.every((box) => text.includes(box));
          textChecks.push(ok);
          if (!ok) fail(`${label} : la page ${sheet.number} du PDF ne correspond pas a la page affichee (${sheet.pageLabel}).`);
        }

        results.push({
          case: caseKey,
          density: setting.density,
          orientation: setting.orientation,
          occurrences,
          occurrenceTitles: screen.sheets.reduce((sum, sheet) => sum + sheet.occurrenceTitles.length, 0),
          printedOrientation: screen.orientation,
          announcedPages: screen.pages,
          summary: screen.summary,
          pdfPages: pdf.count,
          pdfPageSizePt: pdf.boxes[0] ?? null,
          fieldsInOrder: order.length,
          pagesMatchedByText: textChecks.length > 0 ? textChecks.filter(Boolean).length : null,
          overflows: screen.overflows,
          truncated: screen.truncated,
          pdf: pdfPath.replace(`${ROOT}/`, ''),
        });
        process.stdout.write(
          `${caseKey.padEnd(11)} ${setting.density.padEnd(12)} ${setting.orientation.padEnd(10)}${suffix.padEnd(occurrences ? 10 : 0)} `
          + `ecran ${String(screen.pages).padStart(2)} p.  PDF ${String(pdf.count).padStart(2)} p.  `
          + `${screen.orientation.padEnd(9)} questions ${order.length}  `
          + `texte ${textChecks.length > 0 ? `${textChecks.filter(Boolean).length}/${textChecks.length}` : 'n/a'}  `
          + `debordements ${screen.overflows.length}  coupes ${screen.truncated.length}\n`,
        );
      }

      // Retour a l'apercu : la vue papier se ferme et rien n'a ete stocke.
      await page.getByRole('button', { name: /Retour à l’aperçu/ }).click();
      await page.waitForSelector('.paper-print-root', { state: 'detached' });
      page.off('request', onRequest);
      const after = await storageSnapshot(page);
      const external = requests.filter((request) => !request.url.startsWith(BASE_URL));
      const writes = requests.filter((request) => request.method !== 'GET');
      if (external.length > 0) fail(`${caseKey} : requetes hors du serveur local : ${external.map((r) => r.url).join(', ')}.`);
      if (writes.length > 0) fail(`${caseKey} : requetes d'ecriture : ${writes.map((r) => `${r.method} ${r.url}`).join(', ')}.`);
      if (JSON.stringify(before) !== JSON.stringify(after)) fail(`${caseKey} : stockage local modifie pendant le parcours.`);
      results.push({ case: caseKey, requests: requests.length, external: external.length, writes: writes.length, storageUnchanged: JSON.stringify(before) === JSON.stringify(after), printCalls });
      process.stdout.write(`${caseKey.padEnd(11)} requetes pendant le parcours ${requests.length} (hors serveur local ${external.length}, ecritures ${writes.length}), stockage ${JSON.stringify(before) === JSON.stringify(after) ? 'inchange' : 'MODIFIE'}\n`);
    }
  } finally {
    await browser.close();
    if (started) started.kill();
  }
  await writeFile(join(OUT_DIR, 'releves.json'), `${JSON.stringify({ generatedAt: new Date().toISOString(), baseUrl: BASE_URL, results }, null, 2)}\n`, 'utf8');
  if (!pdftotextAvailable) process.stdout.write('pdftotext absent : ordre des pages verifie par le nombre de pages seulement.\n');
  if (failures > 0) {
    process.stdout.write(`${failures} controle(s) en echec.\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`Tous les controles ${SELECTED.includes('repetable') ? 'PAP-2 et PAP-5' : 'PAP-2'} passent.\n`);
  }
}

await run();
