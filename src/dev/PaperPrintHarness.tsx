// PAP-2 — banc de PREUVE de l'impression du formulaire papier.
//
// Il monte le VRAI `FormPreview` (donc le vrai bouton « Imprimer le formulaire » et le vrai
// `PaperPrintView`) sur les cas fictifs de `src/test/fixtures/paperForms.ts`, et sur le cas
// « repetable » de `src/test/fixtures/paperRepeatable.ts` pour PAP-5. Le script
// `scripts/paper-print-check.mjs` y joue le parcours dans Chromium, compare les pages
// annoncees a celles du PDF produit et releve les requetes reseau.
//
// Aucune donnee reelle, aucun serveur, aucune ecriture. Ce fichier n'est atteignable que par
// `paper-print-harness.html`, servie par le serveur de developpement ; le build de production
// n'a qu'une entree (`index.html`) et ne l'embarque pas.

import { StrictMode, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '../i18n/I18nProvider';
import { FormPreview } from '../screens/staff/FormPreview';
import { PAPER_FORM_CASES, paperFormCase, type PaperFormCaseKey } from '../test/fixtures/paperForms';
import { paperRepeatableCase } from '../test/fixtures/paperRepeatable';
import { initTheme } from '../lib/theme';
import '../index.css';

initTheme();

type HarnessCaseKey = PaperFormCaseKey | 'repetable';
const KEYS: HarnessCaseKey[] = [...PAPER_FORM_CASES.map((entry) => entry.key), paperRepeatableCase.key];

function requestedCase(): HarnessCaseKey {
  const asked = new URLSearchParams(window.location.search).get('cas');
  return (KEYS as string[]).includes(asked ?? '') ? (asked as HarnessCaseKey) : 'court';
}

function Harness() {
  const key = useMemo(requestedCase, []);
  const entry = useMemo(() => (key === 'repetable' ? paperRepeatableCase : paperFormCase(key)), [key]);
  return (
    <I18nProvider>
      <div data-paper-case={entry.key} className="mx-auto max-w-[1400px] p-4 sm:p-6">
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          Banc de preuve PAP-2 et PAP-5 — donnees ENTIEREMENT FICTIVES ({entry.label}). Aucun serveur, aucun dossier reel.
        </p>
        <FormPreview
          version={entry.version}
          templateName={entry.label}
          fields={entry.fields}
          rules={entry.rules}
          sections={entry.sections}
          onClose={() => {}}
        />
      </div>
    </I18nProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
