-- Simplification : retrait de six fonctions que plus rien n'appelle.
--
-- Vérifié avant retrait : aucune référence dans l'application, les Edge Functions, les
-- services, les scripts ni les workflows, et aucune autre fonction, policy ou vue de la base
-- ne les appelle. Aucune donnée n'est touchée.
--
--   create_base_from_model          remplacée par create_base_from_model_observation
--   mission_accounts                remplacée par mission_accounts_owned
--   search_patient_ids_by_identity  remplacée par search_patient_ids
--   mission_account_lookup          plus aucun appelant depuis la gestion des identifiants de mission
--   record_completion_summary       simple relais vers record_completion_summary_in_context
--   assert_no_unknown_fields        remplacée par form_record_assert_known_data
--
-- Les trois premières restaient en place pour les clients déjà déployés : aucune institution
-- n'a d'ancienne installation.
--
-- Volontairement CONSERVÉES, bien que l'application ne les appelle pas :
--   assert_export_columns_safe      citée par la documentation comme garde d'export
--   calculated_field_rule_conflicts diagnostic en lecture seule pour l'exploitant
--
-- Retour arrière : recréer la fonction avec sa dernière définition (et ses droits) dans
-- 20261001170000 (create_base_from_model), 20260811120000 (mission_accounts),
-- 20260912160000 (search_patient_ids_by_identity), 20260729104500 (mission_account_lookup),
-- 20261005090000 (record_completion_summary), 20260616097400 (assert_no_unknown_fields).

begin;

drop function public.create_base_from_model(text, text, uuid);
drop function public.mission_accounts(uuid);
drop function public.search_patient_ids_by_identity(uuid, text, int, int);
drop function public.mission_account_lookup(text);
drop function public.record_completion_summary(uuid, text, jsonb, text, text);
drop function public.assert_no_unknown_fields(uuid, text, jsonb);

commit;
