-- Vitesse : statistiques de completude d'une base sans travail repete par valeur.
--
-- `base_completeness_stats` (20260918191752) produit une ligne par valeur (une fiche x
-- une variable) puis compte les valeurs observees et les donnees manquantes codees. Sur
-- un formulaire de 402 variables (donnees fictives), 400 patients et 400 visites
-- prenaient environ 83 s par mode (et le double pour « both »), bien au-dela du delai de
-- 8 s du serveur. Trois causes, toutes repetees a chaque ligne :
--
-- (1) Pour savoir si une variable s'applique a une visite (variable du groupe pour une
--     occurrence, hors de tout groupe repetable sinon), chaque ligne appelait
--     `template_section_field_keys`, et pour le second test une fois par bloc repetable
--     de la version. Les variables de chaque cle de bloc sont desormais calculees une
--     fois, pour les versions des visites de la base et la version courante, avec la
--     meme definition (blocs de cette cle et leurs sous-blocs non repetables, par
--     `section_id` ou par `section`).
-- (2) `rule_value_present` et `value_missing_code` etaient appelees pour chaque valeur ;
--     non integrables a la requete (clause search_path), elles coutaient un appel de
--     fonction chacune. Leurs tests sont ecrits en expression, a l'identique.
-- (3) La donnee jsonb d'une fiche, stockee compressee, etait decompressee pour chaque
--     variable lue. Les fiches de la base sont lues une fois, avec une copie
--     decompressee de leurs donnees (`|| '{}'`, meme valeur pour un objet).
--
-- Memes fiches (patients non supprimes de la base, et leurs visites non supprimees),
-- memes lignes, memes comptes, meme ordre de tri. Le test
-- test/completeness-stats-section-fields.test.ts compare l'ancienne et la nouvelle
-- definition pour les trois modes, lues sous RLS.
--
-- Signature, SECURITY INVOKER, search_path et droits inchanges (CREATE OR REPLACE
-- conserve ceux de 20260918191752). Les tables lues sont les memes, sous les memes
-- regles d'acces.
--
-- Retour arriere : reappliquer la definition de base_completeness_stats de
-- 20260918191752.

