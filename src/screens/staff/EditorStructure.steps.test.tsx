// @vitest-environment jsdom
// Monter / Descendre agissent dans la section AFFICHEE. Avant ce correctif, la voisine etait
// prise dans la liste complete du formulaire : a la frontiere d'une section, elle vivait
// ailleurs et l'echange ne changeait rien a l'ecran.
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '../../i18n/I18nProvider';
import type { TemplateField, TemplateSection } from '../../data/types';
import { EditorStructure, editorGroups, stepNeighbor } from './EditorStructure';

const sections: TemplateSection[] = [
  { id: 's1', sectionKey: 'clinique', label: 'Clinique', displayOrder: 0, parentSectionKey: null },
  { id: 's2', sectionKey: 'biologie', label: 'Biologie', displayOrder: 1, parentSectionKey: null },
];

const field = (id: string, label: string, section: string, displayOrder: number): TemplateField => ({
  id, fieldKey: id, label, section, scope: 'patient', type: 'number', unit: null, allowedValues: null,
  required: false, minValue: null, maxValue: null, allowMissingCodes: false, displayOrder,
});

// Ordre global entrelace : Poids (0, Clinique), Creatinine (1, Biologie), Taille (2, Clinique).
const fields = [field('poids', 'Poids', 'clinique', 0), field('creat', 'Creatinine', 'biologie', 1), field('taille', 'Taille', 'clinique', 2)];
const identity = ((key: string) => key) as unknown as Parameters<typeof editorGroups>[3];

describe('EditorStructure — fleches dans la section affichee', () => {
  test('la voisine est prise dans le groupe, pas dans la liste complete', () => {
    const groups = editorGroups(fields, sections, undefined, identity);
    expect(stepNeighbor(groups, 'taille', -1)).toBe('poids');
    expect(stepNeighbor(groups, 'poids', 1)).toBe('taille');
    expect(stepNeighbor(groups, 'poids', -1)).toBeNull();
    expect(stepNeighbor(groups, 'taille', 1)).toBeNull();
    expect(stepNeighbor(groups, 'creat', -1)).toBeNull();
    expect(stepNeighbor(groups, 'inconnue', 1)).toBeNull();
  });

  test('les fleches s activent selon la place dans la section', async () => {
    const user = userEvent.setup();
    const onStep = vi.fn();
    const groups = editorGroups(fields, sections, undefined, identity);
    const clinique = fields.filter((f) => f.section === 'clinique');
    render(
      <I18nProvider>
        <EditorStructure
          groups={groups} activeKey="clinique" onSelect={vi.fn()}
          displayedFields={clinique} allFields={fields} editable busy={false}
          canReorder onOpen={vi.fn()} onMove={vi.fn()} onStep={onStep} onDelete={vi.fn()}
          onDrop={vi.fn()} onRules={vi.fn()} ruleCount={() => 0} context={null}
        />
      </I18nProvider>,
    );
    expect(screen.getByRole('button', { name: 'Monter · Poids' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Descendre · Poids' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Monter · Taille' })).toBeEnabled();
    // Taille est la derniere de Clinique, meme si elle n'est pas la derniere du formulaire.
    expect(screen.getByRole('button', { name: 'Descendre · Taille' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Monter · Taille' }));
    expect(onStep).toHaveBeenCalledWith('taille', -1);
  });
});
