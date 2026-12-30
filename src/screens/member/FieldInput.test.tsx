// @vitest-environment jsdom
// L30 : une liste controlee stocke le CODE de l'option, et n'affiche que son libelle.
//
// Deux exigences se tiennent en tension et sont testees ensemble ici :
//   * une option DESACTIVEE ne doit plus etre proposee a la saisie ;
//   * une fiche qui en porte une doit rester lisible ET modifiable -- si le menu la
//     laissait tomber, la valeur serait effacee au premier enregistrement.
import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '../../i18n/I18nProvider';
import { FieldInput } from './FieldInput';
import type { TemplateField } from '../../data/types';

function field(p: Partial<TemplateField> & Pick<TemplateField, 'fieldKey' | 'type'>): TemplateField {
  return {
    id: p.fieldKey, label: p.fieldKey, scope: 'encounter', section: 'clinique',
    unit: null, allowedValues: null, required: false, minValue: null, maxValue: null,
    allowMissingCodes: true, displayOrder: 0, ...p,
  };
}

const EVOLUTION = field({
  fieldKey: 'evolution',
  type: 'select',
  label: 'Évolution',
  allowedValues: ['gueri', 'deces'],
  allowedOptions: [
    { value_key: 'gueri', label: 'Guéri', is_active: true },
    { value_key: 'deces', label: 'Décès', is_active: false },
  ],
});

const renderInput = (f: TemplateField, value: unknown, onChange = vi.fn()) => {
  render(<I18nProvider><FieldInput field={f} value={value} onChange={onChange} /></I18nProvider>);
  return onChange;
};

const optionsOf = (select: HTMLSelectElement) =>
  [...select.options].map((o) => ({ value: o.value, text: o.textContent }));

describe('FieldInput — liste a code stable (L30)', () => {
  test('le menu montre les libelles et enregistre les codes', async () => {
    const onChange = renderInput(EVOLUTION, null);
    const select = screen.getByLabelText('Évolution') as HTMLSelectElement;
    expect(optionsOf(select)).toEqual([
      { value: '', text: '—' },
      { value: 'gueri', text: 'Guéri' },
    ]);
    await userEvent.selectOptions(select, 'gueri');
    expect(onChange).toHaveBeenCalledWith('gueri');
  });

  test('une option desactivee n est plus proposee...', () => {
    renderInput(EVOLUTION, null);
    const select = screen.getByLabelText('Évolution') as HTMLSelectElement;
    expect(optionsOf(select).some((o) => o.value === 'deces')).toBe(false);
  });

  test('... mais reste offerte a la fiche qui la porte deja, avec son libelle', () => {
    renderInput(EVOLUTION, 'deces');
    const select = screen.getByLabelText('Évolution') as HTMLSelectElement;
    expect(select.value).toBe('deces');
    expect(optionsOf(select)).toContainEqual({ value: 'deces', text: 'Décès' });
  });

  test('une valeur hors liste est conservee et montree telle quelle', () => {
    // Sequelle d'un renommage anterieur au lot : ni effacee, ni remplacee en silence.
    renderInput(EVOLUTION, 'hematome');
    const select = screen.getByLabelText('Évolution') as HTMLSelectElement;
    expect(select.value).toBe('hematome');
    expect(optionsOf(select)).toContainEqual({ value: 'hematome', text: 'hematome' });
  });

  test('une variable anterieure au lot conserve ses codes dans les radios', () => {
    renderInput(field({ fieldKey: 'sexe', type: 'select', label: 'Sexe', allowedValues: ['M', 'F'] }), 'M');
    expect(screen.getByRole('radio', { name: 'M' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'F' })).not.toBeChecked();
    // La valeur transportee reste le CODE de l'option, jamais son libelle.
    expect(screen.getByRole('radio', { name: 'M' })).toHaveAttribute('value', 'M');
  });
});

