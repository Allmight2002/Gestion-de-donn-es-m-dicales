-- =============================================================================
-- 20261216220000_completion_queue_occurrence_keys.sql
--
-- File « À compléter » (`base_completion_queue_page`) et compteur « À faire »
-- (`my_todo_counts`) : vitesse des occurrences de groupe répétable.
--
-- Cause : pour CHAQUE occurrence, `occurrence_evaluation_data` cherchait chacune des
-- clés de la fiche patient dans `template_field`. Sous RLS, chaque ligne lue relance
-- la politique `tf_read` (`can_read_template(template_of_version(...))`), soit environ
-- 400 évaluations de politique par occurrence pour un formulaire de 400 variables.
-- Mesure locale (formulaire fictif de 402 variables et 238 règles, utilisateur sous
-- RLS) : 6 ms par occurrence, 80 % du temps de la file ; à 2 000 patients la file
-- prenait 9,3 s et dépassait le délai serveur de 8 s.
--
-- Correction : l'ensemble des clés de portée `patient` ne dépend que de la version.
--   * `occurrence_patient_field_keys(version)` le lit une fois, sous les mêmes
--     politiques (security invoker), sous forme d'objet `{clé: true}` ;
--   * `occurrence_evaluation_data_in_context(clés, fiche, occurrence)` fait la fusion
--     à partir de cet ensemble, sans lire de table ;
--   * `occurrence_evaluation_data` garde sa signature et appelle les deux : la règle
--     de fusion n'a qu'une définition ;
--   * la file et le compteur calculent l'ensemble une fois par version, à côté du
--     contexte de complétude, et le passent à chaque occurrence.
--
-- Résultat inchangé : une clé de la fiche entre si, et seulement si, une variable de
-- portée `patient` porte cette clé dans la version (même test que l'ancien `exists`).
-- Version absente : ensemble vide, rien n'est fusionné, comme avant.
--
-- Migration ADDITIVE : aucune table, aucune donnée, aucune signature existante ne
-- change ; aucune fonction security definer n'est ajoutée.
--
-- Retour arrière : réappliquer `occurrence_evaluation_data`, `base_completion_queue_page`
-- et `my_todo_counts` de 20261006120000, puis supprimer
-- `occurrence_evaluation_data_in_context(jsonb, jsonb, jsonb)` et
-- `occurrence_patient_field_keys(uuid)`.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Clés de portée `patient` d'une version
-- -----------------------------------------------------------------------------
create function public.occurrence_patient_field_keys(p_version uuid)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(tf.field_key, true), '{}'::jsonb)
    from public.template_field tf
   where tf.template_version_id = p_version
     and tf.scope = 'patient';
$$;
comment on function public.occurrence_patient_field_keys(uuid) is
  'Clés des variables de portée patient d''une version, en objet {clé: true}, pour occurrence_evaluation_data_in_context.';
revoke all on function public.occurrence_patient_field_keys(uuid) from public, anon;
grant execute on function public.occurrence_patient_field_keys(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Fusion du contexte, ensemble de clés fourni
-- -----------------------------------------------------------------------------
-- `?` sur un objet jsonb est une recherche dichotomique : la fusion d'une occurrence
-- ne lit plus aucune table.
create function public.occurrence_evaluation_data_in_context(
  p_patient_keys jsonb,
  p_patient_data jsonb,
  p_data jsonb
) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_data, '{}'::jsonb) || coalesce((
    select jsonb_object_agg(k.key, k.value)
      from jsonb_each(case when jsonb_typeof(p_patient_data) = 'object'
                           then p_patient_data else '{}'::jsonb end) k
     where jsonb_typeof(p_patient_keys) = 'object'
       and p_patient_keys ? k.key
  ), '{}'::jsonb);
$$;
comment on function public.occurrence_evaluation_data_in_context(jsonb, jsonb, jsonb) is
  'Occurrence complétée par les clés de la fiche présentes dans l''ensemble fourni (occurrence_patient_field_keys).';
