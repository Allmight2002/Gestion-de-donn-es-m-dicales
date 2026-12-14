// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import {
  MemoryRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router';

const suspiciousDestinations = [
  '//target',
  String.raw`\\target`,
  String.raw`/\target`,
  String.raw`\/target`,
] as const;

// react-router >= 8.5 REFUSE ces destinations (« External navigation is not allowed »)
// au lieu de les normaliser en `/target` comme le faisait 8.3. La garantie testee reste
// la meme : aucune ne quitte l'application. On capture le refus pour l'observer.
function NavigationTrigger({ to }: { to: string }) {
  const navigate = useNavigate();
  const [refused, setRefused] = useState(false);
  const go = () => {
    try {
      void navigate(to);
    } catch {
      setRefused(true);
    }
  };
  return (
    <>
      <button onClick={go}>Naviguer</button>
      {refused && <p role="alert">navigation refusee</p>}
      <CurrentPath />
    </>
  );
}

function CurrentPath() {
  const location = useLocation();
  return <output aria-label="chemin courant">{location.pathname}</output>;
}

describe('securite des navigations internes', () => {
  test.each(suspiciousDestinations)('refuse les separateurs ambigus dans %s sans quitter la page', async (to) => {
    render(
      <MemoryRouter initialEntries={['/start']}>
        <Routes>
          <Route path="/start" element={<NavigationTrigger to={to} />} />
          <Route path="*" element={<CurrentPath />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Naviguer' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('navigation refusee');
    expect(screen.getByRole('status', { name: 'chemin courant' })).toHaveTextContent('/start');
  });

  test('applique une redirection interne sans quitter le routeur', async () => {
    render(
      <MemoryRouter initialEntries={['/start']}>
        <Routes>
          <Route path="/start" element={<Navigate to="/target" replace />} />
          <Route path="*" element={<CurrentPath />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('status', { name: 'chemin courant' })).toHaveTextContent('/target');
  });
});
