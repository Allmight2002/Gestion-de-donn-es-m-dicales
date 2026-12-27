// @vitest-environment jsdom
// Reperes de lecture automatique sur le formulaire papier : six reperes par page, places et
// identifies comme le modele (src/domain/paperReading), reglages non retrouvables masques.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '../../i18n/I18nProvider';
import { paperFormCase } from '../../test/fixtures/paperForms';
import { buildMarkedDocument, pageCodeRect, pageMarkers } from '../../domain/paperReading';
import { loadPaperLabels } from '../../domain/paperLabels';
import { PaperPrintView } from './PaperPrintView';

const entry = paperFormCase('moyen');

function renderView() {
  return render(
    <I18nProvider>
      <PaperPrintView
        version={entry.version}
        templateName={entry.label}
        fields={entry.fields}
        rules={entry.rules}
        sections={entry.sections}
        encounterTypes={['consultation', 'suivi']}
        onClose={() => undefined}
      />
    </I18nProvider>,
  );
}

describe('formulaire papier avec reperes', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('réseau interdit'))));
  });
  afterEach(() => vi.unstubAllGlobals());

  test('sans la case, aucun repere ; avec, six par page aux positions du modele', async () => {
    renderView();
    const dialog = await screen.findByRole('dialog', { name: 'Formulaire papier' });
    expect(document.querySelectorAll('[data-paper-marker]')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Réglages' }));
    expect(within(dialog).getByLabelText('Type de rencontre')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Repères pour la photo' }));
    expect(within(dialog).queryByLabelText('Type de rencontre')).toBeNull();

    const settings = { scope: 'both' as const, density: 'compact' as const, orientation: 'portrait' as const, locale: 'fr' as const };
    const model = buildMarkedDocument(
      { fields: entry.fields, sections: entry.sections, rules: entry.rules, commonLayout: entry.version.commonLayout ?? null },
      settings,
      // Libelles de la relecture en curation : la feuille imprimee doit etre celle qu'elle reconstruit.
      (await loadPaperLabels(entry.fields)).fr,
    );
    const pages = [...document.querySelectorAll<HTMLElement>('.paper-print-root [data-paper-page]')];
    expect(pages).toHaveLength(model.pages.length);
    pages.forEach((sheet, index) => {
      const expected = pageMarkers(settings, model, model.pages[index]);
      const drawn = [...sheet.querySelectorAll<SVGElement>('[data-paper-marker]')];
      expect(drawn.map((m) => Number(m.dataset.paperMarker))).toEqual(expected.map((m) => m.id));
      expect(drawn.map((m) => [m.style.left, m.style.top, m.style.width])).toEqual(
        expected.map((m) => [`${m.xMm}mm`, `${m.yMm}mm`, `${m.sizeMm}mm`]),
      );
    });
    // Plusieurs pages : la case « code patient » de chaque page, a la place du modele.
    const rect = pageCodeRect(model)!;
    pages.forEach((sheet) => {
      const box = sheet.querySelector<HTMLElement>('[data-paper-code]')!;
      expect([box.style.left, box.style.top, box.style.width]).toEqual([`${rect.x}mm`, `${rect.y}mm`, `${rect.w}mm`]);
    });
    expect(within(pages[0]).getByText('Code patient (pas de nom)')).toBeInTheDocument();
  });
});