revoke all on function public.occurrence_evaluation_data_in_context(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.occurrence_evaluation_data_in_context(jsonb, jsonb, jsonb) to authenticated;

-- Signature conservée : une seule définition de la fusion.
create or replace function public.occurrence_evaluation_data(
  p_version uuid,
  p_patient_data jsonb,
  p_data jsonb
) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select public.occurrence_evaluation_data_in_context(
    public.occurrence_patient_field_keys(p_version), p_patient_data, p_data);
$$;

-- -----------------------------------------------------------------------------
-- 3. File « À compléter » : corps de 20261006120000, ensemble de clés par version
-- -----------------------------------------------------------------------------
create or replace function public.base_completion_queue_page(
  p_base_id uuid,
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with params as (
    select greatest(1, least(coalesce(p_limit, 50), 500))::int as lim,
           greatest(0, coalesce(p_offset, 0))::int as off
  ),
  patients as materialized (
    select p.id, p.patient_code, p.validation_status, p.template_version_id, p.data, p.created_at
      from public.patient p
     where p.base_id = p_base_id and p.deleted_at is null
  ),
  encounters as materialized (
    select e.id, e.patient_id, p.patient_code, e.encounter_type, e.encounter_date, e.group_section_key,
           e.validation_status, e.template_version_id, e.data, e.created_at,
           p.data as patient_data
      from public.encounter e
      join patients p on p.id = e.patient_id
     where e.deleted_at is null and e.validation_status <> 'curated'
  ),
  versions as materialized (
    select v.id, public.completion_version_context(v.id) as ctx,
           public.occurrence_patient_field_keys(v.id) as patient_keys
      from (select template_version_id as id from patients where validation_status <> 'curated'
            union
            select template_version_id from encounters) v
  ),
  -- Materialise : sinon l'appel est recopie dans chaque expression qui lit le resume, et
  -- le resume de chaque dossier est calcule plusieurs fois.
  pat_summaries as materialized (
    select p.id, p.patient_code, p.validation_status, p.created_at,
           public.record_completion_summary_in_context(v.ctx, 'patient', p.data) as v
      from patients p
      left join versions v on v.id = p.template_version_id
     where p.validation_status <> 'curated'
  ),
  enc_summaries as materialized (
    select e.id, e.patient_id, e.patient_code, e.encounter_type, e.encounter_date,
           e.validation_status, e.created_at,
           public.record_completion_summary_in_context(
             v.ctx, 'encounter',
             case when e.group_section_key is null then e.data
                  else public.occurrence_evaluation_data_in_context(v.patient_keys, e.patient_data, e.data) end,
             e.encounter_type, e.group_section_key) as v
      from encounters e
      left join versions v on v.id = e.template_version_id
  ),
  pat_items as (
    select jsonb_build_object(
        'kind', 'patient', 'patientId', p.id, 'code', p.patient_code, 'status', p.validation_status,
        'missing', p.v -> 'missing', 'filledFields', p.v -> 'filled', 'displayedFields', p.v -> 'displayed'
      ) as item,
      p.patient_code as code, 0 as rank, p.created_at
    from pat_summaries p
    where (p.v ->> 'needsCompletion')::boolean
  ),
  enc_items as (
    select jsonb_build_object(
        'kind', 'encounter', 'patientId', e.patient_id, 'encounterId', e.id, 'code', e.patient_code,
        'encounterType', e.encounter_type, 'encounterDate', e.encounter_date, 'status', e.validation_status,
        'missing', e.v -> 'missing', 'filledFields', e.v -> 'filled', 'displayedFields', e.v -> 'displayed'
      ) as item,
      e.patient_code as code, 1 as rank, e.created_at
    from enc_summaries e
    where (e.v ->> 'needsCompletion')::boolean
  ),
  all_items as materialized (
    select * from pat_items
    union all
    select * from enc_items
  ),
  page_items as (
    select a.*
      from all_items a, params
     order by a.code, a.rank, a.created_at
     limit (select lim from params)
     offset (select off from params)
  ),
  total_count as (
    select count(*)::int as n from all_items
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(p.item order by p.code, p.rank, p.created_at) from page_items p), '[]'::jsonb),
    'total', (select n from total_count),
    'limit', (select lim from params),
    'offset', (select off from params),
    'hasMore', ((select off from params) + (select lim from params) < (select n from total_count))
  );
$$;

