-- =============================================================================
-- 20261217040000_fields_in_use_shrinking_scan.sql
--
-- Éditeur de formulaire : `template_version_fields_in_use`, appelée à l'ouverture d'une
-- version pour savoir quelles variables portent déjà une valeur, est plus rapide.
--
-- Cause : la fonction énumérait toutes les clés de toutes les fiches et rencontres de la
-- version (`jsonb_object_keys`), puis les dédupliquait. Avec 2 000 patients et un
-- formulaire de 402 variables (données fictives), cela fait environ 740 000 lignes, soit
-- environ 0,53 s, et le temps croît avec la base.
--
-- Correction : on part des clés des variables de la version, par portée, et chaque
-- dossier lu retire celles qu'il porte. Un dossier qui ne porte aucune clé restante est
-- écarté par un seul test (`?|`), et la lecture s'arrête dès que toutes les clés sont
-- trouvées. Les variables rendues sont celles dont la clé a été trouvée dans un dossier
-- non supprimé de la même portée et de la même version : même règle qu'avant (clé de
-- premier niveau d'un objet, quelle que soit sa valeur). L'ordre des lignes rendues n'a
-- jamais été garanti ; l'éditeur en fait un ensemble.
--
-- Mesure locale (2 000 patients, 1 000 rencontres) : 0,53 s → 18 ms ; avec 200 variables
-- inutilisées en plus, cas le plus défavorable (chaque dossier est lu) : 0,56 s → 53 ms.
--
-- Migration ADDITIVE : aucune table, aucune donnée, aucune signature ne change ; la
-- fonction reste SECURITY DEFINER avec le même search_path et les mêmes droits.
--
-- Retour arrière : réappliquer `template_version_fields_in_use` de 20260920170000.
-- =============================================================================

create or replace function public.template_version_fields_in_use(p_version_id uuid)
returns setof uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  -- Clés encore à trouver, par portée : un objet {clé: true}, réduit à chaque dossier lu.
  v_patient   jsonb;
  v_encounter jsonb;
  v_keys      text[];
  v_data      jsonb;
  v_found     text[];
begin
  select coalesce(jsonb_object_agg(tf.field_key, true) filter (where tf.scope = 'patient'), '{}'::jsonb),
         coalesce(jsonb_object_agg(tf.field_key, true) filter (where tf.scope = 'encounter'), '{}'::jsonb)
    into v_patient, v_encounter
    from public.template_field tf
   where tf.template_version_id = p_version_id;

  if v_patient <> '{}'::jsonb then
    v_keys := array(select jsonb_object_keys(v_patient));
    for v_data in
      select p.data from public.patient p
       where p.template_version_id = p_version_id and p.deleted_at is null
         and jsonb_typeof(p.data) = 'object'
    loop
      continue when not (v_data ?| v_keys);
      v_found := array(select k from unnest(v_keys) k where v_data ? k);
      v_patient := v_patient - v_found;
      exit when v_patient = '{}'::jsonb;
      v_keys := array(select jsonb_object_keys(v_patient));
    end loop;
  end if;

  if v_encounter <> '{}'::jsonb then
    v_keys := array(select jsonb_object_keys(v_encounter));
    for v_data in
      select e.data from public.encounter e
       where e.template_version_id = p_version_id and e.deleted_at is null
         and jsonb_typeof(e.data) = 'object'
    loop
      continue when not (v_data ?| v_keys);
      v_found := array(select k from unnest(v_keys) k where v_data ? k);
      v_encounter := v_encounter - v_found;
      exit when v_encounter = '{}'::jsonb;
      v_keys := array(select jsonb_object_keys(v_encounter));
    end loop;
  end if;

  -- Restent dans v_patient / v_encounter les clés qu'aucun dossier ne porte.
  return query
    select tf.id
      from public.template_field tf
     where tf.template_version_id = p_version_id
       and not (case tf.scope when 'patient' then v_patient ? tf.field_key
                              when 'encounter' then v_encounter ? tf.field_key
                              else true end);
end $$;
