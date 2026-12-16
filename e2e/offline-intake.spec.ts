// =============================================================================
// Preuve navigateur O6 — feuille de route « saisie hors-ligne » (intake-only).
//
// Parcours pilote par l'INTERFACE sur un preview isole (service worker REEL, donc
// build construit : jamais `npm run dev`, dont le SW est desactive). Les appels au
// backend Supabase ne servent qu'aux FIXTURES (verification des lignes serveur,
// semage du doublon, nettoyage best-effort) — jamais pour simuler le parcours.
//
// Prerequis (sinon SKIP explicite, jamais un succes silencieux) :
//   E2E_TARGET=staging, ou E2E_TARGET=local avec un preview ET un Supabase sur 127.0.0.1,
//   E2E_BASE_URL (preview isole construit avec
//   VITE_OFFLINE_MODE=demo + VITE_OFFLINE_ADMIN_ACK=true + VITE_OFFLINE_INTAKE=demo),
//   identifiants MEDECIN (+CURATEUR pour l'isolation inter-comptes, +EDITEUR pour le
//   retrait de permission),
//   E2E_MEDECIN_BASE_ID, E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY.
//
// Couverture des 17 etapes de la feuille de route §O6. La perte de reponse APRES
// commit est prouvee au niveau PostgreSQL (test/offline-intake-rpc.test.ts) ; ici,
// l'etape 14 prouve le rejeu apres echec transport via la vraie UI et la vraie RPC.
// =============================================================================
import type { Page } from '@playwright/test';
import { expect, test } from './staging-test';
import {
  backendConfigured, credentials, fixtureBackend, hasCredentials, medecinClient,
  roleClient, seedBaseId, signIn, uniquePatientCode,
} from './fixtures';

const OFFLINE_BANNER = /la consultation de la base est indisponible|browsing this base is unavailable/i;
const PREPARE_BUTTON = /Pr.parer la saisie hors-ligne|Prepare offline intake/i;

async function goToBase(page: Page, baseId: string): Promise<void> {
  await page.goto(`/bases/${baseId}`);
}

// Le champ date est un selecteur (bouton + dialogue jour/mois/annee), pas un <input type=date>.
async function pickDate(page: Page, label: RegExp, iso: string): Promise<void> {
  const [year, month, day] = iso.split('-');
  await page.getByRole('button', { name: label }).click();
  const picker = page.getByRole('dialog', { name: /S.lecteur de date|Date picker/i });
  await picker.getByRole('textbox', { name: /Jour|Day/i }).fill(day);
  await picker.getByRole('textbox', { name: /Mois|Month/i }).fill(month);
  await picker.getByRole('textbox', { name: /Ann.e|Year/i }).fill(year);
  await picker.getByRole('button', { name: /Utiliser cette date|Use this date/i }).click();
}

// Au retour du reseau, l'application peut deja avoir rejoue la file : le bouton est alors
// desactive (plus rien n'attend). On ne clique que s'il reste une ecriture a envoyer ; les
// assertions qui suivent attendent le resultat dans tous les cas.
async function syncNow(page: Page): Promise<void> {
  await page.goto('/sync');
  const button = page.getByRole('button', { name: /Synchroniser maintenant|Sync now/i });
  await expect(button).toBeVisible();
  const enabled = await expect(button).toBeEnabled({ timeout: 3_000 }).then(() => true, () => false);
  if (enabled) await button.click();
}

