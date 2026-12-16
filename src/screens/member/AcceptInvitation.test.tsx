// @vitest-environment jsdom
// Lien d'invitation a usage unique : un changement de langue ne doit pas le renvoyer au
// serveur (qui repondrait « invitation non valable » et effacerait le succes), et un lien
// sans jeton doit dire quoi faire au lieu d'afficher le mot « token ».
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import type { AccessRepository } from '../../data/access';
import { AcceptInvitation } from './AcceptInvitation';

function mount(url: string, acceptInvitation: AccessRepository['acceptInvitation']) {
  const access = { acceptInvitation } as unknown as AccessRepository;
  render(
    <I18nProvider>
      <RepositoryProvider access={access}>
        <MemoryRouter initialEntries={[url]}>
          <LanguageSwitcher />
          <Routes>
            <Route path="/accept-invitation" element={<AcceptInvitation />} />
          </Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

describe('AcceptInvitation', () => {
  afterEach(() => localStorage.clear());

  test('accepte une seule fois, meme apres un changement de langue', async () => {
    const accept = vi.fn().mockResolvedValueOnce(undefined)
      .mockRejectedValue(new Error('Invitation non valable (statut=accepted)'));
    mount('/accept-invitation?token=jeton-fictif', accept);

    expect(await screen.findByText(/Invitation acceptée/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'language' }), { target: { value: 'en' } });

    expect(await screen.findByText(/Invitation accepted/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(accept).toHaveBeenCalledTimes(1);
    expect(accept).toHaveBeenCalledWith('jeton-fictif');
  });

  test('un lien sans jeton explique quoi faire sans rien envoyer', async () => {
    const accept = vi.fn();
    mount('/accept-invitation', accept);
    expect(await screen.findByRole('alert')).toHaveTextContent("Ce lien d'invitation est incomplet");
    expect(accept).not.toHaveBeenCalled();
  });
});
