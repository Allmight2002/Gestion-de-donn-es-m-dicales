// @vitest-environment jsdom
// Bouton « + » d'une base : nouvelle entree a la main, ou selection de plusieurs photos de
// feuilles, une photo par fiche. Hors ligne, seule la saisie a la main reste. Donnees fictives.
import { afterEach, describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { paperPhotoQueue } from '../../data/paperPhotoQueue';
import { NewEntryButtons, NewEntryMenu } from './NewEntryMenu';

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderWith(node: React.ReactNode) {
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={['/bases/b1']}>
        <Routes><Route path="*" element={<>{node}<Where /></>} /></Routes>
      </MemoryRouter>
    </I18nProvider>,
  );
}

const photo = (name: string) => new File([name], `${name}.jpg`, { type: 'image/jpeg' });

describe('NewEntryMenu', () => {
  afterEach(() => paperPhotoQueue.clear('b1'));

  test('le « + » propose une nouvelle entree ou des photos', async () => {
    renderWith(<NewEntryMenu baseId="b1" photos trigger="+" triggerClassName="btn-primary" />);
    await userEvent.click(screen.getByRole('button', { name: 'Nouveau patient' }));
    expect(screen.getByRole('button', { name: 'Nouvelle entrée' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sélectionner des photos' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Nouvelle entrée' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/bases/b1/patients/new/manual');
  });

  test('plusieurs photos choisies : la saisie s ouvre sur la premiere', async () => {
    renderWith(<NewEntryMenu baseId="b1" photos trigger="+" triggerClassName="btn-primary" />);
    await userEvent.upload(screen.getByTestId('new-entry-photos'), [photo('a'), photo('b'), photo('c')]);
    expect(screen.getByTestId('where')).toHaveTextContent('/bases/b1/patients/new/manual?photo=1');
    expect(paperPhotoQueue.current('b1')).toMatchObject({ position: 1, total: 3 });
  });

  test('hors ligne : le « + » ouvre directement la saisie a la main', async () => {
    renderWith(<NewEntryMenu baseId="b1" photos={false} trigger="+" triggerClassName="btn-primary" />);
    expect(screen.queryByTestId('new-entry-photos')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Nouveau patient' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/bases/b1/patients/new/manual');
  });

  test('base vide : les deux facons de commencer', () => {
    renderWith(<NewEntryButtons baseId="b1" photos />);
    expect(screen.getByRole('button', { name: /Nouvelle entrée/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sélectionner des photos' })).toBeInTheDocument();
  });
});