test.describe('@critical saisie hors-ligne (intake-only)', () => {
  let baseId: string;
  let code1: string;
  let code2: string;
  let code3: string;

  test.beforeAll(() => {
    if (!hasCredentials('MEDECIN') || !seedBaseId() || !backendConfigured()) {
      test.skip(true, 'Fixture indisponible : staging + identifiants medecin + base + backend requis.');
    }
    fixtureBackend(); // tripwire anti-production
    baseId = seedBaseId()!;
    code1 = uniquePatientCode('OFF');
    code2 = uniquePatientCode('OFF');
    code3 = uniquePatientCode('OFF');
  });

  test('cree un patient hors-ligne, survit au rechargement puis se synchronise sans doublon', async ({ page }) => {
    test.setTimeout(120_000);
    // ---------- 1-2) version attendue + connexion en ligne ----------
    await signIn(page, 'MEDECIN');
    await page.goto('/sync');
    const commit = await page.getByText(/Commit/i).locator('..').textContent().catch(() => null);
    test.info().annotations.push({ type: 'sha', description: commit?.trim() ?? 'inconnu' });

    await goToBase(page, baseId);
    // Le preview doit avoir la saisie hors-ligne ACTIVEE ; sinon SKIP explicite.
    // La base se charge apres la navigation : attendre le bouton avant de conclure a son absence.
    const prepareVisible = await page.getByRole('button', { name: PREPARE_BUTTON }).first()
      .waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
    test.skip(!prepareVisible, 'Le preview ne transporte pas VITE_OFFLINE_INTAKE=demo : preuve impossible.');

    // ---------- 3) preparation du contexte (formulaire SEUL) ----------
    await page.getByRole('button', { name: PREPARE_BUTTON }).first().click();
    await expect(page.getByText(/saisie hors-ligne pr.te|intake ready/i)).toBeVisible();

    // ---------- 4) hors-ligne : lecture de la base BLOQUEE ----------
    await page.context().setOffline(true);
    await goToBase(page, baseId);
    await expect(page.getByText(OFFLINE_BANNER)).toBeVisible();
    await expect(page.getByRole('button', { name: code1 })).toHaveCount(0); // aucune liste serveur

    // ---------- 5-6) creation d'un patient + donnees permanentes ----------
    await page.getByRole('button', { name: /Cr.er un patient hors-ligne|Create a patient offline/i }).first().click();
    await page.getByLabel(/Nom complet|Full name/i).fill(`Fictif ${code1}`);
    await pickDate(page, /Date de naissance|Date of birth/i, '1990-01-01');
    await page.getByLabel(/Code patient|Patient code/i).fill(code1);
    await page.getByRole('button', { name: /Enregistrer le patient|Save patient/i }).click();

    // ---------- 7) le patient n'apparait QUE dans la file locale ----------
    await expect(page.getByText(OFFLINE_BANNER)).toBeVisible();
    await expect(page.getByText(code1, { exact: true })).toBeVisible();

    // ---------- 8) premiere rencontre DEPENDANTE ----------
    await page.getByRole('button', { name: /Ajouter une rencontre|Add encounter/i }).first().click();
    await page.getByLabel(/Date de la rencontre|Encounter date/i).fill('2026-08-21');
    await page.getByRole('button', { name: /Enregistrer la rencontre|Save encounter/i }).click();
    await expect(page.getByText(OFFLINE_BANNER)).toBeVisible();

    // ---------- 9-10) rechargement hors-ligne : la saisie survit ----------
    await page.reload();
    await expect(page.getByText(OFFLINE_BANNER)).toBeVisible();
    await expect(page.getByText(code1, { exact: true })).toBeVisible(); // patient toujours en file
    await expect(page.getByText(/Rencontre \(dossier local\)|Encounter \(local record\)/i)).toBeVisible();

    // ---------- 11-12) retour du reseau + synchronisation ordonnee ----------
    await page.context().setOffline(false);
    await syncNow(page);
    await expect(page.getByText(/Patients cr..s\s*:\s*1|Patients created\s*:\s*1/i)).toBeVisible();
    await expect(page.getByText(/Rencontres cr..es\s*:\s*1|Encounters created\s*:\s*1/i)).toBeVisible();

    // Verification SERVEUR (fixture) : exactement UNE ligne patient, UNE rencontre liee.
    const client = await medecinClient();
    const { data: rows } = await client.from('patient')
      .select('id, patient_code, encounter(id)').eq('base_id', baseId)
      .eq('patient_code', code1)
      .is('deleted_at', null);
    expect(rows).toHaveLength(1);
    const created = rows?.[0] as { id: string; encounter: { id: string }[] };
    expect(created.encounter).toHaveLength(1);

    // ---------- 13) relecture EN LIGNE : le patient est dans la base ----------
    // La liste est paginee : on retrouve le patient par la recherche, comme un utilisateur.
    await goToBase(page, baseId);
    const search = page.getByRole('searchbox', { name: /Rechercher un patient|Search for a patient/i });
    await search.fill(code1);
    await search.press('Enter');
    await expect(page.getByRole('button', { name: code1 })).toBeVisible();

    // ---------- 14) rejeu apres echec transport (reponse jamais recue) ----------
    await page.context().setOffline(true);
    await goToBase(page, baseId);
    await page.getByRole('button', { name: /Cr.er un patient hors-ligne|Create a patient offline/i }).first().click();
    await page.getByLabel(/Nom complet|Full name/i).fill(`Fictif ${code2}`);
    await pickDate(page, /Date de naissance|Date of birth/i, '1991-02-02');
    await page.getByLabel(/Code patient|Patient code/i).fill(code2);
    await page.getByRole('button', { name: /Enregistrer le patient|Save patient/i }).click();
    await expect(page.getByText(OFFLINE_BANNER)).toBeVisible();
    await expect(page.getByText(code2, { exact: true })).toBeVisible();

    await page.context().setOffline(false);
    // Premiere tentative : la reponse est PERDUE (transport coupe, commit eventuel ignore).
    let cut = true;
    let attempts = 0;
    await page.route('**/rpc/replay_patient_create', async (route) => {
      attempts += 1;
      if (cut) { cut = false; return route.abort('connectionreset'); }
      return route.fallback();
    });
    await syncNow(page);
    // La premiere tentative a bien ete coupee (sinon la preuve du rejeu serait vide).
    await expect.poll(() => cut, { timeout: 10_000 }).toBe(false);
    // Rejeu : la MEME cle atteint la RPC idempotente -> jamais deux lignes. Le bouton est
    // desactive quand plus rien n'attend ; on ne relance que s'il reste une ecriture.
    const syncButton = page.getByRole('button', { name: /Synchroniser maintenant|Sync now/i });
    await expect.poll(async () => {
      if (await syncButton.isEnabled().catch(() => false)) await syncButton.click().catch(() => {});
      const { data } = await client.from('patient')
        .select('id').eq('base_id', baseId).eq('patient_code', code2).is('deleted_at', null);
      return data?.length ?? -1;
    }, { timeout: 20_000, intervals: [500, 1_000, 2_000] }).toBe(1);
    await page.unroute('**/rpc/replay_patient_create');
    expect(attempts).toBeGreaterThanOrEqual(2);
    await expect(page.getByText(/Aucune modification en attente|No pending changes/i)).toBeVisible();
    const { data: rows2 } = await client.from('patient')
      .select('id').eq('base_id', baseId).eq('patient_code', code2).is('deleted_at', null);
    expect(rows2).toHaveLength(1);

    // ---------- 15) doublon de code -> rejet VISIBLE (jamais silencieux) ----------
    // Semage SERVEUR du doublon (fixture de setup uniquement) :
    await client.rpc('create_patient', {
      p_base_id: baseId, p_patient_code: code3, p_full_name: 'Deja Enregistre',
      p_date_of_birth: '1985-05-05', p_phone: null, p_address: null,
      p_external_identifier: null, p_permanent_data: {},
    });
    await page.context().setOffline(true);
    await goToBase(page, baseId);
    await page.getByRole('button', { name: /Cr.er un patient hors-ligne|Create a patient offline/i }).first().click();
    await page.getByLabel(/Nom complet|Full name/i).fill(`Fictif ${code3}`);
    await pickDate(page, /Date de naissance|Date of birth/i, '1985-05-05');
    await page.getByLabel(/Code patient|Patient code/i).fill(code3);
    await page.getByRole('button', { name: /Enregistrer le patient|Save patient/i }).click();
    // Attendre l'enregistrement local avant de rendre le reseau.
    await expect(page.getByText(code3, { exact: true })).toBeVisible();
    await page.context().setOffline(false);
    await syncNow(page);
    // Le rejet apparait dans le Centre de synchronisation avec sa cause.
    await expect(page.getByText(/Rejets d.finitifs|Permanent rejections/i)).toBeVisible();
    // Cause lisible, jamais le texte brut du serveur ni « [object Object] ».
    await expect(page.getByText(/existe d.j. dans la base|already exists in the base/i).first()).toBeVisible();
    await expect(page.getByText(/\[object Object\]|duplicate key|uq_identity_base_code/i)).toHaveCount(0);

    // Nettoyage best-effort du residu serveur (fixtures uniquement).
    for (const code of [code1, code2, code3]) {
      const { data: found } = await client.from('patient')
        .select('id').eq('base_id', baseId).eq('patient_code', code).is('deleted_at', null);
      for (const row of (found ?? []) as { id: string }[]) {
        await client.rpc('soft_delete_patient', { p_patient_id: row.id, p_reason: `Nettoyage E2E intake ${code}` }).then(() => {}, () => {});
      }
    }
    await client.auth.signOut();
  });

  test('deconnexion : purge verifiable ; le compte suivant ne voit aucune donnee locale', async ({ page }) => {
    test.setTimeout(90_000);
    const code5 = uniquePatientCode('OFF');
    await signIn(page, 'MEDECIN');

    // Une saisie reste EN ATTENTE (jamais synchronisee) au moment de la deconnexion.
    await goToBase(page, baseId);
    await page.getByRole('button', { name: PREPARE_BUTTON }).first().click();
    await expect(page.getByText(/saisie hors-ligne pr.te|intake ready/i)).toBeVisible();
    await page.context().setOffline(true);
    await goToBase(page, baseId);
    await page.getByRole('button', { name: /Cr.er un patient hors-ligne|Create a patient offline/i }).first().click();
    await page.getByLabel(/Nom complet|Full name/i).fill(`Fictif ${code5}`);
    await pickDate(page, /Date de naissance|Date of birth/i, '1993-04-04');
    await page.getByLabel(/Code patient|Patient code/i).fill(code5);
    await page.getByRole('button', { name: /Enregistrer le patient|Save patient/i }).click();
    await expect(page.getByText(code5, { exact: true })).toBeVisible();
    const before = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    expect(before).toContain('meddata-offline');

    // La deconnexion previent qu'une saisie non synchronisee sera detruite, puis purge tout.
    await page.getByRole('button', { name: /Se d.connecter|Sign out/i }).first().click();
    const warning = page.getByRole('dialog', { name: /non synchronis|unsynced/i });
    await expect(warning).toBeVisible();
    await warning.getByRole('button', { name: /D.truire|Destroy/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect.poll(async () => page.evaluate(async () =>
      (await indexedDB.databases()).map((d) => d.name))).not.toContain('meddata-offline');

    // Second compte : aucune donnee locale du premier n'est visible.
    await page.context().setOffline(false);
    await signIn(page, 'CURATEUR');
    await page.goto('/sync');
    await expect(page.getByText(/Aucune modification en attente|No pending changes/i)).toBeVisible();
    await expect(page.getByText(code5)).toHaveCount(0);

    // Rien n'est parti au serveur : la saisie detruite n'a cree aucune ligne.
    const client = await medecinClient();
    const { data: rows5 } = await client.from('patient').select('id').eq('base_id', baseId).eq('patient_code', code5);
    expect(rows5).toHaveLength(0);
    await client.auth.signOut();
    void credentials;
  });
  test('permission retiree pendant la saisie : rejet visible, aucune ligne serveur', async ({ page }) => {
    test.setTimeout(90_000);
    test.skip(!hasCredentials('EDITEUR'), 'Fixture indisponible : identifiants EDITEUR (collaborateur editeur de la base) requis.');
    const code4 = uniquePatientCode('OFF');
    const owner = await medecinClient();
    const editor = await roleClient('EDITEUR');
    const editorId = (await editor.auth.getUser()).data.user?.id;
    const { data: access } = await owner.from('base_access')
      .select('id, can_view_identity, can_view_raw_documents, can_edit_structured_data, can_export_data, can_manage_access')
      .eq('base_id', baseId).eq('user_id', editorId ?? '').is('revoked_at', null).single();
    expect(access, 'acces editeur seme dans la base').toBeTruthy();
    const original = access as {
      id: string; can_view_identity: boolean; can_view_raw_documents: boolean;
      can_edit_structured_data: boolean; can_export_data: boolean; can_manage_access: boolean;
    };
    const setEdit = (canEdit: boolean) => owner.rpc('update_base_access_permissions', {
      p_access_id: original.id,
      p_can_view_identity: original.can_view_identity,
      p_can_view_raw_documents: original.can_view_raw_documents,
      p_can_edit_structured_data: canEdit,
      p_can_export_data: original.can_export_data,
      p_can_manage_access: original.can_manage_access,
    });
    try {
      // Saisie hors-ligne par le collaborateur, avec un contexte prepare en ligne.
      await signIn(page, 'EDITEUR');
      await goToBase(page, baseId);
      await page.getByRole('button', { name: PREPARE_BUTTON }).first().click();
      await expect(page.getByText(/saisie hors-ligne pr.te|intake ready/i)).toBeVisible();
      await page.context().setOffline(true);
      await goToBase(page, baseId);
      await page.getByRole('button', { name: /Cr.er un patient hors-ligne|Create a patient offline/i }).first().click();
      await page.getByLabel(/Nom complet|Full name/i).fill(`Fictif ${code4}`);
      await pickDate(page, /Date de naissance|Date of birth/i, '1992-03-03');
      await page.getByLabel(/Code patient|Patient code/i).fill(code4);
      await page.getByRole('button', { name: /Enregistrer le patient|Save patient/i }).click();
      await expect(page.getByText(code4, { exact: true })).toBeVisible();

      // Pendant la coupure, le proprietaire retire le droit d'ecriture.
      const { error: revokeError } = await setEdit(false);
      expect(revokeError).toBeNull();

      // Retour du reseau : le serveur reevalue les droits et refuse, sans doublon ni ligne.
      await page.context().setOffline(false);
      await syncNow(page);
      await expect(page.getByText(/Rejets d.finitifs|Permanent rejections/i)).toBeVisible();
      await expect(page.getByText(/ne permettent plus cette cr.ation|no longer allows this creation/i)).toBeVisible();
      const { data: rows4 } = await owner.from('patient')
        .select('id').eq('base_id', baseId).eq('patient_code', code4);
      expect(rows4).toHaveLength(0);
    } finally {
      await setEdit(original.can_edit_structured_data).then(() => {}, () => {});
      await owner.auth.signOut().catch(() => {});
      await editor.auth.signOut().catch(() => {});
    }
  });
});
