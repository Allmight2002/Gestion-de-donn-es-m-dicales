// @vitest-environment jsdom
// PAP-2 — formulaire papier VIERGE. Preuve de COMPOSANT seulement : les pages affichees sont
// celles du modele PAP-1, les reglages ne touchent ni la version ni aucun stockage, et
// l'ouverture, les reglages et l'impression n'appellent aucun depot ni le reseau. La preuve
// navigateur et la preuve PDF sont dans `scripts/paper-print-check.mjs`.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import type { TemplateField } from '../../data/types';
import { buildPaperDocument, printedFieldKeys, type PaperDensity, type PaperOrientation } from '../../domain/paperLayout';
import { paperFormCase } from '../../test/fixtures/paperForms';
import { FormPreview } from './FormPreview';
import { paperFileName } from './PaperPrintView';

const entry = paperFormCase('moyen');

const appels: string[] = [];
const interdit = (nom: string) => new Proxy({}, {
  get: (_cible, prop) => {
    if (typeof prop === 'symbol' || prop === 'then') return undefined;
    return (...args: unknown[]) => {
      appels.push(`${nom}.${String(prop)}(${args.length})`);
      throw new Error(`Appel interdit depuis le formulaire papier : ${nom}.${String(prop)}`);
    };
  },
}) as never;

function renderPreview(fields: readonly TemplateField[] = entry.fields, version = entry.version) {
  return render(
    <I18nProvider>
      <RepositoryProvider
        templates={interdit('templates')} bases={interdit('bases')} patients={interdit('patients')}
        attachments={interdit('attachments')} cohorts={interdit('cohorts')} exports={interdit('exports')}
        access={interdit('access')} curation={interdit('curation')} admin={interdit('admin')}
        audit={interdit('audit')} groups={interdit('groups')} terminology={interdit('terminology')}
        missions={interdit('missions')} clientErrors={interdit('clientErrors')}
      >
        <FormPreview
          version={version}
          templateName={entry.label}
          fields={[...fields]}
          rules={entry.rules}
          sections={entry.sections}
          onClose={() => undefined}
        />
      </RepositoryProvider>
    </I18nProvider>,
  );
}

const model = (density: PaperDensity, orientation: PaperOrientation, fields: readonly TemplateField[] = entry.fields) => buildPaperDocument({
  fields,
  sections: entry.sections,
  rules: entry.rules,
  commonLayout: entry.version.commonLayout ?? null,
  scope: 'both',
  profile: { density, orientation },
  labels: { yes: 'Oui', no: 'Non' },
});

const sheets = () => [...document.body.querySelectorAll<HTMLElement>('.paper-print-root [data-paper-page]')];
const printedKeys = () => [...document.body.querySelectorAll<HTMLElement>('.paper-print-root [data-field-key]')]
  .filter((cell) => cell.dataset.part === undefined || cell.dataset.part === '1')
  .map((cell) => cell.dataset.fieldKey);

