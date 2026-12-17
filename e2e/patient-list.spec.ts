// =============================================================================
// Preuve navigateur L65 — liste patients (matrice P01 a P08 de
// docs/l61-liste-patients-recherche-tri-identite.md §4), dans un VRAI navigateur :
// rechargement reel, second appareil (second contexte), 360 px, clavier, coupure reseau.
//
// Le parcours passe par l'INTERFACE. Le client Supabase ne sert qu'aux FIXTURES : semer trois
// patients fictifs identifies, lire le gabarit, puis les supprimer logiquement a la fin.
//
// Prerequis (sinon SKIP explicite, jamais un succes silencieux) :
//   E2E_TARGET=staging, ou E2E_TARGET=local avec un preview ET un Supabase sur 127.0.0.1,
//   E2E_BASE_URL, identifiants MEDECIN (proprietaire de la base, droit d'identite),
//   E2E_MEDECIN_BASE_ID, E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY.
//   EDITEUR (facultatif) : collaborateur NON medecin, pour P06 cote ecran.
// =============================================================================
import type { Browser, Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { expect, test } from './staging-test';
import {
  backendConfigured, fixtureBackend, hasCredentials, medecinClient, roleClient, RUN_ID, seedBaseId, signIn,
} from './fixtures';

const SEARCH = /Rechercher un patient|Search patients/i;
const COLUMNS = /Colonnes affich.es|Displayed columns/i;
const SORT_MENU = /Changer le tri|Change sort order/i;
const COUNT = /patient\(s\) dans cette base|patient\(s\) in this base/i;

// Trois dossiers fictifs : un code commun (recherche par code), un nom unique (recherche
// nominative), une valeur numerique distincte (tri). L'ordre de creation differe volontairement
// de l'ordre de la variable.
const tag = RUN_ID.replace(/[^a-z0-9]/gi, '').toUpperCase();
const codePrefix = `L65${tag}`;
const SEEDS = [
  { suffix: 'A', offset: 1, name: `Zephyrine Fictive ${tag}` },
  { suffix: 'B', offset: 0, name: `Barnabe Fictif ${tag}` },
  { suffix: 'C', offset: 2, name: `Celestin Fictif ${tag}` },
] as const;
const code = (suffix: string) => `${codePrefix}-${suffix}`;

interface SortField { key: string; label: string; values: number[] }

async function openBase(page: Page, baseId: string): Promise<void> {
  await page.goto(`/bases/${baseId}`);
  await expect(page.getByText(COUNT)).toBeVisible();
}

/** Lance la recherche et attend la reponse du serveur : un resultat precedent ne compte pas. */
async function search(page: Page, term: string): Promise<void> {
  const box = page.getByRole('searchbox', { name: SEARCH });
  await box.fill(term);
  const answered = page.waitForResponse((r) => r.url().includes('/rest/v1/') && r.request().method() !== 'OPTIONS');
  await box.press('Enter');
  await answered;
  await page.waitForTimeout(300); // rendu de la reponse
}

/** Codes affiches, dans l'ordre, sur desktop (tableau) comme sur telephone (cartes). */
async function shownCodes(page: Page): Promise<string[]> {
  const buttons = page.getByRole('button', { name: /^[A-Z0-9]+[-A-Z0-9]*$/ });
  return (await buttons.allInnerTexts()).map((text) => text.trim()).filter((text) => /\d|-/.test(text));
}

async function headers(page: Page): Promise<string[]> {
  return (await page.getByRole('columnheader').allTextContents()).map((h) => h.trim()).filter(Boolean);
}

/** Aucune trace du terme dans l'adresse ni dans le stockage du navigateur (P08). */
async function expectNoTrace(page: Page, term: string): Promise<void> {
  expect(page.url().toLowerCase()).not.toContain(term.toLowerCase());
  const stored = await page.evaluate(() => JSON.stringify({
    local: Object.entries(localStorage).filter(([key]) => !key.startsWith('sb-')),
    session: Object.entries(sessionStorage),
  }));
  expect(stored.toLowerCase()).not.toContain(term.toLowerCase());
}

async function secondDevice(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, 'MEDECIN');
  return page;
}

