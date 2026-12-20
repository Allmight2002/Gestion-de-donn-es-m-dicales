import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  inspectFunctionPrivileges,
  loadFunctionPrivilegeInventory,
  verifyFunctionPrivileges,
} from '../scripts/verify-function-privileges.mjs';
import { startTestDb, type TestDb } from './harness/db';

let db: TestDb;

beforeAll(async () => {
  db = await startTestDb();
}, 120_000);

afterAll(async () => {
  await db.stop();
});

describe('inventaire SECURITY DEFINER', () => {
  test('classe chaque signature autorisee sans doublon', () => {
    const { inventory, signatures, serviceRoleSignatures } = loadFunctionPrivilegeInventory();
    expect(inventory.categories).toHaveLength(8);
    // +3 (L30) : les deux RPC de conversion des options, et update_template_field portant
    // p_allowed_options. Les ANCIENNES signatures restent listees et en service — un client
    // non rafraichi doit continuer d'appeler la sienne.
    // +1 (L31) : reorder_template_sections. Le reordonnancement passe par une RPC parce que
    // la liste doit contenir EXACTEMENT les sections de la version, ce qu'une ecriture
    // directe ne saurait garantir.
    // +1 (L20) : nouvelle surcharge update_template_field avec p_is_multiple.
    // +1 (L35) : nouvelle surcharge update_template_field avec p_formula. Meme raison qu'aux
    // lots precedents -- les signatures anterieures restent listees et en service, pour qu'une
    // copie non rafraichie de l'application continue d'appeler la sienne.
    // +2 (saisie hors-ligne O1) : replay_patient_create et replay_encounter_create. Le rejeu
    // des creations hors-ligne passe par des RPC securisees pour que l'idempotence, les droits,
    // les doublons et l'integrite restent controles par le serveur.
    // +3 (L54) : add_template_section, move_template_section et reorder_template_section_siblings.
    // La hierarchie de sections se pilote par RPC parce que le parent, la fratrie et le preordre
    // d'affichage doivent rester coherents sous verrou de version, ce qu'une ecriture directe ne
    // saurait garantir.
    // +1 (L55) : set_diagnosis_configuration. La configuration diagnostique doit etre ecrite
    // sous le verrou de version, apres controle de propriete du gabarit, de gel de la version
    // et de compatibilite du client ; une ecriture directe de la colonne les contournerait.
    // +2 (L58) : import_template_section et preview_template_section_import. L'import d'un
    // bloc doit prendre le verrou de version et renumeroter les sections -- deux primitives
    // revoquees de authenticated --, et lire une version source lisible via can_read_template
    // sans en etre proprietaire ; sous invoker une source interdite ne leverait pas, elle
    // rendrait zero ligne. La previsualisation partage le MEME prologue d'autorisation, sans
    // quoi les deux chemins divergeraient.
    // +4 UX-2 : brouillons privés et consommation atomique, droits actuels vérifiés.
    // +2 UX-14(c) : preview_rule_batch et create_rule_batch. Appliquer une même condition à
    // plusieurs cibles doit valider l'ensemble puis écrire en une transaction rejouable ;
    // une boucle d'insertions depuis le navigateur laisserait des règles à moitié créées.
    // +5 UX-16 : trois gardes internes et les deux RPC de lecture/ecriture atomique des
    // rubriques communes. L'inventaire force leur revue d'autorisation et leur search_path.
    // +1 UX-12(c) : la recherche nominative traverse la frontiere d’identite une seule fois,
    // dans une fonction qui verifie role et permission, journalise l’acces et ne rend que des
    // identifiants. L’inventaire force la revue de cette autorisation.
    // +9 E1 : RPC de préparation persistante et challenge de purge ; les helpers
    // internes et les tables restent fermés aux clients.
    // +1 E2 : application atomique ; la table de contexte, les helpers de copie et le
    // rattachement cross-template restent fermes aux clients.
    // +4 E3 : lectures de contexte et compléments atomiques patient/rencontre. Le serveur
    // calcule l'applicabilité, protège l'empreinte et contrôle portée, révision et provenance.
    // +1 L69 : creation d occurrence rejouable par cle serveur, avec controle des droits a chaque rejeu.
    // +2 L72e : surcharges declaratives de update_patient et update_patient_compatible. Elles
    // controlent la permission de suppression avant tout verrou et deleguent l'ecriture de la
    // fiche aux fonctions existantes ; le predicat et les helpers de retrait restent fermes.
    // +1 audit UI mobile, lot 8 : list_my_work_drafts. La page « A faire » retrouve les
    // brouillons de la personne connectee sans en connaitre la cible ; la table reste fermee aux
    // clients, et la lecture ne rend que des metadonnees filtrees par les droits actuels.
    // +1 transfert par fichier : import_template_definition. Il ecrit les rubriques communes
    // (table sans policy d'ecriture) sous le marqueur de rattachement, comme la recopie ; il
    // verifie donc lui-meme le role medecin/administrateur et ne cree qu'un gabarit personnel.
    // +1 rename_base : renommage d une base, proprietaire seul, avec controle du nom lu.
    // +1 recherche globale : search_patient_ids. Code OU nom en un seul champ ; la partie
    // nominative traverse patient_identity (sans policy) apres role + permission, et ne rend
    // que des identifiants.
    // +2 jeu de variables deja utilise (20261005010000) : surcharge update_template_field
    // portant p_option_replacements, et template_field_usage. Le retrait d'option doit
    // reecrire, journaliser puis retirer en UNE transaction sous verrou de la variable ; la
    // lecture d'usage ne rend que des comptes, au seul proprietaire du gabarit.
    // +1 vitesse RLS (20261216190000) : accessible_base_ids. Les politiques de lecture des
    // dossiers et rencontres evaluent has_base_access une fois par base, plus par ligne ; la
    // fonction ne rend que les identifiants des bases que l'appelant lit deja.
    // +2 lecture assistee des feuilles papier (20261217120000) : paper_reading_context et
    // review_paper_proposals. Curateur affecte seul, cas en cours ; le contexte ne rend que la
    // version du formulaire et l'etat du document, la decision ne touche que la provenance.
    // +1 service_role : record_paper_reading, seule ecriture des propositions de lecture.
    // +2 vitesse RLS des formulaires (20261218010000) : readable_template_version_ids et
    // owned_template_version_ids. Les politiques des variables, sections et regles evaluent
    // can_read_template / owns_template une fois par requete, plus par ligne ; les fonctions
    // ne rendent que les identifiants des versions que l'appelant lit ou modifie deja.
    // +3 lecture d une feuille papier dans la saisie (20261220120000) : paper_entry_context,
    // review_paper_entry_proposals et link_paper_entry_reading. Droit de saisie dans la base,
    // personne qui a lu seulement ; le rattachement exige une fiche de cette base creee par elle.
    // +1 service_role : record_paper_entry_reading, seule ecriture de ces propositions.
    expect(signatures).toHaveLength(164);
    expect(serviceRoleSignatures).toHaveLength(14);
    expect(new Set([...signatures, ...serviceRoleSignatures]).size).toBe(178);
  });

  test('interdit anon, refuse les derives et fixe tous les search_path', async () => {
    const functions = await db.admin.query<{
      signature: string;
      config: string[] | null;
      anon_can_execute: boolean;
      authenticated_can_execute: boolean;
      service_role_can_execute: boolean;
    }>(`
      select
        p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
        p.proconfig as config,
        has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
        has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_can_execute
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.prosecdef
      order by 1
    `);
    const privileges = await db.admin.query<{
      anon_can_create: boolean;
      authenticated_can_create: boolean;
    }>(`
      select
        has_schema_privilege('anon', 'public', 'CREATE') as anon_can_create,
        has_schema_privilege('authenticated', 'public', 'CREATE') as authenticated_can_create
    `);

    expect(inspectFunctionPrivileges(functions.rows, privileges.rows[0])).toEqual([]);

    // Supabase hébergé rend service_role exécuteur de toutes les fonctions internes.
    // Ce pouvoir d'administration ne doit pas transformer chaque trigger en commande
    // Edge inventoriée ; seules les signatures Edge attendues sont exigées et cloisonnées.
    expect(functions.rows.some((row) => row.signature === 'handle_new_user()')).toBe(true);
    const hostedRoleInheritance = functions.rows.map((row) => ({ ...row, service_role_can_execute: true }));
    expect(inspectFunctionPrivileges(hostedRoleInheritance, privileges.rows[0])).toEqual([]);
  });

  test('le controle distant en lecture seule accepte le schema reconstruit', async () => {
    await expect(verifyFunctionPrivileges(db.url)).resolves.toBeGreaterThan(85);
  });
});