describe('PAP-2 — formulaire papier', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let printSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    appels.length = 0;
    localStorage.clear();
    sessionStorage.clear();
    fetchSpy = vi.fn(() => Promise.reject(new Error('réseau interdit depuis le formulaire papier')));
    printSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('print', printSpy);
    document.title = 'MedData';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  test('affiche exactement les pages et l’ordre du modèle, pour chaque réglage', async () => {
    renderPreview();
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer le formulaire' }));
    const dialog = screen.getByRole('dialog', { name: 'Formulaire papier' });

    for (const [density, orientation] of [
      ['compact', 'auto'], ['comfortable', 'auto'], ['compact', 'landscape'], ['comfortable', 'portrait'],
    ] as [PaperDensity, PaperOrientation][]) {
      await userEvent.selectOptions(within(dialog).getByLabelText('Densité'), density);
      await userEvent.selectOptions(within(dialog).getByLabelText('Orientation'), orientation);
      const expected = model(density, orientation);
      const pages = sheets();
      expect(pages).toHaveLength(expected.pages.length);
      expect(pages.map((page) => page.querySelector('[data-paper-page-label]')?.textContent))
        .toEqual(expected.pages.map((page) => `Page ${page.number} / ${expected.pages.length}`));
      expect(printedKeys()).toEqual(printedFieldKeys(expected));
      // Chaque feuille a la taille A4 de l'orientation imprimee.
      expect(pages[0].style.width).toBe(`${expected.geometry.widthMm}mm`);
      expect(pages[0].style.height).toBe(`${expected.geometry.heightMm}mm`);
      expect(within(dialog).getByRole('status').textContent)
        .toBe(`${expected.pages.length} pages A4, ${expected.geometry.orientation === 'landscape' ? 'paysage' : 'portrait'}`);
    }
    // La regle @page suit l'orientation imprimee : le PDF a la meme taille de page.
    expect(document.body.querySelector('.paper-print-root style')?.textContent).toContain('size: A4 portrait');
  });

  test('vierge et sans écriture : ni dépôt, ni réseau, ni stockage, version inchangée', async () => {
    const version = structuredClone(entry.version);
    const before = JSON.stringify(version);
    renderPreview(entry.fields, version);
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer le formulaire' }));
    const dialog = screen.getByRole('dialog', { name: 'Formulaire papier' });
    expect(within(dialog).getByText(/Le navigateur produit le PDF sur cet appareil/)).toBeInTheDocument();
    expect(within(dialog).getByText(/échelle 100 %/)).toBeInTheDocument();

    await userEvent.selectOptions(within(dialog).getByLabelText('Contenu'), 'encounter');
    await userEvent.selectOptions(within(dialog).getByLabelText('Type de rencontre'), 'hospitalisation');
    await userEvent.selectOptions(within(dialog).getByLabelText('Densité'), 'comfortable');
    await userEvent.selectOptions(within(dialog).getByLabelText('Orientation'), 'landscape');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Imprimer' }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Le nom de fichier propose par le navigateur : formulaire, version, langue. Rien d'autre.
    expect(document.title).toBe('registre-de-suivi-post-operatoire-fictif-v5-fr');
    expect(document.body.classList.contains('paper-printing')).toBe(true);

    await userEvent.click(within(dialog).getByRole('button', { name: /Retour à l’aperçu/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.title).toBe('MedData');
    expect(document.body.classList.contains('paper-printing')).toBe(false);

    expect(appels).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(Object.keys(localStorage).filter((key) => key !== 'registre.lang')).toEqual([]);
    expect(Object.keys(sessionStorage)).toEqual([]);
    expect(JSON.stringify(version)).toBe(before);
  });

  test('le type de rencontre est un scénario local : une variable réservée garde sa mention, puis disparaît', async () => {
    // Les cas fictifs n'ont aucune variable reservee a un type : on en ajoute une.
    const base = entry.fields.find((item) => item.scope === 'encounter' && item.type === 'text')!;
    const reserved: TemplateField = { ...base, id: 'pap2-reserved', fieldKey: 'pap2_reserve_hospitalisation', label: 'Motif d’hospitalisation (fictif)', encounterTypes: ['hospitalisation'], displayOrder: 9999 };
    const other = 'consultation';
    renderPreview([...entry.fields, reserved]);
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer le formulaire' }));
    const dialog = screen.getByRole('dialog', { name: 'Formulaire papier' });
    const cell = () => document.body.querySelector<HTMLElement>(`.paper-print-root [data-field-key="${reserved.fieldKey}"]`);
    expect(cell()?.textContent).toMatch(/Selon (le type de rencontre|réponse et type de rencontre)/);
    await userEvent.selectOptions(within(dialog).getByLabelText('Type de rencontre'), other);
    expect(cell()).toBeNull();
  });

  test('lisibilité : légende, choix unique ou multiple, condition en clair', async () => {
    renderPreview();
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer le formulaire' }));
    const legend = document.body.querySelector<HTMLElement>('.paper-print-root [data-paper-legend]');
    expect(legend?.textContent).toContain('une seule réponse');
    expect(legend?.textContent).toContain('plusieurs réponses');
    const cell = (key: string) => document.body.querySelector<HTMLElement>(`.paper-print-root [data-field-key="${key}"]`);
    // Choix multiple : cases carrées et mention dans le libellé.
    const comorbidites = cell('comorbidites');
    expect(comorbidites?.textContent).toContain('(plusieurs réponses)');
    expect(comorbidites?.querySelector('.paper-check .paper-box:not(.paper-box-round)')).not.toBeNull();
    // La condition nomme la question pilote au lieu d'une mention vague.
    expect(cell('complications')?.querySelector('.paper-condition')?.textContent)
      .toBe('Si « Survenue d’au moins une complication » : Oui');
  });

  test('Échap ferme le formulaire papier', async () => {
    renderPreview();
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer le formulaire' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('paperFileName', () => {
  test('nom du formulaire sans accents, version et langue', () => {
    expect(paperFileName('Registre neurochirurgie', 3, 'fr')).toBe('registre-neurochirurgie-v3-fr');
    expect(paperFileName('  Écho : cœur / poumon  ', 12, 'en')).toBe('echo-coeur-poumon-v12-en');
    expect(paperFileName(null, 1, 'fr')).toBe('formulaire-v1-fr');
  });
});
