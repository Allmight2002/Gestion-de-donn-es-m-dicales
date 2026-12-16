// L41 — un chargement qui ne traduit qu'un message d'erreur depend d'un traducteur STABLE :
// changer de langue ne doit pas le relancer (requete reseau, ecran de chargement), et le
// message produit apres le changement doit etre dans la nouvelle langue.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { I18nProvider } from './I18nProvider';
import { useErrorMessage, useI18n, useStableTranslator } from './useI18n';

const runs = { stable: 0, raw: 0 };

function Screen() {
  const { t } = useI18n();
  const tr = useStableTranslator();
  const msg = useErrorMessage();
  const [shown, setShown] = useState('');
  // Simule un `load` : il compte ses executions.
  useEffect(() => { runs.stable += 1; }, [tr, msg]);
  useEffect(() => { runs.raw += 1; }, [t]);
  return (
    <>
      <button type="button" onClick={() => setShown(`${msg(null)} | ${tr('app.title')}`)}>echec</button>
      <output>{shown}</output>
    </>
  );
}

describe('useStableTranslator / useErrorMessage — L41', () => {
  afterEach(() => {
    localStorage.clear();
    runs.stable = 0;
    runs.raw = 0;
  });

  test('changer de langue ne relance pas le chargement, et le message suit la langue', async () => {
    render(<I18nProvider><LanguageSwitcher /><Screen /></I18nProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'echec' }));
    expect(screen.getByRole('status')).toHaveTextContent('Une erreur est survenue | Registre clinique');

    fireEvent.change(screen.getByRole('combobox', { name: 'language' }), { target: { value: 'en' } });
    // `t` change d'identite avec la langue : un chargement qui en dependait se relancait.
    await waitFor(() => expect(runs.raw).toBe(2));
    expect(runs.stable).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'echec' }));
    expect(screen.getByRole('status')).toHaveTextContent('An error occurred | Clinical registry');
    expect(runs.stable).toBe(1);
  });
});
