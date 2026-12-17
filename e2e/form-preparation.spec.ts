// =============================================================================
// Preuve navigateur E7, critere 13 (docs/e7-preuves-evolution-formulaire.md) : le bouton
// « Appliquer les modifications » de l'evolution du formulaire est atteignable, a la souris
// comme au clavier, sur ordinateur ET a 360 px.
//
// Le parcours passe par l'INTERFACE : ouvrir une preparation, ajouter une variable
// facultative, enregistrer, voir l'impact, ouvrir la confirmation d'application. Il
// s'arrete AVANT d'appliquer : la confirmation est annulee puis la preparation abandonnee,
// et le client Supabase (fixture) verifie que la definition courante de la base n'a pas bouge.
//
// Prerequis (sinon SKIP explicite) : E2E_TARGET=staging, ou E2E_TARGET=local avec un preview
// ET un Supabase sur 127.0.0.1 ; identifiants MEDECIN proprietaire de E2E_MEDECIN_BASE_ID ;
// E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY.
// =============================================================================
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './staging-test';
import { backendConfigured, fixtureBackend, hasCredentials, medecinClient, RUN_ID, seedBaseId, signIn } from './fixtures';

const tag = RUN_ID.replace(/[^a-z0-9]/gi, '').toUpperCase();
const VIEWPORTS = [
  { name: 'ordinateur', width: 1280, height: 900 },
  { name: '360 px', width: 360, height: 780 },
] as const;

async function currentDefinition(baseId: string): Promise<string | null> {
  const client = await medecinClient();
  try {
    const { data } = await client.from('base').select('current_template_version_id').eq('id', baseId).single();
    return (data as { current_template_version_id: string | null } | null)?.current_template_version_id ?? null;
  } finally {
    await client.auth.signOut().catch(() => {});
  }
}

/** Le bouton est dans la fenetre, sans debordement horizontal, et rien ne le recouvre. */
async function expectReachable(page: Page, button: Locator): Promise<void> {
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeInViewport({ ratio: 1 });
  const covered = await button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !(hit && (hit === el || el.contains(hit)));
  });
  expect(covered, 'le bouton est recouvert par un autre element').toBe(false);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Atteint le bouton par Tab seulement, depuis le haut de la page. */
async function tabTo(page: Page, button: Locator, maxSteps = 250): Promise<void> {
  await page.locator('body').evaluate((body) => { (document.activeElement as HTMLElement | null)?.blur(); body.focus(); });
  for (let step = 0; step < maxSteps; step += 1) {
    await page.keyboard.press('Tab');
    if (await button.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Bouton non atteint au clavier apres ${maxSteps} tabulations`);
}

test.describe('@e7 evolution du formulaire : application atteignable (critere 13)', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });
  let baseId: string;

  test.beforeAll(() => {
    if (!hasCredentials('MEDECIN') || !seedBaseId() || !backendConfigured()) {
      test.skip(true, 'Fixture indisponible : identifiants medecin, base et backend requis.');
    }
    fixtureBackend(); // tripwire anti-production
    baseId = seedBaseId()!;
  });

  for (const viewport of VIEWPORTS) {
    test(`${viewport.name} : preparer, voir l impact, atteindre « Appliquer », puis abandonner sans rien ecrire`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const before = await currentDefinition(baseId);
      await signIn(page, 'MEDECIN');
      await page.goto(`/bases/${baseId}/template`);
      await page.getByRole('button', { name: /Modifier le formulaire|Reprendre la pr.paration|Continuer la pr.paration/i }).first().click();
      const state = page.getByTestId('formprep-state');
      await expect(state).toBeVisible();
      const actions = page.getByTestId('formprep-actions');

      try {
        // 1) Ajout d'une variable facultative de rencontre (aucune valeur, aucun dossier cree).
        await page.getByRole('button', { name: 'Ajouter une variable' }).click();
        const dialog = page.getByRole('dialog', { name: 'Ajouter une variable' });
        await dialog.getByRole('combobox', { name: 'Portée' }).selectOption({ label: 'Rencontre' });
        await dialog.getByRole('combobox', { name: 'Type' }).selectOption({ label: 'Texte' });
        await dialog.getByRole('textbox', { name: 'Libellé' }).fill(`Remarque fictive ${tag} ${viewport.width}`);
        const key = dialog.getByRole('textbox', { name: 'Clé technique' });
        await key.fill(`remarque_e2e_${tag.toLowerCase()}_${viewport.width}`);
        await expect(key).toHaveValue(`remarque_e2e_${tag.toLowerCase()}_${viewport.width}`);
        await expect(dialog.getByRole('checkbox', { name: 'Obligatoire' })).not.toBeChecked();
        await dialog.getByRole('button', { name: 'Ajouter la variable' }).click();
        // Le panneau reste ouvert, vide, pour un ajout suivant : on le ferme.
        await expect(key).toHaveValue('');
        await dialog.getByRole('button', { name: 'Fermer le panneau' }).click();
        await expect(dialog).toBeHidden();
        await expect(state).toContainText(/non enregistr/i);
        // E4 : l'apercu montre deja la variable ajoutee, avant tout enregistrement.
        const label = `Remarque fictive ${tag} ${viewport.width}`;
        await page.getByRole('tab', { name: /Aper.u/ }).click();
        await expect(page.getByRole('tabpanel').getByText(label).first()).toBeVisible();
        await page.getByRole('tab', { name: /Structure du formulaire/ }).click();

        // 2) Enregistrer, 3) voir l'impact : une seule action principale a la fois.
        const save = actions.getByRole('button', { name: /Enregistrer la pr.paration/i });
        await expect(save).toBeEnabled();
        await save.click();
        const impact = actions.getByRole('button', { name: /Voir l.impact/i });
        await expect(impact).toBeEnabled({ timeout: 15_000 });
        await impact.click();

        // 4) « Appliquer » : visible, entier dans la fenetre, non recouvert, atteint au clavier.
        const apply = actions.getByRole('button', { name: 'Appliquer les modifications' });
        await expect(apply).toBeEnabled({ timeout: 15_000 });
        await expect(state).toContainText(/application possible/i);
        await expectReachable(page, apply);
        await test.info().attach(`appliquer-${viewport.width}px`, { body: await page.screenshot(), contentType: 'image/png' });
        await tabTo(page, apply);
        await page.keyboard.press('Enter');

        // 5) La confirmation et son bouton sont atteignables ; on annule (aucune application).
        const confirm = page.getByRole('dialog', { name: /Appliquer les modifications/i });
        await expect(confirm).toBeVisible();
        const confirmButton = confirm.getByRole('button', { name: 'Appliquer les modifications' });
        await expectReachable(page, confirmButton);
        await page.keyboard.press('Escape');
        await expect(confirm).toBeHidden();
        await expect(apply).toBeFocused();
      } finally {
        // 6) Abandon de la preparation fictive : rien n'est applique.
        const panel = page.getByRole('button', { name: 'Fermer le panneau' });
        if (await panel.count()) await panel.first().click();
        await page.getByRole('button', { name: /Plus d.actions/i }).click();
        const abandon = page.getByRole('button', { name: 'Abandonner' });
        if (await abandon.isEnabled()) {
          await abandon.click();
          const discard = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Abandonner' }) });
          await discard.getByRole('button', { name: 'Abandonner' }).click();
          // L'editeur se referme : la base revient a son formulaire courant.
          await expect(page.getByRole('button', { name: 'Modifier le formulaire' })).toBeVisible();
        } else {
          await page.keyboard.press('Escape');
        }
      }
      expect(await currentDefinition(baseId)).toBe(before);
    });
  }
});