describe('FieldInput — liste multiple a code stable (L30)', () => {
  const SIGNES = field({
    fieldKey: 'signes',
    type: 'multiselect',
    label: 'Signes',
    allowedValues: ['fievre', 'toux'],
    allowedOptions: [
      { value_key: 'fievre', label: 'Fièvre', is_active: true },
      { value_key: 'toux', label: 'Toux', is_active: false },
    ],
  });

  test('coche par libelle, enregistre par code', async () => {
    const onChange = renderInput(SIGNES, []);
    await userEvent.click(screen.getByLabelText('Fièvre'));
    expect(onChange).toHaveBeenCalledWith(['fievre']);
  });

  test('une option desactivee sort de la saisie mais reste decochable si elle est portee', async () => {
    const onChange = renderInput(SIGNES, ['toux']);
    const coche = screen.getByLabelText('Toux') as HTMLInputElement;
    expect(coche.checked).toBe(true);
    await userEvent.click(coche);
    expect(onChange).toHaveBeenCalledWith([]);
  });

  test('une valeur hors liste reste cochee et nommee telle quelle', () => {
    renderInput(SIGNES, ['dyspnee']);
    expect((screen.getByLabelText('dyspnee') as HTMLInputElement).checked).toBe(true);
  });
});

describe('FieldInput — nombres decimaux', () => {
  function Controlled({ f, onValue }: { f: TemplateField; onValue: (v: unknown) => void }) {
    const [value, setValue] = useState<unknown>(null);
    return (
      <I18nProvider>
        <FieldInput field={f} value={value} onChange={(v) => { setValue(v); onValue(v); }} />
      </I18nProvider>
    );
  }

  test('un champ decimal accepte toute precision ; un entier garde le pas de 1', () => {
    render(<I18nProvider><FieldInput field={field({ fieldKey: 'temperature', type: 'number' })} value={37.5} onChange={vi.fn()} /></I18nProvider>);
    render(<I18nProvider><FieldInput field={field({ fieldKey: 'age', type: 'integer' })} value={4} onChange={vi.fn()} /></I18nProvider>);
    expect(screen.getByLabelText('temperature').getAttribute('step')).toBe('any');
    expect(screen.getByLabelText('age').getAttribute('step')).toBe('1');
  });

  test('0.05 se tape chiffre par chiffre sans que le zero apres la virgule disparaisse', () => {
    const onValue = vi.fn();
    render(<Controlled f={field({ fieldKey: 'dose', type: 'number' })} onValue={onValue} />);
    const input = screen.getByLabelText('dose') as HTMLInputElement;
    for (const typed of ['0', '0.', '0.0']) fireEvent.change(input, { target: { value: typed } });
    expect(input.value).toBe('0.0');
    fireEvent.change(input, { target: { value: '0.05' } });
    expect(input.value).toBe('0.05');
    expect(onValue).toHaveBeenLastCalledWith(0.05);
  });

  test('case Oui/Non obligatoire : « Non » se choisit directement et reste un booleen', async () => {
    // Donnees fictives.
    const FUMEUR = field({ fieldKey: 'fumeur', type: 'boolean', label: 'Fumeur', required: true });
    function Harness() {
      const [value, setValue] = useState<unknown>(undefined);
      return (
        <>
          <FieldInput field={FUMEUR} value={value} onChange={setValue} />
          <output data-testid="valeur">{JSON.stringify(value ?? null)}</output>
        </>
      );
    }
    render(<I18nProvider><Harness /></I18nProvider>);
    const groupe = screen.getByRole('group', { name: 'Fumeur' });
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Non' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Non' }));
    expect(screen.getByTestId('valeur').textContent).toBe('false');
    await userEvent.click(screen.getByRole('radio', { name: 'Oui' }));
    expect(screen.getByTestId('valeur').textContent).toBe('true');
    expect(groupe).toBeInTheDocument();
  });

  test('case Oui/Non facultative : Oui et Non aussi, et la réponse peut s’effacer', async () => {
    // Donnees fictives.
    const FIEVRE = field({ fieldKey: 'fievre', type: 'boolean', label: 'Fièvre' });
    function Harness() {
      const [value, setValue] = useState<unknown>(undefined);
      return (
        <>
          <FieldInput field={FIEVRE} value={value} onChange={setValue} />
          <output data-testid="valeur">{JSON.stringify(value ?? null)}</output>
        </>
      );
    }
    render(<I18nProvider><Harness /></I18nProvider>);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Oui' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Non' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Non' }));
    expect(screen.getByTestId('valeur').textContent).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: 'Effacer la réponse à Fièvre' }));
    expect(screen.getByTestId('valeur').textContent).toBe('null');
    expect(screen.getByRole('radio', { name: 'Non' })).not.toBeChecked();
  });
});
