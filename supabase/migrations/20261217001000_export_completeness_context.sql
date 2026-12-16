-- Vitesse : vérifier la complétude des fiches d'un export sans recalculer les règles
-- de visibilité fiche par fiche.
--
-- Avant de produire un export, `export_incomplete_records` (20261006120000) écarte les
-- fiches où manque un champ obligatoire. Elle appelait `missing_required_fields` pour
-- chaque patient et chaque visite de la cohorte ; dès qu'un champ obligatoire était vide,
-- celle-ci recalculait `visibility_hidden_fields`, qui relit les règles et les variables
-- de chaque bloc visé. Sur un formulaire de 402 champs et 238 règles (données fictives),
-- 400 patients et 400 visites prenaient environ 6 s, et le temps croît avec la cohorte.
--
-- Désormais, la description de chaque version de formulaire est calculée une fois par
-- export avec `completion_version_context` (20261005090000, déjà utilisée par la file
-- « À compléter ») : champs saisissables par portée, blocs de chaque champ, et pour
-- chaque champ les règles qui peuvent le masquer, directement ou en cascade. Pour une
-- fiche, `export_record_missing_required_in_context` cherche les champs obligatoires
-- vides, puis, seulement s'il en trouve et qu'ils peuvent être masqués, les règles
-- déclenchées par ses données (`visibility_fired_rules_in_context`).
--
-- Le sens ne change pas. Une fiche est écartée si et seulement si
-- `missing_required_fields` rendait au moins une ligne :
--   - mêmes champs : obligatoires (`required = true`), non calculés, de la portée ;
--     pour une visite, mêmes filtres de groupe répétable et de type de visite ;
--   - même définition d'une valeur manquante : clé absente, null json ou chaîne vide
--     (une donnée manquante codée, un tableau vide ou un objet ne sont pas « vides ») ;
--   - même masquage : un champ est masqué si une règle « visible » déclenchée l'a dans
--     sa portée, ce qui est le résultat de `visibility_hidden_fields` (pilote absent ou
--     masqué, ou condition fausse) ;
--   - même cohorte : patients membres non supprimés, visites non supprimées membres de
--     la cohorte ou rattachées à un patient membre ; résultat sans doublon (UNION) ;
--   - une occurrence de groupe répétable est évaluée avec la fiche patient courante,
--     comme `occurrence_evaluation_data` : même fusion
--     (`occurrence_evaluation_data_in_context`), clés patient lues une fois par version.
-- Le test test/export-completeness-context.test.ts compare l'ancienne et la nouvelle
-- définition sur des données variées, champ masqué en cascade compris.
--
-- `missing_required_fields` reste inchangée (elle sert à l'enregistrement d'une fiche).
-- `export_incomplete_records` garde sa signature, SECURITY INVOKER, son search_path et
-- ses droits (CREATE OR REPLACE conserve le retrait de 20260819103000 : seule
-- service_role peut l'appeler). La nouvelle fonction n'est ouverte qu'à service_role,
-- comme l'export ; les fonctions qu'elle utilise reçoivent explicitement le même droit
-- pour service_role, comme celles de l'ancien chemin en avaient besoin.
--
-- Retour arrière : réappliquer la définition de export_incomplete_records de
-- 20261006120000, puis supprimer export_record_missing_required_in_context.

-- Vrai si la fiche a au moins un champ obligatoire vide et non masqué. `p_context` est le
-- résultat de `completion_version_context` pour la version de la fiche.
create or replace function public.export_record_missing_required_in_context(
  p_context jsonb, p_scope text, p_data jsonb,
  p_encounter_type text default null, p_group_section_key text default null
)
returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_unhideable boolean;
  v_hiders     text[];
  v_fired      varbit;
begin
  -- Champs obligatoires vides : memes filtres et meme definition du vide que
  -- `missing_required_fields`. On garde le masque des regles qui peuvent masquer chacun.
  select coalesce(bool_or(not (x.e ? 'hiders')), false),
         array_agg(x.e ->> 'hiders') filter (where x.e ? 'hiders')
    into v_unhideable, v_hiders
    from jsonb_array_elements(case when jsonb_typeof(p_context -> 'fieldsByScope' -> p_scope) = 'array'
                                   then p_context -> 'fieldsByScope' -> p_scope else '[]'::jsonb end) as x(e)
   where coalesce((x.e ->> 'required')::boolean, false)
     and (
       p_data is null
       or not (p_data ? (x.e ->> 'key'))
       or (p_data -> (x.e ->> 'key')) is null
       or jsonb_typeof(p_data -> (x.e ->> 'key')) = 'null'
       or (jsonb_typeof(p_data -> (x.e ->> 'key')) = 'string' and ((p_data -> (x.e ->> 'key')) #>> '{}') = '')
     )
     and (p_scope <> 'encounter' or (
         (p_group_section_key is not null and (x.e -> 'sections') ? p_group_section_key)
         or (p_group_section_key is null
             and not coalesce((x.e ->> 'inRepeatable')::boolean, false)
             and (p_encounter_type is null
                  or jsonb_typeof(x.e -> 'encounterTypes') is distinct from 'array'
                  or jsonb_array_length(x.e -> 'encounterTypes') = 0
                  or (x.e -> 'encounterTypes') ? p_encounter_type))
       ));

  -- Un champ vide qu'aucune regle ne peut masquer suffit.
  if v_unhideable then return true; end if;
  if v_hiders is null then return false; end if;

  -- Sinon, il faut un champ vide dont aucune regle declenchee ne le masque.
  v_fired := public.visibility_fired_rules_in_context(
    p_context -> 'rules', coalesce(p_data, '{}'::jsonb) || '{}'::jsonb);
  return exists (select 1 from unnest(v_hiders) h where bit_count(v_fired & h::varbit) = 0);
end $$;
revoke all on function public.export_record_missing_required_in_context(jsonb, text, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.export_record_missing_required_in_context(jsonb, text, jsonb, text, text)
  to service_role;

grant execute on function public.completion_version_context(uuid) to service_role;
grant execute on function public.visibility_fired_rules_in_context(jsonb, jsonb) to service_role;
grant execute on function public.rule_apply_op(text, jsonb, jsonb) to service_role;
grant execute on function public.rule_contains_any_hit(jsonb, jsonb) to service_role;
grant execute on function public.rule_contains_any_target_valid(jsonb) to service_role;
grant execute on function public.occurrence_patient_field_keys(uuid) to service_role;
grant execute on function public.occurrence_evaluation_data_in_context(jsonb, jsonb, jsonb) to service_role;

create or replace function public.export_incomplete_records(p_cohort_id uuid)
returns table (record_kind text, record_id uuid)
language sql stable set search_path = public, pg_temp as $$
  with patients as materialized (
    select p.id, p.template_version_id, p.data
      from public.cohort_member cm
      join public.patient p on p.id = cm.patient_id
     where cm.cohort_id = p_cohort_id
       and p.deleted_at is null
  ),
  encounters as materialized (
    select e.id, e.template_version_id, e.data, e.encounter_type, e.group_section_key,
           p.data as patient_data
      from public.encounter e
      join public.patient p on p.id = e.patient_id
     where e.deleted_at is null
       and (
         e.id in (
           select cem.encounter_id from public.cohort_encounter_member cem
            where cem.cohort_id = p_cohort_id
         )
         or e.patient_id in (
           select cm.patient_id from public.cohort_member cm where cm.cohort_id = p_cohort_id
         )
       )
  ),
  -- Une description par version de formulaire presente dans l'export, et les cles de
  -- portee patient qui completent une occurrence de groupe.
  contexts as materialized (
    select v.template_version_id,
           public.completion_version_context(v.template_version_id) as context,
           public.occurrence_patient_field_keys(v.template_version_id) as patient_keys
      from (select template_version_id from patients
            union
            select template_version_id from encounters) v
     where v.template_version_id is not null
  )
  select 'patient'::text, p.id
    from patients p
    join contexts c on c.template_version_id = p.template_version_id
   where public.export_record_missing_required_in_context(c.context, 'patient', p.data)
  union
  select 'encounter'::text, e.id
    from encounters e
    join contexts c on c.template_version_id = e.template_version_id
   where public.export_record_missing_required_in_context(
     c.context, 'encounter',
     case when e.group_section_key is null then e.data
          else public.occurrence_evaluation_data_in_context(c.patient_keys, e.patient_data, e.data) end,
     e.encounter_type, e.group_section_key
   );
$$;
