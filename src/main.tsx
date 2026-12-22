import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { App } from './App';
import { initTheme } from './lib/theme';
import { registerSW } from 'virtual:pwa-register';
import { registerAppShell } from './pwa/appShell';
import { reportClientError } from './lib/reportError';
import { anonymizeAnalyticsEvent } from './lib/analyticsPrivacy';
import './index.css';

initTheme(); // theme clair/sombre applique AVANT le rendu (pas d'eclair de mauvais theme)

// La coquille applicative appartient au demarrage, pas a la session : elle s'enregistre avant
// meme qu'on sache s'il y a un utilisateur. C'est ce qui permet a l'application d'exister hors
// connexion quand aucune session n'est restaurable, au lieu d'un ERR_FAILED du navigateur.
registerAppShell(registerSW);

window.addEventListener('error', (event) => reportClientError(event.error, undefined, 'window-error'));
window.addEventListener('unhandledrejection', () => reportClientError(new Error('Unhandled rejection'), undefined, 'unhandled-rejection'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {/* Vercel Analytics : pages vues anonymes (routes SPA suivies automatiquement).
        Inactif en dev ; n'emet que sur le deploiement Vercel. L'adresse est reduite a sa forme
        (`/bases/:id/patients/:id`), sans identifiant, requete ni fragment. */}
    <Analytics beforeSend={anonymizeAnalyticsEvent} />
    {/* Vercel Speed Insights : Core Web Vitals collectes uniquement sur deploiement Vercel. */}
    <SpeedInsights beforeSend={anonymizeAnalyticsEvent} />
  </StrictMode>,
);