test.describe('@l65 liste patients dans un navigateur reel', () => {
  test.describe.configure({ mode: 'serial' });
  let baseId: string;
  let client: SupabaseClient;
  let sortField: SortField | null = null;
  const created: string[] = [];

  test.beforeAll(async () => {
    if (!hasCredentials('MEDECIN') || !seedBaseId() || !backendConfigured()) {
      test.skip(true, 'Fixture indisponible : identifiants medecin, base et backend requis.');
    }
    fixtureBackend(); // tripwire anti-production
    baseId = seedBaseId()!;
    client = await medecinClient();

    // Variable patient entiere ou numerique du gabarit courant, si elle existe (P03/P04).
    const { data: base } = await client.from('base').select('current_template_version_id').eq('id', baseId).single();
    const { data: fields } = await client.from('template_field')
      .select('field_key, label, type, scope, is_multiple, min_value, max_value')
      .eq('template_version_id', base?.current_template_version_id)
      .eq('scope', 'patient').in('type', ['integer', 'number']).eq('is_multiple', false)
      .order('display_order');
    const candidate = (fields ?? []).find((f) => f.min_value == null || f.max_value == null || Number(f.max_value) - Number(f.min_value) >= 2);
    if (candidate) {
      const low = candidate.min_value == null ? 1 : Number(candidate.min_value);
      sortField = { key: candidate.field_key, label: candidate.label, values: [low, low + 1, low + 2] };
    }

    for (const seed of SEEDS) {
      const data = sortField ? { [sortField.key]: sortField.values[seed.offset] } : {};
      const { data: row, error } = await client.rpc('create_patient', {
        p_base_id: baseId, p_patient_code: code(seed.suffix), p_full_name: seed.name,
        p_date_of_birth: '1980-01-01', p_phone: null, p_address: null,
        p_external_identifier: null, p_permanent_data: data,
      });
      if (error) throw new Error(`Fixture indisponible : creation du patient fictif impossible (${error.message}).`);
      created.push((row as { id: string }).id);
    }
  });

  test.afterAll(async () => {
    // La suppression logique des trois dossiers fictifs EST le nettoyage de la fixture.
    for (const id of created) {
      await client?.rpc('soft_delete_patient', { p_patient_id: id, p_reason: `Nettoyage E2E L65 ${RUN_ID}` }).then(() => {}, () => {});
    }
    await client?.auth.signOut().catch(() => {});
  });

  test('P02 : la recherche par code filtre cote serveur, puis s efface', async ({ page }) => {
    await signIn(page, 'MEDECIN');
    await openBase(page, baseId);
    const before = await page.getByText(COUNT).innerText();

    await search(page, codePrefix);
    await expect(page.getByText(/^3 patient\(s\)/)).toBeVisible();
    expect((await shownCodes(page)).sort()).toEqual([code('A'), code('B'), code('C')]);

    await page.getByRole('button', { name: /Effacer la recherche|Clear search/i }).click();
    await expect(page.getByText(COUNT)).toHaveText(before);
  });

  test('P05 + P08 : la recherche nominative rend un code, jamais le nom, et ne laisse aucune trace', async ({ page }) => {
    const term = SEEDS[0].name;
    await signIn(page, 'MEDECIN');
    await openBase(page, baseId);

    // Casse et accents ignores : le terme est saisi en minuscules.
    await search(page, term.toLowerCase());
    await expect(page.getByText(/^1 patient\(s\)/)).toBeVisible();
    expect(await shownCodes(page)).toEqual([code('A')]);
    // Le nom n'apparait nulle part dans la page, hors du champ de saisie lui-meme.
    await expect(page.locator('main').getByText(term, { exact: false })).toHaveCount(0);
    await expectNoTrace(page, term);

    // Rechargement reel : le terme ne survit pas.
    await page.reload();
    await expect(page.getByRole('searchbox', { name: SEARCH })).toHaveValue('');
    await expectNoTrace(page, term);
  });

  test('P06 + P07 : retirer le droit d identite rend la recherche nominative muette, le code reste cherchable', async ({ page }) => {
    test.skip(!hasCredentials('EDITEUR'), 'EDITEUR absent : P06 et la revocation restent prouves en base.');
    const editor = await roleClient('EDITEUR');
    const editorId = (await editor.auth.getUser()).data.user?.id ?? '';
    await editor.auth.signOut().catch(() => {});
    const { data: access } = await client.from('base_access')
      .select('id, can_view_identity, can_view_raw_documents, can_edit_structured_data, can_export_data, can_manage_access')
      .eq('base_id', baseId).eq('user_id', editorId).is('revoked_at', null).maybeSingle();
    test.skip(!access?.can_view_identity, 'EDITEUR sans acces nominatif a cette base.');
    const original = access!;
    const setIdentity = (canView: boolean) => client.rpc('update_base_access_permissions', {
      p_access_id: original.id,
      p_can_view_identity: canView,
      p_can_view_raw_documents: original.can_view_raw_documents,
      p_can_edit_structured_data: original.can_edit_structured_data,
      p_can_export_data: original.can_export_data,
      p_can_manage_access: original.can_manage_access,
    });
    const term = SEEDS[1].name;
    const absent = `Absent Fictif ${tag}`;
    const resultFor = async (value: string) => {
      await search(page, value);
      await expect(page.getByRole('button', { name: /Effacer la recherche|Clear search/i })).toBeVisible();
      await expect(page.getByText(/^\d+ patient\(s\)/)).toBeVisible();
      return (await page.locator('main').innerText()).replace(value, 'TERME');
    };

    try {
      await signIn(page, 'EDITEUR');
      await openBase(page, baseId);
      // Avec le droit : le nom retrouve le dossier, affiche par son seul code.
      await resultFor(term);
      await expect(page.getByText(/^1 patient\(s\)/)).toBeVisible();
      expect(await shownCodes(page)).toEqual([code('B')]);

      // Le proprietaire retire le droit d'identite (fixture), puis l'ecran est recharge.
      const { error } = await setIdentity(false);
      expect(error).toBeNull();
      await openBase(page, baseId);
      const byName = await resultFor(term);
      expect(await shownCodes(page)).toEqual([]);
      const byAbsent = await resultFor(absent);
      // Meme reponse qu'un nom absent : rien ne laisse deviner que le dossier existe.
      expect(byName).toBe(byAbsent);
      await expectNoTrace(page, term);
      // Le code, lui, reste cherchable.
      await search(page, code('B'));
      await expect(page.getByRole('button', { name: code('B') })).toBeVisible();
    } finally {
      await setIdentity(true);
    }
  });

  test('P03 + P04 : tri par variable dans les deux sens, dit en clair', async ({ page }) => {
    test.skip(!sortField, 'Aucune variable patient numerique dans le gabarit courant.');
    const field = sortField!;
    await signIn(page, 'MEDECIN');
    await openBase(page, baseId);

    const readColumn = async () => {
      const index = (await page.getByRole('columnheader').allTextContents()).findIndex((h) => h.trim() === field.label);
      expect(index).toBeGreaterThanOrEqual(0);
      const rows = page.locator('tbody tr');
      const out: Array<{ code: string; value: number | null }> = [];
      for (let i = 0; i < await rows.count(); i += 1) {
        const cells = rows.nth(i).locator('td');
        const raw = (await cells.nth(index).innerText()).replace(/\s/g, '').replace(',', '.');
        out.push({ code: (await cells.first().innerText()).trim(), value: raw === '' || raw === '—' ? null : Number(raw) });
      }
      return out;
    };
    const expectOrdered = (rows: Array<{ value: number | null }>, direction: 'asc' | 'desc') => {
      const values = rows.map((r) => r.value);
      const firstNull = values.indexOf(null);
      const present = (firstNull < 0 ? values : values.slice(0, firstNull)) as number[];
      // Les valeurs absentes viennent en fin de liste, dans les deux sens.
      if (firstNull >= 0) expect(values.slice(firstNull).every((v) => v === null)).toBe(true);
      const sorted = [...present].sort((a, b) => (direction === 'asc' ? a - b : b - a));
      expect(present).toEqual(sorted);
    };

    // La colonne doit etre affichee pour lire l'ordre.
    if (!(await headers(page)).includes(field.label)) {
      await page.getByRole('button', { name: COLUMNS }).click();
      await page.getByRole('checkbox', { name: field.label }).check();
      await page.keyboard.press('Escape');
    }

    await page.getByRole('button', { name: SORT_MENU }).click();
    await page.getByLabel(/Trier les patients|Sort patients/i).selectOption(`field:${field.key}`);
    await expect(page.getByText(new RegExp(`tri : ${field.label}, ordre croissant|sorted by ${field.label}, ascending`))).toBeVisible();
    const asc = await readColumn();
    expectOrdered(asc, 'asc');
    const ascSeeds = asc.filter((r) => r.code.startsWith(codePrefix)).map((r) => r.code);
    if (ascSeeds.length === 3) expect(ascSeeds).toEqual([code('B'), code('A'), code('C')]);

    // La liste se relit sans remonter l'ecran : le menu est encore ouvert.
    await expect(page.getByRole('button', { name: SORT_MENU })).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: /Ordre d.croissant|Descending/i }).click();
    await expect(page.getByText(new RegExp(`tri : ${field.label}, ordre décroissant|sorted by ${field.label}, descending`))).toBeVisible();
    const desc = await readColumn();
    expectOrdered(desc, 'desc');
    const descSeeds = desc.filter((r) => r.code.startsWith(codePrefix)).map((r) => r.code);
    if (descSeeds.length === 3) expect(descSeeds).toEqual([code('C'), code('A'), code('B')]);
  });

  test('P01 : le choix de colonnes survit a un vrai rechargement et suit le compte sur un second appareil', async ({ page, browser }) => {
    await signIn(page, 'MEDECIN');
    await openBase(page, baseId);
    const initial = await headers(page);
    await page.getByRole('button', { name: COLUMNS }).click();
    const boxes = page.getByRole('checkbox');
    const total = await boxes.count();
    test.skip(total === 0, 'Aucune variable patient a masquer dans ce gabarit.');
    // Masque la derniere colonne cochee.
    let hidden = '';
    for (let i = total - 1; i >= 0; i -= 1) {
      if (await boxes.nth(i).isChecked()) {
        hidden = (await boxes.nth(i).getAttribute('aria-label')) ?? (await boxes.nth(i).locator('xpath=..').innerText()).trim();
        await boxes.nth(i).uncheck();
        break;
      }
    }
    test.skip(!hidden, 'Aucune colonne affichee a masquer.');
    await page.keyboard.press('Escape');

    try {
      await expect.poll(() => headers(page)).not.toContain(hidden);
      // Laisse la sauvegarde serveur partir avant de recharger.
      await page.waitForTimeout(1_500);

      await page.reload();
      await expect(page.getByText(COUNT)).toBeVisible();
      expect(await headers(page)).not.toContain(hidden);

      // Second appareil : autre contexte, stockage vierge, meme compte.
      const other = await secondDevice(browser);
      await openBase(other, baseId);
      expect(await headers(other)).not.toContain(hidden);
      await other.context().close();
    } finally {
      // Restaure le choix initial pour les autres parcours.
      await page.getByRole('button', { name: COLUMNS }).click();
      await page.getByRole('checkbox', { name: hidden }).check();
      await page.keyboard.press('Escape');
      await expect.poll(() => headers(page)).toEqual(initial);
      await page.waitForTimeout(1_500);
    }
  });

  test('360 px et clavier seul : recherche, tri et colonnes sans souris ni debordement', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await signIn(page, 'MEDECIN');
    await openBase(page, baseId);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);

    // Recherche : focus, saisie et validation au clavier.
    const box = page.getByRole('searchbox', { name: SEARCH });
    await box.focus();
    await page.keyboard.type(codePrefix);
    await page.keyboard.press('Enter');
    await expect(page.getByText(/^3 patient\(s\)/)).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);

    // Ouvrir un dossier depuis la liste, au clavier.
    // Sous 768 px, la liste est en cartes : le nom accessible commence par le code.
    await page.getByRole('button', { name: new RegExp(`^${code('A')}\\b`) }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/i);
    await page.goBack();
    await expect(page.getByText(COUNT)).toBeVisible();

    // Tri : ouverture du menu et choix du sens au clavier.
    await page.getByRole('searchbox', { name: SEARCH }).fill('');
    await page.getByRole('searchbox', { name: SEARCH }).press('Enter');
    const sortButton = page.getByRole('button', { name: SORT_MENU });
    await sortButton.focus();
    await page.keyboard.press('Enter');
    const descending = page.getByRole('button', { name: /Ordre d.croissant|Descending/i });
    await expect(descending).toBeVisible();
    await descending.focus();
    await page.keyboard.press('Space');
    await expect(page.getByText(/ordre décroissant|descending/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sortButton).toBeFocused();

    // Colonnes : ouverture et bascule d'une case au clavier, puis retour a l'etat initial.
    const columns = page.getByRole('button', { name: COLUMNS });
    await columns.focus();
    await page.keyboard.press('Enter');
    const first = page.getByRole('checkbox').first();
    await expect(first).toBeVisible();
    const wasChecked = await first.isChecked();
    await first.focus();
    await page.keyboard.press('Space');
    await expect(first).toBeChecked({ checked: !wasChecked });
    await page.keyboard.press('Space');
    await expect(first).toBeChecked({ checked: wasChecked });
    await page.keyboard.press('Escape');
    expect(await overflow()).toBeLessThanOrEqual(0);
  });

  test('P07 : coupure reseau reelle apres une recherche nominative, sans fuite du terme', async ({ page }) => {
    const term = SEEDS[2].name;
    await signIn(page, 'MEDECIN');
    await openBase(page, baseId);
    await search(page, term);
    await expect(page.getByText(/^1 patient\(s\)/)).toBeVisible();

    await page.context().setOffline(true);
    try {
      // Plus aucun resultat nominatif ne reste a l'ecran, et le terme n'est stocke nulle part.
      await expect(page.getByRole('button', { name: code('C') })).toHaveCount(0, { timeout: 10_000 });
      // Hors ligne, la lecture de la base disparait avec son champ : aucun champ ne garde le terme.
      const values = await page.locator('input').evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value));
      expect(values.join('|').toLowerCase()).not.toContain(term.toLowerCase());
      await expectNoTrace(page, term);
    } finally {
      await page.context().setOffline(false);
    }
    // Au retour du reseau, la liste repart sans le terme.
    await openBase(page, baseId);
    await expect(page.getByRole('searchbox', { name: SEARCH })).toHaveValue('');
    await expectNoTrace(page, term);
  });
});
