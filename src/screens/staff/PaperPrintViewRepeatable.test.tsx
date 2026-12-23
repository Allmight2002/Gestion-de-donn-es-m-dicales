// @vitest-environment jsdom
// PAP-5 — nombre d'occurrences des blocs repetables choisi a l'impression. Preuve de COMPOSANT :
// l'ecran suit le modele PAP-1, le reglage reste en memoire, et rien ne part ni ne s'ecrit. La
// preuve navigateur et PDF est dans `scripts/paper-print-check.mjs` (cas « repetable »).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { buildPaperDocument, MAX_PAPER_OCCURRENCES } from '../../domain/paperLayout';
import { paperRepeatableCase as entry } from '../../test/fixtures/paperRepeatable';
import { FormPreview } from './FormPreview';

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

function renderPreview() {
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
          version={entry.version}
          templateName={entry.label}
          fields={entry.fields}
          rules={entry.rules}
          sections={entry.sections}
          onClose={() => undefined}
        />
      </RepositoryProvider>
    </I18nProvider>,
  );
}

const model = (occurrences: Record<string, number>) => buildPaperDocument({
  fields: entry.fields,
  sections: entry.sections,
  rules: entry.rules,
  scope: 'both',
  occurrences,
  labels: { yes: 'Oui', no: 'Non' },
});

const root = () => document.body.querySelector<HTMLElement>('.paper-print-root');
const occurrencesOf = (fieldKey: string) => [...document.body.querySelectorAll<HTMLElement>(`.paper-print-root [data-field-key="${fieldKey}"]`)]
  .filter((cell) => cell.dataset.part === undefined || cell.dataset.part === '1')
  .map((cell) => cell.dataset.occurrence);

async function openPaper() {
  renderPreview();
  await userEvent.click(screen.getByRole('button', { name: 'Imprimer le formulaire' }));
  const dialog = screen.getByRole('dialog', { name: 'Formulaire papier' });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Réglages' }));
  return dialog;
}

describe('PAP-5 — occurrences des blocs répétables', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    appels.length = 0;
    localStorage.clear();
    sessionStorage.clear();
    fetchSpy = vi.fn(() => Promise.reject(new Error('réseau interdit depuis le formulaire papier')));
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  test('propose un choix de 1 à 10 par bloc répétable, une occurrence par défaut', async () => {
    const dialog = await openPaper();
    const lesions = within(dialog).getByLabelText('Occurrences : Lésions observées') as HTMLSelectElement;
    expect(lesions.value).toBe('1');
    expect([...lesions.options].map((option) => option.value))
      .toEqual(Array.from({ length: MAX_PAPER_OCCURRENCES }, (_, index) => String(index + 1)));
    expect(within(dialog).getByLabelText('Occurrences : Traitements locaux')).toBeInTheDocument();
    // Le bloc ordinaire n'a pas de réglage d'occurrences.
    expect(within(dialog).queryByLabelText('Occurrences : Consultation')).toBeNull();
    // La case « Aucune occurrence » est imprimée sur chaque bloc répétable.
    expect(root()?.querySelectorAll('[data-paper-repeatable]')).toHaveLength(2);
    expect(within(dialog).getAllByText('Aucune occurrence')).toHaveLength(2);
    expect(occurrencesOf('lesion_localisation')).toEqual(['1']);
    expect(occurrencesOf('motif')).toEqual([undefined]);
    expect(root()?.dataset.paperPages).toBe(String(model({}).pages.length));
  });

  test('imprime le nombre choisi, numéroté, avec les pages du modèle et sans rien envoyer', async () => {
    const dialog = await openPaper();
    await userEvent.selectOptions(within(dialog).getByLabelText('Occurrences : Lésions observées'), '3');
    expect(occurrencesOf('lesion_localisation')).toEqual(['1', '2', '3']);
    expect(occurrencesOf('traitement_produit')).toEqual(['1']);
    expect(within(dialog).getByText('Lésions observées · occurrence 2 sur 3')).toBeInTheDocument();
    expect(within(dialog).getByText('Bloc répétable : 3 occurrence(s) vierge(s), une par élément')).toBeInTheDocument();
    expect(root()?.dataset.paperPages).toBe(String(model({ lesions: 3 }).pages.length));

    await userEvent.selectOptions(within(dialog).getByLabelText('Occurrences : Lésions observées'), '10');
    const expected = model({ lesions: 10 });
    expect(root()?.dataset.paperPages).toBe(String(expected.pages.length));
    const continued = expected.pages.flatMap((page) => page.items).filter((item) => item.kind === 'heading' && item.continued);
    expect(root()?.querySelectorAll('[data-continued="true"]')).toHaveLength(continued.length);

    expect(appels).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    // Seule la langue de l'interface est dans le stockage local : le reglage n'y est pas.
    expect(Object.keys(localStorage).filter((key) => key !== 'registre.lang')).toEqual([]);
    expect(Object.keys(sessionStorage)).toEqual([]);
  });

  test('retire le réglage quand seule la fiche patient est imprimée', async () => {
    const dialog = await openPaper();
    await userEvent.selectOptions(within(dialog).getByLabelText('Contenu'), 'patient');
    expect(within(dialog).queryByLabelText(/^Occurrences :/)).toBeNull();
    expect(root()?.querySelectorAll('[data-paper-repeatable]')).toHaveLength(0);
  });
});