create or replace function public.base_completeness_stats(p_base_id uuid, p_mode text default 'historical')
returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with current_tv as (
    select current_template_version_id as id from public.base where id = p_base_id
  ),
  -- Versions dont les visites sont lues : celles des visites de la base, et la version
  -- courante.
  -- Fiches de la base, lues une fois. Une donnee jsonb stockee compressee serait
  -- decompressee a chaque lecture `data -> cle`, soit une fois par variable ; `|| '{}'`
  -- en garde une copie decompressee (meme valeur pour un objet).
  base_patients as materialized (
    select p.id, p.template_version_id,
           case when jsonb_typeof(p.data) = 'object' then p.data || '{}'::jsonb else p.data end as data
      from public.patient p
     where p.base_id = p_base_id and p.deleted_at is null
  ),
  base_encounters as materialized (
    select e.id, e.patient_id, e.template_version_id, e.encounter_type, e.group_section_key,
           case when jsonb_typeof(e.data) = 'object' then e.data || '{}'::jsonb else e.data end as data
      from public.encounter e
      join base_patients p on p.id = e.patient_id
     where e.deleted_at is null
  ),
  encounter_versions as materialized (
    select distinct e.template_version_id as id
      from base_encounters e
    union
    select id from current_tv where id is not null
  ),
  sections as materialized (
    select s.id, s.template_version_id, s.section_key, s.parent_section_id, s.is_repeatable
      from public.template_section s
     where s.template_version_id in (select id from encounter_versions)
  ),
  -- Variables de chaque cle de bloc : meme definition que `template_section_field_keys`
  -- (les blocs de cette cle et leurs sous-blocs non repetables, par `section_id` ou par
  -- `section`), calculee une fois pour toutes les cles au lieu d'un appel par ligne.
  section_key_fields as materialized (
    select distinct t.template_version_id, t.section_key, tf.field_key
      from sections t
      join sections m on m.template_version_id = t.template_version_id
                     and (m.id = t.id or (m.parent_section_id = t.id and not m.is_repeatable))
      join public.template_field tf on tf.template_version_id = t.template_version_id
                                   and (tf.section_id = m.id or tf.section = m.section_key)
  ),
  -- Variables d'un groupe repetable : celles de la cle d'un bloc repetable.
  repeatable_fields as materialized (
    select distinct k.template_version_id, k.field_key
      from section_key_fields k
     where exists (select 1 from sections s
                    where s.template_version_id = k.template_version_id
                      and s.section_key = k.section_key and s.is_repeatable)
  ),
  values_by_field as (
    -- Historique : chaque patient est evalue contre SA version de gabarit.
    select 'historical'::text as mode, tf.template_version_id, tv.version_number,
           tf.field_key, tf.label, tf.scope, p.data -> tf.field_key as value
      from base_patients p
      join public.template_field tf on tf.template_version_id = p.template_version_id and tf.scope = 'patient'
      join public.template_version tv on tv.id = tf.template_version_id
     where p_mode in ('historical', 'both')
       and tf.formula is null

    union all

    select 'historical'::text as mode, tf.template_version_id, tv.version_number,
           tf.field_key, tf.label, tf.scope, e.data -> tf.field_key as value
      from base_encounters e
      join public.template_field tf on tf.template_version_id = e.template_version_id and tf.scope = 'encounter'
      join public.template_version tv on tv.id = tf.template_version_id
     where p_mode in ('historical', 'both')
       and tf.formula is null
       and (
         (e.group_section_key is not null and exists (
           select 1 from section_key_fields k
            where k.template_version_id = tf.template_version_id
              and k.section_key = e.group_section_key
              and k.field_key = tf.field_key
         ))
         or (e.group_section_key is null and not exists (
           select 1 from repeatable_fields r
            where r.template_version_id = tf.template_version_id and r.field_key = tf.field_key
         ) and (tf.encounter_types is null or cardinality(tf.encounter_types) = 0 or e.encounter_type = any(tf.encounter_types)))
       )

    union all

    -- Courant : vue d'harmonisation volontaire, appliquee au gabarit courant de la base.
    select 'current'::text as mode, tf.template_version_id, tv.version_number,
           tf.field_key, tf.label, tf.scope, p.data -> tf.field_key as value
      from current_tv c
      join public.template_version tv on tv.id = c.id
      join public.template_field tf on tf.template_version_id = c.id and tf.scope = 'patient'
      cross join base_patients p
     where p_mode in ('current', 'both')
       and tf.formula is null

    union all

    select 'current'::text as mode, tf.template_version_id, tv.version_number,
           tf.field_key, tf.label, tf.scope, e.data -> tf.field_key as value
      from current_tv c
      join public.template_version tv on tv.id = c.id
      join public.template_field tf on tf.template_version_id = c.id and tf.scope = 'encounter'
      cross join base_encounters e
     where p_mode in ('current', 'both')
       and tf.formula is null
       and (
         (e.group_section_key is not null and exists (
           select 1 from section_key_fields k
            where k.template_version_id = tf.template_version_id
              and k.section_key = e.group_section_key
              and k.field_key = tf.field_key
         ))
         or (e.group_section_key is null and not exists (
           select 1 from repeatable_fields r
            where r.template_version_id = tf.template_version_id and r.field_key = tf.field_key
         ) and (tf.encounter_types is null or cardinality(tf.encounter_types) = 0 or e.encounter_type = any(tf.encounter_types)))
       )
  ),
  grouped as (
    select mode, template_version_id, version_number, field_key, label, scope,
           count(*)::int as total,
           -- Memes tests que `rule_value_present` et `value_missing_code`, ecrits en
           -- expression : ces fonctions ne sont pas integrees a la requete (clause
           -- search_path) et coutaient un appel par valeur.
           count(*) filter (where value is not null
                              and jsonb_typeof(value) <> 'null'
                              and not (jsonb_typeof(value) = 'object' and (value ? '__missing__'))
                              and not (jsonb_typeof(value) = 'string' and (value #>> '{}') = '')
                              and not (jsonb_typeof(value) = 'array' and jsonb_array_length(value) = 0))::int as observed,
           count(*) filter (where coalesce(jsonb_typeof(value) = 'object'
                                           and (value ? '__missing__')
                                           and (value ->> '__missing__') in ('non_fait', 'inconnu', 'non_applicable'),
                                           false))::int as missing_coded
      from values_by_field
     group by mode, template_version_id, version_number, field_key, label, scope
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'mode', mode,
      'templateVersionId', template_version_id,
      'versionNumber', version_number,
      'fieldKey', field_key,
      'label', label,
      'scope', scope,
      'observed', observed,
      'missingCoded', missing_coded,
      'filled', observed + missing_coded,
      'total', total
    ) order by
      case mode when 'historical' then 0 else 1 end,
      case when total = 0 then 2 else (observed + missing_coded)::numeric / total end,
      label,
      version_number), '[]'::jsonb)
  from grouped;
$$;
