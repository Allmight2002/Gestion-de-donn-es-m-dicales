-- =============================================================================
-- 20261217030000_completion_context_joins.sql
--
-- Compteur « À faire » (`my_todo_counts`), file « À compléter »
-- (`base_completion_queue_page`) et vérification de complétude d'un export : la
-- préparation du formulaire, `completion_version_context`, est plus rapide.
--
-- Cette fonction décrit une fois par version ce qui ne dépend pas du dossier (règles de
-- visibilité, variables, masques). Chaque appel du compteur la relance pour chaque
-- version présente dans les bases de l'utilisateur. Mesure locale, sous RLS, formulaire
-- fictif de 402 variables, 62 sections et 238 règles : environ 150 ms par version.
--
-- Causes (plan d'exécution) :
--   * le masque `hiders` de chaque variable était une chaîne de « 0 » et « 1 » rebâtie
--     en parcourant toutes les règles, pour chaque variable (393 x 238 lignes triées) ;
--   * pour chaque variable, deux sous-requêtes relisaient toute la liste des couples
--     (bloc, variable) et toute la liste des masques ;
--   * la liste des couples (bloc, variable) venait d'une jointure sur `a ou b`, qui
--     compare chaque couple de lignes ;
--   * `template_field` était lu deux fois, chaque ligne passant par la politique RLS.
--
-- Correction, même résultat :
--   * masque : `bit_or(set_bit(zéros, idx - 1, 1))` par variable, sur les mêmes couples
--     (règle, variable) dédupliqués ; même chaîne de bits, bit i = règle i ;
--   * blocs et appartenance à un groupe répétable agrégés une fois par variable, puis
--     joints par clé ; `jsonb_agg(distinct ...)` rend le même tableau trié ;
--   * jointures par égalité réunies (`union`) au lieu de la jointure sur `a ou b` ;
--   * une seule lecture de `template_field`, le filtre `formula is null` restant appliqué
--     aux variables proposées.
-- Résultat vérifié identique, texte du JSON compris, par test, contre l'ancienne
-- définition prise dans sa migration d'origine.
--
-- Mesure locale (même formulaire, utilisateur sous RLS) : 150 ms → 70 ms par version.
--
-- Migration ADDITIVE : aucune table, aucune donnée, aucune signature ne change ; la
-- fonction reste SECURITY INVOKER et garde ses droits.
--
-- Retour arrière : réappliquer `completion_version_context` de 20261005090000.
-- =============================================================================

begin;

create or replace function public.completion_version_context(p_version uuid)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with recursive sections as materialized (
    select s.id, s.section_key, s.parent_section_id, s.is_repeatable
      from public.template_section s
     where s.template_version_id = p_version
  ),
  -- Variables de la version, lues une seule fois (la lecture passe par la RLS ligne à ligne).
  version_fields as materialized (
    select tf.field_key, tf.section_id, tf.section, tf.scope, tf.label, tf.required,
           tf.encounter_types, tf.display_order, tf.formula is null as enterable
      from public.template_field tf
     where tf.template_version_id = p_version
  ),
  -- Blocs et leurs sous-blocs non répétables, puis variables rattachées par identifiant
  -- ou par clé de section : deux jointures par égalité réunies, au lieu d'une jointure
  -- sur `a ou b` qui comparait chaque couple de lignes.
  members as materialized (
    select t.id as block_id, m.id, m.section_key
      from sections t
      join sections m on m.id = t.id
    union
    select t.id, m.id, m.section_key
      from sections t
      join sections m on m.parent_section_id = t.id and not m.is_repeatable
  ),
  section_fields as materialized (
    select distinct t.section_key, t.is_repeatable, f.field_key
      from (select mb.block_id, f.field_key
              from members mb
              join version_fields f on f.section_id = mb.id
            union
            select mb.block_id, f.field_key
              from members mb
              join version_fields f on f.section = mb.section_key) f
      join sections t on t.id = f.block_id
  ),
  -- Blocs de chaque variable, calculés une fois pour toutes les variables (l'ancienne
  -- définition relisait toute la liste des blocs pour chaque variable).
  field_sections as materialized (
    select sf.field_key,
           jsonb_agg(distinct sf.section_key) as sections,
           bool_or(sf.is_repeatable) as in_repeatable
      from section_fields sf
     group by sf.field_key
  ),
  -- Mêmes règles que `visibility_hidden_fields`.
  rules as materialized (
    select (row_number() over (order by vr.id))::int as idx, vr.rule
      from public.validation_rule vr
     where vr.template_version_id = p_version
       and vr.rule ? 'if' and vr.rule ? 'then'
       and (vr.rule -> 'then' ->> 'operator') = 'visible'
       and (vr.rule -> 'if' ->> 'field') is not null
       and ((vr.rule -> 'then' ->> 'field') is not null
            or (vr.rule -> 'then' ->> 'section') is not null)
  ),
  rule_targets as materialized (
    select r.idx, r.rule -> 'if' ->> 'field' as driver, r.rule -> 'then' ->> 'field' as field_key
      from rules r
     where (r.rule -> 'then' ->> 'field') is not null
    union
    select r.idx, r.rule -> 'if' ->> 'field', sf.field_key
      from rules r
      join section_fields sf on sf.section_key = r.rule -> 'then' ->> 'section'
     where (r.rule -> 'then' ->> 'field') is null
  ),
  -- Portée : une variable masquée masque à son tour les cibles des règles qu'elle pilote
  -- (un pilote masqué vaut absent). Paires dédupliquées : termine même sur un cycle.
  reach(idx, field_key) as (
    select rt.idx, rt.field_key from rule_targets rt
    union
    select re.idx, rt.field_key
      from reach re
      join rule_targets rt on rt.driver = re.field_key
  ),
  -- Masque de bits des règles dont la portée contient la variable (bit i = règle `idx` i) :
  -- un bit posé par couple (règle, variable) puis réunis, au lieu d'une chaîne de
  -- « 0 » et « 1 » reconstruite règle par règle pour chaque variable.
  zero as materialized (
    select repeat('0', count(*)::int)::varbit as bits from rules
  ),
  field_hiders as materialized (
    select re.field_key, bit_or(set_bit(z.bits, re.idx - 1, 1))::text as hiders
      from reach re cross join zero z
     group by re.field_key
  )
  select jsonb_build_object(
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object(
          'driver', r.rule -> 'if' ->> 'field',
          'op', r.rule -> 'if' ->> 'operator',
          'value', r.rule -> 'if' -> 'value',
          'valid', case when (r.rule -> 'if' ->> 'operator') = 'contains_any'
                        then public.rule_contains_any_target_valid(r.rule -> 'if' -> 'value') end
        ) order by r.idx)
        from rules r
    ), '[]'::jsonb),
    'fieldsByScope', coalesce((
      select jsonb_object_agg(f.scope, f.fields) from (
      select tf.scope, jsonb_agg(jsonb_build_object(
          'key', tf.field_key,
          'label', coalesce(tf.label, tf.field_key),
          'required', tf.required,
          'encounterTypes', to_jsonb(tf.encounter_types),
          'sections', coalesce(fs.sections, '[]'::jsonb),
          'inRepeatable', coalesce(fs.in_repeatable, false)
        ) || coalesce(case when fh.field_key is not null then jsonb_build_object('hiders', fh.hiders) end, '{}'::jsonb)
        order by tf.display_order, tf.field_key) as fields
        from version_fields tf
        left join field_sections fs on fs.field_key = tf.field_key
        left join field_hiders fh on fh.field_key = tf.field_key
       where tf.enterable
       group by tf.scope) f
    ), '{}'::jsonb)
  );
$$;

commit;