-- -----------------------------------------------------------------------------
-- 4. Compteur « À faire » : corps de 20261006120000, même branchement que la file
-- -----------------------------------------------------------------------------
create or replace function public.my_todo_counts()
returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with editable as (
    select b.id as base_id, b.owner_user_id = auth.uid() as is_owner
    from public.base b
    where b.deleted_at is null
      and public.can_edit_structured_data(b.id)
  ),
  versions as materialized (
    select v.id, public.completion_version_context(v.id) as ctx,
           public.occurrence_patient_field_keys(v.id) as patient_keys
      from (
        select p.template_version_id as id
          from public.patient p
          join editable ed on ed.base_id = p.base_id
         where p.deleted_at is null and p.validation_status <> 'curated'
        union
        select e.template_version_id
          from public.encounter e
          join public.patient p on p.id = e.patient_id
          join editable ed on ed.base_id = p.base_id
         where p.deleted_at is null and e.deleted_at is null and e.validation_status <> 'curated'
      ) v
  ),
  counts as (
    select ed.base_id,
           least(incomplete_patients.n + incomplete_encounters.n, 100) as incomplete,
           clarifications.n as clarifications,
           least(pending_patients.n + pending_encounters.n, 100) as pending_codings
    from editable ed
    cross join lateral (
      select count(*)::int as n from (
        select 1
        from public.patient p
        left join versions v on v.id = p.template_version_id
        where p.base_id = ed.base_id
          and p.deleted_at is null
          and p.validation_status <> 'curated'
          and (public.record_completion_summary_in_context(v.ctx, 'patient', p.data)
                 ->> 'needsCompletion')::boolean
        limit 100
      ) found
    ) incomplete_patients
    cross join lateral (
      select count(*)::int as n from (
        select 1
        from public.encounter e
        join public.patient p on p.id = e.patient_id
        left join versions v on v.id = e.template_version_id
        where p.base_id = ed.base_id
          and p.deleted_at is null
          and e.deleted_at is null
          and e.validation_status <> 'curated'
          and (public.record_completion_summary_in_context(
                 v.ctx, 'encounter',
                 case when e.group_section_key is null then e.data
                      else public.occurrence_evaluation_data_in_context(v.patient_keys, p.data, e.data) end,
                 e.encounter_type, e.group_section_key)
                 ->> 'needsCompletion')::boolean
        limit 100
      ) found
    ) incomplete_encounters
    cross join lateral (
      select count(*)::int as n
      from public.curation_task t
      where ed.is_owner
        and t.base_id = ed.base_id
        and t.deleted_at is null
        and t.status = 'clarification_requested'
    ) clarifications
    cross join lateral (
      select count(*)::int as n from (
        select 1
        from public.patient p
        join public.template_field tf
          on tf.template_version_id = p.template_version_id
         and tf.scope = 'patient' and tf.type = 'terminology'
        cross join lateral jsonb_array_elements(
          case jsonb_typeof(p.data -> tf.field_key)
            when 'array' then p.data -> tf.field_key
            when 'object' then jsonb_build_array(p.data -> tf.field_key)
            else '[]'::jsonb
          end) el(entry)
        where p.base_id = ed.base_id
          and p.deleted_at is null
          and p.validation_status <> 'curated'
          and p.data ? tf.field_key
          and (el.entry -> 'coding' ->> 'status') in ('unmatched', 'suggested')
        limit 100
      ) found
    ) pending_patients
    cross join lateral (
      select count(*)::int as n from (
        select 1
        from public.encounter e
        join public.patient p on p.id = e.patient_id
        join public.template_field tf
          on tf.template_version_id = e.template_version_id
         and tf.scope = 'encounter' and tf.type = 'terminology'
         and (tf.encounter_types is null or cardinality(tf.encounter_types) = 0
              or e.encounter_type = any(tf.encounter_types))
        cross join lateral jsonb_array_elements(
          case jsonb_typeof(e.data -> tf.field_key)
            when 'array' then e.data -> tf.field_key
            when 'object' then jsonb_build_array(e.data -> tf.field_key)
            else '[]'::jsonb
          end) el(entry)
        where p.base_id = ed.base_id
          and p.deleted_at is null
          and e.deleted_at is null
          and e.validation_status <> 'curated'
          and e.data ? tf.field_key
          and (el.entry -> 'coding' ->> 'status') in ('unmatched', 'suggested')
        limit 100
      ) found
    ) pending_encounters
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'baseId', base_id,
      'incomplete', incomplete,
      'clarifications', clarifications,
      'pendingCodings', pending_codings
    ) order by base_id), '[]'::jsonb)
  from counts
  where incomplete > 0 or clarifications > 0 or pending_codings > 0;
$$;

commit;
